import { describe, expect, it } from 'vitest';
import type { NoteRecord, SyncMeta, WorkspaceMetaRecord } from '../types';
import type { SyncLocalStore } from './sync';
import {
  buildFolderTree,
  collectAvailableFolders,
  createWorkspaceStore,
  formatRepoFilePath,
  normalizeNotePath,
  resolveCollisionSafePath,
  resolveNoteRenamePath,
} from './workspace';

function createMemoryStore(): SyncLocalStore {
  const notesByNs = new Map<string, Map<string, NoteRecord>>();
  const metaByNs = new Map<string, WorkspaceMetaRecord>();
  const syncMetaByNs = new Map<string, SyncMeta>();

  const bucket = (ns: string) => {
    let m = notesByNs.get(ns);
    if (!m) {
      m = new Map();
      notesByNs.set(ns, m);
    }
    return m;
  };

  return {
    async getAllNotes(ns) {
      return [...bucket(ns).values()].map((n) => ({ ...n }));
    },
    async getNote(path, ns) {
      const hit = bucket(ns).get(path);
      return hit ? { ...hit } : undefined;
    },
    async saveNote(note, ns) {
      bucket(ns).set(note.path, { ...note });
    },
    async removeNoteRecord(path, ns) {
      bucket(ns).delete(path);
    },
    async getWorkspaceMetaRecord(ns) {
      const hit = metaByNs.get(ns);
      return hit ? { ...hit, meta: { ...hit.meta } } : null;
    },
    async saveWorkspaceMetaRecord(record, ns) {
      metaByNs.set(ns, { ...record, meta: { ...record.meta } });
    },
    async saveSyncMeta(meta, ns) {
      syncMetaByNs.set(ns, { ...meta });
    },
  };
}

describe('WorkspaceStore', () => {
  it('normalizes paths differently for notes mode vs code mode', () => {
    expect(normalizeNotePath('hello', 'notes')).toBe('one/hello.md');
    expect(normalizeNotePath('/docs/readme.txt/', 'notes')).toBe('docs/readme.txt');
    expect(normalizeNotePath('Makefile', 'code')).toBe('Makefile');
    expect(normalizeNotePath('/src/app.ts/', 'code')).toBe('src/app.ts');
  });

  it('resolves collision-safe suffixes for both extensioned and extensionless files', () => {
    expect(resolveCollisionSafePath('one/a.md', ['one/a.md', 'one/a-1.md'])).toBe('one/a-2.md');
    expect(resolveCollisionSafePath('Makefile', ['Makefile'])).toBe('Makefile-1');
    expect(resolveCollisionSafePath('one/a.md', ['one/a.md'], 'one/a.md')).toBe('one/a.md');
  });

  it('preserves the existing folder when renaming by filename only', () => {
    expect(resolveNoteRenamePath('交易心法与策略/未命名.md', '大本子', 'notes')).toBe(
      '交易心法与策略/大本子.md'
    );
    expect(resolveNoteRenamePath('AI 技术手册/未命名-1797577123456.md', '新笔记', 'notes')).toBe(
      'AI 技术手册/新笔记.md'
    );
    expect(resolveNoteRenamePath('交易心法与策略/旧名.md', '新目录/大本子', 'notes')).toBe(
      '新目录/大本子.md'
    );
    expect(resolveNoteRenamePath('交易心法与策略/旧名.md', '   ', 'notes')).toBeNull();
    expect(resolveNoteRenamePath('src/app.ts', 'main.ts', 'code')).toBe('src/main.ts');
    expect(resolveNoteRenamePath('README.md', 'NOTES.md', 'code')).toBe('NOTES.md');
    expect(resolveNoteRenamePath('one-agents.md', 'one-agents', 'notes')).toBe('one-agents.md');
    expect(resolveNoteRenamePath('one-agents.md', 'agents', 'notes')).toBe('agents.md');
  });

  it('formats copyable file path with repo name as the first segment', () => {
    expect(formatRepoFilePath('AI 技术手册/小本本.md', 'wupengbo125/zhiwu-notes')).toBe(
      'zhiwu-notes/AI 技术手册/小本本.md'
    );
    expect(formatRepoFilePath('one-agents.md', 'wupengbo125/one-skills')).toBe(
      'one-skills/one-agents.md'
    );
    expect(formatRepoFilePath('one/笔记.md', 'https://github.com/wupengbo125/zhiwu-notes.git')).toBe('zhiwu-notes/one/笔记.md');
    expect(formatRepoFilePath('one/笔记.md', null)).toBe('one/笔记.md');
  });

  it('tombstones synced notes and removes local-only notes on rename and delete', async () => {
    const store = createMemoryStore();
    const ws = createWorkspaceStore({ store, now: () => 500 });

    await store.saveNote(
      { path: 'one/synced.md', content: 'hi', sha: 'sha-1', updatedAt: 100, status: 'synced' },
      'ns1'
    );
    await store.saveNote(
      { path: 'one/local.md', content: 'draft', updatedAt: 100, status: 'local-only' },
      'ns1'
    );

    const renamed = await ws.renameNote('ns1', 'one/synced.md', 'one/renamed.md');
    expect(renamed.ok).toBe(true);
    expect((await store.getNote('one/synced.md', 'ns1'))?.status).toBe('deleted');
    expect((await store.getNote('one/renamed.md', 'ns1'))?.status).toBe('local-only');

    await ws.deleteNote('ns1', 'one/local.md');
    expect(await store.getNote('one/local.md', 'ns1')).toBeUndefined();
  });

  it('relocates folder notes with collision-safe names and tombstones synced originals', async () => {
    const store = createMemoryStore();
    const ws = createWorkspaceStore({ store, now: () => 800 });

    await store.saveNote(
      { path: 'one/dup.md', content: 'existing', updatedAt: 100, status: 'local-only' },
      'ns1'
    );
    await store.saveNote(
      { path: 'work/dup.md', content: 'from-work', sha: 'sha-w', updatedAt: 100, status: 'synced' },
      'ns1'
    );

    const res = await ws.deleteFolder('ns1', 'work');
    expect(res.movedCount).toBe(1);
    expect(res.relocatedPaths.get('work/dup.md')).toBe('one/dup-1.md');
    expect((await store.getNote('work/dup.md', 'ns1'))?.status).toBe('deleted');
    expect((await store.getNote('one/dup-1.md', 'ns1'))?.content).toBe('from-work');
  });

  it('builds sorted folder tree respecting pinned folders and explicit folderOrder', () => {
    const notes: NoteRecord[] = [
      { path: 'alpha/a.md', content: '# A', updatedAt: 100, status: 'synced' },
      { path: 'beta/b.md', content: '# B', updatedAt: 200, status: 'synced' },
      { path: 'gamma/c.md', content: '# C', updatedAt: 300, status: 'synced' },
    ];
    const tree = buildFolderTree(notes, ['empty'], ['beta', 'alpha'], ['gamma']);
    expect(tree.map((n) => n.path)).toEqual(['gamma', 'beta', 'alpha', 'empty']);
    expect(collectAvailableFolders(notes, ['empty'])).toEqual(['alpha', 'beta', 'empty', 'gamma']);
  });

  it('refuses to resurrect a deleted tombstone in updateNoteContent', async () => {
    const store = createMemoryStore();
    const ws = createWorkspaceStore({ store, now: () => 100 });
    await store.saveNote(
      { path: 'one/gone.md', content: '', sha: 'sha-1', updatedAt: 50, status: 'deleted' },
      'repo-a'
    );

    const res = await ws.updateNoteContent('repo-a', 'one/gone.md', 'zombie text');
    expect(res).toBeNull();
    expect((await store.getNote('one/gone.md', 'repo-a'))?.status).toBe('deleted');
  });

  it('inherits tombstone sha as dirty when recreating, renaming back, or relocating onto a deleted synced path', async () => {
    const store = createMemoryStore();
    const ws = createWorkspaceStore({ store, now: () => 900 });

    // 1. Delete synced note then recreate at same path
    await store.saveNote(
      { path: 'one/reborn.md', content: 'v1', sha: 'sha-reborn', updatedAt: 100, status: 'synced' },
      'ns1'
    );
    await ws.deleteNote('ns1', 'one/reborn.md');
    const recreated = await ws.createNote('ns1', 'one/reborn.md', { initialContent: 'v2' });
    expect(recreated.sha).toBe('sha-reborn');
    expect(recreated.status).toBe('dirty');

    // 2. Rename synced note away then rename back before sync
    await store.saveNote(
      { path: 'one/orig.md', content: 'orig', sha: 'sha-orig', updatedAt: 100, status: 'synced' },
      'ns1'
    );
    await ws.renameNote('ns1', 'one/orig.md', 'one/temp.md');
    const back = await ws.renameNote('ns1', 'one/temp.md', 'one/orig.md');
    expect(back.ok).toBe(true);
    expect(back.moved?.sha).toBe('sha-orig');
    expect(back.moved?.status).toBe('dirty');

    // 3. Delete folder relocating a note onto a deleted synced path in fallback folder
    await store.saveNote(
      { path: 'one/carry.md', content: 'old', sha: 'sha-carry', updatedAt: 100, status: 'deleted' },
      'ns1'
    );
    await store.saveNote(
      { path: 'work/carry.md', content: 'from-work', sha: 'sha-work', updatedAt: 200, status: 'synced' },
      'ns1'
    );
    const delRes = await ws.deleteFolder('ns1', 'work');
    expect(delRes.relocatedPaths.get('work/carry.md')).toBe('one/carry.md');
    const relocated = await store.getNote('one/carry.md', 'ns1');
    expect(relocated?.sha).toBe('sha-carry');
    expect(relocated?.status).toBe('dirty');
    expect(relocated?.content).toBe('from-work');
  });

  it('treats deleteFolder as a safe no-op when fallbackFolder equals folderPath (e.g. default one)', async () => {
    const store = createMemoryStore();
    const ws = createWorkspaceStore({ store, now: () => 950 });

    await store.saveNote(
      { path: 'one/synced.md', content: '# Synced', sha: 'sha1', updatedAt: 1, status: 'synced' },
      'ns1'
    );
    await store.saveNote(
      { path: 'one/local.md', content: '# Local', updatedAt: 2, status: 'local-only' },
      'ns1'
    );

    const res = await ws.deleteFolder('ns1', 'one');
    expect(res.movedCount).toBe(0);
    expect((await store.getNote('one/synced.md', 'ns1'))?.status).toBe('synced');
    expect((await store.getNote('one/local.md', 'ns1'))?.status).toBe('local-only');
  });

  it('never persists an empty note path when createNote receives slash-only input', async () => {
    const store = createMemoryStore();
    const ws = createWorkspaceStore({ store, now: () => 950 });

    const created = await ws.createNote('ns1', '///');
    expect(created.path.length).toBeGreaterThan(0);
    expect(created.path).not.toBe('');
  });

  it('treats deleteFolder as a safe no-op when fallbackFolder is a descendant of folderPath', async () => {
    const store = createMemoryStore();
    const ws = createWorkspaceStore({ store, now: () => 960 });
    await store.saveNote(
      { path: 'work/archive/keep.md', content: '# Keep', sha: 'sha-k', updatedAt: 1, status: 'synced' },
      'ns1'
    );
    const res = await ws.deleteFolder('ns1', 'work', { fallbackFolder: 'work/archive' });
    expect(res.movedCount).toBe(0);
    expect((await store.getNote('work/archive/keep.md', 'ns1'))?.status).toBe('synced');
  });

  it('treats renameNote to self as a no-op success instead of duplicate error', async () => {
    const store = createMemoryStore();
    const ws = createWorkspaceStore({ store, now: () => 970 });
    await store.saveNote(
      { path: 'one/doc.md', content: 'hello', sha: 's1', updatedAt: 100, status: 'synced' },
      'ns1'
    );
    const res = await ws.renameNote('ns1', 'one/doc.md', 'one/doc.md');
    expect(res.ok).toBe(true);
    expect(res.moved?.path).toBe('one/doc.md');
    expect((await store.getNote('one/doc.md', 'ns1'))?.status).toBe('synced');
  });

  it('normalizes repeated slashes, strips leading dots in notes mode, and ignores slash-only folders', () => {
    expect(normalizeNotePath('a///b/c', 'notes')).toBe('a/b/c.md');
    expect(normalizeNotePath('.secret', 'notes')).toBe('one/secret.md');
    expect(buildFolderTree([], ['/'], [], [])).toEqual([]);
  });
  it('preserves existing note in renameNote if saving moved target fails', async () => {
    const base = createMemoryStore();
    const store: SyncLocalStore = {
      ...base,
      async saveNote(note, ns) {
        if (note.path === 'one/dest.md') throw new Error('disk full');
        return base.saveNote(note, ns);
      },
    };
    const ws = createWorkspaceStore({ store, now: () => 500 });
    await base.saveNote(
      { path: 'one/src.md', content: 'important', sha: 'sha-1', updatedAt: 100, status: 'synced' },
      'ns1'
    );

    await expect(ws.renameNote('ns1', 'one/src.md', 'one/dest.md')).rejects.toThrow('disk full');
    expect((await base.getNote('one/src.md', 'ns1'))?.status).toBe('synced');
    expect(await base.getNote('one/dest.md', 'ns1')).toBeUndefined();
  });
});
