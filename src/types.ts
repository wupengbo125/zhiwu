export type NoteSyncStatus = 'synced' | 'dirty' | 'local-only' | 'deleted' | 'conflict';

export type RepoMode = 'notes' | 'code';

export interface NoteRecord {
  /** Repo-relative path, e.g. "欢迎来到纸坞.md" or "src/App.tsx" */
  path: string;
  /** Full Markdown/plain text/code content */
  content: string;
  /** Last known GitHub blob SHA (undefined for local-only notes) */
  sha?: string;
  /** Local modification timestamp (ms) */
  updatedAt: number;
  /** Sync status against GitHub */
  status: NoteSyncStatus;
  /** Last per-note sync error message if push failed (never blocks other notes) */
  syncError?: string;
  /** Remote content preserved when a 409 conflict is detected */
  conflictRemoteContent?: string;
  /** Remote SHA preserved when a 409 conflict is detected */
  conflictRemoteSha?: string;
}

export interface GitHubConfig {
  /** Stable unique ID for multi-repo storage (legacy single repo migrates as "default") */
  id?: string;
  /** Optional friendly alias shown in repo switcher */
  label?: string;
  /** Format: "owner/repo", e.g. "wupengbo125/zhiwu-notes" */
  repo: string;
  /** Branch name, defaults to "main" */
  branch: string;
  /** Fine-grained or classic PAT stored only in local browser */
  token: string;
  /** "notes" = Markdown/TXT only (default); "code" = full source code & config tree */
  repoMode?: RepoMode;
}

export interface WorkspaceMeta {
  version: 1;
  /** Explicit folder ordering across sibling groups (full repo-relative folder paths) */
  folderOrder: string[];
  /** Pinned folders (shown at top of their sibling level) */
  pinnedFolders: string[];
  /** Starred/pinned notes (synced via .zhiwu.json so never lost across devices) */
  pinnedNotes: string[];
  /** Custom empty folders (Git doesn't track empty directories) */
  emptyFolders: string[];
  /** Last modified timestamp (ms) */
  updatedAt: number;
}

export interface WorkspaceMetaRecord {
  meta: WorkspaceMeta;
  sha?: string;
  dirty: boolean;
}

export interface SyncMeta {
  lastSyncedAt?: number;
  lastTreeSha?: string;
}

export interface SyncSummary {
  pulled: number;
  pushed: number;
  deleted: number;
  conflicts: number;
  failed: number;
  failedPaths: string[];
  unchanged: number;
  metaUpdated?: boolean;
  timestamp: number;
}

export interface FolderTreeNode {
  name: string;
  path: string;
  type: 'folder' | 'file';
  children?: FolderTreeNode[];
  note?: NoteRecord;
}

export interface HeadingItem {
  id: string;
  text: string;
  level: number;
}
