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
  onCloseMobile,
}) => {
  const [query, setQuery] = useState('');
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

  /* 移动端分组列表渲染：统一苹果备忘录风格的细分割线清单，不再“盒子套盒子” */
  const renderMobileNode = (node: FolderTreeNode, depth = 0): React.ReactNode => {
    if (node.type === 'folder') {
      const isCollapsed = !!collapsed[node.path];
      const isSelectedFolder = activeFolder === node.path;
      const childCount = node.children?.length ?? 0;
      return (
        <div key={node.path}>
          <div
            className={`flex items-center justify-between pr-3 py-3 cursor-pointer select-none transition-colors ${
              isSelectedFolder ? 'bg-paper-accentSoft/60' : 'active:bg-paper-sub/60'
            }`}
            style={{ paddingLeft: `${16 + depth * 18}px` }}
            onClick={() => handleFolderClick(node.path)}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 text-paper-muted/70" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-paper-muted/70" />
              )}
              {isSelectedFolder ? (
                <FolderOpen className="w-4 h-4 shrink-0 text-paper-accent" />
              ) : (
                <Folder className="w-4 h-4 shrink-0 text-paper-accent/80" />
              )}
              <span className="text-[14.5px] font-semibold truncate text-paper-ink">
                {node.name}
              </span>
              <span className="text-[11px] text-paper-muted/80 tabular-nums">{childCount}</span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectFolder(node.path);
                onCreateNote(node.path);
              }}
              className="w-8 h-8 -mr-1 flex items-center justify-center rounded-full text-paper-muted active:bg-paper-sub"
              title={`在「${node.name}」下新建笔记`}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {!isCollapsed && (
            <div className="divide-y divide-paper-border border-t border-paper-border/70">
              {node.children && node.children.length > 0 ? (
                node.children.map((child) => renderMobileNode(child, depth + 1))
              ) : (
                <div
                  className="text-xs text-paper-muted/70 py-3 pr-4"
                  style={{ paddingLeft: `${42 + depth * 18}px` }}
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
    const isPinned = pinnedPaths.has(note.path);
    return (
      <button
        key={note.path}
        type="button"
        onClick={() => onSelectNote(note.path)}
        className="w-full text-left pr-4 py-3.5 active:bg-paper-sub/70 transition-colors block"
        style={{ paddingLeft: `${16 + depth * 18}px` }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[15px] font-semibold truncate text-paper-ink leading-snug">
            {node.name}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {isPinned && <Star className="w-3.5 h-3.5 text-paper-accent fill-current" />}
            {renderStatusDot(note)}
          </div>
        </div>
        <div className="text-[12.5px] text-paper-muted truncate mt-1 leading-normal">
          {getNotePreview(note.content)}
        </div>
      </button>
    );
  };

  /* 桌面端极简树形节点渲染 */
  const renderDesktopNode = (node: FolderTreeNode, depth = 0) => {
    if (node.type === 'folder') {
      const isCollapsed = !!collapsed[node.path];
      const isSelectedFolder = activeFolder === node.path;
      const childCount = node.children?.length ?? 0;
      return (
        <div key={node.path}>
          <div
            className={`group flex items-center justify-between px-2.5 h-[34px] rounded-lg cursor-pointer select-none text-[13px] transition-colors ${
              isSelectedFolder
                ? 'bg-paper-accentSoft text-paper-ink font-semibold'
                : 'hover:bg-paper-sub/70 text-paper-muted font-medium'
            }`}
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            onClick={() => handleFolderClick(node.path)}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-65" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-65" />
              )}
              {isSelectedFolder ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-paper-accent" />
              ) : (
                <Folder className="w-3.5 h-3.5 shrink-0 opacity-75" />
              )}
              <span className="truncate">{node.name}</span>
              <span className="text-[10.5px] opacity-55 tabular-nums">{childCount}</span>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectFolder(node.path);
                onCreateNote(node.path);
              }}
              className="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-paper-surface transition-opacity"
              title={`在「${node.name}」下新建笔记`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          {!isCollapsed && (
            <div className="space-y-0.5 mt-0.5">
              {node.children && node.children.length > 0 ? (
                node.children.map((child) => renderDesktopNode(child, depth + 1))
              ) : (
                <div
                  className="text-[11px] text-paper-muted/65 py-1.5"
                  style={{ paddingLeft: `${30 + depth * 14}px` }}
                >
                  空目录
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
        className={`w-full text-left flex items-center justify-between gap-2 px-2.5 h-[36px] rounded-lg text-[13.5px] transition-colors ${
          isActive
            ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
            : 'text-paper-ink/80 hover:bg-paper-sub/60'
        }`}
        style={{ paddingLeft: `${12 + depth * 14}px` }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileText
            className={`w-3.5 h-3.5 shrink-0 ${
              isActive ? 'text-paper-accent' : 'text-paper-muted/75'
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
     MOBILE LAYER-1 HOME VIEW (纸坞 · 极简大标题 + 分组细线清单)
     ======================================================================== */
  if (isMobileHome) {
    return (
      <div className="flex-1 flex flex-col min-h-[100dvh] w-full">
        {/* 极简实底顶栏（不堆图标，只保留右侧两个轻量操作） */}
        <header className="fixed top-0 left-0 right-0 z-40 zhiwu-mobile-header !border-b-0">
          <div className="px-5 pb-2 flex items-center justify-between min-h-[42px]">
            <div className="flex items-center gap-2">
              <img
                src="/icons/icon-192.png?v=4"
                alt="纸坞"
                className="w-6 h-6 rounded-[7px] shadow-sm"
              />
              <span className="text-[13.5px] font-semibold tracking-[0.06em] text-paper-muted">
                纸坞
              </span>
            </div>

            <div className="flex items-center gap-0.5">
              {config && (
                <button
                  type="button"
                  onClick={onSync}
                  disabled={isSyncing}
                  className="w-9 h-9 flex items-center justify-center rounded-full text-paper-muted active:bg-paper-sub"
                  aria-label="同步"
                >
                  <RefreshCw
                    className={`w-[17px] h-[17px] ${isSyncing ? 'animate-spin text-paper-accent' : ''}`}
                  />
                </button>
              )}
              <button
                type="button"
                onClick={() => setAddingFolder((v) => !v)}
                className="w-9 h-9 -mr-1.5 flex items-center justify-center rounded-full text-paper-muted active:bg-paper-sub"
                aria-label="新建目录"
              >
                <FolderPlus className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </header>

        <div className="flex-1 px-4 pt-[calc(env(safe-area-inset-top,0px)+58px)] pb-[calc(112px+env(safe-area-inset-bottom,0px))] space-y-4">
          {/* Large Title */}
          <div className="px-1 flex items-baseline justify-between">
            <h1 className="text-[26px] font-bold tracking-[-0.02em] text-paper-ink leading-tight">
              目录
            </h1>
            <span className="text-xs text-paper-muted tabular-nums">
              {visibleNotes.length} 篇
            </span>
          </div>

          {/* Inline New Folder Input */}
          {addingFolder && (
            <form onSubmit={submitNewFolder} className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={folderInput}
                onChange={(e) => setFolderInput(e.target.value)}
                placeholder={
                  activeFolder ? `在「${activeFolder}」下新建子目录` : '输入目录名，回车创建'
                }
                className="flex-1 px-3.5 py-2.5 text-sm rounded-2xl bg-paper-surface border border-paper-accent text-paper-ink focus:outline-none"
              />
              <button type="submit" className="btn-primary px-4 py-2.5 text-xs font-semibold">
                创建
              </button>
            </form>
          )}

          {/* Clean iOS-style Recessed Search Bar */}
          <div className="relative flex items-center" data-spirit-perch="bar">
            <Search className="w-4 h-4 absolute left-3.5 text-paper-muted/80 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索"
              className="w-full pl-9 pr-9 py-2.5 text-[14.5px] rounded-2xl bg-paper-sub/85 text-paper-ink placeholder:text-paper-muted/75 focus:outline-none focus:bg-paper-surface focus:ring-1 focus:ring-paper-accent/40 transition-colors"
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

          {/* Active Folder Context Pill (only when inside a folder) */}
          {activeFolder && !searchResults && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-paper-accentSoft text-xs">
              <span className="truncate text-paper-ink">
                新建将放入 <b className="font-semibold">{activeFolder}</b>
              </span>
              <button
                type="button"
                onClick={() => onSelectFolder(null)}
                className="text-paper-muted shrink-0 flex items-center gap-0.5"
              >
                <span>返回根目录</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {conflictCount > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 px-3 py-2 rounded-xl bg-amber-500/10">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{conflictCount} 篇笔记有冲突，点开即可合并</span>
            </div>
          )}

          {/* Search Results */}
          {searchResults ? (
            searchResults.length === 0 ? (
              <div className="text-center text-xs text-paper-muted py-14">没有找到匹配的笔记</div>
            ) : (
              <div className="rounded-2xl bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
                {searchResults.map((note) => (
                  <button
                    key={note.path}
                    type="button"
                    onClick={() => onSelectNote(note.path)}
                    className="w-full text-left px-4 py-3.5 active:bg-paper-sub/70 transition-colors block"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-semibold truncate text-paper-ink">
                        {getNoteDisplayTitle(note.path, note.content)}
                      </span>
                      {renderStatusDot(note)}
                    </div>
                    <div className="text-[12.5px] text-paper-muted truncate mt-1">
                      {getNotePreview(note.content)}
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-5">
              {/* Pinned Section (shown naturally only when user has pinned notes) */}
              {pinnedNotes.length > 0 && (
                <section className="space-y-1.5">
                  <div className="px-1.5 flex items-center gap-1 text-[11.5px] font-semibold text-paper-muted tracking-wide">
                    <Star className="w-3 h-3 text-paper-accent fill-current" />
                    <span>置顶收藏</span>
                  </div>
                  <div data-spirit-perch="card" className="rounded-2xl bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
                    {pinnedNotes.map((note) => (
                      <button
                        key={`pin-${note.path}`}
                        type="button"
                        onClick={() => onSelectNote(note.path)}
                        className="w-full text-left px-4 py-3.5 active:bg-paper-sub/70 transition-colors block"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[15px] font-semibold truncate text-paper-ink">
                            {getNoteDisplayTitle(note.path, note.content)}
                          </span>
                          {renderStatusDot(note)}
                        </div>
                        <div className="text-[12.5px] text-paper-muted truncate mt-1">
                          {getNotePreview(note.content)}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* Unified Grouped List for Folders & Notes */}
              <section className="space-y-1.5">
                {pinnedNotes.length > 0 && (
                  <div className="px-1.5 text-[11.5px] font-semibold text-paper-muted tracking-wide">
                    全部笔记
                  </div>
                )}
                {tree.length === 0 ? (
                  <div className="text-center text-xs text-paper-muted py-16 px-4">
                    还没有笔记，点右下角写字按钮开始记录
                  </div>
                ) : (
                  <div data-spirit-perch="card" className="rounded-2xl bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
                    {tree.map((node) => renderMobileNode(node, 0))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    );
  }

  /* ========================================================================
     DESKTOP SIDEBAR (极简轻质感侧栏，减少框线堆叠)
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
            className="w-7 h-7 rounded-[8px] shadow-sm"
          />
          <span className="font-bold text-[15px] tracking-[0.06em]">纸坞</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAddingFolder((v) => !v)}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition"
            title="新建目录"
          >
            <FolderPlus className="w-4 h-4" />
          </button>
          <button
            type="button"
            data-spirit-perch="btn"
            onClick={() => onCreateNote(activeFolder ?? undefined)}
            className="btn-primary flex items-center gap-1 px-2.5 h-8 text-xs font-semibold"
            title={activeFolder ? `在「${activeFolder}」下新建笔记` : '新建笔记'}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建</span>
          </button>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="md:hidden w-8 h-8 flex items-center justify-center rounded-lg text-paper-muted hover:bg-paper-sub"
              aria-label="关闭目录"
            >
              <X className="w-4 h-4" />
            </button>
          )}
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
            className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-paper-surface border border-paper-accent text-paper-ink focus:outline-none"
          />
          <button type="submit" className="btn-primary px-2.5 py-1.5 text-xs font-semibold">
            创建
          </button>
        </form>
      )}

      {/* Search Bar */}
      <div className="px-3 pb-3 space-y-2">
        <div className="relative flex items-center" data-spirit-perch="bar">
          <Search className="w-3.5 h-3.5 absolute left-3 text-paper-muted pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索笔记..."
            className="w-full pl-8 pr-11 py-1.5 text-xs rounded-lg bg-paper-sub/85 text-paper-ink placeholder:text-paper-muted/75 focus:outline-none focus:bg-paper-surface focus:ring-1 focus:ring-paper-accent/40 transition-colors"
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
              className="hidden md:inline-flex absolute right-2 px-1.5 py-0.5 rounded bg-paper-surface/80 text-[10px] text-paper-muted hover:text-paper-ink"
              title="全局快搜"
            >
              ⌘K
            </button>
          )}
        </div>

        {activeFolder && !searchResults && (
          <div className="flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-lg bg-paper-accentSoft text-[11px]">
            <span className="truncate text-paper-ink">当前目录：{activeFolder}</span>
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
      <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-3">
        {searchResults ? (
          searchResults.length === 0 ? (
            <div className="text-center text-xs text-paper-muted py-10">没有找到匹配的笔记</div>
          ) : (
            <div className="space-y-0.5">
              {searchResults.map((note) => {
                const isActive = activePath === note.path;
                return (
                  <button
                    key={note.path}
                    type="button"
                    onClick={() => onSelectNote(note.path)}
                    className={`w-full text-left px-3 py-2 rounded-lg transition-colors ${
                      isActive ? 'bg-paper-surface shadow-sm' : 'hover:bg-paper-sub/65'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium truncate">
                        {getNoteDisplayTitle(note.path, note.content)}
                      </span>
                      {renderStatusDot(note)}
                    </div>
                    <div className="text-[11.5px] text-paper-muted truncate mt-0.5">
                      {getNotePreview(note.content)}
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <>
            {pinnedNotes.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-2 pb-1 text-[10.5px] font-semibold text-paper-muted/80 tracking-wider">
                  置顶收藏
                </div>
                {pinnedNotes.map((note) => {
                  const isActive = activePath === note.path;
                  return (
                    <button
                      key={`desk-pin-${note.path}`}
                      type="button"
                      onClick={() => onSelectNote(note.path)}
                      className={`w-full text-left flex items-center justify-between gap-2 px-2.5 h-[34px] rounded-lg text-[13px] transition-colors ${
                        isActive
                          ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                          : 'text-paper-ink/80 hover:bg-paper-sub/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Star className="w-3 h-3 text-paper-accent fill-current shrink-0" />
                        <span className="truncate">{getNoteDisplayTitle(note.path, note.content)}</span>
                      </div>
                      {renderStatusDot(note)}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="space-y-0.5">
              {pinnedNotes.length > 0 && (
                <div className="px-2 pb-1 text-[10.5px] font-semibold text-paper-muted/80 tracking-wider">
                  全部笔记
                </div>
              )}
              {tree.length === 0 ? (
                <div className="text-center text-xs text-paper-muted py-12 px-4">
                  还没有笔记，点右上角「新建」开始记录。
                </div>
              ) : (
                tree.map((node) => renderDesktopNode(node, 0))
              )}
            </div>
          </>
        )}
      </div>

      {/* Footer Sync & Settings Bar (Spirit Perch on Desktop) */}
      <div
        data-spirit-perch="dock"
        className="border-t border-paper-border px-3 py-2 space-y-1.5 bg-paper-sidebar"
      >
        {conflictCount > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 px-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{conflictCount} 篇笔记有冲突</span>
          </div>
        )}
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={config ? onSync : onOpenSettings}
            disabled={isSyncing}
            className="flex-1 flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-paper-sub text-left transition min-w-0"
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
                <div className="text-[10.5px] text-paper-muted truncate">{config.repo}</div>
              )}
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition shrink-0"
            title="设置"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
