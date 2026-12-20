const CACHE_NAME = 'zhiwu-shell-v21';
const APP_SHELL_STATIC = [
  '/manifest.webmanifest?v=6',
  '/apple-touch-icon.png?v=6',
  '/icons/icon-192.png?v=6',
];
const ASSET_REF_RE = /(?:src|href)=["'](\/assets\/[^"']+)["']/g;

function extractAssetUrls(html) {
  const urls = new Set();
  if (typeof html !== 'string') return [];
  ASSET_REF_RE.lastIndex = 0;
  let match;
  while ((match = ASSET_REF_RE.exec(html)) !== null) {
    urls.add(match[1]);
  }
  return Array.from(urls);
}

function isCacheableAssetResponse(res) {
  if (!res || res.status !== 200) return false;
  if (res.type && res.type !== 'basic' && res.type !== 'default') return false;
  const ct = (res.headers && res.headers.get('content-type')) || '';
  return !ct.includes('text/html');
}

function isHtmlResponse(res) {
  if (!res || res.status !== 200) return false;
  const ct = (res.headers && res.headers.get('content-type')) || '';
  return ct.includes('text/html');
}

/**
 * Atomically refresh /index.html and all /assets/* bundles it references.
 * Never overwrites cached /index.html unless every referenced asset is cached first,
 * preventing a half-updated shell from causing a white screen or network stall.
 */
async function refreshAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const prevHtmlRes = await cache.match('/index.html');
  const prevAssets = new Set(prevHtmlRes ? extractAssetUrls(await prevHtmlRes.text()) : []);

  const res = await fetch('/index.html', { cache: 'no-cache' });
  if (!isHtmlResponse(res)) return null;

  const htmlText = await res.clone().text();
  const nextAssets = extractAssetUrls(htmlText);

  // Cache every referenced hashed asset BEFORE committing the new index.html
  await Promise.all(
    nextAssets.map(async (assetUrl) => {
      const existing = await cache.match(assetUrl);
      if (existing) return;
      const assetRes = await fetch(assetUrl, { cache: 'no-cache' });
      if (!isCacheableAssetResponse(assetRes)) {
        throw new Error(`Failed to precache asset: ${assetUrl}`);
      }
      await cache.put(assetUrl, assetRes);
    })
  );

  await cache.put('/index.html', res.clone());

  // Prune old /assets/* that belong to neither the new shell nor the previous active shell
  const keepAssets = new Set([...prevAssets, ...nextAssets]);
  const keys = await cache.keys();
  await Promise.all(
    keys
      .filter((req) => {
        const pathname = new URL(req.url).pathname;
        return pathname.startsWith('/assets/') && !keepAssets.has(pathname);
      })
      .map((req) => cache.delete(req))
  );

  return res;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_STATIC).catch(() => {}))
      .then(() => refreshAppShell().catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === '/sw.js') {
    return;
  }

  // 1. HTML navigation: Cache-First (0ms local launch) + background atomic update
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match('/index.html');
        const bgRefresh = refreshAppShell().catch(() => null);
        if (cached) {
          event.waitUntil(bgRefresh);
          return cached;
        }
        const fresh = await bgRefresh;
        if (fresh) return fresh;
        return fetch(request);
      })
    );
    return;
  }

  // 2. Content-hashed Vite bundles (/assets/*): pure Cache-First (zero redundant network calls)
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const res = await fetch(request);
        if (isCacheableAssetResponse(res)) {
          await cache.put(request, res.clone());
        }
        return res;
      })
    );
    return;
  }

  // 3. Other same-origin static assets (icons, spirits, manifest): Cache-First + background refresh
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      const fetchPromise = fetch(request)
        .then(async (res) => {
          if (isCacheableAssetResponse(res)) {
            await cache.put(request, res.clone());
          }
          return res;
        })
        .catch(() => cached || Response.error());
      if (cached) {
        event.waitUntil(fetchPromise);
        return cached;
      }
      return fetchPromise;
    })
  );
});
