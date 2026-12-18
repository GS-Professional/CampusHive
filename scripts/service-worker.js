// Only the static build manifest is cacheable. OAuth callbacks, API requests,
// institution files and other origins bypass this worker entirely.
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(version).then((cache) => cache.addAll(assets)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("campushive-static-") && name !== version)
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (
    req.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.search ||
    req.headers.has("authorization")
  )
    return;
  const key = url.pathname === "/" ? "/index.html" : url.pathname;
  if (!assets.includes(key)) return;
  event.respondWith(
    caches
      .open(version)
      .then(async (cache) => (await cache.match(key)) || fetch(req)),
  );
});
