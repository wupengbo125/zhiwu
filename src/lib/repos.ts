import type { GitHubConfig } from '../types';
import { normalizeRepoSlug, testGitHubConnection } from './github';

export const CONFIG_KEY = 'zhiwu_github_config_v1';
export const REPOS_KEY = 'zhiwu_github_repos_v2';
export const ACTIVE_REPO_KEY = 'zhiwu_active_repo_id_v2';

export interface RepoRegistryState {
  repos: GitHubConfig[];
  activeRepoId: string | null;
}

export interface RepoConnectionInfo {
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type RepoConnectionVerifier = (config: GitHubConfig) => Promise<RepoConnectionInfo>;

export interface RepoRegistryOptions {
  storage?: KeyValueStorage;
  verifier?: RepoConnectionVerifier;
  now?: () => number;
}

export interface RepoRegistry {
  load(): RepoRegistryState;
  saveState(repos: GitHubConfig[], activeRepoId: string | null): RepoRegistryState;
  upsertRepo(
    current: RepoRegistryState,
    input: GitHubConfig,
    activate?: boolean
  ): { state: RepoRegistryState; saved: GitHubConfig };
  removeRepo(current: RepoRegistryState, repoId: string): RepoRegistryState;
  verifyConnection(config: GitHubConfig): Promise<RepoConnectionInfo>;
}

/** Single source of truth for sanitizing GitHub repo inputs (URL, .git suffix, slashes). */
export const normalizeRepoInput = normalizeRepoSlug;

function getBrowserStorage(): KeyValueStorage {
  if (typeof localStorage !== 'undefined') return localStorage;
  const mem = new Map<string, string>();
  return {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => {
      mem.set(k, v);
    },
    removeItem: (k) => {
      mem.delete(k);
    },
  };
}

function mintRepoId(existing: GitHubConfig[], now: () => number): string {
  if (existing.length === 0) return 'default';
  const taken = new Set(existing.map((r) => r.id).filter(Boolean));
  if (!taken.has('default')) return 'default';
  let candidate = `repo_${now().toString(36)}`;
  let suffix = 1;
  while (taken.has(candidate)) {
    candidate = `repo_${now().toString(36)}_${suffix++}`;
  }
  return candidate;
}

export function createRepoRegistry(options: RepoRegistryOptions = {}): RepoRegistry {
  const storage = options.storage ?? getBrowserStorage();
  const verifier = options.verifier ?? testGitHubConnection;
  const now = options.now ?? (() => Date.now());

  function saveState(repos: GitHubConfig[], activeRepoId: string | null): RepoRegistryState {
    storage.setItem(REPOS_KEY, JSON.stringify(repos));
    if (activeRepoId) {
      storage.setItem(ACTIVE_REPO_KEY, activeRepoId);
    } else {
      storage.removeItem(ACTIVE_REPO_KEY);
    }
    const nextActive = repos.find((r) => r.id === activeRepoId) ?? null;
    if (nextActive) {
      storage.setItem(CONFIG_KEY, JSON.stringify(nextActive));
    } else {
      storage.removeItem(CONFIG_KEY);
    }
    return { repos, activeRepoId };
  }

  function load(): RepoRegistryState {
    try {
      const rawList = storage.getItem(REPOS_KEY);
      if (rawList) {
        const parsed = JSON.parse(rawList);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter(
            (r): r is GitHubConfig =>
              !!(r && typeof r.repo === 'string' && r.repo && typeof r.token === 'string' && r.token)
          );
          const explicitIds = new Set<string>();
          for (const r of filtered) {
            const trimmedId = typeof r.id === 'string' ? r.id.trim() : '';
            if (trimmedId) explicitIds.add(trimmedId);
          }
          const assignedIds = new Set<string>();
          const valid = filtered.map((r, idx) => {
            const rawId = typeof r.id === 'string' ? r.id.trim() : '';
            let id = rawId;
            if (!id || assignedIds.has(id)) {
              let candidate = idx === 0 && !assignedIds.has('default') && !explicitIds.has('default') ? 'default' : `repo_${idx}`;
              let suffix = idx + 1;
              while (assignedIds.has(candidate) || explicitIds.has(candidate)) {
                candidate = `repo_${suffix++}`;
              }
              id = candidate;
            }
            assignedIds.add(id);
            return {
              ...r,
              id,
              repo: normalizeRepoInput(r.repo),
              branch: r.branch?.trim() || 'main',
              token: r.token.trim(),
              repoMode: r.repoMode || 'notes',
            };
          });
          const savedActive = storage.getItem(ACTIVE_REPO_KEY);
          const activeRepoId =
            savedActive && valid.some((r) => r.id === savedActive)
              ? savedActive
              : valid[0]?.id ?? null;
          return { repos: valid, activeRepoId };
        }
      }

      // Seamless migration from legacy single-repo config
      const legacyRaw = storage.getItem(CONFIG_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as GitHubConfig;
        if (legacy?.repo && legacy?.token) {
          const migrated: GitHubConfig = {
            ...legacy,
            id: 'default',
            repo: normalizeRepoInput(legacy.repo),
            branch: legacy.branch?.trim() || 'main',
            token: legacy.token.trim(),
            repoMode: legacy.repoMode || 'notes',
          };
          return saveState([migrated], migrated.id!);
        }
      }
    } catch {
      // ignore corrupted storage
    }
    return { repos: [], activeRepoId: null };
  }

  function upsertRepo(
    current: RepoRegistryState,
    input: GitHubConfig,
    activate = true
  ): { state: RepoRegistryState; saved: GitHubConfig } {
    const existingId = input.id?.trim();
    const id = existingId || mintRepoId(current.repos, now);
    const saved: GitHubConfig = {
      ...input,
      id,
      label: input.label?.trim() || undefined,
      repo: normalizeRepoInput(input.repo),
      branch: input.branch?.trim() || 'main',
      token: input.token.trim(),
      repoMode: input.repoMode || 'notes',
    };
    const exists = current.repos.some((r) => r.id === saved.id);
    const nextRepos = exists
      ? current.repos.map((r) => (r.id === saved.id ? saved : r))
      : [...current.repos, saved];
    const nextActiveId = activate ? saved.id! : current.activeRepoId || saved.id!;
    return { state: saveState(nextRepos, nextActiveId), saved };
  }

  function removeRepo(current: RepoRegistryState, repoId: string): RepoRegistryState {
    const nextRepos = current.repos.filter((r) => (r.id || r.repo) !== repoId);
    const nextActiveId =
      current.activeRepoId === repoId ? (nextRepos[0]?.id ?? null) : current.activeRepoId;
    return saveState(nextRepos, nextActiveId);
  }

  async function verifyConnection(config: GitHubConfig): Promise<RepoConnectionInfo> {
    const normalized: GitHubConfig = {
      ...config,
      repo: normalizeRepoInput(config.repo),
      branch: config.branch?.trim() || 'main',
      token: config.token.trim(),
    };
    return verifier(normalized);
  }

  return {
    load,
    saveState,
    upsertRepo,
    removeRepo,
    verifyConnection,
  };
}

export const defaultRepoRegistry = createRepoRegistry();
