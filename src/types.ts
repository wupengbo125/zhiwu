export type NoteSyncStatus = 'synced' | 'dirty' | 'local-only' | 'deleted' | 'conflict';

export interface NoteRecord {
  /** Repo-relative path, e.g. "欢迎来到纸坞.md" or "日常/2026-12-13.md" */
  path: string;
  /** Full Markdown/plain text content */
  content: string;
  /** Last known GitHub blob SHA (undefined for local-only notes) */
  sha?: string;
  /** Local modification timestamp (ms) */
  updatedAt: number;
  /** Sync status against GitHub */
  status: NoteSyncStatus;
  /** Remote content preserved when a 409 conflict is detected */
  conflictRemoteContent?: string;
  /** Remote SHA preserved when a 409 conflict is detected */
  conflictRemoteSha?: string;
}

export interface GitHubConfig {
  /** Format: "owner/repo", e.g. "wupengbo125/zhiwu-notes" */
  repo: string;
  /** Branch name, defaults to "main" */
  branch: string;
  /** Fine-grained or classic PAT stored only in local browser */
  token: string;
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
  unchanged: number;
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
