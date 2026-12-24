// Defrost - the relay between ICE on a PC and its owner's phones.
//
// Each PC has a room (a Durable Object) named by a random 128-bit id. Everything ICE and a phone say to each other
// is encrypted with a key only those two have (it's in the pairing code), so this only passes sealed text along.
// It knows: which rooms exist, whether the PC is connected, how many phones are paired, and when messages went by.
//
//   /ws/pc/<room>      ICE:   {t:"host", key}  then  devices | state | say | push | opts
//   /ws/phone/<room>   phone: {t:"auth", id, token}  then  cmd | sub | unsub
// A room belongs to the first PC that opens it. Unused rooms are deleted after 60 days.
import { DurableObject } from "cloudflare:workers";
import { newVapid, okSub, push } from "./push.js";

const MAX = 300000, PHONES = 8, SECTIONS = 6, KEEP = 60 * 86400e3, AWAY = 5 * 60e3;
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const okId = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{6,24}$/.test(s);
const okText = (s) => typeof s === "string" && s.length > 0 && s.length <= MAX;

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  get(k) { return this.ctx.storage.kv.get(k); }
  put(k, v) { this.ctx.storage.kv.put(k, v); }
  drop(k) { this.ctx.storage.kv.delete(k); }

  async fetch(req) {
    const pc = new URL(req.url).pathname.startsWith("/ws/pc/");
    if (this.ctx.getWebSockets().length > PHONES * 3) return new Response("busy", { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [pc ? "pc" : "phone"]);
    server.serializeAttachment({ pc, ok: false, origin: new URL(req.url).origin });
    return new Response(null, { status: 101, webSocket: client });
  }
  pcs() { return this.ctx.getWebSockets("pc").filter((w) => w.deserializeAttachment()?.ok); }
  phones(id) { return this.ctx.getWebSockets("phone").filter((w) => { const a = w.deserializeAttachment(); return a?.ok && (!id || a.id === id); }); }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch (_) { /* it's closing */ } }
  watching() { const ids = [...new Set(this.phones().map((w) => w.deserializeAttachment().id))]; for (const p of this.pcs()) this.send(p, { t: "watch", ids }); }

  async webSocketMessage(ws, raw) {
    const a = ws.deserializeAttachment() || {};
    if (typeof raw !== "string" || raw.length > MAX + 1000) return ws.close(1009, "too big");
    let m; try { m = JSON.parse(raw); } catch (_) { return ws.close(1003, "not json"); }
    if (!m || typeof m !== "object") return ws.close(1003, "not json");
    if (!a.ok) return a.pc ? this.host(ws, a, m) : this.auth(ws, a, m);
    return a.pc ? this.fromPc(ws, a, m) : this.fromPhone(ws, a, m);
  }

  async host(ws, a, m) {
    if (m.t !== "host" || typeof m.key !== "string" || m.key.length < 32 || m.key.length > 100) return ws.close(4001, "sign in first");
    const h = await sha(m.key), known = this.get("host");
    if (known && known !== h) return ws.close(4003, "not your room");
    if (!known) this.put("host", h);
    for (const old of this.pcs()) old.close(4000, "another copy of ICE took over");
    ws.serializeAttachment({ ...a, ok: true });
    this.drop("gone");
    this.put("seen", Date.now());
    this.put("origin", a.origin);
    await this.ctx.storage.setAlarm(Date.now() + KEEP);
    if (!this.get("vapid")) this.put("vapid", await newVapid());
    this.send(ws, { t: "ready", subs: Object.keys(this.get("subs") || {}) });
    for (const p of this.phones()) this.send(p, { t: "pc", on: true });
    this.watching();
  }

  async auth(ws, a, m) {
    const d = m.t === "auth" && okId(m.id) && typeof m.token === "string" ? (this.get("devices") || {})[m.id] : null;
    if (!d || d !== (await sha(m.token))) return ws.close(4003, "not paired");
    ws.serializeAttachment({ ...a, ok: true, id: m.id });
    const last = {};
    for (const [k, v] of this.ctx.storage.kv.list({ prefix: `s:${m.id}:` })) last[k.split(":")[2]] = v;
    this.send(ws, { t: "hello", on: this.pcs().length > 0, seen: this.get("seen") || 0, vapid: this.get("vapid")?.pub || null,
                    sub: !!(this.get("subs") || {})[m.id], last });
    this.watching();
  }

  async fromPc(ws, a, m) {
    if (m.t === "devices" && Array.isArray(m.list) && m.list.length <= PHONES) {
      const now = {}, subs = this.get("subs") || {};
      for (const d of m.list) if (okId(d.id) && /^[0-9a-f]{64}$/.test(d.hash)) now[d.id] = d.hash;
      const old = this.get("devices") || {};
      this.put("devices", now);
      for (const id of Object.keys(old)) if (now[id] !== old[id]) {
        delete subs[id];
        for (const [k] of this.ctx.storage.kv.list({ prefix: `s:${id}:` })) this.drop(k);
        for (const p of this.phones(id)) p.close(4003, "unpaired");
      }
      this.put("subs", subs);
    } else if (m.t === "state" && okId(m.to) && /^[a-z]{1,8}$/.test(m.s) && okText(m.d) && (this.get("devices") || {})[m.to]) {
      if (m.keep) {
        const k = `s:${m.to}:${m.s}`;
        if (this.get(k) !== undefined || [...this.ctx.storage.kv.list({ prefix: `s:${m.to}:` })].length < SECTIONS) this.put(k, m.d);
        this.put("seen", Date.now());
      }
      for (const p of this.phones(m.to)) this.send(p, { t: "state", s: m.s, d: m.d });
    } else if (m.t === "say" && okId(m.to) && okText(m.d)) {
      for (const p of this.phones(m.to)) this.send(p, { t: "say", d: m.d });
    } else if (m.t === "push" && okId(m.to) && okText(m.d) && m.d.length < 3000) {
      await this.notify(m.to, JSON.stringify({ d: m.d }));
    } else if (m.t === "opts") {
      this.put("offline", !!m.offline);
    } else if (m.t === "forget") {
      for (const p of this.phones()) p.close(4003, "unpaired");
      await this.ctx.storage.deleteAll();
      ws.close(1000, "forgotten");
    }
  }

  async fromPhone(ws, a, m) {
    if (m.t === "cmd" && okText(m.d) && m.d.length < 20000) {
      const pcs = this.pcs();
      if (!pcs.length) return this.send(ws, { t: "pc", on: false, seen: this.get("seen") || 0 });
      for (const p of pcs) this.send(p, { t: "cmd", from: a.id, d: m.d });
    } else if (m.t === "sub" && m.sub && okSub(m.sub)) {
      this.put("subs", { ...(this.get("subs") || {}), [a.id]: { endpoint: m.sub.endpoint, keys: { p256dh: m.sub.keys.p256dh, auth: m.sub.keys.auth } } });
      this.send(ws, { t: "subbed", on: true });
    } else if (m.t === "unsub") {
      const s = this.get("subs") || {}; delete s[a.id]; this.put("subs", s);
      this.send(ws, { t: "subbed", on: false });
    }
  }

  async notify(id, text) {
    const subs = this.get("subs") || {}, s = subs[id], v = this.get("vapid");
    if (!s || !v) return;
    const day = Math.floor(Date.now() / 86400e3), n = this.get("sent") || { day, n: 0 };
    if (n.day !== day) { n.day = day; n.n = 0; }
    if (n.n >= 200) return;                                             // a loop on the PC can't flood a phone
    n.n++; this.put("sent", n);
    let status = 0;
    try { status = await push(v, s, text, this.get("origin") || "https://workers.dev"); } catch (_) { /* tried */ }
    if (status === 404 || status === 410) { delete subs[id]; this.put("subs", subs); }     // the phone took it back
  }

  async webSocketClose(ws) { await this.left(ws); }
  async webSocketError(ws) { await this.left(ws); }
  async left(ws) {
    const a = ws.deserializeAttachment() || {};
    ws.serializeAttachment({ ...a, ok: false });
    if (!a.ok) return;
    if (!a.pc) return this.watching();
    if (this.pcs().length) return;
    this.put("gone", Date.now());
    this.put("seen", Date.now());
    for (const p of this.phones()) this.send(p, { t: "pc", on: false, seen: Date.now() });
    await this.ctx.storage.setAlarm(Date.now() + AWAY);
  }

  async alarm() {
    const gone = this.get("gone"), seen = this.get("seen") || 0;
    if (gone && !this.pcs().length && this.get("offline") !== false) {
      for (const id of Object.keys(this.get("subs") || {})) await this.notify(id, JSON.stringify({ k: "offline", at: gone }));
    }
    this.drop("gone");
    if (!this.pcs().length && Date.now() - seen > KEEP - 1000) return this.ctx.storage.deleteAll();
    await this.ctx.storage.setAlarm(Math.max(seen + KEEP, Date.now() + 3600e3));
  }
}

export default {
  async fetch(req, env) {
    const m = new URL(req.url).pathname.match(/^\/ws\/(pc|phone)\/([A-Za-z0-9_-]{22})$/);
    if (!m) return env.ASSETS.fetch(req);
    if (req.headers.get("upgrade") !== "websocket") return new Response("Defrost", { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[2])).fetch(req);
  },
};
