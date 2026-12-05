// Offline support for the installed app.
//
// Network-first, so a new deploy shows up as soon as you're online, but with a
// short timeout so a slow connection falls back to the cached copy instead of
// leaving you staring at a blank screen. Each build has its own cache; the
// previous one is dropped once this worker takes over.

declare const self: ServiceWorkerGlobalScope;

const PREFIX = 'black-or-blue-';
const CACHE = `${PREFIX}${__CACHE_ID__}`;
const NETWORK_TIMEOUT_MS = 3500;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(__PRECACHE__)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  const network = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      void caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  network.catch(() => {}); // handled below; avoid unhandled-rejection noise
  e.waitUntil(network.then(() => undefined, () => undefined));

  e.respondWith((async () => {
    const timeout = new Promise<null>((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
    try {
      const res = await Promise.race([network, timeout]);
      if (res) return res;
    } catch {
      /* offline: fall through to the cache */
    }
    const hit = (await caches.match(req, { ignoreSearch: true }))
      ?? (req.mode === 'navigate' ? await caches.match('index.html') : undefined);
    return hit ?? network; // nothing cached: keep waiting on the network
  })());
});

export {};
