import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  FileText,
  Folder,
  Plus,
  RefreshCw,
  Search,
  Settings,
  X,
  AlertTriangle,
} from 'lucide-react';
import type { FolderTreeNode, GitHubConfig, NoteRecord } from '../types';
import { getNoteDisplayTitle, getNotePreview } from '../lib/markdown';

interface SidebarProps {
  notes: NoteRecord[];
  activePath: string | null;
  config: GitHubConfig | null;
  isSyncing: boolean;
  syncStatusText: string;
  lastSyncedAt?: number;
  isOnline: boolean;
  onSelectNote: (path: string) => void;
  onCreateNote: (folderPrefix?: string) => void;
  onSync: () => void;
  onOpenSettings: () => void;
  onCloseMobile?: () => void;
}

function buildTree(notes: NoteRecord[]): FolderTreeNode[] {
  const root: FolderTreeNode[] = [];
  const folderMap = new Map<string, FolderTreeNode>();

  const ensureFolder = (folderPath: string): FolderTreeNode => {
    const existing = folderMap.get(folderPath);
    if (existing) return existing;

    const parts = folderPath.split('/');
    const name = parts[parts.length - 1];
    const node: FolderTreeNode = {
      name,
      path: folderPath,
      type: 'folder',
      children: [],
    };
    folderMap.set(folderPath, node);

    if (parts.length === 1) {
      root.push(node);
    } else {
      const parent = ensureFolder(parts.slice(0, -1).join('/'));
      parent.children!.push(node);
    }
    return node;
  };

  for (const note of notes) {
    const parts = note.path.split('/');
    const fileNode: FolderTreeNode = {
      name: getNoteDisplayTitle(note.path),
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
      return a.name.localeCompare(b.name, 'zh-CN');
    });
    for (const n of nodes) {
      if (n.children) sortNodes(n.children);
    }
  };

  sortNodes(root);
  return root;
}

function formatSyncTime(ts?: number): string {
  if (!ts) return '尚未同步';
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 60) return '刚刚已同步';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前同步`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const Sidebar: React.FC<SidebarProps> = ({
  notes,
  activePath,
  config,
  isSyncing,
  syncStatusText,
  lastSyncedAt,
  isOnline,
  onSelectNote,
  onCreateNote,
  onSync,
  onOpenSettings,
  onCloseMobile,
}) => {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const visibleNotes = useMemo(
    () => notes.filter((n) => n.status !== 'deleted'),
    [notes]
  );

  const pendingCount = useMemo(
    () =>
      notes.filter(
        (n) => n.status === 'dirty' || n.status === 'local-only' || n.status === 'deleted'
      ).length,
    [notes]
  );

  const conflictCount = useMemo(
    () => notes.filter((n) => n.status === 'conflict').length,
    [notes]
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return visibleNotes
      .filter(
        (n) =>
          n.path.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [query, visibleNotes]);

  const tree = useMemo(() => buildTree(visibleNotes), [visibleNotes]);

  const toggleFolder = (path: string) => {
    setCollapsed((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const renderStatusDot = (note: NoteRecord) => {
    if (note.status === 'conflict') {
      return <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" title="有冲突待处理" />;
    }
    if (note.status === 'dirty' || note.status === 'local-only') {
      return <span className="w-1.5 h-1.5 rounded-full bg-paper-accent shrink-0" title="待同步到 GitHub" />;
    }
    return null;
  };

  const renderNode = (node: FolderTreeNode, depth = 0) => {
    if (node.type === 'folder') {
      const isCollapsed = !!collapsed[node.path];
      return (
        <div key={node.path}>
          <div
            className="group flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer select-none text-sm text-paper-muted"
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            onClick={() => toggleFolder(node.path)}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
              )}
              <Folder className="w-3.5 h-3.5 shrink-0 opacity-75" />
              <span className="truncate font-medium">{node.name}</span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCreateNote(node.path);
              }}
              className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-opacity"
              title={`在 ${node.name} 下新建笔记`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          {!isCollapsed && node.children?.map((child) => renderNode(child, depth + 1))}
        </div>
      );
    }

    const note = node.note!;
    const isActive = activePath === note.path;
    return (
      <button
        key={note.path}
        type="button"
        onClick={() => {
          onSelectNote(note.path);
          onCloseMobile?.();
        }}
        className={`w-full text-left flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm transition-colors ${
          isActive
            ? 'bg-paper-surface text-paper-ink font-medium shadow-sm ring-1 ring-paper-border'
            : 'text-paper-ink/85 hover:bg-black/5 dark:hover:bg-white/5'
        }`}
        style={{ paddingLeft: `${12 + depth * 14}px` }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-3.5 h-3.5 shrink-0 text-paper-muted" />
          <span className="truncate">{node.name}</span>
        </div>
        {renderStatusDot(note)}
      </button>
    );
  };

  return (
    <aside className="flex flex-col h-full bg-paper-sidebar border-r border-paper-border safe-top safe-bottom">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
        <div className="flex items-center gap-2.5">
          <img src="/icons/icon.svg" alt="纸坞" className="w-7 h-7 rounded-lg shadow-sm" />
          <div>
            <div className="font-semibold text-[15px] leading-tight tracking-wide">纸坞</div>
            <div className="text-[11px] text-paper-muted leading-tight">
              {visibleNotes.length} 篇笔记
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onCreateNote()}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-paper-accent text-white text-xs font-medium hover:opacity-90 active:scale-95 transition"
            title="新建笔记"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建</span>
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden p-1.5 rounded-lg text-paper-muted hover:bg-black/5 dark:hover:bg-white/5"
              aria-label="关闭目录"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="px-3 pb-2.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-paper-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索笔记标题或正文..."
            className="w-full pl-8 pr-7 py-1.5 text-sm rounded-lg bg-paper-surface border border-paper-border text-paper-ink placeholder:text-paper-muted/70 focus:outline-none focus:ring-1 focus:ring-paper-accent"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-paper-muted hover:text-paper-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Note List / Tree */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-0.5">
        {searchResults ? (
          searchResults.length === 0 ? (
            <div className="text-center text-xs text-paper-muted py-10">没有找到匹配的笔记</div>
          ) : (
            searchResults.map((note) => {
              const isActive = activePath === note.path;
              return (
                <button
                  key={note.path}
                  type="button"
                  onClick={() => {
                    onSelectNote(note.path);
                    onCloseMobile?.();
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg transition-colors ${
                    isActive
                      ? 'bg-paper-surface shadow-sm ring-1 ring-paper-border'
                      : 'hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium truncate">
                      {getNoteDisplayTitle(note.path)}
                    </span>
                    {renderStatusDot(note)}
                  </div>
                  <div className="text-xs text-paper-muted truncate mt-0.5">
                    {getNotePreview(note.content)}
                  </div>
                </button>
              );
            })
          )
        ) : tree.length === 0 ? (
          <div className="text-center text-xs text-paper-muted py-12 px-4">
            还没有笔记，点右上角「新建」写下第一页。
          </div>
        ) : (
          tree.map((node) => renderNode(node, 0))
        )}
      </div>

      {/* Footer Sync & Settings Bar */}
      <div className="border-t border-paper-border px-3 py-2.5 space-y-2 bg-paper-sidebar">
        {conflictCount > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 px-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{conflictCount} 篇笔记有冲突，点开即可一键合并</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={config ? onSync : onOpenSettings}
            disabled={isSyncing}
            className="flex-1 flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 text-left transition min-w-0"
          >
            {!isOnline ? (
              <CloudOff className="w-4 h-4 text-paper-muted shrink-0" />
            ) : isSyncing ? (
              <RefreshCw className="w-4 h-4 text-paper-accent animate-spin shrink-0" />
            ) : (
              <Cloud className={`w-4 h-4 shrink-0 ${config ? 'text-paper-accent' : 'text-paper-muted'}`} />
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium truncate">
                {!config
                  ? '连接 GitHub 同步'
                  : isSyncing
                    ? syncStatusText || '同步中...'
                    : !isOnline
                      ? '离线模式（已存本地）'
                      : pendingCount > 0
                        ? `有 ${pendingCount} 项待同步 · 点此同步`
                        : formatSyncTime(lastSyncedAt)}
              </div>
              {config && (
                <div className="text-[10px] text-paper-muted truncate">{config.repo}</div>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5 transition"
            title="设置"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
