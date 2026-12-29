importScripts("/core.js");
const SHELL = "defrost-16", FILES = ["/", "/app.js", "/core.js", "/app.css", "/app.webmanifest", "/icon-192.png", "/logo.png", "/font.png", "/font.json"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== SHELL).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
// the newest copy when there's a connection, the kept one when there isn't
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/ws/")) return;
  if (/^\/(home-|apple-touch|app\.webmanifest)/.test(u.pathname)) return;       // the phone fetches its icon itself, never from here
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(SHELL).then((s) => s.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("/"))));
});
self.addEventListener("push", (e) => e.waitUntil((async () => {
  let h = "Defrost", x = "Something happened. Open the app to see it.", tag = "defrost";
  try {
    const m = e.data.json();
    if (m.k === "offline") {
      h = "ICE went offline"; tag = "offline";
      x = `The PC, ICE or the internet at home stopped at ${new Date(m.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
    } else if (m.k === "stuck") {
      h = "ICE stopped responding"; tag = "stuck";
      x = `The PC is on, but ICE hasn't done anything since ${new Date(m.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. It needs a restart.`;
    } else {
      const p = await ICE.db.get("pair"), o = await ICE.unseal(await ICE.keyOf(p), p, m.d, "push");
      h = o.h; x = o.x; tag = o.r;
    }
  } catch (_) { /* the general text is shown */ }
  await self.registration.showNotification(h, { body: x, tag, renotify: true, icon: "/icon-192.png", badge: "/badge.png", data: { iceup: "n:ice", gameup: "n:game" }[tag] || "" });
})()));
self.addEventListener("notificationclick", (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: "window" }).then((l) => { const go = e.notification.data; if (!l[0]) return self.clients.openWindow(go ? "/?news=" + go : "/"); if (go) l[0].postMessage({ news: go }); return l[0].focus(); })); });
