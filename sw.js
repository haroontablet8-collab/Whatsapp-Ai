/* ================================================= */
/* CONSULTANTS CLINIC - SECURE SERVICE WORKER        */
/* Version: 4.0.0 (consultants-clinic-pwa-v4)        */
/* ================================================= */

const CACHE_NAME = 'consultants-clinic-pwa-v4';
const OFFLINE_URL = '/offline.html';

const PRECACHE_ASSETS = [
  '/',
  '/offline.html',
  '/manifest.json',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/js/pwa.js'
];

// Install: Cache critical app shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('PWA Precache partial fail:', err);
      }))
      .then(() => self.skipWaiting())
  );
});

// Activate: Clean up previous caches & claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch: Strategy based on request type
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1. Skip non-GET and chrome-extension / cross-origin analytics
  if (request.method !== 'GET') return;
  if (!url.protocol.startsWith('http')) return;

  // 2. Authenticated, clinical, webhook and API routes: ALWAYS STRICT NETWORK-ONLY (Never cached)
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/webhook') ||
    url.pathname.startsWith('/dashboard') ||
    url.pathname.startsWith('/simple-dashboard') ||
    url.pathname.startsWith('/portal') ||
    url.pathname.startsWith('/login') ||
    url.pathname.startsWith('/prescription') ||
    url.pathname.startsWith('/slips') ||
    url.pathname.startsWith('/doctor-signup')
  ) {
    event.respondWith(fetch(request));
    return;
  }

  // 3. Navigation Requests (HTML pages): Network-First with Cache & Offline Fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          const offlinePage = await caches.match(OFFLINE_URL);
          return offlinePage || new Response('Offline - Prof. Dr. Saqib Bajwa Practice', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' }
          });
        })
    );
    return;
  }

  // 4. Static Assets (CSS, JS, Images, Fonts): Stale-While-Revalidate
  if (
    url.pathname.startsWith('/assets/') ||
    /\.(png|jpg|jpeg|webp|svg|css|js|woff2|ico)$/i.test(url.pathname) ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com')
  ) {
    event.respondWith(
      caches.match(request).then((cachedResponse) => {
        const fetchPromise = fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        }).catch(() => null);

        return cachedResponse || fetchPromise;
      })
    );
    return;
  }

  // 5. Default: Network with Cache fallback
  event.respondWith(
    fetch(request).catch(() => caches.match(request))
  );
});
