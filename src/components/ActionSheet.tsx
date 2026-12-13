import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Edit2,
  RefreshCw,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';

interface ActionSheetProps {
  title: string;
  isPinned: boolean;
  hasGitHubConfig: boolean;
  isSyncing: boolean;
  onTogglePin: () => void;
  onStartRename: () => void;
  onSync: () => void;
  onCopyMarkdown: () => void;
  onDownloadMarkdown: () => void;
  onOpenSettings: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export const ActionSheet: React.FC<ActionSheetProps> = ({
  title,
  isPinned,
  hasGitHubConfig,
  isSyncing,
  onTogglePin,
  onStartRename,
  onSync,
  onCopyMarkdown,
  onDownloadMarkdown,
  onOpenSettings,
  onDelete,
  onClose,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [entered, setEntered] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const dismissWithSlide = () => {
    setIsDragging(false);
    setEntered(false);
    window.setTimeout(onClose, 220);
  };

  const runAndClose = (fn: () => void) => {
    setIsDragging(false);
    setEntered(false);
    window.setTimeout(() => {
      onClose();
      fn();
    }, 180);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    startYRef.current = e.touches[0].clientY;
    startTimeRef.current = Date.now();
    setIsDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startYRef.current === null) return;
    const dy = e.touches[0].clientY - startYRef.current;
    setDragY(dy > 0 ? dy : 0);
  };

  const handleTouchEnd = () => {
    if (startYRef.current === null) return;
    const elapsed = Math.max(1, Date.now() - startTimeRef.current);
    const velocity = dragY / elapsed;
    const shouldClose = dragY > 80 || (dragY > 36 && velocity > 0.4);
    startYRef.current = null;
    setIsDragging(false);
    if (shouldClose) {
      dismissWithSlide();
    } else {
      setDragY(0);
    }
  };

  const backdropOpacity = entered ? Math.max(0.04, 0.34 * (1 - dragY / 320)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4"
      style={{
        backgroundColor: `rgba(0, 0, 0, ${backdropOpacity})`,
        transition: isDragging ? 'none' : 'background-color 0.22s ease',
      }}
      onClick={dismissWithSlide}
    >
      <div
        data-spirit-modal="true"
        data-spirit-perch="card"
        className="w-full md:max-w-[390px] flex flex-col rounded-t-[28px] md:rounded-[28px] zhiwu-sheet overflow-hidden"
        style={{
          transform: entered ? `translateY(${dragY}px)` : 'translateY(100%)',
          transition: isDragging ? 'none' : 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* iOS Native Top Grabber + Title + Circular X Button */}
        <div
          className="relative shrink-0 pt-2.5 pb-3 px-5 select-none touch-none cursor-grab active:cursor-grabbing"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div
            className="mx-auto w-11 h-[5px] rounded-full mb-3"
            style={{ backgroundColor: 'rgba(120, 120, 128, 0.38)' }}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[17px] font-semibold tracking-tight text-paper-ink truncate">
              {title}
            </span>
            <button
              type="button"
              onClick={dismissWithSlide}
              className="w-8 h-8 rounded-full zhiwu-pill-float flex items-center justify-center text-paper-muted hover:text-paper-ink active:scale-95 transition shrink-0"
              aria-label="关闭菜单"
            >
              <X className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* Grouped iOS Native Action Rows */}
        <div
          className="px-4 space-y-3 overflow-y-auto max-h-[75dvh]"
          style={{ paddingBottom: 'max(22px, env(safe-area-inset-bottom, 0px))' }}
        >
          {/* Primary Actions Group */}
          <div className="rounded-[20px] bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
            <button
              type="button"
              onClick={() => runAndClose(onTogglePin)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Star
                className={`w-[18px] h-[18px] ${
                  isPinned ? 'text-paper-accent fill-current' : 'text-paper-muted'
                }`}
              />
              <span>{isPinned ? '取消收藏置顶' : '收藏并置顶'}</span>
            </button>

            <button
              type="button"
              onClick={() => runAndClose(onStartRename)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Edit2 className="w-[18px] h-[18px] text-paper-muted" />
              <span>重命名 / 移动目录</span>
            </button>

            {hasGitHubConfig && (
              <button
                type="button"
                onClick={() => runAndClose(onSync)}
                disabled={isSyncing}
                className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-[18px] h-[18px] text-paper-muted ${
                    isSyncing ? 'animate-spin' : ''
                  }`}
                />
                <span>{isSyncing ? '正在同步到 GitHub...' : '立即同步'}</span>
              </button>
            )}
          </div>

          {/* Secondary Actions Group */}
          <div className="rounded-[20px] bg-paper-surface border border-paper-border overflow-hidden divide-y divide-paper-border">
            <button
              type="button"
              onClick={() => runAndClose(onCopyMarkdown)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Copy className="w-[18px] h-[18px] text-paper-muted" />
              <span>复制全文 Markdown</span>
            </button>

            <button
              type="button"
              onClick={() => runAndClose(onDownloadMarkdown)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Download className="w-[18px] h-[18px] text-paper-muted" />
              <span>导出为 .md 文件</span>
            </button>

            <button
              type="button"
              onClick={() => runAndClose(onOpenSettings)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Settings className="w-[18px] h-[18px] text-paper-muted" />
              <span>外观、灵宠与同步设置</span>
            </button>
          </div>

          {/* Destructive Group */}
          <div className="rounded-[20px] bg-paper-surface border border-paper-border overflow-hidden">
            {confirmDelete ? (
              <div className="flex items-center gap-2 p-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="flex-1 min-h-[44px] rounded-[14px] bg-paper-sub text-sm font-medium text-paper-ink active:opacity-80"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => runAndClose(onDelete)}
                  className="flex-1 min-h-[44px] rounded-[14px] bg-red-600 text-white text-sm font-semibold active:opacity-80"
                >
                  确认删除
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-red-500 hover:bg-red-500/10 active:bg-red-500/15 transition"
              >
                <Trash2 className="w-[18px] h-[18px]" />
                <span>删除这篇笔记</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
