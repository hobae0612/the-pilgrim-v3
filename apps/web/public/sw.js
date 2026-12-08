/* eslint-env serviceworker */

const APP_SHELL_CACHE_NAME = 'pilgrim-app-shell-v1';
const APP_SHELL_PRECACHE_URLS = [
  '/',
  '/manifest.webmanifest',
  '/art/home-landscape/dawn.png',
  '/art/home-landscape/night.png',
];

const SPA_SHELL_ROUTES = new Set(['/', '/journey', '/word', '/bag', '/me']);
const STATIC_ASSET_EXTENSIONS = ['.js', '.css', '.png', '.svg', '.woff2', '.webmanifest'];

function isCacheableRequest(request) {
  if (request.method.toUpperCase() !== 'GET') {
    return false;
  }
  if (request.headers && request.headers.has('Authorization')) {
    return false;
  }

  let parsed;
  try {
    parsed = new URL(request.url);
  } catch {
    return false;
  }

  if (parsed.origin !== self.location.origin) {
    return false;
  }

  const pathname = parsed.pathname;
  if (
    pathname === '/v1' ||
    pathname.startsWith('/v1/') ||
    pathname === '/healthz' ||
    pathname === '/readyz' ||
    pathname === '/__/auth' ||
    pathname.startsWith('/__/auth/')
  ) {
    return false;
  }

  if (
    SPA_SHELL_ROUTES.has(pathname) ||
    pathname === '/manifest.webmanifest' ||
    pathname.startsWith('/art/') ||
    pathname.startsWith('/assets/')
  ) {
    return true;
  }

  return STATIC_ASSET_EXTENSIONS.some((ext) => pathname.endsWith(ext));
}

self.addEventListener('install', (event) => {
  // Outbox 전송 상태(SENDING) 중 강제 활성화를 막기 위해 자동 skipWaiting()을 호출하지 않는다.
  event.waitUntil(
    caches.open(APP_SHELL_CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_PRECACHE_URLS)),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== APP_SHELL_CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!isCacheableRequest(request)) {
    return;
  }

  const pathname = new URL(request.url).pathname;
  if (pathname.startsWith('/assets/') || pathname.startsWith('/art/')) {
    event.respondWith(
      caches.open(APP_SHELL_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        const networkResponse = await fetch(request);
        if (networkResponse.ok && networkResponse.type === 'basic') {
          await cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      }),
    );
    return;
  }

  event.respondWith(
    caches.open(APP_SHELL_CACHE_NAME).then(async (cache) => {
      try {
        const networkResponse = await fetch(request);
        if (networkResponse.ok && networkResponse.type === 'basic') {
          await cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      } catch {
        const cached = await cache.match(request);
        if (cached) {
          return cached;
        }
        const shellFallback = await cache.match('/');
        if (shellFallback) {
          return shellFallback;
        }
        return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
      }
    }),
  );
});
