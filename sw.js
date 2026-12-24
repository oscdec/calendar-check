/* Lets Calendar Check open without a connection. Records are not handled here: Firestore keeps its own copy.
   App files come from the network first, so a new version arrives on the next open; the saved copy is the fallback.
   Raise VERSION on every release and list every app file in APP. */
const PREFIX = "calendar-check-", VERSION = PREFIX + "v13.1";
const APP = ["./", "index.html", "css/app.css", "js/app.js", "js/cloud.js", "js/records.js", "js/firebase-config.js",
  "vendor/firebase-app.js", "vendor/firebase-auth.js", "vendor/firebase-firestore.js",
  "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png"];

self.addEventListener("install", e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(APP.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));
/* Other apps on the same github.io address keep their own caches, so only ours are cleaned up. */
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION), saved = await cache.match(e.request, { ignoreSearch: true });
    if (saved && url.pathname.includes("/vendor/")) return saved;
    const net = fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    if (!saved) return net.catch(async err => { if (e.request.mode === "navigate") return (await cache.match("index.html")) || Response.error(); throw err; });
    net.catch(() => {});
    return Promise.race([net.catch(() => saved), new Promise(r => setTimeout(() => r(saved), 4000))]);
  })());
});
