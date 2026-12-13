import React, { useState } from 'react';
import { CheckCircle2, Moon, Sun, Trash2, X, Loader2, ExternalLink } from 'lucide-react';
import type { GitHubConfig } from '../types';
import { testGitHubConnection } from '../lib/github';

interface SettingsModalProps {
  config: GitHubConfig | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSaveConfig: (config: GitHubConfig) => Promise<void>;
  onDisconnect: () => void;
  onClearCache: () => Promise<void>;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  config,
  theme,
  onToggleTheme,
  onSaveConfig,
  onDisconnect,
  onClearCache,
  onClose,
}) => {
  const [repo, setRepo] = useState(config?.repo || '');
  const [branch, setBranch] = useState(config?.branch || 'main');
  const [token, setToken] = useState(config?.token || '');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleTest = async () => {
    setFeedback(null);
    if (!repo.trim() || !token.trim()) {
      setFeedback({ type: 'err', text: '请先填好仓库名和 GitHub Token' });
      return;
    }
    setTesting(true);
    try {
      const info = await testGitHubConnection({
        repo: repo.trim(),
        branch: branch.trim() || 'main',
        token: token.trim(),
      });
      if (!branch.trim()) setBranch(info.defaultBranch);
      setFeedback({
        type: 'ok',
        text: `连接成功：${info.fullName}（${info.isPrivate ? '私有仓库' : '公开仓库'}）`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '连接失败，请检查仓库名和 Token 权限',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!repo.trim() || !token.trim()) {
      setFeedback({ type: 'err', text: '仓库名和 Token 不能为空' });
      return;
    }
    setSaving(true);
    try {
      const nextConfig: GitHubConfig = {
        repo: repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/^\/+|\/+$/g, ''),
        branch: branch.trim() || 'main',
        token: token.trim(),
      };
      await testGitHubConnection(nextConfig);
      await onSaveConfig(nextConfig);
      onClose();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : '保存失败，请检查配置',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-paper-surface border border-paper-border shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-paper-border">
          <h2 className="text-base font-semibold">纸坞设置</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-black/5 dark:hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">GitHub 笔记仓库</span>
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noreferrer"
                className="text-xs text-paper-accent inline-flex items-center gap-1 hover:underline"
              >
                去生成 Token
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div>
              <label className="block text-xs text-paper-muted mb-1">仓库名（用户名/仓库名）</label>
              <input
                type="text"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                placeholder="例如：wupengbo125/zhiwu-notes"
                className="w-full px-3 py-2 text-sm rounded-lg bg-paper-bg border border-paper-border focus:outline-none focus:ring-1 focus:ring-paper-accent"
              />
            </div>

            <div>
              <label className="block text-xs text-paper-muted mb-1">分支</label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                className="w-full px-3 py-2 text-sm rounded-lg bg-paper-bg border border-paper-border focus:outline-none focus:ring-1 focus:ring-paper-accent"
              />
            </div>

            <div>
              <label className="block text-xs text-paper-muted mb-1">
                GitHub Token（仅保存在当前设备本地，不经过任何服务器）
              </label>
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="github_pat_... 或 ghp_..."
                className="w-full px-3 py-2 text-sm rounded-lg bg-paper-bg border border-paper-border focus:outline-none focus:ring-1 focus:ring-paper-accent font-mono"
              />
              <p className="text-[11px] text-paper-muted mt-1 leading-relaxed">
                推荐用 Fine-grained Token，只授权你那个笔记仓库的 <b>Contents: Read and write</b> 权限。
              </p>
            </div>
          </div>

          {feedback && (
            <div
              className={`text-xs px-3 py-2 rounded-lg flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/12 text-red-700 dark:text-red-300'
              }`}
            >
              {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || saving}
              className="px-3.5 py-2 rounded-lg border border-paper-border text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50"
            >
              {testing ? '测试中...' : '测试连接'}
            </button>
            <button
              type="submit"
              disabled={saving || testing}
              className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-paper-accent text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>保存并同步</span>
            </button>
          </div>

          {/* Appearance & Maintenance */}
          <div className="pt-3 border-t border-paper-border space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm">外观主题</span>
              <button
                type="button"
                onClick={onToggleTheme}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-paper-sidebar border border-paper-border text-xs font-medium"
              >
                {theme === 'light' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" />
                    <span>暖纸浅色</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5" />
                    <span>深墨护眼</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between pt-1">
              {config ? (
                <button
                  type="button"
                  onClick={() => {
                    onDisconnect();
                    onClose();
                  }}
                  className="text-xs text-paper-muted hover:text-red-600 transition"
                >
                  断开 GitHub 连接
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={async () => {
                  if (window.confirm('清空本地缓存后，如果已连接 GitHub 会重新拉取。确定吗？')) {
                    await onClearCache();
                    onClose();
                  }
                }}
                className="inline-flex items-center gap-1 text-xs text-paper-muted hover:text-red-600 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>清空本地缓存</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
