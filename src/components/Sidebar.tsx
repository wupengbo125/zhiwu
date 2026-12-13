import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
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
  isMobileHome?: boolean;
  onSelectNote: (path: string) => void;
  onSelectFolder: (folder: string | null) => void;
  onCreateNote: (folderPrefix?: string) => void;
  onCreateFolder: (folderName: string) => void;
  onOpenCommandPalette: () => void;
  onSync: () => void;
  onOpenSettings: () => void;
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

  for (const folder of customFolders) {
    if (folder.trim()) ensureFolder(folder.trim());
  }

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
  isMobileHome = false,
  onSelectNote,
  onSelectFolder,
  onCreateNote,
  onCreateFolder,
  onOpenCommandPalette,
  onSync,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'pinned'>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [addingFolder, setAddingFolder] = useState(false);
  const [folderInput, setFolderInput] = useState('');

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

  const handleFolderClick = (folderPath: string) => {
    const isCurrentlySelected = activeFolder === folderPath;
    if (isCurrentlySelected) {
      setCollapsed((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }));
    } else {
      onSelectFolder(folderPath);
      setCollapsed((prev) => ({ ...prev, [folderPath]: false }));
    }
  };

  const submitNewFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = folderInput.trim().replace(/^\/+|\/+$/g, '');
    if (cleaned) {
      const fullPath = activeFolder ? `${activeFolder}/${cleaned}` : cleaned;
      onCreateFolder(fullPath);
      setCollapsed((prev) => ({ ...prev, [fullPath]: false }));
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
            data-spirit-perch={depth === 0 ? 'card' : undefined}
            className={`group flex items-center justify-between px-2.5 min-h-[42px] md:min-h-[38px] rounded-xl cursor-pointer select-none text-[13px] transition-colors ${
              isSelectedFolder
                ? 'bg-paper-accentSoft text-paper-ink font-semibold border border-paper-accent/30'
                : 'hover:bg-paper-sub/70 text-paper-muted font-medium border border-transparent'
            }`}
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            onClick={() => handleFolderClick(node.path)}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
              )}
              {isSelectedFolder ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-paper-accent" />
              ) : (
                <Folder className="w-3.5 h-3.5 shrink-0 opacity-80" />
              )}
              <span className="truncate">{node.name}</span>
              <span className="text-[10.5px] opacity-60 tabular-nums">{childCount}</span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectFolder(node.path);
                onCreateNote(node.path);
              }}
              className="opacity-85 md:opacity-0 md:group-hover:opacity-100 p-1.5 rounded-lg hover:bg-paper-surface transition-opacity"
              title={`在「${node.name}」下新建笔记`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          {!isCollapsed && (
            <div className="space-y-0.5 mt-0.5">
              {node.children && node.children.length > 0 ? (
                node.children.map((child) => renderNode(child, depth + 1))
              ) : (
                <div
                  className="text-[11px] text-paper-muted/70 py-1.5"
                  style={{ paddingLeft: `${30 + depth * 14}px` }}
                >
                  空目录 · 点右侧「+」新建笔记
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    const note = node.note!;
    const isActive = !isMobileHome && activePath === note.path;
    const isPinned = pinnedPaths.has(note.path);

    if (isMobileHome && depth === 0) {
      return (
        <button
          key={note.path}
          type="button"
          data-spirit-perch="card"
          onClick={() => onSelectNote(note.path)}
          className="w-full text-left px-3.5 py-3 rounded-2xl bg-paper-surface/90 border border-paper-border active:bg-paper-sub transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[15px] font-semibold truncate text-paper-ink">
              {node.name}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              {isPinned && <Star className="w-3.5 h-3.5 text-paper-accent fill-current" />}
              {renderStatusDot(note)}
            </div>
          </div>
          <div className="text-xs text-paper-muted truncate mt-1">
            {getNotePreview(note.content)}
          </div>
        </button>
      );
    }

    return (
      <button
        key={note.path}
        type="button"
        onClick={() => onSelectNote(note.path)}
        className={`w-full text-left flex items-center justify-between gap-2 px-2.5 min-h-[44px] md:min-h-[40px] rounded-xl text-[14px] md:text-[13.5px] transition-all ${
          isActive
            ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm border border-paper-border'
            : 'text-paper-ink/85 hover:bg-paper-sub/65 active:bg-paper-sub border border-transparent'
        }`}
        style={{ paddingLeft: `${12 + depth * 14}px` }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileText
            className={`w-3.5 h-3.5 shrink-0 ${
              isActive ? 'text-paper-accent' : 'text-paper-muted'
            }`}
          />
          <span className="truncate">{node.name}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isPinned && <Star className="w-3 h-3 text-paper-accent fill-current" />}
          {renderStatusDot(note)}
        </div>
      </button>
    );
  };

  /* ========================================================================
     MOBILE LAYER-1 HOME VIEW (目录)
     ======================================================================== */
  if (isMobileHome) {
    return (
      <div className="flex-1 flex flex-col min-h-[100dvh] w-full">
        <header className="fixed top-0 left-0 right-0 z-40 zhiwu-mobile-header">
          <div className="px-4 pb-2.5 flex items-center justify-between min-h-[44px]">
            <div className="flex items-center gap-2.5">
              <img
                src="/icons/icon-192.png?v=4"
                alt="纸坞"
                className="w-7 h-7 rounded-[8px] shadow-sm border border-paper-border"
              />
              <span className="font-bold text-[16px] tracking-[0.06em] text-paper-ink">目录</span>
              <span className="text-[11px] text-paper-muted tabular-nums">
                {visibleNotes.length} 篇
              </span>
            </div>

            <div className="flex items-center gap-1">
              {config && (
                <button
                  type="button"
                  onClick={onSync}
                  disabled={isSyncing}
                  className="w-10 h-10 flex items-center justify-center rounded-xl text-paper-muted active:bg-paper-sub"
                  aria-label="同步"
                >
                  <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-paper-accent' : ''}`} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setAddingFolder((v) => !v)}
                className="w-10 h-10 -mr-1.5 flex items-center justify-center rounded-xl text-paper-muted active:bg-paper-sub"
                aria-label="新建目录"
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        <div className="flex-1 px-4 pt-[calc(env(safe-area-inset-top,0px)+66px)] pb-[calc(108px+env(safe-area-inset-bottom,0px))] space-y-3">
          {addingFolder && (
            <form onSubmit={submitNewFolder} className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={folderInput}
                onChange={(e) => setFolderInput(e.target.value)}
                placeholder={
                  activeFolder ? `在「${activeFolder}」下新建子目录` : '输入目录名，回车创建'
                }
                className="flex-1 px-3 py-2 text-sm rounded-xl bg-paper-surface border border-paper-accent text-paper-ink focus:outline-none"
              />
              <button type="submit" className="btn-primary px-3.5 py-2 text-xs font-semibold">
                创建
              </button>
            </form>
          )}

          {/* Search Bar */}
          <div className="relative flex items-center" data-spirit-perch="card">
            <Search className="w-4 h-4 absolute left-3.5 text-paper-muted pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索标题或正文..."
              className="w-full pl-9 pr-9 py-2.5 text-sm rounded-2xl bg-paper-surface border border-paper-border text-paper-ink placeholder:text-paper-muted/70 focus:outline-none focus:border-paper-accent"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-3 text-paper-muted"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Segmented Tabs */}
          <div
            data-spirit-perch="card"
            className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-xl border border-paper-border"
          >
            <button
              type="button"
              onClick={() => setTab('all')}
              className={`min-h-[36px] rounded-lg text-xs transition-colors ${
                tab === 'all'
                  ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                  : 'text-paper-muted'
              }`}
            >
              全部笔记
            </button>
            <button
              type="button"
              onClick={() => setTab('pinned')}
              className={`min-h-[36px] rounded-lg text-xs transition-colors flex items-center justify-center gap-1 ${
                tab === 'pinned'
                  ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                  : 'text-paper-muted'
              }`}
            >
              <Star className="w-3 h-3" />
              <span>收藏 ({pinnedNotes.length})</span>
            </button>
          </div>

          {/* Active Folder Context Indicator */}
          {activeFolder && tab === 'all' && !searchResults && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-paper-accentSoft border border-paper-accent/25 text-xs">
              <span className="truncate text-paper-ink">
                当前目录：<b>{activeFolder}</b>（点底部「+」将新建在此）
              </span>
              <button
                type="button"
                onClick={() => onSelectFolder(null)}
                className="text-paper-muted hover:text-paper-ink shrink-0 flex items-center gap-0.5"
              >
                <span>根目录</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {conflictCount > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 px-2 py-1.5 rounded-xl bg-amber-500/10">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{conflictCount} 篇笔记有冲突，点开即可合并</span>
            </div>
          )}

          {/* Notes List */}
          <div className="space-y-2">
            {searchResults ? (
              searchResults.length === 0 ? (
                <div className="text-center text-xs text-paper-muted py-12">没有找到匹配的笔记</div>
              ) : (
                searchResults.map((note) => (
                  <button
                    key={note.path}
                    type="button"
                    onClick={() => onSelectNote(note.path)}
                    className="w-full text-left px-3.5 py-3 rounded-2xl bg-paper-surface/90 border border-paper-border active:bg-paper-sub transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-semibold truncate">
                        {getNoteDisplayTitle(note.path)}
                      </span>
                      {renderStatusDot(note)}
                    </div>
                    <div className="text-xs text-paper-muted truncate mt-1">
                      {getNotePreview(note.content)}
                    </div>
                  </button>
                ))
              )
            ) : tab === 'pinned' ? (
              pinnedNotes.length === 0 ? (
                <div className="text-center text-xs text-paper-muted py-14 px-4 leading-relaxed">
                  还没有收藏笔记
                  <br />
                  打开笔记后点右上角「···」即可收藏
                </div>
              ) : (
                pinnedNotes.map((note) => (
                  <button
                    key={note.path}
                    type="button"
                    onClick={() => onSelectNote(note.path)}
                    className="w-full text-left px-3.5 py-3 rounded-2xl bg-paper-surface/90 border border-paper-border active:bg-paper-sub transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-semibold truncate">
                        {getNoteDisplayTitle(note.path)}
                      </span>
                      {renderStatusDot(note)}
                    </div>
                    <div className="text-xs text-paper-muted truncate mt-1">
                      {getNotePreview(note.content)}
                    </div>
                  </button>
                ))
              )
            ) : tree.length === 0 ? (
              <div className="text-center text-xs text-paper-muted py-16 px-4">
                还没有笔记，点底部中间「+」开始记录
              </div>
            ) : (
              tree.map((node) => renderNode(node, 0))
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ========================================================================
     DESKTOP SIDEBAR
     ======================================================================== */
  return (
    <aside
      className="flex flex-col h-full bg-paper-sidebar border-r border-paper-border"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <img
            src="/icons/icon-192.png?v=4"
            alt="纸坞"
            className="w-8 h-8 rounded-[9px] shadow-sm border border-paper-border"
          />
          <div>
            <div className="font-bold text-[15px] leading-tight tracking-[0.06em]">纸坞</div>
            <div className="text-[11px] text-paper-muted leading-tight tabular-nums mt-0.5">
              {visibleNotes.length} 篇笔记
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAddingFolder((v) => !v)}
            className="w-8 h-8 flex items-center justify-center rounded-xl text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition"
            title="新建目录"
          >
            <FolderPlus className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-spirit-perch="btn"
            onClick={() => onCreateNote(activeFolder ?? undefined)}
            className="btn-primary flex items-center gap-1 px-3 h-8 text-xs font-semibold"
            title={activeFolder ? `在「${activeFolder}」下新建笔记` : '新建笔记'}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建</span>
          </button>
        </div>
      </div>

      {/* Inline New Folder Input */}
      {addingFolder && (
        <form onSubmit={submitNewFolder} className="px-3 pb-2.5 flex items-center gap-1.5">
          <input
            type="text"
            autoFocus
            value={folderInput}
            onChange={(e) => setFolderInput(e.target.value)}
            placeholder={
              activeFolder ? `在「${activeFolder}」下新建子目录` : '输入目录名，回车创建'
            }
            className="flex-1 px-2.5 py-2 text-xs rounded-xl bg-paper-surface border border-paper-accent text-paper-ink focus:outline-none"
          />
          <button type="submit" className="btn-primary px-3 py-2 text-xs font-semibold">
            创建
          </button>
        </form>
      )}

      {/* Search Bar + Segmented Tabs */}
      <div className="px-3 pb-2.5 space-y-2">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-3 text-paper-muted pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索标题或正文..."
            className="w-full pl-8 pr-12 py-2 text-xs rounded-xl bg-paper-surface border border-paper-border text-paper-ink placeholder:text-paper-muted/70 focus:outline-none focus:border-paper-accent"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 text-paper-muted hover:text-paper-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="hidden md:inline-flex absolute right-2 px-1.5 py-0.5 rounded bg-paper-sub border border-paper-border text-[10px] text-paper-muted hover:text-paper-ink"
              title="全局快搜"
            >
              ⌘K
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-xl border border-paper-border">
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`py-1.5 rounded-lg text-xs transition-colors ${
              tab === 'all'
                ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            全部笔记
          </button>
          <button
            type="button"
            onClick={() => setTab('pinned')}
            className={`py-1.5 rounded-lg text-xs transition-colors flex items-center justify-center gap-1 ${
              tab === 'pinned'
                ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            <Star className="w-3 h-3" />
            <span>收藏 ({pinnedNotes.length})</span>
          </button>
        </div>

        {activeFolder && tab === 'all' && !searchResults && (
          <div className="flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-lg bg-paper-accentSoft text-[11px]">
            <span className="truncate text-paper-ink">目录：{activeFolder}</span>
            <button
              type="button"
              onClick={() => onSelectFolder(null)}
              className="text-paper-muted hover:text-paper-ink shrink-0"
              title="回到根目录"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Note List / Folder Tree */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-2 space-y-0.5">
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
                  onClick={() => onSelectNote(note.path)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors ${
                    isActive
                      ? 'bg-paper-surface shadow-sm border border-paper-border'
                      : 'hover:bg-paper-sub/65 border border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] font-medium truncate">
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
                  className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors ${
                    isActive
                      ? 'bg-paper-surface shadow-sm border border-paper-border font-semibold'
                      : 'hover:bg-paper-sub/65 border border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13.5px] truncate">{getNoteDisplayTitle(note.path)}</span>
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
            还没有笔记，点右上角「新建」开始记录。
          </div>
        ) : (
          tree.map((node) => renderNode(node, 0))
        )}
      </div>

      {/* Footer Sync & Settings Bar */}
      <div
        data-spirit-perch="dock"
        className="border-t border-paper-border px-3 py-2.5 space-y-2 bg-paper-sidebar"
      >
        {conflictCount > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 px-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{conflictCount} 篇笔记有冲突，点开即可合并</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={config ? onSync : onOpenSettings}
            disabled={isSyncing}
            className="flex-1 flex items-center gap-2 px-2.5 py-2 rounded-xl hover:bg-paper-sub text-left transition min-w-0"
          >
            {!isOnline ? (
              <CloudOff className="w-4 h-4 text-paper-muted shrink-0" />
            ) : isSyncing ? (
              <RefreshCw className="w-4 h-4 text-paper-accent animate-spin shrink-0" />
            ) : (
              <Cloud
                className={`w-4 h-4 shrink-0 ${config ? 'text-paper-accent' : 'text-paper-muted'}`}
              />
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium truncate">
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
              {config && (
                <div className="text-[11px] text-paper-muted truncate">{config.repo}</div>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="w-9 h-9 flex items-center justify-center rounded-xl text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition shrink-0"
            title="设置"
            aria-label="设置"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
