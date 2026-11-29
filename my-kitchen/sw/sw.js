// Service worker: keeps the whole app (and recipe photos) available offline.
// The two placeholders below are filled in by vite.config.ts at build time.
const CACHE = 'my-kitchen-__VERSION__';
const FILES = "__FILES__";

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('my-kitchen-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;

  // Always answer from the saved copy first: a supermarket with one bar of
  // signal must never leave the list hanging on the network.
  // ignoreVary: hosts add "Vary" headers that would otherwise make the saved
  // copy look like a different file and fail offline.
  const saved = request.mode === 'navigate' ? 'index.html' : request;
  event.respondWith(
    caches
      .match(saved, { cacheName: CACHE, ignoreSearch: true, ignoreVary: true })
      .then((hit) => hit || fetch(request)),
  );
});
