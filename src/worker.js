// Defrost - the relay between ICE on a PC and its owner's phones.
//
// Each PC has a room (a Durable Object) named by a random 128-bit id. Everything ICE and a phone say to each other
// is encrypted with a key only those two have (it's in the pairing code), so this only passes sealed text along.
// It knows: which rooms exist, whether the PC is connected, how many phones are paired, and when messages went by.
//
//   /ws/pc/<room>      ICE:   {t:"host", key}  then  devices | state | say | push | opts
//                      and live pictures as binary: 01, the length of a phone's id, the id, then sealed bytes for it
//   /ws/phone/<room>   phone: {t:"auth", id, token}  then  cmd | sub | unsub
// A PC that loses power or its internet never says goodbye, and its socket stays open here for a long time. So a PC
// only counts as connected while its pings keep coming ("beat" = how often it sends one, in seconds).
// ICE's link runs apart from its window, so a stuck ICE still pings. It sends something to keep at least every 10
// minutes ("said"): when that stops too, ICE is stuck. A phone can also ask for a fresh word ("check").
// A room belongs to the first PC that opens it. Unused rooms are deleted after 60 days.
import { DurableObject } from "cloudflare:workers";
import { newVapid, okSub, push } from "./push.js";

const MAX = 300000, PHONES = 8, SECTIONS = 6, KEEP = 60 * 86400e3, AWAY = 5 * 60e3, QUIET = 5 * 60e3, STUCK = 15 * 60e3;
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
    server.serializeAttachment({ pc, ok: false, at: Date.now(), origin: new URL(req.url).origin });
    return new Response(null, { status: 101, webSocket: client });
  }
  // when a socket was last heard: its last ping (answered without waking this up) or its last message
  sign(w) { const t = this.ctx.getWebSocketAutoResponseTimestamp(w); return Math.max(t ? t.getTime() : 0, w.deserializeAttachment()?.at || 0); }
  limit(w) { return ((w.deserializeAttachment()?.beat || 40) * 2 + (w.deserializeAttachment()?.beat ? 10 : 20)) * 1000; }
  fresh(w) { return Date.now() - this.sign(w) <= this.limit(w); }
  hosts() { return this.ctx.getWebSockets("pc").filter((w) => w.deserializeAttachment()?.ok); }
  pcs() { return this.hosts().filter((w) => this.fresh(w)); }
  // let go of everything that went silent, and tell the phones if that was the PC
  async sweep() {
    let left = false;
    for (const w of this.ctx.getWebSockets("phone")) if (!this.fresh(w)) { this.shut(w); left = true; }
    let at = 0;
    for (const w of this.hosts()) if (!this.fresh(w)) { at = Math.max(at, this.sign(w)); this.shut(w); }
    if (!this.hosts().length && (at || this.get("up"))) this.lost(at || this.get("seen") || Date.now());
    else if (left) this.watching();
  }
  shut(w) { w.serializeAttachment({ ...(w.deserializeAttachment() || {}), ok: false }); try { w.close(4008, "went silent"); } catch (_) { /* already gone */ } }
  lost(at) {
    this.drop("up"); this.put("gone", at); this.put("seen", at);
    for (const p of this.phones()) this.send(p, { t: "pc", on: false, seen: at });
  }
  // the next look: soon after the PC's next ping is overdue while a phone is open, every few minutes otherwise
  async plan() {
    const now = Date.now(), up = this.hosts(), gone = this.get("gone");
    let at;
    if (up.length) { at = Math.min(...up.map((w) => this.sign(w) + this.limit(w))) + 1000; if (!this.phones().length) at = Math.max(at, now + QUIET); }
    else at = gone ? gone + AWAY : Math.max((this.get("seen") || 0) + KEEP, now + 3600e3);
    await this.ctx.storage.setAlarm(Math.max(at, now + 1000));
  }
  phones(id) { return this.ctx.getWebSockets("phone").filter((w) => { const a = w.deserializeAttachment(); return a?.ok && (!id || a.id === id); }); }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch (_) { /* it's closing */ } }
  watching() { const ids = [...new Set(this.phones().map((w) => w.deserializeAttachment().id))]; for (const p of this.pcs()) this.send(p, { t: "watch", ids }); }

  async webSocketMessage(ws, raw) {
    const a = ws.deserializeAttachment() || {};
    if (raw instanceof ArrayBuffer && a.ok && a.pc) return this.picture(ws, a, raw);
    if (typeof raw !== "string" || raw.length > MAX + 1000) return ws.close(1009, "too big");
    let m; try { m = JSON.parse(raw); } catch (_) { return ws.close(1003, "not json"); }
    if (!m || typeof m !== "object") return ws.close(1003, "not json");
    if (Date.now() - (a.at || 0) > 3000) ws.serializeAttachment({ ...a, at: Date.now() }), a.at = Date.now();
    if (!a.ok) return a.pc ? this.host(ws, a, m) : this.auth(ws, a, m);
    return a.pc ? this.fromPc(ws, a, m) : this.fromPhone(ws, a, m);
  }

  // a live picture: straight to the phone it's for, never kept
  picture(ws, a, raw) {
    const b = new Uint8Array(raw), n = b[1];
    if (raw.byteLength > MAX || b[0] !== 1 || raw.byteLength < n + 30) return;
    if (Date.now() - (a.at || 0) > 3000) ws.serializeAttachment({ ...a, at: Date.now() });
    const id = String.fromCharCode(...b.subarray(2, 2 + n));
    if (okId(id)) for (const p of this.phones(id)) try { p.send(raw.slice(2 + n)); } catch (_) { /* it's closing */ }
  }

  async host(ws, a, m) {
    if (m.t !== "host" || typeof m.key !== "string" || m.key.length < 32 || m.key.length > 100) return ws.close(4001, "sign in first");
    const h = await sha(m.key), known = this.get("host");
    if (known && known !== h) return ws.close(4003, "not your room");
    if (!known) this.put("host", h);
    for (const old of this.hosts()) old.close(4000, "another copy of ICE took over");
    ws.serializeAttachment({ ...a, ok: true, at: Date.now(), beat: Number.isInteger(m.beat) && m.beat >= 5 && m.beat <= 120 ? m.beat : 0 });
    this.put("up", Date.now());
    this.drop("gone");
    this.put("seen", Date.now());
    this.put("origin", a.origin);
    if (!this.get("vapid")) this.put("vapid", await newVapid());
    this.send(ws, { t: "ready", bin: 1, subs: Object.keys(this.get("subs") || {}) });
    for (const p of this.phones()) this.send(p, { t: "pc", on: true });
    this.watching();
    await this.plan();
  }

  async auth(ws, a, m) {
    const d = m.t === "auth" && okId(m.id) && typeof m.token === "string" ? (this.get("devices") || {})[m.id] : null;
    if (!d || d !== (await sha(m.token))) return ws.close(4003, "not paired");
    ws.serializeAttachment({ ...a, ok: true, id: m.id });
    await this.sweep();
    const last = {};
    for (const [k, v] of this.ctx.storage.kv.list({ prefix: `s:${m.id}:` })) last[k.split(":")[2]] = v;
    this.send(ws, { t: "hello", on: this.pcs().length > 0, seen: this.get("seen") || 0, said: this.get("said") || 0, vapid: this.get("vapid")?.pub || null,
                    sub: !!(this.get("subs") || {})[m.id], last });
    this.watching();
    await this.plan();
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
        this.put("seen", Date.now()); this.put("said", Date.now()); this.drop("told");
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
    if (m.t === "check") {                                             // as if this phone had just been opened: ICE sends it everything
      const ids = [...new Set(this.phones().map((w) => w.deserializeAttachment().id))];
      for (const p of this.pcs()) { this.send(p, { t: "watch", ids: ids.filter((x) => x !== a.id) }); this.send(p, { t: "watch", ids }); }
    } else if (m.t === "cmd" && okText(m.d) && m.d.length < 20000) {
      const pcs = this.pcs();
      if (!pcs.length) { await this.sweep(); await this.plan(); return this.send(ws, { t: "pc", on: false, seen: this.get("seen") || 0 }); }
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
    const a = ws.deserializeAttachment() || {}, at = this.fresh(ws) ? Date.now() : this.sign(ws);
    ws.serializeAttachment({ ...a, ok: false });
    if (!a.ok) return;
    if (!a.pc) return this.watching();
    if (this.hosts().length || !this.get("host")) return;               // another one took over, or the room was forgotten
    this.lost(at);
    await this.plan();
  }

  async alarm() {
    await this.sweep();
    const gone = this.get("gone"), here = this.pcs().length > 0;
    if (here) this.put("seen", Math.max(...this.pcs().map((w) => this.sign(w))));
    const since = Math.max(this.get("said") || 0, this.get("up") > 1 ? this.get("up") : Date.now());
    if (here && !(this.get("up") > 1)) this.put("up", Date.now());
    if (here && !this.get("told") && Date.now() - since > STUCK) {
      this.put("told", 1);
      if (this.get("offline") !== false) for (const id of Object.keys(this.get("subs") || {})) await this.notify(id, JSON.stringify({ k: "stuck", at: since }));
    }
    if (!here && gone && Date.now() - gone < AWAY - 1000) return this.plan();
    if (gone && !here && this.get("offline") !== false) {
      for (const id of Object.keys(this.get("subs") || {})) await this.notify(id, JSON.stringify({ k: "offline", at: gone }));
    }
    this.drop("gone");
    if (!here && Date.now() - (this.get("seen") || 0) > KEEP - 1000) return this.ctx.storage.deleteAll();
    await this.plan();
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
