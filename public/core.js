// Shared by the page and the service worker: what's stored on this phone, and the sealed messages.
(() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const open = () => new Promise((ok, no) => { const r = indexedDB.open("defrost", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, fn) => { const db = await open(); try { return await new Promise((ok, no) => { const t = db.transaction("kv", mode), r = fn(t.objectStore("kv")); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); } };
  const db = { get: (k) => run("readonly", (s) => s.get(k)), set: (k, v) => run("readwrite", (s) => s.put(v, k)), clear: () => run("readwrite", (s) => s.clear()) };
  const b64u = (b) => { let s = ""; const a = new Uint8Array(b); for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const un = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const parse = (t) => { const m = String(t || "").match(/([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{8})\.([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/); return m ? { room: m[1], id: m[2], key: m[3] } : null; };
  const keyOf = (p) => crypto.subtle.importKey("raw", un(p.key), "AES-GCM", false, ["encrypt", "decrypt"]);
  const token = async (p) => { const a = enc.encode("defrost relay "), k = un(p.key), b = new Uint8Array(a.length + k.length); b.set(a); b.set(k, a.length); return hex(await crypto.subtle.digest("SHA-256", b)); };
  const unseal = async (key, p, box, way) => {
    const b = un(box), raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12), additionalData: enc.encode(`${way}:${p.id}`) }, key, b.subarray(12));
    return JSON.parse(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate"))).text());
  };
  // a live picture: what it is, and the JPEG
  const picture = async (key, p, buf) => {
    const b = new Uint8Array(buf), raw = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12), additionalData: enc.encode(`view:${p.id}`) }, key, b.subarray(12)));
    const n = raw[0] * 256 + raw[1]; return { ...JSON.parse(dec.decode(raw.subarray(2, 2 + n))), jpg: new Blob([raw.subarray(2 + n)], { type: "image/jpeg" }) };
  };
  const seal = async (key, p, obj) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(`phone:${p.id}`) }, key, enc.encode(JSON.stringify(obj))));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return b64u(out);
  };
  self.ICE = { db, b64u, un, parse, keyOf, token, unseal, seal, picture };
})();
