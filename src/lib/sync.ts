import type { GitHubConfig, NoteRecord, RepoMode, SyncSummary, WorkspaceMeta } from '../types';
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
} from './github';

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
const MAX_CODE_FILE_BYTES = 10 * 1024 * 1024;

function looksBinaryContent(content: string): boolean {
  // 与 Git 一致：检查前 8000 字符是否包含 NUL 字节，避免无后缀可执行文件写入编辑器
  return content.slice(0, 8000).includes('\0');
}

export const WORKSPACE_META_PATH = '.zhiwu.json';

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

/**
 * Local-First incremental sync (isolated per repo namespace & per-note fault tolerance):
 * - Stale-SHA deletes (409/422) automatically refresh remote SHA and complete deletion without deadlocking.
 * - Any single failing note records `syncError` on itself and NEVER blocks other notes from syncing.
 */
export async function syncWithGitHub(
  config: GitHubConfig,
  onProgress?: (msg: string) => void
): Promise<SyncSummary> {
  const namespace = config.id || 'default';
  const repoMode: RepoMode = config.repoMode || 'notes';

  const summary: SyncSummary = {
    pulled: 0,
    pushed: 0,
    deleted: 0,
    conflicts: 0,
    failed: 0,
    failedPaths: [],
    unchanged: 0,
    metaUpdated: false,
    timestamp: Date.now(),
  };

  const localNotes = await getAllNotes(namespace);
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
          await deleteFileFromGitHub(config, note.path, note.sha);
          summary.deleted++;
        } catch (err) {
          if (err instanceof GitHubError && err.status === 404) {
            // Already deleted remotely
          } else if (err instanceof GitHubError && (err.status === 409 || err.status === 422)) {
            // Stale SHA on a deleted file: fetch latest remote SHA and complete the deletion cleanly
            try {
              const latest = await fetchFileByPath(config, note.path);
              await deleteFileFromGitHub(config, note.path, latest.sha);
              summary.deleted++;
            } catch (retryErr) {
              if (retryErr instanceof GitHubError && retryErr.status === 404) {
                // Already gone remotely
              } else {
                const msg = retryErr instanceof Error ? retryErr.message : '删除同步失败';
                const errored: NoteRecord = { ...note, syncError: msg };
                await saveNote(errored, namespace);
                localMap.set(note.path, errored);
                summary.failed++;
                summary.failedPaths.push(note.path);
                continue;
              }
            }
          } else {
            const msg = err instanceof Error ? err.message : '删除同步失败';
            const errored: NoteRecord = { ...note, syncError: msg };
            await saveNote(errored, namespace);
            localMap.set(note.path, errored);
            summary.failed++;
            summary.failedPaths.push(note.path);
            continue;
          }
        }
      }
      await removeNoteRecord(note.path, namespace);
      localMap.delete(note.path);
      continue;
    }

    try {
      const res = await putFileToGitHub(config, note.path, note.content, note.sha);
      // 防止上传期间用户继续打字导致旧 SHA 覆盖或丢字：回读最新本地记录并继承新 SHA
      const latestLocal = await getNote(note.path, namespace);
      const editedInFlight =
        latestLocal &&
        latestLocal.status !== 'deleted' &&
        latestLocal.updatedAt > note.updatedAt;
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
      await saveNote(updated, namespace);
      localMap.set(note.path, updated);
      summary.pushed++;
    } catch (err) {
      if (err instanceof GitHubError && (err.status === 409 || err.status === 422)) {
        try {
          const remote = await fetchFileByPath(config, note.path);
          if (remote.content === note.content) {
            // Identical content already on GitHub: converge cleanly without false conflict
            const converged: NoteRecord = {
              ...note,
              sha: remote.sha,
              status: 'synced',
              syncError: undefined,
              conflictRemoteContent: undefined,
              conflictRemoteSha: undefined,
            };
            await saveNote(converged, namespace);
            localMap.set(note.path, converged);
            summary.unchanged++;
          } else {
            const conflicted: NoteRecord = {
              ...note,
              status: 'conflict',
              syncError: undefined,
              conflictRemoteContent: remote.content,
              conflictRemoteSha: remote.sha,
            };
            await saveNote(conflicted, namespace);
            localMap.set(note.path, conflicted);
            summary.conflicts++;
          }
        } catch (fetchErr) {
          const msg =
            fetchErr instanceof Error
              ? fetchErr.message
              : err.message || '同步失败（路径冲突或权限不足）';
          const errored: NoteRecord = { ...note, syncError: msg };
          await saveNote(errored, namespace);
          localMap.set(note.path, errored);
          summary.failed++;
          summary.failedPaths.push(note.path);
        }
      } else {
        const msg = err instanceof Error ? err.message : '同步失败';
        const errored: NoteRecord = { ...note, syncError: msg };
        await saveNote(errored, namespace);
        localMap.set(note.path, errored);
        summary.failed++;
        summary.failedPaths.push(note.path);
      }
    }
  }

  // Step 1b: Push local .zhiwu.json metadata (notes mode only)
  let localMetaRecord = await getWorkspaceMetaRecord(namespace);
  if (localMetaRecord?.dirty && repoMode === 'notes') {
    onProgress?.('同步目录配置...');
    const serialized = JSON.stringify(localMetaRecord.meta, null, 2) + '\n';
    try {
      const res = await putFileToGitHub(
        config,
        WORKSPACE_META_PATH,
        serialized,
        localMetaRecord.sha
      );
      localMetaRecord = { meta: localMetaRecord.meta, sha: res.sha, dirty: false };
      await saveWorkspaceMetaRecord(localMetaRecord, namespace);
      summary.pushed++;
    } catch (err) {
      if (err instanceof GitHubError && (err.status === 409 || err.status === 422)) {
        try {
          const remote = await fetchFileByPath(config, WORKSPACE_META_PATH);
          const remoteMeta = normalizeWorkspaceMeta(JSON.parse(remote.content));
          const winner =
            localMetaRecord.meta.updatedAt >= remoteMeta.updatedAt
              ? localMetaRecord.meta
              : remoteMeta;
          const res = await putFileToGitHub(
            config,
            WORKSPACE_META_PATH,
            JSON.stringify(winner, null, 2) + '\n',
            remote.sha
          );
          localMetaRecord = { meta: winner, sha: res.sha, dirty: false };
          await saveWorkspaceMetaRecord(localMetaRecord, namespace);
          summary.metaUpdated = true;
        } catch {
          // Non-fatal
        }
      }
    }
  }

  // Step 2: Fetch latest remote tree and diff by SHA
  onProgress?.('检查云端更新...');
  const treeRes = await fetchRepoTree(config);
  const remoteBlobs = treeRes.tree.filter(
    (item) => item.type === 'blob' && isNoteFile(item.path, repoMode, item.size)
  );
  const remotePaths = new Set(remoteBlobs.map((b) => b.path));

  // Step 2b: Pull .zhiwu.json if it exists remotely and differs from our last synced SHA
  const remoteMetaBlob = treeRes.tree.find(
    (item) => item.type === 'blob' && item.path === WORKSPACE_META_PATH
  );
  if (remoteMetaBlob && remoteMetaBlob.sha !== localMetaRecord?.sha) {
    try {
      const rawContent = await fetchBlobContent(config, remoteMetaBlob.sha);
      const parsed = normalizeWorkspaceMeta(JSON.parse(rawContent));
      await saveWorkspaceMetaRecord(
        {
          meta: parsed,
          sha: remoteMetaBlob.sha,
          dirty: false,
        },
        namespace
      );
      summary.metaUpdated = true;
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
    onProgress?.(`增量拉取 (${Math.min(downloaded + 1, toDownload.length)}/${toDownload.length})...`);
    await Promise.all(
      batch.map(async (blob) => {
        try {
          const content = await fetchBlobContent(config, blob.sha);
          if (repoMode === 'code' && looksBinaryContent(content)) {
            downloaded++;
            return;
          }
          // Re-read latest local state to guard against edits made while blob was downloading
          const latestLocal = (await getNote(blob.path, namespace)) ?? localMap.get(blob.path);

          if (latestLocal && (latestLocal.status === 'dirty' || latestLocal.status === 'local-only')) {
            if (latestLocal.content === content) {
              const converged: NoteRecord = {
                ...latestLocal,
                sha: blob.sha,
                status: 'synced',
                syncError: undefined,
              };
              await saveNote(converged, namespace);
              localMap.set(blob.path, converged);
            } else {
              const conflicted: NoteRecord = {
                ...latestLocal,
                status: 'conflict',
                syncError: undefined,
                conflictRemoteContent: content,
                conflictRemoteSha: blob.sha,
              };
              await saveNote(conflicted, namespace);
              localMap.set(blob.path, conflicted);
              summary.conflicts++;
            }
          } else if (latestLocal && (latestLocal.status === 'conflict' || latestLocal.status === 'deleted')) {
            // Preserve local conflict or pending deletion
          } else {
            const synced: NoteRecord = {
              path: blob.path,
              content,
              sha: blob.sha,
              updatedAt: Date.now(),
              status: 'synced',
              syncError: undefined,
            };
            await saveNote(synced, namespace);
            localMap.set(blob.path, synced);
            summary.pulled++;
          }
        } catch (err) {
          summary.failed++;
          const msg = err instanceof Error ? err.message : '拉取失败';
          const existing = localMap.get(blob.path);
          if (existing) {
            const errored: NoteRecord = { ...existing, syncError: msg };
            await saveNote(errored, namespace);
            localMap.set(blob.path, errored);
          }
        }
        downloaded++;
      })
    );
  }

  // Step 3: Remove locally-cached synced files that no longer exist on GitHub
  for (const [path, note] of localMap.entries()) {
    if (note.status === 'synced' && !remotePaths.has(path)) {
      await removeNoteRecord(path, namespace);
      summary.deleted++;
    }
  }

  await saveSyncMeta(
    {
      lastSyncedAt: summary.timestamp,
      lastTreeSha: treeRes.sha,
    },
    namespace
  );

  return summary;
}
