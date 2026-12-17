// Network first, so prices and updates are never stale online; the cache is only an offline fallback.
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open("dl-v1").then((x) => x.put(e.request, c)); }
    return r;
  }).catch(async () => (await caches.match(e.request)) || Response.error()));
});
