const cacheName = 'card-table-v8';
const files = [
  './', './index.html', './app.js?v=8', './style.css?v=8', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch.png',
  './assets/card-table.webp',
  './games/cards.js', './games/feedback.js?v=8', './games/classics.js?v=8', './games/classics.css?v=8',
  './games/patience.js?v=8', './games/patience.css?v=8', './games/bots.js?v=8', './games/bots.css?v=8',
  './games/gin.js?v=8', './games/gin.css?v=8',
  './games/trash.js?v=8', './games/trash.css?v=8',
  './games/rummy-relay.js?v=8', './games/rummy-relay.css?v=8',
  './games/blackjack.js?v=8', './games/blackjack.css?v=8',
];
const scope = self.registration.scope;
const assets = new Set(files.map(file => new URL(file, scope).href));

self.addEventListener('install', event => {
  const requests = [...assets].map(url => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)));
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
  const navigation = request.mode === 'navigate';
  // Offline navigation can reuse the app shell across query strings. Scripts
  // and styles must match their full URLs to keep release versions distinct.
  const asset = navigation ? request.url.split(/[?#]/, 1)[0] : request.url;
  if (request.method !== 'GET' || !assets.has(asset)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request, { cache: 'no-cache' });
      if (response.ok) await cache.put(asset, response.clone()).catch(() => {});
      return response;
    } catch {
      return (await cache.match(asset)) ?? Response.error();
    }
  })());
});
