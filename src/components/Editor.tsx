import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  ChevronLeft,
  Code,
  Columns,
  Edit3,
  Eye,
  Hash,
  ImagePlus,
  List,
  ListTree,
  MoreHorizontal,
  PanelLeft,
  RefreshCw,
  Star,
} from 'lucide-react';
import type { GitHubConfig, NoteRecord } from '../types';
import type { TypographyPrefs } from '../lib/themes';
import {
  estimateReadingMinutes,
  getNoteDisplayTitle,
  renderMarkdown,
  toggleMarkdownTask,
} from '../lib/markdown';
import { fetchRepoImageDataUrl, uploadBinaryToGitHub } from '../lib/github';
import { ActionSheet } from './ActionSheet';

export type EditorMode = 'read' | 'write' | 'split';

interface EditorProps {
  note: NoteRecord | null;
  mode: EditorMode;
  isPinned: boolean;
  isSyncing: boolean;
  showDesktopSidebar: boolean;
  showToc: boolean;
  typography: TypographyPrefs;
  githubConfig: GitHubConfig | null;
  onToggleDesktopSidebar: () => void;
  onToggleToc: () => void;
  onTogglePin: (path: string) => void;
  onChangeMode: (mode: EditorMode) => void;
  onChangeContent: (path: string, content: string) => void;
  onRenameNote: (oldPath: string, newPath: string) => Promise<void>;
  onDeleteNote: (path: string) => void;
  onResolveConflict: (path: string, strategy: 'keep-local' | 'use-remote' | 'save-both') => void;
  onBackToLibrary: () => void;
  onOpenSettings: () => void;
  onSync: () => void;
  onToast: (msg: string) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const Editor: React.FC<EditorProps> = ({
  note,
  mode,
  isPinned,
  isSyncing,
  showDesktopSidebar,
  showToc,
  typography,
  githubConfig,
  onToggleDesktopSidebar,
  onToggleToc,
  onTogglePin,
  onChangeMode,
  onChangeContent,
  onRenameNote,
  onDeleteNote,
  onResolveConflict,
  onBackToLibrary,
  onOpenSettings,
  onSync,
  onToast,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const [isRenaming, setIsRenaming] = useState(false);
  const [draftPath, setDraftPath] = useState('');
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [scrolledHeader, setScrolledHeader] = useState(false);

  useEffect(() => {
    setIsRenaming(false);
    setActionSheetOpen(false);
    setScrolledHeader(false);
  }, [note?.path]);

  // Show compact title in mobile top bar only after scrolling past the article heading
  useEffect(() => {
    const onScroll = () => {
      setScrolledHeader(window.scrollY > 56);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [note?.path, mode]);

  const renderedHtml = useMemo(
    () => (note ? renderMarkdown(note.content) : ''),
    [note?.content]
  );

  // Resolve relative images from private GitHub repos using user token
  useEffect(() => {
    const container = previewRef.current;
    if (!container || !githubConfig) return;
    const imgs = Array.from(container.querySelectorAll('img'));
    for (const img of imgs) {
      const rawSrc = img.getAttribute('src') || '';
      if (!rawSrc || /^https?:|^data:|^blob:/i.test(rawSrc)) continue;
      fetchRepoImageDataUrl(githubConfig, rawSrc).then((dataUrl) => {
        if (dataUrl) img.src = dataUrl;
      });
    }
  }, [renderedHtml, githubConfig, mode]);

  const wordCount = useMemo(() => {
    if (!note) return 0;
    return note.content.replace(/\s+/g, '').length;
  }, [note?.content]);

  const readingMinutes = useMemo(
    () => (note ? estimateReadingMinutes(note.content) : 1),
    [note?.content]
  );

  // Mobile left-edge swipe right to return to library
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (window.innerWidth >= 768) return;
    const touch = e.touches[0];
    if (touch && touch.clientX <= 44) {
      swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
    } else {
      swipeStartRef.current = null;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current) return;
    const touch = e.changedTouches[0];
    if (touch) {
      const dx = touch.clientX - swipeStartRef.current.x;
      const dy = touch.clientY - swipeStartRef.current.y;
      if (dx >= 72 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        onBackToLibrary();
      }
    }
    swipeStartRef.current = null;
  };

  const insertSnippet = (before: string, after = '', placeholder = '') => {
    const el = textareaRef.current;
    if (!el || !note) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = note.content.slice(start, end) || placeholder;
    const next =
      note.content.slice(0, start) + before + selected + after + note.content.slice(end);
    onChangeContent(note.path, next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      const cursorEnd = cursorStart + selected.length;
      el.setSelectionRange(cursorStart, cursorEnd);
    });
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!note) return;
    const el = e.currentTarget;

    if (e.key === 'Tab') {
      e.preventDefault();
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = note.content.slice(0, start) + '  ' + note.content.slice(end);
      onChangeContent(note.path, next);
      requestAnimationFrame(() => el.setSelectionRange(start + 2, start + 2));
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      const start = el.selectionStart;
      const lineStart = note.content.lastIndexOf('\n', start - 1) + 1;
      const lineBeforeCursor = note.content.slice(lineStart, start);

      const emptyListMatch = lineBeforeCursor.match(/^(\s*)(?:[-*+]\s+\[[ xX]\]|[-*+]|\d+\.)\s*$/);
      if (emptyListMatch) {
        e.preventDefault();
        const next = note.content.slice(0, lineStart) + note.content.slice(start);
        onChangeContent(note.path, next);
        requestAnimationFrame(() => el.setSelectionRange(lineStart, lineStart));
        return;
      }

      const taskMatch = lineBeforeCursor.match(/^(\s*)([-*+])\s+\[[ xX]\]\s+/);
      if (taskMatch) {
        e.preventDefault();
        const prefix = `\n${taskMatch[1]}${taskMatch[2]} [ ] `;
        const next = note.content.slice(0, start) + prefix + note.content.slice(el.selectionEnd);
        onChangeContent(note.path, next);
        requestAnimationFrame(() =>
          el.setSelectionRange(start + prefix.length, start + prefix.length)
        );
        return;
      }

      const bulletMatch = lineBeforeCursor.match(/^(\s*)([-*+])\s+/);
      if (bulletMatch) {
        e.preventDefault();
        const prefix = `\n${bulletMatch[1]}${bulletMatch[2]} `;
        const next = note.content.slice(0, start) + prefix + note.content.slice(el.selectionEnd);
        onChangeContent(note.path, next);
        requestAnimationFrame(() =>
          el.setSelectionRange(start + prefix.length, start + prefix.length)
        );
        return;
      }

      const orderedMatch = lineBeforeCursor.match(/^(\s*)(\d+)\.\s+/);
      if (orderedMatch) {
        e.preventDefault();
        const nextNum = Number(orderedMatch[2]) + 1;
        const prefix = `\n${orderedMatch[1]}${nextNum}. `;
        const next = note.content.slice(0, start) + prefix + note.content.slice(el.selectionEnd);
        onChangeContent(note.path, next);
        requestAnimationFrame(() =>
          el.setSelectionRange(start + prefix.length, start + prefix.length)
        );
        return;
      }
    }
  };

  const handleImageFile = async (file: File) => {
    if (!note) return;
    if (!githubConfig || !navigator.onLine) {
      onToast('请先在「我的 → GitHub 同步」连接仓库后再传图');
      return;
    }
    setUploadingImage(true);
    try {
      const base64 = await fileToBase64(file);
      const ext =
        (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
        now.getDate()
      ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(
        now.getMinutes()
      ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
      const assetPath = `assets/img-${stamp}.${ext}`;
      await uploadBinaryToGitHub(githubConfig, assetPath, base64);
      insertSnippet(`![](${assetPath})\n`);
      onToast('图片已存进仓库');
    } catch (err) {
      onToast(err instanceof Error ? `图片上传失败：${err.message}` : '图片上传失败');
    } finally {
      setUploadingImage(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        handleImageFile(file);
      }
    }
  };

  const handlePreviewClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!note) return;
    const target = e.target as HTMLElement;

    if (target.tagName === 'INPUT' && target.classList.contains('zhiwu-task-checkbox')) {
      const idx = Number(target.getAttribute('data-task-index'));
      if (!Number.isNaN(idx)) {
        const updated = toggleMarkdownTask(note.content, idx);
        onChangeContent(note.path, updated);
      }
      return;
    }

    if (target.getAttribute('data-copy-code') === '1') {
      const wrap = target.closest('.zhiwu-code-wrap');
      const code = wrap?.querySelector('code')?.textContent || '';
      if (code) {
        try {
          await navigator.clipboard.writeText(code);
          target.textContent = '已复制';
          window.setTimeout(() => {
            target.textContent = '复制';
          }, 1500);
        } catch {
          onToast('复制失败');
        }
      }
    }
  };

  const handleCopyMarkdown = async () => {
    if (!note) return;
    try {
      await navigator.clipboard.writeText(note.content);
      onToast('已复制全文 Markdown');
    } catch {
      onToast('复制失败');
    }
  };

  const handleDownloadMarkdown = () => {
    if (!note) return;
    const blob = new Blob([note.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${getNoteDisplayTitle(note.path)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const startRename = () => {
    if (!note) return;
    setDraftPath(note.path.replace(/\.md$/i, ''));
    setIsRenaming(true);
  };

  const commitRename = async () => {
    if (!note) return;
    const cleaned = draftPath.trim().replace(/^\/+|\/+$/g, '');
    setIsRenaming(false);
    if (!cleaned) return;
    const finalPath = /\.(md|markdown|txt)$/i.test(cleaned) ? cleaned : `${cleaned}.md`;
    if (finalPath !== note.path) {
      await onRenameNote(note.path, finalPath);
    }
  };

  const fontClass = typography.fontFamily === 'serif' ? 'font-serif' : 'font-sans';
  const sizeClass =
    typography.fontSize === 'sm'
      ? 'prose-sm'
      : typography.fontSize === 'lg'
        ? 'prose-lg'
        : 'prose-md';
  const widthClass = typography.contentWidth === 'wide' ? 'max-w-5xl' : 'max-w-[680px]';
  const editorTextSize =
    typography.fontSize === 'sm'
      ? 'text-[15px]'
      : typography.fontSize === 'lg'
        ? 'text-[18px]'
        : 'text-[16.5px]';

  const syncBadgeLabel = !githubConfig
    ? '本地保存'
    : isSyncing
      ? '同步中'
      : note?.status === 'dirty' || note?.status === 'local-only'
        ? '待同步'
        : '已同步';

  if (!note) {
    return (
      <div className="flex-1 flex flex-col min-h-[100dvh] md:h-full min-w-0">
        <div className="flex-1 flex flex-col items-center justify-center text-paper-muted text-sm px-6 text-center gap-3">
          <img
            src="/icons/icon-192.png?v=4"
            alt="纸坞"
            className="w-14 h-14 rounded-2xl opacity-90 shadow-md"
          />
          <p>选择一篇笔记，或新建一页开始写</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex-1 flex flex-col min-h-[100dvh] md:h-full min-w-0"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* ====================================================================
          MOBILE LAYER-2 TOP BAR (100% Solid Opaque — Zero Duplicate Title)
          Title fades in only after scrolling past article H1 (or while renaming)
          ==================================================================== */}
      <header
        className={`md:hidden fixed top-0 left-0 right-0 z-40 zhiwu-mobile-header transition-colors ${
          scrolledHeader || isRenaming ? '' : '!border-b-transparent'
        }`}
      >
        <div className="px-3 pb-2 flex items-center justify-between gap-2 min-h-[44px]">
          <button
            type="button"
            onClick={onBackToLibrary}
            className="h-10 pl-1 pr-2 -ml-1 flex items-center gap-0.5 rounded-xl text-paper-accent active:bg-paper-sub shrink-0"
            aria-label="返回目录"
          >
            <ChevronLeft className="w-5 h-5" />
            <span className="text-[14.5px] font-medium">目录</span>
          </button>

          <div className="flex-1 min-w-0 flex items-center justify-center">
            {isRenaming ? (
              <div className="flex items-center gap-1 w-full">
                <input
                  type="text"
                  autoFocus
                  value={draftPath}
                  onChange={(e) => setDraftPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') setIsRenaming(false);
                  }}
                  onBlur={commitRename}
                  placeholder="文件夹/笔记标题"
                  className="w-full px-2.5 py-1.5 text-sm rounded-xl bg-paper-surface border border-paper-accent focus:outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={commitRename}
                  className="btn-primary w-8 h-8 flex items-center justify-center shrink-0"
                >
                  <Check className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={startRename}
                className={`min-w-0 truncate py-1 px-1 flex items-center gap-1 transition-opacity duration-200 ${
                  scrolledHeader || mode === 'write'
                    ? 'opacity-100'
                    : 'opacity-0 pointer-events-none'
                }`}
              >
                <span className="text-[14px] font-semibold truncate text-paper-ink">
                  {getNoteDisplayTitle(note.path)}
                </span>
                {isPinned && <Star className="w-3 h-3 text-paper-accent fill-current shrink-0" />}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {mode === 'write' ? (
              <button
                type="button"
                onClick={() => onChangeMode('read')}
                className="btn-primary h-8 px-3.5 text-xs font-semibold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>完成</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onChangeMode('write')}
                className="h-8 px-3 rounded-full bg-paper-sub/90 text-paper-ink text-xs font-semibold flex items-center gap-1 active:opacity-80"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>编辑</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setActionSheetOpen(true)}
              className="w-9 h-9 -mr-1 flex items-center justify-center rounded-full text-paper-muted active:bg-paper-sub"
              aria-label="更多操作"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* ====================================================================
          DESKTOP TOP BAR (Minimal, border-light)
          ==================================================================== */}
      <header className="hidden md:flex items-center justify-between gap-3 px-6 h-[50px] shrink-0 bg-paper-bg">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggleDesktopSidebar}
            className={`w-8 h-8 flex items-center justify-center rounded-lg transition shrink-0 ${
              showDesktopSidebar
                ? 'text-paper-muted hover:text-paper-ink hover:bg-paper-sub'
                : 'text-paper-accent bg-paper-accentSoft'
            }`}
            title={showDesktopSidebar ? '收起侧栏' : '展开侧栏'}
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          {isRenaming ? (
            <div className="flex items-center gap-1.5 flex-1 max-w-md">
              <input
                type="text"
                autoFocus
                value={draftPath}
                onChange={(e) => setDraftPath(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') setIsRenaming(false);
                }}
                onBlur={commitRename}
                placeholder="支持路径：文件夹/标题"
                className="w-full px-2.5 py-1 text-sm rounded-lg bg-paper-surface border border-paper-accent focus:outline-none"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={commitRename}
                className="btn-primary p-1.5 shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={startRename}
              className="text-left min-w-0 truncate group flex items-center gap-1.5 px-1"
              title="点击修改标题或移动文件夹"
            >
              {note.path.includes('/') && (
                <span className="text-xs text-paper-muted truncate">
                  {note.path.split('/').slice(0, -1).join(' / ')} /
                </span>
              )}
              <span className="text-[13.5px] font-semibold truncate text-paper-ink/90 group-hover:text-paper-accent transition-colors">
                {getNoteDisplayTitle(note.path)}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div data-spirit-perch="bar" className="flex items-center rounded-lg bg-paper-sub/85 p-0.5">
            <button
              type="button"
              onClick={() => onChangeMode('read')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                mode === 'read'
                  ? 'bg-paper-surface text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>阅读</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('write')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                mode === 'write'
                  ? 'bg-paper-surface text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>编辑</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('split')}
              className={`hidden lg:flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                mode === 'split'
                  ? 'bg-paper-surface text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Columns className="w-3.5 h-3.5" />
              <span>分屏</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onTogglePin(note.path)}
            className={`w-8 h-8 flex items-center justify-center rounded-lg transition ${
              isPinned
                ? 'text-paper-accent bg-paper-accentSoft'
                : 'text-paper-muted hover:text-paper-ink hover:bg-paper-sub'
            }`}
            title={isPinned ? '取消收藏' : '收藏置顶'}
          >
            <Star className={`w-4 h-4 ${isPinned ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onToggleToc}
            className={`w-8 h-8 flex items-center justify-center rounded-lg transition ${
              showToc
                ? 'text-paper-accent bg-paper-accentSoft'
                : 'text-paper-muted hover:text-paper-ink hover:bg-paper-sub'
            }`}
            title="文档大纲"
          >
            <ListTree className="w-4 h-4" />
          </button>

          {githubConfig && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition"
              title="同步到 GitHub (⌘/Ctrl + S)"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-paper-accent' : ''}`} />
            </button>
          )}

          <button
            type="button"
            onClick={() => setActionSheetOpen(true)}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition"
            title="更多操作"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Conflict Resolution Banner */}
      {note.status === 'conflict' && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs mt-[calc(env(safe-area-inset-top,0px)+54px)] md:mt-0">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>这篇笔记在另一台设备也被改过，两边内容都已保留：</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'keep-local')}
              className="btn-primary px-2.5 py-1 font-medium"
            >
              保留当前
            </button>
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'use-remote')}
              className="btn-ghost px-2.5 py-1 font-medium"
            >
              采用云端
            </button>
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'save-both')}
              className="btn-ghost px-2.5 py-1 font-medium"
            >
              保留两份
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          MAIN PAPER WORKSPACE
          ==================================================================== */}
      <div className="flex-1 flex flex-col md:flex-row md:min-h-0 md:overflow-hidden">
        {/* WRITE PANE */}
        {(mode === 'write' || mode === 'split') && (
          <div
            className={`flex-1 flex flex-col min-h-[100dvh] md:min-h-0 ${
              mode === 'split' ? 'border-r border-paper-border' : ''
            }`}
          >
            <textarea
              ref={textareaRef}
              value={note.content}
              onChange={(e) => onChangeContent(note.path, e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              onPaste={handlePaste}
              placeholder="开始记录..."
              spellCheck={false}
              className={`flex-1 w-full resize-none bg-transparent text-paper-ink px-6 md:px-14 pt-[calc(env(safe-area-inset-top,0px)+66px)] md:pt-8 pb-24 md:pb-12 leading-[1.9] focus:outline-none ${widthClass} mx-auto ${fontClass} ${editorTextSize}`}
            />

            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageFile(file);
                e.target.value = '';
              }}
            />

            {/* Minimal Markdown Helper Bar (Spirit Perch when editing) */}
            <div
              data-spirit-perch="toolbar"
              className="fixed bottom-0 left-0 right-0 z-30 md:static flex items-center justify-between gap-2 px-3 md:px-6 py-2 border-t border-paper-border shrink-0"
              style={{
                backgroundColor: 'var(--paper-bg-solid)',
                paddingBottom: 'max(8px, env(safe-area-inset-bottom, 0px))',
              }}
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => insertSnippet('## ', '', '标题')}
                  className="h-9 md:h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs font-medium text-paper-muted hover:text-paper-ink hover:bg-paper-sub active:bg-paper-sub"
                  title="标题 (#)"
                >
                  <Hash className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">标题</span>
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('- ', '', '列表项')}
                  className="h-9 md:h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs font-medium text-paper-muted hover:text-paper-ink hover:bg-paper-sub active:bg-paper-sub"
                  title="列表 (-)"
                >
                  <List className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">列表</span>
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('- [ ] ', '', '待办事项')}
                  className="h-9 md:h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs font-medium text-paper-muted hover:text-paper-ink hover:bg-paper-sub active:bg-paper-sub"
                  title="待办 (- [ ])"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>待办</span>
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('```\n', '\n```', '代码')}
                  className="h-9 md:h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs font-medium text-paper-muted hover:text-paper-ink hover:bg-paper-sub active:bg-paper-sub"
                  title="代码块"
                >
                  <Code className="w-3.5 h-3.5" />
                  <span>代码</span>
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={uploadingImage}
                  className="h-9 md:h-8 px-2.5 rounded-lg flex items-center gap-1 text-xs font-medium text-paper-muted hover:text-paper-ink hover:bg-paper-sub active:bg-paper-sub disabled:opacity-40"
                  title="插入图片"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>图片</span>
                </button>
              </div>
              <span className="hidden sm:inline text-[11px] text-paper-muted shrink-0 tabular-nums">
                {uploadingImage ? '图片上传中...' : `${wordCount} 字 · ${syncBadgeLabel}`}
              </span>
            </div>
          </div>
        )}

        {/* READ / PREVIEW PANE (Pure paper first — metadata tucked quietly at the bottom) */}
        {(mode === 'read' || mode === 'split') && (
          <div
            ref={previewRef}
            className="flex-1 md:overflow-y-auto px-6 md:px-14 pt-[calc(env(safe-area-inset-top,0px)+66px)] md:pt-8 pb-[calc(56px+env(safe-area-inset-bottom,0px))] md:pb-20"
            onDoubleClick={() => {
              if (mode === 'read') onChangeMode('write');
            }}
          >
            <div className={`${widthClass} mx-auto`}>
              <article
                onClick={handlePreviewClick}
                className={`prose-zhiwu ${sizeClass} ${fontClass}`}
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />

              <footer data-spirit-perch="card" className="mt-14 pt-5 border-t border-paper-border/70 flex items-center justify-between text-[11.5px] text-paper-muted/75 tabular-nums">
                <span>
                  {wordCount} 字 · 约 {readingMinutes} 分钟
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      syncBadgeLabel === '已同步'
                        ? 'bg-emerald-500'
                        : syncBadgeLabel === '待同步'
                          ? 'bg-paper-accent'
                          : 'bg-paper-muted'
                    }`}
                  />
                  {syncBadgeLabel}
                </span>
              </footer>
            </div>
          </div>
        )}
      </div>

      {/* Action Sheet */}
      {actionSheetOpen && (
        <ActionSheet
          title={getNoteDisplayTitle(note.path)}
          isPinned={isPinned}
          hasGitHubConfig={!!githubConfig}
          isSyncing={isSyncing}
          onTogglePin={() => onTogglePin(note.path)}
          onStartRename={startRename}
          onSync={onSync}
          onCopyMarkdown={handleCopyMarkdown}
          onDownloadMarkdown={handleDownloadMarkdown}
          onOpenSettings={onOpenSettings}
          onDelete={() => onDeleteNote(note.path)}
          onClose={() => setActionSheetOpen(false)}
        />
      )}
    </div>
  );
};
