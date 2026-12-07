// Offline help for the forest: the app shell and data files are served from cache when the
// network is slow or gone, then refreshed in the background. Map tiles and GBIF searches
// use the network first and fall back to whatever was cached on an earlier visit.
const V = "forage-v1", TILE = "forage-tiles-v1", MAX_TILES = 600;
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => c.addAll(["./", "./index.html"]))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![V, TILE].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())));

async function trim(cache) { const ks = await cache.keys(); for (let i = 0; i < ks.length - MAX_TILES; i++) await cache.delete(ks[i]); }

self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  // range requests (the wetland PMTiles) go straight to the network: the Cache API can't store partial responses
  if (e.request.method !== "GET" || e.request.headers.has("range")) return;
  if (u.origin === location.origin) {
    // stale-while-revalidate for our own files
    e.respondWith(caches.open(V).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
  } else if (/tiles\.openfreemap\.org|tiles\.maps\.eox\.at|api\.gbif\.org/.test(u.host)) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) caches.open(TILE).then(c => c.put(e.request, r.clone()).then(() => trim(c)));
      return r;
    }).catch(() => caches.match(e.request)));
  }
});
