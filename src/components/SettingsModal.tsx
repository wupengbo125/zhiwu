import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Laptop,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { BottomSheet } from './ui/BottomSheet';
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
  spiritEnabled: boolean;
  canInstallPwa: boolean;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onChangeSkin: (skin: SkinKey) => void;
  onChangeTypography: (next: TypographyPrefs) => void;
  onChangeSpirit: (spirit: SpiritKey) => void;
  onChangeSpiritEnabled: (enabled: boolean) => void;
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
  spiritEnabled,
  canInstallPwa,
  onChangeThemeMode,
  onChangeSkin,
  onChangeTypography,
  onChangeSpirit,
  onChangeSpiritEnabled,
  onInstallPwa,
  onSaveConfig,
  onDisconnect,
  onClearCache,
  onAfterAction,
}) => {
  const [section, setSection] = useState<'appearance' | 'sync'>('appearance');
  const [openGroup, setOpenGroup] = useState<'appearance' | 'spirit' | 'typo' | null>(null);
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
      {/* Top Rounded Pill Switcher */}
      <div className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-full">
        <button
          type="button"
          onClick={() => setSection('appearance')}
          className={`min-h-[38px] py-1.5 rounded-full text-[13px] transition-all ${
            section === 'appearance'
              ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
              : 'text-paper-muted hover:text-paper-ink font-medium'
          }`}
        >
          配置
        </button>
        <button
          type="button"
          onClick={() => setSection('sync')}
          className={`min-h-[38px] py-1.5 rounded-full text-[13px] transition-all ${
            section === 'sync'
              ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
              : 'text-paper-muted hover:text-paper-ink font-medium'
          }`}
        >
          GitHub 同步
        </button>
      </div>

      {section === 'appearance' ? (
        <div className="space-y-3">
          {/* 1. 外观（默认折叠） */}
          <div className="rounded-[22px] bg-paper-surface border border-paper-border overflow-hidden shadow-[0_1px_4px_rgba(0,0,0,0.02)]">
            <button
              type="button"
              onClick={() => setOpenGroup((cur) => (cur === 'appearance' ? null : 'appearance'))}
              className="w-full flex items-center justify-between gap-3 px-4 min-h-[54px] text-left hover:bg-paper-sub active:bg-paper-sub transition"
            >
              <span className="text-[14.5px] font-semibold text-paper-ink">外观</span>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[12.5px] text-paper-muted truncate">
                  {SKIN_OPTIONS.find((x) => x.key === skin)?.label} ·{' '}
                  {MODE_OPTIONS.find((x) => x.key === themeMode)?.label}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-paper-muted shrink-0 transition-transform duration-200 ${
                    openGroup === 'appearance' ? 'rotate-180' : ''
                  }`}
                />
              </div>
            </button>

            {openGroup === 'appearance' && (
              <div className="px-4 pb-4 pt-1 space-y-4 border-t border-paper-border">
                <div className="grid grid-cols-3 gap-1 bg-paper-sub p-1 rounded-full mt-2">
                  {MODE_OPTIONS.map((opt) => {
                    const active = themeMode === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => onChangeThemeMode(opt.key)}
                        className={`min-h-[34px] py-1 rounded-full text-xs transition-all ${
                          active
                            ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                            : 'text-paper-muted hover:text-paper-ink font-medium'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="text-xs font-medium text-paper-muted">主题皮肤</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSkinGroup('classic')}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold transition ${
                          skinGroup === 'classic'
                            ? 'bg-paper-accent text-paper-btnInk'
                            : 'bg-paper-sub text-paper-muted hover:text-paper-ink'
                        }`}
                      >
                        经典极简
                      </button>
                      <button
                        type="button"
                        onClick={() => setSkinGroup('atmosphere')}
                        className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-semibold transition ${
                          skinGroup === 'atmosphere'
                            ? 'bg-paper-accent text-paper-btnInk'
                            : 'bg-paper-sub text-paper-muted hover:text-paper-ink'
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
                          className={`p-3 rounded-[16px] border text-left transition-all ${
                            active
                              ? 'border-paper-accent bg-paper-accentSoft'
                              : 'border-paper-border bg-paper-sub hover:bg-paper-sub'
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-0.5">
                            <span
                              className="w-3.5 h-3.5 rounded-full shrink-0 border border-paper-borderStrong"
                              style={{ background: opt.swatchGradient || opt.swatch }}
                            />
                            <span className="text-xs font-semibold truncate text-paper-ink">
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
              </div>
            )}
          </div>

          {/* 2. 灵宠（与外观/排版统一的简洁折叠卡 + 已开启/已隐藏切换） */}
          <div className="rounded-[22px] bg-paper-surface border border-paper-border overflow-hidden shadow-[0_1px_4px_rgba(0,0,0,0.02)]">
            <button
              type="button"
              onClick={() => setOpenGroup((cur) => (cur === 'spirit' ? null : 'spirit'))}
              className="w-full flex items-center justify-between gap-3 px-4 min-h-[54px] text-left hover:bg-paper-sub active:bg-paper-sub transition"
            >
              <span className="text-[14.5px] font-semibold text-paper-ink">灵宠</span>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[12.5px] text-paper-muted truncate">
                  {spiritEnabled
                    ? `${SPIRIT_OPTIONS.find((x) => x.key === spirit)?.label ?? '灵宠'} · 已开启`
                    : '已隐藏'}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-paper-muted shrink-0 transition-transform duration-200 ${
                    openGroup === 'spirit' ? 'rotate-180' : ''
                  }`}
                />
              </div>
            </button>

            {openGroup === 'spirit' && (
              <div
                data-spirit-perch="card"
                className="px-3.5 pb-3.5 pt-3 border-t border-paper-border space-y-3"
              >
                <div className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-full">
                  <button
                    type="button"
                    onClick={() => onChangeSpiritEnabled(true)}
                    className={`min-h-[34px] py-1 rounded-full text-xs transition-all ${
                      spiritEnabled
                        ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                        : 'text-paper-muted hover:text-paper-ink font-medium'
                    }`}
                  >
                    已开启
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSpiritEnabled(false)}
                    className={`min-h-[34px] py-1 rounded-full text-xs transition-all ${
                      !spiritEnabled
                        ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                        : 'text-paper-muted hover:text-paper-ink font-medium'
                    }`}
                  >
                    已隐藏
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {SPIRIT_OPTIONS.map((opt) => {
                    const active = spirit === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          onChangeSpirit(opt.key);
                          if (!spiritEnabled) onChangeSpiritEnabled(true);
                        }}
                        className={`flex flex-col items-center justify-center gap-1 py-2.5 px-1 rounded-[16px] border transition-all ${
                          active && spiritEnabled
                            ? 'border-paper-accent bg-paper-accentSoft'
                            : 'border-transparent bg-paper-sub hover:bg-paper-sub'
                        }`}
                      >
                        <SpiritSprite spirit={opt.key} row={1} col={0} size={36} />
                        <span className="text-[11px] leading-tight text-paper-ink truncate w-full text-center font-medium">
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 3. 读写排版（默认折叠） */}
          <div className="rounded-[22px] bg-paper-surface border border-paper-border overflow-hidden shadow-[0_1px_4px_rgba(0,0,0,0.02)]">
            <button
              type="button"
              onClick={() => setOpenGroup((cur) => (cur === 'typo' ? null : 'typo'))}
              className="w-full flex items-center justify-between gap-3 px-4 min-h-[54px] text-left hover:bg-paper-sub active:bg-paper-sub transition"
            >
              <span className="text-[14.5px] font-semibold text-paper-ink">读写排版</span>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[12.5px] text-paper-muted truncate">
                  {typography.fontFamily === 'sans' ? '无衬线' : '书卷衬线'} ·{' '}
                  {typography.fontSize === 'sm'
                    ? '紧凑'
                    : typography.fontSize === 'lg'
                      ? '大号'
                      : '标准'}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-paper-muted shrink-0 transition-transform duration-200 ${
                    openGroup === 'typo' ? 'rotate-180' : ''
                  }`}
                />
              </div>
            </button>

            {openGroup === 'typo' && (
              <div className="px-4 pb-4 pt-3 space-y-2.5 border-t border-paper-border">
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-paper-sub p-1 rounded-full grid grid-cols-2 gap-1">
                    {(['sans', 'serif'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => onChangeTypography({ ...typography, fontFamily: f })}
                        className={`py-1.5 rounded-full text-xs transition ${
                          typography.fontFamily === f
                            ? 'bg-paper-surface text-paper-ink font-semibold shadow-sm'
                            : 'text-paper-muted'
                        }`}
                      >
                        {f === 'sans' ? '无衬线' : '书卷衬线'}
                      </button>
                    ))}
                  </div>
                  <div className="bg-paper-sub p-1 rounded-full grid grid-cols-2 gap-1">
                    {(['comfort', 'wide'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onChangeTypography({ ...typography, contentWidth: w })}
                        className={`py-1.5 rounded-full text-xs transition ${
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
                <div className="bg-paper-sub p-1 rounded-full grid grid-cols-3 gap-1">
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
                      className={`py-1.5 rounded-full text-xs transition ${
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
            )}
          </div>

          {/* 4. 安装到主屏幕 */}
          <div
            data-spirit-perch="card"
            className="rounded-[22px] bg-paper-surface border border-paper-border p-4 flex items-center justify-between gap-3 shadow-[0_1px_4px_rgba(0,0,0,0.02)]"
          >
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold flex items-center gap-2">
                <Laptop className="w-4 h-4 text-paper-ink" />
                <span>安装到桌面 / 主屏幕</span>
              </div>
              <div className="text-[11.5px] text-paper-muted mt-1 leading-relaxed">
                {canInstallPwa
                  ? '点击右侧按钮即可作为独立应用打开'
                  : '电脑点地址栏右侧安装图标；iPhone 点 Safari 分享 → 添加到主屏幕'}
              </div>
            </div>
            {canInstallPwa && (
              <button
                type="button"
                onClick={onInstallPwa}
                className="btn-primary px-3.5 py-2 text-xs font-semibold shrink-0"
              >
                立即安装
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-5 pb-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between px-2">
              <span className="text-[12.5px] font-medium text-paper-muted">GitHub 笔记仓库</span>
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noreferrer"
                className="text-xs text-paper-ink font-medium inline-flex items-center gap-1 hover:underline"
              >
                去生成 Token
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="rounded-[24px] bg-paper-surface border border-paper-border p-4 space-y-3.5 shadow-[0_1px_4px_rgba(0,0,0,0.02)]">
              <div>
                <label className="block text-xs text-paper-muted mb-1.5">仓库名（用户名/仓库名）</label>
                <input
                  type="text"
                  value={repo}
                  onChange={(e) => setRepo(e.target.value)}
                  placeholder="例如：wupengbo125/zhiwu-notes"
                  className="w-full px-3.5 py-2.5 text-sm rounded-2xl bg-paper-sub border border-transparent focus:bg-paper-surface focus:outline-none focus:border-paper-borderStrong"
                />
              </div>

              <div>
                <label className="block text-xs text-paper-muted mb-1.5">分支</label>
                <input
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="main"
                  className="w-full px-3.5 py-2.5 text-sm rounded-2xl bg-paper-sub border border-transparent focus:bg-paper-surface focus:outline-none focus:border-paper-borderStrong"
                />
              </div>

              <div>
                <label className="block text-xs text-paper-muted mb-1.5">
                  GitHub Token（仅保存在当前设备本地）
                </label>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="github_pat_... 或 ghp_..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-2xl bg-paper-sub border border-transparent focus:bg-paper-surface focus:outline-none focus:border-paper-borderStrong font-mono"
                />
                <p className="text-[11px] text-paper-muted mt-1.5 leading-relaxed">
                  推荐 Fine-grained Token，仅勾选该笔记仓库的 <b>Contents: Read and write</b>。
                </p>
              </div>

              {feedback && (
                <div
                  className={`text-xs px-3.5 py-2.5 rounded-2xl flex items-center gap-2 ${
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
                  className="px-4 py-2.5 rounded-full bg-paper-sub text-paper-ink text-xs font-semibold hover:bg-paper-sub disabled:opacity-50"
                >
                  {testing ? '测试中...' : '测试连接'}
                </button>
                <button
                  type="submit"
                  disabled={saving || testing}
                  className="btn-primary flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>保存并同步</span>
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-[24px] bg-paper-surface border border-paper-border px-4 py-3 flex items-center justify-between shadow-[0_1px_4px_rgba(0,0,0,0.02)]">
            {config ? (
              <button
                type="button"
                onClick={() => {
                  onDisconnect();
                  onAfterAction?.();
                }}
                className="text-xs font-medium text-paper-muted hover:text-red-500 transition py-1"
              >
                断开 GitHub 连接
              </button>
            ) : (
              <span className="text-xs text-paper-muted">本地离线存储中</span>
            )}
            <button
              type="button"
              onClick={async () => {
                if (window.confirm('清空本地缓存后，如已连接 GitHub 会重新拉取。确定吗？')) {
                  await onClearCache();
                  onAfterAction?.();
                }
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-paper-muted hover:text-red-500 transition py-1"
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

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose, ...props }) => {
  return (
    <BottomSheet
      title="设置"
      fullHeight
      desktopMaxWidth="md:max-w-[440px]"
      onClose={onClose}
    >
      <SettingsContent {...props} onAfterAction={onClose} />
    </BottomSheet>
  );
};
