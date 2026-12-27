import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Code2,
  ExternalLink,
  FileText,
  Laptop,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { BottomSheet } from './ui/BottomSheet';
import type { GitHubConfig, RepoMode } from '../types';
import {
  MODE_OPTIONS,
  SKIN_OPTIONS,
  type SkinKey,
  type ThemeMode,
  type TypographyPrefs,
} from '../lib/themes';
import { SPIRIT_OPTIONS, type SpiritKey } from '../lib/spirits';
import { defaultRepoRegistry, normalizeRepoInput } from '../lib/repos';
import { SpiritSprite } from './SpiritPet';

export interface SettingsContentProps {
  initialSection?: 'appearance' | 'sync';
  repos: GitHubConfig[];
  activeRepoId: string | null;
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
  onSaveRepo: (config: GitHubConfig, activate?: boolean) => Promise<void>;
  onSelectRepo: (repoId: string) => Promise<void>;
  onDeleteRepo: (repoId: string) => Promise<void>;
  onOverwriteRepoLocal: (repoId: string) => Promise<void>;
  onClearCache: () => Promise<void>;
  onAfterAction?: () => void;
}

interface RepoCardEditorProps {
  initial: GitHubConfig;
  isNew?: boolean;
  isActive: boolean;
  expanded: boolean;
  onToggle: () => void;
  onSave: (cfg: GitHubConfig, activate: boolean) => Promise<void>;
  onActivate?: () => Promise<void>;
  onOverwriteLocal?: () => Promise<void>;
  onDelete?: () => Promise<void>;
  onCancelNew?: () => void;
}

const RepoAccordionCard: React.FC<RepoCardEditorProps> = ({
  initial,
  isNew = false,
  isActive,
  expanded,
  onToggle,
  onSave,
  onActivate,
  onOverwriteLocal,
  onDelete,
  onCancelNew,
}) => {
  const [label, setLabel] = useState(initial.label || '');
  const [repo, setRepo] = useState(initial.repo || '');
  const [branch, setBranch] = useState(initial.branch || 'main');
  const [token, setToken] = useState(initial.token || '');
  const [repoMode, setRepoMode] = useState<RepoMode>(initial.repoMode || 'notes');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [overwriting, setOverwriting] = useState(false);
  const [activating, setActivating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLabel(initial.label || '');
    setRepo(initial.repo || '');
    setBranch(initial.branch || 'main');
    setToken(initial.token || '');
    setRepoMode(initial.repoMode || 'notes');
  }, [initial.id, initial.label, initial.repo, initial.branch, initial.token, initial.repoMode]);

  useEffect(() => {
    if (!expanded) {
      setLabel(initial.label || '');
      setRepo(initial.repo || '');
      setBranch(initial.branch || 'main');
      setToken(initial.token || '');
      setRepoMode(initial.repoMode || 'notes');
      setConfirmRemove(false);
      setFeedback(null);
    }
  }, [expanded, initial.label, initial.repo, initial.branch, initial.token, initial.repoMode]);

  const busy = saving || testing || overwriting || activating || deleting;

  const headerRepo = normalizeRepoInput(initial.repo || '');
  const headerShortName = headerRepo.includes('/') ? headerRepo.split('/').pop() : '';
  const headerDisplayName =
    (initial.label || '').trim() || headerShortName || (isNew ? '新 GitHub 仓库' : '未命名仓库');
  const headerMode: RepoMode = initial.repoMode || 'notes';
  const headerBranch = (initial.branch || '').trim();

  const cleanedForDisplay = normalizeRepoInput(repo);
  const repoShortName = cleanedForDisplay.includes('/') ? cleanedForDisplay.split('/').pop() : '';
  const displayName =
    label.trim() || repoShortName || (isNew ? '新 GitHub 仓库' : '未命名仓库');

  const handleTest = async () => {
    setFeedback(null);
    const cleaned = normalizeRepoInput(repo);
    if (!cleaned || !token.trim()) {
      setFeedback({ type: 'err', text: '请先填好仓库名和 GitHub Token' });
      return;
    }
    setTesting(true);
    try {
      const info = await defaultRepoRegistry.verifyConnection({
        repo: cleaned,
        branch: branch.trim() || 'main',
        token: token.trim(),
      });
      if (!branch.trim()) setBranch(info.defaultBranch);
      setFeedback({
        type: 'ok',
        text: `连接成功：${info.fullName}（${info.isPrivate ? '私有' : '公开'}）`,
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleaned = normalizeRepoInput(repo);
    if (!cleaned || !token.trim()) {
      setFeedback({ type: 'err', text: '仓库名和 Token 不能为空' });
      return;
    }
    setSaving(true);
    try {
      const nextCfg: GitHubConfig = {
        id: initial.id,
        label: label.trim() || undefined,
        repo: cleaned,
        branch: branch.trim() || 'main',
        token: token.trim(),
        repoMode,
      };
      const info = await defaultRepoRegistry.verifyConnection(nextCfg);
      nextCfg.branch = branch.trim() || info.defaultBranch || 'main';
      await onSave(nextCfg, true);
      setFeedback({ type: 'ok', text: '已保存并完成同步' });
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
    <div className="rounded-[22px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden">
      {/* Accordion Header Row */}
      <button
        type="button"
        onClick={() => {
          setConfirmRemove(false);
          onToggle();
        }}
        className="w-full flex items-center justify-between gap-3 px-4 min-h-[56px] py-2.5 text-left hover:bg-paper-sub/70 active:bg-paper-sub transition"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isActive ? 'bg-emerald-500' : 'bg-paper-muted/35'
            }`}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[14px] font-semibold text-paper-ink truncate">
                {headerDisplayName}
              </span>
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-paper-sub text-[10px] font-medium text-paper-muted shrink-0">
                {headerMode === 'code' ? (
                  <>
                    <Code2 className="w-2.5 h-2.5" />
                    <span>代码</span>
                  </>
                ) : (
                  <>
                    <FileText className="w-2.5 h-2.5" />
                    <span>笔记</span>
                  </>
                )}
              </span>
            </div>
            <div className="text-[11.5px] text-paper-muted truncate mt-0.5">
              {headerRepo || '点击填写仓库信息'}
              {headerBranch ? ` · ${headerBranch}` : ''}
            </div>
          </div>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-paper-muted shrink-0 transition-transform duration-200 ${
            expanded ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Accordion Expanded Editor */}
      {expanded && (
        <form
          onSubmit={handleSubmit}
          className="px-4 pb-4 pt-3 space-y-3 border-t-[0.5px] border-paper-border"
        >
          {/* Repo Mode Selector */}
          <div className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-full">
            <button
              type="button"
              onClick={() => setRepoMode('notes')}
              className={`min-h-[34px] py-1 rounded-full text-xs flex items-center justify-center gap-1.5 border-[0.5px] transition-colors ${
                repoMode === 'notes'
                  ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                  : 'border-transparent text-paper-muted hover:text-paper-ink font-medium'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>笔记仓库</span>
            </button>
            <button
              type="button"
              onClick={() => setRepoMode('code')}
              className={`min-h-[34px] py-1 rounded-full text-xs flex items-center justify-center gap-1.5 border-[0.5px] transition-colors ${
                repoMode === 'code'
                  ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                  : 'border-transparent text-paper-muted hover:text-paper-ink font-medium'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>代码仓库</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11.5px] text-paper-muted mb-1">显示名称（选填）</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={repoMode === 'code' ? '例如：纸坞源码' : '例如：我的笔记'}
                className="w-full px-3 py-2 text-sm rounded-2xl bg-paper-sub border-[0.5px] border-paper-border focus:bg-paper-surface focus:outline-none focus:border-paper-borderStrong"
              />
            </div>
            <div>
              <label className="block text-[11.5px] text-paper-muted mb-1">分支</label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                className="w-full px-3 py-2 text-sm rounded-2xl bg-paper-sub border-[0.5px] border-paper-border focus:bg-paper-surface focus:outline-none focus:border-paper-borderStrong"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11.5px] text-paper-muted mb-1">仓库名（用户名/仓库名）</label>
            <input
              type="text"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder="owner/repo"
              className="w-full px-3 py-2 text-sm rounded-2xl bg-paper-sub border-[0.5px] border-paper-border focus:bg-paper-surface focus:outline-none focus:border-paper-borderStrong"
            />
          </div>

          <div>
            <label className="block text-[11.5px] text-paper-muted mb-1">
              GitHub Token（仅存本地设备）
            </label>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="github_pat_... 或 ghp_..."
              className="w-full px-3 py-2 text-sm rounded-2xl bg-paper-sub border-[0.5px] border-paper-border focus:bg-paper-surface focus:outline-none focus:border-paper-borderStrong font-mono"
            />
          </div>

          {feedback && (
            <div
              className={`text-xs px-3 py-2 rounded-2xl flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/15 text-red-700 dark:text-red-300'
              }`}
            >
              {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={handleTest}
              disabled={busy}
              className="px-3.5 py-2 rounded-full bg-paper-sub text-paper-ink text-xs font-semibold hover:bg-paper-sub disabled:opacity-50"
            >
              {testing ? '测试中...' : '测试连接'}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="btn-primary flex-1 flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isActive ? '保存并同步' : '保存并切换'}</span>
            </button>
          </div>

          <div className="flex items-center justify-between pt-1 border-t-[0.5px] border-paper-border/70">
            {!isNew && !isActive && onActivate ? (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setFeedback(null);
                  setActivating(true);
                  try {
                    await onActivate();
                  } catch (err) {
                    setFeedback({
                      type: 'err',
                      text: err instanceof Error ? err.message : '切换仓库失败',
                    });
                  } finally {
                    setActivating(false);
                  }
                }}
                className="text-xs font-medium text-paper-ink hover:underline py-1 disabled:opacity-50"
              >
                {activating ? '切换中...' : '切换到此仓库'}
              </button>
            ) : (
              <span className="text-[11px] text-paper-muted">
                {repoMode === 'code' ? '拉取源码与目录结构（自动跳过依赖与二进制）' : '仅同步 Markdown / TXT 笔记'}
              </span>
            )}

            {isNew && onCancelNew ? (
              <button
                type="button"
                disabled={busy}
                onClick={onCancelNew}
                className="text-xs font-medium text-paper-muted hover:text-paper-ink py-1 shrink-0 disabled:opacity-50"
              >
                取消
              </button>
            ) : (
              <div className="flex items-center gap-3 shrink-0">
                {onOverwriteLocal && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        !window.confirm(
                          `确定用云端内容覆盖「${displayName}」的本地数据吗？未同步的本地改动会被清空。`
                        )
                      ) {
                        return;
                      }
                      setOverwriting(true);
                      try {
                        await onOverwriteLocal();
                      } finally {
                        setOverwriting(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium py-1 text-paper-muted hover:text-paper-ink disabled:opacity-50 transition"
                  >
                    {overwriting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5" />
                    )}
                    <span>{overwriting ? '覆盖中...' : '覆盖本地'}</span>
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!confirmRemove) {
                        setConfirmRemove(true);
                      } else {
                        setFeedback(null);
                        setDeleting(true);
                        try {
                          await onDelete();
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : '移除仓库失败',
                          });
                        } finally {
                          setDeleting(false);
                        }
                      }
                    }}
                    className={`inline-flex items-center gap-1 text-xs font-medium py-1 disabled:opacity-50 transition ${
                      confirmRemove ? 'text-red-600 font-semibold' : 'text-paper-muted hover:text-red-500'
                    }`}
                  >
                    {deleting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>{deleting ? '移除中...' : confirmRemove ? '再点确认移除' : '移除'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
};

declare const __APP_VERSION__: string;
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0';

export const SettingsContent: React.FC<SettingsContentProps> = ({
  initialSection = 'appearance',
  repos,
  activeRepoId,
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
  onSaveRepo,
  onSelectRepo,
  onDeleteRepo,
  onOverwriteRepoLocal,
  onClearCache,
  onAfterAction,
}) => {
  const [section, setSection] = useState<'appearance' | 'sync'>(initialSection);
  const [reloadingApp, setReloadingApp] = useState(false);

  const handleForceReload = async () => {
    if (reloadingApp) return;
    setReloadingApp(true);
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // ignore cleanup failures and still reload
    }
    window.location.reload();
  };
  const [openGroup, setOpenGroup] = useState<'appearance' | 'spirit' | 'typo' | null>(null);
  const [skinGroup, setSkinGroup] = useState<'classic' | 'atmosphere'>(() =>
    SKIN_OPTIONS.find((s) => s.key === skin)?.group === 'atmosphere' ? 'atmosphere' : 'classic'
  );
  // 仓库列表默认全部折叠；如果当前还没有任何仓库，则自动打开新增表单
  const [openRepoId, setOpenRepoId] = useState<string | null>(null);
  const [addingNew, setAddingNew] = useState<boolean>(repos.length === 0);

  const visibleSkins = SKIN_OPTIONS.filter((s) => s.group === skinGroup);
  const lastRepo = repos.length > 0 ? repos[repos.length - 1] : null;
  const lastOwnerPrefix =
    lastRepo?.repo && lastRepo.repo.includes('/')
      ? `${lastRepo.repo.split('/')[0]}/`
      : '';

  return (
    <div className="space-y-5">
      {/* Top Rounded Pill Switcher */}
      <div className="grid grid-cols-2 gap-1 bg-paper-sub p-1 rounded-full">
        <button
          type="button"
          onClick={() => setSection('appearance')}
          className={`min-h-[38px] py-1.5 rounded-full text-[13px] border-[0.5px] transition-colors ${
            section === 'appearance'
              ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
              : 'border-transparent text-paper-muted hover:text-paper-ink font-medium'
          }`}
        >
          配置
        </button>
        <button
          type="button"
          onClick={() => setSection('sync')}
          className={`min-h-[38px] py-1.5 rounded-full text-[13px] border-[0.5px] transition-colors ${
            section === 'sync'
              ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
              : 'border-transparent text-paper-muted hover:text-paper-ink font-medium'
          }`}
        >
          GitHub 仓库
        </button>
      </div>

      {section === 'appearance' ? (
        <div className="space-y-3">
          {/* 1. 外观（默认折叠） */}
          <div className="rounded-[22px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden">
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
              <div className="px-4 pb-4 pt-1 space-y-4 border-t-[0.5px] border-paper-border">
                <div className="grid grid-cols-3 gap-1 bg-paper-sub p-1 rounded-full mt-2">
                  {MODE_OPTIONS.map((opt) => {
                    const active = themeMode === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => onChangeThemeMode(opt.key)}
                        className={`min-h-[34px] py-1 rounded-full text-xs border-[0.5px] transition-colors ${
                          active
                            ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                            : 'border-transparent text-paper-muted hover:text-paper-ink font-medium'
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
                          className={`p-3 rounded-[16px] border-[0.5px] text-left transition-all ${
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

          {/* 2. 灵宠（默认折叠） */}
          <div className="rounded-[22px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenGroup((cur) => (cur === 'spirit' ? null : 'spirit'))}
              className="w-full flex items-center justify-between gap-3 px-4 min-h-[54px] text-left hover:bg-paper-sub active:bg-paper-sub transition"
            >
              <span className="text-[14.5px] font-semibold text-paper-ink">灵宠</span>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[12.5px] text-paper-muted truncate">
                  {spiritEnabled
                    ? SPIRIT_OPTIONS.find((x) => x.key === spirit)?.label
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
                className="px-3.5 pb-3.5 pt-2.5 border-t-[0.5px] border-paper-border"
              >
                <div className="grid grid-cols-4 gap-2">
                  {SPIRIT_OPTIONS.map((opt) => {
                    const active = spiritEnabled && spirit === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          if (active) {
                            onChangeSpiritEnabled(false);
                          } else {
                            onChangeSpirit(opt.key);
                            onChangeSpiritEnabled(true);
                          }
                        }}
                        className={`flex flex-col items-center justify-center gap-1 py-2.5 px-1 rounded-[16px] border-[0.5px] transition-all ${
                          active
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
          <div className="rounded-[22px] bg-paper-surface border-[0.5px] border-paper-border overflow-hidden">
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
              <div className="px-4 pb-4 pt-3 space-y-2.5 border-t-[0.5px] border-paper-border">
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-paper-sub p-1 rounded-full grid grid-cols-2 gap-1">
                    {(['sans', 'serif'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => onChangeTypography({ ...typography, fontFamily: f })}
                        className={`py-1.5 rounded-full text-xs border-[0.5px] transition-colors ${
                          typography.fontFamily === f
                            ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                            : 'border-transparent text-paper-muted'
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
                        className={`py-1.5 rounded-full text-xs border-[0.5px] transition-colors ${
                          typography.contentWidth === w
                            ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                            : 'border-transparent text-paper-muted'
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
                      className={`py-1.5 rounded-full text-xs border-[0.5px] transition-colors ${
                        typography.fontSize === key
                          ? 'bg-paper-surface text-paper-ink font-semibold border-paper-border'
                          : 'border-transparent text-paper-muted'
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
            className="rounded-[22px] bg-paper-surface border-[0.5px] border-paper-border p-4 flex items-center justify-between gap-3"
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
        <div className="space-y-3 pb-2">
          <div className="flex items-center justify-between px-2">
            <span className="text-[12.5px] font-medium text-paper-muted">
              已配置仓库（{repos.length}）
            </span>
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

          {/* 一条一条可折叠/展开的 GitHub 仓库卡片 */}
          {repos.map((item) => {
            const id = item.id || item.repo;
            return (
              <RepoAccordionCard
                key={id}
                initial={item}
                isActive={id === activeRepoId}
                expanded={openRepoId === id}
                onToggle={() => {
                  setAddingNew(false);
                  setOpenRepoId((cur) => (cur === id ? null : id));
                }}
                onSave={async (cfg, activate) => {
                  await onSaveRepo(cfg, activate);
                  setOpenRepoId(null);
                  onAfterAction?.();
                }}
                onActivate={async () => {
                  await onSelectRepo(id);
                  onAfterAction?.();
                }}
                onOverwriteLocal={async () => {
                  await onOverwriteRepoLocal(id);
                  onAfterAction?.();
                }}
                onDelete={async () => {
                  await onDeleteRepo(id);
                  setOpenRepoId(null);
                }}
              />
            );
          })}

          {/* 新增仓库卡片（默认带入上一个仓库的用户名、分支、Token 和类型，只需补写仓库名） */}
          {addingNew ? (
            <RepoAccordionCard
              key={`new-repo-card-${repos.length}`}
              initial={{
                repo: lastOwnerPrefix,
                branch: lastRepo?.branch || 'main',
                token: lastRepo?.token || '',
                repoMode: lastRepo?.repoMode || 'notes',
              }}
              isNew
              isActive={false}
              expanded
              onToggle={() => setAddingNew(false)}
              onSave={async (cfg, activate) => {
                await onSaveRepo(cfg, activate);
                setAddingNew(false);
                onAfterAction?.();
              }}
              onCancelNew={() => setAddingNew(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setOpenRepoId(null);
                setAddingNew(true);
              }}
              className="w-full flex items-center justify-center gap-2 min-h-[48px] rounded-[22px] bg-paper-surface border-[0.5px] border-dashed border-paper-borderStrong text-[13.5px] font-semibold text-paper-ink hover:bg-paper-sub active:scale-[0.99] transition"
            >
              <Plus className="w-4 h-4" />
              <span>添加 GitHub 仓库</span>
            </button>
          )}

          {/* 纯本地离线模式时保留清空缓存 */}
          {repos.length === 0 && (
            <div className="rounded-[22px] bg-paper-surface border-[0.5px] border-paper-border px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-xs text-paper-muted">当前为本地离线存储</span>
              <button
                type="button"
                onClick={async () => {
                  if (window.confirm('确定清空本地缓存吗？')) {
                    await onClearCache();
                    onAfterAction?.();
                  }
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-red-500 hover:text-red-600 transition py-1 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>清空缓存</span>
              </button>
            </div>
          )}
        </div>
      )}

      <div className="pt-2 pb-1 flex justify-center">
        <button
          type="button"
          disabled={reloadingApp}
          onClick={handleForceReload}
          title="点击清理缓存并刷新到最新版本"
          className="text-[11.5px] tabular-nums text-paper-muted/75 hover:text-paper-ink transition-colors py-1 px-2 disabled:opacity-50"
        >
          {reloadingApp ? '更新中…' : `version: ${APP_VERSION}`}
        </button>
      </div>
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
