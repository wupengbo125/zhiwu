import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Plus, Search, Star, X } from 'lucide-react';
import type { NoteRecord } from '../types';
import { getNoteDisplayTitle, getNotePreview, parseNoteFrontmatter } from '../lib/markdown';

interface CommandPaletteProps {
  notes: NoteRecord[];
  pinnedPaths: Set<string>;
  onSelectNote: (path: string) => void;
  onCreateNoteWithName: (name: string) => void;
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  notes,
  pinnedPaths,
  onSelectNote,
  onCreateNoteWithName,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const navigatedByKeyboardRef = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const visibleNotes = useMemo(
    () => notes.filter((n) => n.status !== 'deleted'),
    [notes]
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...visibleNotes].sort((a, b) => {
      const pa = pinnedPaths.has(a.path) ? 1 : 0;
      const pb = pinnedPaths.has(b.path) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return b.updatedAt - a.updatedAt;
    });
    if (!q) return sorted.slice(0, 12);
    return sorted
      .filter(
        (n) =>
          n.path.toLowerCase().includes(q) ||
          parseNoteFrontmatter(n.content).body.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [query, visibleNotes, pinnedPaths]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (navigatedByKeyboardRef.current) {
      navigatedByKeyboardRef.current = false;
      itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      navigatedByKeyboardRef.current = true;
      setActiveIndex((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      navigatedByKeyboardRef.current = true;
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results[activeIndex]) {
        onSelectNote(results[activeIndex].path);
        onClose();
      } else if (query.trim()) {
        onCreateNoteWithName(query.trim());
        onClose();
      }
    }
  };

  const trimmedQuery = query.trim();

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl panel-card overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-paper-border">
          <Search className="w-4 h-4 text-paper-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="快速跳转笔记，或输入新标题回车直接创建..."
            className="flex-1 bg-transparent text-sm text-paper-ink placeholder:text-paper-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-paper-muted hover:text-paper-ink"
            aria-label="关闭搜索"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[52vh] overflow-y-auto p-2 space-y-0.5">
          {results.length === 0 ? (
            trimmedQuery ? (
              <button
                type="button"
                onClick={() => {
                  onCreateNoteWithName(trimmedQuery);
                  onClose();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-3 rounded-xl text-left text-sm bg-paper-accentSoft text-paper-ink hover:opacity-90"
              >
                <Plus className="w-4 h-4 text-paper-accent shrink-0" />
                <span>
                  新建笔记：<b>{trimmedQuery}</b>
                </span>
              </button>
            ) : (
              <div className="px-3 py-6 text-center text-xs text-paper-muted">
                暂无笔记，输入标题后回车即可新建
              </div>
            )
          ) : (
            results.map((note, idx) => {
              const isSelected = idx === activeIndex;
              const isPinned = pinnedPaths.has(note.path);
              return (
                <button
                  key={note.path}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelectNote(note.path);
                    onClose();
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-xl transition-colors ${
                    isSelected
                      ? 'bg-paper-accentSoft text-paper-ink'
                      : 'hover:bg-paper-sub text-paper-ink'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-paper-muted shrink-0" />
                      <span className="text-sm font-medium truncate">
                        {getNoteDisplayTitle(note.path, note.content)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {note.path.includes('/') && (
                        <span className="text-[11px] text-paper-muted">
                          {note.path.split('/').slice(0, -1).join('/')}
                        </span>
                      )}
                      {isPinned && (
                        <Star className="w-3 h-3 text-paper-accent fill-current" />
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-paper-muted truncate mt-0.5 pl-[22px]">
                    {getNotePreview(note.content)}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-paper-border bg-paper-sub flex items-center justify-between text-[11px] text-paper-muted">
          <span>↑↓ 选择 · Enter 打开 · Esc 关闭</span>
          <span>共 {visibleNotes.length} 篇</span>
        </div>
      </div>
    </div>
  );
};
