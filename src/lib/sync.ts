import type { GitHubConfig, NoteRecord, SyncSummary } from '../types';
import { getAllNotes, removeNoteRecord, saveNote, saveSyncMeta } from './db';
import {
  deleteFileFromGitHub,
  fetchBlobContent,
  fetchFileByPath,
  fetchRepoTree,
  GitHubError,
  putFileToGitHub,
} from './github';

const SUPPORTED_EXT = /\.(md|markdown|txt)$/i;

export function isNoteFile(path: string): boolean {
  if (path.startsWith('.')) return false;
  if (path.split('/').some((seg) => seg.startsWith('.'))) return false;
  return SUPPORTED_EXT.test(path);
}

/**
 * Local-First incremental sync:
 * 1. Push local changes (new / modified / deleted) to GitHub first.
 *    If 409 Conflict occurs, preserve both versions so nothing is ever lost.
 * 2. Pull the latest Git tree from GitHub and ONLY download blobs whose SHA changed.
 * 3. Remove local notes that were deleted on GitHub (if untouched locally).
 */
export async function syncWithGitHub(
  config: GitHubConfig,
  onProgress?: (msg: string) => void
): Promise<SyncSummary> {
  const summary: SyncSummary = {
    pulled: 0,
    pushed: 0,
    deleted: 0,
    conflicts: 0,
    unchanged: 0,
    timestamp: Date.now(),
  };

  const localNotes = await getAllNotes();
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
      await removeNoteRecord(note.path);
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
      await saveNote(updated);
      localMap.set(note.path, updated);
      summary.pushed++;
    } catch (err) {
      if (err instanceof GitHubError && (err.status === 409 || err.status === 422)) {
        // Conflict: fetch remote version and flag conflict without losing local text
        try {
          const remote = await fetchFileByPath(config, note.path);
          const conflicted: NoteRecord = {
            ...note,
            status: 'conflict',
            conflictRemoteContent: remote.content,
            conflictRemoteSha: remote.sha,
          };
          await saveNote(conflicted);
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

  // Step 2: Fetch latest remote tree and diff by SHA
  onProgress?.('检查云端更新...');
  const treeRes = await fetchRepoTree(config);
  const remoteBlobs = treeRes.tree.filter((item) => item.type === 'blob' && isNoteFile(item.path));
  const remotePaths = new Set(remoteBlobs.map((b) => b.path));

  // Download only changed or newly added files
  const toDownload = remoteBlobs.filter((blob) => {
    const existing = localMap.get(blob.path);
    if (!existing) return true;
    if (existing.status === 'conflict') return false;
    return existing.sha !== blob.sha;
  });

  summary.unchanged = remoteBlobs.length - toDownload.length;

  for (let i = 0; i < toDownload.length; i++) {
    const blob = toDownload[i];
    onProgress?.(`增量拉取 (${i + 1}/${toDownload.length})...`);
    const content = await fetchBlobContent(config, blob.sha);
    const existing = localMap.get(blob.path);

    if (existing && (existing.status === 'dirty' || existing.status === 'local-only')) {
      const conflicted: NoteRecord = {
        ...existing,
        status: 'conflict',
        conflictRemoteContent: content,
        conflictRemoteSha: blob.sha,
      };
      await saveNote(conflicted);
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
      await saveNote(synced);
      localMap.set(blob.path, synced);
      summary.pulled++;
    }
  }

  // Step 3: Remove locally-cached synced files that no longer exist on GitHub
  for (const [path, note] of localMap.entries()) {
    if (note.status === 'synced' && !remotePaths.has(path)) {
      await removeNoteRecord(path);
      summary.deleted++;
    }
  }

  await saveSyncMeta({
    lastSyncedAt: summary.timestamp,
    lastTreeSha: treeRes.sha,
  });

  return summary;
}
