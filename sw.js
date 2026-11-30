/* ================================================= */
/* CONSULTANTS CLINIC - SECURE SERVICE WORKER        */
/* Version: 5.0.0 (consultants-clinic-pwa-v5)        */
/* ================================================= */

const CACHE_NAME = 'consultants-clinic-pwa-v6';
const OFFLINE_URL = '/offline.html';

// Precache ONLY non-clinical offline shell assets so stale clinical fees/schedules cannot linger offline
const PRECACHE_ASSETS = [
  '/offline.html',
  '/manifest.json',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/js/pwa.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('PWA Precache partial fail:', err);
      }))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET') return;
  if (!url.protocol.startsWith('http')) return;

  // Dynamic clinic data, APIs, auth, and clinical routes are ALWAYS strict network-only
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

  // Navigation requests fall back directly to offline.html when offline so stale clinical fees/schedules are never served as current
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const offlinePage = await caches.match(OFFLINE_URL);
        return offlinePage || new Response('Offline - Consultants Clinic Lahore. Reconnect to view live clinic schedules and fees.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain' }
        });
      })
    );
    return;
  }

  // Static CSS / JS / Fonts / Icons / Images (Stale-While-Revalidate)
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/css/') ||
    url.pathname.startsWith('/js/') ||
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

  event.respondWith(fetch(request));
});
