// Offline: the shell, job audio and phrases come from the cache; the page itself is network-first so updates arrive.
// ptr.json and the API are never cached here.
const V = "ghar-3597e35b";
const SHELL = ["./", "index.html", "style.css", "app.js", "api.js", "ui.js", "i18n.js", "her.js", "house.js",
  "manifest.webmanifest", "icon-192.png", "icon-512.png", "speech.json", "audio/index.json", "audio/core.json"];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    await c.addAll(SHELL);
    try {
      // jobs and phrases now; each dish's spoken list is cached the first time she plays it
      const core = await (await fetch("audio/core.json", { cache: "no-store" })).json();
      await c.addAll(core.map((f) => "audio/" + f));
    } catch { /* audio is a nice-to-have */ }
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== V) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.endsWith("/ptr.json")) return;
  const isPage = e.request.mode === "navigate";
  e.respondWith((async () => {
    const c = await caches.open(V);
    const hit = await c.match(e.request, { ignoreSearch: isPage });
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
    if (isPage) return (await net) || hit || (await c.match("index.html"));
    return hit || (await net) || new Response("", { status: 504 });
  })());
});
