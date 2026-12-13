import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Laptop,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { GitHubConfig } from '../types';
import {
  MODE_OPTIONS,
  SKIN_OPTIONS,
  type SkinKey,
  type ThemeMode,
  type TypographyPrefs,
} from '../lib/themes';
import { SPIRIT_OPTIONS, type SpiritKey } from '../lib/spirits';
import { testGitHubConnection } from '../lib/github';
import { SpiritSprite } from './SpiritPet';

export interface SettingsContentProps {
  config: GitHubConfig | null;
  themeMode: ThemeMode;
  skin: SkinKey;
  typography: TypographyPrefs;
  spirit: SpiritKey;
  spiritVisible: boolean;
  canInstallPwa: boolean;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onChangeSkin: (skin: SkinKey) => void;
  onChangeTypography: (next: TypographyPrefs) => void;
  onChangeSpirit: (spirit: SpiritKey) => void;
  onToggleSpiritVisible: (visible: boolean) => void;
  onInstallPwa: () => void;
  onSaveConfig: (config: GitHubConfig) => Promise<void>;
  onDisconnect: () => void;
  onClearCache: () => Promise<void>;
  onAfterAction?: () => void;
}

export const SettingsContent: React.FC<SettingsContentProps> = ({
  config,
  themeMode,
  skin,
  typography,
  spirit,
  spiritVisible,
  canInstallPwa,
  onChangeThemeMode,
  onChangeSkin,
  onChangeTypography,
  onChangeSpirit,
  onToggleSpiritVisible,
  onInstallPwa,
  onSaveConfig,
  onDisconnect,
  onClearCache,
  onAfterAction,
}) => {
  const [section, setSection] = useState<'appearance' | 'sync'>('appearance');
  const [skinGroup, setSkinGroup] = useState<'classic' | 'atmosphere'>(() =>
    SKIN_OPTIONS.find((s) => s.key === skin)?.group === 'atmosphere' ? 'atmosphere' : 'classic'
  );

  const [repo, setRepo] = useState(config?.repo || '');
  const [branch, setBranch] = useState(config?.branch || 'main');
  const [token, setToken] = useState(config?.token || '');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const visibleSkins = SKIN_OPTIONS.filter((s) => s.group === skinGroup);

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
        repo: repo
          .trim()
          .replace(/^https?:\/\/github\.com\//, '')
          .replace(/\.git$/, '')
          .replace(/^\/+|\/+$/g, ''),
        branch: branch.trim() || 'main',
        token: token.trim(),
      };
      await testGitHubConnection(nextConfig);
      await onSaveConfig(nextConfig);
      setFeedback({ type: 'ok', text: '已保存并完成同步' });
      onAfterAction?.();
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
    <div className="space-y-5">
      {/* Top Segmented Tabs */}
      <div
       
        className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-xl border border-paper-border"
      >
        <button
          type="button"
          onClick={() => setSection('appearance')}
          className={`min-h-[38px] py-1.5 rounded-lg text-xs transition-colors ${
            section === 'appearance'
              ? 'bg-paper-surface text-paper-ink font-bold shadow-sm'
              : 'text-paper-muted hover:text-paper-ink font-medium'
          }`}
        >
          外观与灵宠
        </button>
        <button
          type="button"
          onClick={() => setSection('sync')}
          className={`min-h-[38px] py-1.5 rounded-lg text-xs transition-colors ${
            section === 'sync'
              ? 'bg-paper-surface text-paper-ink font-bold shadow-sm'
              : 'text-paper-muted hover:text-paper-ink font-medium'
          }`}
        >
          GitHub 同步
        </button>
      </div>

      {section === 'appearance' ? (
        <div className="space-y-5">
          {/* Appearance Mode */}
          <div>
            <span className="text-xs font-semibold text-paper-muted block mb-2">外观模式</span>
            <div
             
              className="grid grid-cols-3 gap-1.5 bg-paper-sub p-1 rounded-xl border border-paper-border"
            >
              {MODE_OPTIONS.map((opt) => {
                const active = themeMode === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onChangeThemeMode(opt.key)}
                    className={`min-h-[38px] py-1.5 rounded-lg text-xs transition-colors ${
                      active
                        ? 'bg-paper-accent text-paper-btnInk font-bold'
                        : 'text-paper-muted hover:text-paper-ink font-medium'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theme Skins */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-paper-muted">主题皮肤</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSkinGroup('classic')}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                    skinGroup === 'classic'
                      ? 'border-paper-accent bg-paper-accentSoft text-paper-ink'
                      : 'border-paper-border bg-paper-sub text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  经典莫兰迪
                </button>
                <button
                  type="button"
                  onClick={() => setSkinGroup('atmosphere')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                    skinGroup === 'atmosphere'
                      ? 'border-paper-accent bg-paper-accentSoft text-paper-ink'
                      : 'border-paper-border bg-paper-sub text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>氛围皮肤</span>
                </button>
              </div>
            </div>

            <div data-spirit-perch="card" className="grid grid-cols-2 gap-2">
              {visibleSkins.map((opt) => {
                const active = skin === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onChangeSkin(opt.key)}
                    className={`p-2.5 rounded-xl border text-left transition-all ${
                      active
                        ? 'border-paper-accent bg-paper-accentSoft'
                        : 'border-paper-border bg-paper-sub/70 hover:border-paper-borderStrong'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-0.5">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-paper-borderStrong"
                        style={{ background: opt.swatchGradient || opt.swatch }}
                      />
                      <span className="text-xs font-bold truncate text-paper-ink">
                        {opt.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-paper-muted pl-[22px]">
                      {active ? '当前使用' : opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Spirit Companion Picker */}
          <div className="pt-3 border-t border-paper-border space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-paper-muted">全屏灵宠</span>
              <button
                type="button"
                onClick={() => onToggleSpiritVisible(!spiritVisible)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                  spiritVisible
                    ? 'border-paper-accent bg-paper-accentSoft text-paper-ink'
                    : 'border-paper-border bg-paper-sub text-paper-muted'
                }`}
              >
                {spiritVisible ? '已开启' : '已隐藏'}
              </button>
            </div>

            <div data-spirit-perch="card" className="grid grid-cols-4 gap-1.5">
              {SPIRIT_OPTIONS.map((opt) => {
                const active = spirit === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      onChangeSpirit(opt.key);
                      if (!spiritVisible) onToggleSpiritVisible(true);
                    }}
                    className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl border transition-all ${
                      active
                        ? 'border-paper-accent bg-paper-accentSoft'
                        : 'border-paper-border bg-paper-sub/60 hover:border-paper-borderStrong'
                    }`}
                  >
                    <SpiritSprite spirit={opt.key} row={1} col={0} size={36} />
                    <span className="text-[10.5px] leading-tight text-paper-ink truncate w-full text-center">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Typography Controls */}
          <div className="space-y-2.5 pt-3 border-t border-paper-border">
            <span className="text-xs font-semibold text-paper-muted block">读写排版</span>
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-paper-sub p-1 rounded-xl border border-paper-border grid grid-cols-2 gap-1">
                {(['sans', 'serif'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => onChangeTypography({ ...typography, fontFamily: f })}
                    className={`py-1.5 rounded-lg text-xs transition ${
                      typography.fontFamily === f
                        ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                        : 'text-paper-muted'
                    }`}
                  >
                    {f === 'sans' ? '无衬线' : '书卷衬线'}
                  </button>
                ))}
              </div>
              <div className="bg-paper-sub p-1 rounded-xl border border-paper-border grid grid-cols-2 gap-1">
                {(['comfort', 'wide'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onChangeTypography({ ...typography, contentWidth: w })}
                    className={`py-1.5 rounded-lg text-xs transition ${
                      typography.contentWidth === w
                        ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                        : 'text-paper-muted'
                    }`}
                  >
                    {w === 'comfort' ? '舒适栏宽' : '宽屏铺满'}
                  </button>
                ))}
              </div>
            </div>
            <div className="bg-paper-sub p-1 rounded-xl border border-paper-border grid grid-cols-3 gap-1">
              {(
                [
                  ['sm', '紧凑字号'],
                  ['md', '标准字号'],
                  ['lg', '大号护眼'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onChangeTypography({ ...typography, fontSize: key })}
                  className={`py-1.5 rounded-lg text-xs transition ${
                    typography.fontSize === key
                      ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                      : 'text-paper-muted'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* PWA Install Box */}
          <div className="pt-3 border-t border-paper-border">
            <div
             
              data-spirit-perch="card"
              className="rounded-xl bg-paper-sub/70 border border-paper-border p-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  <Laptop className="w-3.5 h-3.5 text-paper-accent" />
                  <span>安装到桌面 / 主屏幕</span>
                </div>
                <div className="text-[11px] text-paper-muted mt-0.5 leading-relaxed">
                  {canInstallPwa
                    ? '点击右侧按钮即可作为独立应用打开'
                    : '电脑点浏览器地址栏右侧安装图标；iPhone 点 Safari 分享 → 添加到主屏幕'}
                </div>
              </div>
              {canInstallPwa && (
                <button
                  type="button"
                  onClick={onInstallPwa}
                  className="btn-primary px-3 py-1.5 text-xs font-semibold shrink-0"
                >
                  立即安装
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-paper-muted">GitHub 笔记仓库</span>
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
              className="w-full px-3 py-2 text-sm rounded-xl bg-paper-bg border border-paper-borderStrong focus:outline-none focus:border-paper-accent"
            />
          </div>

          <div>
            <label className="block text-xs text-paper-muted mb-1">分支</label>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="main"
              className="w-full px-3 py-2 text-sm rounded-xl bg-paper-bg border border-paper-borderStrong focus:outline-none focus:border-paper-accent"
            />
          </div>

          <div>
            <label className="block text-xs text-paper-muted mb-1">
              GitHub Token（仅保存在当前设备本地）
            </label>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="github_pat_... 或 ghp_..."
              className="w-full px-3 py-2 text-sm rounded-xl bg-paper-bg border border-paper-borderStrong focus:outline-none focus:border-paper-accent font-mono"
            />
            <p className="text-[11px] text-paper-muted mt-1 leading-relaxed">
              推荐 Fine-grained Token，仅勾选该笔记仓库的 <b>Contents: Read and write</b>。
            </p>
          </div>

          {feedback && (
            <div
              className={`text-xs px-3 py-2 rounded-xl flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/15 text-red-700 dark:text-red-300'
              }`}
            >
              {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1" data-spirit-perch="btn">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || saving}
              className="px-3.5 py-2 rounded-xl border border-paper-borderStrong text-xs font-semibold hover:bg-paper-sub disabled:opacity-50"
            >
              {testing ? '测试中...' : '测试连接'}
            </button>
            <button
              type="submit"
              disabled={saving || testing}
              className="btn-primary flex-1 flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>保存并同步</span>
            </button>
          </div>

          <div className="pt-3 border-t border-paper-border flex items-center justify-between">
            {config ? (
              <button
                type="button"
                onClick={() => {
                  onDisconnect();
                  onAfterAction?.();
                }}
                className="text-xs text-paper-muted hover:text-red-500 transition"
              >
                断开 GitHub 连接
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={async () => {
                if (window.confirm('清空本地缓存后，如已连接 GitHub 会重新拉取。确定吗？')) {
                  await onClearCache();
                  onAfterAction?.();
                }
              }}
              className="inline-flex items-center gap-1 text-xs text-paper-muted hover:text-red-500 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>清空本地缓存</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

interface SettingsModalProps extends Omit<SettingsContentProps, 'onAfterAction'> {
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose, ...props }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
    onClick={onClose}
  >
    <div
      data-spirit-modal="true"
      data-spirit-perch="card"
      className="w-full max-w-md max-h-[88dvh] flex flex-col rounded-2xl panel-card overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-paper-border shrink-0">
        <h2 className="text-[15px] font-bold">设置</h2>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-paper-muted hover:text-paper-ink hover:bg-paper-sub"
          aria-label="关闭设置"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-5">
        <SettingsContent {...props} onAfterAction={onClose} />
      </div>
    </div>
  </div>
);
