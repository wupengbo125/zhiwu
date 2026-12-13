import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  X,
} from 'lucide-react';
import type { FolderTreeNode, GitHubConfig, NoteRecord } from '../types';
import { getNoteDisplayTitle, getNotePreview } from '../lib/markdown';

interface SidebarProps {
  notes: NoteRecord[];
  customFolders: string[];
  activePath: string | null;
  activeFolder: string | null;
  pinnedPaths: Set<string>;
  config: GitHubConfig | null;
  isSyncing: boolean;
  syncStatusText: string;
  lastSyncedAt?: number;
  isOnline: boolean;
  onSelectNote: (path: string) => void;
  onSelectFolder: (folder: string | null) => void;
  onCreateNote: (folderPrefix?: string) => void;
  onCreateFolder: (folderName: string) => void;
  onOpenCommandPalette: () => void;
  onSync: () => void;
  onOpenSettings: () => void;
  onCloseMobile?: () => void;
}

function buildTree(notes: NoteRecord[], customFolders: string[]): FolderTreeNode[] {
  const root: FolderTreeNode[] = [];
  const folderMap = new Map<string, FolderTreeNode>();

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

  // Default directory `one` always exists so notes always have a clean home
  ensureFolder('one');

  for (const folder of customFolders) {
    if (folder.trim()) ensureFolder(folder.trim());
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
      if (a.type === 'folder' && b.type === 'folder') {
        if (a.path === 'one') return -1;
        if (b.path === 'one') return 1;
        return a.name.localeCompare(b.name, 'zh-CN');
      }
      if (a.type === 'file' && b.type === 'file') {
        return (b.note?.updatedAt ?? 0) - (a.note?.updatedAt ?? 0);
      }
      return 0;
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
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

export const Sidebar: React.FC<SidebarProps> = ({
  notes,
  customFolders,
  activePath,
  activeFolder,
  pinnedPaths,
  config,
  isSyncing,
  syncStatusText,
  lastSyncedAt,
  isOnline,
  onSelectNote,
  onSelectFolder,
  onCreateNote,
  onCreateFolder,
  onOpenCommandPalette,
  onSync,
  onOpenSettings,
  onCloseMobile,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'pinned'>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [addingFolder, setAddingFolder] = useState(false);
  const [folderInput, setFolderInput] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  const visibleNotes = useMemo(
    () => notes.filter((n) => n.status !== 'deleted'),
    [notes]
  );

  const pinnedNotes = useMemo(
    () =>
      visibleNotes
        .filter((n) => pinnedPaths.has(n.path))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [visibleNotes, pinnedPaths]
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

  const tree = useMemo(
    () => buildTree(visibleNotes, customFolders),
    [visibleNotes, customFolders]
  );

  const toggleFolder = (folderPath: string) => {
    onSelectFolder(folderPath);
    setCollapsed((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }));
  };

  const toggleSearch = () => {
    setSearchOpen((prev) => {
      const next = !prev;
      if (!next) setQuery('');
      else window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return next;
    });
  };

  const submitNewFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = folderInput.trim().replace(/^\/+|\/+$/g, '');
    if (cleaned) {
      onCreateFolder(cleaned);
      setCollapsed((prev) => ({ ...prev, [cleaned]: false }));
    }
    setFolderInput('');
    setAddingFolder(false);
  };

  const renderStatusDot = (note: NoteRecord) => {
    if (note.status === 'conflict') {
      return <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" title="有冲突待处理" />;
    }
    if (note.status === 'dirty' || note.status === 'local-only') {
      return <span className="w-1.5 h-1.5 rounded-full bg-paper-accent shrink-0" title="待同步" />;
    }
    return null;
  };

  const renderNode = (node: FolderTreeNode, depth = 0) => {
    if (node.type === 'folder') {
      const isCollapsed = !!collapsed[node.path];
      const isSelectedFolder = activeFolder === node.path;
      const childCount = node.children?.length ?? 0;
      return (
        <div key={node.path}>
          <div
            className={`flex items-center justify-between pr-1.5 min-h-[42px] md:min-h-[38px] rounded-full cursor-pointer select-none text-[14px] md:text-[13.5px] transition-colors ${
              isSelectedFolder
                ? 'bg-paper-sub/75 text-paper-ink font-semibold'
                : 'hover:bg-paper-sub/55 text-paper-ink/85 font-medium'
            }`}
            style={{ paddingLeft: `${12 + depth * 14}px` }}
            onClick={() => toggleFolder(node.path)}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 text-paper-muted" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-paper-muted" />
              )}
              {isSelectedFolder ? (
                <FolderOpen className="w-4 h-4 shrink-0 text-paper-ink" strokeWidth={1.75} />
              ) : (
                <Folder className="w-4 h-4 shrink-0 text-paper-muted" strokeWidth={1.75} />
              )}
              <span className="truncate">{node.name}</span>
              <span className="text-[11px] text-paper-muted/75 tabular-nums">{childCount}</span>
            </div>

            {/* ALWAYS VISIBLE + button on every folder row (zero hover-hiding!) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectFolder(node.path);
                setCollapsed((prev) => ({ ...prev, [node.path]: false }));
                onCreateNote(node.path);
              }}
              className="w-8 h-8 flex items-center justify-center rounded-full text-paper-muted hover:text-paper-ink hover:bg-paper-surface active:scale-95 transition shrink-0"
              title={`在「${node.name}」下新建笔记`}
              aria-label={`在 ${node.name} 下新建笔记`}
            >
              <Plus className="w-4 h-4" strokeWidth={1.9} />
            </button>
          </div>

          {!isCollapsed && (
            <div className="space-y-0.5 mt-0.5">
              {node.children && node.children.length > 0 ? (
                node.children.map((child) => renderNode(child, depth + 1))
              ) : (
                <div
                  className="text-[11.5px] text-paper-muted/65 py-1.5"
                  style={{ paddingLeft: `${36 + depth * 14}px` }}
                >
                  空目录 · 点右侧「+」新建
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    const note = node.note!;
    const isActive = activePath === note.path;
    const isPinned = pinnedPaths.has(note.path);
    return (
      <button
        key={note.path}
        type="button"
        onClick={() => onSelectNote(note.path)}
        className={`w-full text-left flex items-center justify-between gap-2 pr-3.5 min-h-[42px] md:min-h-[38px] rounded-full text-[14.5px] md:text-[13.5px] transition-colors ${
          isActive
            ? 'bg-paper-sub text-paper-ink font-semibold'
            : 'text-paper-ink/85 hover:bg-paper-sub/55 active:bg-paper-sub'
        }`}
        style={{ paddingLeft: `${16 + depth * 14}px` }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <FileText
            className={`w-3.5 h-3.5 shrink-0 ${
              isActive ? 'text-paper-ink' : 'text-paper-muted/80'
            }`}
            strokeWidth={1.75}
          />
          <span className="truncate">{node.name}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isPinned && <Star className="w-3 h-3 text-paper-ink/70 fill-current" />}
          {renderStatusDot(note)}
        </div>
      </button>
    );
  };

  return (
    <aside
      className="flex flex-col h-full bg-paper-sidebar md:border-r border-paper-border"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Airy Header (Gemini iOS Style: Brand Left + Floating Rounded Pill [🔍 | ×] Right) */}
      <div className="flex items-center justify-between px-5 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="font-semibold text-[20px] leading-tight tracking-tight text-paper-ink">
            纸坞
          </span>
        </div>

        {/* Unified Floating Pill [ Search | Close ] */}
        <div className="zhiwu-pill-float rounded-full flex items-center p-1 gap-0.5">
          <button
            type="button"
            onClick={toggleSearch}
            className={`w-9 h-9 flex items-center justify-center rounded-full transition ${
              searchOpen
                ? 'bg-paper-sub text-paper-ink'
                : 'text-paper-ink/80 hover:bg-paper-sub/70'
            }`}
            title="搜索笔记"
            aria-label="搜索笔记"
          >
            <Search className="w-[17px] h-[17px]" strokeWidth={1.9} />
          </button>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden w-9 h-9 flex items-center justify-center rounded-full text-paper-ink/80 hover:bg-paper-sub/70 active:scale-95 transition"
              aria-label="关闭目录"
            >
              <X className="w-[18px] h-[18px]" strokeWidth={1.9} />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Rounded Search Bar */}
      {searchOpen && (
        <div className="px-4 pb-3">
          <div className="relative flex items-center" data-spirit-perch="bar">
            <Search className="w-3.5 h-3.5 absolute left-3.5 text-paper-muted pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索标题或正文..."
              className="w-full pl-9 pr-10 py-2 text-[13px] rounded-full bg-paper-sub/85 text-paper-ink placeholder:text-paper-muted/75 focus:outline-none focus:bg-paper-surface focus:ring-1 focus:ring-paper-borderStrong transition"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-3 text-paper-muted hover:text-paper-ink"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenCommandPalette}
                className="hidden md:inline-flex absolute right-2.5 px-1.5 py-0.5 rounded-full bg-paper-surface text-[10px] text-paper-muted hover:text-paper-ink"
                title="全局快搜"
              >
                ⌘K
              </button>
            )}
          </div>
        </div>
      )}

      {/* Airy Pill Tabs: 目录 / 收藏 */}
      <div className="px-4 pb-3">
        <div className="grid grid-cols-2 gap-1 bg-paper-sub/75 p-1 rounded-full">
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`py-1.5 rounded-full text-[12.5px] transition-all ${
              tab === 'all'
                ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                : 'text-paper-muted hover:text-paper-ink font-medium'
            }`}
          >
            目录 ({visibleNotes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('pinned')}
            className={`py-1.5 rounded-full text-[12.5px] transition-all flex items-center justify-center gap-1 ${
              tab === 'pinned'
                ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                : 'text-paper-muted hover:text-paper-ink font-medium'
            }`}
          >
            <Star className="w-3 h-3" />
            <span>收藏 ({pinnedNotes.length})</span>
          </button>
        </div>
      </div>

      {/* Scrollable Directory / Note List */}
      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1">
        {searchResults ? (
          searchResults.length === 0 ? (
            <div className="text-center text-xs text-paper-muted py-12">没有找到匹配的笔记</div>
          ) : (
            searchResults.map((note) => {
              const isActive = activePath === note.path;
              return (
                <button
                  key={note.path}
                  type="button"
                  onClick={() => onSelectNote(note.path)}
                  className={`w-full text-left px-4 py-2.5 rounded-[20px] transition-colors ${
                    isActive ? 'bg-paper-sub font-semibold' : 'hover:bg-paper-sub/55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-medium truncate">
                      {getNoteDisplayTitle(note.path, note.content)}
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
        ) : tab === 'pinned' ? (
          pinnedNotes.length === 0 ? (
            <div className="text-center text-xs text-paper-muted py-12 px-4 leading-relaxed">
              还没有收藏笔记
            </div>
          ) : (
            pinnedNotes.map((note) => {
              const isActive = activePath === note.path;
              return (
                <button
                  key={note.path}
                  type="button"
                  onClick={() => onSelectNote(note.path)}
                  className={`w-full text-left px-4 py-2.5 rounded-[20px] transition-colors ${
                    isActive ? 'bg-paper-sub font-semibold' : 'hover:bg-paper-sub/55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] truncate">
                      {getNoteDisplayTitle(note.path, note.content)}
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
        ) : (
          <>
            {/* Airy "+ 新建目录" action row (matching Gemini's "+ New notebook") */}
            {addingFolder ? (
              <form onSubmit={submitNewFolder} className="px-1.5 py-1 flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={folderInput}
                  onChange={(e) => setFolderInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setAddingFolder(false);
                      setFolderInput('');
                    }
                  }}
                  placeholder="输入新目录名..."
                  className="flex-1 px-3.5 py-2 text-xs rounded-full bg-paper-surface border border-paper-borderStrong text-paper-ink focus:outline-none"
                />
                <button type="submit" className="btn-primary px-3 py-2 text-xs font-semibold">
                  创建
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingFolder(true)}
                className="w-full flex items-center gap-2.5 px-3.5 min-h-[42px] md:min-h-[38px] rounded-full text-[14px] md:text-[13.5px] text-paper-ink/80 hover:bg-paper-sub/60 active:bg-paper-sub transition-colors"
              >
                <Plus className="w-[18px] h-[18px] text-paper-ink/75" strokeWidth={1.8} />
                <span>新建目录</span>
              </button>
            )}

            <div className="pt-1 space-y-0.5">
              {tree.map((node) => renderNode(node, 0))}
            </div>
          </>
        )}
      </div>

      {/* Airy Footer Sync Row + Bottom-Right Settings Gear */}
      <div
        data-spirit-perch="dock"
        className="px-3.5 py-3 space-y-2 bg-paper-sidebar"
      >
        {conflictCount > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 px-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{conflictCount} 篇笔记有冲突，点开即可合并</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={config ? onSync : onOpenSettings}
            disabled={isSyncing}
            className="flex-1 flex items-center gap-3 px-2 py-1.5 rounded-full hover:bg-paper-sub/70 text-left transition min-w-0"
          >
            <span className="w-9 h-9 rounded-full bg-paper-surface border border-paper-border flex items-center justify-center shrink-0 shadow-sm">
              {!isOnline ? (
                <CloudOff className="w-4 h-4 text-paper-muted" />
              ) : isSyncing ? (
                <RefreshCw className="w-4 h-4 text-paper-ink animate-spin" />
              ) : (
                <Cloud className="w-4 h-4 text-paper-ink" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold text-paper-ink truncate leading-tight">
                {!config
                  ? '连接 GitHub 同步'
                  : isSyncing
                    ? syncStatusText || '同步中...'
                    : !isOnline
                      ? '离线模式'
                      : pendingCount > 0
                        ? `${pendingCount} 项待同步`
                        : formatSyncTime(lastSyncedAt)}
              </div>
              <div className="text-[11.5px] text-paper-muted truncate mt-0.5">
                {config ? config.repo : '本地离线存储'}
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="w-10 h-10 flex items-center justify-center rounded-full text-paper-ink/80 hover:text-paper-ink hover:bg-paper-sub/75 active:scale-95 transition shrink-0"
            title="设置"
            aria-label="设置"
          >
            <Settings className="w-[20px] h-[20px]" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </aside>
  );
};
