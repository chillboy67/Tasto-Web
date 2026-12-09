/* 离线缓存 Service Worker（版本由构建脚本自动写入，禁止缓存跨域资源） */
const CACHE_VERSION = '__PIANO_CACHE_VERSION__';
const CACHE_NAME = `piano-simulator-offline-${CACHE_VERSION}`;
const PRECACHE_ASSETS = __PIANO_PRECACHE_ASSETS__;

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async cache => {
        const base = new URL('./', self.location.href);
        const urls = Array.isArray(PRECACHE_ASSETS)
          ? PRECACHE_ASSETS.map(item => new URL(item, base).toString())
          : [new URL('./index.html', base).toString()];
        await Promise.all(
          urls.map(async url => {
            try {
              const response = await fetch(url, { cache: 'reload' });
              if (response.ok) {
                await cache.put(url, response);
              }
            } catch {
              /* 离线安装单个资源失败时不中断其余已缓存资源 */
            }
          }),
        );
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key.startsWith('piano-simulator-offline-') && key !== CACHE_NAME)
            .map(key => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;
        return fetch(request)
          .then(response => {
            if (response.ok) {
              const copy = response.clone();
              void caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => caches.match(new URL('./index.html', self.location.href).toString()));
      }),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request)
        .then(response => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(
          () =>
            new Response(
              JSON.stringify({ error: 'OFFLINE_ASSET_UNAVAILABLE', path: url.pathname }),
              {
                status: 503,
                statusText: 'Service Unavailable (Offline)',
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
              },
            ),
        );
    }),
  );
});
