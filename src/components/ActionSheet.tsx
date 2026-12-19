import React, { useState } from 'react';
import {
  Check,
  ChevronLeft,
  Copy,
  Download,
  Folder,
  FolderInput,
  Link2,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { BottomSheet } from './ui/BottomSheet';

interface ActionSheetProps {
  title: string;
  currentFolder: string;
  folders: string[];
  isPinned: boolean;
  hasGitHubConfig: boolean;
  isSyncing: boolean;
  onOpenFind: () => void;
  onTogglePin: () => void;
  onMoveToFolder: (targetFolder: string) => void;
  onSync: () => void;
  onCopyFilePath: () => void;
  onCopyMarkdown: () => void;
  onDownloadMarkdown: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export const ActionSheet: React.FC<ActionSheetProps> = ({
  title,
  currentFolder,
  folders,
  isPinned,
  hasGitHubConfig,
  isSyncing,
  onOpenFind,
  onTogglePin,
  onMoveToFolder,
  onSync,
  onCopyFilePath,
  onCopyMarkdown,
  onDownloadMarkdown,
  onDelete,
  onClose,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [step, setStep] = useState<'actions' | 'move'>('actions');

  const runAndClose = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <BottomSheet
      title={step === 'move' ? '移动到目录' : title}
      desktopMaxWidth="md:max-w-[380px]"
      onClose={onClose}
    >
      {step === 'move' ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setStep('actions')}
            className="inline-flex items-center gap-1 text-xs font-medium text-paper-muted hover:text-paper-ink min-h-[44px] md:min-h-0 -my-2 md:my-0 px-2 -ml-2 rounded-xl"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>返回</span>
          </button>

          <div className="rounded-[20px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden divide-y divide-paper-border">
            {folders.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-paper-muted">暂无可选目录</div>
            ) : (
              folders.map((folder) => {
                const isCurrent = folder === currentFolder;
                return (
                  <button
                    key={folder}
                    type="button"
                    onClick={() => {
                      if (!isCurrent) {
                        onMoveToFolder(folder);
                      }
                      onClose();
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-4 min-h-[48px] text-[14.5px] transition text-left ${
                      isCurrent
                        ? 'bg-paper-sub/60 text-paper-ink font-semibold'
                        : 'text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Folder className="w-[17px] h-[17px] text-paper-muted shrink-0" />
                      <span className="truncate">{folder}</span>
                    </div>
                    {isCurrent && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Primary Note Actions */}
          <div className="rounded-[20px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden divide-y divide-paper-border">
            <button
              type="button"
              onClick={() => runAndClose(onOpenFind)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Search className="w-[18px] h-[18px] text-paper-muted" />
              <span>页内查找</span>
            </button>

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
              <span>{isPinned ? '取消收藏' : '收藏'}</span>
            </button>

            <button
              type="button"
              onClick={() => setStep('move')}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <FolderInput className="w-[18px] h-[18px] text-paper-muted" />
              <span>移动到目录</span>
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
          <div className="rounded-[20px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden divide-y divide-paper-border">
            <button
              type="button"
              onClick={() => runAndClose(onCopyFilePath)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Link2 className="w-[18px] h-[18px] text-paper-muted" />
              <span>复制文件路径</span>
            </button>

            <button
              type="button"
              onClick={() => runAndClose(onCopyMarkdown)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Copy className="w-[18px] h-[18px] text-paper-muted" />
              <span>复制全文</span>
            </button>

            <button
              type="button"
              onClick={() => runAndClose(onDownloadMarkdown)}
              className="w-full flex items-center gap-3.5 px-4 min-h-[48px] text-[14.5px] text-paper-ink hover:bg-paper-sub/60 active:bg-paper-sub transition"
            >
              <Download className="w-[18px] h-[18px] text-paper-muted" />
              <span>导出为文件</span>
            </button>
          </div>

          {/* Destructive Action */}
          <div className="rounded-[20px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden">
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
      )}
    </BottomSheet>
  );
};
