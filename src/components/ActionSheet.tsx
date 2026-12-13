import React, { useState } from 'react';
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

  const runAndClose = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/45 p-3 md:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl panel-card overflow-hidden"
        style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-paper-border">
          <span className="text-sm font-semibold truncate pr-2">{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub shrink-0"
            aria-label="关闭菜单"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-2 space-y-0.5">
          <button
            type="button"
            onClick={() => runAndClose(onTogglePin)}
            className="w-full flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm text-paper-ink hover:bg-paper-sub transition"
          >
            <Star className={`w-4 h-4 ${isPinned ? 'text-paper-accent fill-current' : 'text-paper-muted'}`} />
            <span>{isPinned ? '取消收藏置顶' : '收藏并置顶这篇笔记'}</span>
          </button>

          <button
            type="button"
            onClick={() => runAndClose(onStartRename)}
            className="w-full flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm text-paper-ink hover:bg-paper-sub transition"
          >
            <Edit2 className="w-4 h-4 text-paper-muted" />
            <span>重命名 / 移动文件夹</span>
          </button>

          {hasGitHubConfig && (
            <button
              type="button"
              onClick={() => runAndClose(onSync)}
              disabled={isSyncing}
              className="w-full flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm text-paper-ink hover:bg-paper-sub transition disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 text-paper-muted ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? '正在同步到 GitHub...' : '立即同步到 GitHub'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => runAndClose(onCopyMarkdown)}
            className="w-full flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm text-paper-ink hover:bg-paper-sub transition"
          >
            <Copy className="w-4 h-4 text-paper-muted" />
            <span>复制全文 Markdown</span>
          </button>

          <button
            type="button"
            onClick={() => runAndClose(onDownloadMarkdown)}
            className="w-full flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm text-paper-ink hover:bg-paper-sub transition"
          >
            <Download className="w-4 h-4 text-paper-muted" />
            <span>导出为 .md 文件</span>
          </button>

          <button
            type="button"
            onClick={() => runAndClose(onOpenSettings)}
            className="w-full flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm text-paper-ink hover:bg-paper-sub transition"
          >
            <Settings className="w-4 h-4 text-paper-muted" />
            <span>外观皮肤与同步设置</span>
          </button>

          <div className="my-1.5 border-t border-paper-border" />

          {confirmDelete ? (
            <div className="flex items-center gap-2 px-2 py-1">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="flex-1 min-h-[42px] rounded-xl bg-paper-sub text-sm font-medium text-paper-ink"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => runAndClose(onDelete)}
                className="flex-1 min-h-[42px] rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                确认删除
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="w-full flex items-center gap-3 px-3.5 min-h-[44px] rounded-xl text-sm text-red-500 hover:bg-red-500/10 transition"
            >
              <Trash2 className="w-4 h-4" />
              <span>删除这篇笔记</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
