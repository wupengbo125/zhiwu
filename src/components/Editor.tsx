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
  List,
  Menu,
  Quote,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { NoteRecord } from '../types';
import { getNoteDisplayTitle, renderMarkdown, toggleMarkdownTask } from '../lib/markdown';

export type EditorMode = 'read' | 'write' | 'split';

interface EditorProps {
  note: NoteRecord | null;
  mode: EditorMode;
  isSyncing: boolean;
  onChangeMode: (mode: EditorMode) => void;
  onChangeContent: (path: string, content: string) => void;
  onRenameNote: (oldPath: string, newPath: string) => Promise<void>;
  onDeleteNote: (path: string) => void;
  onResolveConflict: (path: string, strategy: 'keep-local' | 'use-remote' | 'save-both') => void;
  onOpenMobileMenu: () => void;
  onSync: () => void;
  hasGitHubConfig: boolean;
}

export const Editor: React.FC<EditorProps> = ({
  note,
  mode,
  isSyncing,
  onChangeMode,
  onChangeContent,
  onRenameNote,
  onDeleteNote,
  onResolveConflict,
  onOpenMobileMenu,
  onSync,
  hasGitHubConfig,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftPath, setDraftPath] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setIsRenaming(false);
    setConfirmDelete(false);
  }, [note?.path]);

  const renderedHtml = useMemo(
    () => (note ? renderMarkdown(note.content) : ''),
    [note?.content]
  );

  const wordCount = useMemo(() => {
    if (!note) return 0;
    return note.content.replace(/\s+/g, '').length;
  }, [note?.content]);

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

  const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!note) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' && target.classList.contains('zhiwu-task-checkbox')) {
      const idx = Number(target.getAttribute('data-task-index'));
      if (!Number.isNaN(idx)) {
        const updated = toggleMarkdownTask(note.content, idx);
        onChangeContent(note.path, updated);
      }
    }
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

  if (!note) {
    return (
      <div className="flex-1 flex flex-col h-full bg-paper-bg safe-top safe-bottom">
        <header className="flex items-center px-4 h-12 border-b border-paper-border md:hidden">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="p-1.5 -ml-1.5 rounded-lg text-paper-muted hover:bg-black/5 dark:hover:bg-white/5"
            aria-label="打开目录"
          >
            <Menu className="w-5 h-5" />
          </button>
          <span className="ml-2 font-medium text-sm">纸坞</span>
        </header>
        <div className="flex-1 flex items-center justify-center text-paper-muted text-sm px-6 text-center">
          选择左侧一篇笔记，或新建一页开始记录。
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-paper-bg min-w-0 safe-top">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2 px-3 md:px-6 h-12 border-b border-paper-border shrink-0 bg-paper-bg/90 backdrop-blur">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden p-1.5 -ml-1 rounded-lg text-paper-muted hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
            aria-label="打开目录"
          >
            <Menu className="w-5 h-5" />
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
                placeholder="例如：读书/思考笔记"
                className="w-full px-2 py-1 text-sm rounded bg-paper-surface border border-paper-accent focus:outline-none"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={commitRename}
                className="p-1 rounded bg-paper-accent text-white shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={startRename}
              className="text-left min-w-0 truncate group flex items-center gap-1.5"
              title="点击修改笔记标题或路径（支持 文件夹/文件名）"
            >
              <span className="text-sm font-medium truncate text-paper-ink group-hover:text-paper-accent transition-colors">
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

        {/* Right Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <span className="hidden sm:inline text-xs text-paper-muted mr-2">
            {wordCount} 字
            {note.status === 'dirty' || note.status === 'local-only' ? ' · 未同步' : ''}
          </span>

          {/* Mode Toggle */}
          <div className="flex items-center rounded-lg bg-paper-sidebar p-0.5 border border-paper-border">
            <button
              type="button"
              onClick={() => onChangeMode('read')}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition ${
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
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition ${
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
              className={`hidden lg:flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition ${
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

          {hasGitHubConfig && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className="p-1.5 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5 transition"
              title="立即同步到 GitHub (Ctrl/Cmd + S)"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin text-paper-accent' : ''}`} />
            </button>
          )}

          {confirmDelete ? (
            <button
              type="button"
              onClick={() => onDeleteNote(note.path)}
              className="px-2 py-1 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 transition"
            >
              确认删除
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="p-1.5 rounded-lg text-paper-muted hover:text-red-600 hover:bg-red-500/10 transition"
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
            <span>这篇笔记在另一台设备也被改过，请选择如何处理（两边内容都已保全）：</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'keep-local')}
              className="px-2.5 py-1 rounded bg-paper-accent text-white font-medium hover:opacity-90"
            >
              保留当前版本
            </button>
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'use-remote')}
              className="px-2.5 py-1 rounded bg-paper-surface border border-paper-border font-medium hover:bg-black/5"
            >
              采用云端版本
            </button>
            <button
              type="button"
              onClick={() => onResolveConflict(note.path, 'save-both')}
              className="px-2.5 py-1 rounded bg-paper-surface border border-paper-border font-medium hover:bg-black/5"
            >
              另存副本保留两份
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Write Pane */}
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
              placeholder="从这里开始写，整张纸都是你的..."
              spellCheck={false}
              className="flex-1 w-full resize-none bg-transparent text-paper-ink px-5 md:px-12 py-6 md:py-9 text-[16.5px] leading-[1.85] focus:outline-none max-w-3xl mx-auto font-sans"
            />

            {/* Lightweight Quick Format Toolbar */}
            <div className="flex items-center gap-1 px-3 md:px-6 py-2 border-t border-paper-border bg-paper-sidebar/60 overflow-x-auto safe-bottom shrink-0">
              <button
                type="button"
                onClick={() => insertSnippet('## ', '', '小标题')}
                className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5"
                title="标题"
              >
                <Heading2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('**', '**', '加粗文字')}
                className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5"
                title="加粗"
              >
                <Bold className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('- ', '', '列表项')}
                className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5"
                title="无序列表"
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('- [ ] ', '', '待办事项')}
                className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5"
                title="待办清单"
              >
                <CheckSquare className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('> ', '', '引用内容')}
                className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5"
                title="引用"
              >
                <Quote className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('```\n', '\n```', '代码')}
                className="p-2 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5"
                title="代码块"
              >
                <Code className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
                  insertSnippet(stamp);
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
                title="插入当前时间"
              >
                时间
              </button>
            </div>
          </div>
        )}

        {/* Read / Preview Pane */}
        {(mode === 'read' || mode === 'split') && (
          <div
            className="flex-1 overflow-y-auto px-5 md:px-12 py-6 md:py-9 safe-bottom"
            onDoubleClick={() => {
              if (mode === 'read') onChangeMode('write');
            }}
          >
            <article
              onClick={handlePreviewClick}
              className="prose-zhiwu max-w-3xl mx-auto"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
            {mode === 'read' && (
              <div className="max-w-3xl mx-auto mt-12 pt-4 border-t border-paper-border/60 flex items-center justify-between text-xs text-paper-muted">
                <span>双击正文或点右上角「写作」即可编辑</span>
                <button
                  type="button"
                  onClick={() => onChangeMode('write')}
                  className="text-paper-accent hover:underline"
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
