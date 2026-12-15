import { describe, expect, it } from 'vitest';
import type {
  GitHubConfig,
  NoteRecord,
  SyncMeta,
  WorkspaceMetaRecord,
} from '../types';
import { GitHubError, type GitHubFileResult, type GitHubTreeResponse } from './github';
import {
  createSyncEngine,
  isNoteFile,
  normalizeWorkspaceMeta,
  resolveSyncNamespace,
  WORKSPACE_META_PATH,
  type SyncLocalStore,
  type SyncRemoteRepo,
} from './sync';

function createMemoryStore(): SyncLocalStore & {
  notesByNs: Map<string, Map<string, NoteRecord>>;
  metaByNs: Map<string, WorkspaceMetaRecord>;
  syncMetaByNs: Map<string, SyncMeta>;
} {
  const notesByNs = new Map<string, Map<string, NoteRecord>>();
  const metaByNs = new Map<string, WorkspaceMetaRecord>();
  const syncMetaByNs = new Map<string, SyncMeta>();

  const bucket = (ns: string) => {
    let map = notesByNs.get(ns);
    if (!map) {
      map = new Map();
      notesByNs.set(ns, map);
    }
    return map;
  };

  return {
    notesByNs,
    metaByNs,
    syncMetaByNs,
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

interface MockRemoteFile {
  content: string;
  sha: string;
}

function createMockRemote(initial: Record<string, MockRemoteFile> = {}) {
  const files = new Map<string, MockRemoteFile>(Object.entries(initial));
  let shaCounter = 1;
  const hooks: {
    onPut?: (path: string, content: string, sha?: string) => Promise<{ sha: string } | void>;
    onDelete?: (path: string, sha: string) => Promise<void>;
    onFetchFile?: (path: string) => Promise<GitHubFileResult | void>;
  } = {};

  const remote: SyncRemoteRepo = {
    async fetchTree(): Promise<GitHubTreeResponse> {
      return {
        sha: `tree-${shaCounter}`,
        truncated: false,
        tree: [...files.entries()].map(([path, f]) => ({
          path,
          mode: '100644',
          type: 'blob',
          sha: f.sha,
          size: f.content.length,
        })),
      };
    },
    async fetchBlob(_cfg, sha) {
      for (const f of files.values()) {
        if (f.sha === sha) return f.content;
      }
      throw new GitHubError(404, `Blob ${sha} not found`);
    },
    async fetchFile(_cfg, path) {
      if (hooks.onFetchFile) {
        const res = await hooks.onFetchFile(path);
        if (res) return res;
      }
      const f = files.get(path);
      if (!f) throw new GitHubError(404, 'Not Found');
      return { ...f };
    },
    async putFile(_cfg, path, content, sha) {
      if (hooks.onPut) {
        const res = await hooks.onPut(path, content, sha);
        if (res) return res;
      }
      const existing = files.get(path);
      if (existing && existing.sha !== sha) {
        throw new GitHubError(409, 'SHA mismatch');
      }
      const nextSha = `sha-${++shaCounter}`;
      files.set(path, { content, sha: nextSha });
      return { sha: nextSha };
    },
    async deleteFile(_cfg, path, sha) {
      if (hooks.onDelete) {
        await hooks.onDelete(path, sha);
      }
      const existing = files.get(path);
      if (!existing) throw new GitHubError(404, 'Not Found');
      if (existing.sha !== sha) throw new GitHubError(409, 'SHA mismatch');
      files.delete(path);
    },
  };

  return { remote, files, hooks };
}

const repoA: GitHubConfig = {
  id: 'repo-a',
  repo: 'demo/notes-a',
  branch: 'main',
  token: 'tok-a',
  repoMode: 'notes',
};

const repoB: GitHubConfig = {
  id: 'repo-b',
  repo: 'demo/notes-b',
  branch: 'main',
  token: 'tok-b',
  repoMode: 'notes',
};

describe('SyncEngine', () => {
  it('resolves namespace consistently from config id', () => {
    expect(resolveSyncNamespace(repoA)).toBe('repo-a');
    expect(resolveSyncNamespace({ ...repoA, id: '  ' })).toBe('default');
    expect(resolveSyncNamespace(null)).toBe('default');
  });

  it('filters notes vs code files accurately', () => {
    expect(isNoteFile('one/hello.md', 'notes')).toBe(true);
    expect(isNoteFile('.hidden/secret.md', 'notes')).toBe(false);
    expect(isNoteFile(WORKSPACE_META_PATH, 'notes')).toBe(false);
    expect(isNoteFile('Makefile', 'code', 200)).toBe(true);
    expect(isNoteFile('node_modules/pkg/index.js', 'code', 200)).toBe(false);
    expect(isNoteFile('logo.png', 'code', 200)).toBe(false);
    expect(isNoteFile('huge.txt', 'code', 2 * 1024 * 1024)).toBe(false);
  });

  it('preserves in-flight edits made while a push is in progress', async () => {
    const store = createMemoryStore();
    const { remote, files, hooks } = createMockRemote({
      'one/draft.md': { content: 'v1', sha: 'sha-v1' },
    });
    await store.saveNote(
      {
        path: 'one/draft.md',
        content: 'v2-uploading',
        sha: 'sha-v1',
        updatedAt: 1000,
        status: 'dirty',
      },
      'repo-a'
    );

    // Simulate user typing again while putFile is in flight
    hooks.onPut = async (path, content) => {
      await store.saveNote(
        {
          path,
          content: 'v3-typed-in-flight',
          sha: 'sha-v1',
          updatedAt: 2000,
          status: 'dirty',
        },
        'repo-a'
      );
      files.set(path, { content, sha: 'sha-v2' });
      return { sha: 'sha-v2' };
    };

    const engine = createSyncEngine({ store, remote, now: () => 3000 });
    const summary = await engine.sync(repoA);

    expect(summary.pushed).toBe(1);
    const saved = await store.getNote('one/draft.md', 'repo-a');
    expect(saved?.content).toBe('v3-typed-in-flight');
    expect(saved?.sha).toBe('sha-v2');
    expect(saved?.status).toBe('dirty');
  });

  it('converges 409 push when remote content matches local, and marks conflict when it differs', async () => {
    const store = createMemoryStore();
    const { remote } = createMockRemote({
      'one/same.md': { content: 'identical', sha: 'sha-remote-same' },
      'one/diff.md': { content: 'remote-version', sha: 'sha-remote-diff' },
    });

    await store.saveNote(
      { path: 'one/same.md', content: 'identical', sha: 'stale-sha', updatedAt: 100, status: 'dirty' },
      'repo-a'
    );
    await store.saveNote(
      { path: 'one/diff.md', content: 'local-version', sha: 'stale-sha', updatedAt: 100, status: 'dirty' },
      'repo-a'
    );

    const engine = createSyncEngine({ store, remote, now: () => 500 });
    const summary = await engine.sync(repoA);

    expect(summary.conflicts).toBe(1);
    const same = await store.getNote('one/same.md', 'repo-a');
    expect(same?.status).toBe('synced');
    expect(same?.sha).toBe('sha-remote-same');

    const diff = await store.getNote('one/diff.md', 'repo-a');
    expect(diff?.status).toBe('conflict');
    expect(diff?.conflictRemoteContent).toBe('remote-version');
    expect(diff?.conflictRemoteSha).toBe('sha-remote-diff');
  });

  it('retries stale-SHA delete cleanly and removes local tombstone on 404', async () => {
    const store = createMemoryStore();
    const { remote, files } = createMockRemote({
      'one/stale-del.md': { content: 'remote-updated', sha: 'sha-latest' },
    });

    await store.saveNote(
      { path: 'one/stale-del.md', content: 'old', sha: 'sha-old', updatedAt: 100, status: 'deleted' },
      'repo-a'
    );
    await store.saveNote(
      { path: 'one/already-gone.md', content: 'old', sha: 'sha-gone', updatedAt: 100, status: 'deleted' },
      'repo-a'
    );

    const engine = createSyncEngine({ store, remote, now: () => 500 });
    const summary = await engine.sync(repoA);

    expect(summary.deleted).toBe(1);
    expect(summary.failed).toBe(0);
    expect(files.has('one/stale-del.md')).toBe(false);
    expect(await store.getNote('one/stale-del.md', 'repo-a')).toBeUndefined();
    expect(await store.getNote('one/already-gone.md', 'repo-a')).toBeUndefined();
  });

  it('isolates per-note push failures without blocking other notes or pulls', async () => {
    const store = createMemoryStore();
    const { remote, hooks } = createMockRemote({
      'one/remote-new.md': { content: 'from-cloud', sha: 'sha-cloud' },
    });

    await store.saveNote(
      { path: 'one/bad.md', content: 'fail me', updatedAt: 100, status: 'local-only' },
      'repo-a'
    );
    await store.saveNote(
      { path: 'one/good.md', content: 'push me', updatedAt: 100, status: 'local-only' },
      'repo-a'
    );

    hooks.onPut = async (path) => {
      if (path === 'one/bad.md') throw new GitHubError(500, 'Internal Error');
    };

    const engine = createSyncEngine({ store, remote, now: () => 600 });
    const summary = await engine.sync(repoA);

    expect(summary.failed).toBe(1);
    expect(summary.failedPaths).toEqual(['one/bad.md']);
    expect(summary.pushed).toBe(1);
    expect(summary.pulled).toBe(1);
    expect((await store.getNote('one/bad.md', 'repo-a'))?.syncError).toContain('Internal Error');
    expect((await store.getNote('one/good.md', 'repo-a'))?.status).toBe('synced');
    expect((await store.getNote('one/remote-new.md', 'repo-a'))?.content).toBe('from-cloud');
  });

  it('merges .zhiwu.json by updatedAt on 409 conflict', async () => {
    const store = createMemoryStore();
    const remoteMeta = normalizeWorkspaceMeta({
      folderOrder: ['remote-dir'],
      pinnedNotes: ['one/remote.md'],
      updatedAt: 2000,
    });
    const { remote } = createMockRemote({
      [WORKSPACE_META_PATH]: {
        content: JSON.stringify(remoteMeta),
        sha: 'meta-remote-sha',
      },
    });

    await store.saveWorkspaceMetaRecord(
      {
        meta: normalizeWorkspaceMeta({
          folderOrder: ['local-dir'],
          pinnedNotes: ['one/local.md'],
          updatedAt: 1000,
        }),
        sha: 'meta-stale-sha',
        dirty: true,
      },
      'repo-a'
    );

    const engine = createSyncEngine({ store, remote, now: () => 2500 });
    const summary = await engine.sync(repoA);

    expect(summary.metaUpdated).toBe(true);
    const savedMeta = await store.getWorkspaceMetaRecord('repo-a');
    expect(savedMeta?.dirty).toBe(false);
    expect(savedMeta?.meta.folderOrder).toEqual(['remote-dir']);
  });

  it('refreshes a single note strictly within its explicit namespace and honors cooldown', async () => {
    const store = createMemoryStore();
    const { remote } = createMockRemote({
      'one/doc.md': { content: 'updated-on-github', sha: 'sha-2' },
    });

    await store.saveNote(
      { path: 'one/doc.md', content: 'old-a', sha: 'sha-1', updatedAt: 100, status: 'synced' },
      'repo-a'
    );
    await store.saveNote(
      { path: 'one/doc.md', content: 'untouched-b', sha: 'sha-b', updatedAt: 100, status: 'synced' },
      'repo-b'
    );

    let clock = 10_000;
    const engine = createSyncEngine({ store, remote, now: () => clock });

    const refreshed = await engine.refreshNote(repoA, 'one/doc.md');
    expect(refreshed?.content).toBe('updated-on-github');
    expect(refreshed?.sha).toBe('sha-2');
    // Repo B must remain completely untouched
    expect((await store.getNote('one/doc.md', 'repo-b'))?.content).toBe('untouched-b');

    // Within 30s cooldown, second refresh is skipped
    clock += 5_000;
    expect(await engine.refreshNote(repoA, 'one/doc.md')).toBeNull();
  });

  it('resolves conflicts (keep-local, use-remote, save-both) and sync issues cleanly', async () => {
    const store = createMemoryStore();
    const { remote } = createMockRemote({
      'one/c.md': { content: 'cloud-c', sha: 'sha-cloud-c' },
    });

    await store.saveNote(
      {
        path: 'one/c.md',
        content: 'local-c',
        sha: 'sha-old',
        updatedAt: 100,
        status: 'conflict',
        conflictRemoteContent: 'cloud-c',
        conflictRemoteSha: 'sha-cloud-c',
      },
      'repo-a'
    );

    const engine = createSyncEngine({ store, remote, now: () => 900 });
    const resolved = await engine.resolveConflict(repoA, 'one/c.md', 'save-both');
    expect(resolved).toBe(true);

    const mainNote = await store.getNote('one/c.md', 'repo-a');
    const copyNote = await store.getNote('one/c (本地副本).md', 'repo-a');
    expect(mainNote?.status).toBe('synced');
    expect(mainNote?.content).toBe('cloud-c');
    expect(copyNote?.status).toBe('local-only');
    expect(copyNote?.content).toBe('local-c');

    // Sync issue: force-push on missing remote file converts to local-only
    await store.saveNote(
      {
        path: 'one/missing.md',
        content: 'stuck',
        sha: 'dead-sha',
        updatedAt: 100,
        status: 'dirty',
        syncError: '409',
      },
      'repo-a'
    );
    const issueRes = await engine.resolveSyncIssue(repoA, 'one/missing.md', 'force-push');
    expect(issueRes.outcome).toBe('queued-force-push');
    expect(issueRes.shouldSync).toBe(true);
    const fixed = await store.getNote('one/missing.md', 'repo-a');
    expect(fixed?.status).toBe('local-only');
    expect(fixed?.sha).toBeUndefined();
    expect(fixed?.syncError).toBeUndefined();
  });

  it('never resurrects a note deleted in-flight during putFile and never deletes a note edited in-flight', async () => {
    const store = createMemoryStore();
    const { remote, hooks } = createMockRemote({
      'one/push-del.md': { content: 'v0', sha: 'sha-v0' },
    });

    await store.saveNote(
      { path: 'one/push-del.md', content: 'v1', sha: 'sha-v0', updatedAt: 100, status: 'dirty' },
      'repo-a'
    );
    await store.saveNote(
      { path: 'one/remote-gone.md', content: 'old', sha: 'sha-old', updatedAt: 100, status: 'synced' },
      'repo-a'
    );

    hooks.onPut = async (path) => {
      if (path === 'one/push-del.md') {
        // User deletes the note while putFile is in flight
        await store.saveNote(
          { path: 'one/push-del.md', content: '', sha: 'sha-v0', updatedAt: 200, status: 'deleted' },
          'repo-a'
        );
        // User also edits a remotely-deleted note before Step 3 runs
        await store.saveNote(
          { path: 'one/remote-gone.md', content: 'fresh local edit', sha: 'sha-old', updatedAt: 200, status: 'dirty' },
          'repo-a'
        );
      }
    };

    const engine = createSyncEngine({ store, remote, now: () => 500 });
    await engine.sync(repoA);

    const delNote = await store.getNote('one/push-del.md', 'repo-a');
    expect(delNote?.status).toBe('deleted');
    expect(delNote?.sha).not.toBe('sha-v0');

    const editedNote = await store.getNote('one/remote-gone.md', 'repo-a');
    expect(editedNote?.status).toBe('dirty');
    expect(editedNote?.content).toBe('fresh local edit');
  });

  it('keeps local dirty .zhiwu.json when Step 1b push fails and avoids overwriting existing conflict copies', async () => {
    const store = createMemoryStore();
    const remoteMeta = normalizeWorkspaceMeta({ folderOrder: ['cloud-dir'], updatedAt: 100 });
    const { remote, hooks } = createMockRemote({
      [WORKSPACE_META_PATH]: { content: JSON.stringify(remoteMeta), sha: 'meta-cloud-sha' },
    });

    await store.saveWorkspaceMetaRecord(
      {
        meta: normalizeWorkspaceMeta({ folderOrder: ['local-dir'], updatedAt: 200 }),
        sha: 'meta-old-sha',
        dirty: true,
      },
      'repo-a'
    );

    hooks.onPut = async (path) => {
      if (path === WORKSPACE_META_PATH) throw new GitHubError(500, 'Network fail');
    };

    const engine = createSyncEngine({ store, remote, now: () => 300 });
    await engine.sync(repoA);

    const metaAfter = await store.getWorkspaceMetaRecord('repo-a');
    expect(metaAfter?.dirty).toBe(true);
    expect(metaAfter?.meta.folderOrder).toEqual(['local-dir']);

    // Existing copy must not be overwritten on repeated save-both
    await store.saveNote(
      { path: 'one/doc (本地副本).md', content: 'first-copy', updatedAt: 100, status: 'local-only' },
      'repo-a'
    );
    await store.saveNote(
      {
        path: 'one/doc.md',
        content: 'second-local',
        sha: 's1',
        updatedAt: 200,
        status: 'conflict',
        conflictRemoteContent: 'cloud-doc',
        conflictRemoteSha: 's2',
      },
      'repo-a'
    );

    await engine.resolveConflict(repoA, 'one/doc.md', 'save-both');
    expect((await store.getNote('one/doc (本地副本).md', 'repo-a'))?.content).toBe('first-copy');
    expect((await store.getNote('one/doc (本地副本)-1.md', 'repo-a'))?.content).toBe('second-local');
  });

  it('preserves newer in-flight local edits during 409 conflict reconciliation', async () => {
    const store = createMemoryStore();
    const { remote, hooks } = createMockRemote({
      'one/a.md': { content: 'remote-v2', sha: 'remote-sha' },
    });
    await store.saveNote(
      { path: 'one/a.md', content: 'v1-edit', sha: 'stale-sha', updatedAt: 10, status: 'dirty' },
      'repo-a'
    );
    hooks.onPut = async (path) => {
      if (path === 'one/a.md') {
        await store.saveNote(
          { path: 'one/a.md', content: 'v2-newer-user-edit', sha: 'stale-sha', updatedAt: 25, status: 'dirty' },
          'repo-a'
        );
        throw new GitHubError(409, 'Conflict');
      }
    };

    const engine = createSyncEngine({ store, remote, now: () => 50 });
    await engine.sync(repoA);
    expect((await store.getNote('one/a.md', 'repo-a'))?.content).toBe('v2-newer-user-edit');
  });

  it('deduplicates concurrent sync() calls on the same namespace and tracks failedPaths on pull errors', async () => {
    const store = createMemoryStore();
    let releaseFirstTree: (() => void) | null = null;
    let treeCalls = 0;
    const engine = createSyncEngine({
      store,
      now: () => 100,
      remote: {
        fetchTree: async () => {
          treeCalls++;
          if (treeCalls === 1) {
            await new Promise<void>((resolve) => { releaseFirstTree = resolve; });
          }
          return { sha: 't1', truncated: false, tree: [{ path: 'one/broken.md', mode: '100644', sha: 'b1', type: 'blob', size: 10 }] };
        },
        fetchBlob: async () => { throw new Error('Network 500'); },
        fetchFile: async () => ({ content: '', sha: '' }),
        putFile: async () => ({ sha: '' }),
        deleteFile: async () => {},
      },
    });

    const p1 = engine.sync(repoA);
    const p2 = engine.sync(repoA);
    await new Promise((r) => setTimeout(r, 10));
    expect(engine.isSyncing('repo-a')).toBe(true);
    releaseFirstTree!();
    const [s1, s2] = await Promise.all([p1, p2]);
    expect(treeCalls).toBe(1);
    expect(s1.failed).toBe(1);
    expect(s1.failedPaths).toEqual(['one/broken.md']);
    expect(s2.failedPaths).toEqual(['one/broken.md']);
    expect(engine.isSyncing('repo-a')).toBe(false);
  });

  it('inherits deleted tombstone sha when resolveConflict save-both reuses a tombstoned copy path', async () => {
    const store = createMemoryStore();
    await store.saveNote(
      {
        path: 'one/doc.md',
        content: 'local',
        sha: 'old',
        updatedAt: 10,
        status: 'conflict',
        conflictRemoteContent: 'remote',
        conflictRemoteSha: 'rsha',
      },
      'repo-a'
    );
    await store.saveNote(
      { path: 'one/doc (本地副本).md', content: 'old copy', sha: 'tombstone-sha-999', updatedAt: 5, status: 'deleted' },
      'repo-a'
    );

    const engine = createSyncEngine({ store, now: () => 200 });
    await engine.resolveConflict(repoA, 'one/doc.md', 'save-both');
    const copy = await store.getNote('one/doc (本地副本).md', 'repo-a');
    expect(copy?.sha).toBe('tombstone-sha-999');
    expect(copy?.status).toBe('dirty');
  });

  it('does not resurrect a locally deleted local-only note on 422/409 push conflict', async () => {
    const store = createMemoryStore();
    const { remote, hooks } = createMockRemote({
      'one/a.md': { content: 'remote', sha: 'rsha' },
    });
    await store.saveNote(
      { path: 'one/a.md', content: 'draft', updatedAt: 10, status: 'local-only' },
      'repo-a'
    );
    hooks.onPut = async (path) => {
      if (path === 'one/a.md') {
        await store.removeNoteRecord(path, 'repo-a');
        throw new GitHubError(422, 'Unprocessable Entity');
      }
    };
    const engine = createSyncEngine({ store, remote, now: () => 50 });
    const summary = await engine.sync(repoA);
    expect(summary.conflicts).toBe(0);
    expect((await store.getNote('one/a.md', 'repo-a'))?.content).toBe('remote');
    expect((await store.getNote('one/a.md', 'repo-a'))?.status).toBe('synced');
  });

  it('preserves in-flight user edits on failed putFile and same-millisecond edits on successful putFile', async () => {
    const store = createMemoryStore();
    const { remote, hooks } = createMockRemote({
      'one/fail.md': { content: 'v1', sha: 'sha1' },
      'one/same-ms.md': { content: 'v1', sha: 'sha2' },
    });
    await store.saveNote(
      { path: 'one/fail.md', content: 'v1', sha: 'sha1', updatedAt: 1000, status: 'dirty' },
      'repo-a'
    );
    await store.saveNote(
      { path: 'one/same-ms.md', content: 'v1', sha: 'sha2', updatedAt: 1000, status: 'dirty' },
      'repo-a'
    );
    hooks.onPut = async (path) => {
      if (path === 'one/fail.md') {
        await store.saveNote(
          { path: 'one/fail.md', content: 'v2-in-flight', sha: 'sha1', updatedAt: 1050, status: 'dirty' },
          'repo-a'
        );
        throw new GitHubError(500, 'Server Error');
      }
      if (path === 'one/same-ms.md') {
        await store.saveNote(
          { path: 'one/same-ms.md', content: 'v2-same-ms', sha: 'sha2', updatedAt: 1000, status: 'dirty' },
          'repo-a'
        );
      }
    };

    const engine = createSyncEngine({ store, remote, now: () => 1000 });
    await engine.sync(repoA);
    expect((await store.getNote('one/fail.md', 'repo-a'))?.content).toBe('v2-in-flight');
    expect((await store.getNote('one/fail.md', 'repo-a'))?.syncError).toContain('Server Error');
    expect((await store.getNote('one/same-ms.md', 'repo-a'))?.content).toBe('v2-same-ms');
    expect((await store.getNote('one/same-ms.md', 'repo-a'))?.status).toBe('dirty');
  });

  it('keeps deleted tombstones deleted on force-push retry and returns null preferredPath on use-remote 404', async () => {
    const store = createMemoryStore();
    const { remote } = createMockRemote({
      'one/del.md': { content: 'old', sha: 'sha-del' },
    });
    await store.saveNote(
      { path: 'one/del.md', content: 'old', sha: 'sha-del', updatedAt: 100, status: 'deleted', syncError: '500' },
      'repo-a'
    );
    await store.saveNote(
      { path: 'one/gone.md', content: 'local', sha: 'sha-g', updatedAt: 100, status: 'dirty', syncError: 'fail' },
      'repo-a'
    );

    const engine = createSyncEngine({ store, remote, now: () => 200 });
    await engine.resolveSyncIssue(repoA, 'one/del.md', 'force-push');
    const delAfter = await store.getNote('one/del.md', 'repo-a');
    expect(delAfter?.status).toBe('deleted');
    expect(delAfter?.syncError).toBeUndefined();

    const useRemote404 = await engine.resolveSyncIssue(repoA, 'one/gone.md', 'use-remote');
    expect(useRemote404.preferredPath).toBeNull();
  });

  it('does not poison refreshNote cooldown when a transient fetch fails', async () => {
    const store = createMemoryStore();
    await store.saveNote(
      { path: 'one/doc.md', content: 'v1', sha: 'sha1', updatedAt: 100, status: 'synced' },
      'repo-a'
    );
    let calls = 0;
    let clock = 1000;
    const engine = createSyncEngine({
      store,
      now: () => clock,
      remote: {
        fetchTree: async () => ({ sha: 't1', truncated: false, tree: [] }),
        fetchBlob: async () => '',
        fetchFile: async () => {
          calls++;
          if (calls === 1) throw new GitHubError(503, 'Transient');
          return { content: 'v2-remote', sha: 'sha2' };
        },
        putFile: async () => ({ sha: 'sha2' }),
        deleteFile: async () => {},
      },
    });

    await expect(engine.refreshNote(repoA, 'one/doc.md')).rejects.toThrow('Transient');
    clock += 5000;
    const refreshed = await engine.refreshNote(repoA, 'one/doc.md');
    expect(calls).toBe(2);
    expect(refreshed?.content).toBe('v2-remote');
  });
  it('preserves in-flight recreated note during remote deleteFile and clears stale sha', async () => {
    const store = createMemoryStore();
    const { remote } = createMockRemote({
      'one/recreate.md': { content: 'old', sha: 'sha-old' },
    });
    await store.saveNote(
      { path: 'one/recreate.md', content: 'old', sha: 'sha-old', updatedAt: 10, status: 'deleted' },
      'repo-a'
    );
    const origDelete = remote.deleteFile;
    remote.deleteFile = async (cfg, path, sha) => {
      await origDelete(cfg, path, sha);
      await store.saveNote(
        { path: 'one/recreate.md', content: 'recreated', sha: 'sha-old', updatedAt: 20, status: 'dirty' },
        'repo-a'
      );
    };

    const engine = createSyncEngine({ store, remote, now: () => 50 });
    await engine.sync(repoA);
    const note = await store.getNote('one/recreate.md', 'repo-a');
    expect(note?.content).toBe('recreated');
    expect(note?.sha).toBeUndefined();
    expect(note?.status).toBe('local-only');
  });

  it('skips Step 3 pruning and marks summary.truncated when treeRes.truncated is true', async () => {
    const store = createMemoryStore();
    await store.saveNote(
      { path: 'one/kept.md', content: 'hi', sha: 's1', updatedAt: 10, status: 'synced' },
      'repo-a'
    );
    const engine = createSyncEngine({
      store,
      now: () => 100,
      remote: {
        fetchTree: async () => ({ sha: 't1', truncated: true, tree: [] }),
        fetchBlob: async () => '',
        fetchFile: async () => ({ content: '', sha: '' }),
        putFile: async () => ({ sha: '' }),
        deleteFile: async () => {},
      },
    });

    const summary = await engine.sync(repoA);
    expect(summary.truncated).toBe(true);
    expect(summary.deleted).toBe(0);
    expect(await store.getNote('one/kept.md', 'repo-a')).toBeDefined();
  });

  it('returns null from refreshNote if sync starts or local sha changes while fetching', async () => {
    const store = createMemoryStore();
    await store.saveNote(
      { path: 'one/a.md', content: 'v1', sha: 'sha1', updatedAt: 10, status: 'synced' },
      'repo-a'
    );
    let mode: 'sha-changed' | 'sync-started' = 'sha-changed';
    let releaseSync: (() => void) | null = null;
    const engine = createSyncEngine({
      store,
      now: () => 1000,
      remote: {
        fetchTree: async () => {
          await new Promise<void>((resolve) => { releaseSync = resolve; });
          return { sha: 't1', truncated: false, tree: [{ path: 'one/a.md', mode: '100644', sha: 'sha1', type: 'blob' }] };
        },
        fetchBlob: async () => 'v1',
        fetchFile: async () => {
          if (mode === 'sha-changed') {
            await store.saveNote(
              { path: 'one/a.md', content: 'v1-updated', sha: 'sha-newer', updatedAt: 20, status: 'synced' },
              'repo-a'
            );
          } else {
            void engine.sync(repoA);
          }
          return { content: 'v2-remote', sha: 'sha2' };
        },
        putFile: async () => ({ sha: 'sha2' }),
        deleteFile: async () => {},
      },
    });

    expect(await engine.refreshNote(repoA, 'one/a.md', { force: true })).toBeNull();

    mode = 'sync-started';
    await store.saveNote(
      { path: 'one/a.md', content: 'v1', sha: 'sha1', updatedAt: 10, status: 'synced' },
      'repo-a'
    );
    expect(await engine.refreshNote(repoA, 'one/a.md', { force: true })).toBeNull();
    (releaseSync as (() => void) | null)?.();
  });

  it('preserves newer in-flight workspace meta edits across Step 1b and Step 2b', async () => {
    const store = createMemoryStore();
    const { remote, hooks } = createMockRemote({
      '.zhiwu.json': { content: JSON.stringify({ version: 1, folderOrder: ['remote'], pinnedFolders: [], pinnedNotes: [], emptyFolders: [], updatedAt: 50 }), sha: 'meta-r1' },
    });
    await store.saveWorkspaceMetaRecord(
      { meta: { version: 1, folderOrder: ['a'], pinnedFolders: [], pinnedNotes: [], emptyFolders: [], updatedAt: 100 }, sha: 'meta-r1', dirty: true },
      'repo-a'
    );
    hooks.onPut = async (path) => {
      if (path === '.zhiwu.json') {
        await store.saveWorkspaceMetaRecord(
          { meta: { version: 1, folderOrder: ['a', 'b'], pinnedFolders: [], pinnedNotes: [], emptyFolders: [], updatedAt: 200 }, sha: 'meta-r1', dirty: true },
          'repo-a'
        );
      }
    };

    const engine = createSyncEngine({ store, remote, now: () => 300 });
    await engine.sync(repoA);
    const afterPush = await store.getWorkspaceMetaRecord('repo-a');
    expect(afterPush?.dirty).toBe(true);
    expect(afterPush?.meta.folderOrder).toEqual(['a', 'b']);

    await store.saveWorkspaceMetaRecord(
      { meta: { version: 1, folderOrder: ['a'], pinnedFolders: [], pinnedNotes: [], emptyFolders: [], updatedAt: 100 }, sha: 'old-sha', dirty: false },
      'repo-a'
    );
    const origFetchBlob = remote.fetchBlob;
    remote.fetchBlob = async (cfg, sha) => {
      const res = await origFetchBlob(cfg, sha);
      await store.saveWorkspaceMetaRecord(
        { meta: { version: 1, folderOrder: ['local-new'], pinnedFolders: [], pinnedNotes: [], emptyFolders: [], updatedAt: 400 }, sha: 'old-sha', dirty: true },
        'repo-a'
      );
      return res;
    };
    await engine.sync(repoA);
    const afterPull = await store.getWorkspaceMetaRecord('repo-a');
    expect(afterPull?.dirty).toBe(true);
    expect(afterPull?.meta.folderOrder).toEqual(['local-new']);
  });

  it('appends local copy suffix after dotfiles instead of before the leading dot', async () => {
    const store = createMemoryStore();
    await store.saveNote(
      {
        path: 'src/.env',
        content: 'LOCAL=1',
        sha: 's1',
        updatedAt: 10,
        status: 'conflict',
        conflictRemoteContent: 'REMOTE=1',
        conflictRemoteSha: 's2',
      },
      'repo-a'
    );
    const engine = createSyncEngine({ store, now: () => 100 });
    await engine.resolveConflict(repoA, 'src/.env', 'save-both');
    expect((await store.getNote('src/.env (本地副本)', 'repo-a'))?.content).toBe('LOCAL=1');
  });

  it('preserves concurrent workspace metadata edits made in the same millisecond during Step 1b', async () => {
    const store = createMemoryStore();
    const t0 = 500;
    await store.saveWorkspaceMetaRecord(
      {
        meta: { version: 1, folderOrder: ['a'], pinnedFolders: [], pinnedNotes: [], emptyFolders: [], updatedAt: t0 },
        sha: 'meta-sha-0',
        dirty: true,
      },
      'repo-a'
    );
    const remote: SyncRemoteRepo = {
      async fetchTree() {
        return { sha: 'tree-1', tree: [], truncated: false };
      },
      async fetchBlob() {
        return '';
      },
      async fetchFile() {
        return { content: '', sha: '' };
      },
      async putFile(_cfg, path) {
        if (path === WORKSPACE_META_PATH) {
          await store.saveWorkspaceMetaRecord(
            {
              meta: {
                version: 1,
                folderOrder: ['a', 'b'],
                pinnedFolders: [],
                pinnedNotes: [],
                emptyFolders: [],
                updatedAt: t0,
              },
              sha: 'meta-sha-0',
              dirty: true,
            },
            'repo-a'
          );
        }
        return { sha: 'meta-sha-1' };
      },
      async deleteFile() {},
    };
    const engine = createSyncEngine({ store, remote, now: () => t0 });
    await engine.sync(repoA);
    const after = await store.getWorkspaceMetaRecord('repo-a');
    expect(after?.dirty).toBe(true);
    expect(after?.meta.folderOrder).toEqual(['a', 'b']);
  });
});
