const cacheName = 'card-table-v4';
const files = [
  './', './index.html', './app.js', './style.css', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch.png',
  './assets/card-table.webp',
  './games/cards.js', './games/feedback.js', './games/classics.js', './games/classics.css',
  './games/patience.js', './games/patience.css', './games/bots.js', './games/bots.css',
  './games/gin.js', './games/gin.css',
];
const scope = self.registration.scope;
const assets = new Set(files.map(file => new URL(file, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('card-table-') && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const asset = request.url.split(/[?#]/, 1)[0];
  if (request.method !== 'GET' || !assets.has(asset)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(asset, response.clone()).catch(() => {});
      return response;
    } catch {
      return (await cache.match(asset)) ?? Response.error();
    }
  })());
});
