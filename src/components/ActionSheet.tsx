import React, { useState } from 'react';
import { Copy, Download, Edit2, RefreshCw, Star, Trash2 } from 'lucide-react';
import { BottomSheet } from './ui/BottomSheet';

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
  onDelete,
  onClose,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const runAndClose = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <BottomSheet title={title} desktopMaxWidth="md:max-w-[380px]" onClose={onClose}>
      <div className="space-y-3">
        {/* Primary Note Actions */}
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

        {/* Export / Copy Group */}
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
        </div>

        {/* Destructive Action */}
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
    </BottomSheet>
  );
};
