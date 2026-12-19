import type {
  FolderTreeNode,
  NoteRecord,
  RepoMode,
  WorkspaceMeta,
} from '../types';
import { getNoteDisplayTitle, resolveCollisionSafePath } from './markdown';
import { indexedDbSyncStore, type SyncLocalStore } from './sync';

export const DEFAULT_FOLDER = 'one';

export function getFolderOfPath(path: string | null): string | null {
  if (!path) return null;
  const idx = path.lastIndexOf('/');
  return idx > 0 ? path.slice(0, idx) : null;
}

/** Single source of truth for normalizing note/file paths in notes vs code repo modes. */
export function normalizeNotePath(rawPath: string, repoMode: RepoMode = 'notes'): string {
  const collapsed = rawPath.trim().replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  if (!collapsed) return '';
  if (repoMode === 'code') return collapsed;
  const segments = collapsed
    .split('/')
    .map((seg) => seg.trim().replace(/^\.+/, ''))
    .filter(Boolean);
  if (segments.length === 0) return '';
  const cleaned = segments.join('/');
  const withFolder = cleaned.includes('/') ? cleaned : `${DEFAULT_FOLDER}/${cleaned}`;
  return /\.(md|markdown|txt)$/i.test(withFolder) ? withFolder : `${withFolder}.md`;
}

/**
 * Resolve a note rename input while preserving the existing folder when the user
 * only types a filename (no slash). Prevents accidental moves to DEFAULT_FOLDER ("one").
 */
export function resolveNoteRenamePath(
  oldPath: string,
  rawInput: string,
  repoMode: RepoMode = 'notes'
): string | null {
  const cleaned = rawInput.trim().replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  if (!cleaned) return null;
  const existingFolder = getFolderOfPath(oldPath);
  if (!cleaned.includes('/')) {
    const safeBase = cleaned.replace(/^\.+/, '').trim();
    if (!safeBase) return null;
    if (repoMode === 'code') {
      return existingFolder ? `${existingFolder}/${safeBase}` : safeBase;
    }
    const withExt = /\.(md|markdown|txt)$/i.test(safeBase) ? safeBase : `${safeBase}.md`;
    return existingFolder ? `${existingFolder}/${withExt}` : withExt;
  }
  return normalizeNotePath(cleaned, repoMode);
}

/** Format file path prefixed with repository name as the first segment (e.g. `zhiwu-notes/dir/note.md`). */
export function formatRepoFilePath(notePath: string, repo?: string | null): string {
  const cleanPath = notePath.trim().replace(/^\/+/, '');
  const repoName = repo?.trim().replace(/\/+$/, '').replace(/\.git$/i, '').split('/').pop()?.trim();
  return repoName ? `${repoName}/${cleanPath}` : cleanPath;
}

export { resolveCollisionSafePath } from './markdown';

export function collectAvailableFolders(notes: NoteRecord[], customFolders: string[]): string[] {
  const set = new Set<string>();
  for (const f of customFolders) {
    const cleaned = f.trim().replace(/^\/+|\/+$/g, '');
    if (cleaned) set.add(cleaned);
  }
  for (const n of notes) {
    if (n.status === 'deleted') continue;
    if (n.path.includes('/')) {
      const parts = n.path.split('/').slice(0, -1);
      for (let i = 0; i < parts.length; i++) {
        set.add(parts.slice(0, i + 1).join('/'));
      }
    }
  }
  return Array.from(set).sort((x, y) => x.localeCompare(y, 'zh-CN'));
}

export function buildFolderTree(
  notes: NoteRecord[],
  customFolders: string[],
  folderOrder: string[],
  pinnedFolders: string[]
): FolderTreeNode[] {
  const root: FolderTreeNode[] = [];
  const folderMap = new Map<string, FolderTreeNode>();
  const pinnedSet = new Set(pinnedFolders);
  const orderIndex = new Map<string, number>();
  folderOrder.forEach((p, idx) => orderIndex.set(p, idx));

  const ensureFolder = (folderPath: string): FolderTreeNode => {
    const cleaned = folderPath.replace(/^\/+|\/+$/g, '');
    const existing = folderMap.get(cleaned);
    if (existing) return existing;

    const parts = cleaned.split('/');
    const name = parts[parts.length - 1];
    const node: FolderTreeNode = {
      name,
      path: cleaned,
      type: 'folder',
      children: [],
    };
    folderMap.set(cleaned, node);

    if (parts.length === 1) {
      root.push(node);
    } else {
      const parent = ensureFolder(parts.slice(0, -1).join('/'));
      parent.children!.push(node);
    }
    return node;
  };

  for (const folder of customFolders) {
    const cleaned = folder.trim().replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
    if (cleaned) ensureFolder(cleaned);
  }

  for (const note of notes) {
    const parts = note.path.split('/');
    const fileNode: FolderTreeNode = {
      name: getNoteDisplayTitle(note.path, note.content),
      path: note.path,
      type: 'file',
      note,
    };
    if (parts.length === 1) {
      root.push(fileNode);
    } else {
      const folder = ensureFolder(parts.slice(0, -1).join('/'));
      folder.children!.push(fileNode);
    }
  }

  const sortNodes = (nodes: FolderTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      if (a.type === 'file' && b.type === 'file') {
        return (b.note?.updatedAt ?? 0) - (a.note?.updatedAt ?? 0);
      }
      const aPinned = pinnedSet.has(a.path);
      const bPinned = pinnedSet.has(b.path);
      if (aPinned !== bPinned) return aPinned ? -1 : 1;

      const aIdx = orderIndex.get(a.path);
      const bIdx = orderIndex.get(b.path);
      if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
      if (aIdx !== undefined) return -1;
      if (bIdx !== undefined) return 1;

      return a.name.localeCompare(b.name, 'zh-CN');
    });
    for (const n of nodes) {
      if (n.children) sortNodes(n.children);
    }
  };

  sortNodes(root);
  return root;
}

export interface WorkspaceStoreOptions {
  store?: SyncLocalStore;
  now?: () => number;
}

export interface RenameNoteResult {
  ok: boolean;
  reason?: 'duplicate' | 'missing';
  moved?: NoteRecord;
}

export interface DeleteFolderResult {
  movedCount: number;
  relocatedPaths: Map<string, string>;
}

export interface WorkspaceStore {
  createNote(
    namespace: string,
    rawPath: string,
    options?: { initialContent?: string; repoMode?: RepoMode }
  ): Promise<NoteRecord>;
  renameNote(namespace: string, oldPath: string, newPath: string): Promise<RenameNoteResult>;
  deleteNote(namespace: string, path: string): Promise<{ deleted: boolean; sourceFolder: string | null }>;
  deleteFolder(
    namespace: string,
    folderPath: string,
    options?: { fallbackFolder?: string | null }
  ): Promise<DeleteFolderResult>;
  updateNoteContent(
    namespace: string,
    path: string,
    content: string,
    fallbackNote?: NoteRecord
  ): Promise<NoteRecord | null>;
  saveWorkspaceMeta(namespace: string, meta: WorkspaceMeta): Promise<void>;
}

export function createWorkspaceStore(options: WorkspaceStoreOptions = {}): WorkspaceStore {
  const store = options.store ?? indexedDbSyncStore;
  const now = options.now ?? (() => Date.now());

  async function tombstoneOrRemove(note: NoteRecord, namespace: string): Promise<void> {
    if (note.sha) {
      await store.saveNote(
        {
          ...note,
          status: 'deleted',
          updatedAt: now(),
        },
        namespace
      );
    } else {
      await store.removeNoteRecord(note.path, namespace);
    }
  }

  async function createNote(
    namespace: string,
    rawPath: string,
    createOptions: { initialContent?: string; repoMode?: RepoMode } = {}
  ): Promise<NoteRecord> {
    const repoMode = createOptions.repoMode ?? 'notes';
    const desired = normalizeNotePath(rawPath, repoMode) || normalizeNotePath(`未命名-${now()}`, repoMode);
    const allNotes = await store.getAllNotes(namespace);
    const occupied = allNotes.filter((n) => n.status !== 'deleted').map((n) => n.path);
    const finalPath = resolveCollisionSafePath(desired, occupied);
    const tombstone = allNotes.find((n) => n.path === finalPath && n.status === 'deleted');
    const inheritedSha = tombstone?.sha;

    const created: NoteRecord = {
      path: finalPath,
      content: createOptions.initialContent ?? '',
      sha: inheritedSha,
      updatedAt: now(),
      status: inheritedSha ? 'dirty' : 'local-only',
    };
    await store.saveNote(created, namespace);
    return created;
  }

  async function renameNote(
    namespace: string,
    oldPath: string,
    newPath: string
  ): Promise<RenameNoteResult> {
    if (oldPath === newPath) {
      const existing = await store.getNote(oldPath, namespace);
      if (!existing || existing.status === 'deleted') {
        return { ok: false, reason: 'missing' };
      }
      return { ok: true, moved: existing };
    }
    const targetExisting = await store.getNote(newPath, namespace);
    if (targetExisting && targetExisting.status !== 'deleted') {
      return { ok: false, reason: 'duplicate' };
    }
    const existing = await store.getNote(oldPath, namespace);
    if (!existing || existing.status === 'deleted') {
      return { ok: false, reason: 'missing' };
    }

    const inheritedSha = targetExisting?.status === 'deleted' ? targetExisting.sha : undefined;
    const moved: NoteRecord = {
      path: newPath,
      content: existing.content,
      sha: inheritedSha,
      updatedAt: now(),
      status: inheritedSha ? 'dirty' : 'local-only',
    };
    await store.saveNote(moved, namespace);
    await tombstoneOrRemove(existing, namespace);
    return { ok: true, moved };
  }

  async function deleteNote(
    namespace: string,
    path: string
  ): Promise<{ deleted: boolean; sourceFolder: string | null }> {
    const existing = await store.getNote(path, namespace);
    if (!existing) return { deleted: false, sourceFolder: null };
    const sourceFolder = getFolderOfPath(path);
    await tombstoneOrRemove(existing, namespace);
    return { deleted: true, sourceFolder };
  }

  async function deleteFolder(
    namespace: string,
    folderPath: string,
    delOptions: { fallbackFolder?: string | null } = {}
  ): Promise<DeleteFolderResult> {
    const cleaned = folderPath.trim().replace(/^\/+|\/+$/g, '');
    const relocatedPaths = new Map<string, string>();
    if (!cleaned) return { movedCount: 0, relocatedPaths };

    const allNotes = await store.getAllNotes(namespace);
    const affected = allNotes.filter(
      (n) =>
        n.status !== 'deleted' &&
        (n.path.startsWith(`${cleaned}/`) || getFolderOfPath(n.path) === cleaned)
    );
    const affectedSet = new Set(affected.map((n) => n.path));
    const occupied = new Set(
      allNotes
        .filter((n) => n.status !== 'deleted' && !affectedSet.has(n.path))
        .map((n) => n.path)
    );
    const deletedTombstoneSha = new Map<string, string>();
    for (const n of allNotes) {
      if (n.status === 'deleted' && n.sha) {
        deletedTombstoneSha.set(n.path, n.sha);
      }
    }
    const rawFallback = delOptions.fallbackFolder === undefined ? DEFAULT_FOLDER : delOptions.fallbackFolder;
    const fallback = rawFallback ? rawFallback.trim().replace(/^\/+|\/+$/g, '') : null;
    if (fallback && (fallback === cleaned || fallback.startsWith(`${cleaned}/`))) {
      return { movedCount: 0, relocatedPaths };
    }

    for (const note of affected) {
      const baseName = note.path.split('/').pop() || note.path;
      const desired = fallback ? `${fallback}/${baseName}` : baseName;
      const target = resolveCollisionSafePath(desired, occupied);
      occupied.add(target);

      const inheritedSha = deletedTombstoneSha.get(target);
      if (inheritedSha) deletedTombstoneSha.delete(target);

      await store.saveNote(
        {
          path: target,
          content: note.content,
          sha: inheritedSha,
          updatedAt: now(),
          status: inheritedSha ? 'dirty' : 'local-only',
        },
        namespace
      );
      await tombstoneOrRemove(note, namespace);
      relocatedPaths.set(note.path, target);
    }

    return { movedCount: affected.length, relocatedPaths };
  }

  async function updateNoteContent(
    namespace: string,
    path: string,
    content: string,
    fallbackNote?: NoteRecord
  ): Promise<NoteRecord | null> {
    const dbLatest = await store.getNote(path, namespace);
    const base = dbLatest ?? fallbackNote;
    if (!base) return null;

    const latestSha = dbLatest?.sha ?? base.sha;
    const baseStatus = dbLatest?.status ?? base.status;
    if (baseStatus === 'deleted') return null;
    const updated: NoteRecord = {
      ...base,
      sha: latestSha,
      content,
      updatedAt: now(),
      syncError: undefined,
      status:
        baseStatus === 'conflict'
          ? 'conflict'
          : latestSha
            ? 'dirty'
            : 'local-only',
    };
    await store.saveNote(updated, namespace);
    return updated;
  }

  async function saveWorkspaceMeta(namespace: string, meta: WorkspaceMeta): Promise<void> {
    const prevRecord = await store.getWorkspaceMetaRecord(namespace);
    await store.saveWorkspaceMetaRecord(
      {
        meta,
        sha: prevRecord?.sha,
        dirty: true,
      },
      namespace
    );
  }

  return {
    createNote,
    renameNote,
    deleteNote,
    deleteFolder,
    updateNoteContent,
    saveWorkspaceMeta,
  };
}

export const defaultWorkspaceStore = createWorkspaceStore();
