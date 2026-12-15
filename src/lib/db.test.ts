import { describe, expect, it, vi } from 'vitest';
import { clearAllNotes, getAllNotes, removeNoteRecord, saveNote, saveSyncMeta, saveWorkspaceMetaRecord } from './db';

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
  it('rejects write transactions on onabort and evicts cached db on onversionchange/onclose', async () => {
    let opens = 0;
    const dbs: Array<Record<string, any>> = [];
    vi.stubGlobal('indexedDB', {
      open() {
        opens++;
        const req: Record<string, any> = {};
        const db: Record<string, any> = {
          close: vi.fn(),
          transaction: () => {
            const tx: Record<string, any> = {
              error: null,
              objectStore: () => ({
                put: () => {},
                delete: () => {},
                clear: () => {},
                getAll: () => {
                  const r: Record<string, any> = {};
                  queueMicrotask(() => { r.result = []; r.onsuccess?.(); });
                  return r;
                },
              }),
            };
            queueMicrotask(() => tx.onabort?.());
            return tx;
          },
        };
        dbs.push(db);
        queueMicrotask(() => {
          req.result = db;
          req.onsuccess?.();
        });
        return req;
      },
    });
    try {
      await expect(saveNote({ path: 'a.md', content: '', updatedAt: 1, status: 'local-only' }, 'abort-ns')).rejects.toThrow('Transaction aborted');
      await expect(removeNoteRecord('a.md', 'abort-ns')).rejects.toThrow('Transaction aborted');
      await expect(clearAllNotes('abort-ns')).rejects.toThrow('Transaction aborted');
      await expect(saveSyncMeta({}, 'abort-ns')).rejects.toThrow('Transaction aborted');
      await expect(saveWorkspaceMetaRecord({ meta: { version: 1, folderOrder: [], pinnedFolders: [], pinnedNotes: [], emptyFolders: [], updatedAt: 1 }, dirty: false }, 'abort-ns')).rejects.toThrow('Transaction aborted');
      expect(opens).toBe(1);

      dbs[0].onversionchange?.();
      expect(dbs[0].close).toHaveBeenCalledTimes(1);
      await getAllNotes('abort-ns');
      expect(opens).toBe(2);

      dbs[1].onclose?.();
      await getAllNotes('abort-ns');
      expect(opens).toBe(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
