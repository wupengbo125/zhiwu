import { describe, expect, it } from 'vitest';
import {
  ACTIVE_REPO_KEY,
  CONFIG_KEY,
  createRepoRegistry,
  normalizeRepoInput,
  REPOS_KEY,
  type KeyValueStorage,
} from './repos';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('RepoRegistry', () => {
  it('normalizes GitHub repo URLs and suffixes consistently', () => {
    expect(normalizeRepoInput('https://github.com/alice/notes.git')).toBe('alice/notes');
    expect(normalizeRepoInput('  /alice/notes/  ')).toBe('alice/notes');
    expect(normalizeRepoInput('alice/notes')).toBe('alice/notes');
  });

  it('assigns "default" id to the first added repo so offline notes stay connected', () => {
    const storage = createMemoryStorage();
    const registry = createRepoRegistry({ storage, now: () => 123456 });

    const initial = registry.load();
    expect(initial).toEqual({ repos: [], activeRepoId: null });

    const first = registry.upsertRepo(
      initial,
      { repo: 'https://github.com/alice/zhiwu-notes.git', branch: '', token: ' tok1 ' },
      true
    );
    expect(first.saved.id).toBe('default');
    expect(first.saved.repo).toBe('alice/zhiwu-notes');
    expect(first.saved.branch).toBe('main');
    expect(first.saved.token).toBe('tok1');
    expect(first.state.activeRepoId).toBe('default');

    const second = registry.upsertRepo(
      first.state,
      { repo: 'alice/code-repo', branch: 'dev', token: 'tok2', repoMode: 'code' },
      true
    );
    expect(second.saved.id).toBe('repo_2n9c');
    expect(second.state.repos).toHaveLength(2);
    expect(second.state.activeRepoId).toBe('repo_2n9c');
  });

  it('migrates legacy single-repo CONFIG_KEY seamlessly as default', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      CONFIG_KEY,
      JSON.stringify({ repo: 'bob/legacy.git', branch: 'main', token: 'legacy-tok' })
    );

    const registry = createRepoRegistry({ storage });
    const loaded = registry.load();
    expect(loaded.repos).toHaveLength(1);
    expect(loaded.repos[0].id).toBe('default');
    expect(loaded.repos[0].repo).toBe('bob/legacy');
    expect(loaded.activeRepoId).toBe('default');
    expect(storage.getItem(REPOS_KEY)).toBeTruthy();
    expect(storage.getItem(ACTIVE_REPO_KEY)).toBe('default');
  });

  it('removes active repo and falls back to the next remaining repo', () => {
    const storage = createMemoryStorage();
    const registry = createRepoRegistry({ storage, now: () => 999 });
    const a = registry.upsertRepo({ repos: [], activeRepoId: null }, { repo: 'a/one', branch: 'main', token: 't1' });
    const b = registry.upsertRepo(a.state, { repo: 'a/two', branch: 'main', token: 't2' });

    const afterRemove = registry.removeRepo(b.state, b.saved.id!);
    expect(afterRemove.repos).toHaveLength(1);
    expect(afterRemove.activeRepoId).toBe('default');
  });

  it('verifies connections through the injected verifier adapter with normalized config', async () => {
    let seenRepo = '';
    const registry = createRepoRegistry({
      storage: createMemoryStorage(),
      verifier: async (cfg) => {
        seenRepo = cfg.repo;
        return { fullName: cfg.repo, defaultBranch: 'main', isPrivate: true };
      },
    });

    const info = await registry.verifyConnection({
      repo: 'https://github.com/alice/private.git',
      branch: '',
      token: 'tok',
    });
    expect(seenRepo).toBe('alice/private');
    expect(info.isPrivate).toBe(true);
  });

  it('never synthesizes duplicate repo IDs when loading entries with missing IDs', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      REPOS_KEY,
      JSON.stringify([
        { id: 'repo_1', repo: 'u/r1', token: 't1' },
        { repo: 'u/r2', token: 't2' },
      ])
    );
    const registry = createRepoRegistry({ storage });
    const loaded = registry.load();
    const ids = loaded.repos.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('deduplicates colliding explicit repo IDs when loading storage', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      REPOS_KEY,
      JSON.stringify([
        { id: 'repo_1', repo: 'u/r1', token: 't1' },
        { id: 'repo_1', repo: 'u/r2', token: 't2' },
      ])
    );
    const loaded = createRepoRegistry({ storage }).load();
    expect(new Set(loaded.repos.map((r) => r.id)).size).toBe(2);
  });
});
