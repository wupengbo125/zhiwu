import { describe, expect, it, vi } from 'vitest';
import { getAllNotes } from './db';

describe('IndexedDB wrapper', () => {
  it('evicts failed openDB promises so transient errors recover on retry and normalizes whitespace namespaces', async () => {
    let attempts = 0;
    const openedNames: string[] = [];
    vi.stubGlobal('indexedDB', {
      open(name: string) {
        openedNames.push(name);
        attempts++;
        const req: Record<string, any> = {};
        queueMicrotask(() => {
          if (attempts === 1) {
            req.error = new Error('transient open failure');
            req.onerror?.();
          } else {
            req.result = {
              transaction: () => ({
                objectStore: () => {
                  const r: Record<string, any> = {};
                  queueMicrotask(() => {
                    r.result = [];
                    r.onsuccess?.();
                  });
                  return { getAll: () => r };
                },
              }),
            };
            req.onsuccess?.();
          }
        });
        return req;
      },
    });
    try {
      await expect(getAllNotes('retry-ns')).rejects.toThrow('transient open failure');
      expect(await getAllNotes('retry-ns')).toEqual([]);
      expect(attempts).toBe(2);

      await getAllNotes('   ');
      await getAllNotes(' trimmed-ns ');
      expect(openedNames.slice(-2)).toEqual(['zhiwu-notes-db', 'zhiwu-repo-trimmed-ns']);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
