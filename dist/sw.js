const CACHE_NAME = 'md-tex-viewer-v11';

const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png'
];

// Install Event - Pre-cache core shell & skip waiting immediately
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[Service Worker] Pre-caching app shell');
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('[Service Worker] Pre-cache warning:', err);
      });
    })
  );
});

// Activate Event - Clean up ALL old caches and claim clients immediately
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[Service Worker] Purging old cache:', key);
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  let requestUrl = event.request.url;

  // Fix double assets path if any legacy request triggers it
  if (requestUrl.includes('/assets/assets/')) {
    requestUrl = requestUrl.replace('/assets/assets/', '/assets/');
  }

  const url = new URL(requestUrl);
  if (!url.protocol.startsWith('http')) return;

  const isHtml = event.request.mode === 'navigate' || 
                 url.pathname.endsWith('.html') || 
                 url.pathname === '/' || 
                 url.pathname.endsWith('/') ||
                 url.pathname.endsWith('/assets') ||
                 url.pathname.endsWith('/assets/');

  if (isHtml) {
    // HTML Documents: Always Network-First (Ensures HTML has latest hashed CSS/JS links)
    event.respondWith(
      fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      }).catch(async () => {
        console.log('[Service Worker] Network offline for HTML, using cached index.html');
        const cached = await caches.match(event.request);
        return cached || caches.match('/index.html') || caches.match('/');
      })
    );
  } else {
    // Static Assets (CSS, JS, Fonts, Images): Cache-First with Network Fallback & Auto-Cache
    const targetRequest = (requestUrl !== event.request.url) ? new Request(requestUrl) : event.request;

    event.respondWith(
      caches.match(targetRequest).then((cachedResponse) => {
        if (cachedResponse) {
          // Return cached asset immediately, update cache in background
          fetch(targetRequest).then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const responseToCache = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => {
                cache.put(targetRequest, responseToCache);
              });
            }
          }).catch(() => {/* Ignore background update failures */});

          return cachedResponse;
        }

        // If not in cache, fetch from network and cache it
        return fetch(targetRequest).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(targetRequest, responseToCache);
            });
          }
          return networkResponse;
        }).catch((err) => {
          console.warn('[Service Worker] Asset fetch failed:', targetRequest.url, err);
          return new Response('', { status: 404, statusText: 'Asset Not Found' });
        });
      })
    );
  }
});

// Message Listener
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
