const CACHE_NAME = 'sketchflow-cache-v2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/favicon.svg',
  '/logo.svg',
  '/logo-on-dark.svg',
  '/mark.svg',
  '/manifest.webmanifest',
];

function isHashedAsset(url) {
  return url.pathname.startsWith('/assets/');
}

function offlineResponse() {
  return new Response('Offline', {
    status: 503,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return cached || offlineResponse();
  }
}

async function networkFirst(request, fallbackToShell) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
      if (request.mode === 'navigate') {
        await cache.put('/index.html', response.clone());
        await cache.put('/', response.clone());
      }
    }
    return response;
  } catch {
    const cached = (await cache.match(request)) || (fallbackToShell ? await cache.match('/index.html') : null);
    return cached || offlineResponse();
  }
}

async function precacheHashedAssets(cache) {
  try {
    const response = await fetch('/index.html', { cache: 'no-cache' });
    if (!response.ok) return;
    await cache.put('/index.html', response.clone());
    await cache.put('/', response.clone());
    const html = await response.text();
    const urls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
    await Promise.all(
      urls.map(async (assetUrl) => {
        try {
          const asset = await fetch(assetUrl);
          if (asset.ok) await cache.put(assetUrl, asset);
        } catch {
          // Keep going so one missing asset does not block install.
        }
      }),
    );
  } catch {
    // Offline install/update keeps the previous shell if the network is unavailable.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(APP_SHELL);
        await precacheHashedAssets(cache);
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => caches.open(CACHE_NAME))
      .then((cache) => precacheHashedAssets(cache))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, true));
    return;
  }

  if (url.pathname === '/sw.js' || url.pathname === '/index.html' || url.pathname === '/') {
    event.respondWith(networkFirst(request, url.pathname !== '/sw.js'));
    return;
  }

  if (isHashedAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirst(request, false));
});
