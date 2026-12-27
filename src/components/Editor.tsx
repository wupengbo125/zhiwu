import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Code,
  Columns,
  Copy,
  Edit3,
  Eye,
  Hash,
  Highlighter,
  ImagePlus,
  Link2,
  List,
  ListOrdered,
  ListTree,
  Menu,
  Minus,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Quote,
  Redo2,
  RefreshCw,
  Search,
  Star,
  Terminal,
  Undo2,
  X,
} from 'lucide-react';
import type { GitHubConfig, NoteRecord } from '../types';
import type { TypographyPrefs } from '../lib/themes';
import {
  applyLinePrefixEdit,
  attachFrontmatter,
  applySmartEnterEdit,
  estimateReadingMinutes,
  getCodeLanguageLabel,
  getNoteDisplayTitle,
  isAutoDraftPath,
  isCodeFile,
  parseNoteFrontmatter,
  renderMarkdown,
  resolvePreviewAnchor,
  type PreviewCaretHint,
  toggleMarkdownTask,
  upsertNoteTimestamps,
  insertLinkEdit,
  toggleDividerEdit,
  toggleWrapEdit,
  wrapSelectionEdit,
} from '../lib/markdown';
import { fetchRepoImageDataUrl, resolveRepoAssetCandidates, uploadBinaryToGitHub } from '../lib/github';
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  stepRedo,
  stepUndo,
  type HistoryEntry,
  type HistoryState,
} from '../lib/history';
import { formatRepoFilePath, resolveNoteRenamePath } from '../lib/workspace';
import { findTextMatches, highlightHtmlMatches, splitLineForHighlight } from '../lib/search';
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
  onCancelEdit?: () => void;
  onChangeContent: (path: string, content: string) => Promise<void> | void;
  flushDraftRef?: React.MutableRefObject<(() => Promise<string | null>) | null>;
  discardDraftRef?: React.MutableRefObject<(() => void) | null>;
  availableFolders: string[];
  onCreateNote: () => void;
  onRenameNote: (oldPath: string, newPath: string) => Promise<void>;
  onMoveNote: (oldPath: string, targetFolder: string) => Promise<void>;
  onDeleteNote: (path: string) => void;
  onResolveConflict: (path: string, strategy: 'keep-local' | 'use-remote' | 'save-both') => void;
  onResolveSyncIssue: (path: string, action: 'force-push' | 'use-remote' | 'discard-local') => void;
  onOpenDrawer: () => void;
  onSync: () => void;
  onToast: (msg: string) => void;
  externalFindQuery?: { query: string; nonce: number } | null;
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

function getCaretHintFromPoint(clientX: number, clientY: number): PreviewCaretHint | null {
  if (typeof document === 'undefined') return null;
  let node: Node | null = null;
  let offset = 0;

  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };

  if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(clientX, clientY);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  } else if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      node = pos.offsetNode;
      offset = pos.offset;
    }
  }

  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const text = node.textContent || '';
  if (!text.trim()) return null;

  const clampedOffset = Math.max(0, Math.min(text.length, offset));
  const start = Math.max(0, clampedOffset - 6);
  const end = Math.min(text.length, clampedOffset + 6);
  const fragment = text.slice(start, end);
  if (!fragment.trim()) return null;

  return {
    fragment,
    offsetInFragment: clampedOffset - start,
  };
}

function scrollTextareaCaretIntoView(el: HTMLTextAreaElement, forceCenter = false) {
  const pos = el.selectionStart ?? 0;
  const val = el.value;
  const totalLines = Math.max(1, val.split('\n').length);
  const currentLine = val.slice(0, pos).split('\n').length - 1;
  const lineRatio = totalLines > 1 ? currentLine / (totalLines - 1) : 0;
  const approxCaretY = lineRatio * el.scrollHeight;
  const margin = Math.min(80, el.clientHeight * 0.25);

  if (
    forceCenter ||
    approxCaretY < el.scrollTop + margin ||
    approxCaretY > el.scrollTop + el.clientHeight - margin
  ) {
    el.scrollTop = Math.max(0, Math.round(approxCaretY - el.clientHeight * 0.38));
  }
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
  onCancelEdit,
  onChangeContent,
  flushDraftRef,
  discardDraftRef,
  availableFolders,
  onCreateNote,
  onRenameNote,
  onMoveNote,
  onDeleteNote,
  onResolveConflict,
  onResolveSyncIssue,
  onOpenDrawer,
  onSync,
  onToast,
  externalFindQuery,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Uncontrolled draft buffer refs — React NEVER overwrites textarea.value mid-typing,
  // eliminating cursor jump on delete and iOS voice dictation duplication.
  const draftFrontmatterRef = useRef<string | null>(null);
  const draftBodyRef = useRef('');
  const dirtyRef = useRef(false);
  const activeNotePathRef = useRef<string | null>(null);
  const splitDebounceRef = useRef<number | null>(null);
  const historyRef = useRef<HistoryState>(createHistory(''));
  const historyDebounceRef = useRef<number | null>(null);
  const pendingImmediateHistoryRef = useRef(false);
  const [historyFlags, setHistoryFlags] = useState({ canUndo: false, canRedo: false });
  const pendingDoubleClickAnchorRef = useRef<{
    snippet: string;
    ratio: number;
    caretHint?: PreviewCaretHint | null;
  } | null>(null);
  const previewTouchStartRef = useRef<{ x: number; y: number; t: number; moved: boolean } | null>(null);
  const lastPreviewTapRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const lastTouchDoubleTapAtRef = useRef(0);
  const handledSyncDoubleTapRef = useRef(false);

  const [isRenaming, setIsRenaming] = useState(false);
  const [draftPath, setDraftPath] = useState('');
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [draftWordCount, setDraftWordCount] = useState(0);
  const [draftRevision, setDraftRevision] = useState(0);
  const [isDraftDirty, setIsDraftDirty] = useState(false);

  const [splitPreviewContent, setSplitPreviewContent] = useState<string | null>(null);
  const lastLoadedContentRef = useRef<string | null>(null);
  const prevViewportHeightRef = useRef<number | null>(null);

  // Track mobile breakpoint & exact visualViewport box for single-scroll keyboard-safe write mode
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [viewportBox, setViewportBox] = useState<{ top: number; height: number } | null>(null);
  const mobileHeaderRef = useRef<HTMLElement>(null);
  const [showMobileHeaderTitle, setShowMobileHeaderTitle] = useState(true);

  // In-note Find Bar (mobile PWA + desktop Ctrl/Cmd+F + directory search jump)
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [activeFindIndex, setActiveFindIndex] = useState(0);
  const findInputRef = useRef<HTMLInputElement>(null);
  const hasWriteJumpedRef = useRef(false);

  const openFindBar = useCallback((initialQuery?: string) => {
    setFindOpen(true);
    hasWriteJumpedRef.current = false;
    if (typeof initialQuery === 'string') {
      setFindQuery(initialQuery);
      setActiveFindIndex(0);
    }
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, []);

  const closeFindBar = useCallback(() => {
    const shouldFocusHit = mode === 'write' && hasWriteJumpedRef.current;
    hasWriteJumpedRef.current = false;
    setFindOpen(false);
    setFindQuery('');
    setActiveFindIndex(0);
    if (shouldFocusHit && textareaRef.current) {
      const targetEl = textareaRef.current;
      requestAnimationFrame(() => targetEl.focus());
    }
  }, [mode]);

  useEffect(() => {
    if (!externalFindQuery) {
      setFindOpen(false);
      setFindQuery('');
      setActiveFindIndex(0);
      return;
    }
    if (externalFindQuery.query.trim()) {
      setFindOpen(true);
      setFindQuery(externalFindQuery.query.trim());
      setActiveFindIndex(0);
    }
  }, [externalFindQuery]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFindBar();
      } else if (e.key === 'Escape' && findOpen) {
        e.preventDefault();
        closeFindBar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [findOpen, openFindBar, closeFindBar]);

  const isCode = note ? isCodeFile(note.path) : false;
  const isEditing = mode === 'write' || mode === 'split';
  const isEditingRef = useRef(isEditing);
  isEditingRef.current = isEditing;
  const isMobileWrite = isMobile && mode === 'write' && !!note;

  // 移动端阅读态：正文存在 <h1> 时，首屏隐藏顶栏重复标题，滚动越过 <h1> 后平滑淡入
  useEffect(() => {
    if (!isMobile || mode !== 'read' || isCode || !note) {
      setShowMobileHeaderTitle(true);
      return;
    }

    const update = () => {
      const h1 = previewRef.current?.querySelector('h1');
      if (!h1) {
        setShowMobileHeaderTitle(true);
        return;
      }
      const headerBottom = mobileHeaderRef.current?.getBoundingClientRect().bottom ?? 60;
      setShowMobileHeaderTitle(h1.getBoundingClientRect().bottom <= headerBottom + 4);
    };

    const rafId = requestAnimationFrame(update);
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [isMobile, mode, isCode, note?.path, note?.content]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Lock page scroll & track visualViewport cleanly in mobile write mode:
  // Result: 1 scrollbar only (the textarea), toolbar always sits flush above keyboard,
  // and typed lines never hide under the keyboard.
  useEffect(() => {
    if (!isMobileWrite) {
      setViewportBox(null);
      prevViewportHeightRef.current = null;
      return;
    }

    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    // 进入固定视口编辑态时先将外层 window 归零，防止 iOS 软键盘弹起时把固定层和 textarea 顶回顶部
    window.scrollTo(0, 0);

    const updateBox = () => {
      const vv = window.visualViewport;
      const nextBox = vv
        ? {
            top: Math.max(0, Math.round(vv.offsetTop)),
            height: Math.round(vv.height),
          }
        : { top: 0, height: window.innerHeight };

      const prevH = prevViewportHeightRef.current;
      prevViewportHeightRef.current = nextBox.height;
      setViewportBox(nextBox);

      // 当软键盘弹出导致可视高度缩小时，确保当前光标所在行留在视野内，不被 iOS 重置到文件头
      if (prevH !== null && nextBox.height < prevH - 60) {
        requestAnimationFrame(() => {
          const el = textareaRef.current;
          if (el && document.activeElement === el) {
            scrollTextareaCaretIntoView(el);
          }
        });
      }
    };

    updateBox();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', updateBox);
    vv?.addEventListener('scroll', updateBox);
    window.addEventListener('resize', updateBox);

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      vv?.removeEventListener('resize', updateBox);
      vv?.removeEventListener('scroll', updateBox);
      window.removeEventListener('resize', updateBox);
    };
  }, [isMobileWrite]);

  // Initialize uncontrolled DOM inputs ONLY when note.path changes or entering edit mode
  const syncHistoryFlags = useCallback(() => {
    const state = historyRef.current;
    const currentValue = textareaRef.current ? textareaRef.current.value : draftBodyRef.current;
    const topValue = state.entries[state.index]?.value;
    const hasPendingDiff =
      historyDebounceRef.current !== null && topValue !== undefined && currentValue !== topValue;
    const nextCanUndo = canUndo(state) || hasPendingDiff;
    const nextCanRedo = hasPendingDiff ? false : canRedo(state);
    setHistoryFlags((prev) =>
      prev.canUndo === nextCanUndo && prev.canRedo === nextCanRedo
        ? prev
        : { canUndo: nextCanUndo, canRedo: nextCanRedo }
    );
  }, []);

  const clearHistoryDebounce = useCallback(() => {
    if (historyDebounceRef.current) {
      window.clearTimeout(historyDebounceRef.current);
      historyDebounceRef.current = null;
    }
  }, []);

  const resetHistory = useCallback(
    (body: string, selStart?: number, selEnd?: number) => {
      clearHistoryDebounce();
      pendingImmediateHistoryRef.current = false;
      const start = selStart ?? body.length;
      const end = selEnd ?? start;
      historyRef.current = createHistory(body, start, end);
      setHistoryFlags((prev) =>
        !prev.canUndo && !prev.canRedo ? prev : { canUndo: false, canRedo: false }
      );
    },
    [clearHistoryDebounce]
  );

  const commitHistorySnapshot = useCallback(
    (value?: string, selStart?: number, selEnd?: number) => {
      clearHistoryDebounce();
      const el = textareaRef.current;
      const nextValue = value ?? (el ? el.value : draftBodyRef.current);
      const start = selStart ?? (el ? el.selectionStart : nextValue.length);
      const end = selEnd ?? (el ? el.selectionEnd : start);
      historyRef.current = pushHistory(historyRef.current, {
        value: nextValue,
        selectionStart: start,
        selectionEnd: end,
      });
      syncHistoryFlags();
    },
    [clearHistoryDebounce, syncHistoryFlags]
  );

  const scheduleHistorySnapshot = useCallback(() => {
    if (pendingImmediateHistoryRef.current) {
      pendingImmediateHistoryRef.current = false;
      commitHistorySnapshot();
      return;
    }
    clearHistoryDebounce();
    const targetPath = activeNotePathRef.current;
    historyDebounceRef.current = window.setTimeout(() => {
      historyDebounceRef.current = null;
      if (activeNotePathRef.current !== targetPath) return;
      commitHistorySnapshot();
    }, 400);
    syncHistoryFlags();
  }, [clearHistoryDebounce, commitHistorySnapshot, syncHistoryFlags]);

  useEffect(() => {
    if (splitDebounceRef.current) {
      window.clearTimeout(splitDebounceRef.current);
      splitDebounceRef.current = null;
    }
    clearHistoryDebounce();
    setIsRenaming(false);
    setActionSheetOpen(false);
    setSplitPreviewContent(null);
  }, [note?.path, clearHistoryDebounce]);

  const syncDomFromContent = useCallback(
    (content: string, codeMode: boolean) => {
      if (splitDebounceRef.current) {
        window.clearTimeout(splitDebounceRef.current);
        splitDebounceRef.current = null;
      }
      const parsed = codeMode ? null : parseNoteFrontmatter(content);
      const fm = parsed ? parsed.frontmatter : null;
      const body = parsed ? parsed.body : content;
      draftFrontmatterRef.current = fm;
      draftBodyRef.current = body;
      lastLoadedContentRef.current = content;
      dirtyRef.current = false;
      setIsDraftDirty(false);
      setDraftWordCount(body.replace(/\s+/g, '').length);
      setDraftRevision((r) => r + 1);
      if (textareaRef.current) {
        textareaRef.current.value = body;
      }
      resetHistory(body);
      if (mode === 'split') {
        setSplitPreviewContent(content);
      }
    },
    [mode, resetHistory]
  );

  useLayoutEffect(() => {
    if (!note) {
      dirtyRef.current = false;
      setIsDraftDirty(false);
      activeNotePathRef.current = null;
      lastLoadedContentRef.current = null;
      return;
    }
    if (!isEditing) {
      setIsDraftDirty(false);
      if (document.activeElement === textareaRef.current) {
        textareaRef.current?.blur();
      }
      return;
    }
    const parsed = isCode ? null : parseNoteFrontmatter(note.content);
    const body = parsed ? parsed.body : note.content;

    activeNotePathRef.current = note.path;
    draftFrontmatterRef.current = parsed ? parsed.frontmatter : null;
    draftBodyRef.current = body;
    lastLoadedContentRef.current = note.content;
    dirtyRef.current = false;
    setIsDraftDirty(false);
    setDraftWordCount(body.replace(/\s+/g, '').length);
    setDraftRevision((r) => r + 1);

    if (textareaRef.current && textareaRef.current.value !== body) {
      textareaRef.current.value = body;
    }
    resetHistory(
      body,
      textareaRef.current ? textareaRef.current.selectionStart : body.length,
      textareaRef.current ? textareaRef.current.selectionEnd : body.length
    );

    if (handledSyncDoubleTapRef.current) {
      handledSyncDoubleTapRef.current = false;
      pendingDoubleClickAnchorRef.current = null;
      return;
    }

    // Auto-focus Markdown editor when a brand-new blank note is created
    if (mode === 'write' && note.content === '') {
      pendingDoubleClickAnchorRef.current = null;
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    } else if (mode === 'write' && pendingDoubleClickAnchorRef.current) {
      const anchor = pendingDoubleClickAnchorRef.current;
      pendingDoubleClickAnchorRef.current = null;
      const snippet = anchor.snippet;
      const ratio = anchor.ratio;

      const { charPos, lineRatio } = resolvePreviewAnchor(body, snippet, ratio, anchor.caretHint);
      const applyCaretAndScroll = () => {
        const el = textareaRef.current;
        if (!el) return;
        if (el.value !== body) el.value = body;
        el.focus({ preventScroll: true });
        el.setSelectionRange(charPos, charPos);
        const targetScroll = Math.max(
          0,
          Math.round(lineRatio * el.scrollHeight - el.clientHeight * 0.35)
        );
        el.scrollTop = targetScroll;
      };
      // 同步执行一次以尽量满足 iOS 用户手势栈内的 focus 要求，并在布局稳定后再校正一次 scrollTop
      applyCaretAndScroll();
      requestAnimationFrame(() => {
        applyCaretAndScroll();
        requestAnimationFrame(() => {
          const el = textareaRef.current;
          if (!el) return;
          const targetScroll = Math.max(
            0,
            Math.round(lineRatio * el.scrollHeight - el.clientHeight * 0.35)
          );
          el.scrollTop = targetScroll;
        });
      });
    }
    // Intentionally depend on note.path & isEditing only (NOT note.content)
    // so React never resets the DOM textarea value while typing or dictating.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.path, isEditing, isCode]);

  // When external updates (e.g. "use-remote" or background refresh) replace note.content
  // while there are no unsaved local keystrokes, refresh uncontrolled inputs immediately.
  useEffect(() => {
    if (!note || !isEditing) return;
    if (dirtyRef.current) return;
    if (lastLoadedContentRef.current === note.content) return;
    syncDomFromContent(note.content, isCode);
  }, [note?.content, note?.path, isEditing, isCode, syncDomFromContent]);

  const getCurrentDraftFullContent = useCallback((): string => {
    const body = textareaRef.current ? textareaRef.current.value : draftBodyRef.current;
    draftBodyRef.current = body;
    if (isCode) return body;
    return attachFrontmatter(draftFrontmatterRef.current, body);
  }, [isCode]);

  // Commit draft to App.tsx (IndexedDB + state) ONLY on Done / note switch / Cmd+S / background
  const flushDraft = useCallback(async (): Promise<string | null> => {
    if (historyDebounceRef.current) {
      commitHistorySnapshot();
    }
    const path = activeNotePathRef.current || note?.path;
    if (!path || !dirtyRef.current) return null;
    const rawFullContent = getCurrentDraftFullContent();
    const fullContent =
      !isCode && rawFullContent.trim() ? upsertNoteTimestamps(rawFullContent) : rawFullContent;
    if (!isCode) {
      draftFrontmatterRef.current = parseNoteFrontmatter(fullContent).frontmatter;
    }
    dirtyRef.current = false;
    setIsDraftDirty(false);
    lastLoadedContentRef.current = fullContent;
    await onChangeContent(path, fullContent);
    return fullContent;
  }, [commitHistorySnapshot, getCurrentDraftFullContent, isCode, note?.path, onChangeContent]);

  useEffect(() => {
    if (!flushDraftRef) return;
    flushDraftRef.current = flushDraft;
    return () => {
      flushDraftRef.current = null;
    };
  }, [flushDraft, flushDraftRef]);

  const discardDraft = useCallback(() => {
    if (splitDebounceRef.current) {
      window.clearTimeout(splitDebounceRef.current);
      splitDebounceRef.current = null;
    }
    dirtyRef.current = false;
    setIsDraftDirty(false);
    if (note && isEditing) {
      syncDomFromContent(note.content, isCode);
    }
  }, [note, isEditing, isCode, syncDomFromContent]);

  useEffect(() => {
    if (!discardDraftRef) return;
    discardDraftRef.current = discardDraft;
    return () => {
      discardDraftRef.current = null;
    };
  }, [discardDraft, discardDraftRef]);

  const handleCancelEdit = useCallback(() => {
    discardDraft();
    if (onCancelEdit) {
      onCancelEdit();
    } else {
      onChangeMode('read');
    }
  }, [discardDraft, onCancelEdit, onChangeMode]);

  // 在用户双击/双连击的同步手势栈内直接切换编辑态并聚焦，确保 iOS Safari 立刻弹键盘且光标落点精准
  const enterEditAtPoint = useCallback(
    (target: HTMLElement | null, clientX: number, clientY: number) => {
      if (mode !== 'read' || !note) return;
      const block = target?.closest(
        'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th'
      ) as HTMLElement | null;
      const snippet = (block?.textContent || target?.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      const container = previewRef.current;
      let ratio = 0;
      if (container) {
        const rect = container.getBoundingClientRect();
        const offsetInContainer = clientY - rect.top + container.scrollTop;
        ratio = Math.max(0, Math.min(1, offsetInContainer / Math.max(1, container.scrollHeight)));
      }
      const caretHint = getCaretHintFromPoint(clientX, clientY);
      const body = isCode ? note.content : parseNoteFrontmatter(note.content).body;
      const { charPos, lineRatio } = resolvePreviewAnchor(body, snippet, ratio, caretHint);

      // 关键：编辑框在阅读态就已常驻挂载于 DOM，必须在 flushSync 改布局之前、
      // 在当前 touchend/dblclick 同步栈内直接对已存在的输入框调用 focus()，iOS Safari 才会在第 2 下立刻弹出键盘。

      if (textareaRef.current && textareaRef.current.value !== body) {
        textareaRef.current.value = body;
      }

      if (textareaRef.current) {
        const el = textareaRef.current;
        el.focus({ preventScroll: true });
        el.setSelectionRange(charPos, charPos);
      }

      handledSyncDoubleTapRef.current = true;
      pendingDoubleClickAnchorRef.current = null;
      flushSync(() => {
        onChangeMode('write');
      });

      // 布局展开为全屏编辑态后，立即按真实高度把光标所在行滚入可视区，并在软键盘弹起后再稳一次
      if (textareaRef.current) {
        const el = textareaRef.current;
        if (isMobile) {
          window.scrollTo(0, 0);
        }
        if (document.activeElement !== el) {
          el.focus({ preventScroll: true });
        }
        el.setSelectionRange(charPos, charPos);
        const applyScroll = () => {
          const cur = textareaRef.current;
          if (!cur) return;
          const targetScroll = Math.max(
            0,
            Math.round(lineRatio * cur.scrollHeight - cur.clientHeight * 0.35)
          );
          cur.scrollTop = targetScroll;
        };
        applyScroll();
        requestAnimationFrame(applyScroll);
        window.setTimeout(() => {
          const cur = textareaRef.current;
          if (cur && document.activeElement === cur) {
            scrollTextareaCaretIntoView(cur, true);
          }
        }, 160);
        window.setTimeout(() => {
          const cur = textareaRef.current;
          if (cur && document.activeElement === cur) {
            scrollTextareaCaretIntoView(cur, false);
          }
        }, 360);
      }
    },
    [mode, note, isCode, isMobile, onChangeMode]
  );

  const markDraftDirty = useCallback(
    (options?: { recordHistory?: boolean }) => {
      dirtyRef.current = true;
      setIsDraftDirty(true);
      const full = getCurrentDraftFullContent();
      const countSource = isCode ? full : parseNoteFrontmatter(full).body;
      setDraftWordCount(countSource.replace(/\s+/g, '').length);
      setDraftRevision((r) => r + 1);
      if (options?.recordHistory !== false) {
        scheduleHistorySnapshot();
      }
      if (mode === 'split') {
        if (splitDebounceRef.current) window.clearTimeout(splitDebounceRef.current);
        const targetPath = activeNotePathRef.current;
        splitDebounceRef.current = window.setTimeout(() => {
          splitDebounceRef.current = null;
          if (activeNotePathRef.current !== targetPath) return;
          setSplitPreviewContent(full);
        }, 220);
      }
    },
    [getCurrentDraftFullContent, isCode, mode, scheduleHistorySnapshot]
  );

  const applyHistoryEntry = useCallback(
    (entry: HistoryEntry) => {
      const el = textareaRef.current;
      if (!el) return;
      const wasFocused = document.activeElement === el;
      el.value = entry.value;
      draftBodyRef.current = entry.value;
      if (wasFocused) {
        el.setSelectionRange(entry.selectionStart, entry.selectionEnd);
        scrollTextareaCaretIntoView(el);
      }
      markDraftDirty({ recordHistory: false });
      syncHistoryFlags();
    },
    [markDraftDirty, syncHistoryFlags]
  );

  const handleUndo = useCallback(() => {
    if (historyDebounceRef.current) {
      commitHistorySnapshot();
    }
    const res = stepUndo(historyRef.current);
    if (!res.entry) return;
    historyRef.current = res.state;
    applyHistoryEntry(res.entry);
  }, [commitHistorySnapshot, applyHistoryEntry]);

  const handleRedo = useCallback(() => {
    if (historyDebounceRef.current) {
      commitHistorySnapshot();
    }
    const res = stepRedo(historyRef.current);
    if (!res.entry) return;
    historyRef.current = res.state;
    applyHistoryEntry(res.entry);
  }, [commitHistorySnapshot, applyHistoryEntry]);

  useEffect(() => {
    if (mode !== 'split') {
      if (splitDebounceRef.current) {
        window.clearTimeout(splitDebounceRef.current);
        splitDebounceRef.current = null;
      }
      return;
    }
    if (note) {
      setSplitPreviewContent(getCurrentDraftFullContent());
    }
  }, [mode, note?.path, getCurrentDraftFullContent]);

  useEffect(() => {
    return () => {
      if (splitDebounceRef.current) window.clearTimeout(splitDebounceRef.current);
      if (historyDebounceRef.current) window.clearTimeout(historyDebounceRef.current);
    };
  }, []);

  const previewSourceContent =
    mode === 'split' && splitPreviewContent !== null
      ? splitPreviewContent
      : note?.content || '';

  const activeFindQuery = findOpen ? findQuery.trim() : '';

  const baseRenderedHtml = useMemo(
    () => (note && !isCode ? renderMarkdown(previewSourceContent) : ''),
    [note, isCode, previewSourceContent]
  );

  const highlightedMarkdown = useMemo(
    () => highlightHtmlMatches(baseRenderedHtml, activeFindQuery),
    [baseRenderedHtml, activeFindQuery]
  );
  const renderedHtml = highlightedMarkdown.html;

  const highlightedCode = useMemo(() => {
    if (!note || !isCode) {
      return { lines: [] as Array<Array<{ text: string; matchIndex: number | null }>>, count: 0 };
    }
    const rawLines = previewSourceContent.split('\n');
    let nextIdx = 0;
    const lines = rawLines.map((line) => {
      const res = splitLineForHighlight(line, activeFindQuery, nextIdx);
      nextIdx = res.nextIndex;
      return res.segments;
    });
    return { lines, count: nextIdx };
  }, [note, isCode, previewSourceContent, activeFindQuery]);

  const writeFindMatches = useMemo(() => {
    if (mode !== 'write' || !activeFindQuery) return [];
    const bodyText = textareaRef.current?.value ?? draftBodyRef.current;
    return findTextMatches(bodyText, activeFindQuery);
  }, [mode, activeFindQuery, previewSourceContent, draftRevision]);

  const totalFindMatches =
    mode === 'write'
      ? writeFindMatches.length
      : isCode
        ? highlightedCode.count
        : highlightedMarkdown.count;

  useEffect(() => {
    if (totalFindMatches === 0) {
      if (activeFindIndex !== 0) setActiveFindIndex(0);
    } else if (activeFindIndex >= totalFindMatches) {
      setActiveFindIndex(0);
    }
  }, [totalFindMatches, activeFindIndex]);

  useEffect(() => {
    if (!activeFindQuery || mode === 'write' || totalFindMatches === 0) return;
    const container = previewRef.current;
    if (!container) return;

    const rafId = requestAnimationFrame(() => {
      container.querySelectorAll('.zhiwu-find-hit-active').forEach((el) => {
        el.classList.remove('zhiwu-find-hit-active');
      });
      const target = container.querySelector(
        `[data-find-index="${activeFindIndex}"]`
      ) as HTMLElement | null;
      if (target) {
        target.classList.add('zhiwu-find-hit-active');
        target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeFindQuery, activeFindIndex, totalFindMatches, mode, renderedHtml, highlightedCode]);

  const writeFindMatchesRef = useRef(writeFindMatches);
  writeFindMatchesRef.current = writeFindMatches;

  useEffect(() => {
    hasWriteJumpedRef.current = false;
  }, [activeFindQuery, note?.path, mode]);

  useEffect(() => {
    if (!activeFindQuery || mode !== 'write') return;
    const matches = writeFindMatchesRef.current;
    if (matches.length === 0) return;
    const hit = matches[activeFindIndex];
    if (!hit) return;
    const ta = textareaRef.current;
    if (!ta) return;
    if (document.activeElement === ta) return;
    // 更新选区并滚动到匹配行，但不抢走查找框焦点，避免连按 Enter 误删正文
    ta.setSelectionRange(hit.start, hit.end);
    const totalLines = Math.max(1, ta.value.split('\n').length);
    const lineRatio = totalLines > 1 ? (hit.line - 1) / (totalLines - 1) : 0;
    const targetScroll = Math.max(
      0,
      Math.round(lineRatio * ta.scrollHeight - ta.clientHeight * 0.35)
    );
    ta.scrollTop = targetScroll;
  }, [activeFindQuery, activeFindIndex, mode]);

  const jumpToFindMatch = useCallback(
    (delta: number) => {
      if (totalFindMatches === 0) return;
      hasWriteJumpedRef.current = true;
      const nextIdx = (activeFindIndex + delta + totalFindMatches) % totalFindMatches;
      setActiveFindIndex(nextIdx);
    },
    [totalFindMatches, activeFindIndex]
  );

  // Resolve relative images from private GitHub repos using user token
  useEffect(() => {
    const container = previewRef.current;
    if (!container || !githubConfig) return;
    let cancelled = false;
    const notePath = note?.path;
    const imgs = Array.from(container.querySelectorAll('img'));
    for (const img of imgs) {
      const rawSrc = img.getAttribute('src') || '';
      if (!rawSrc || /^https?:|^data:|^blob:/i.test(rawSrc)) continue;
      const candidates = resolveRepoAssetCandidates(rawSrc, notePath);
      if (candidates.length === 0) continue;
      (async () => {
        for (const candidate of candidates) {
          if (cancelled) return;
          const dataUrl = await fetchRepoImageDataUrl(githubConfig, candidate);
          if (cancelled) return;
          if (dataUrl) {
            img.src = dataUrl;
            return;
          }
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [renderedHtml, githubConfig, mode, note?.path]);

  const wordCount = useMemo(() => {
    if (isEditing) return draftWordCount;
    if (!note) return 0;
    const countSource = isCode ? note.content : parseNoteFrontmatter(note.content).body;
    return countSource.replace(/\s+/g, '').length;
  }, [isEditing, draftWordCount, note, isCode]);

  const readingMinutes = useMemo(
    () => (note ? estimateReadingMinutes(note.content) : 1),
    [note]
  );

  // Helper to apply a programmatic edit to the uncontrolled textarea cleanly
  const replaceTextareaRange = (
    nextValue: string,
    selStart: number,
    selEnd: number
  ) => {
    const el = textareaRef.current;
    if (!el) return;
    if (historyDebounceRef.current) {
      commitHistorySnapshot(el.value, el.selectionStart, el.selectionEnd);
    }
    const wasFocused = document.activeElement === el;
    el.value = nextValue;
    draftBodyRef.current = nextValue;
    if (wasFocused) {
      el.setSelectionRange(selStart, selEnd);
    }
    markDraftDirty({ recordHistory: false });
    commitHistorySnapshot(nextValue, selStart, selEnd);
    if (!wasFocused) {
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(selStart, selEnd);
      });
    }
  };

  // Line-start prefix toggle/apply (## , - , 1. , - [ ] , > ) — zero placeholder text,
  // always modifies the start of the current line(s) where the cursor sits.
  const applyLinePrefix = (prefix: string) => {
    const el = textareaRef.current;
    if (!el || !note) return;
    const res = applyLinePrefixEdit(el.value, el.selectionStart, el.selectionEnd, prefix);
    replaceTextareaRange(res.value, res.selectionStart, res.selectionEnd);
  };

  // Inline / block wrapper (** , == , ` , ```) — zero placeholder text
  const wrapSelection = (before: string, after = '') => {
    const el = textareaRef.current;
    if (!el || !note) return;
    const res = wrapSelectionEdit(el.value, el.selectionStart, el.selectionEnd, before, after);
    replaceTextareaRange(res.value, res.selectionStart, res.selectionEnd);
  };

  const toggleWrap = (before: string, after = '') => {
    const el = textareaRef.current;
    if (!el || !note) return;
    const res = toggleWrapEdit(el.value, el.selectionStart, el.selectionEnd, before, after);
    replaceTextareaRange(res.value, res.selectionStart, res.selectionEnd);
  };

  const toggleDivider = () => {
    const el = textareaRef.current;
    if (!el || !note) return;
    const res = toggleDividerEdit(el.value, el.selectionStart, el.selectionEnd);
    replaceTextareaRange(res.value, res.selectionStart, res.selectionEnd);
  };

  const insertLink = () => {
    const el = textareaRef.current;
    if (!el || !note) return;
    const res = insertLinkEdit(el.value, el.selectionStart, el.selectionEnd);
    replaceTextareaRange(res.value, res.selectionStart, res.selectionEnd);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!note) return;
    const el = e.currentTarget;

    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.nativeEvent.isComposing) {
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if (key === 'y' && e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        handleRedo();
        return;
      }
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const res = wrapSelectionEdit(el.value, el.selectionStart, el.selectionEnd, '  ');
      replaceTextareaRange(res.value, res.selectionStart, res.selectionEnd);
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      const res = applySmartEnterEdit(el.value, el.selectionStart, el.selectionEnd);
      if (res) {
        e.preventDefault();
        replaceTextareaRange(res.value, res.selectionStart, res.selectionEnd);
      }
    }
  };

  const handleImageFile = async (file: File) => {
    if (!note) return;
    if (!githubConfig || !navigator.onLine) {
      onToast('请先在设置里连接 GitHub 仓库后再传图');
      return;
    }
    const targetPath = note.path;
    setUploadingImage(true);
    try {
      const base64 = await fileToBase64(file);
      const nameExt = file.name.includes('.')
        ? file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '')
        : '';
      const mimeExtMap: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
        'image/svg+xml': 'svg',
        'image/heic': 'heic',
        'image/heif': 'heif',
        'image/avif': 'avif',
      };
      const ext = nameExt || mimeExtMap[file.type] || 'png';
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
        now.getDate()
      ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(
        now.getMinutes()
      ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
      const rand = Math.random().toString(36).slice(2, 6);
      const assetPath = `assets/img-${stamp}-${rand}.${ext}`;
      await uploadBinaryToGitHub(githubConfig, assetPath, base64);
      const markdownImg = `![](${assetPath})\n`;
      if (activeNotePathRef.current === targetPath && isEditingRef.current) {
        wrapSelection(markdownImg);
        onToast('图片已存进仓库');
      } else {
        try {
          await navigator.clipboard.writeText(markdownImg.trim());
          onToast('已切离原笔记，图片链接已复制到剪贴板');
        } catch {
          onToast(`图片已存进仓库：${assetPath}`);
        }
      }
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
        return;
      }
    }
    if (historyDebounceRef.current) {
      commitHistorySnapshot();
    }
    pendingImmediateHistoryRef.current = true;
  };

  const handlePreviewClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!note) return;
    const target = e.target as HTMLElement;

    if (target.tagName === 'INPUT' && target.classList.contains('zhiwu-task-checkbox')) {
      const idx = Number(target.getAttribute('data-task-index'));
      if (!Number.isNaN(idx)) {
        const baseContent = mode === 'split' ? getCurrentDraftFullContent() : note.content;
        const toggled = toggleMarkdownTask(baseContent, idx);
        const updated = !isCode && toggled.trim() ? upsertNoteTimestamps(toggled) : toggled;
        if (mode === 'split') {
          syncDomFromContent(updated, isCode);
        }
        await onChangeContent(note.path, updated);
      }
      return;
    }

    const copyBtn = target.closest('[data-copy-code="1"]') as HTMLElement | null;
    if (copyBtn) {
      const wrap = copyBtn.closest('.zhiwu-code-wrap');
      const code = wrap?.querySelector('code')?.textContent || '';
      if (code) {
        try {
          await navigator.clipboard.writeText(code);
          copyBtn.innerHTML =
            '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#10b981" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><path d="M20 6 9 17l-5-5"/></svg>';
          window.setTimeout(() => {
            copyBtn.innerHTML =
              '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
          }, 1500);
        } catch {
          onToast('复制失败');
        }
      }
    }
  };

  const handleCopyFilePath = async () => {
    if (!note) return;
    const fullPath = formatRepoFilePath(note.path, githubConfig?.repo);
    try {
      await navigator.clipboard.writeText(fullPath);
      onToast('已复制文件路径');
    } catch {
      onToast('复制失败');
    }
  };

  const handleCopyMarkdown = async () => {
    if (!note) return;
    const contentToCopy = isEditing && dirtyRef.current ? getCurrentDraftFullContent() : note.content;
    try {
      await navigator.clipboard.writeText(contentToCopy);
      onToast('已复制全文 Markdown');
    } catch {
      onToast('复制失败');
    }
  };

  const handleDownloadMarkdown = () => {
    if (!note) return;
    const contentToSave = isEditing && dirtyRef.current ? getCurrentDraftFullContent() : note.content;
    const blob = new Blob([contentToSave], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const baseName = getNoteDisplayTitle(note.path, contentToSave);
    a.download = isCode ? baseName : `${baseName}.md`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const startRename = () => {
    if (!note) return;
    const isCodeRepo = githubConfig?.repoMode === 'code';
    const fileName = note.path.split('/').pop() || note.path;
    if (!isCodeRepo && isAutoDraftPath(note.path)) {
      setDraftPath('');
    } else {
      setDraftPath(isCodeRepo ? fileName : fileName.replace(/\.(md|markdown|txt)$/i, ''));
    }
    setIsRenaming(true);
  };

  const commitRename = async () => {
    if (!note) return;
    setIsRenaming(false);
    const isCodeRepo = githubConfig?.repoMode === 'code';
    const finalPath = resolveNoteRenamePath(note.path, draftPath, isCodeRepo ? 'code' : 'notes');
    if (finalPath && finalPath !== note.path) {
      await flushDraft();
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
    ? '本地保存'
    : note?.syncError
      ? `同步失败：${note.syncError}`
      : note?.status === 'conflict'
        ? '同步冲突'
        : isSyncing
          ? '同步中'
          : (isEditing && isDraftDirty) || note?.status === 'dirty' || note?.status === 'local-only'
            ? '待同步'
            : '已同步';

  const syncDotClass =
    note?.syncError || note?.status === 'conflict'
      ? 'bg-red-500'
      : isSyncing
        ? 'bg-paper-muted animate-pulse'
        : isEditing && isDraftDirty
          ? 'bg-amber-400'
          : githubConfig && note?.status === 'synced'
            ? 'bg-emerald-500'
            : 'bg-paper-muted/55';

  const currentFolderLabel = note?.path.includes('/')
    ? note.path.split('/').slice(0, -1).join('/')
    : githubConfig?.repoMode === 'code'
      ? '根目录'
      : 'one';

  if (!note) {
    return (
      <div className="flex-1 flex flex-col min-h-[100dvh] md:h-full min-w-0">
        <header className="md:hidden fixed top-0 left-0 right-0 z-30 zhiwu-mobile-header">
          <div className="px-3 pb-2 flex items-center justify-between min-h-[44px]">
            <button
              type="button"
              onClick={onOpenDrawer}
              className="w-10 h-10 -ml-1 flex items-center justify-center rounded-xl text-paper-ink active:bg-paper-sub"
              aria-label="打开目录"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="font-bold text-[15px]">纸坞</span>
            <button
              type="button"
              onClick={onCreateNote}
              className="w-10 h-10 -mr-1 flex items-center justify-center rounded-xl text-paper-accent active:bg-paper-sub"
              aria-label="新建笔记"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </header>
        <div className="flex-1 flex flex-col items-center justify-center text-paper-muted text-sm px-6 text-center gap-4">
          <img
            src="/icons/icon-192.png?v=5"
            alt="纸坞"
            className="w-14 h-14 rounded-2xl opacity-90 shadow-md"
          />
          <button
            type="button"
            onClick={onCreateNote}
            className="btn-primary px-5 py-2.5 text-sm font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>新建第一篇笔记</span>
          </button>
        </div>
      </div>
    );
  }

  const mobileWriteShellStyle: React.CSSProperties | undefined =
    isMobileWrite && viewportBox
      ? {
          position: 'fixed',
          left: 0,
          right: 0,
          top: `${viewportBox.top}px`,
          height: `${viewportBox.height}px`,
          overflow: 'hidden',
          backgroundColor: 'var(--paper-bg)',
          zIndex: 20,
        }
      : undefined;

  return (
    <div
      style={mobileWriteShellStyle}
      className={`flex-1 flex flex-col min-w-0 ${
        isMobileWrite ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh] md:h-full'
      }`}
    >
      {/* ====================================================================
          MOBILE TOP BAR
          In read mode: fixed top bar over window scroll.
          In write mode: static flex header inside the locked visualViewport box.
          ==================================================================== */}
      <header
        ref={mobileHeaderRef}
        className={`md:hidden z-30 zhiwu-mobile-header ${
          isMobileWrite ? 'shrink-0' : 'fixed top-0 left-0 right-0'
        }`}
      >
        <div className="px-3 pb-2 flex items-center justify-between gap-1.5 min-h-[44px]">
          <button
            type="button"
            onClick={async () => {
              await flushDraft();
              onOpenDrawer();
            }}
            className="w-9 h-9 -ml-1 flex items-center justify-center rounded-xl text-paper-ink active:bg-paper-sub shrink-0"
            aria-label="打开目录"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex-1 min-w-0 flex items-center">
            {isRenaming ? (
              <div className="flex items-center gap-1 w-full">
                <input
                  type="text"
                  autoFocus
                  value={draftPath}
                  onChange={(e) => setDraftPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) commitRename();
                    if (e.key === 'Escape') setIsRenaming(false);
                  }}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={commitRename}
                  placeholder="输入文件名"
                  className="w-full px-2.5 py-1 text-[16px] rounded-lg bg-paper-surface border border-paper-accent focus:outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={commitRename}
                  className="btn-primary w-10 h-10 md:w-8 md:h-8 flex items-center justify-center shrink-0"
                >
                  <Check className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${syncDotClass}`}
                  title={syncBadgeLabel}
                  aria-label={syncBadgeLabel}
                />
                <button
                  type="button"
                  onClick={startRename}
                  className={`min-w-0 truncate py-1 px-0.5 flex items-center gap-1.5 text-left transition-[opacity,transform] duration-200 ${
                    showMobileHeaderTitle
                      ? 'opacity-100 translate-y-0'
                      : 'opacity-0 translate-y-1 pointer-events-none'
                  }`}
                  aria-hidden={!showMobileHeaderTitle}
                  tabIndex={showMobileHeaderTitle ? 0 : -1}
                  title={syncBadgeLabel}
                >
                  <span className="text-[14.5px] font-semibold truncate text-paper-ink">
                    {getNoteDisplayTitle(note.path, note.content)}
                  </span>
                  {isPinned && <Star className="w-3 h-3 text-paper-accent fill-current shrink-0" />}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {mode === 'write' ? (
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleUndo}
                  disabled={!historyFlags.canUndo}
                  className="w-8 h-9 flex items-center justify-center rounded-full text-paper-ink active:bg-paper-sub disabled:opacity-30 transition-colors"
                  aria-label="撤销"
                  title="撤销 (Ctrl+Z)"
                >
                  <Undo2 className="w-[17px] h-[17px]" strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleRedo}
                  disabled={!historyFlags.canRedo}
                  className="w-8 h-9 flex items-center justify-center rounded-full text-paper-ink active:bg-paper-sub disabled:opacity-30 transition-colors"
                  aria-label="重做"
                  title="重做 (Ctrl+Shift+Z)"
                >
                  <Redo2 className="w-[17px] h-[17px]" strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="h-9 px-2 rounded-full text-[14.5px] font-medium text-paper-muted active:bg-paper-sub transition-colors"
                  aria-label="取消编辑"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMode('read')}
                  className="h-9 px-2.5 rounded-full text-[15px] font-semibold text-paper-accent active:bg-paper-sub transition-colors"
                  aria-label="完成编辑"
                >
                  完成
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onCreateNote}
                className="w-9 h-9 flex items-center justify-center rounded-full text-paper-ink active:bg-paper-sub transition"
                title={`在「${currentFolderLabel}」下新建笔记`}
                aria-label="新建笔记"
              >
                <Plus className="w-[19px] h-[19px]" strokeWidth={1.9} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setActionSheetOpen(true)}
              className="w-9 h-9 -mr-1 flex items-center justify-center rounded-xl text-paper-muted active:bg-paper-sub"
              aria-label="更多操作"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* ====================================================================
          DESKTOP TOP BAR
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
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) commitRename();
                  if (e.key === 'Escape') setIsRenaming(false);
                }}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={commitRename}
                placeholder="输入文件名（含 / 可移动目录）"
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
              title={`点击修改标题或移动目录 · ${syncBadgeLabel}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncDotClass}`} />
              {note.path.includes('/') && (
                <span className="text-xs text-paper-muted truncate">
                  {note.path.split('/').slice(0, -1).join(' / ')} /
                </span>
              )}
              <span className="text-sm font-semibold truncate text-paper-ink group-hover:text-paper-accent transition-colors">
                {getNoteDisplayTitle(note.path, note.content)}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isEditing && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleUndo}
                disabled={!historyFlags.canUndo}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-paper-muted transition-colors"
                aria-label="撤销"
                title="撤销 (Ctrl/⌘+Z)"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleRedo}
                disabled={!historyFlags.canRedo}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-paper-muted transition-colors"
                aria-label="重做"
                title="重做 (Ctrl/⌘+Shift+Z)"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </div>
          )}
          {isEditing && isDraftDirty && (
            <button
              type="button"
              onClick={handleCancelEdit}
              className="px-2.5 py-1 rounded-lg text-xs font-medium text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition-colors"
              title="放弃本次修改并退出编辑"
            >
              取消
            </button>
          )}
          <div className="flex items-center rounded-xl bg-paper-sub p-0.5 border border-paper-border">
            <button
              type="button"
              onClick={() => onChangeMode('read')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border-[0.5px] transition-colors ${
                mode === 'read'
                  ? 'bg-paper-surface text-paper-ink border-paper-border'
                  : 'border-transparent text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>阅读</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('write')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border-[0.5px] transition-colors ${
                mode === 'write'
                  ? 'bg-paper-surface text-paper-ink border-paper-border'
                  : 'border-transparent text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>编辑</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('split')}
              className={`hidden lg:flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border-[0.5px] transition-colors ${
                mode === 'split'
                  ? 'bg-paper-surface text-paper-ink border-paper-border'
                  : 'border-transparent text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Columns className="w-3.5 h-3.5" />
              <span>分屏</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => openFindBar()}
            className={`w-8 h-8 flex items-center justify-center rounded-lg transition ${
              findOpen
                ? 'text-paper-accent bg-paper-accentSoft'
                : 'text-paper-muted hover:text-paper-ink hover:bg-paper-sub'
            }`}
            title="页内查找 (⌘F / Ctrl+F)"
            aria-label="页内查找"
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onCreateNote}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub transition"
            title={`在「${currentFolderLabel}」下新建笔记`}
          >
            <Plus className="w-4 h-4" />
          </button>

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
              onClick={async () => {
                await flushDraft();
                onSync();
              }}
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

      {/* IN-NOTE FIND BAR (Mobile PWA + Desktop Ctrl/Cmd+F) */}
      {findOpen && (
        <div
          className={`${
            isMobileWrite
              ? 'shrink-0 px-3 py-2 border-b border-paper-border bg-paper-bg'
              : 'fixed md:static top-[calc(env(safe-area-inset-top,0px)+52px)] left-0 right-0 z-30 px-3 md:px-6 py-2 bg-paper-bg border-b border-paper-border'
          }`}
        >
          <div className="max-w-[700px] mx-auto flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-paper-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={findInputRef}
                type="search"
                enterKeyHint="search"
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value);
                  setActiveFindIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    jumpToFindMatch(e.shiftKey ? -1 : 1);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    closeFindBar();
                  }
                }}
                placeholder="页内查找..."
                className="w-full pl-8 pr-16 py-1.5 rounded-full bg-paper-sub text-[14px] md:text-[13px] text-paper-ink placeholder:text-paper-muted border-[0.5px] border-paper-border focus:outline-none focus:border-paper-accent"
              />
              {findQuery.trim() && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11.5px] text-paper-muted tabular-nums pointer-events-none">
                  {totalFindMatches > 0 ? `${activeFindIndex + 1} / ${totalFindMatches}` : '0 / 0'}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => jumpToFindMatch(-1)}
              disabled={totalFindMatches === 0}
              className="w-9 h-9 md:w-7 md:h-7 rounded-full flex items-center justify-center text-paper-ink hover:bg-paper-sub active:bg-paper-sub disabled:opacity-35 transition shrink-0"
              aria-label="上一处"
              title="上一处 (Shift+Enter)"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => jumpToFindMatch(1)}
              disabled={totalFindMatches === 0}
              className="w-9 h-9 md:w-7 md:h-7 rounded-full flex items-center justify-center text-paper-ink hover:bg-paper-sub active:bg-paper-sub disabled:opacity-35 transition shrink-0"
              aria-label="下一处"
              title="下一处 (Enter)"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={closeFindBar}
              className="w-9 h-9 md:w-7 md:h-7 rounded-full flex items-center justify-center text-paper-muted hover:text-paper-ink hover:bg-paper-sub active:bg-paper-sub transition shrink-0"
              aria-label="关闭查找"
              title="关闭 (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Per-Note Sync Error Banner */}
      {note.syncError && note.status !== 'conflict' && (
        <div
          className={`bg-red-500/12 border-b border-red-500/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 ${
            isMobileWrite ? '' : findOpen ? 'mt-[calc(env(safe-area-inset-top,0px)+106px)] md:mt-0' : 'mt-[calc(env(safe-area-inset-top,0px)+54px)] md:mt-0'
          }`}
        >
          <div className="flex items-center gap-2 text-red-700 dark:text-red-300 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="break-all">同步失败：{note.syncError}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                await flushDraft();
                onSync();
              }}
              className="btn-primary px-2.5 py-1 font-medium"
            >
              重试
            </button>
            <button
              type="button"
              onClick={async () => {
                await flushDraft();
                onResolveSyncIssue(note.path, 'force-push');
              }}
              className="btn-ghost px-2.5 py-1 font-medium"
            >
              覆盖云端
            </button>
            <button
              type="button"
              onClick={() => onResolveSyncIssue(note.path, 'use-remote')}
              className="btn-ghost px-2.5 py-1 font-medium"
            >
              采用云端
            </button>
          </div>
        </div>
      )}

      {/* Conflict Resolution Banner */}
      {note.status === 'conflict' && (
        <div
          className={`bg-amber-500/15 border-b border-amber-500/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 ${
            isMobileWrite ? '' : findOpen ? 'mt-[calc(env(safe-area-inset-top,0px)+106px)] md:mt-0' : 'mt-[calc(env(safe-area-inset-top,0px)+54px)] md:mt-0'
          }`}
        >
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>这篇笔记在另一台设备也被改过，两边内容都已保留：</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                await flushDraft();
                onResolveConflict(note.path, 'keep-local');
              }}
              className="btn-primary px-2.5 py-1 font-medium"
            >
              保留当前
            </button>
            <button
              type="button"
              onClick={() => {
                discardDraft();
                onResolveConflict(note.path, 'use-remote');
              }}
              className="btn-ghost px-2.5 py-1 font-medium"
            >
              采用云端
            </button>
            <button
              type="button"
              onClick={async () => {
                await flushDraft();
                dirtyRef.current = false;
                onResolveConflict(note.path, 'save-both');
              }}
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
      <div
        className={`flex-1 flex flex-col md:flex-row ${
          isMobileWrite ? 'min-h-0 overflow-hidden' : 'md:min-h-0 md:overflow-hidden'
        }`}
      >
        {/* WRITE PANE: Always mounted so iOS Safari can synchronously focus the existing textarea on double-tap */}
        <div
          aria-hidden={!isEditing}
          className={
            isEditing
              ? `flex-1 flex flex-col min-h-0 overflow-hidden ${
                  mode === 'split' ? 'border-r border-paper-border' : ''
                }`
              : 'fixed top-0 left-0 w-px h-px opacity-0 pointer-events-none overflow-hidden -z-10'
          }
        >
          <div
            className={`flex-1 min-h-0 flex flex-col w-full ${widthClass} mx-auto px-5 md:px-12 pt-3 md:pt-7`}
          >
            {/* Pure Markdown Textarea — the ONLY editor surface */}
            <textarea
              ref={textareaRef}
              tabIndex={isEditing ? 0 : -1}
              defaultValue={draftBodyRef.current}
              onInput={() => markDraftDirty()}
              onFocus={(e) => {
                const el = e.currentTarget;
                if (isMobileWrite) {
                  window.scrollTo(0, 0);
                  requestAnimationFrame(() => scrollTextareaCaretIntoView(el));
                }
              }}
              onKeyDown={handleTextareaKeyDown}
              onPaste={handlePaste}
              spellCheck={false}
              className={`flex-1 min-h-0 w-full resize-none overflow-y-auto overscroll-contain bg-transparent text-paper-ink placeholder:text-paper-muted leading-[1.65] pb-10 md:pb-12 focus:outline-none ${fontClass} ${
                isEditing ? editorTextSize : 'text-[16px]'
              }`}
            />
          </div>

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

          {/* Static Flex Markdown Toolbar (always sits flush above iOS keyboard, zero overlay) */}
          {isEditing && (
            <div
              data-spirit-perch="toolbar"
              className="shrink-0 flex items-center justify-between gap-2 px-2.5 md:px-6 py-1.5 border-t-[0.5px] border-paper-border"
              style={{
                backgroundColor: 'var(--paper-bg-solid)',
                paddingBottom:
                  isMobileWrite && viewportBox && viewportBox.height < window.innerHeight - 100
                    ? '6px'
                    : 'max(8px, env(safe-area-inset-bottom, 0px))',
              }}
            >
              <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar flex-1">
                {(
                  [
                    { title: '标题 (##)', icon: Hash, onClick: () => applyLinePrefix('## ') },
                    { title: '加粗 (**)', icon: Bold, onClick: () => toggleWrap('**', '**') },
                    { title: '高亮 (==)', icon: Highlighter, onClick: () => toggleWrap('==', '==') },
                    { title: '无序列表 (-)', icon: List, onClick: () => applyLinePrefix('- ') },
                    { title: '有序列表 (1.)', icon: ListOrdered, onClick: () => applyLinePrefix('1. ') },
                    { title: '待办清单 (- [ ])', icon: CheckSquare, onClick: () => applyLinePrefix('- [ ] ') },
                    { title: '引用 (>)', icon: Quote, onClick: () => applyLinePrefix('> ') },
                    { title: '行内代码 (`)', icon: Code, onClick: () => toggleWrap('`', '`') },
                    { title: '代码块 (```)', icon: Terminal, onClick: () => toggleWrap('```\n', '\n```') },
                    { title: '分割线 (---)', icon: Minus, onClick: toggleDivider },
                    { title: '插入链接', icon: Link2, onClick: insertLink },
                    {
                      key: 'image',
                      title: uploadingImage ? '图片上传中...' : '插入图片',
                      icon: uploadingImage ? RefreshCw : ImagePlus,
                      onClick: () => imageInputRef.current?.click(),
                      disabled: uploadingImage,
                      spin: uploadingImage,
                    },
                  ] as const
                ).map(({ title, icon: Icon, onClick, ...rest }) => (
                  <button
                    key={'key' in rest ? rest.key : title}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={onClick}
                    disabled={'disabled' in rest ? rest.disabled : false}
                    className="h-9 min-w-[38px] px-2 rounded-lg flex items-center justify-center text-paper-ink hover:bg-paper-sub active:bg-paper-sub disabled:opacity-40 shrink-0"
                    title={title}
                    aria-label={title}
                  >
                    <Icon className={`w-4 h-4 ${'spin' in rest && rest.spin ? 'animate-spin' : ''}`} />
                  </button>
                ))}
              </div>
              <span className="hidden sm:inline text-[11px] text-paper-muted shrink-0 tabular-nums">
                {uploadingImage ? '图片上传中...' : `${wordCount} 字`}
              </span>
            </div>
          )}
        </div>

        {/* READ / PREVIEW PANE */}
        {(mode === 'read' || mode === 'split') && (
          <div
            ref={previewRef}
            className={`flex-1 md:overflow-y-auto px-5 md:px-14 ${
              findOpen
                ? 'pt-[calc(env(safe-area-inset-top,0px)+120px)]'
                : 'pt-[calc(env(safe-area-inset-top,0px)+68px)]'
            } md:pt-10 pb-[calc(44px+env(safe-area-inset-bottom,0px))] md:pb-16`}
            onTouchStart={(e) => {
              if (mode !== 'read' || e.touches.length !== 1) {
                previewTouchStartRef.current = null;
                return;
              }
              const target = e.target as HTMLElement | null;
              if (target?.closest('a, button, input, [data-copy-code="1"]')) {
                previewTouchStartRef.current = null;
                return;
              }
              const t = e.touches[0];
              previewTouchStartRef.current = {
                x: t.clientX,
                y: t.clientY,
                t: performance.now(),
                moved: false,
              };
            }}
            onTouchMove={(e) => {
              const st = previewTouchStartRef.current;
              if (!st || e.touches.length !== 1) return;
              const t = e.touches[0];
              if (Math.abs(t.clientX - st.x) > 12 || Math.abs(t.clientY - st.y) > 12) {
                st.moved = true;
              }
            }}
            onTouchEnd={(e) => {
              const st = previewTouchStartRef.current;
              previewTouchStartRef.current = null;
              if (mode !== 'read' || !st || st.moved) {
                lastPreviewTapRef.current = null;
                return;
              }
              const now = performance.now();
              // 长按（>260ms）属于选字复制，不算轻点
              if (now - st.t > 260) {
                lastPreviewTapRef.current = null;
                return;
              }
              const sel = window.getSelection?.();
              if (sel && !sel.isCollapsed && sel.toString().length > 0) {
                lastPreviewTapRef.current = null;
                return;
              }
              const touch = e.changedTouches[0];
              if (!touch) return;
              const prev = lastPreviewTapRef.current;
              if (
                prev &&
                now - prev.t <= 320 &&
                Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) <= 28
              ) {
                lastPreviewTapRef.current = null;
                lastTouchDoubleTapAtRef.current = now;
                e.preventDefault();
                enterEditAtPoint(e.target as HTMLElement | null, touch.clientX, touch.clientY);
              } else {
                lastPreviewTapRef.current = { x: touch.clientX, y: touch.clientY, t: now };
              }
            }}
            onDoubleClick={(e) => {
              if (mode !== 'read') return;
              if (performance.now() - lastTouchDoubleTapAtRef.current < 500) return;
              if ((e.target as HTMLElement | null)?.closest('a, button, input, [data-copy-code="1"]')) {
                return;
              }
              enterEditAtPoint(e.target as HTMLElement | null, e.clientX, e.clientY);
            }}
          >
            <div className={`${widthClass} mx-auto`}>
              {isCode ? (
                <div className="rounded-[20px] border-[0.5px] border-paper-border bg-paper-surface overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-paper-sub/70 border-b border-paper-border">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-full bg-paper-surface border border-paper-border text-[11px] font-semibold text-paper-ink shrink-0">
                        {getCodeLanguageLabel(note.path)}
                      </span>
                      <span className="text-[12px] font-mono text-paper-muted truncate">
                        {note.path}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyMarkdown}
                      aria-label="复制代码"
                      title="复制代码"
                      className="w-7 h-7 rounded-lg bg-paper-surface border border-paper-border flex items-center justify-center text-paper-muted hover:text-paper-ink hover:bg-paper-sub active:scale-95 transition shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="overflow-x-auto py-3">
                    <table className="w-full border-collapse font-mono text-[12.5px] md:text-[13px] leading-[1.62] text-paper-ink">
                      <tbody>
                        {highlightedCode.lines.map((segments, i) => (
                          <tr key={i} className="hover:bg-paper-sub/45">
                            <td className="select-none text-right align-top pl-3 pr-3 text-[11px] text-paper-muted/65 tabular-nums w-[1%] whitespace-nowrap">
                              {i + 1}
                            </td>
                            <td className="pr-4 whitespace-pre align-top">
                              {segments.length === 1 && segments[0].text === ''
                                ? ' '
                                : segments.map((seg, j) =>
                                    seg.matchIndex !== null ? (
                                      <mark
                                        key={j}
                                        className="zhiwu-find-hit"
                                        data-find-index={seg.matchIndex}
                                      >
                                        {seg.text}
                                      </mark>
                                    ) : (
                                      <React.Fragment key={j}>{seg.text}</React.Fragment>
                                    )
                                  )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : previewSourceContent.trim() ? (
                <article
                  onClick={handlePreviewClick}
                  className={`prose-zhiwu ${sizeClass} ${fontClass}`}
                  dangerouslySetInnerHTML={{ __html: renderedHtml }}
                />
              ) : (
                <div
                  onClick={() => onChangeMode('write')}
                  className="py-16 text-center text-paper-muted text-sm cursor-pointer"
                >
                  空白笔记，点这里开始写...
                </div>
              )}

              <footer className="mt-12 pt-4 border-t border-paper-border flex items-center justify-between text-[11.5px] text-paper-muted tabular-nums">
                <span>
                  {isCode
                    ? `${previewSourceContent.split('\n').length} 行 · ${getCodeLanguageLabel(note.path)} · ${currentFolderLabel}`
                    : `${wordCount} 字 · 约 ${readingMinutes} 分钟 · ${currentFolderLabel}`}
                </span>
              </footer>
            </div>
          </div>
        )}
      </div>

      {/* Action Sheet */}
      {actionSheetOpen && (
        <ActionSheet
          title={getNoteDisplayTitle(note.path, note.content)}
          currentFolder={note.path.includes('/') ? note.path.split('/').slice(0, -1).join('/') : ''}
          folders={availableFolders}
          isPinned={isPinned}
          hasGitHubConfig={!!githubConfig}
          isSyncing={isSyncing}
          onOpenFind={() => openFindBar()}
          onTogglePin={() => onTogglePin(note.path)}
          onMoveToFolder={(targetFolder) => void onMoveNote(note.path, targetFolder)}
          onSync={async () => {
            await flushDraft();
            onSync();
          }}
          onCopyFilePath={handleCopyFilePath}
          onCopyMarkdown={handleCopyMarkdown}
          onDownloadMarkdown={handleDownloadMarkdown}
          onDelete={() => onDeleteNote(note.path)}
          onClose={() => setActionSheetOpen(false)}
        />
      )}
    </div>
  );
};
