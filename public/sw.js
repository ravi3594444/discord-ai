// Minimal Relay PWA Service Worker
// Enables Android Chrome & Edge installability while keeping all live AI / SSE endpoints uncached.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Leave navigations and workspace requests to the browser, including
  // Next.js prefetches and cache-only requests during reload.
  if (
    request.method !== 'GET' ||
    request.mode === 'navigate' ||
    request.cache === 'only-if-cached' ||
    url.origin !== self.location.origin ||
    url.pathname === '/workspace' ||
    url.pathname.startsWith('/_next/') ||
    url.pathname.startsWith('/api/') ||
    request.headers.has('range')
  ) {
    return;
  }

  // Minimal pass-through directly to network for PWA installability
  event.respondWith(fetch(request));
});
