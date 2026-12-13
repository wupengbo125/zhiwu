import React from 'react';
import { ListTree, X } from 'lucide-react';
import type { HeadingItem } from '../types';

interface TocPanelProps {
  headings: HeadingItem[];
  onJump: (id: string) => void;
  onClose: () => void;
}

export const TocPanel: React.FC<TocPanelProps> = ({ headings, onJump, onClose }) => {
  return (
    <aside className="w-56 xl:w-60 shrink-0 h-full border-l border-paper-border bg-paper-sidebar/75 backdrop-blur-md flex flex-col">
      <div className="flex items-center justify-between px-4 h-12 border-b border-paper-border shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-paper-muted">
          <ListTree className="w-3.5 h-3.5" />
          <span>文档大纲</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub/70"
          title="隐藏大纲"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-0.5">
        {headings.length === 0 ? (
          <div className="text-xs text-paper-muted py-6 text-center leading-relaxed">
            暂无小标题
            <br />
            用 # 或 ## 即可生成目录
          </div>
        ) : (
          headings.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => onJump(h.id)}
              className="w-full text-left py-1.5 px-2 rounded-lg text-xs text-paper-muted hover:text-paper-ink hover:bg-paper-sub/70 transition truncate"
              style={{ paddingLeft: `${8 + (h.level - 1) * 12}px` }}
              title={h.text}
            >
              {h.text}
            </button>
          ))
        )}
      </div>
    </aside>
  );
};
