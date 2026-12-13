import type { GitHubConfig, NoteRecord, RepoMode, SyncSummary, WorkspaceMeta } from '../types';
import {
  getAllNotes,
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
const CODE_EXT =
  /\.(md|markdown|txt|ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|kts|swift|c|cc|cpp|cxx|h|hpp|cs|rb|php|sql|sh|bash|zsh|fish|ps1|json|jsonc|yaml|yml|toml|ini|cfg|conf|env\.example|xml|html|htm|css|scss|sass|less|vue|svelte|astro|graphql|gql|proto|tf|hcl|lua|r|dart|scala|ex|exs|erl|zig|nim|prisma|gradle|cmake|mk)$/i;
const SPECIAL_CODE_NAMES = new Set([
  'dockerfile',
  'makefile',
  'procfile',
  'license',
  'readme',
  '.gitignore',
  '.gitattributes',
  '.npmrc',
  '.nvmrc',
  '.editorconfig',
  '.prettierrc',
  '.eslintrc',
]);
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
]);
const MAX_CODE_FILE_BYTES = 220 * 1024;

export const WORKSPACE_META_PATH = '.zhiwu.json';

export function isNoteFile(path: string, repoMode: RepoMode = 'notes', size?: number): boolean {
  if (path === WORKSPACE_META_PATH) return false;
  if (repoMode === 'notes') {
    if (path.startsWith('.')) return false;
    if (path.split('/').some((seg) => seg.startsWith('.'))) return false;
    return NOTE_EXT.test(path);
  }

  // Code repository mode: include text/source/config files, skip build artifacts, binaries, and lockfiles
  if (typeof size === 'number' && size > MAX_CODE_FILE_BYTES) return false;
  const segments = path.split('/');
  const fileName = segments[segments.length - 1];
  const lowerName = fileName.toLowerCase();

  for (let i = 0; i < segments.length - 1; i++) {
    if (IGNORED_DIRS.has(segments[i].toLowerCase())) return false;
  }
  if (IGNORED_FILES.has(lowerName)) return false;
  if (/\.min\.(js|css)$/i.test(lowerName) || /\.map$/i.test(lowerName)) return false;

  if (SPECIAL_CODE_NAMES.has(lowerName)) return true;
  return CODE_EXT.test(fileName);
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
 * Local-First incremental sync (isolated per repo namespace):
 * 1. Push local changes (new / modified / deleted notes + .zhiwu.json workspace meta) to GitHub first.
 *    If 409 Conflict occurs, preserve both versions so nothing is ever lost.
 * 2. Pull the latest Git tree from GitHub and ONLY download blobs whose SHA changed (in 5-way batches).
 * 3. Remove local notes that were deleted on GitHub (if untouched locally).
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
    unchanged: 0,
    metaUpdated: false,
    timestamp: Date.now(),
  };

  const localNotes = await getAllNotes(namespace);
  const localMap = new Map<string, NoteRecord>(localNotes.map((n) => [n.path, n]));

  // Step 1: Push local pending edits & deletions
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
          } else {
            throw err;
          }
        }
      }
      await removeNoteRecord(note.path, namespace);
      localMap.delete(note.path);
      continue;
    }

    try {
      const res = await putFileToGitHub(config, note.path, note.content, note.sha);
      const updated: NoteRecord = {
        ...note,
        sha: res.sha,
        status: 'synced',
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
          const conflicted: NoteRecord = {
            ...note,
            status: 'conflict',
            conflictRemoteContent: remote.content,
            conflictRemoteSha: remote.sha,
          };
          await saveNote(conflicted, namespace);
          localMap.set(note.path, conflicted);
          summary.conflicts++;
        } catch {
          throw err;
        }
      } else {
        throw err;
      }
    }
  }

  // Step 1b: Push local .zhiwu.json metadata (only in notes mode, or if user explicitly dirtied it)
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
          // Non-fatal: keep dirty so next sync retries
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
      // Ignore malformed .zhiwu.json without breaking sync
    }
  }

  // Download only changed or newly added files in concurrent batches of 5
  const toDownload = remoteBlobs.filter((blob) => {
    const existing = localMap.get(blob.path);
    if (!existing) return true;
    if (existing.status === 'conflict') return false;
    return existing.sha !== blob.sha;
  });

  summary.unchanged = remoteBlobs.length - toDownload.length;

  const BATCH_SIZE = 5;
  let downloaded = 0;
  for (let i = 0; i < toDownload.length; i += BATCH_SIZE) {
    const batch = toDownload.slice(i, i + BATCH_SIZE);
    onProgress?.(`增量拉取 (${Math.min(downloaded + 1, toDownload.length)}/${toDownload.length})...`);
    await Promise.all(
      batch.map(async (blob) => {
        const content = await fetchBlobContent(config, blob.sha);
        const existing = localMap.get(blob.path);

        if (existing && (existing.status === 'dirty' || existing.status === 'local-only')) {
          const conflicted: NoteRecord = {
            ...existing,
            status: 'conflict',
            conflictRemoteContent: content,
            conflictRemoteSha: blob.sha,
          };
          await saveNote(conflicted, namespace);
          localMap.set(blob.path, conflicted);
          summary.conflicts++;
        } else {
          const synced: NoteRecord = {
            path: blob.path,
            content,
            sha: blob.sha,
            updatedAt: Date.now(),
            status: 'synced',
          };
          await saveNote(synced, namespace);
          localMap.set(blob.path, synced);
          summary.pulled++;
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
