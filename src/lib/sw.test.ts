/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import SW_SOURCE from '../../public/sw.js?raw';

interface MockResponse {
  status: number;
  type: string;
  headers: { get: (k: string) => string | null };
  body: string;
  clone: () => MockResponse;
  text: () => Promise<string>;
}

function makeRes(body: string, contentType: string, status = 200): MockResponse {
  const res: MockResponse = {
    status,
    type: 'basic',
    headers: {
      get: (k: string) => (k.toLowerCase() === 'content-type' ? contentType : null),
    },
    body,
    clone: () => makeRes(body, contentType, status),
    text: async () => body,
  };
  return res;
}

function bootSw(fetchImpl: (input: string | { url: string }, init?: RequestInit) => Promise<MockResponse>) {
  const origin = 'https://zhiwu.pages.dev';
  const store = new Map<string, Map<string, MockResponse>>();
  const listeners = new Map<string, Array<(e: unknown) => void>>();

  const toKey = (req: string | { url: string }) => {
    const raw = typeof req === 'string' ? req : req.url;
    return new URL(raw, origin).href;
  };

  const cachesMock = {
    async open(name: string) {
      let bucket = store.get(name);
      if (!bucket) {
        bucket = new Map();
        store.set(name, bucket);
      }
      return {
        async match(req: string | { url: string }) {
          const hit = bucket!.get(toKey(req));
          return hit ? hit.clone() : undefined;
        },
        async put(req: string | { url: string }, res: MockResponse) {
          bucket!.set(toKey(req), res.clone());
        },
        async addAll(urls: string[]) {
          for (const u of urls) {
            const res = await fetchImpl(u);
            bucket!.set(toKey(u), res.clone());
          }
        },
        async keys() {
          return [...bucket!.keys()].map((url) => ({ url }));
        },
        async delete(req: string | { url: string }) {
          return bucket!.delete(toKey(req));
        },
      };
    },
    async keys() {
      return [...store.keys()];
    },
    async delete(name: string) {
      return store.delete(name);
    },
  };

  const selfMock = {
    location: { origin },
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    skipWaiting() {},
    clients: { claim() {} },
  };

  const run = new Function('self', 'caches', 'fetch', 'Response', SW_SOURCE);
  run(selfMock, cachesMock, fetchImpl, { error: () => makeRes('', 'text/plain', 0) });

  const dispatchFetch = (url: string, mode: 'navigate' | 'cors' = 'cors') => {
    const captured: { responsePromise?: Promise<MockResponse> } = {};
    const waitPromises: Promise<unknown>[] = [];
    const event = {
      request: { method: 'GET', url: new URL(url, origin).href, mode },
      respondWith(p: Promise<MockResponse>) {
        captured.responsePromise = p;
      },
      waitUntil(p: Promise<unknown>) {
        waitPromises.push(p);
      },
    };
    for (const fn of listeners.get('fetch') ?? []) fn(event);
    return {
      intercepted: captured.responsePromise !== undefined,
      responsePromise: captured.responsePromise,
      flushBackground: () => Promise.all(waitPromises),
    };
  };

  return { store, cachesMock, dispatchFetch, origin };
}

describe('public/sw.js local-first PWA cache', () => {
  it('serves cached index.html immediately on navigate even when network hangs', async () => {
    const neverResolves = () => new Promise<MockResponse>(() => {});
    const { cachesMock, dispatchFetch } = bootSw(neverResolves);
    const cache = await cachesMock.open('zhiwu-shell-v21');
    await cache.put('/index.html', makeRes('<html>v1</html>', 'text/html'));

    const { responsePromise } = dispatchFetch('/', 'navigate');
    const res = await responsePromise!;
    expect(await res.text()).toBe('<html>v1</html>');
  });

  it('does NOT overwrite cached index.html if a referenced new asset fails to download', async () => {
    const newHtml = '<script type="module" src="/assets/index-NEW.js"></script>';
    const { cachesMock, dispatchFetch } = bootSw(async (input) => {
      const u = typeof input === 'string' ? input : input.url;
      if (u.includes('/index.html')) return makeRes(newHtml, 'text/html');
      return makeRes('Not Found', 'text/html', 404);
    });
    const cache = await cachesMock.open('zhiwu-shell-v21');
    await cache.put('/index.html', makeRes('<script src="/assets/index-OLD.js"></script>', 'text/html'));
    await cache.put('/assets/index-OLD.js', makeRes('console.log("old")', 'application/javascript'));

    const { responsePromise, flushBackground } = dispatchFetch('/', 'navigate');
    expect(await (await responsePromise!).text()).toContain('index-OLD.js');
    await flushBackground();

    // Cached index.html MUST remain the old working version (atomic update)
    const stillOld = await cache.match('/index.html');
    expect(await stillOld!.text()).toContain('index-OLD.js');
  });

  it('atomically updates index.html and prunes stale hashed assets once new bundles succeed', async () => {
    const newHtml =
      '<link rel="stylesheet" href="/assets/index-NEW.css"><script type="module" src="/assets/index-NEW.js"></script>';
    const { cachesMock, dispatchFetch } = bootSw(async (input) => {
      const u = typeof input === 'string' ? input : input.url;
      if (u.includes('/index.html')) return makeRes(newHtml, 'text/html');
      if (u.includes('index-NEW.js')) return makeRes('console.log("new")', 'application/javascript');
      if (u.includes('index-NEW.css')) return makeRes('body{}', 'text/css');
      return makeRes('', 'text/plain', 404);
    });
    const cache = await cachesMock.open('zhiwu-shell-v21');
    await cache.put('/index.html', makeRes('<script src="/assets/index-PREV.js"></script>', 'text/html'));
    await cache.put('/assets/index-PREV.js', makeRes('prev', 'application/javascript'));
    await cache.put('/assets/index-ANCIENT.js', makeRes('ancient', 'application/javascript'));

    const { responsePromise, flushBackground } = dispatchFetch('/', 'navigate');
    await responsePromise;
    await flushBackground();

    expect(await (await cache.match('/index.html'))!.text()).toBe(newHtml);
    expect(await cache.match('/assets/index-NEW.js')).toBeTruthy();
    expect(await cache.match('/assets/index-NEW.css')).toBeTruthy();
    // Keeps previous active bundle, prunes ancient orphan bundle
    expect(await cache.match('/assets/index-PREV.js')).toBeTruthy();
    expect(await cache.match('/assets/index-ANCIENT.js')).toBeUndefined();
  });

  it('serves hashed /assets/* purely from cache with zero background network calls', async () => {
    let networkCalls = 0;
    const { cachesMock, dispatchFetch } = bootSw(async () => {
      networkCalls++;
      return makeRes('net', 'application/javascript');
    });
    const cache = await cachesMock.open('zhiwu-shell-v21');
    await cache.put('/assets/index-ABC.js', makeRes('cached-js', 'application/javascript'));

    const { responsePromise, flushBackground } = dispatchFetch('/assets/index-ABC.js');
    expect(await (await responsePromise!).text()).toBe('cached-js');
    await flushBackground();
    expect(networkCalls).toBe(0);
  });

  it('never intercepts /sw.js itself so the browser can update the service worker', () => {
    const { dispatchFetch } = bootSw(async () => makeRes('', 'application/javascript'));
    const { intercepted } = dispatchFetch('/sw.js');
    expect(intercepted).toBe(false);
  });
});
