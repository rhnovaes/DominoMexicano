// Build-time substitutions are made by scripts/prepare-offline.mjs.
const CACHE_NAME = 'domino-mexicano-v7.1-ec318191c9f527ed';
const scope = self.registration.scope;
const files = ["index.html", "manifest.webmanifest", "manifest.pt.webmanifest", "assets/detect.worker-DMnqrtVO.js", "assets/index-AISi6dps.js", "assets/index-l5BaevLi.css", "assets/twelve-180.png", "assets/twelve-192.png", "assets/twelve-512.png", "assets/twelve-maskable.png"].map(path => new URL(path, scope).href);
const index = new URL('index.html', scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(files.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('domino-mexicano-v') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const path = url.origin + url.pathname;
  if (request.mode === 'navigate' && (path === scope || path === index)) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(index)) || Response.error();
    }));
  } else if (files.includes(url.href) && url.href !== index) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(request)) || fetch(request);
    })());
  }
});
