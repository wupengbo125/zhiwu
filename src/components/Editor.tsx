import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bold,
  Check,
  CheckSquare,
  Code,
  Columns,
  Copy,
  Download,
  Edit3,
  Eye,
  Heading2,
  Highlighter,
  ImagePlus,
  List,
  ListTree,
  Menu,
  PanelLeft,
  Quote,
  RefreshCw,
  Star,
  Trash2,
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
  onOpenMobileMenu: () => void;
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
  onOpenMobileMenu,
  onSync,
  onToast,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [isRenaming, setIsRenaming] = useState(false);
  const [draftPath, setDraftPath] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  useEffect(() => {
    setIsRenaming(false);
    setConfirmDelete(false);
  }, [note?.path]);

  const renderedHtml = useMemo(
    () => (note ? renderMarkdown(note.content) : ''),
    [note?.content]
  );

  // Resolve relative images (e.g. assets/xxx.png) from private GitHub repos using user token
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

  /**
   * Smart Markdown editing ergonomics:
   * - Tab inserts 2 spaces instead of leaving editor
   * - Enter auto-continues bullet lists, task checkboxes, and numbered lists
   */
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

      // Empty list marker -> clear marker and exit list
      const emptyListMatch = lineBeforeCursor.match(/^(\s*)(?:[-*+]\s+\[[ xX]\]|[-*+]|\d+\.)\s*$/);
      if (emptyListMatch) {
        e.preventDefault();
        const next = note.content.slice(0, lineStart) + note.content.slice(start);
        onChangeContent(note.path, next);
        requestAnimationFrame(() => el.setSelectionRange(lineStart, lineStart));
        return;
      }

      // Continue task list
      const taskMatch = lineBeforeCursor.match(/^(\s*)([-*+])\s+\[[ xX]\]\s+/);
      if (taskMatch) {
        e.preventDefault();
        const prefix = `\n${taskMatch[1]}${taskMatch[2]} [ ] `;
        const next = note.content.slice(0, start) + prefix + note.content.slice(el.selectionEnd);
        onChangeContent(note.path, next);
        requestAnimationFrame(() => el.setSelectionRange(start + prefix.length, start + prefix.length));
        return;
      }

      // Continue unordered list
      const bulletMatch = lineBeforeCursor.match(/^(\s*)([-*+])\s+/);
      if (bulletMatch) {
        e.preventDefault();
        const prefix = `\n${bulletMatch[1]}${bulletMatch[2]} `;
        const next = note.content.slice(0, start) + prefix + note.content.slice(el.selectionEnd);
        onChangeContent(note.path, next);
        requestAnimationFrame(() => el.setSelectionRange(start + prefix.length, start + prefix.length));
        return;
      }

      // Continue ordered list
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
      const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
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

    // Task checkbox toggle
    if (target.tagName === 'INPUT' && target.classList.contains('zhiwu-task-checkbox')) {
      const idx = Number(target.getAttribute('data-task-index'));
      if (!Number.isNaN(idx)) {
        const updated = toggleMarkdownTask(note.content, idx);
        onChangeContent(note.path, updated);
      }
      return;
    }

    // Code block copy button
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
      onToast('已复制整篇 Markdown');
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
  const widthClass = typography.contentWidth === 'wide' ? 'max-w-5xl' : 'max-w-3xl';
  const editorTextSize =
    typography.fontSize === 'sm'
      ? 'text-[15px]'
      : typography.fontSize === 'lg'
        ? 'text-[18px]'
        : 'text-[16.5px]';

  if (!note) {
    return (
      <div className="flex-1 flex flex-col h-full min-w-0 safe-top safe-bottom">
        <header className="flex items-center px-4 h-12 border-b border-paper-border md:hidden bg-paper-bg/95">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="p-1.5 -ml-1.5 rounded-lg text-paper-muted hover:bg-paper-sub"
            aria-label="打开目录"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="ml-2 font-semibold text-sm">纸坞</span>
        </header>
        <div className="flex-1 flex items-center justify-center text-paper-muted text-sm px-6 text-center">
          选择左侧一篇笔记，或新建一页开始记录。
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 safe-top">
      {/* Top Bar (solid/frosted, iOS PWA safe-area ready) */}
      <header className="flex items-center justify-between gap-2 px-3 md:px-5 h-12 border-b border-paper-border shrink-0 bg-paper-bg/90 backdrop-blur-md">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden p-1.5 -ml-1 rounded-lg text-paper-muted hover:bg-paper-sub shrink-0"
            aria-label="打开目录"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onToggleDesktopSidebar}
            className={`hidden md:inline-flex p-1.5 rounded-lg transition shrink-0 ${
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
                className="p-1.5 rounded-lg bg-paper-accent text-paper-btnInk shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={startRename}
              className="text-left min-w-0 truncate group flex items-center gap-1.5 px-1"
              title="点击修改标题或移动文件夹（例如：读书/笔记名）"
            >
              <span className="text-sm font-semibold truncate text-paper-ink group-hover:text-paper-accent transition-colors">
                {getNoteDisplayTitle(note.path)}
              </span>
              {note.path.includes('/') && (
                <span className="hidden sm:inline text-xs text-paper-muted truncate">
                  · {note.path.split('/').slice(0, -1).join('/')}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right Action Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <span className="hidden xl:inline text-xs text-paper-muted mr-1.5 tabular-nums">
            {wordCount} 字 · 约 {readingMinutes} 分钟
            {note.status === 'dirty' || note.status === 'local-only' ? ' · 未同步' : ''}
          </span>

          {/* Mode Toggle */}
          <div className="flex items-center rounded-xl bg-paper-sub p-0.5 border border-paper-border">
            <button
              type="button"
              onClick={() => onChangeMode('read')}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition ${
                mode === 'read'
                  ? 'bg-paper-surface text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
              title="阅读模式"
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">阅读</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('write')}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition ${
                mode === 'write'
                  ? 'bg-paper-surface text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
              title="写作模式"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">写作</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('split')}
              className={`hidden lg:flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition ${
                mode === 'split'
                  ? 'bg-paper-surface text-paper-ink shadow-sm'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
              title="分屏对照"
            >
              <Columns className="w-3.5 h-3.5" />
              <span>分屏</span>
            </button>
          </div>

          {/* Pin / Favorite */}
          <button
            type="button"
            onClick={() => onTogglePin(note.path)}
            className={`p-1.5 rounded-lg transition ${
              isPinned
                ? 'text-paper-accent bg-paper-accentSoft'
                : 'text-paper-muted hover:text-paper-ink hover:bg-paper-sub'
            }`}
            title={isPinned ? '取消收藏' : '收藏置顶'}
          >
            <Star className={`w-4 h-4 ${isPinned ? 'fill-current' : ''}`} />
          </button>

          {/* TOC Outline Toggle (Desktop) */}
          <button
            type="button"
            onClick={onToggleToc}
            className={`hidden md:inline-flex p-1.5 rounded-lg transition ${
              showToc
                ? 'text-paper-accent bg-paper-accentSoft'
                : 'text-paper-muted hover:text-paper-ink hover:bg-paper-sub'
            }`}
            title="文档大纲目录"
          >
            <ListTree className="w-4 h-4" />
          </button>

          {/* Copy / Export (Desktop) */}
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="hidden sm:inline-flex p-1.5 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition"
            title="复制全文 Markdown"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="hidden sm:inline-flex p-1.5 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition"
            title="导出 .md 文件"
          >
            <Download className="w-4 h-4" />
          </button>

          {githubConfig && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className="p-1.5 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition"
              title="立即同步 (⌘/Ctrl + S)"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-paper-accent' : ''}`} />
            </button>
          )}

          {confirmDelete ? (
            <button
              type="button"
              onClick={() => onDeleteNote(note.path)}
              className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 transition"
            >
              确认删除
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="p-1.5 rounded-lg text-paper-muted hover:text-red-500 hover:bg-red-500/10 transition"
              title="删除笔记"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Conflict Resolution Banner */}
      {note.status === 'conflict' && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>这篇笔记在另一台设备也被改过，两边内容都已保留：</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'keep-local')}
              className="px-2.5 py-1 rounded-lg bg-paper-accent text-paper-btnInk font-medium"
            >
              保留当前版本
            </button>
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'use-remote')}
              className="px-2.5 py-1 rounded-lg bg-paper-surface border border-paper-borderStrong font-medium"
            >
              采用云端版本
            </button>
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'save-both')}
              className="px-2.5 py-1 rounded-lg bg-paper-surface border border-paper-borderStrong font-medium"
            >
              另存副本保留两份
            </button>
          </div>
        </div>
      )}

      {/* Main Paper Surface */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {(mode === 'write' || mode === 'split') && (
          <div
            className={`flex-1 flex flex-col min-h-0 ${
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
              className={`flex-1 w-full resize-none bg-transparent text-paper-ink px-5 md:px-12 py-6 md:py-9 leading-[1.88] focus:outline-none ${widthClass} mx-auto ${fontClass} ${editorTextSize}`}
            />

            {/* Hidden Image Picker */}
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

            {/* Quick Format Toolbar */}
            <div className="flex items-center justify-between gap-2 px-3 md:px-6 py-2 border-t border-paper-border bg-paper-sidebar/80 backdrop-blur-md safe-bottom shrink-0">
              <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => insertSnippet('## ', '', '小标题')}
                  className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub"
                  title="标题"
                >
                  <Heading2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('**', '**', '加粗')}
                  className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub"
                  title="加粗"
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('==', '==', '重点')}
                  className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub"
                  title="荧光高亮"
                >
                  <Highlighter className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('- ', '', '列表项')}
                  className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub"
                  title="列表"
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('- [ ] ', '', '待办事项')}
                  className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub"
                  title="待办清单"
                >
                  <CheckSquare className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('> ', '', '引用')}
                  className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub"
                  title="引用"
                >
                  <Quote className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('```\n', '\n```', '代码')}
                  className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub"
                  title="代码块"
                >
                  <Code className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={uploadingImage}
                  className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub disabled:opacity-40"
                  title="插入图片（支持直接粘贴截图）"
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
                  className="px-2.5 py-1.5 rounded-lg text-xs text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
                  title="插入当前时间"
                >
                  时间
                </button>
              </div>
              <span className="hidden sm:inline text-[11px] text-paper-muted shrink-0 tabular-nums">
                {uploadingImage ? '图片上传中...' : `${wordCount} 字`}
              </span>
            </div>
          </div>
        )}

        {(mode === 'read' || mode === 'split') && (
          <div
            ref={previewRef}
            className="flex-1 overflow-y-auto px-5 md:px-12 py-6 md:py-9 safe-bottom"
            onDoubleClick={() => {
              if (mode === 'read') onChangeMode('write');
            }}
          >
            <article
              onClick={handlePreviewClick}
              className={`prose-zhiwu ${sizeClass} ${fontClass} ${widthClass} mx-auto`}
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
            {mode === 'read' && (
              <div
                className={`${widthClass} mx-auto mt-14 pt-4 border-t border-paper-border flex items-center justify-between text-xs text-paper-muted`}
              >
                <span className="tabular-nums">
                  {wordCount} 字 · 预计阅读 {readingMinutes} 分钟
                </span>
                <button
                  type="button"
                  onClick={() => onChangeMode('write')}
                  className="text-paper-accent font-medium hover:underline"
                >
                  进入写作
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
