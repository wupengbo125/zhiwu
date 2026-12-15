import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Cloud,
  CloudOff,
  Code2,
  FileCode,
  FilePlus,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { FolderTreeNode, GitHubConfig, NoteRecord } from '../types';
import { getNoteDisplayTitle, getNotePreview, isCodeFile, parseNoteFrontmatter } from '../lib/markdown';
import { extractSearchSnippets, splitLineForHighlight } from '../lib/search';
import { buildFolderTree } from '../lib/workspace';
import { BottomSheet } from './ui/BottomSheet';
import { SpringPopover, type PopoverAnchor } from './ui/SpringPopover';
import { SwipeRow, type SwipeAction } from './ui/SwipeRow';

const COLLAPSED_STORAGE_KEY = 'zhiwu_collapsed_folders_v1';

function loadCollapsedState(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(COLLAPSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

interface SidebarProps {
  notes: NoteRecord[];
  customFolders: string[];
  folderOrder: string[];
  pinnedFolders: string[];
  activePath: string | null;
  activeFolder: string | null;
  pinnedPaths: Set<string>;
  config: GitHubConfig | null;
  repos: GitHubConfig[];
  activeRepoId: string | null;
  isSyncing: boolean;
  syncStatusText: string;
  lastSyncedAt?: number;
  isOnline: boolean;
  onSelectNote: (path: string, highlightQuery?: string) => void;
  onSelectFolder: (folder: string | null) => void;
  onCreateNote: (folderPrefix?: string) => void;
  onCreateFolder: (folderName: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onTogglePinFolder: (folderPath: string) => void;
  onReorderFolder: (folderPath: string, direction: 'up' | 'down', siblingPaths: string[]) => void;
  onTogglePinNote: (path: string) => void;
  onDeleteNote: (path: string) => void;
  onMoveNote: (oldPath: string, targetFolder: string) => Promise<void>;
  onOpenCommandPalette: () => void;
  onSelectRepo: (repoId: string) => void;
  onOpenRepoSettings: () => void;
  onResolveSyncIssue: (path: string, action: 'force-push' | 'use-remote' | 'discard-local') => void;
  onSync: () => void;
  onOpenSettings: () => void;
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
  folderOrder,
  pinnedFolders,
  activePath,
  activeFolder,
  pinnedPaths,
  config,
  repos,
  activeRepoId,
  isSyncing,
  syncStatusText,
  lastSyncedAt,
  isOnline,
  onSelectNote,
  onSelectFolder,
  onCreateNote,
  onCreateFolder,
  onDeleteFolder,
  onTogglePinFolder,
  onReorderFolder,
  onTogglePinNote,
  onDeleteNote,
  onMoveNote,
  onOpenCommandPalette,
  onSelectRepo,
  onOpenRepoSettings,
  onResolveSyncIssue,
  onSync,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'pinned'>('all');
  // Persist folder collapse/expand state so reopening the drawer never resets folders!
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => loadCollapsedState());
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [desktopConfirmId, setDesktopConfirmId] = useState<string | null>(null);
  const desktopConfirmTimerRef = useRef<number | null>(null);
  const [movingNote, setMovingNote] = useState<NoteRecord | null>(null);

  // Folder `···` Q-bouncy Popover state
  const [menuFolder, setMenuFolder] = useState<{
    node: FolderTreeNode;
    siblingPaths: string[];
    anchor: PopoverAnchor;
  } | null>(null);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState(false);
  const [repoMenuAnchor, setRepoMenuAnchor] = useState<PopoverAnchor | null>(null);
  const [issuesSheetOpen, setIssuesSheetOpen] = useState(false);

  // Full-width BottomSheet for typing new subfolder/root folder name
  const [creatingFolderParent, setCreatingFolderParent] = useState<FolderTreeNode | null>(null);
  const [subFolderMode, setSubFolderMode] = useState<'child' | 'root'>('child');
  const [subFolderInput, setSubFolderInput] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(collapsed));
    } catch {
      // ignore storage quota errors
    }
  }, [collapsed]);

  const pinnedFolderSet = useMemo(() => new Set(pinnedFolders), [pinnedFolders]);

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

  const tree = useMemo(
    () => buildFolderTree(visibleNotes, customFolders, folderOrder, pinnedFolders),
    [visibleNotes, customFolders, folderOrder, pinnedFolders]
  );

  // Flatten folders in tree order (with depth) for the Move-to-Folder sheet
  const orderedFolders = useMemo(() => {
    const out: { path: string; name: string; depth: number }[] = [];
    const walk = (nodes: FolderTreeNode[], depth: number) => {
      for (const n of nodes) {
        if (n.type === 'folder') {
          out.push({ path: n.path, name: n.name, depth });
          if (n.children) walk(n.children, depth + 1);
        }
      }
    };
    walk(tree, 0);
    return out;
  }, [tree]);

  const pendingCount = useMemo(
    () =>
      notes.filter(
        (n) => n.status === 'dirty' || n.status === 'local-only' || n.status === 'deleted'
      ).length,
    [notes]
  );

  const issueNotes = useMemo(
    () => notes.filter((n) => n.status === 'conflict' || !!n.syncError),
    [notes]
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return visibleNotes
      .filter(
        (n) =>
          n.path.toLowerCase().includes(q) ||
          parseNoteFrontmatter(n.content).body.toLowerCase().includes(q)
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [query, visibleNotes]);

  const collapseKey = (folderPath: string) => `${activeRepoId || 'default'}::${folderPath}`;

  const toggleFolder = (folderPath: string) => {
    setOpenSwipeId(null);
    onSelectFolder(folderPath);
    const key = collapseKey(folderPath);
    setCollapsed((prev) => {
      const curCollapsed = prev[key] !== false;
      return { ...prev, [key]: !curCollapsed };
    });
  };

  const openFolderMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    node: FolderTreeNode,
    siblingPaths: string[]
  ) => {
    setOpenSwipeId(null);
    setConfirmDeleteFolder(false);
    const rect = e.currentTarget.getBoundingClientRect();
    setMenuFolder({
      node,
      siblingPaths,
      anchor: {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
      },
    });
  };

  const closeFolderMenu = () => {
    setMenuFolder(null);
    setConfirmDeleteFolder(false);
  };

  const submitSubFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = subFolderInput.trim().replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
    if (!cleaned || !creatingFolderParent) return;
    const fullPath =
      subFolderMode === 'child' ? `${creatingFolderParent.path}/${cleaned}` : cleaned;
    onCreateFolder(fullPath);
    if (subFolderMode === 'child') {
      setCollapsed((prev) => ({
        ...prev,
        [collapseKey(creatingFolderParent.path)]: false,
        [collapseKey(fullPath)]: false,
      }));
    } else {
      setCollapsed((prev) => ({ ...prev, [collapseKey(fullPath)]: false }));
    }
    setCreatingFolderParent(null);
    setSubFolderInput('');
  };

  useEffect(() => {
    return () => {
      if (desktopConfirmTimerRef.current !== null) {
        window.clearTimeout(desktopConfirmTimerRef.current);
        desktopConfirmTimerRef.current = null;
      }
    };
  }, []);

  const triggerDesktopDelete = (id: string, fn: () => void) => {
    if (desktopConfirmTimerRef.current !== null) {
      window.clearTimeout(desktopConfirmTimerRef.current);
      desktopConfirmTimerRef.current = null;
    }
    if (desktopConfirmId !== id) {
      setDesktopConfirmId(id);
      desktopConfirmTimerRef.current = window.setTimeout(() => {
        desktopConfirmTimerRef.current = null;
        setDesktopConfirmId((cur) => (cur === id ? null : cur));
      }, 3000);
    } else {
      setDesktopConfirmId(null);
      fn();
    }
  };

  const renderStatusDot = (note: NoteRecord) => {
    if (note.syncError || note.status === 'conflict') {
      return (
        <span
          className="w-2 h-2 rounded-full bg-red-500 shrink-0"
          title={note.syncError ? `同步失败：${note.syncError}` : '同步冲突待处理'}
        />
      );
    }
    if (note.status === 'dirty' || note.status === 'local-only') {
      return <span className="w-1.5 h-1.5 rounded-full bg-paper-ink shrink-0" title="待同步" />;
    }
    return null;
  };

  // Note left-swipe: 3 Q-bouncy buttons (收藏 / 移动到 / 删除)
  const makeNoteActions = (note: NoteRecord): SwipeAction[] => {
    const isPinned = pinnedPaths.has(note.path);
    return [
      {
        key: 'pin',
        label: isPinned ? '取消收藏' : '收藏',
        icon: <Star className={`w-[15px] h-[15px] ${isPinned ? 'fill-current' : ''}`} strokeWidth={2.1} />,
        tone: 'blue',
        onAction: () => onTogglePinNote(note.path),
      },
      {
        key: 'move',
        label: '移动到',
        icon: <FolderInput className="w-[15px] h-[15px]" strokeWidth={2.1} />,
        tone: 'amber',
        onAction: () => setMovingNote(note),
      },
      {
        key: 'delete',
        label: '删除',
        confirmLabel: '确认',
        icon: <Trash2 className="w-[15px] h-[15px]" strokeWidth={2.1} />,
        tone: 'red',
        onAction: () => onDeleteNote(note.path),
      },
    ];
  };

  const renderNoteDesktopActions = (note: NoteRecord) => {
    const id = `note:${note.path}`;
    const confirming = desktopConfirmId === id;
    const isPinned = pinnedPaths.has(note.path);
    return (
      <div className="hidden md:flex items-center gap-0.5 pr-2 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePinNote(note.path);
          }}
          className={`w-7 h-7 rounded-full flex items-center justify-center transition ${
            isPinned
              ? 'text-paper-accent bg-paper-accentSoft'
              : 'text-paper-muted hover:text-paper-ink hover:bg-paper-surface'
          }`}
          title={isPinned ? '取消收藏' : '收藏'}
        >
          <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMovingNote(note);
          }}
          className="w-7 h-7 rounded-full flex items-center justify-center text-paper-muted hover:text-paper-ink hover:bg-paper-surface transition"
          title="移动到其他目录"
        >
          <FolderInput className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerDesktopDelete(id, () => onDeleteNote(note.path));
          }}
          className={`h-7 rounded-full flex items-center justify-center transition ${
            confirming
              ? 'px-2 bg-red-600 text-white text-[11px] font-semibold'
              : 'w-7 text-paper-muted hover:text-red-500 hover:bg-red-500/10'
          }`}
          title={confirming ? '再次点击确认删除' : '删除笔记'}
        >
          {confirming ? '确认' : <Trash2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    );
  };

  const renderNode = (node: FolderTreeNode, depth = 0, siblingFolderPaths: string[] = []) => {
    if (node.type === 'folder') {
      const isCollapsed = collapsed[collapseKey(node.path)] !== false;
      const isSelectedFolder = activeFolder === node.path;
      const isPinnedFolder = pinnedFolderSet.has(node.path);
      const childCount = node.children?.length ?? 0;
      const canDeleteFolder = config?.repoMode === 'code' || node.path !== 'one';
      const folderId = `folder:${node.path}`;
      const childFolderPaths = (node.children ?? [])
        .filter((c) => c.type === 'folder')
        .map((c) => c.path);

      // Folder left-swipe keeps industry-standard delete for non-default folders
      const folderActions: SwipeAction[] = canDeleteFolder
        ? [
            {
              key: 'delete-folder',
              label: '删目录',
              confirmLabel: '确认',
              icon: <Trash2 className="w-[15px] h-[15px]" strokeWidth={2.1} />,
              tone: 'red',
              onAction: () => onDeleteFolder(node.path),
            },
          ]
        : [];

      return (
        <div key={node.path}>
          <SwipeRow
            id={folderId}
            isOpen={openSwipeId === folderId}
            onOpenChange={setOpenSwipeId}
            actions={folderActions}
            roundedClass="rounded-[16px]"
          >
            <div
              className={`flex items-center justify-between pr-1.5 min-h-[44px] md:min-h-[38px] rounded-[16px] cursor-pointer select-none text-[14px] md:text-[13.5px] transition-colors ${
                isSelectedFolder
                  ? 'bg-paper-sub text-paper-ink font-semibold'
                  : 'hover:bg-paper-sub text-paper-ink font-medium'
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
                {isPinnedFolder && (
                  <Pin className="w-3 h-3 shrink-0 text-paper-accent rotate-45" strokeWidth={2.2} />
                )}
                <span className="text-[11px] text-paper-muted tabular-nums">{childCount}</span>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openFolderMenu(e, node, siblingFolderPaths);
                }}
                className="w-11 h-11 md:w-8 md:h-8 -mr-1.5 md:mr-0 flex items-center justify-center rounded-full text-paper-muted hover:text-paper-ink hover:bg-paper-surface active:scale-95 transition shrink-0"
                title={`管理「${node.name}」目录`}
                aria-label={`管理 ${node.name} 目录`}
              >
                <MoreHorizontal className="w-[17px] h-[17px]" strokeWidth={1.9} />
              </button>
            </div>
          </SwipeRow>

          {!isCollapsed && (
            <div className="space-y-0.5 mt-0.5">
              {node.children && node.children.length > 0 ? (
                node.children.map((child) => renderNode(child, depth + 1, childFolderPaths))
              ) : (
                <div
                  className="text-[11.5px] text-paper-muted py-1.5"
                  style={{ paddingLeft: `${36 + depth * 14}px` }}
                >
                  空目录 · 点右侧「···」新建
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
    const noteId = `note:${note.path}`;

    return (
      <SwipeRow
        key={note.path}
        id={noteId}
        isOpen={openSwipeId === noteId}
        onOpenChange={setOpenSwipeId}
        actions={makeNoteActions(note)}
        desktopActions={renderNoteDesktopActions(note)}
        roundedClass="rounded-[16px]"
      >
        <button
          type="button"
          onClick={() => onSelectNote(note.path)}
          className={`w-full text-left flex items-center justify-between gap-2 pr-3 min-h-[46px] md:min-h-[38px] rounded-[16px] text-[14.5px] md:text-[13.5px] transition-colors ${
            isActive
              ? 'bg-paper-sub text-paper-ink font-semibold'
              : 'text-paper-ink hover:bg-paper-sub active:bg-paper-sub'
          }`}
          style={{ paddingLeft: `${16 + depth * 14}px` }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {isCodeFile(note.path) ? (
              <FileCode
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-paper-ink' : 'text-paper-muted'
                }`}
                strokeWidth={1.75}
              />
            ) : (
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  isActive ? 'text-paper-ink' : 'text-paper-muted'
                }`}
                strokeWidth={1.75}
              />
            )}
            <span className="truncate">{node.name}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 md:group-hover:hidden">
            {isPinned && <Star className="w-3 h-3 text-paper-ink fill-current" />}
            {renderStatusDot(note)}
          </div>
        </button>
      </SwipeRow>
    );
  };

  const rootFolderPaths = useMemo(
    () => tree.filter((n) => n.type === 'folder').map((n) => n.path),
    [tree]
  );

  const menuFolderPinned = menuFolder ? pinnedFolderSet.has(menuFolder.node.path) : false;
  const menuSiblingPaths = menuFolder
    ? menuFolder.siblingPaths.filter((p) => pinnedFolderSet.has(p) === menuFolderPinned)
    : [];
  const menuFolderIdx = menuFolder
    ? menuSiblingPaths.indexOf(menuFolder.node.path)
    : -1;

  return (
    <aside
      className="flex flex-col h-full bg-paper-sidebar md:border-r border-paper-border"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Clean Minimal Brand Header */}
      <div className="px-5 pt-4 pb-2.5 flex items-baseline justify-between">
        <span className="font-semibold text-[21px] leading-tight tracking-tight text-paper-ink">
          纸坞
        </span>
        <span className="text-[11.5px] text-paper-muted tabular-nums">
          {visibleNotes.length} {config?.repoMode === 'code' ? '个文件' : '篇'}
        </span>
      </div>

      {/* Permanent Instant Search Input */}
      <div className="px-4 pb-3">
        <div className="relative flex items-center" data-spirit-perch="bar">
          <Search className="w-3.5 h-3.5 absolute left-3.5 text-paper-muted pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={config?.repoMode === 'code' ? '搜索文件名或代码...' : '搜索笔记...'}
            className="w-full pl-9 pr-10 py-2 text-[13.5px] rounded-full bg-paper-sub text-paper-ink placeholder:text-paper-muted focus:outline-none focus:bg-paper-surface focus:ring-1 focus:ring-paper-borderStrong transition"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-3 text-paper-muted hover:text-paper-ink"
              aria-label="清空搜索"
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

      {/* Airy Pill Tabs: 目录 / 收藏 */}
      <div className="px-4 pb-3">
        <div className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-full">
          <button
            type="button"
            onClick={() => {
              setTab('all');
              setOpenSwipeId(null);
            }}
            className={`py-1.5 rounded-full text-[12.5px] border-[0.5px] transition-colors ${
              tab === 'all'
                ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                : 'border-transparent text-paper-muted hover:text-paper-ink font-medium'
            }`}
          >
            目录
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('pinned');
              setOpenSwipeId(null);
            }}
            className={`py-1.5 rounded-full text-[12.5px] border-[0.5px] transition-colors flex items-center justify-center gap-1 ${
              tab === 'pinned'
                ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                : 'border-transparent text-paper-muted hover:text-paper-ink font-medium'
            }`}
          >
            <Star className="w-3 h-3" />
            <span>收藏 ({pinnedNotes.length})</span>
          </button>
        </div>
      </div>

      {/* Scrollable Directory / Note List (No redundant '+ 新建目录' button — managed via folder '···') */}
      <div
        className="flex-1 overflow-y-auto overscroll-y-contain px-3 pb-3 space-y-0.5"
        onScroll={() => {
          if (openSwipeId) setOpenSwipeId(null);
        }}
      >
        {searchResults ? (
          searchResults.length === 0 ? (
            <div className="text-center text-xs text-paper-muted py-12">没有找到匹配的笔记</div>
          ) : (
            searchResults.map((note) => {
              const id = `search:${note.path}`;
              const trimmedQuery = query.trim();
              const titleText = getNoteDisplayTitle(note.path, note.content);
              const titleSegments = splitLineForHighlight(titleText, trimmedQuery, 0).segments;
              const hit = extractSearchSnippets(note.content, trimmedQuery, 2, 20);
              return (
                <SwipeRow
                  key={note.path}
                  id={id}
                  isOpen={openSwipeId === id}
                  onOpenChange={setOpenSwipeId}
                  actions={makeNoteActions(note)}
                  desktopActions={renderNoteDesktopActions(note)}
                  roundedClass="rounded-[18px]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectNote(note.path, trimmedQuery)}
                    className={`w-full text-left px-4 py-2.5 rounded-[18px] transition-colors ${
                      activePath === note.path ? 'bg-paper-sub font-semibold' : 'hover:bg-paper-sub'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-medium truncate">
                        {titleSegments.map((seg, idx) =>
                          seg.matchIndex !== null ? (
                            <mark key={idx} className="zhiwu-find-hit">
                              {seg.text}
                            </mark>
                          ) : (
                            <React.Fragment key={idx}>{seg.text}</React.Fragment>
                          )
                        )}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {hit.totalMatches > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-paper-sub text-[10.5px] font-medium text-paper-muted tabular-nums">
                            {hit.totalMatches}
                          </span>
                        )}
                        {renderStatusDot(note)}
                      </div>
                    </div>
                    {hit.snippets.length > 0 ? (
                      <div className="mt-1 space-y-0.5">
                        {hit.snippets.map((snip, idx) => (
                          <div
                            key={`${snip.line}-${idx}`}
                            className="text-[12px] text-paper-muted truncate leading-snug"
                          >
                            <span className="font-mono text-[10.5px] opacity-65 mr-1.5 tabular-nums">
                              L{snip.line}
                            </span>
                            <span>{snip.before}</span>
                            <mark className="zhiwu-find-hit">{snip.match}</mark>
                            <span>{snip.after}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-paper-muted truncate mt-0.5">
                        {getNotePreview(note.content)}
                      </div>
                    )}
                  </button>
                </SwipeRow>
              );
            })
          )
        ) : tab === 'pinned' ? (
          pinnedNotes.length === 0 ? (
            <div className="text-center text-xs text-paper-muted py-12 px-4 leading-relaxed">
              还没有收藏笔记，左滑任意笔记即可收藏
            </div>
          ) : (
            pinnedNotes.map((note) => {
              const id = `pin:${note.path}`;
              return (
                <SwipeRow
                  key={note.path}
                  id={id}
                  isOpen={openSwipeId === id}
                  onOpenChange={setOpenSwipeId}
                  actions={makeNoteActions(note)}
                  desktopActions={renderNoteDesktopActions(note)}
                  roundedClass="rounded-[18px]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectNote(note.path)}
                    className={`w-full text-left px-4 py-2.5 rounded-[18px] transition-colors ${
                      activePath === note.path ? 'bg-paper-sub font-semibold' : 'hover:bg-paper-sub'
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
                </SwipeRow>
              );
            })
          )
        ) : (
          <div className="space-y-0.5">
            {tree.map((node) => renderNode(node, 0, rootFolderPaths))}
          </div>
        )}
      </div>

      {/* Airy Footer Sync Row + Bottom-Right Settings Gear */}
      <div data-spirit-perch="dock" className="px-3.5 py-3 space-y-2 bg-paper-sidebar">
        {issueNotes.length > 0 && (
          <button
            type="button"
            onClick={() => setIssuesSheetOpen(true)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-red-500/12 border border-red-500/25 text-xs text-red-600 dark:text-red-400 hover:bg-red-500/18 active:scale-[0.99] transition text-left"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="font-medium truncate">
                {issueNotes.length} 篇同步异常 / 冲突，点击查看处理
              </span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        )}
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={config ? onSync : onOpenRepoSettings}
              disabled={isSyncing}
              title={config ? '立即同步' : '连接 GitHub'}
              aria-label={config ? '立即同步' : '连接 GitHub'}
              className="w-9 h-9 rounded-full bg-paper-surface border-[0.5px] border-paper-border flex items-center justify-center shrink-0 hover:bg-paper-sub active:scale-95 transition disabled:opacity-60"
            >
              {!isOnline ? (
                <CloudOff className="w-4 h-4 text-paper-muted" />
              ) : isSyncing ? (
                <RefreshCw className="w-4 h-4 text-paper-ink animate-spin" />
              ) : (
                <Cloud className="w-4 h-4 text-paper-ink" />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                if (repos.length === 0) {
                  onOpenRepoSettings();
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                setRepoMenuAnchor({
                  top: rect.top,
                  bottom: rect.bottom,
                  left: rect.left,
                  right: rect.right,
                });
              }}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-2xl hover:bg-paper-sub active:bg-paper-sub text-left transition"
              title="切换 GitHub 仓库"
            >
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
              <div className="flex items-center gap-1 text-[11.5px] text-paper-muted mt-0.5 min-w-0">
                <span className="truncate">
                  {config ? (config.label || config.repo.split('/').pop() || config.repo) : '本地离线存储'}
                </span>
                {repos.length > 0 && (
                  <ChevronsUpDown className="w-3 h-3 shrink-0 opacity-70" />
                )}
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className="w-10 h-10 flex items-center justify-center rounded-full text-paper-ink hover:bg-paper-sub active:scale-95 transition shrink-0"
            title="设置"
            aria-label="设置"
          >
            <Settings className="w-[20px] h-[20px]" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Folder '···' Q-bouncy Floating Popover (Anchored directly to the '···' button!) */}
      <SpringPopover
        open={!!menuFolder}
        anchor={menuFolder?.anchor ?? null}
        width={216}
        onClose={closeFolderMenu}
      >
        {menuFolder && (
          <div className="py-2 text-[15px] font-medium text-paper-ink select-none">
            <button
              type="button"
              onClick={() => {
                const folderPath = menuFolder.node.path;
                closeFolderMenu();
                onSelectFolder(folderPath);
                setCollapsed((prev) => ({ ...prev, [collapseKey(folderPath)]: false }));
                onCreateNote(folderPath);
              }}
              className="w-full flex items-center gap-3 px-4 h-[44px] hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left"
            >
              <FilePlus className="w-[17px] h-[17px] text-paper-muted shrink-0" strokeWidth={1.85} />
              <span>新建笔记</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const targetNode = menuFolder.node;
                closeFolderMenu();
                setSubFolderMode('child');
                setSubFolderInput('');
                setCreatingFolderParent(targetNode);
              }}
              className="w-full flex items-center gap-3 px-4 h-[44px] hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left"
            >
              <FolderPlus className="w-[17px] h-[17px] text-paper-muted shrink-0" strokeWidth={1.85} />
              <span>新建目录</span>
            </button>

            <div className="my-1.5 mx-4 h-px bg-paper-border" />

            <button
              type="button"
              onClick={() => {
                const path = menuFolder.node.path;
                closeFolderMenu();
                onTogglePinFolder(path);
              }}
              className="w-full flex items-center gap-3 px-4 h-[44px] hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left"
            >
              {menuFolderPinned ? (
                <>
                  <PinOff className="w-[17px] h-[17px] text-paper-accent shrink-0" strokeWidth={1.85} />
                  <span>取消置顶</span>
                </>
              ) : (
                <>
                  <Pin className="w-[17px] h-[17px] text-paper-muted shrink-0" strokeWidth={1.85} />
                  <span>置顶</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={menuFolderIdx <= 0}
              onClick={() => {
                const { node } = menuFolder;
                closeFolderMenu();
                onReorderFolder(node.path, 'up', menuSiblingPaths);
              }}
              className="w-full flex items-center gap-3 px-4 h-[44px] hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left disabled:opacity-35 disabled:pointer-events-none"
            >
              <ArrowUp className="w-[17px] h-[17px] text-paper-muted shrink-0" strokeWidth={1.85} />
              <span>上移</span>
            </button>

            <button
              type="button"
              disabled={
                menuFolderIdx < 0 || menuFolderIdx >= menuSiblingPaths.length - 1
              }
              onClick={() => {
                const { node } = menuFolder;
                closeFolderMenu();
                onReorderFolder(node.path, 'down', menuSiblingPaths);
              }}
              className="w-full flex items-center gap-3 px-4 h-[44px] hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left disabled:opacity-35 disabled:pointer-events-none"
            >
              <ArrowDown className="w-[17px] h-[17px] text-paper-muted shrink-0" strokeWidth={1.85} />
              <span>下移</span>
            </button>

            {(config?.repoMode === 'code' || menuFolder.node.path !== 'one') && (
              <>
                <div className="my-1.5 mx-4 h-px bg-paper-border" />
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmDeleteFolder) {
                      setConfirmDeleteFolder(true);
                    } else {
                      const path = menuFolder.node.path;
                      closeFolderMenu();
                      onDeleteFolder(path);
                    }
                  }}
                  className={`w-full flex items-center gap-3 px-4 h-[44px] transition text-left ${
                    confirmDeleteFolder
                      ? 'bg-red-500/12 text-red-600 font-semibold'
                      : 'text-red-500 hover:bg-red-500/10 active:bg-red-500/15'
                  }`}
                >
                  <Trash2 className="w-[17px] h-[17px] shrink-0" strokeWidth={1.85} />
                  <span>{confirmDeleteFolder ? '再次点击确认删除' : '删除目录'}</span>
                </button>
              </>
            )}
          </div>
        )}
      </SpringPopover>

      {/* Liquid Glass Repo Switcher Popover (Anchored to top header repo pill) */}
      <SpringPopover
        open={!!repoMenuAnchor}
        anchor={repoMenuAnchor}
        width={236}
        onClose={() => setRepoMenuAnchor(null)}
      >
        <div className="py-2 text-[14.5px] font-medium text-paper-ink select-none">
          {repos.map((r) => {
            const id = r.id || r.repo;
            const active = id === activeRepoId;
            const name = r.label || r.repo.split('/').pop() || r.repo;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setRepoMenuAnchor(null);
                  if (!active) onSelectRepo(id);
                }}
                className="w-full flex items-center justify-between gap-2.5 px-4 py-2.5 hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {r.repoMode === 'code' ? (
                    <Code2 className="w-4 h-4 text-paper-muted shrink-0" strokeWidth={1.85} />
                  ) : (
                    <FileText className="w-4 h-4 text-paper-muted shrink-0" strokeWidth={1.85} />
                  )}
                  <div className="min-w-0">
                    <div className="truncate leading-tight font-medium">{name}</div>
                    <div className="text-[11px] text-paper-muted truncate mt-0.5">{r.repo}</div>
                  </div>
                </div>
                {active && <Check className="w-4 h-4 text-emerald-500 shrink-0" strokeWidth={2.4} />}
              </button>
            );
          })}
          <div className="my-1.5 mx-4 h-px bg-paper-border" />
          <button
            type="button"
            onClick={() => {
              setRepoMenuAnchor(null);
              onOpenRepoSettings();
            }}
            className="w-full flex items-center gap-2.5 px-4 h-[42px] text-[13.5px] text-paper-muted hover:text-paper-ink hover:bg-black/[0.045] active:bg-black/[0.085] transition text-left"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={1.85} />
            <span>管理 / 添加仓库</span>
          </button>
        </div>
      </SpringPopover>

      {/* Full-width BottomSheet for creating a new subfolder / root folder */}
      {creatingFolderParent && (
        <BottomSheet
          title="新建目录"
          subtitle={
            subFolderMode === 'child'
              ? `位置：${creatingFolderParent.path}/`
              : '位置：根目录'
          }
          desktopMaxWidth="md:max-w-[360px]"
          onClose={() => {
            setCreatingFolderParent(null);
            setSubFolderInput('');
          }}
        >
          <form onSubmit={submitSubFolder} className="space-y-3">
            <div className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-full text-[13px]">
              <button
                type="button"
                onClick={() => setSubFolderMode('child')}
                className={`py-1.5 rounded-full border-[0.5px] transition-colors ${
                  subFolderMode === 'child'
                    ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                    : 'border-transparent text-paper-muted'
                }`}
              >
                子目录
              </button>
              <button
                type="button"
                onClick={() => setSubFolderMode('root')}
                className={`py-1.5 rounded-full border-[0.5px] transition-colors ${
                  subFolderMode === 'root'
                    ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                    : 'border-transparent text-paper-muted'
                }`}
              >
                根目录
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={subFolderInput}
              onChange={(e) => setSubFolderInput(e.target.value)}
              placeholder="输入目录名称..."
              className="w-full px-4 py-3 text-[15px] rounded-2xl bg-paper-surface border-[0.5px] border-paper-borderStrong text-paper-ink focus:outline-none"
            />
            <button
              type="submit"
              disabled={!subFolderInput.trim()}
              className="w-full btn-primary py-3 text-[14.5px] font-semibold disabled:opacity-40"
            >
              创建
            </button>
          </form>
        </BottomSheet>
      )}

      {/* Pure Move-to-Folder Native BottomSheet (Existing Folders Only, Indented Hierarchy) */}
      {movingNote && (
        <BottomSheet
          title="移动到目录"
          subtitle={getNoteDisplayTitle(movingNote.path, movingNote.content)}
          desktopMaxWidth="md:max-w-[360px]"
          onClose={() => setMovingNote(null)}
        >
          <div className="rounded-[20px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden divide-y divide-paper-border">
            {orderedFolders.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-paper-muted">暂无可选目录</div>
            ) : (
              orderedFolders.map((folder) => {
                const currentFolder = movingNote.path.includes('/')
                  ? movingNote.path.split('/').slice(0, -1).join('/')
                  : config?.repoMode === 'code'
                    ? ''
                    : 'one';
                const isCurrent = folder.path === currentFolder;
                return (
                  <button
                    key={folder.path}
                    type="button"
                    onClick={() => {
                      const target = movingNote.path;
                      setMovingNote(null);
                      onMoveNote(target, folder.path);
                    }}
                    style={{ paddingLeft: `${16 + folder.depth * 18}px` }}
                    className="w-full flex items-center justify-between gap-3 pr-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Folder className="w-[18px] h-[18px] text-paper-muted shrink-0" />
                      <span className="truncate font-medium">{folder.name}</span>
                    </div>
                    {isCurrent && <Check className="w-4 h-4 text-paper-accent shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </BottomSheet>
      )}
      {/* Actionable Sync Issues & Conflict Recovery Sheet */}
      {issuesSheetOpen && (
        <BottomSheet
          title={`同步异常处理（${issueNotes.length}）`}
          subtitle="选择单篇处理方式，不会影响其他正常笔记同步"
          desktopMaxWidth="md:max-w-[440px]"
          onClose={() => setIssuesSheetOpen(false)}
        >
          <div className="space-y-2.5 pb-2">
            {issueNotes.length === 0 ? (
              <div className="py-8 text-center text-xs text-paper-muted">
                当前所有笔记都已恢复正常
              </div>
            ) : (
              issueNotes.map((n) => (
                <div
                  key={n.path}
                  className="rounded-[20px] bg-paper-surface border-[0.5px] border-paper-border p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-red-500 shrink-0" />
                        <span className="text-[13.5px] font-semibold text-paper-ink truncate">
                          {getNoteDisplayTitle(n.path, n.content)}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-paper-muted truncate mt-0.5">
                        {n.path}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-red-500/12 text-red-600 dark:text-red-400 text-[10.5px] font-medium shrink-0">
                      {n.status === 'conflict'
                        ? '多端冲突'
                        : n.status === 'deleted'
                          ? '删除受阻'
                          : '上传失败'}
                    </span>
                  </div>

                  <div className="text-[11.5px] text-paper-muted leading-relaxed bg-paper-sub/70 rounded-xl px-2.5 py-1.5 break-all">
                    {n.syncError || '本地与云端内容不一致，请选择保留哪一侧版本'}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {n.status !== 'deleted' && (
                      <button
                        type="button"
                        onClick={() => {
                          setIssuesSheetOpen(false);
                          onSelectNote(n.path);
                        }}
                        className="px-2.5 py-1.5 rounded-full bg-paper-sub text-paper-ink text-[11.5px] font-medium hover:bg-paper-border transition"
                      >
                        打开查看
                      </button>
                    )}
                    {n.status !== 'deleted' && (
                      <button
                        type="button"
                        onClick={() => {
                          onResolveSyncIssue(n.path, 'force-push');
                          if (issueNotes.length <= 1) setIssuesSheetOpen(false);
                        }}
                        className="btn-primary px-2.5 py-1.5 text-[11.5px] font-medium"
                      >
                        覆盖云端
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onResolveSyncIssue(n.path, 'use-remote');
                        if (issueNotes.length <= 1) setIssuesSheetOpen(false);
                      }}
                      className="px-2.5 py-1.5 rounded-full bg-paper-sub text-paper-ink text-[11.5px] font-medium hover:bg-paper-border transition"
                    >
                      以云端为准
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onResolveSyncIssue(n.path, 'discard-local');
                        if (issueNotes.length <= 1) setIssuesSheetOpen(false);
                      }}
                      className="px-2.5 py-1.5 rounded-full bg-red-500/12 text-red-600 dark:text-red-400 text-[11.5px] font-medium hover:bg-red-500/20 transition"
                    >
                      清除本地残留
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </BottomSheet>
      )}
    </aside>
  );
};
