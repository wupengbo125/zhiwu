import type { NoteRecord, SyncMeta, WorkspaceMetaRecord } from '../types';

const DEFAULT_DB_NAME = 'zhiwu-notes-db';
const DB_VERSION = 1;
const NOTES_STORE = 'notes';
const META_STORE = 'meta';

let activeNamespace = 'default';
const dbPromiseMap = new Map<string, Promise<IDBDatabase>>();

function getDbName(namespace = activeNamespace): string {
  const normalized = typeof namespace === 'string' ? namespace.trim() : '';
  if (!normalized || normalized === 'default') return DEFAULT_DB_NAME;
  return `zhiwu-repo-${normalized}`;
}

export function setActiveDbNamespace(namespace?: string | null): void {
  activeNamespace = namespace && namespace.trim() ? namespace.trim() : 'default';
}

export function getActiveDbNamespace(): string {
  return activeNamespace;
}

function openDB(namespace = activeNamespace): Promise<IDBDatabase> {
  const dbName = getDbName(namespace);
  const existing = dbPromiseMap.get(dbName);
  if (existing) return existing;

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(dbName, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(NOTES_STORE)) {
        db.createObjectStore(NOTES_STORE, { keyPath: 'path' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromiseMap.delete(dbName);
      };
      db.onclose = () => {
        if (dbPromiseMap.get(dbName) === promise) {
          dbPromiseMap.delete(dbName);
        }
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });

  dbPromiseMap.set(dbName, promise);
  promise.catch(() => {
    if (dbPromiseMap.get(dbName) === promise) {
      dbPromiseMap.delete(dbName);
    }
  });
  return promise;
}

export async function deleteRepoDatabase(namespace: string): Promise<void> {
  const dbName = getDbName(namespace);
  const existing = dbPromiseMap.get(dbName);
  if (existing) {
    try {
      const db = await existing;
      db.close();
    } catch {
      // ignore
    }
    dbPromiseMap.delete(dbName);
  }
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(dbName);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

export async function getAllNotes(namespace?: string): Promise<NoteRecord[]> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(NOTES_STORE, 'readonly');
    const req = tx.objectStore(NOTES_STORE).getAll();
    req.onsuccess = () => resolve((req.result as NoteRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function getNote(path: string, namespace?: string): Promise<NoteRecord | undefined> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(NOTES_STORE, 'readonly');
    const req = tx.objectStore(NOTES_STORE).get(path);
    req.onsuccess = () => resolve(req.result as NoteRecord | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function saveNote(note: NoteRecord, namespace?: string): Promise<void> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(NOTES_STORE, 'readwrite');
    tx.objectStore(NOTES_STORE).put(note);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

export async function removeNoteRecord(path: string, namespace?: string): Promise<void> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(NOTES_STORE, 'readwrite');
    tx.objectStore(NOTES_STORE).delete(path);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

export async function clearAllNotes(namespace?: string): Promise<void> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction([NOTES_STORE, META_STORE], 'readwrite');
    tx.objectStore(NOTES_STORE).clear();
    tx.objectStore(META_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

export async function getSyncMeta(namespace?: string): Promise<SyncMeta> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readonly');
    const req = tx.objectStore(META_STORE).get('sync');
    req.onsuccess = () => {
      const row = req.result as { key: string; value: SyncMeta } | undefined;
      resolve(row?.value ?? {});
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveSyncMeta(meta: SyncMeta, namespace?: string): Promise<void> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).put({ key: 'sync', value: meta });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

export async function getWorkspaceMetaRecord(namespace?: string): Promise<WorkspaceMetaRecord | null> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readonly');
    const req = tx.objectStore(META_STORE).get('workspace');
    req.onsuccess = () => {
      const row = req.result as { key: string; value: WorkspaceMetaRecord } | undefined;
      resolve(row?.value ?? null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveWorkspaceMetaRecord(
  record: WorkspaceMetaRecord,
  namespace?: string
): Promise<void> {
  const db = await openDB(namespace);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readwrite');
    tx.objectStore(META_STORE).put({ key: 'workspace', value: record });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}
