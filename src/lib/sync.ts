import type {
  GitHubConfig,
  NoteRecord,
  RepoMode,
  SyncMeta,
  SyncSummary,
  WorkspaceMeta,
  WorkspaceMetaRecord,
} from '../types';
import {
  getAllNotes,
  getNote,
  getWorkspaceMetaRecord,
  removeNoteRecord,
  saveNote,
  saveSyncMeta,
  saveWorkspaceMetaRecord,
} from './db';
import {
  deleteFileFromGitHub,
  fetchBlobContent,
  fetchFileByPath,
  fetchRepoTree,
  GitHubError,
  putFileToGitHub,
  type GitHubFileResult,
  type GitHubTreeResponse,
} from './github';
import { resolveCollisionSafePath } from './markdown';

const NOTE_EXT = /\.(md|markdown|txt)$/i;
// 代码仓改为二进制黑名单过滤，默认允许所有无后缀文件与任意文本/代码格式
const BINARY_EXT =
  /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|avif|heic|heif|psd|ai|eps|mp3|wav|flac|ogg|m4a|aac|wma|mp4|mov|avi|mkv|webm|flv|wmv|m4v|zip|tar|gz|tgz|bz2|xz|7z|rar|zst|dmg|iso|pkg|deb|rpm|apk|ipa|nupkg|whl|egg|woff2?|ttf|otf|eot|exe|dll|so|dylib|bin|o|obj|a|lib|pyc|pyo|class|jar|war|ear|wasm|pdf|docx?|xlsx?|pptx?|sqlite3?|db|mdb|parquet|avro|orc|pkl|pickle|npy|npz|pt|pth|onnx|safetensors|pb|tflite|h5|hdf5)$/i;
const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  '.next',
  '.nuxt',
  'out',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  'target',
  'vendor',
  '.idea',
  '.vscode',
  '.cache',
]);
const IGNORED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'cargo.lock',
  'poetry.lock',
  'composer.lock',
  'gemfile.lock',
  '.ds_store',
  'thumbs.db',
]);
const MAX_CODE_FILE_BYTES = 1 * 1024 * 1024;
const DEFAULT_NOTE_REFRESH_COOLDOWN_MS = 30_000;

function looksBinaryContent(content: string): boolean {
  // 与 Git 一致：检查前 8000 字符是否包含 NUL 字节，避免无后缀可执行文件写入编辑器
  return content.slice(0, 8000).includes('\0');
}

export const WORKSPACE_META_PATH = '.zhiwu.json';

export function resolveSyncNamespace(config?: GitHubConfig | null): string {
  const id = config?.id?.trim();
  return id || 'default';
}

export function isNoteFile(path: string, repoMode: RepoMode = 'notes', size?: number): boolean {
  if (path === WORKSPACE_META_PATH) return false;
  if (repoMode === 'notes') {
    if (path.startsWith('.')) return false;
    if (path.split('/').some((seg) => seg.startsWith('.'))) return false;
    return NOTE_EXT.test(path);
  }

  if (typeof size === 'number' && size > MAX_CODE_FILE_BYTES) return false;
  const segments = path.split('/');
  const fileName = segments[segments.length - 1];
  const lowerName = fileName.toLowerCase();

  for (let i = 0; i < segments.length - 1; i++) {
    if (IGNORED_DIRS.has(segments[i].toLowerCase())) return false;
  }
  if (IGNORED_FILES.has(lowerName)) return false;
  if (/\.min\.(js|css)$/i.test(lowerName) || /\.map$/i.test(lowerName)) return false;
  if (BINARY_EXT.test(lowerName)) return false;

  return true;
}

export function normalizeWorkspaceMeta(raw: unknown): WorkspaceMeta {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const toStrArray = (v: unknown): string[] =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0))]
      : [];

  return {
    version: 1,
    folderOrder: toStrArray(obj.folderOrder),
    pinnedFolders: toStrArray(obj.pinnedFolders),
    pinnedNotes: toStrArray(obj.pinnedNotes),
    emptyFolders: toStrArray(obj.emptyFolders),
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
}

/** Explicit-namespace local store seam: every call targets a concrete repo namespace. */
export interface SyncLocalStore {
  getAllNotes(namespace: string): Promise<NoteRecord[]>;
  getNote(path: string, namespace: string): Promise<NoteRecord | undefined>;
  saveNote(note: NoteRecord, namespace: string): Promise<void>;
  removeNoteRecord(path: string, namespace: string): Promise<void>;
  getWorkspaceMetaRecord(namespace: string): Promise<WorkspaceMetaRecord | null>;
  saveWorkspaceMetaRecord(record: WorkspaceMetaRecord, namespace: string): Promise<void>;
  saveSyncMeta(meta: SyncMeta, namespace: string): Promise<void>;
}

/** Remote repository seam: abstracts GitHub HTTP operations for testing and isolation. */
export interface SyncRemoteRepo {
  fetchTree(config: GitHubConfig): Promise<GitHubTreeResponse>;
  fetchBlob(config: GitHubConfig, sha: string): Promise<string>;
  fetchFile(config: GitHubConfig, path: string): Promise<GitHubFileResult>;
  putFile(
    config: GitHubConfig,
    path: string,
    content: string,
    sha?: string
  ): Promise<{ sha: string }>;
  deleteFile(config: GitHubConfig, path: string, sha: string): Promise<void>;
}

export type ConflictStrategy = 'keep-local' | 'use-remote' | 'save-both';
export type SyncIssueAction = 'force-push' | 'use-remote' | 'discard-local';

export interface SyncIssueResolution {
  outcome: 'discarded' | 'used-remote' | 'deleted-missing-remote' | 'queued-force-push' | 'noop';
  shouldSync: boolean;
  preferredPath: string | null;
}

export interface RefreshNoteOptions {
  cooldownMs?: number;
  force?: boolean;
}

export interface SyncEngineOptions {
  store?: SyncLocalStore;
  remote?: SyncRemoteRepo;
  now?: () => number;
}

export interface SyncEngine {
  sync(config: GitHubConfig, onProgress?: (msg: string) => void): Promise<SyncSummary & { truncated?: boolean }>;
  refreshNote(
    config: GitHubConfig,
    path: string,
    options?: RefreshNoteOptions
  ): Promise<NoteRecord | null>;
  resolveConflict(
    config: GitHubConfig | null,
    path: string,
    strategy: ConflictStrategy
  ): Promise<boolean>;
  resolveSyncIssue(
    config: GitHubConfig | null,
    path: string,
    action: SyncIssueAction
  ): Promise<SyncIssueResolution>;
  isSyncing(namespace?: string): boolean;
  resetNoteRefreshCooldown(namespace?: string): void;
}

export const indexedDbSyncStore: SyncLocalStore = {
  getAllNotes: (namespace) => getAllNotes(namespace),
  getNote: (path, namespace) => getNote(path, namespace),
  saveNote: (note, namespace) => saveNote(note, namespace),
  removeNoteRecord: (path, namespace) => removeNoteRecord(path, namespace),
  getWorkspaceMetaRecord: (namespace) => getWorkspaceMetaRecord(namespace),
  saveWorkspaceMetaRecord: (record, namespace) => saveWorkspaceMetaRecord(record, namespace),
  saveSyncMeta: (meta, namespace) => saveSyncMeta(meta, namespace),
};

export const githubSyncRemote: SyncRemoteRepo = {
  fetchTree: (config) => fetchRepoTree(config),
  fetchBlob: (config, sha) => fetchBlobContent(config, sha),
  fetchFile: (config, path) => fetchFileByPath(config, path),
  putFile: (config, path, content, sha) => putFileToGitHub(config, path, content, sha),
  deleteFile: (config, path, sha) => deleteFileFromGitHub(config, path, sha),
};

function isConflictStatus(err: unknown): boolean {
  return err instanceof GitHubError && (err.status === 409 || err.status === 422);
}

function isNotFoundStatus(err: unknown): boolean {
  return err instanceof GitHubError && err.status === 404;
}

function hasWorkspaceMetaChanged(latest: WorkspaceMeta, baseline: WorkspaceMeta): boolean {
  return latest.updatedAt > baseline.updatedAt || JSON.stringify(latest) !== JSON.stringify(baseline);
}

function buildLocalCopyPath(path: string): string {
  const baseName = path.split('/').pop() || path;
  const hasExt = /.+\.[^./]+$/.test(baseName);
  return hasExt
    ? path.replace(/(\.[^./]+)$/, ' (本地副本)$1')
    : `${path} (本地副本)`;
}

function reconcileRemoteUpdate(
  local: NoteRecord | undefined,
  path: string,
  remoteContent: string,
  remoteSha: string,
  timestamp: number
): { next: NoteRecord | null; kind: 'pulled' | 'converged' | 'conflict' | 'skipped' } {
  if (local && (local.status === 'conflict' || local.status === 'deleted')) {
    return { next: null, kind: 'skipped' };
  }

  if (local && (local.status === 'dirty' || local.status === 'local-only')) {
    if (local.content === remoteContent) {
      return {
        kind: 'converged',
        next: {
          ...local,
          sha: remoteSha,
          updatedAt: timestamp,
          status: 'synced',
          syncError: undefined,
          conflictRemoteContent: undefined,
          conflictRemoteSha: undefined,
        },
      };
    }
    return {
      kind: 'conflict',
      next: {
        ...local,
        status: 'conflict',
        syncError: undefined,
        conflictRemoteContent: remoteContent,
        conflictRemoteSha: remoteSha,
        updatedAt: timestamp,
      },
    };
  }

  return {
    kind: 'pulled',
    next: {
      path,
      content: remoteContent,
      sha: remoteSha,
      updatedAt: timestamp,
      status: 'synced',
      syncError: undefined,
      conflictRemoteContent: undefined,
      conflictRemoteSha: undefined,
    },
  };
}

/**
 * Creates a deep Sync & Conflict Engine backed by explicit-namespace store & remote adapters.
 */
export function createSyncEngine(options: SyncEngineOptions = {}): SyncEngine {
  const store = options.store ?? indexedDbSyncStore;
  const remote = options.remote ?? githubSyncRemote;
  const now = options.now ?? (() => Date.now());

  const inFlightNamespaces = new Set<string>();
  const inFlightSyncs = new Map<string, Promise<SyncSummary>>();
  const noteCheckTimes = new Map<string, number>();

  function sync(
    config: GitHubConfig,
    onProgress?: (msg: string) => void
  ): Promise<SyncSummary> {
    const namespace = resolveSyncNamespace(config);
    const existing = inFlightSyncs.get(namespace);
    if (existing) return existing;
    const task = runSync(config, namespace, onProgress).finally(() => {
      if (inFlightSyncs.get(namespace) === task) {
        inFlightSyncs.delete(namespace);
      }
    });
    inFlightSyncs.set(namespace, task);
    return task;
  }

  async function recordSyncError(
    namespace: string,
    localMap: Map<string, NoteRecord>,
    path: string,
    msg: string
  ): Promise<void> {
    const latest = await store.getNote(path, namespace);
    if (!latest) {
      localMap.delete(path);
      return;
    }
    const errored: NoteRecord = { ...latest, syncError: msg };
    await store.saveNote(errored, namespace);
    localMap.set(path, errored);
  }

  async function runSync(
    config: GitHubConfig,
    namespace: string,
    onProgress?: (msg: string) => void
  ): Promise<SyncSummary & { truncated?: boolean }> {
    const repoMode: RepoMode = config.repoMode || 'notes';

    const summary: SyncSummary & { truncated?: boolean } = {
      pulled: 0,
      pushed: 0,
      deleted: 0,
      conflicts: 0,
      failed: 0,
      failedPaths: [],
      unchanged: 0,
      metaUpdated: false,
      timestamp: now(),
    };

    inFlightNamespaces.add(namespace);
    try {
      const localNotes = await store.getAllNotes(namespace);
      const localMap = new Map<string, NoteRecord>(localNotes.map((n) => [n.path, n]));

      // Step 1: Push local pending edits & deletions (isolated per note so one error never poisons the queue)
      const pendingPush = localNotes.filter(
        (n) => n.status === 'dirty' || n.status === 'local-only' || n.status === 'deleted'
      );

      for (let i = 0; i < pendingPush.length; i++) {
        const note = pendingPush[i];
        onProgress?.(`上传改动 (${i + 1}/${pendingPush.length})...`);

        if (note.status === 'deleted') {
          if (note.sha) {
            try {
              await remote.deleteFile(config, note.path, note.sha);
              summary.deleted++;
            } catch (err) {
              if (isNotFoundStatus(err)) {
                // Already deleted remotely
              } else if (isConflictStatus(err)) {
                // Stale SHA on a deleted file: fetch latest remote SHA and complete deletion cleanly
                try {
                  const latest = await remote.fetchFile(config, note.path);
                  await remote.deleteFile(config, note.path, latest.sha);
                  summary.deleted++;
                } catch (retryErr) {
                  if (isNotFoundStatus(retryErr)) {
                    // Already gone remotely
                  } else {
                    const msg = retryErr instanceof Error ? retryErr.message : '删除同步失败';
                    await recordSyncError(namespace, localMap, note.path, msg);
                    summary.failed++;
                    summary.failedPaths.push(note.path);
                    continue;
                  }
                }
              } else {
                const msg = err instanceof Error ? err.message : '删除同步失败';
                await recordSyncError(namespace, localMap, note.path, msg);
                summary.failed++;
                summary.failedPaths.push(note.path);
                continue;
              }
            }
          }
          const latestLocal = await store.getNote(note.path, namespace);
          if (!latestLocal || latestLocal.status === 'deleted') {
            await store.removeNoteRecord(note.path, namespace);
            localMap.delete(note.path);
          } else {
            const recreated: NoteRecord = {
              ...latestLocal,
              sha: undefined,
              status: 'local-only',
            };
            await store.saveNote(recreated, namespace);
            localMap.set(note.path, recreated);
          }
          continue;
        }

        try {
          const res = await remote.putFile(config, note.path, note.content, note.sha);
          // 防止上传期间用户继续打字或删除笔记导致旧 SHA 覆盖/丢字/已删复活：回读最新本地记录并继承新 SHA
          const latestLocal = await store.getNote(note.path, namespace);
          if (!latestLocal || latestLocal.status === 'deleted') {
            const tombstone: NoteRecord = {
              ...(latestLocal ?? note),
              sha: res.sha,
              status: 'deleted',
              syncError: undefined,
              conflictRemoteContent: undefined,
              conflictRemoteSha: undefined,
            };
            await store.saveNote(tombstone, namespace);
            localMap.set(note.path, tombstone);
            summary.pushed++;
            continue;
          }
          const editedInFlight =
            latestLocal.updatedAt > note.updatedAt || latestLocal.content !== note.content;
          const updated: NoteRecord = editedInFlight
            ? {
                ...latestLocal,
                sha: res.sha,
                status: 'dirty',
                syncError: undefined,
                conflictRemoteContent: undefined,
                conflictRemoteSha: undefined,
              }
            : {
                ...note,
                sha: res.sha,
                status: 'synced',
                syncError: undefined,
                conflictRemoteContent: undefined,
                conflictRemoteSha: undefined,
              };
          await store.saveNote(updated, namespace);
          localMap.set(note.path, updated);
          summary.pushed++;
        } catch (err) {
          if (isConflictStatus(err)) {
            try {
              const remoteFile = await remote.fetchFile(config, note.path);
              const latestLocal = await store.getNote(note.path, namespace);
              if (!latestLocal || latestLocal.status === 'deleted') {
                localMap.delete(note.path);
                continue;
              }
              const { next, kind } = reconcileRemoteUpdate(
                latestLocal,
                note.path,
                remoteFile.content,
                remoteFile.sha,
                now()
              );
              if (next) {
                await store.saveNote(next, namespace);
                localMap.set(note.path, next);
                if (kind === 'converged') summary.unchanged++;
                if (kind === 'conflict') summary.conflicts++;
              }
            } catch (fetchErr) {
              const msg =
                fetchErr instanceof Error
                  ? fetchErr.message
                  : err instanceof Error
                    ? err.message
                    : '同步失败（路径冲突或权限不足）';
              await recordSyncError(namespace, localMap, note.path, msg);
              summary.failed++;
              summary.failedPaths.push(note.path);
            }
          } else {
            const msg = err instanceof Error ? err.message : '同步失败';
            await recordSyncError(namespace, localMap, note.path, msg);
            summary.failed++;
            summary.failedPaths.push(note.path);
          }
        }
      }

      // Step 1b: Push local .zhiwu.json metadata (notes mode only)
      let localMetaRecord = await store.getWorkspaceMetaRecord(namespace);
      if (localMetaRecord?.dirty && repoMode === 'notes') {
        onProgress?.('同步目录配置...');
        const pushedMeta = localMetaRecord.meta;
        const serialized = JSON.stringify(pushedMeta, null, 2) + '\n';
        try {
          const res = await remote.putFile(
            config,
            WORKSPACE_META_PATH,
            serialized,
            localMetaRecord.sha
          );
          const latestMeta = await store.getWorkspaceMetaRecord(namespace);
          if (latestMeta && hasWorkspaceMetaChanged(latestMeta.meta, pushedMeta)) {
            localMetaRecord = { meta: latestMeta.meta, sha: res.sha, dirty: true };
          } else {
            localMetaRecord = { meta: pushedMeta, sha: res.sha, dirty: false };
          }
          await store.saveWorkspaceMetaRecord(localMetaRecord, namespace);
          summary.pushed++;
        } catch (err) {
          if (isConflictStatus(err)) {
            try {
              const remoteFile = await remote.fetchFile(config, WORKSPACE_META_PATH);
              const remoteMeta = normalizeWorkspaceMeta(JSON.parse(remoteFile.content));
              const latestBeforeMerge = await store.getWorkspaceMetaRecord(namespace);
              const candidateMeta =
                latestBeforeMerge && hasWorkspaceMetaChanged(latestBeforeMerge.meta, pushedMeta)
                  ? latestBeforeMerge.meta
                  : pushedMeta;
              const winner =
                candidateMeta.updatedAt >= remoteMeta.updatedAt
                  ? candidateMeta
                  : remoteMeta;
              const res = await remote.putFile(
                config,
                WORKSPACE_META_PATH,
                JSON.stringify(winner, null, 2) + '\n',
                remoteFile.sha
              );
              const latestAfterMerge = await store.getWorkspaceMetaRecord(namespace);
              if (latestAfterMerge && hasWorkspaceMetaChanged(latestAfterMerge.meta, candidateMeta)) {
                localMetaRecord = { meta: latestAfterMerge.meta, sha: res.sha, dirty: true };
              } else {
                localMetaRecord = { meta: winner, sha: res.sha, dirty: false };
              }
              await store.saveWorkspaceMetaRecord(localMetaRecord, namespace);
              summary.metaUpdated = true;
            } catch {
              // Non-fatal
            }
          }
        }
      }

      // Step 2: Fetch latest remote tree and diff by SHA
      onProgress?.('检查云端更新...');
      const treeRes = await remote.fetchTree(config);
      if (treeRes.truncated) {
        summary.truncated = true;
      }
      const remoteBlobs = treeRes.tree.filter(
        (item) => item.type === 'blob' && isNoteFile(item.path, repoMode, item.size)
      );
      const remotePaths = new Set(remoteBlobs.map((b) => b.path));

      // Step 2b: Pull .zhiwu.json if it exists remotely and differs from our last synced SHA
      const remoteMetaBlob = treeRes.tree.find(
        (item) => item.type === 'blob' && item.path === WORKSPACE_META_PATH
      );
      if (repoMode === 'notes' && !localMetaRecord?.dirty && remoteMetaBlob && remoteMetaBlob.sha !== localMetaRecord?.sha) {
        try {
          const rawContent = await remote.fetchBlob(config, remoteMetaBlob.sha);
          const parsed = normalizeWorkspaceMeta(JSON.parse(rawContent));
          const latestMeta = await store.getWorkspaceMetaRecord(namespace);
          if (!latestMeta?.dirty) {
            await store.saveWorkspaceMetaRecord(
              {
                meta: parsed,
                sha: remoteMetaBlob.sha,
                dirty: false,
              },
              namespace
            );
            summary.metaUpdated = true;
          }
        } catch {
          // Ignore malformed .zhiwu.json
        }
      }

      // Download only changed or newly added files in concurrent batches of 5
      const toDownload = remoteBlobs.filter((blob) => {
        const existing = localMap.get(blob.path);
        if (!existing) return true;
        if (existing.status === 'conflict' || existing.status === 'deleted') return false;
        return existing.sha !== blob.sha;
      });

      summary.unchanged += remoteBlobs.length - toDownload.length;

      const BATCH_SIZE = 5;
      let downloaded = 0;
      for (let i = 0; i < toDownload.length; i += BATCH_SIZE) {
        const batch = toDownload.slice(i, i + BATCH_SIZE);
        onProgress?.(
          `增量拉取 (${Math.min(downloaded + 1, toDownload.length)}/${toDownload.length})...`
        );
        await Promise.all(
          batch.map(async (blob) => {
            try {
              const content = await remote.fetchBlob(config, blob.sha);
              if (repoMode === 'code' && looksBinaryContent(content)) {
                downloaded++;
                return;
              }
              // Re-read latest local state to guard against edits made while blob was downloading
              const latestLocal =
                (await store.getNote(blob.path, namespace)) ?? localMap.get(blob.path);
              const { next, kind } = reconcileRemoteUpdate(
                latestLocal,
                blob.path,
                content,
                blob.sha,
                now()
              );
              if (next) {
                await store.saveNote(next, namespace);
                localMap.set(blob.path, next);
                if (kind === 'pulled') summary.pulled++;
                if (kind === 'conflict') summary.conflicts++;
              }
            } catch (err) {
              summary.failed++;
              summary.failedPaths.push(blob.path);
              const msg = err instanceof Error ? err.message : '拉取失败';
              await recordSyncError(namespace, localMap, blob.path, msg);
            }
            downloaded++;
          })
        );
      }

      // Step 3: Remove locally-cached synced files that no longer exist on GitHub
      if (!treeRes.truncated) {
        for (const [path, note] of localMap.entries()) {
          if (note.status === 'synced' && !remotePaths.has(path)) {
            const latestLocal = await store.getNote(path, namespace);
            if (latestLocal && latestLocal.status !== 'synced') continue;
            await store.removeNoteRecord(path, namespace);
            summary.deleted++;
          }
        }
      }

      await store.saveSyncMeta(
        {
          lastSyncedAt: summary.timestamp,
          lastTreeSha: treeRes.sha,
        },
        namespace
      );

      return summary;
    } finally {
      inFlightNamespaces.delete(namespace);
    }
  }

  async function refreshNote(
    config: GitHubConfig,
    path: string,
    refreshOptions: RefreshNoteOptions = {}
  ): Promise<NoteRecord | null> {
    const namespace = resolveSyncNamespace(config);
    if (inFlightNamespaces.has(namespace)) return null;

    const cooldownMs = refreshOptions.cooldownMs ?? DEFAULT_NOTE_REFRESH_COOLDOWN_MS;
    const cacheKey = `${namespace}:${path}`;
    const ts = now();
    const lastChecked = noteCheckTimes.get(cacheKey);
    if (!refreshOptions.force && lastChecked !== undefined && ts - lastChecked < cooldownMs) {
      return null;
    }

    const local = await store.getNote(path, namespace);
    if (!local || local.status === 'deleted' || !local.sha) return null;

    const remoteFile = await remote.fetchFile(config, path);
    noteCheckTimes.set(cacheKey, now());
    if (remoteFile.sha === local.sha) return null;

    if (inFlightNamespaces.has(namespace)) return null;
    const fresh = await store.getNote(path, namespace);
    if (!fresh || fresh.status === 'deleted' || fresh.sha !== local.sha || fresh.sha === remoteFile.sha) {
      return null;
    }

    const { next } = reconcileRemoteUpdate(
      fresh,
      path,
      remoteFile.content,
      remoteFile.sha,
      now()
    );
    if (!next) return null;

    await store.saveNote(next, namespace);
    return next;
  }

  async function resolveConflict(
    config: GitHubConfig | null,
    path: string,
    strategy: ConflictStrategy
  ): Promise<boolean> {
    const namespace = resolveSyncNamespace(config);
    const note = await store.getNote(path, namespace);
    if (!note || note.status !== 'conflict') return false;

    const ts = now();
    if (strategy === 'keep-local') {
      await store.saveNote(
        {
          ...note,
          sha: note.conflictRemoteSha ?? note.sha,
          status: 'dirty',
          syncError: undefined,
          conflictRemoteContent: undefined,
          conflictRemoteSha: undefined,
          updatedAt: ts,
        },
        namespace
      );
      return true;
    }

    if (strategy === 'use-remote') {
      await store.saveNote(
        {
          ...note,
          content: note.conflictRemoteContent ?? note.content,
          sha: note.conflictRemoteSha ?? note.sha,
          status: 'synced',
          syncError: undefined,
          conflictRemoteContent: undefined,
          conflictRemoteSha: undefined,
          updatedAt: ts,
        },
        namespace
      );
      return true;
    }

    const allLocal = await store.getAllNotes(namespace);
    const occupied = allLocal.filter((n) => n.status !== 'deleted').map((n) => n.path);
    const copyPath = resolveCollisionSafePath(buildLocalCopyPath(path), occupied);
    const tombstone = allLocal.find((n) => n.path === copyPath && n.status === 'deleted');
    const inheritedSha = tombstone?.sha;
    await store.saveNote(
      {
        path: copyPath,
        content: note.content,
        sha: inheritedSha,
        updatedAt: ts,
        status: inheritedSha ? 'dirty' : 'local-only',
      },
      namespace
    );
    await store.saveNote(
      {
        ...note,
        content: note.conflictRemoteContent ?? note.content,
        sha: note.conflictRemoteSha ?? note.sha,
        status: 'synced',
        syncError: undefined,
        conflictRemoteContent: undefined,
        conflictRemoteSha: undefined,
        updatedAt: ts,
      },
      namespace
    );
    return true;
  }

  async function resolveSyncIssue(
    config: GitHubConfig | null,
    path: string,
    action: SyncIssueAction
  ): Promise<SyncIssueResolution> {
    const namespace = resolveSyncNamespace(config);
    const note = await store.getNote(path, namespace);
    if (!note) {
      return { outcome: 'noop', shouldSync: false, preferredPath: null };
    }

    if (action === 'discard-local') {
      await store.removeNoteRecord(path, namespace);
      return { outcome: 'discarded', shouldSync: Boolean(config), preferredPath: null };
    }

    if (!config) {
      return { outcome: 'noop', shouldSync: false, preferredPath: path };
    }

    if (action === 'use-remote') {
      try {
        const remoteFile = await remote.fetchFile(config, path);
        await store.saveNote(
          {
            path,
            content: remoteFile.content,
            sha: remoteFile.sha,
            updatedAt: now(),
            status: 'synced',
            syncError: undefined,
            conflictRemoteContent: undefined,
            conflictRemoteSha: undefined,
          },
          namespace
        );
        return { outcome: 'used-remote', shouldSync: false, preferredPath: path };
      } catch (err) {
        if (isNotFoundStatus(err)) {
          await store.removeNoteRecord(path, namespace);
          return { outcome: 'deleted-missing-remote', shouldSync: false, preferredPath: null };
        }
        throw err;
      }
    }

    let latestSha = note.conflictRemoteSha ?? note.sha;
    try {
      const remoteFile = await remote.fetchFile(config, path);
      latestSha = remoteFile.sha;
    } catch (err) {
      if (isNotFoundStatus(err)) {
        latestSha = undefined;
      }
    }

    await store.saveNote(
      {
        ...note,
        sha: latestSha,
        status: note.status === 'deleted' ? 'deleted' : latestSha ? 'dirty' : 'local-only',
        syncError: undefined,
        conflictRemoteContent: undefined,
        conflictRemoteSha: undefined,
        updatedAt: now(),
      },
      namespace
    );
    return { outcome: 'queued-force-push', shouldSync: true, preferredPath: path };
  }

  function isSyncing(namespace?: string): boolean {
    if (namespace) return inFlightNamespaces.has(namespace);
    return inFlightNamespaces.size > 0;
  }

  function resetNoteRefreshCooldown(namespace?: string): void {
    if (!namespace) {
      noteCheckTimes.clear();
      return;
    }
    const prefix = `${namespace}:`;
    for (const key of noteCheckTimes.keys()) {
      if (key.startsWith(prefix)) {
        noteCheckTimes.delete(key);
      }
    }
  }

  return {
    sync,
    refreshNote,
    resolveConflict,
    resolveSyncIssue,
    isSyncing,
    resetNoteRefreshCooldown,
  };
}

export const defaultSyncEngine = createSyncEngine();

/** Backwards-compatible helper delegating to the default Sync Engine. */
export async function syncWithGitHub(
  config: GitHubConfig,
  onProgress?: (msg: string) => void
): Promise<SyncSummary> {
  return defaultSyncEngine.sync(config, onProgress);
}
