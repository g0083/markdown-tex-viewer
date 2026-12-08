const CACHE_NAME = 'md-tex-viewer-v13';
const SHARE_CACHE_NAME = 'md-tex-share-target-v1';
const SHARE_CACHE_KEY = '/__shared-target-payload__';

const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png'
];

// Install Event - Pre-cache core shell (wait for explicit SKIP_WAITING before activating)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[Service Worker] Pre-caching app shell');
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('[Service Worker] Pre-cache warning:', err);
      });
    })
  );
});

// Activate Event - Clean up ALL old caches and claim clients
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            console.log('[Service Worker] Purging old cache:', key);
            return caches.delete(key);
          }
          return undefined;
        })
      );
    }).then(() => self.clients.claim())
  );
});

function isHtmlResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  return contentType.toLowerCase().includes('text/html');
}

function isHashedAsset(pathname) {
  return pathname.startsWith('/assets/') ||
         pathname.endsWith('.wasm') ||
         pathname.endsWith('.woff2') ||
         pathname.endsWith('.ttf');
}

// Fetch Event
self.addEventListener('fetch', (event) => {
  const reqUrl = new URL(event.request.url);

  // Handle Android/Web Share Target POST requests
  if (event.request.method === 'POST' && reqUrl.pathname === '/share-target') {
    event.respondWith((async () => {
      try {
        const formData = await event.request.formData();
        const sharedFile = formData.get('file');
        const rawTitle = (formData.get('title') || '').toString().trim();
        const rawText = (formData.get('text') || '').toString();
        const rawUrl = (formData.get('url') || '').toString().trim();

        let title = 'Shared_Document.md';
        let content = '';

        if (sharedFile && typeof sharedFile.text === 'function') {
          content = await sharedFile.text();
          title = sharedFile.name || (rawTitle ? `${rawTitle}.md` : title);
        } else {
          if (rawTitle) {
            title = rawTitle.endsWith('.md') ? rawTitle : `${rawTitle}.md`;
            content = `# ${rawTitle}\n\n`;
          }
          if (rawText) content += rawText;
          if (rawUrl) content += (content ? '\n\n' : '') + rawUrl;
        }

        const cache = await caches.open(SHARE_CACHE_NAME);
        await cache.put(
          SHARE_CACHE_KEY,
          new Response(JSON.stringify({ title, content, receivedAt: Date.now() }), {
            headers: { 'Content-Type': 'application/json; charset=utf-8' }
          })
        );
      } catch (err) {
        console.warn('[Service Worker] Share target handling failed:', err);
      }
      return Response.redirect('/?share-target=1', 303);
    })());
    return;
  }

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
                 url.pathname.endsWith('/');

  if (isHtml) {
    // HTML Documents: Always Network-First (Ensures HTML has latest hashed CSS/JS links)
    event.respondWith(
      fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.ok && isHtmlResponse(networkResponse)) {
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
    return;
  }

  const targetRequest = (requestUrl !== event.request.url) ? new Request(requestUrl) : event.request;

  if (isHashedAsset(url.pathname)) {
    // Hashed / Immutable Assets: Strict Cache-First, never cache HTML fallback responses
    event.respondWith(
      caches.match(targetRequest).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }
        return fetch(targetRequest).then((networkResponse) => {
          if (networkResponse && networkResponse.ok && !isHtmlResponse(networkResponse)) {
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
    return;
  }

  // Other Static Assets (manifest, icons, etc.): Cache-First with background refresh & content-type guard
  event.respondWith(
    caches.match(targetRequest).then((cachedResponse) => {
      if (cachedResponse) {
        fetch(targetRequest).then((networkResponse) => {
          if (networkResponse && networkResponse.ok && !isHtmlResponse(networkResponse)) {
            const responseToCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(targetRequest, responseToCache);
            });
          }
        }).catch(() => {/* Ignore background update failures */});

        return cachedResponse;
      }

      return fetch(targetRequest).then((networkResponse) => {
        if (networkResponse && networkResponse.ok && !isHtmlResponse(networkResponse)) {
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
});

// Message Listener: activate waiting SW only on explicit user confirmation
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
