import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  FilePlus,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { FolderTreeNode, GitHubConfig, NoteRecord } from '../types';
import { getNoteDisplayTitle, getNotePreview } from '../lib/markdown';
import { BottomSheet } from './ui/BottomSheet';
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
  isSyncing: boolean;
  syncStatusText: string;
  lastSyncedAt?: number;
  isOnline: boolean;
  onSelectNote: (path: string) => void;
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
  onSync: () => void;
  onOpenSettings: () => void;
}

function buildTree(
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
      // 1. Pinned folders always come first
      const aPinned = pinnedSet.has(a.path);
      const bPinned = pinnedSet.has(b.path);
      if (aPinned !== bPinned) return aPinned ? -1 : 1;

      // 2. Explicit order from .zhiwu.json
      const aIdx = orderIndex.get(a.path);
      const bIdx = orderIndex.get(b.path);
      if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
      if (aIdx !== undefined) return -1;
      if (bIdx !== undefined) return 1;

      // 3. Fallback alphabetical zh-CN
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
  folderOrder,
  pinnedFolders,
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
  onDeleteFolder,
  onTogglePinFolder,
  onReorderFolder,
  onTogglePinNote,
  onDeleteNote,
  onMoveNote,
  onOpenCommandPalette,
  onSync,
  onOpenSettings,
}) => {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'pinned'>('all');
  // Persist folder collapse/expand state so reopening the drawer never resets folders!
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => loadCollapsedState());
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [desktopConfirmId, setDesktopConfirmId] = useState<string | null>(null);
  const [movingNote, setMovingNote] = useState<NoteRecord | null>(null);

  // Folder `···` BottomSheet state
  const [menuFolder, setMenuFolder] = useState<{
    node: FolderTreeNode;
    siblingPaths: string[];
  } | null>(null);
  const [subFolderMode, setSubFolderMode] = useState<'none' | 'child' | 'root'>('none');
  const [subFolderInput, setSubFolderInput] = useState('');
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState(false);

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
    () => buildTree(visibleNotes, customFolders, folderOrder, pinnedFolders),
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

  const toggleFolder = (folderPath: string) => {
    setOpenSwipeId(null);
    onSelectFolder(folderPath);
    setCollapsed((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }));
  };

  const openFolderMenu = (node: FolderTreeNode, siblingPaths: string[]) => {
    setOpenSwipeId(null);
    setSubFolderMode('none');
    setSubFolderInput('');
    setConfirmDeleteFolder(false);
    setMenuFolder({ node, siblingPaths });
  };

  const closeFolderMenu = () => {
    setMenuFolder(null);
    setSubFolderMode('none');
    setSubFolderInput('');
    setConfirmDeleteFolder(false);
  };

  const submitSubFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = subFolderInput.trim().replace(/^\/+|\/+$/g, '');
    if (!cleaned || !menuFolder) return;
    const fullPath =
      subFolderMode === 'child' ? `${menuFolder.node.path}/${cleaned}` : cleaned;
    onCreateFolder(fullPath);
    if (subFolderMode === 'child') {
      setCollapsed((prev) => ({ ...prev, [menuFolder.node.path]: false, [fullPath]: false }));
    } else {
      setCollapsed((prev) => ({ ...prev, [fullPath]: false }));
    }
    closeFolderMenu();
  };

  const triggerDesktopDelete = (id: string, fn: () => void) => {
    if (desktopConfirmId !== id) {
      setDesktopConfirmId(id);
      window.setTimeout(() => {
        setDesktopConfirmId((cur) => (cur === id ? null : cur));
      }, 3000);
    } else {
      setDesktopConfirmId(null);
      fn();
    }
  };

  const renderStatusDot = (note: NoteRecord) => {
    if (note.status === 'conflict') {
      return <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" title="有冲突待处理" />;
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
      const isCollapsed = !!collapsed[node.path];
      const isSelectedFolder = activeFolder === node.path;
      const isPinnedFolder = pinnedFolderSet.has(node.path);
      const childCount = node.children?.length ?? 0;
      const canDeleteFolder = node.path !== 'one';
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
                  openFolderMenu(node, siblingFolderPaths);
                }}
                className="w-8 h-8 flex items-center justify-center rounded-full text-paper-muted hover:text-paper-ink hover:bg-paper-surface active:scale-95 transition shrink-0"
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
            <FileText
              className={`w-3.5 h-3.5 shrink-0 ${
                isActive ? 'text-paper-ink' : 'text-paper-muted'
              }`}
              strokeWidth={1.75}
            />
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

  // Compute live sibling position for the open folder menu
  const menuFolderIdx = menuFolder
    ? menuFolder.siblingPaths.indexOf(menuFolder.node.path)
    : -1;
  const menuFolderPinned = menuFolder ? pinnedFolderSet.has(menuFolder.node.path) : false;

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
          {visibleNotes.length} 篇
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
            placeholder="搜索笔记..."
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
            className={`py-1.5 rounded-full text-[12.5px] transition-all ${
              tab === 'all'
                ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                : 'text-paper-muted hover:text-paper-ink font-medium'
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

      {/* Scrollable Directory / Note List (No redundant '+ 新建目录' button — managed via folder '···') */}
      <div
        className="flex-1 overflow-y-auto px-3 pb-3 space-y-0.5"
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
                      <span className="text-[14px] font-medium truncate">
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
            className="flex-1 flex items-center gap-3 px-2 py-1.5 rounded-full hover:bg-paper-sub text-left transition min-w-0"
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
            className="w-10 h-10 flex items-center justify-center rounded-full text-paper-ink hover:bg-paper-sub active:scale-95 transition shrink-0"
            title="设置"
            aria-label="设置"
          >
            <Settings className="w-[20px] h-[20px]" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Folder '···' Action BottomSheet (Create Note / Subfolder / Root Folder / Pin / Up / Down / Delete) */}
      {menuFolder && (
        <BottomSheet
          title={menuFolder.node.name}
          subtitle={menuFolder.node.path.includes('/') ? menuFolder.node.path : undefined}
          desktopMaxWidth="md:max-w-[360px]"
          onClose={closeFolderMenu}
        >
          <div className="space-y-3">
            {/* Inline input when creating a subfolder or root folder */}
            {subFolderMode !== 'none' ? (
              <form
                onSubmit={submitSubFolder}
                className="rounded-[20px] bg-paper-surface border border-paper-border p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-paper-ink">新建目录</span>
                  <div className="inline-flex bg-paper-sub p-0.5 rounded-full text-[11.5px]">
                    <button
                      type="button"
                      onClick={() => setSubFolderMode('child')}
                      className={`px-2.5 py-0.5 rounded-full transition ${
                        subFolderMode === 'child'
                          ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                          : 'text-paper-muted'
                      }`}
                    >
                      子目录
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubFolderMode('root')}
                      className={`px-2.5 py-0.5 rounded-full transition ${
                        subFolderMode === 'root'
                          ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                          : 'text-paper-muted'
                      }`}
                    >
                      根目录
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  autoFocus
                  value={subFolderInput}
                  onChange={(e) => setSubFolderInput(e.target.value)}
                  placeholder="输入目录名称..."
                  className="w-full px-3.5 py-2.5 text-[14.5px] rounded-xl bg-paper-sub border border-paper-borderStrong text-paper-ink focus:outline-none"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSubFolderMode('none');
                      setSubFolderInput('');
                    }}
                    className="px-3.5 py-2 rounded-full text-[13px] font-medium text-paper-muted hover:bg-paper-sub transition"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={!subFolderInput.trim()}
                    className="btn-primary px-4 py-2 text-[13px] font-semibold disabled:opacity-40"
                  >
                    创建
                  </button>
                </div>
              </form>
            ) : (
              <>
                {/* Group 1: Creation actions */}
                <div className="rounded-[20px] bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
                  <button
                    type="button"
                    onClick={() => {
                      const folderPath = menuFolder.node.path;
                      closeFolderMenu();
                      onSelectFolder(folderPath);
                      setCollapsed((prev) => ({ ...prev, [folderPath]: false }));
                      onCreateNote(folderPath);
                    }}
                    className="w-full flex items-center gap-3 px-4 min-h-[48px] text-[14.5px] font-medium text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
                  >
                    <FilePlus className="w-[18px] h-[18px] text-paper-muted shrink-0" />
                    <span>新建笔记</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSubFolderMode('child');
                      setSubFolderInput('');
                    }}
                    className="w-full flex items-center gap-3 px-4 min-h-[48px] text-[14.5px] font-medium text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
                  >
                    <FolderPlus className="w-[18px] h-[18px] text-paper-muted shrink-0" />
                    <span>新建目录</span>
                  </button>
                </div>

                {/* Group 2: Ordering & Pin (synced to GitHub .zhiwu.json) */}
                <div className="rounded-[20px] bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
                  <button
                    type="button"
                    onClick={() => {
                      const path = menuFolder.node.path;
                      closeFolderMenu();
                      onTogglePinFolder(path);
                    }}
                    className="w-full flex items-center gap-3 px-4 min-h-[48px] text-[14.5px] font-medium text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
                  >
                    {menuFolderPinned ? (
                      <>
                        <PinOff className="w-[18px] h-[18px] text-paper-accent shrink-0" />
                        <span>取消置顶</span>
                      </>
                    ) : (
                      <>
                        <Pin className="w-[18px] h-[18px] text-paper-muted shrink-0" />
                        <span>置顶</span>
                      </>
                    )}
                  </button>

                  <div className="grid grid-cols-2 divide-x divide-paper-border">
                    <button
                      type="button"
                      disabled={menuFolderIdx <= 0}
                      onClick={() => {
                        const { node, siblingPaths } = menuFolder;
                        onReorderFolder(node.path, 'up', siblingPaths);
                        closeFolderMenu();
                      }}
                      className="flex items-center justify-center gap-2 min-h-[48px] text-[14.5px] font-medium text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition disabled:opacity-35 disabled:pointer-events-none"
                    >
                      <ArrowUp className="w-4 h-4 text-paper-muted" />
                      <span>上移</span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        menuFolderIdx < 0 || menuFolderIdx >= menuFolder.siblingPaths.length - 1
                      }
                      onClick={() => {
                        const { node, siblingPaths } = menuFolder;
                        onReorderFolder(node.path, 'down', siblingPaths);
                        closeFolderMenu();
                      }}
                      className="flex items-center justify-center gap-2 min-h-[48px] text-[14.5px] font-medium text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition disabled:opacity-35 disabled:pointer-events-none"
                    >
                      <ArrowDown className="w-4 h-4 text-paper-muted" />
                      <span>下移</span>
                    </button>
                  </div>
                </div>

                {/* Group 3: Delete folder (non-default only) */}
                {menuFolder.node.path !== 'one' && (
                  <div className="rounded-[20px] bg-paper-surface border border-paper-border overflow-hidden">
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
                      className={`w-full flex items-center justify-center gap-2 min-h-[48px] text-[14.5px] font-semibold transition ${
                        confirmDeleteFolder
                          ? 'bg-red-600 text-white'
                          : 'text-red-500 hover:bg-red-500/10 active:bg-red-500/15'
                      }`}
                    >
                      <Trash2 className="w-[17px] h-[17px]" />
                      <span>
                        {confirmDeleteFolder
                          ? '再次点击确认删除（笔记自动移至 one）'
                          : '删除目录'}
                      </span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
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
          <div className="rounded-[20px] bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
            {orderedFolders.map((folder) => {
              const currentFolder = movingNote.path.includes('/')
                ? movingNote.path.split('/').slice(0, -1).join('/')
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
            })}
          </div>
        </BottomSheet>
      )}
    </aside>
  );
};
