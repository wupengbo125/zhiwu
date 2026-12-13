import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  Trash2,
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
  onDeleteNote: (path: string) => void;
  onMoveNote: (oldPath: string, targetFolder: string) => Promise<void>;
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

/* ==========================================================================
   iOS Native Swipeable Note Row (左滑露出「移动 / 删除」，桌面端悬停显示图标)
   ========================================================================== */
const SWIPE_WIDTH = 124;

interface SwipeableNoteRowProps {
  note: NoteRecord;
  title: string;
  preview?: string;
  depth?: number;
  isActive: boolean;
  isPinned: boolean;
  isSwipeOpen: boolean;
  statusDot: React.ReactNode;
  onSwipeOpen: (path: string | null) => void;
  onSelect: () => void;
  onRequestMove: () => void;
  onDelete: () => void;
}

const SwipeableNoteRow: React.FC<SwipeableNoteRowProps> = ({
  note,
  title,
  preview,
  depth = 0,
  isActive,
  isPinned,
  isSwipeOpen,
  statusDot,
  onSwipeOpen,
  onSelect,
  onRequestMove,
  onDelete,
}) => {
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number; base: number } | null>(null);
  const horizontalLockRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (!isSwipeOpen) setConfirmDelete(false);
  }, [isSwipeOpen]);

  const currentX = dragOffset !== null ? dragOffset : isSwipeOpen ? -SWIPE_WIDTH : 0;

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY, base: isSwipeOpen ? -SWIPE_WIDTH : 0 };
    horizontalLockRef.current = null;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;

    if (horizontalLockRef.current === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      horizontalLockRef.current = Math.abs(dx) > Math.abs(dy) * 1.15;
    }

    if (!horizontalLockRef.current) return;

    // Intercept horizontal swipe on this row so the outer drawer doesn't close by mistake
    e.stopPropagation();
    const raw = touchStartRef.current.base + dx;
    const clamped = Math.max(-SWIPE_WIDTH - 14, Math.min(0, raw));
    setDragOffset(clamped);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (horizontalLockRef.current && dragOffset !== null) {
      e.stopPropagation();
      if (dragOffset < -SWIPE_WIDTH * 0.42) {
        onSwipeOpen(note.path);
      } else {
        onSwipeOpen(null);
      }
    }
    touchStartRef.current = null;
    horizontalLockRef.current = null;
    setDragOffset(null);
  };

  const roundedClass = preview ? 'rounded-[18px]' : 'rounded-[16px]';

  return (
    <div
      className={`relative overflow-hidden ${roundedClass} select-none`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Revealed Right Swipe Actions (Mobile) */}
      <div
        className="md:hidden absolute inset-y-0 right-0 flex items-stretch"
        style={{ width: SWIPE_WIDTH }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSwipeOpen(null);
            onRequestMove();
          }}
          className="flex-1 bg-slate-500 text-white flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium active:opacity-85"
          aria-label="移动目录"
        >
          <FolderInput className="w-4 h-4" />
          <span>移动</span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!confirmDelete) {
              setConfirmDelete(true);
            } else {
              onSwipeOpen(null);
              onDelete();
            }
          }}
          className={`flex-1 text-white flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
            confirmDelete ? 'bg-red-700' : 'bg-red-500 active:bg-red-600'
          }`}
          aria-label="删除笔记"
        >
          <Trash2 className="w-4 h-4" />
          <span>{confirmDelete ? '确认' : '删除'}</span>
        </button>
      </div>

      {/* Foreground Sliding Row */}
      <div
        className={`group relative z-10 flex items-center justify-between gap-2 bg-paper-sidebar ${roundedClass} ${
          isActive
            ? '!bg-paper-sub text-paper-ink font-semibold'
            : 'text-paper-ink hover:bg-paper-sub active:bg-paper-sub'
        }`}
        style={{
          transform: `translate3d(${currentX}px, 0, 0)`,
          transition:
            dragOffset !== null ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <button
          type="button"
          onClick={() => {
            if (isSwipeOpen) {
              onSwipeOpen(null);
              return;
            }
            onSelect();
          }}
          className={`flex-1 min-w-0 text-left ${
            preview
              ? 'px-4 py-2.5'
              : 'flex items-center justify-between gap-2 pr-3 min-h-[42px] md:min-h-[38px]'
          }`}
          style={preview ? undefined : { paddingLeft: `${16 + depth * 14}px` }}
        >
          {preview ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-medium truncate">{title}</span>
                {statusDot}
              </div>
              <div className="text-xs text-paper-muted truncate mt-0.5">{preview}</div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? 'text-paper-ink' : 'text-paper-muted'
                  }`}
                  strokeWidth={1.75}
                />
                <span className="text-[14.5px] md:text-[13.5px] truncate">{title}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 md:group-hover:hidden">
                {isPinned && <Star className="w-3 h-3 text-paper-ink fill-current" />}
                {statusDot}
              </div>
            </>
          )}
        </button>

        {/* Desktop Hover Quick Actions (Move / Delete) */}
        <div className="hidden md:flex items-center gap-0.5 pr-2 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRequestMove();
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
              if (!confirmDelete) {
                setConfirmDelete(true);
                window.setTimeout(() => setConfirmDelete(false), 3000);
              } else {
                onDelete();
              }
            }}
            className={`h-7 rounded-full flex items-center justify-center transition ${
              confirmDelete
                ? 'px-2 bg-red-600 text-white text-[11px] font-semibold'
                : 'w-7 text-paper-muted hover:text-red-500 hover:bg-red-500/10'
            }`}
            title={confirmDelete ? '再次点击确认删除' : '删除笔记'}
          >
            {confirmDelete ? '确认' : <Trash2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==========================================================================
   iOS Native Bottom Sheet for Moving a Note to Another Folder
   ========================================================================== */
interface MoveNoteSheetProps {
  noteTitle: string;
  currentFolder: string;
  folders: string[];
  onSelectFolder: (folder: string) => void;
  onClose: () => void;
}

const MoveNoteSheet: React.FC<MoveNoteSheetProps> = ({
  noteTitle,
  currentFolder,
  folders,
  onSelectFolder,
  onClose,
}) => {
  const [newFolderName, setNewFolderName] = useState('');
  const [entered, setEntered] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const dismiss = () => {
    setIsDragging(false);
    setEntered(false);
    window.setTimeout(onClose, 200);
  };

  const pick = (folder: string) => {
    setEntered(false);
    window.setTimeout(() => {
      onClose();
      onSelectFolder(folder);
    }, 160);
  };

  const handleCreateAndMove = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolderName.trim().replace(/^\/+|\/+$/g, '');
    if (!cleaned) return;
    pick(cleaned);
  };

  const backdropOpacity = entered ? Math.max(0.04, 0.34 * (1 - dragY / 300)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4"
      style={{
        backgroundColor: `rgba(0, 0, 0, ${backdropOpacity})`,
        transition: isDragging ? 'none' : 'background-color 0.2s ease',
      }}
      onClick={dismiss}
    >
      <div
        data-spirit-modal="true"
        data-spirit-perch="card"
        className="w-full md:max-w-[380px] flex flex-col rounded-t-[28px] md:rounded-[28px] zhiwu-sheet overflow-hidden"
        style={{
          transform: entered ? `translateY(${dragY}px)` : 'translateY(100%)',
          transition: isDragging ? 'none' : 'transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="pt-2.5 pb-3 px-5 select-none touch-none"
          onTouchStart={(e) => {
            startYRef.current = e.touches[0].clientY;
            setIsDragging(true);
          }}
          onTouchMove={(e) => {
            if (startYRef.current === null) return;
            const dy = e.touches[0].clientY - startYRef.current;
            setDragY(dy > 0 ? dy : 0);
          }}
          onTouchEnd={() => {
            setIsDragging(false);
            if (dragY > 72) dismiss();
            else setDragY(0);
            startYRef.current = null;
          }}
        >
          <div
            className="mx-auto w-11 h-[5px] rounded-full mb-3"
            style={{ backgroundColor: 'rgba(120, 120, 128, 0.38)' }}
          />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[16px] font-semibold text-paper-ink">移动笔记</div>
              <div className="text-xs text-paper-muted truncate mt-0.5">{noteTitle}</div>
            </div>
            <button
              type="button"
              onClick={dismiss}
              className="w-8 h-8 rounded-full zhiwu-pill-float flex items-center justify-center text-paper-muted shrink-0"
              aria-label="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          className="px-4 space-y-3 overflow-y-auto max-h-[60dvh]"
          style={{ paddingBottom: 'max(22px, env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="rounded-[20px] bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
            {folders.map((folder) => {
              const isCurrent = folder === currentFolder;
              return (
                <button
                  key={folder}
                  type="button"
                  onClick={() => pick(folder)}
                  className="w-full flex items-center justify-between gap-3 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Folder className="w-[18px] h-[18px] text-paper-muted shrink-0" />
                    <span className="truncate font-medium">{folder}</span>
                  </div>
                  {isCurrent && <Check className="w-4 h-4 text-paper-accent shrink-0" />}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleCreateAndMove} className="flex items-center gap-2">
            <div className="relative flex-1 flex items-center">
              <FolderPlus className="w-4 h-4 absolute left-3.5 text-paper-muted pointer-events-none" />
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="或输入新目录名并移入..."
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-full bg-paper-surface border border-paper-border text-paper-ink placeholder:text-paper-muted focus:outline-none focus:border-paper-accent"
              />
            </div>
            <button
              type="submit"
              disabled={!newFolderName.trim()}
              className="btn-primary px-4 py-2.5 text-xs font-semibold disabled:opacity-40 shrink-0"
            >
              移入
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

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
  onDeleteNote,
  onMoveNote,
  onOpenCommandPalette,
  onSync,
  onOpenSettings,
  onCloseMobile,
}) => {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [tab, setTab] = useState<'all' | 'pinned'>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [addingFolder, setAddingFolder] = useState(false);
  const [folderInput, setFolderInput] = useState('');
  const [openSwipePath, setOpenSwipePath] = useState<string | null>(null);
  const [movingNote, setMovingNote] = useState<NoteRecord | null>(null);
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

  const allFolders = useMemo(() => {
    const set = new Set<string>(['one', ...customFolders]);
    for (const n of visibleNotes) {
      if (n.path.includes('/')) {
        set.add(n.path.split('/').slice(0, -1).join('/'));
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [customFolders, visibleNotes]);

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
    setOpenSwipePath(null);
    const isSelected = activeFolder === folderPath;
    if (isSelected) {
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
      onCreateFolder(cleaned);
      setCollapsed((prev) => ({ ...prev, [cleaned]: false }));
    }
    setFolderInput('');
    setAddingFolder(false);
  };

  const toggleSearch = () => {
    if (searchOpen) {
      setSearchOpen(false);
      setQuery('');
    } else {
      setSearchOpen(true);
      requestAnimationFrame(() => searchInputRef.current?.focus());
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
              <span className="text-[11px] text-paper-muted tabular-nums">{childCount}</span>
            </div>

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
                  className="text-[11.5px] text-paper-muted py-1.5"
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
    return (
      <SwipeableNoteRow
        key={note.path}
        note={note}
        title={node.name}
        depth={depth}
        isActive={activePath === note.path}
        isPinned={pinnedPaths.has(note.path)}
        isSwipeOpen={openSwipePath === note.path}
        statusDot={renderStatusDot(note)}
        onSwipeOpen={setOpenSwipePath}
        onSelect={() => onSelectNote(note.path)}
        onRequestMove={() => setMovingNote(note)}
        onDelete={() => onDeleteNote(note.path)}
      />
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
      {/* Airy Header */}
      <div className="flex items-center justify-between px-5 pt-4 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="font-semibold text-[20px] leading-tight tracking-tight text-paper-ink">
            纸坞
          </span>
        </div>

        <div className="zhiwu-pill-float rounded-full flex items-center p-1 gap-0.5">
          <button
            type="button"
            onClick={toggleSearch}
            className={`w-9 h-9 flex items-center justify-center rounded-full transition ${
              searchOpen
                ? 'bg-paper-sub text-paper-ink'
                : 'text-paper-ink hover:bg-paper-sub'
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
              className="md:hidden w-9 h-9 flex items-center justify-center rounded-full text-paper-ink hover:bg-paper-sub active:scale-95 transition"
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
              className="w-full pl-9 pr-10 py-2 text-[13px] rounded-full bg-paper-sub text-paper-ink placeholder:text-paper-muted focus:outline-none focus:bg-paper-surface focus:ring-1 focus:ring-paper-borderStrong transition"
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
        <div className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-full">
          <button
            type="button"
            onClick={() => {
              setTab('all');
              setOpenSwipePath(null);
            }}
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
            onClick={() => {
              setTab('pinned');
              setOpenSwipePath(null);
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

      {/* Scrollable Directory / Note List */}
      <div
        className="flex-1 overflow-y-auto px-3 pb-3 space-y-1"
        onScroll={() => {
          if (openSwipePath) setOpenSwipePath(null);
        }}
      >
        {searchResults ? (
          searchResults.length === 0 ? (
            <div className="text-center text-xs text-paper-muted py-12">没有找到匹配的笔记</div>
          ) : (
            searchResults.map((note) => (
              <SwipeableNoteRow
                key={note.path}
                note={note}
                title={getNoteDisplayTitle(note.path, note.content)}
                preview={getNotePreview(note.content)}
                isActive={activePath === note.path}
                isPinned={pinnedPaths.has(note.path)}
                isSwipeOpen={openSwipePath === note.path}
                statusDot={renderStatusDot(note)}
                onSwipeOpen={setOpenSwipePath}
                onSelect={() => onSelectNote(note.path)}
                onRequestMove={() => setMovingNote(note)}
                onDelete={() => onDeleteNote(note.path)}
              />
            ))
          )
        ) : tab === 'pinned' ? (
          pinnedNotes.length === 0 ? (
            <div className="text-center text-xs text-paper-muted py-12 px-4 leading-relaxed">
              还没有收藏笔记
            </div>
          ) : (
            pinnedNotes.map((note) => (
              <SwipeableNoteRow
                key={note.path}
                note={note}
                title={getNoteDisplayTitle(note.path, note.content)}
                preview={getNotePreview(note.content)}
                isActive={activePath === note.path}
                isPinned
                isSwipeOpen={openSwipePath === note.path}
                statusDot={renderStatusDot(note)}
                onSwipeOpen={setOpenSwipePath}
                onSelect={() => onSelectNote(note.path)}
                onRequestMove={() => setMovingNote(note)}
                onDelete={() => onDeleteNote(note.path)}
              />
            ))
          )
        ) : (
          <>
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
                className="w-full flex items-center gap-2.5 px-3.5 min-h-[42px] md:min-h-[38px] rounded-full text-[14px] md:text-[13.5px] text-paper-ink hover:bg-paper-sub active:bg-paper-sub transition-colors"
              >
                <Plus className="w-[18px] h-[18px] text-paper-ink" strokeWidth={1.8} />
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
            className="w-10 h-10 flex items-center justify-center rounded-full text-paper-ink hover:text-paper-ink hover:bg-paper-sub active:scale-95 transition shrink-0"
            title="设置"
            aria-label="设置"
          >
            <Settings className="w-[20px] h-[20px]" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Move-to-Folder Native Bottom Sheet */}
      {movingNote && (
        <MoveNoteSheet
          noteTitle={getNoteDisplayTitle(movingNote.path, movingNote.content)}
          currentFolder={
            movingNote.path.includes('/')
              ? movingNote.path.split('/').slice(0, -1).join('/')
              : 'one'
          }
          folders={allFolders}
          onSelectFolder={(folder) => {
            onMoveNote(movingNote.path, folder);
          }}
          onClose={() => setMovingNote(null)}
        />
      )}
    </aside>
  );
};
