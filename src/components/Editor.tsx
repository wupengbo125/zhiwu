import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bold,
  Check,
  CheckSquare,
  Code,
  Columns,
  Edit3,
  Eye,
  Heading2,
  Highlighter,
  ImagePlus,
  List,
  ListTree,
  Menu,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Quote,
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
  onCreateNote: () => void;
  onRenameNote: (oldPath: string, newPath: string) => Promise<void>;
  onDeleteNote: (path: string) => void;
  onResolveConflict: (path: string, strategy: 'keep-local' | 'use-remote' | 'save-both') => void;
  onOpenMobileMenu: () => void;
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
  onCreateNote,
  onRenameNote,
  onDeleteNote,
  onResolveConflict,
  onOpenMobileMenu,
  onOpenSettings,
  onSync,
  onToast,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [isRenaming, setIsRenaming] = useState(false);
  const [draftPath, setDraftPath] = useState('');
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  useEffect(() => {
    setIsRenaming(false);
    setActionSheetOpen(false);
  }, [note?.path]);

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
        requestAnimationFrame(() => el.setSelectionRange(start + prefix.length, start + prefix.length));
        return;
      }

      const bulletMatch = lineBeforeCursor.match(/^(\s*)([-*+])\s+/);
      if (bulletMatch) {
        e.preventDefault();
        const prefix = `\n${bulletMatch[1]}${bulletMatch[2]} `;
        const next = note.content.slice(0, start) + prefix + note.content.slice(el.selectionEnd);
        onChangeContent(note.path, next);
        requestAnimationFrame(() => el.setSelectionRange(start + prefix.length, start + prefix.length));
        return;
      }

      const orderedMatch = lineBeforeCursor.match(/^(\s*)(\d+)\.\s+/);
      if (orderedMatch) {
        e.preventDefault();
        const nextNum = Number(orderedMatch[2]) + 1;
        const prefix = `\n${orderedMatch[1]}${nextNum}. `;
        const next = note.content.slice(0, start) + prefix + note.content.slice(el.selectionEnd);
        onChangeContent(note.path, next);
        requestAnimationFrame(() => el.setSelectionRange(start + prefix.length, start + prefix.length));
        return;
      }
    }
  };

  const handleImageFile = async (file: File) => {
    if (!note) return;
    if (!githubConfig || !navigator.onLine) {
      onToast('请先连接 GitHub 仓库再上传图片');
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
      onToast('图片已存进你的 GitHub 仓库');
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
  const widthClass = typography.contentWidth === 'wide' ? 'max-w-5xl' : 'max-w-[700px]';
  const editorTextSize =
    typography.fontSize === 'sm'
      ? 'text-[15px]'
      : typography.fontSize === 'lg'
        ? 'text-[18px]'
        : 'text-[16.5px]';

  const syncBadgeLabel = !githubConfig
    ? '本地笔记'
    : isSyncing
      ? '同步中'
      : note?.status === 'dirty' || note?.status === 'local-only'
        ? '待同步'
        : '已同步';

  if (!note) {
    return (
      <div className="flex-1 flex flex-col min-h-[100dvh] md:h-full min-w-0">
        <header className="md:hidden fixed top-0 left-0 right-0 z-40 zhiwu-mobile-header">
          <div className="px-4 pb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenMobileMenu}
                className="w-10 h-10 -ml-2 flex items-center justify-center rounded-xl text-paper-ink active:bg-paper-sub"
                aria-label="打开目录"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="font-bold text-sm tracking-wide">纸坞</span>
            </div>
            <button
              type="button"
              onClick={onCreateNote}
              className="btn-primary h-9 px-3.5 text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新建</span>
            </button>
          </div>
        </header>
        <div className="flex-1 flex flex-col items-center justify-center text-paper-muted text-sm px-6 text-center gap-3">
          <img src="/icons/icon-192.png?v=3" alt="纸坞" className="w-14 h-14 rounded-2xl opacity-90 shadow-md" />
          <p>选择一篇笔记，或写下崭新的一页</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-[100dvh] md:h-full min-w-0">
      {/* ====================================================================
          MOBILE FIXED SOLID TOP BAR (100% Opaque — Zero Duplicate Actions!)
          Read Mode: Title + Sync/More (Directory & Write live ONLY in bottom dock)
          Write Mode: Title + Done + More
          ==================================================================== */}
      <header className="md:hidden fixed top-0 left-0 right-0 z-40 zhiwu-mobile-header">
        <div className="px-4 pb-2.5 flex items-center justify-between gap-2 min-h-[44px]">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {isRenaming ? (
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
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
                className="text-left min-w-0 truncate py-1 flex items-center gap-1.5"
              >
                <span className="text-[15px] font-semibold truncate text-paper-ink">
                  {getNoteDisplayTitle(note.path)}
                </span>
                {isPinned && <Star className="w-3.5 h-3.5 text-paper-accent fill-current shrink-0" />}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {mode === 'write' ? (
              <button
                type="button"
                onClick={() => onChangeMode('read')}
                className="btn-primary h-9 px-3.5 text-xs font-semibold flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>完成</span>
              </button>
            ) : (
              githubConfig && (
                <button
                  type="button"
                  onClick={onSync}
                  disabled={isSyncing}
                  className="w-10 h-10 flex items-center justify-center rounded-xl text-paper-muted active:bg-paper-sub"
                  aria-label="同步"
                >
                  <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-paper-accent' : ''}`} />
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setActionSheetOpen(true)}
              className="w-10 h-10 -mr-1.5 flex items-center justify-center rounded-xl text-paper-muted active:bg-paper-sub"
              aria-label="更多操作"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* ====================================================================
          DESKTOP TOP BAR (Calm, Restrained, Zero Destructive Clutter)
          ==================================================================== */}
      <header className="hidden md:flex items-center justify-between gap-3 px-6 h-[52px] border-b border-paper-border shrink-0 bg-paper-bg">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onToggleDesktopSidebar}
            className={`w-8 h-8 flex items-center justify-center rounded-lg transition shrink-0 ${
              showDesktopSidebar
                ? 'text-paper-muted hover:text-paper-ink hover:bg-paper-sub'
                : 'text-paper-accent bg-paper-accentSoft'
            }`}
            title={showDesktopSidebar ? '收起侧栏进入专注模式' : '展开侧栏'}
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
              <span className="text-sm font-semibold truncate text-paper-ink group-hover:text-paper-accent transition-colors">
                {getNoteDisplayTitle(note.path)}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-xl bg-paper-sub p-0.5 border border-paper-border">
            <button
              type="button"
              onClick={() => onChangeMode('read')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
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
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                mode === 'write'
                  ? 'bg-paper-surface text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>写作</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('split')}
              className={`hidden lg:flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition ${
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
        <div
          className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{ marginTop: 'calc(env(safe-area-inset-top, 0px) + 56px)' }}
        >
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
              保留当前版本
            </button>
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'use-remote')}
              className="btn-ghost px-2.5 py-1 font-medium"
            >
              采用云端版本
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
              placeholder="从这里开始写，整张纸都是你的（支持直接粘贴截图）..."
              spellCheck={false}
              className={`flex-1 w-full resize-none bg-transparent text-paper-ink px-5 md:px-12 pt-[calc(env(safe-area-inset-top,0px)+72px)] md:pt-10 pb-24 md:pb-12 leading-[1.9] focus:outline-none ${widthClass} mx-auto ${fontClass} ${editorTextSize}`}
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

            {/* Format Dock (Fixed Solid on Mobile, Static on Desktop) */}
            <div
              className="fixed bottom-0 left-0 right-0 z-30 md:static flex items-center justify-between gap-2 px-3 md:px-6 py-2 border-t border-paper-border shrink-0"
              style={{
                backgroundColor: 'var(--paper-bg-solid)',
                paddingBottom: 'max(8px, env(safe-area-inset-bottom, 0px))',
              }}
            >
              <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => insertSnippet('## ', '', '小标题')}
                  className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                  title="标题"
                >
                  <Heading2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('**', '**', '加粗')}
                  className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                  title="加粗"
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('==', '==', '重点')}
                  className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                  title="高亮"
                >
                  <Highlighter className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('- ', '', '列表项')}
                  className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                  title="列表"
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('- [ ] ', '', '待办事项')}
                  className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                  title="待办清单"
                >
                  <CheckSquare className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('> ', '', '引用')}
                  className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                  title="引用"
                >
                  <Quote className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('```\n', '\n```', '代码')}
                  className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                  title="代码块"
                >
                  <Code className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={uploadingImage}
                  className="w-10 h-10 md:w-8 md:h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub disabled:opacity-40 shrink-0"
                  title="插入图片"
                >
                  <ImagePlus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
                      2,
                      '0'
                    )}-${String(now.getDate()).padStart(2, '0')} ${String(
                      now.getHours()
                    ).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
                    insertSnippet(stamp);
                  }}
                  className="px-2.5 h-9 md:h-8 rounded-lg text-xs text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                >
                  时间
                </button>
              </div>
              <span className="hidden sm:inline text-[11px] text-paper-muted shrink-0 tabular-nums">
                {uploadingImage ? '图片上传中...' : `${wordCount} 字 · ${syncBadgeLabel}`}
              </span>
            </div>
          </div>
        )}

        {/* READ / PREVIEW PANE */}
        {(mode === 'read' || mode === 'split') && (
          <div
            ref={previewRef}
            className="flex-1 md:overflow-y-auto px-5 md:px-12 pt-[calc(env(safe-area-inset-top,0px)+74px)] md:pt-10 pb-[calc(104px+env(safe-area-inset-bottom,0px))] md:pb-16"
            onDoubleClick={() => {
              if (mode === 'read') onChangeMode('write');
            }}
          >
            <div className={`${widthClass} mx-auto`}>
              {/* Whisper-quiet editorial metadata eyebrow */}
              <div className="flex items-center gap-2 text-[11.5px] text-paper-muted mb-5 tabular-nums">
                <span>{wordCount} 字</span>
                <span className="opacity-40">·</span>
                <span>约 {readingMinutes} 分钟阅读</span>
                <span className="opacity-40">·</span>
                <span className="inline-flex items-center gap-1">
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
              </div>

              <article
                onClick={handlePreviewClick}
                className={`prose-zhiwu ${sizeClass} ${fontClass}`}
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            </div>
          </div>
        )}
      </div>

      {/* ====================================================================
          MOBILE FLOATING BOTTOM DOCK (Read Mode — Host System Signature Craft)
          ==================================================================== */}
      {mode === 'read' && (
        <nav
          className="md:hidden fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-[420px] px-4 pointer-events-none"
          style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="zhiwu-mobile-dock pointer-events-auto grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="min-h-[44px] rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium text-paper-ink active:bg-paper-sub transition"
            >
              <Menu className="w-4 h-4 text-paper-muted" />
              <span>目录</span>
            </button>

            <button
              type="button"
              onClick={onCreateNote}
              className="btn-primary min-h-[44px] flex items-center justify-center gap-1 text-[13px] font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>记一笔</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeMode('write')}
              className="min-h-[44px] rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-medium text-paper-ink active:bg-paper-sub transition"
            >
              <Edit3 className="w-4 h-4 text-paper-muted" />
              <span>写作</span>
            </button>
          </div>
        </nav>
      )}

      {/* Action Sheet (Mobile Bottom Sheet / Desktop Modal Menu) */}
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
