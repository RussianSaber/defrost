"use strict";
const $ = (id) => document.getElementById(id), now = () => Date.now() / 1000;
const h = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "on") for (const [n, f] of Object.entries(v)) e.addEventListener(n, f);
    else if (k === "c") e.style.setProperty("--c", v);
    else if (k === "w") e.style.width = v;
    else if (k === "style") e.style.cssText = v;                                            // as an attribute the page's own rules would refuse it
    else e.setAttribute(k === "cls" ? "class" : k, v === true ? "" : v);
  }
  for (const k of kids.flat(3)) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
};
const S = { look: { theme: true, season: true, letters: true }, pair: null, key: null, tab: "home", live: null, acct: null, runs: null, on: false, link: "off", seen: 0, vapid: null, sub: false, n: 0, busy: new Map(), pics: new Map(), open: new Set() };
let ws = null, retry = 0, timer = null, idle = null, frame = 0;
const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const app = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

// --- words and times ---------------------------------------------------------------------------------
const span = (s) => { s = Math.max(0, Math.round(s)); const d = Math.floor(s / 86400), hh = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  return d ? `${d}d ${hh}h` : hh ? `${hh}h ${String(m).padStart(2, "0")}m` : m >= 10 ? `${m} min` : `${m}:${String(s % 60).padStart(2, "0")}`; };
const ago = (t) => { const s = now() - t; return s < 50 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const clock = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const day = (t) => { const a = new Date(t * 1000), b = new Date(); return a.toDateString() === b.toDateString() ? clock(t) : a.toLocaleDateString([], { weekday: "short" }) + " " + clock(t); };
// text that changes by itself: until (u) or since (b) a moment
const live = (mode, at, cls) => h("span", { cls: "n " + (cls || ""), "data-m": mode, "data-at": at }, mode === "u" ? span(at - now()) : span(now() - at));
const tick = () => { for (const e of document.querySelectorAll("[data-m]")) { const at = +e.dataset.at, t = e.dataset.m === "u" ? (at - now() < 1 ? "now" : span(at - now())) : e.dataset.m === "a" ? ago(at) : span(now() - at); if (e.textContent !== t) e.textContent = t; }
  for (const e of document.querySelectorAll("[data-b]")) e.style.width = Math.min(97, 100 * (now() - +e.dataset.b) / +e.dataset.e) + "%"; };

// --- pictures: asked for once, then kept on the phone ----------------------------------------------------
let want = new Set(), wantT = null;
function pic(key, alt) {
  const box = h("span", { cls: "pic", "aria-hidden": "true" }, (alt || "?").trim().slice(0, 1).toUpperCase());
  img(key, box); return box;
}
function img(key, box) {
  if (!key || key.startsWith("glyph:")) { if (key) box.textContent = key.slice(6); return; }
  const p = S.pics.get(key);
  if (p) { box.replaceChildren(h("img", { src: "data:image/png;base64," + p, alt: "" })); return; }
  if (p === "") return;
  box.dataset.pic = key;
  if (S.on && S.live) { want.add(key); clearTimeout(wantT); wantT = setTimeout(askPics, 120); }
}
function askPics() {
  const all = [...want].filter((k) => !S.pics.has(k)); want = new Set();
  for (let i = 0; i < all.length; i += 24) { const part = all.slice(i, i + 24); send("icons", part, { quiet: true }).then((o) => { if (o && o.icons) later(part.filter((k) => !(k in o.icons) && !k.startsWith("art:"))); }); }
}
// a picture ICE is still fetching: asked for again a few times
const tries = new Map();
function later(keys) { const again = keys.filter((k) => { const n = (tries.get(k) || 0) + 1; tries.set(k, n); return n < 5; }); if (again.length) setTimeout(() => { again.forEach((k) => want.add(k)); askPics(); }, 2500); }

// --- ICE's look: its letters, colours and season (1.164.24) ----------------------------------------------
let font = null, sheet = null;
async function loadFont() {
  try { const im = new Image(); im.src = "/font.png"; const [j] = await Promise.all([fetch("/font.json").then((r) => r.json()), im.decode()]); font = j.sets; sheet = im; } catch (_) { /* plain letters */ }
}
function word(w, cap) {
  const d = Math.max(1, devicePixelRatio || 1), want = cap * d * 1.09; let best = null;
  for (const st of Object.values(font)) { const k = Math.max(1, Math.floor(want / st.cap)), hh = st.cap * k, fit = hh <= want, v = [fit ? 1 : 0, fit ? hh : -hh, k]; if (!best || v[0] > best.v[0] || (v[0] === best.v[0] && (v[1] > best.v[1] || (v[1] === best.v[1] && k > best.v[2])))) best = { v, st, k }; }
  const { st, k } = best, wide = [...w].reduce((n, c) => n + st.glyphs[c][4], 0), W = wide + 2 * st.pad + 6, c = document.createElement("canvas"), x = c.getContext("2d");
  c.width = W * k; c.height = st.h * k; x.imageSmoothingEnabled = false; x.globalCompositeOperation = "destination-over";   // an outline never covers a letter
  let at = 0; for (const ch of w) { const g = st.glyphs[ch]; x.drawImage(sheet, g[0], g[1], g[2], g[3], at * k, 0, g[2] * k, g[3] * k); at += g[4]; }
  const u = (n) => (n * k / d) + "px";
  c.style.width = u(W); c.style.height = u(st.h); c.style.margin = `${u(-(st.base - st.cap - 3))} ${u(-(W - wide - st.pad) + st.space)} ${u(-(st.h - st.base - 2))} ${u(-st.pad)}`;
  c.setAttribute("aria-hidden", "true"); return c;
}
const H = (x) => { const e = h("h2", {}); const t = T(x, 10, "ht"); e.append(...(t.classList.contains("px") ? t.childNodes : [x])); if (t.classList.contains("px")) e.className = "px"; return e; };
// a title in the ICE letters; plain when it has a letter they don't
function T(text, cap = 11, cls = "t") {
  const up = String(text).toUpperCase().replace(/[’‘]/g, "'").split(/\s+/).filter(Boolean);
  if (!S.look.letters || !sheet || !up.length || !up.every((w) => [...w].every((c) => font.text.glyphs[c]))) return h("div", { cls }, text);
  return h("div", { cls: cls + " px" }, h("span", { cls: "sr" }, text), up.map((w) => word(w, cap)));
}
const ICEBLUE = { bg: "#0b1120", card: "#141c31", raised: "#1b2541", line: "#26314f", text: "#e8eef9", soft: "#9aa8c4", faint: "#7484a5", accent: "#5cc8ff", ink: "#04121f", hi: "#a5f3fc" };
let worn = "";
function wear() {
  const L = (S.live && S.live.look) || {}, c = S.look.theme && L.c ? L.c : ICEBLUE, a = S.look.season && L.a ? L.a : {}, r = document.documentElement;
  const art = (k) => { const p = a[k] && S.pics.get(a[k]); return p ? `url("data:image/${p.startsWith("/9j") ? "jpeg" : "png"};base64,${p}")` : "none"; };
  const need = Object.values(a).filter((k) => !S.pics.has(k)); if (need.length && S.on) { need.forEach((k) => want.add(k)); clearTimeout(wantT); wantT = setTimeout(askPics, 120); }
  const sig = JSON.stringify([c, a, need, S.look]); if (sig === worn) return; worn = sig;
  for (const [k, v] of Object.entries(c)) if (/^#[0-9a-f]{6}$/i.test(v)) r.style.setProperty("--" + k, v);
  for (const k of ["scene", "lights", "touch", "small"]) r.style.setProperty("--" + k, art(k));
  r.classList.toggle("lit", art("lights") !== "none"); r.classList.toggle("capped", art("touch") !== "none");
  document.querySelector("meta[name=theme-color]").content = c.bg;
}
const setLook = (k) => async (to) => { S.look = { ...S.look, [k]: to }; await ICE.db.set("look", S.look); wear(); draw(true); return true; };

// --- the connection ------------------------------------------------------------------------------------
async function connect() {
  clearTimeout(timer);
  if (!S.pair || document.hidden || (ws && ws.readyState < 2)) return;
  link("connecting"); heard = now();
  S.stuck = false;
  const me = ws = new WebSocket(`${location.protocol === "http:" ? "ws" : "wss"}://${location.host}/ws/phone/${S.pair.room}`);
  me.onopen = async () => me.send(JSON.stringify({ t: "auth", id: S.pair.id, token: await ICE.token(S.pair) }));
  me.binaryType = "arraybuffer";
  me.onmessage = (e) => { if (me !== ws) return; heard = now(); if (typeof e.data !== "string") { if (S.eye) S.eye.frame(e.data); return; } got(e.data).catch(() => {}); };
  me.onclose = (e) => {
    if (me !== ws) return;
    ws = null; S.on = false; drop();
    if (e.code === 4003 && S.pair.next) return ICE.db.set("pair", { room: S.pair.room, id: S.pair.id, key: S.pair.next }).then(async () => { S.pair = await ICE.db.get("pair"); S.key = await ICE.keyOf(S.pair); connect(); });
    if (e.code === 4003) { link("unpaired"); return draw(); }
    link("off"); draw();
    if (!document.hidden) timer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++) * (.8 + Math.random() * .4));
  };
}
const redo = () => { for (const e of document.querySelectorAll("dialog.sheet")) if (e.redo) e.redo(); };
const drop = () => { setTimeout(redo); for (const b of [...S.busy.values()]) b(false, "The connection was lost. Try again."); };
// a phone that changes network isn't told its connection is dead: no answer to a ping is the only sign
let heard = 0;
// ICE's link answers for ICE even when its window is stuck. Only something new from ICE itself counts: asked for
// every 75 s without news, and 30 s without an answer means it's stuck
let news1 = 0, asked = 0;
function stuckTick() {
  if (document.hidden || !ws || ws.readyState !== 1 || S.link !== "on" || !(S.on || S.stuck)) return;
  if (!asked && now() - news1 > 75) { ws.send('{"t":"check"}'); asked = now(); }
  else if (asked && now() - asked > 30) { asked = 0; news1 = now(); if (!S.stuck) { S.stuck = true; S.on = false; S.seen = Math.min(S.said || now(), (S.acct && S.acct.at) || now()); for (const b of [...S.busy.values()]) b(false, "ICE isn't responding."); draw(); redo(); } }
}
function lost() { const w = ws; if (!w) return; ws = null; S.on = false; drop(); link("off"); draw(); try { w.close(); } catch (_) { /* gone already */ } clearTimeout(timer); timer = setTimeout(connect, 1000); }
function beat() { if (document.hidden || !ws) return; const quiet = now() - heard; if (quiet > 22) lost(); else if (quiet > 9 && ws.readyState === 1) ws.send("ping"); }
const link = (s) => { S.link = s; head(); };
async function got(t) {
  if (t === "pong") return;
  const m = JSON.parse(t);
  if (m.t === "hello") {
    retry = 0; S.on = m.on; S.stuck = false; S.sure = false; S.said = (m.said || 0) / 1000; news1 = now() - 70; asked = 0; S.seen = m.seen / 1000; S.vapid = m.vapid; S.sub = m.sub; S.link = "on";
    for (const [s, d] of Object.entries(m.last || {})) await take(s, d);
    hi(); draw();
  } else if (m.t === "state") { S.on = true; S.stuck = false; S.sure = true; S.seen = S.said = news1 = now(); asked = 0; await take(m.s, m.d); draw(); }
  else if (m.t === "pc") { S.on = m.on; S.stuck = false; news1 = now() - 60; asked = 0; if (m.seen) S.seen = m.seen / 1000; if (m.on) { S.seen = now(); hi(); } else for (const b of [...S.busy.values()]) b(false, "Your PC isn't connected."); draw(); redo(); }
  else if (m.t === "subbed") { S.sub = m.on; draw(); }
  else if (m.t === "say") {
    const o = await ICE.unseal(S.key, S.pair, m.d, "pc");
    if (o.icons) { const mine = Object.entries(o.icons).filter(([k]) => !/^p[xv]:/.test(k)); for (const [k, v] of mine) S.pics.set(k, v); if (mine.length) { savePics(); draw(); } for (const e of document.querySelectorAll("dialog [data-pic]")) if (S.pics.get(e.dataset.pic)) img(e.dataset.pic, e); }
    if (o.note) toast(o.x, o.ok);
    if (o.view && S.eye) S.eye.why(o.view, o.why);
    const f = S.busy.get(o.n); if (f) f(o.ok, o.x, o);
  }
}
async function take(s, d) { if (!["live", "acct", "runs"].includes(s)) return; S[s] = await ICE.unseal(S.key, S.pair, d, "pc"); keep(); redo(); }
let keepT = null; const keep = () => { clearTimeout(keepT); keepT = setTimeout(() => ICE.db.set("last", { live: S.live, acct: S.acct, runs: S.runs, seen: S.seen }).catch(() => {}), 1500); };
let picT = null; const savePics = () => { clearTimeout(picT); picT = setTimeout(() => ICE.db.set("pics", [...S.pics].filter(([k, v]) => v && !/^p[xv]:/.test(k) && (!k.startsWith("art:") || Object.values(((S.live || {}).look || {}).a || {}).includes(k)))).catch(() => {}), 1000); };
// the first hello brings a key of this phone's own, so a pairing code works once
const hi = () => say({ op: "hi", a: phoneName(), k: S.pair.next });
const phoneName = () => ios ? (/iPad/.test(navigator.userAgent) || navigator.platform === "MacIntel" ? "iPad" : "iPhone") : /Android/.test(navigator.userAgent) ? "Android phone" : "Browser";
async function say(q) {
  if (!ws || ws.readyState !== 1) return 0;
  q.n = S.n = Math.max(S.n + 1, Date.now()); q.mark = S.live && S.live.mark;
  ws.send(JSON.stringify({ t: "cmd", d: await ICE.seal(S.key, S.pair, q) }));
  return q.n;
}
function send(op, a, o = {}) {
  return new Promise((done) => {
    if (!S.on && !(S.stuck && (op === "shot" || op === "view"))) { if (!o.quiet) toast(S.stuck ? "ICE isn't responding. It needs a restart." : "Your PC isn't connected.", false); return done(false); }
    say({ op, a }).then((n) => {
      const end = (ok, x, o2) => { clearTimeout(t); S.busy.delete(n); if (o.why) o.why(ok, x); if (!o.quiet && x) toast(x, ok); done(ok && o2 && (o2.shot || o2.places || o2.opts || o2.page || o2.icons) ? o2 : ok); };
      const t = setTimeout(() => end(false, "No answer from ICE. Try again."), 12000);
      S.busy.set(n, end);
    });
  });
}
let toastT = null;
function toast(x, ok = true) { const e = $("toast"); const top = [...document.querySelectorAll("dialog[open]")].pop() || document.body; if (e.parentNode !== top) top.append(e); e.textContent = x; e.className = "on" + (ok ? "" : " no"); clearTimeout(toastT); toastT = setTimeout(() => { e.className = ""; }, 4200); }

// --- pieces ------------------------------------------------------------------------------------------------
function sw(on, label, change, off) {
  const b = h("button", { cls: "sw", role: "switch", "aria-checked": String(!!on), "aria-label": label, disabled: off });
  b.onclick = async () => { const to = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", String(to)); b.classList.add("wait"); const ok = await change(to); b.classList.remove("wait"); if (ok === false) b.setAttribute("aria-checked", String(!to)); };
  return b;
}
const bar = (f, c) => h("div", { cls: "bar", c }, h("i", { w: Math.round(100 * Math.min(1, Math.max(0, f))) + "%" }));
function ask(title, text, yes, more) {
  return new Promise((done) => {
    const d = h("dialog", { "aria-label": title }, h("div", { cls: "t" }, title), h("p", { cls: "s" }, text), more,
      h("div", { cls: "btns" }, h("button", { cls: "btn", on: { click: () => d.close() } }, "Cancel"), h("button", { cls: "btn main", on: { click: () => { d.returnValue = "y"; d.close("y"); } } }, yes)));
    d.onclose = () => { if (d.contains($("toast"))) document.body.append($("toast")); d.remove(); done(d.returnValue === "y"); };
    document.body.append(d); d.showModal();
  });
}
const none = (x) => h("div", { cls: "card none" }, x);

// --- pages --------------------------------------------------------------------------------------------------
const P = {};
P.home = () => {
  const L = S.live; if (!L) return [none(S.link === "on" && S.on ? "Waiting for ICE's first message." : "Nothing here yet. Open ICE on your PC.")];
  const g = L.game, may = L.may || {}, off = !S.on, q = L.queue || [], out = [];
  const text = S.link !== "on" ? "This phone isn't connected" : S.stuck ? "ICE is stuck" : off ? "Your PC is offline" : g.s === "bad" ? "The game has trouble" : g.s === "on" ? (g.who || "The game is open") : g.s === "closed" ? "The game is closed" : "The game is open";
  const sub = S.stuck && S.link === "on" ? ["Your PC is on, but ICE hasn't moved since ", h("span", { "data-m": "a", "data-at": S.seen }, ago(S.seen)), ". It needs a restart. What's below is from then."] : off ? ["Last heard ", h("span", { "data-m": "a", "data-at": S.seen }, ago(S.seen)), ". The PC is off, ICE is closed or the internet there is down. What's below is from then."] : g.s === "bad" ? [g.t[0].toUpperCase() + g.t.slice(1), g.u ? [" in ", live("u", g.u)] : ""] : g.s === "on" ? [g.map] : g.s === "off" ? ["No live link to the game."] : ["Start it on the PC, or from here."];
  const lk = ((L.look || {}).a || {}).logo, lp = lk && S.pics.get(lk);
  if (lp) out.push(h("img", { cls: "icelogo", src: "data:image/png;base64," + lp, alt: "ICE " + (L.ver || "") }));
  const who = h("div", { cls: "who" }); if (g.who) img("sprite:" + g.who, who);
  out.push(h("section", { cls: "card hero " + (off ? "off" : g.s === "bad" ? "bad" : g.s === "on" ? "" : "off") },
    h("div", { cls: "row" }, h("div", { cls: "grow" }, T(text, 15, "big"), h("div", { cls: "s" }, sub),
      !off && g.s === "on" && g.free !== null ? h("div", { cls: "s" }, `${g.free} bag slots free` + (g.drops ? ` · ${g.drops} drops on the ground` : "")) : null), g.who ? who : null),
    may.control || may.pic || may.bot ? h("div", { cls: "btns" }, !may.control ? null :
      h("button", { cls: "btn " + (L.auto ? "" : "main"), disabled: off, on: { click: () => send("auto", !L.auto) } }, L.auto ? "Pause automations" : "Resume automations"),
      may.restart && (g.s === "bad" || g.s === "closed") ? h("button", { cls: "btn", disabled: off, on: { click: restart } }, g.s === "closed" ? "Start the game" : "Restart the game") : null,
      may.pic ? h("button", { cls: "btn", disabled: off && !S.stuck, on: { click: () => watch("game") } }, "See the game") : null, may.bot ? h("button", { cls: "btn", disabled: off, on: { click: () => watch("bot") } }, "Bot view") : null) : null));
  const still = (k, at, cls) => off ? h("span", { cls: "n " + (cls || "") }, span(Math.max(0, k === "u" ? at - S.seen : S.seen - at))) : live(k, at, cls);      // offline: the clocks stop where they were
  const run = q.filter((i) => i.s === "running" && !i.n);
  if (run.length) out.push(H(off ? "Was running" : "Running now"), h("div", { cls: "stack" }, run.map((i) => h("div", { cls: "card ic", c: i.c }, h("div", { cls: "row" }, pic(i.i, i.t), h("div", { cls: "grow" }, T(i.t), h("div", { cls: "s" }, i.d)), still("b", i.b, "when")),
    i.e && !off ? h("div", { cls: "bar" }, h("i", { "data-b": i.b, "data-e": i.e })) : null, may.control ? h("div", { cls: "btns" }, h("button", { cls: "btn stop", disabled: off, on: { click: () => send("stop") } }, "Stop it")) : null))));
  const trip = q.filter((i) => i.n && i.s !== "off"), last = trip.length ? trip.filter((i) => i.s === "running" || i.st === "now") : [];      // Snowplow's trip, in the order it goes
  if (trip.length) out.push(H("Snowplow's trip"), h("div", { cls: "stack trip" }, trip.map((i) => h("div", { cls: "card ic row" + (i.st === "done" ? " dim" : ""), c: i.c }, h("span", { cls: "n step" }, String(i.n)), pic(i.i, i.t), h("div", { cls: "grow" }, T(i.t, 10), i.d ? h("div", { cls: "s" }, i.d) : null),
    h("span", { cls: "when" + (last.includes(i) ? " now" : "") }, i.st === "done" ? "✓" : last.includes(i) ? "now" : "")))));
  const next = q.filter((i) => !i.n && !["running", "off"].includes(i.s)), order = { due: 0, held: 1, soon: 2, waiting: 3 };
  next.sort((a, b) => (order[a.s] ?? 4) - (order[b.s] ?? 4) || (a.u || 9e12) - (b.u || 9e12));
  const few = S.open.has("next") ? next : next.slice(0, 7);
  out.push(H(off ? "Was up next" : "Up next"), next.length ? h("div", { cls: "stack" }, few.map((i) => h("div", { cls: "card ic row", c: i.c }, pic(i.i, i.t), h("div", { cls: "grow" }, T(i.t), i.d ? h("div", { cls: "s" }, i.d) : null),
    i.s === "due" ? h("span", { cls: "when now" }, "due") : i.u ? still("u", i.u, "when" + (i.s === "held" ? " held" : "")) : h("span", { cls: "when" }, i.s === "held" ? "held" : "")))) : none("Nothing is planned."),
    next.length > 7 ? h("div", { cls: "btns" }, h("button", { cls: "btn", on: { click: () => { flip("next"); } } }, S.open.has("next") ? "Show fewer" : `Show all ${next.length}`)) : null);
  return out;
};
async function restart() { const closed = S.live.game.s === "closed"; if (await ask(closed ? "Start the game?" : "Restart the game?", "ICE opens it through Steam, picks the character you were on and carries on. It takes about 2 minutes.", closed ? "Start" : "Restart")) send("restart"); }
const flip = (k) => { S.open.has(k) ? S.open.delete(k) : S.open.add(k); draw(true); };

P.account = () => {
  const A = S.acct; if (!A || !A.chars.length) return [none("Waiting for a save from ICE.")];
  const me = S.live && S.live.game.who, out = [];
  out.push(h("div", { cls: "card s" }, A.src === "live" ? "Read from the game " : "From your cloud save ", A.at > 1e9 ? h("span", { "data-m": "a", "data-at": A.at }, ago(A.at)) : null, A.resets.daily ? [" · daily reset in ", live("u", A.resets.daily)] : ""));
  if (A.info) out.push(...lookup(A));
  out.push(H("Currencies"), h("div", { cls: "chips" }, A.wallet.map((w) => { const i = h("span", {}, w.g || ""); if (w.i) { const p = S.pics.get(w.i); if (p) i.replaceChildren(h("img", { src: "data:image/png;base64," + p, alt: "" })); else img(w.i, i); } if (w.cp) return h("div", { cls: "chip purse", c: w.c }, h("span", { cls: "s" }, w.l), w.cp.map(({ i: k, n: c }) => { const e = h("span", { cls: "coin" }), q = h("span", {}); img(k, q); e.append(q, h("b", { cls: "n" }, String(c))); return e; }));
    return h("div", { cls: "chip" + (w.gr ? " green" : ""), c: w.c }, i, h("span", { cls: "s" }, w.l), h("b", { cls: "n" }, w.v)); })));
  for (const c of A.cards) out.push(H(c.t), h("div", { cls: "card", c: c.c }, c.rows.map((r) => h("div", { cls: "line" }, h("div", { cls: "row" }, r.i ? pic(r.i, r.n) : null, h("div", { cls: "grow" }, h("div", { cls: "row" }, h("span", { cls: "t grow" }, r.n), h("span", { cls: "s" }, r.r), r.ok ? h("span", { cls: "when now" }, "ready") : r.u ? live("u", r.u, "when") : null), bar(r.f, c.c)))))));
  out.push(H("Characters"), h("div", { cls: "two" }, A.chars.map((c) => { const f = h("div", { cls: "face" }); if (S.pics.get(c.p)) img(c.p, f); else { img(c.p, f); if (!f.firstChild) img(c.i, f); }
    return h("button", { cls: "card char" + (c.n === me ? " me" : ""), c: c.col, "aria-label": c.n, on: { click: () => person(c.n) } }, f, T(c.n, 10), h("div", { cls: "tag" }, `Lv ${c.lv} ${c.cls}`), h("div", { cls: "s" }, c.what ? `${c.act}: ${c.what}` : c.act), h("div", { cls: "s" }, c.map), c.n === me ? h("div", { cls: "afk" + (S.on ? " on" : "") }, S.on ? "Playing" : "Was playing") : c.since ? h("div", { cls: "afk" }, "AFK ", live("b", c.since)) : null); })));
  return out;
};

// --- one character (1.164.42) ------------------------------------------------------------------------------
function pane(name, cls) {
  const d = h("dialog", { cls: "sheet " + (cls || ""), "aria-label": name }), body = h("div", { cls: "in" });
  d.append(body); d.onclose = () => { if (d.contains($("toast"))) document.body.append($("toast")); d.remove(); d.gone = true; };
  d.leave = async () => { if (!d.dirty || !d.dirty() || await ask("Leave without saving?", "Your changes aren't in ICE yet.", "Leave")) d.close(); };
  d.addEventListener("click", (e) => { if (e.target === d) d.leave(); }); d.addEventListener("cancel", (e) => { if (e.target === d && d.dirty && d.dirty()) { e.preventDefault(); d.leave(); } });
  document.body.append(d); d.showModal(); d.put = (...x) => { body.replaceChildren(...x.flat(3).filter(Boolean)); d.scrollTop = 0; tick(); }; return d;
}
const shut = (d) => h("button", { cls: "x", "aria-label": "Close", on: { click: () => d.leave() } }, "✕");
function person(name) {
  const d = pane(name); let was = "";
  d.redo = () => {
  const c = S.acct.chars.find((x) => x.n === name), me = S.live && S.live.game.who, on = name === me, may = (S.live && S.live.may) || {}, off = !S.on || !may.chars, f = h("div", { cls: "face" });
  if (!c) return;
  img(c.p, f); if (!f.firstChild) img(c.i, f);
  const busy = S.live && S.live.queue.some((i) => i.s === "running"), aa = S.live && S.live.game.aa;
  const sig = JSON.stringify([S.on, me, may, off, busy, aa, c]); if (sig === was || d.querySelector(".sw.wait")) return; was = sig;
  d.put(h("div", { cls: "row top" }, f, h("div", { cls: "grow" }, T(c.n, 14), h("div", { cls: "tag", c: c.col }, `Lv ${c.lv} ${c.cls}`), h("div", { cls: "s" }, (c.what ? `${c.act}: ${c.what}` : c.act) + " · " + c.map), on ? h("div", { cls: "afk" + (S.on ? " on" : "") }, S.on ? "Playing" : "Was playing") : c.since ? h("div", { cls: "afk" }, "AFK ", live("b", c.since)) : null), shut(d)),
    may.chars === undefined ? h("p", { cls: "s" }, "Moving characters needs a newer ICE on your PC.") : !may.chars ? h("p", { cls: "s" }, "Moving characters is off. You can allow it on ICE's Defrost page.") : [
      on ? (aa === null || aa === undefined ? null : h("div", { cls: "line row" }, h("div", { cls: "grow" }, h("div", { cls: "t" }, "Auto"), h("div", { cls: "s" }, aa ? "Fighting on their own" : "Standing still, or skilling")), sw(aa, "Auto", async (to) => (await ask(to ? "Turn Auto on?" : "Turn Auto off?", to ? `${name} goes after monsters.` : `${name} stops fighting.`, to ? "Turn on" : "Turn off")) && send("mode", { on: to }), off || busy))) : null,
      h("div", { cls: "btns" }, on ? null : h("button", { cls: "btn main", disabled: off || busy, on: { click: async () => { if (await ask(`Play ${name}?`, "ICE switches to them, sends their AFK gains to storage and turns Auto on if they're fighting.", "Play")) { d.close(); send("play", { n: name }); } } } }, "Play them"),
        h("button", { cls: "btn", disabled: off || busy, on: { click: () => trip(d, name) } }, "Send somewhere")),
      busy ? h("p", { cls: "s" }, "An automation is running. This works again when it's done.") : null]);
  };
  d.redo();
}
async function trip(d, name) {
  const back = h("button", { cls: "x", "aria-label": "Back", on: { click: () => { d.close(); person(name); } } }, "‹"), hd = h("div", { cls: "row top" }, back, h("div", { cls: "grow" }, T("Send " + name, 13), h("div", { cls: "s" }, "Where to?")), shut(d));
  d.redo = null; d.put(hd, none("Asking the game which maps are open…"));
  const o = await send("places", name); if (d.gone) return;
  if (!o || !o.places) { d.put(hd, none("That didn't work. Close this and try again.")); return; }
  const A = o.places.rows, box = h("input", { cls: "find", placeholder: "Find a map or monster", "aria-label": "Find a map or monster", autocomplete: "off", autocorrect: "off", spellcheck: "false" }), list = h("div", {});
  const go = async (r, t) => {
    const me = S.live && S.live.game.who, other = name !== me && me; let ret = !!other;
    const more = other ? h("div", { cls: "line row" }, h("div", { cls: "grow" }, h("div", { cls: "t" }, `Then back to ${me}`), h("div", { cls: "s" }, `${name} carries on while away.`)), sw(true, `Then back to ${me}`, async (to) => { ret = to; return true; })) : null;
    if (!(await ask(`Send ${name} to ${r.n}?`, t ? `To ${t.do[0].toLowerCase() + t.do.slice(1)}. AFK gains go to storage.` : "They just go there. AFK gains go to storage.", "Send", more))) return;
    d.close(); send("send", { n: name, m: r.m, raw: t ? t.raw : "Nothing", back: ret });
  };
  const card = (r) => h("div", { cls: "card place" }, h("div", { cls: "row" }, h("div", { cls: "t grow" }, r.n), h("span", { cls: "when" }, r.town ? "Town" : "W" + r.w)), r.who.length ? h("div", { cls: "s" }, "Here: " + r.who.join(", ")) : null,
    h("div", { cls: "todo" }, r.t.map((t) => h("button", { cls: "do", on: { click: () => go(r, t) } }, pic(t.i, t.do), h("span", {}, t.do))), h("button", { cls: "do", on: { click: () => go(r, null) } }, h("span", {}, "Just go there"))));
  const show = () => {
    const q = box.value.trim().toLowerCase();
    if (q) { const hit = A.filter((r) => r.n.toLowerCase().includes(q) || r.t.some((t) => t.do.toLowerCase().includes(q))).slice(0, 30); return list.replaceChildren(...(hit.length ? hit.map(card) : [none("No open map matches that.")])); }
    const near = A.filter((r) => r.who.some((w) => w !== name) && !r.town);
    list.replaceChildren(...(near.length ? [H("Where the others are"), ...near.map(card)] : []), H("All open maps"), ...[1, 2, 3, 4, 5, 6, 7].filter((w) => A.some((r) => r.w === w)).map((w) => { const e = h("details", { cls: "world" }, h("summary", { cls: "row" }, h("span", { cls: "t grow" }, "World " + w), h("span", { cls: "when" }, `${A.filter((r) => r.w === w).length} maps`))); e.addEventListener("toggle", () => { if (e.open && e.children.length < 2) e.append(...A.filter((r) => r.w === w).map(card)); }); return e; }));
  };
  box.oninput = show; d.put(hd, o.places.sure ? null : h("p", { cls: "s" }, "ICE couldn't check which maps are open to them, so some may not work."), box, list); show();
}

// --- info pages (1.164.45): ICE works them out, this draws them ------------------------------------------------
const eye = "IntersectionObserver" in window ? new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { eye.unobserve(e.target); img(e.target.dataset.want, e.target); } }, { rootMargin: "300px" }) : null;
function shy(key, name) {                                           // a picture that's only asked for once it's near the screen
  const b = h("span", { cls: "pic", "aria-hidden": "true" }, (name || "?").trim().slice(0, 1).toUpperCase());
  if (key) { if (S.pics.get(key) || !eye) img(key, b); else { b.dataset.want = key; eye.observe(b); } } return b;
}
const KIND = { good: "var(--good)", warn: "var(--warn)", bad: "var(--bad)", faint: "var(--faint)" };
// --- ICE's own pages (1.164.86): ICE reads the page and sends what's on it, this draws it. See ice_phone_pages.py ---------
const near = new IntersectionObserver((es) => { const k = es.filter((e) => e.isIntersecting && !e.target.firstChild).map((e) => (near.unobserve(e.target), e.target)); if (k.length) { cards.push(...k); clearTimeout(cardT); cardT = setTimeout(fetchCards, 40); } }, { rootMargin: "500px 0px" });
let cards = [], cardT = null, cardBusy = false;
async function fetchCards() {
  if (cardBusy) return; cardBusy = true;
  try {
    while (cards.length) {
      cards = cards.filter((e) => e.isConnected && !e.firstChild); const part = cards.slice(0, 12); if (!part.length) break;
      const o = await send("icons", [...new Set(part.map((e) => e.dataset.px))], { quiet: true }); if (!o || !o.icons) { cards = []; break; }
      for (const e of part) { const p = o.icons[e.dataset.px]; if (p) e.append(h("img", { src: `data:image/${p.startsWith("/9j") ? "jpeg" : "png"};base64,` + p, alt: "" })); else if (p === "") cards = cards.filter((x) => x !== e); }
    }
  } finally { cardBusy = false; if (cards.length) { clearTimeout(cardT); cardT = setTimeout(fetchCards, 200); } }
}
const shot2 = (b, cls) => { const e = h("span", { cls: cls + " px", "data-px": b.p, style: `width:${b.w}px;aspect-ratio:${b.w}/${b.h}` }); near.observe(e); return e; };
const hex6 = (c) => /^#[0-9a-f]{6}$/i.test(c || "") ? c : null;
function words(b) {
  const e = h("div", { cls: "w" + (b.a ? " a" + b.a : ""), style: `font-size:${Math.max(12, Math.min(24, b.s * 1.42)).toFixed(1)}px;${hex6(b.c) ? "color:" + b.c + ";" : ""}${b.b ? "font-weight:700;" : ""}${hex6(b.g) ? `background:${b.g};padding:1px 8px;border-radius:9px` : ""}` });
  if (typeof b.x === "string") e.append(b.x);
  else for (const [x, c, bold] of b.x) e.append(hex6(c) || bold ? h("span", { style: `${hex6(c) ? "color:" + c + ";" : ""}${bold ? "font-weight:700" : ""}` }, x) : x);
  return e;
}
const said = (x) => (typeof x === "string" ? x : (x || []).map((p) => p[0]).join(""));
const brief = (b) => b.k === "card" && b.b.length <= 3 && b.b.every((x) => x.k === "i" || (x.k === "t" && said(x.x).length < 34));
const pairs = (list) => {                                                                 // small cards that follow each other go side by side
  const out = []; for (const b of list || []) { const l = out[out.length - 1], kind = b.k === "p" && b.w < 260 ? 1 : brief(b) ? 2 : 0; if (kind) { if (l && l.run === kind) l.b.push(b); else out.push({ k: "flow", run: kind, w: 100, b: [b] }); } else out.push(b); }
  return out.map((b) => (b.run && b.b.length < 2 ? b.b[0] : b));
};
function blocks(list, on, flow) {
  return (flow ? list : pairs(list)).map((b) => {
    switch (b.k) {
      case "t": return words(b);
      case "i": return shot2(b, "ii");
      case "p": { const e = shot2(b, "pp"); if (b.n !== undefined) { e.setAttribute("role", "button"); e.tabIndex = 0; e.onclick = (ev) => { const r = e.getBoundingClientRect(); on.tap(b.n, (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height, e); }; } return e; }
      case "sp": return h("span", { cls: "sp" });
      case "bar": return bar(b.f, hex6(b.c));
      case "set": return h("div", { cls: "set" + (b.v ? " on" : "") }, h("i", {}), b.x);
      case "row": return h("div", { cls: "rw" }, blocks(b.b, on));
      case "col": return h("div", { cls: "cl" }, blocks(b.b, on));
      case "card": return h("div", { cls: "cd", c: hex6(b.c) }, blocks(b.b, on));
      case "flow": { const pics = b.b.every((x) => x.k === "p" || x.k === "i"), small = pics && b.b.every((x) => x.w < 260), long = b.b.some((x) => x.k === "card" && x.b.some((y) => y.k === "t" && y.s >= 13 && typeof y.x === "string" && y.x.length > 6)); return h("div", { cls: small ? "fl few" : "fl", style: small ? null : `grid-template-columns:repeat(auto-fit,minmax(min(100%,${pics ? 300 : Math.max(long ? 150 : 100, Math.min(330, b.w * .62))}px),1fr))` }, blocks(b.b, on, true)); }
      case "tabs": return h("div", { cls: "tabs" }, b.o.map((t, i) => h("button", { cls: "do" + (i === b.on ? " on" : ""), "aria-label": t, "aria-pressed": String(i === b.on), on: { click: () => i !== b.on && on.tab(b.n, i) } }, b.i && b.i[i] ? shot2({ p: b.i[i], w: 34, h: 34 }, "ii") : h("span", {}, t))));
      case "who": return h("div", { cls: "tabs" }, b.o.map((t, i) => h("button", { cls: "do" + (i === b.on ? " on" : ""), "aria-pressed": String(i === b.on), on: { click: () => on.who(i) } }, h("span", {}, t))));
      case "pick": return picks(b, on);
      case "table": return tableOf(b);
      default: return null;
    }
  });
}
function picks(b, on) {                                                                   // a list to choose from: closed until it's wanted
  const now1 = b.o.find((o) => o[0] === b.on), box = h("input", { cls: "find", placeholder: "Search", "aria-label": "Search", autocomplete: "off", autocorrect: "off", spellcheck: "false" }), list = h("div", { cls: "todo" });
  const show = () => { const q = box.value.trim().toLowerCase(); list.replaceChildren(...b.o.filter((o) => !q || o[1].toLowerCase().includes(q)).map((o) => h("button", { cls: "do" + (o[0] === b.on ? " on" : ""), on: { click: () => on.pick(b.n, o[0]) } }, h("span", {}, o[1])))); }; box.oninput = show; show();
  return h("details", { cls: "cd picks", open: !now1 }, h("summary", { cls: "t" }, now1 ? now1[1] : "Choose one"), b.o.length > 14 ? box : null, list);
}
function tableOf(b) {
  const box = h("div", { cls: "tb" }); let n = 0;
  const more = h("button", { cls: "btn", on: { click: () => add() } }), add = () => { box.append(...b.r.slice(n, n + 60).map((r) => h("div", { cls: "tr" }, h("div", { cls: "t" }, r[0]), h("div", { cls: "s" }, r.slice(1).map((v, i) => v ? h("span", {}, b.h[i + 1] ? h("i", {}, b.h[i + 1] + " ") : null, v) : null))))); n += 60; more.hidden = n >= b.r.length; more.textContent = `Show more (${b.r.length - n} left)`; };
  add(); return h("div", {}, box, more);
}
const allPages = () => ((S.acct && S.acct.info) || []).filter((g) => g.pages);
function group(g) {                                                                       // the pages of one world
  const d = pane(g.n, "info"); d.put(h("div", { cls: "row top" }, pic(g.i, g.n), h("div", { cls: "grow" }, T(g.n, 13)), shut(d)),
    h("div", { cls: "two look" }, g.pages.map(([id, n, i]) => h("button", { cls: "card row", c: g.c, on: { click: () => own(g, id, n, i) } }, pic(i, n), T(n, 9)))));
}
function own(g, id, n, i, steps0) {
  if (id.startsWith("m:")) return look({ id, n, i, c: g.c });
  const d = pane(n, "info own"); let steps = steps0 || [], body = h("div", { cls: "pg" }), turn = 0, at = 0, again = 0;
  const load = async (quiet) => {
    const me = ++turn; if (!quiet) body.classList.add("wait"); if (!body.firstChild) body.append(none("Asking ICE…"));
    const o = await send("info", { id, do: steps }); if (d.gone || me !== turn) return; body.classList.remove("wait");
    if (!o || !o.page) { if (!at) body.replaceChildren(none("That didn't work. Try the arrow at the top.")); return; }
    if (o.page.go) return away(o.page.go);
    const was = [...body.querySelectorAll(".tabs")].map((e) => e.scrollLeft), y = d.scrollTop;
    body.replaceChildren(...blocks(o.page.b, on).flat(3).filter(Boolean)); if (!body.firstChild) body.append(none("Nothing on this page yet. Open it on your PC once, or load your save."));
    if (o.page.more) body.append(h("p", { cls: "s" }, "There's more on this page in ICE.")); [...body.querySelectorAll(".tabs")].forEach((e, k) => { e.scrollLeft = was[k] || 0; }); d.scrollTop = y; at = now();
    if (o.page.wait && again++ < 12) setTimeout(() => { if (!d.gone && me === turn && !document.hidden) load(true); }, 1500);
  };
  const away = (to) => { const G = allPages().find((x) => x.pages.some((p) => p[0] === to)), p = G && G.pages.find((x) => x[0] === to); if (p) own(G, p[0], p[1], p[2]); };
  const on = {
    who: (i2) => { steps = [["who", 0, i2]]; again = 0; load(); },
    pick: (k, i2) => { steps = steps.filter((s) => s[0] !== "pick" || s[1] !== k).concat([["pick", k, i2]]); again = 0; load(); },
    tab: (k, i2) => { again = 0; steps = steps.filter((s) => s[0] === "who" || (s[0] === "tab" && s[1] < k)).concat([["tab", k, i2]]); load(); },
    tap: async (k, x, y, e) => {
      if (e) e.classList.add("hit"); const o = await send("info", { id, do: [...steps, ["tap", k, +x.toFixed(4), +y.toFixed(4)]] }); if (e) e.classList.remove("hit"); if (d.gone || !o || !o.page) return;
      if (o.page.go) return away(o.page.go);
      if (o.page.sub === undefined) { const y2 = d.scrollTop; body.replaceChildren(...blocks(o.page.b, on).flat(3).filter(Boolean)); d.scrollTop = y2; return; }
      const w = pane(o.page.sub || n, "info own"); w.put(h("div", { cls: "row top" }, h("div", { cls: "grow" }, T(o.page.sub || n, 13)), shut(w)), h("div", { cls: "pg" }, blocks(o.page.b, { tab: () => {}, tap: () => {} })));
    } };
  d.put(h("div", { cls: "row top" }, pic(i, n), h("div", { cls: "grow" }, T(n, 13)), h("button", { cls: "x", "aria-label": "Refresh", on: { click: () => load() } }, "↻"), shut(d)), body);
  load();
}
function lookup(A) {                                                                      // everything there is to look up, with a search
  const G = A.info.filter((p) => !p.at), box = h("input", { cls: "find", placeholder: "Find a page", "aria-label": "Find a page", autocomplete: "off", autocorrect: "off", spellcheck: "false", value: S.find || "" }), list = h("div", { cls: "two look" });
  const card = (g, id, n, i, go) => h("button", { cls: "card row", c: g.c, on: { click: go } }, pic(i, n), h("div", { cls: "grow" }, T(n, 9), id === "in" ? h("div", { cls: "s" }, g.n) : null));
  const show = () => { const q = (S.find = box.value).trim().toLowerCase(); list.replaceChildren(...(q ? G.flatMap((g) => g.pages ? g.pages.filter(([, n]) => n.toLowerCase().includes(q)).map(([id, n, i]) => card(g, "in", n, i, () => own(g, id, n, i))) : g.n.toLowerCase().includes(q) ? [card(g, "", g.n, g.i, () => look(g))] : [])
    : G.map((g) => card(g, "", g.n, g.i, () => g.pages ? group(g) : look(g))))); if (!list.firstChild) list.append(none("No page is called that.")); };
  box.oninput = show; show(); return [H("Look it up"), G.some((g) => g.pages) ? box : null, list];
}

function look(p, first) {
  const d = pane(p.n, "info"), ids = p.tabs ? p.tabs.map((t) => Array.isArray(t) ? t : ["m:" + t, t]) : [[p.id, p.n]], kept = {};
  const go = async (id) => {
    const tabs = p.tabs ? h("div", { cls: "tabs" }, ids.map(([k, t]) => h("button", { cls: "do" + (k === id ? " on" : ""), "aria-pressed": String(k === id), on: { click: () => k !== id && go(k) } }, h("span", {}, t)))) : null, x = tabs ? (d.querySelector(".tabs") || {}).scrollLeft || 0 : 0;
    const again = h("button", { cls: "x", "aria-label": "Refresh", on: { click: () => { delete kept[id]; go(id); } } }, "↻"), hd = h("div", { cls: "row top" }, pic(p.i, p.n), h("div", { cls: "grow" }, T(p.n, 13)), again, shut(d)), put = (...b) => { d.put(hd, tabs, ...b); if (tabs) tabs.scrollLeft = x; };
    d.at = id;
    if (!kept[id]) { put(none("Asking ICE…")); const o = await send("info", id); if (d.gone || d.at !== id) return; if (!o || !o.page) return put(none("That didn't work. Try the arrow at the top.")); kept[id] = o.page; }
    const G = kept[id], box = G.find ? h("input", { cls: "find", placeholder: "Search", "aria-label": "Search", autocomplete: "off", autocorrect: "off", spellcheck: "false" }) : null, list = h("div", {});
    const tile = (r) => h("div", { cls: "tile" }, shy(r.i, r.n), h("b", { cls: "n" }, r.v), h("span", {}, r.n));
    const line = (r, i, all) => [r.g && (!i || all[i - 1].g !== r.g) ? h("div", { cls: "grp" }, r.g) : null, h("div", { cls: "line row", c: KIND[r.k] || "var(--text)" }, r.i ? shy(r.i, r.n) : null, h("div", { cls: "grow" }, h("div", { cls: "t" }, r.n), r.s ? h("div", { cls: "s" }, r.s) : null), r.r ? h("b", { cls: "big n" }, r.r) : null)];
    const show = () => {
      const q = box ? box.value.trim().toLowerCase() : "", hit = (r) => !q || r.n.toLowerCase().includes(q) || (r.s || "").toLowerCase().includes(q) || (r.g || "").toLowerCase().includes(q);
      const parts = G.secs.map((s) => { const all = (s.tiles || s.rows).filter(hit); if (!all.length) return null; const body = h("div", { cls: s.tiles ? "tiles" : "box" }), cut = s.tiles ? 120 : 40; let n = 0;
        const more = h("button", { cls: "btn", on: { click: () => add() } }), add = () => { const part = all.slice(n, n + cut); body.append(...(s.tiles ? part.map(tile) : part.flatMap((r, i) => line(r, n + i, all)).filter(Boolean))); n += part.length; more.textContent = `Show more (${all.length - n} left)`; more.hidden = n >= all.length; }; add();
        return [h("div", { cls: "with" }, H(s.t), h("span", { cls: "s cnt" }, q ? `${all.length} found` : s.x || "")), body, more]; }).filter(Boolean);
      if (G.notes) return list.replaceChildren(...G.notes.map((n, i) => h("details", { cls: "card note", open: i === 0 }, h("summary", { cls: "row" }, h("div", { cls: "grow" }, h("div", { cls: "t" }, n.t), h("div", { cls: "s" }, n.x))),
        h("div", {}, n.p.map((s) => [s.h ? h("div", { cls: "grp" }, s.h) : null, s.l.length ? h("ul", {}, s.l.map((x) => h("li", {}, x))) : null]), n.u && n.u.startsWith("https://store.steampowered.com/") ? h("a", { href: n.u, target: "_blank", rel: "noopener" }, "Read it on Steam") : null))));
      list.replaceChildren(...(parts.length ? parts.flat() : [q ? none("Nothing matches that.") : G.todo && G.todo.length ? "" : none("Nothing here yet.")]));
    };
    if (box) box.oninput = show;
    put(G.stats && G.stats.length ? h("div", { cls: "chips" }, G.stats.map(([l, v]) => h("div", { cls: "chip", c: p.c }, h("span", { cls: "s" }, l), h("b", { cls: "n" }, v)))) : null,
      G.todo && G.todo.length ? h("details", { cls: "card todos", open: G.todo.length < 4 }, h("summary", { cls: "t" }, "What to do next"), h("div", {}, G.todo.map(([x, k]) => h("div", { cls: "line s", c: KIND[k] || "var(--line)" }, x)))) : null, box, list); show();
  };
  go(first || ids[0][0]);
}

// --- an automation's settings (1.164.43): ICE sends the list, this only draws it --------------------------------
async function options(b) {
  const d = pane(b.id + " settings", "opts"), hd = h("div", { cls: "row top" }, pic(b.i, b.id), h("div", { cls: "grow" }, T(b.id, 13), h("div", { cls: "s" }, "Settings")), shut(d));
  let F = null, draft = {}; d.dirty = () => Object.keys(draft).length > 0;
  d.put(hd, none("Asking ICE…"));
  const o = await send("opts", b.id); if (d.gone) return;
  if (!o || !o.opts) return d.put(hd, none("That didn't work. Close this and try again."));
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const list = h("div", {}), foot = h("div", { cls: "btns save" });
  const show = () => {
    const rows = new Map(F.groups.flatMap((g) => g.rows).map((r) => [r.k, r])), val = (r) => r.k in draft ? draft[r.k] : r.v;
    const seen = (r) => { if (!r.when) return true; const p = rows.get(r.when[0]); return !p || (seen(p) && r.when[1].includes(val(p))); };
    const set = (r, v, stay) => { if (same(v, r.v)) delete draft[r.k]; else draft[r.k] = v; stay ? bar2() : show(); };
    const bar2 = () => { const n = Object.keys(draft).length; foot.hidden = !n; foot.replaceChildren(h("button", { cls: "btn", on: { click: () => { draft = {}; show(); } } }, "Undo"), h("button", { cls: "btn main", disabled: !S.on, on: { click: save } }, `Save ${n} change${n === 1 ? "" : "s"}`)); };
    const what = (r) => h("div", { cls: "grow" }, h("div", { cls: "t" }, r.l), r.note ? h("div", { cls: "s" }, r.note) : null);
    const draw1 = (r) => {
      const v = val(r), cls = "line opt" + (r.k in draft ? " new" : "");
      if (r.t === "b") return h("div", { cls: cls + " row" }, what(r), sw(v, r.l, async (to) => { set(r, to); return true; }));
      if (r.t === "n") {
        const whole = Number.isInteger(r.st) && Number.isInteger(r.lo), fix = (x) => { x = Math.min(r.hi, Math.max(r.lo, x)); return whole ? Math.round(x) : Math.round(x * 100) / 100; };
        const box = h("input", { value: String(v), inputmode: whole ? "numeric" : "decimal", "aria-label": r.l, autocomplete: "off" });
        const step = (by) => { const x = fix(Number(box.value.replace(",", ".")) + by || r.lo); box.value = String(x); set(r, x, true); };
        box.onchange = () => { const x = Number(box.value.trim().replace(",", ".")); set(r, box.value.trim() && !Number.isNaN(x) ? fix(x) : r.v); }; box.onfocus = () => box.select();
        return h("div", { cls: cls + " row wrap" }, what(r), h("div", { cls: "num" }, h("button", { "aria-label": "Less", on: { click: () => step(-r.st) } }, "−"), box, h("button", { "aria-label": "More", on: { click: () => step(r.st) } }, "+"), r.u ? h("span", { cls: "s" }, r.u) : null));
      }
      if (r.t === "a") { const box = h("input", { cls: "amt", value: String(v), "aria-label": r.l, autocomplete: "off", autocapitalize: "characters", spellcheck: "false" }); box.onchange = () => set(r, box.value.trim() || r.v); box.onfocus = () => box.select(); return h("div", { cls: cls + " row wrap" }, what(r), box); }
      if (r.t === "c") { const s = h("select", { "aria-label": r.l }, r.o.map(([c, w], i) => h("option", { value: String(i) }, w))), at = r.o.findIndex(([c]) => c === v); s.value = String(at); s.onchange = () => set(r, r.o[+s.value][0]); return h("div", { cls }, what(r), s); }
      if (r.t === "m") return h("div", { cls }, what(r), h("div", { cls: "picks" }, r.o.map(([c, w]) => { const on = v.includes(c); return h("button", { cls: "do" + (on ? " on" : ""), "aria-pressed": String(on), on: { click: () => set(r, r.o.map((x) => x[0]).filter((x) => x === c ? !on : v.includes(x))) } }, h("span", {}, w)); })));
      return null;                                                      // a kind this Defrost doesn't know yet
    };
    const y = d.scrollTop; list.replaceChildren(...F.groups.map((g) => [g.t, g.rows.filter(seen)]).filter((g) => g[1].length).flatMap(([t, rs]) => [H(t), h("div", { cls: "box" }, rs.map(draw1))])); bar2(); d.scrollTop = y;
  };
  const save = async () => {
    foot.querySelectorAll("button").forEach((e) => { e.disabled = true; });
    const r = await send("opt", { id: b.id, set: draft }); if (d.gone) return;
    if (r && r.opts) { F = r.opts; draft = {}; } show();
  };
  const plan = b.pg ? h("button", { cls: "card ic row open", c: "var(--mint)", on: { click: () => own({ c: "#a78bfa" }, b.pg, b.id, b.i) } }, h("div", { cls: "grow" }, h("div", { cls: "t" }, "See what it's doing"), h("div", { cls: "s" }, "Its board, its plans and how it's going")), h("span", { cls: "s" }, "›")) : null;
  F = o.opts; d.put(hd, plan, list, foot); show();
}

// --- the game's picture -------------------------------------------------------------------------------------
function watch(kind) {
  const may = (S.live && S.live.may) || {};
  if (!may.view) return watchOld();
  kind = typeof kind === "string" ? kind : may.pic ? "game" : "bot";
  // --- the live picture (1.164.86): ICE streams, this says what it has seen, so nothing piles up on the way
  const d = pane("Live picture", "game"), cv = h("canvas", { width: 960, height: 540, role: "img", "aria-label": "The live picture" }), at = h("span", { cls: "s grow" }, "Connecting…"), hold = h("div", { cls: "hold" }, "");
  let save = !!S.look.save, last = 0, seen = 0, drawn = 0, times = [], busy = false, next = [], stop = false, title = "";
  const x = cv.getContext("2d", { alpha: false }), fr = h("div", { cls: "frame" }, cv, hold), box = h("div", {});
  const start = () => { seen = drawn = 0; times = []; last = now(); next = []; if (S.on || S.stuck) send("view", { k: kind, save }, { quiet: true, why: (ok, w) => { if (!ok && !d.gone) note(w || "ICE didn't answer."); } }); };
  const note = (t) => { hold.textContent = t || ""; fr.classList.toggle("dim", !!t); };
  const show = async () => {
    if (busy || !next.length) return; busy = true; const f = next.shift();
    try {
      const p = await ICE.picture(S.key, S.pair, f); if (p.k !== kind || d.gone) return;
      if (p.at && p.n !== drawn + 1) { if (p.n > drawn + 1) start(); return; }                                    // it builds on one that's missing
      const im = self.createImageBitmap ? await createImageBitmap(p.jpg) : await new Promise((ok, no) => { const i = new Image(), u = URL.createObjectURL(p.jpg); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = no; i.src = u; });
      if (cv.width !== p.s[0] || cv.height !== p.s[1]) { cv.width = p.s[0]; cv.height = p.s[1]; }
      x.drawImage(im, ...(p.at || [0, 0])); if (im.close) im.close(); drawn = p.n; note("");
      if (p.x !== title) { title = p.x; name.replaceChildren(T(kind === "bot" ? title || "Bot view" : "The game", 13)); }
      const t = now(); times.push(t); while (times.length && t - times[0] > 3) times.shift(); last = t;
    } catch (_) { /* a picture for another view, or cut off */ } finally { busy = false; if (next.length) show(); }
  };
  const name = h("div", { cls: "grow" }, T(kind === "bot" ? "Bot view" : "The game", 13));
  S.eye = {
    frame: (f) => { if (d.gone || stop) return; seen++; last = now(); if (seen % 2 === 0) say({ op: "view", a: { seen } }); next.push(f); show(); },
    why: (k, w) => { if (k === kind && !d.gone) { note(w); last = now(); } },
  };
  // a picture that hasn't changed isn't sent again, so quiet isn't an error; it says it's still here every few seconds
  const beat = setInterval(() => {
    if (d.gone) return;
    const live = S.link === "on" && (S.on || S.stuck); if (!live) note(S.link !== "on" ? "This phone isn't connected." : "Your PC is offline.");
    else if (!document.hidden) { say({ op: "view", a: { seen } }); if (now() - last > (kind === "bot" ? 15 : 6)) start(); }
    const n = times.filter((t) => now() - t < 3).length / 3;
    at.textContent = !live ? "" : !drawn ? "Waiting for the first picture…" : n < .4 ? (kind === "bot" ? "Live. It moves when the bot does." : "Live") : `Live, ${n < 10 ? n.toFixed(n < 3 ? 1 : 0) : Math.round(n)} pictures a second`;
  }, 1500);
  d.redo = () => { if (S.on && S.link === "on" && now() - last > 3) start(); };
  d.addEventListener("close", () => { stop = true; clearInterval(beat); S.eye = null; if (S.on) say({ op: "view", a: { go: 0 } }); });
  const full = h("button", { cls: "btn", on: { click: () => { d.classList.toggle("big"); } } }, "Fill the screen");
  cv.onclick = () => d.classList.toggle("big");
  const pick = () => { box.replaceChildren(h("div", { cls: "seg" }, [["game", "The game", may.pic], ["bot", "Bot view", may.bot]].map(([k, n, ok]) => h("button", { cls: "do" + (k === kind ? " on" : ""), disabled: !ok, "aria-pressed": String(k === kind), on: { click: () => { if (k === kind) return; kind = k; title = ""; name.replaceChildren(T(n, 13)); x.fillStyle = "#0b1120"; x.fillRect(0, 0, cv.width, cv.height); note("One moment…"); pick(); start(); } } }, h("span", {}, n))))); };
  pick();
  d.put(h("div", { cls: "row top" }, name, shut(d)), box, fr, h("div", { cls: "row under" }, at, h("span", { cls: "t" }, "Save data"), sw(save, "Save data", async (to) => { save = to; S.look = { ...S.look, save: to }; ICE.db.set("look", S.look).catch(() => {}); start(); return true; })), h("div", { cls: "btns" }, full), h("p", { cls: "s" }, "Tap the picture to fill the screen, and again to go back. On mobile data, Save data uses about a tenth."));
  start();
}
// an ICE from before the stream: one picture at a time
function watchOld() {
  const d = pane("The game", "game"), im = h("img", { alt: "The game right now" }), at = h("span", { cls: "s grow" }, "Taking a picture…"); let run = false, busy = false;
  const snap = async () => {
    if (busy || d.gone) return; busy = true;
    let why = ""; const t0 = now(), o = await send("shot", null, { quiet: true, why: (ok, x) => { why = x || ""; } }); busy = false; if (d.gone) return;
    if (o && o.shot) { im.src = "data:image/jpeg;base64," + o.shot; im.classList.add("on"); at.replaceChildren("Taken ", h("span", { "data-m": "a", "data-at": o.t }, ago(o.t))); } else at.textContent = !S.on && !S.stuck ? "No picture: " + (S.link === "on" ? "your PC is offline." : "this phone isn't connected.") : now() - t0 > 11 ? "No picture: nothing came back in 12 seconds. The game or Windows may be frozen." : why || "No picture: the one before is still being taken. The game or Windows may be frozen.";
    if (run) setTimeout(snap, o ? 2000 : 5000);
  };
  const again = h("button", { cls: "btn", on: { click: snap } }, "New picture");
  d.put(h("div", { cls: "row top" }, h("div", { cls: "grow" }, T("The game", 13)), shut(d)), h("div", { cls: "frame" }, im), h("div", { cls: "row under" }, at, h("span", { cls: "t" }, "Keep updating"), sw(false, "Keep updating", async (to) => { run = to; again.disabled = to; if (to) snap(); return true; })), h("div", { cls: "btns" }, again), h("p", { cls: "s" }, "Turn your phone sideways to see it bigger."));
  snap();
}

P.runs = () => {
  const R = S.runs; if (!R) return [none("Waiting for ICE.")];
  const out = [];
  const from = R.from || 0, fresh = async () => { if (from ? true : await ask("Start fresh?", "The numbers here count from now on. Your runs below and ICE's history stay.", "Start fresh")) send("fresh", !from); };
  const hd = H(from ? "Since " + day(from) : "Last 24 hours"); hd.classList.add("with"); hd.append(h("button", { cls: "mini", disabled: !S.on, on: { click: fresh } }, from ? "Show 24 hours" : "Start fresh")); out.push(hd);
  if (!R.day.length) out.push(none(from ? "Nothing has run since then." : "Nothing ran in the last day."));
  if (R.day.length) out.push( h("div", { cls: "two" }, R.day.map((d) => h("div", { cls: "card ic sm row", c: d.c }, pic(d.i, d.n), h("div", { cls: "grow" }, T(d.n, 10), h("div", { cls: "s" }, `${d.k} run${d.k === 1 ? "" : "s"} · ${span(d.sec)}`), d.bad ? h("div", { cls: "s", c: "var(--bad)" }, `${d.bad} had a problem`) : null)))));
  if (R.why && R.why.length) out.push(H("What went wrong"), h("div", { cls: "card" }, R.why.map((w) => h("div", { cls: "line row" }, h("span", { cls: "count" }, String(w.n)), h("div", { cls: "grow" }, h("div", { cls: "t" }, w.h), h("div", { cls: "s" }, w.w.join(", ") + " · last " + day(w.t)))))));
  if (R.alerts.length) { const many = S.open.has("al"); out.push(H("Alerts"), h("div", { cls: "card" }, (many ? R.alerts : R.alerts.slice(0, 3)).map((a) => h("div", { cls: "line" }, h("div", { cls: "row" }, h("span", { cls: "t grow" }, a.h), h("span", { cls: "when" }, day(a.t))), h("div", { cls: "s" }, a.x))), R.alerts.length > 3 ? h("div", { cls: "btns" }, h("button", { cls: "btn", on: { click: () => flip("al") } }, many ? "Show fewer" : `Show all ${R.alerts.length}`)) : null)); }
  out.push(H("Runs"), R.runs.length ? h("div", { cls: "stack" }, R.runs.map((r) => { const k = "r" + r.s, d = h("details", { cls: "card ic", c: r.c, open: S.open.has(k), on: { toggle: (e) => { e.target.open ? S.open.add(k) : S.open.delete(k); } } },
    h("summary", {}, h("div", { cls: "row" }, pic(r.i, r.w), h("div", { cls: "grow" }, T(r.w), h("div", { cls: "s" }, r.tag === "bad" ? "Had a problem · " : "", span(r.l))), h("span", { cls: "when" }, day(r.s))),
      r.g.length ? h("div", {}, r.g.slice(0, 3).map(gain)) : null),
    h("div", {}, r.x.map((x) => h("div", { cls: "line s" }, x)), r.g.slice(3).map(gain), !r.x.length && r.g.length < 4 ? h("div", { cls: "s" }, "No details were kept.") : null)); return d; })) : none("No runs yet."));
  return out;
};
const gain = (g) => { const i = h("span", {}); if (g.i) img(g.i, i); const im = i.querySelector("img"); return h("span", { cls: "gain" + (g.d[0] === "−" ? " neg" : "") }, im, g.n, " ", h("b", { cls: "n" }, g.d)); };

const onoff = (b) => b.on === null ? "Only when you start it" : b.on ? "On" : "Off";
P.bots = () => {
  const L = S.live; if (!L) return [none("Waiting for ICE.")];
  const may = L.may || {}, off = !S.on || !may.control, out = [];
  if (!L.bots.length) return [none("This ICE has no automations, so there's nothing to switch here.")];
  if (!may.control) out.push(h("div", { cls: "card s" }, "Phones can only look right now. You can change that on ICE's Defrost page."));
  out.push(h("div", { cls: "card row" }, h("div", { cls: "grow" }, T("All automations", 12), h("div", { cls: "s" }, L.auto ? (L.wait ? L.wait[0].toUpperCase() + L.wait.slice(1) : "Running on their own") : "Paused")), sw(L.auto, "All automations", (to) => send("auto", to), off)));
  const worlds = [...new Set(L.bots.map((b) => b.w))].sort((a, b) => a - b);
  for (const w of worlds) out.push(H(w ? `World ${w}` : "Whole account"), h("div", { cls: "stack" }, L.bots.filter((b) => b.w === w).map((b) => h("div", { cls: "card ic row" + (b.on || b.on === null ? "" : " dim"), c: b.on ? "var(--mint)" : "var(--faint)" }, pic(b.i, b.id),
    may.opts && b.opt ? h("button", { cls: "grow open", "aria-label": `${b.id} settings`, disabled: off, on: { click: () => options(b) } }, T(b.id), h("div", { cls: "s" }, onoff(b) + " · Settings ›")) : h("div", { cls: "grow" }, T(b.id), h("div", { cls: "s" }, onoff(b))),
    b.run ? h("button", { cls: "play", "aria-label": `Run ${b.id} now`, disabled: off || L.queue.some((i) => i.s === "running"), on: { click: () => send("run", b.id) } }, "▶") : null,
    b.on === null ? null : sw(b.on, b.id, async (to) => { const ok = await send("set", { id: b.id, on: to }, {}); if (ok) b.on = to; return ok; }, off)))));
  return out;
};

P.more = () => {
  const out = [], can = "Notification" in window && "serviceWorker" in navigator && "PushManager" in window, blocked = can && Notification.permission === "denied";
  out.push(H("Notifications"), h("div", { cls: "card" }, h("div", { cls: "row" }, h("div", { cls: "grow" }, h("div", { cls: "t" }, "Tell me on this phone"),
    h("div", { cls: "s" }, !can ? (ios && !app ? "Add Defrost to your home screen first, then open it from there." : "This browser can't show notifications.") : blocked ? "Blocked. Allow notifications for Defrost in your phone's settings." : "When the game stops responding, a run fails, or your PC goes offline. You pick which on ICE's Defrost page.")),
    sw(S.sub, "Notifications", notify, !can || blocked || S.link !== "on"))));
  if (S.live && S.live.may && S.live.may.restart) out.push(H("The game"), h("div", { cls: "card row" }, h("div", { cls: "grow" }, h("div", { cls: "t" }, "Restart the game"), h("div", { cls: "s" }, "For when it's stuck or slow.")), h("button", { cls: "play", "aria-label": "Restart the game", disabled: !S.on, on: { click: restart } }, "↻")));
  const nw = S.acct && S.acct.info && S.acct.info.find((p) => p.id === "news");
  if (nw) out.push(H(nw.n), h("div", { cls: "two look" }, nw.tabs.map(([k, n]) => h("button", { cls: "card row", c: nw.c, disabled: !S.on, on: { click: () => look(nw, k) } }, h("div", { cls: "grow" }, h("div", { cls: "t" }, n), h("div", { cls: "s" }, "Patch notes"))))));
  const lk = (k, t, s) => h("div", { cls: "line row" }, h("div", { cls: "grow" }, h("div", { cls: "t" }, t), h("div", { cls: "s" }, s)), sw(S.look[k], t, setLook(k)));
  out.push(H("Look"), h("div", { cls: "card" }, lk("theme", "ICE's colours", "The theme you picked in ICE."), lk("season", "Season", "The scene, lights and snow, as ICE has them."), lk("letters", "ICE letters", "Titles in the logo's letters.")));
  out.push(H("This phone"), h("div", { cls: "card" }, h("div", { cls: "s" }, "Everything between this phone and your PC is encrypted with a key only those two have.", S.live ? ` Your PC runs ICE ${S.live.ver}.` : ""),
    h("div", { cls: "btns" }, h("button", { cls: "btn stop", on: { click: async () => { if (await ask("Unpair this phone?", "It forgets your PC and everything it kept. To use it again, pair it from ICE's Defrost page.", "Unpair")) forget(); } } }, "Unpair this phone"))));
  return out;
};
async function notify(on) {
  try {
    const reg = await navigator.serviceWorker.ready;
    if (!on) { const s = await reg.pushManager.getSubscription(); if (s) await s.unsubscribe(); ws.send(JSON.stringify({ t: "unsub" })); return true; }
    if ((await Notification.requestPermission()) !== "granted") { toast("Notifications weren't allowed.", false); return false; }
    let s = await reg.pushManager.getSubscription();
    if (s && ICE.b64u(s.options.applicationServerKey) !== S.vapid) { await s.unsubscribe(); s = null; }
    s = s || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ICE.un(S.vapid) });
    const j = s.toJSON(); ws.send(JSON.stringify({ t: "sub", sub: { endpoint: j.endpoint, keys: j.keys } }));
    toast("Notifications are on."); return true;
  } catch (e) { toast("Couldn't switch notifications on.", false); return false; }
}
async function forget() { try { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) await s.unsubscribe(); } catch (_) { /* fine */ } const w = ws; ws = null; if (w) w.close(); await ICE.db.clear(); location.replace("/"); }

// --- the first time ---------------------------------------------------------------------------------------------
function start(code) {
  document.body.classList.add("new"); $("tabs").replaceChildren(); $("top").replaceChildren();
  wear(); const logo = h("img", { cls: "logo", src: "/logo.png", alt: "Defrost", width: 279, height: 84 }), box = h("input", { placeholder: "Pairing code", "aria-label": "Pairing code", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
  const go = (t) => { const p = ICE.parse(t); if (p) pairUp(p); else toast("That isn't a pairing code from ICE.", false); };
  const fox = /FxiOS/.test(navigator.userAgent);
  if (code && ios && !app) {
    const text = `${code.room}.${code.id}.${code.key}`;
    return $("page").replaceChildren(h("div", { cls: "start" }, logo, h("h1", {}, "Put Defrost on your home screen"), fox ? h("div", { cls: "card s" }, "Firefox puts a letter on your home screen instead of Defrost's icon. Copy the code here, then open ", h("b", {}, location.host), " in Safari and carry on with step 2.") : null, h("div", { cls: "card" }, h("ol", {}, h("li", {}, "Copy the pairing code:", h("div", { cls: "btns" }, h("button", { cls: "btn main", on: { click: async () => { try { await navigator.clipboard.writeText(text); toast("Copied."); } catch (_) { box.value = text; box.select(); toast("Copy it from the box below.", false); } } } }, "Copy code"))),
      h("li", {}, "Tap Share, then Add to Home Screen."), h("li", {}, "Open Defrost from your home screen and tap Paste code."))), box, h("button", { cls: "btn", on: { click: () => pairUp(code) } }, "Use it in the browser instead"), h("p", { cls: "s" }, "Notifications only work from the home screen. The code works for 15 minutes.")));
  }
  $("page").replaceChildren(h("div", { cls: "start" }, logo, h("h1", {}, "Connect to ICE on your PC"), h("p", {}, "In ICE, open Defrost, choose Pair a phone and scan the code. Already copied it?"),
    h("button", { cls: "btn main", on: { click: async () => { try { go(await navigator.clipboard.readText()); } catch (_) { box.focus(); toast("Paste the code into the box.", false); } } } }, "Paste code"), box, h("button", { cls: "btn", on: { click: () => go(box.value) } }, "Connect")));
}
async function pairUp(p) { await ICE.db.clear(); p.next = ICE.b64u(crypto.getRandomValues(new Uint8Array(32))); await ICE.db.set("pair", p); history.replaceState(null, "", "/"); await begin(p); }

// --- drawing -----------------------------------------------------------------------------------------------------
const TABS = [["home", "Home", "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"], ["bots", "Automations", "M13 2L4 14h7l-1 8 9-12h-7z"], ["runs", "Runs", "M4 6h16M4 12h16M4 18h10"], ["account", "Account", "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6"], ["more", "More", "M5 12h.01M12 12h.01M19 12h.01"]];
function head() {
  if (!S.pair) return;
  const [c, x] = S.link === "unpaired" ? ["bad", "Not paired"] : S.link !== "on" ? ["warn", S.link === "connecting" ? "Connecting" : "No connection"] : S.stuck ? ["bad", "ICE is stuck"] : !S.on ? ["bad", "PC offline"] : !S.sure ? ["warn", "Checking ICE"] : S.live && S.live.game.s === "bad" ? ["bad", "Game trouble"] : ["good", "Connected"];
  if (!$("top").firstChild) $("top").append(h("img", { cls: "logo", src: "/logo.png", alt: "Defrost", width: 186, height: 56 }));
  while ($("top").children.length > 1) $("top").lastChild.remove();
  $("top").append(h("span", { cls: "link" }, h("span", { cls: "dot " + c }), x));
}
let drawn = "", news = new URLSearchParams(location.search).get("news");
// a tapped "there's an update" message opens its notes, once ICE is back
if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.news) { news = e.data.news; draw(true); } });
function openNews() { const p = news && S.on && S.link === "on" && S.acct && S.acct.info && S.acct.info.find((x) => x.id === "news"); if (!p || !p.tabs.some((t) => t[0] === news)) return; const k = news; news = null; if (location.search) history.replaceState(null, "", "/"); if (!document.querySelector("dialog")) look(p, k); }
function draw(force) { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => paint(force)); }
function paint(force) {
  if (!S.pair) return;
  head(); wear(); openNews();
  if (S.link === "unpaired") { drawn = ""; $("tabs").replaceChildren(); return $("page").replaceChildren(h("div", { cls: "start" }, h("h1", {}, "This phone isn't paired any more"), h("p", {}, "The code ran out, or the phone was removed in ICE. Pair it again from ICE's Defrost page."), h("button", { cls: "btn main", on: { click: forget } }, "Start over"))); }
  const sig = JSON.stringify([S.tab, S.on, S.stuck, S.sure, S.link, S.sub, S.tab === "account" ? [S.acct, S.live && S.live.game.who] : S.tab === "runs" ? S.runs : S.live, S.pics.size, S.look, !!sheet]);
  if (!force && sig === drawn) return;
  if (document.querySelector(".sw.wait")) return;                       // a switch is waiting for its answer
  drawn = sig;
  const y = scrollY, f = document.activeElement && document.activeElement.getAttribute("aria-label");
  $("page").replaceChildren(...P[S.tab]().flat(3).filter(Boolean));
  if (!$("tabs").children.length) $("tabs").replaceChildren(...TABS.map(([k, n, d]) => { const v = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path"); v.setAttribute("viewBox", "0 0 24 24"); p.setAttribute("d", d); if (k === "more") p.setAttribute("stroke-width", "3"); v.append(p); return h("button", { "data-k": k, on: { click: () => { S.tab = k; scrollTo(0, 0); draw(true); } } }, v, T(n, 7, "n")); }));
  for (const b of $("tabs").children) b.dataset.k === S.tab ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  scrollTo(0, y); if (f) { const e = [...document.querySelectorAll("[aria-label]")].find((x) => x.getAttribute("aria-label") === f); if (e) e.focus({ preventScroll: true }); }
  tick();
}
async function begin(p) {
  S.pair = p; S.key = await ICE.keyOf(p);
  try { const l = await ICE.db.get("last"); if (l) Object.assign(S, l); for (const [k, v] of (await ICE.db.get("pics")) || []) S.pics.set(k, v); } catch (_) { /* nothing kept */ }
  $("page").replaceChildren(); draw(true); connect();
}
document.addEventListener("visibilitychange", () => { clearTimeout(idle); if (!document.hidden) { retry = 0; if (ws) { heard = Math.max(heard, now() - 17); if (ws.readyState === 1) ws.send("ping"); } connect(); } else idle = setTimeout(() => { if (document.hidden && ws) { const w = ws; ws = null; S.on = false; S.link = "off"; w.close(); } }, 20000); });
addEventListener("online", () => { retry = 0; lost(); connect(); });
addEventListener("offline", lost);
setInterval(() => { if (!document.hidden) { tick(); } }, 1000);
setInterval(() => { beat(); stuckTick(); }, 3000);
(async () => {
  await loadFont(); try { S.look = { ...S.look, ...(await ICE.db.get("look")) }; } catch (_) { /* the usual look */ }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  const code = ICE.parse(location.hash); if (code) history.replaceState(null, "", "/");
  let p = null; try { p = await ICE.db.get("pair"); } catch (_) { /* private mode */ }
  if (code && !(ios && !app)) return pairUp(code);
  if (p && !code) return begin(p);
  start(code);
})();
