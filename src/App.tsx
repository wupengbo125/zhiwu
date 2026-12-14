import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import type { GitHubConfig, NoteRecord, WorkspaceMeta } from './types';
import {
  clearAllNotes,
  deleteRepoDatabase,
  getActiveDbNamespace,
  getAllNotes,
  getNote,
  getSyncMeta,
  getWorkspaceMetaRecord,
  removeNoteRecord,
  saveNote,
  saveWorkspaceMetaRecord,
  setActiveDbNamespace,
} from './lib/db';
import { syncWithGitHub } from './lib/sync';
import { fetchFileByPath, GitHubError } from './lib/github';
import {
  extractFirstLineTitle,
  extractHeadings,
  isAutoDraftPath,
  sanitizeFileName,
} from './lib/markdown';
import {
  DEFAULT_TYPOGRAPHY,
  getSkinOption,
  resolveThemeMode,
  type SkinKey,
  type ThemeMode,
  type TypographyPrefs,
} from './lib/themes';
import { getSpiritOption, type SpiritKey } from './lib/spirits';
import { Sidebar } from './components/Sidebar';
import { Editor, type EditorMode } from './components/Editor';
import { SettingsModal } from './components/SettingsModal';
import { CommandPalette } from './components/CommandPalette';
import { TocPanel } from './components/TocPanel';
import { FloatingSpirit } from './components/SpiritPet';

const CONFIG_KEY = 'zhiwu_github_config_v1';
const REPOS_KEY = 'zhiwu_github_repos_v2';
const ACTIVE_REPO_KEY = 'zhiwu_active_repo_id_v2';
const MODE_KEY = 'zhiwu_theme_mode_v2';
const SKIN_KEY = 'zhiwu_skin_v2';
const TYPO_KEY = 'zhiwu_typo_v1';
const PINNED_KEY = 'zhiwu_pinned_paths_v1';
const LAST_OPEN_KEY = 'zhiwu_last_open_path_v1';
const SPIRIT_KEY = 'zhiwu_spirit_v1';
const SPIRIT_ENABLED_KEY = 'zhiwu_spirit_enabled_v1';
const FOLDERS_KEY = 'zhiwu_folders_v1';
const FOLDER_ORDER_KEY = 'zhiwu_folder_order_v1';
const PINNED_FOLDERS_KEY = 'zhiwu_pinned_folders_v1';
const DEFAULT_FOLDER = 'one';

const WELCOME_NOTE: NoteRecord = {
  path: `${DEFAULT_FOLDER}/欢迎来到纸坞.md`,
  content: `# 欢迎来到纸坞

一张安静的纸，把 Markdown 笔记存进自己的 GitHub 仓库。

## 使用方式
- [ ] 右滑屏幕或点左上角图标，拉出左侧目录；点右下角齿轮连接 GitHub 同步
- [ ] 点右上角「+」会在当前笔记所在目录新建；未指定目录默认归入 \`one\`
- [ ] 目录右侧直接点「+」，可一键在该目录下新建笔记
- [ ] 编辑时支持直接粘贴截图，自动存到仓库 \`assets/\` 目录
`,
  updatedAt: Date.now(),
  status: 'local-only',
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function loadInitialReposState(): { repos: GitHubConfig[]; activeRepoId: string | null } {
  try {
    const rawList = localStorage.getItem(REPOS_KEY);
    if (rawList) {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        const valid = parsed
          .filter((r): r is GitHubConfig => !!(r && typeof r.repo === 'string' && r.repo && typeof r.token === 'string' && r.token))
          .map((r, idx) => ({
            ...r,
            id: r.id || (idx === 0 ? 'default' : `repo_${idx}`),
            branch: r.branch || 'main',
            repoMode: r.repoMode || 'notes',
          }));
        const savedActive = localStorage.getItem(ACTIVE_REPO_KEY);
        const activeId =
          savedActive && valid.some((r) => r.id === savedActive)
            ? savedActive
            : valid[0]?.id ?? null;
        return { repos: valid, activeRepoId: activeId };
      }
    }
    // Seamless migration from legacy single-repo config
    const legacyRaw = localStorage.getItem(CONFIG_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as GitHubConfig;
      if (legacy?.repo && legacy?.token) {
        const migrated: GitHubConfig = {
          ...legacy,
          id: 'default',
          branch: legacy.branch || 'main',
          repoMode: legacy.repoMode || 'notes',
        };
        localStorage.setItem(REPOS_KEY, JSON.stringify([migrated]));
        localStorage.setItem(ACTIVE_REPO_KEY, migrated.id!);
        return { repos: [migrated], activeRepoId: migrated.id! };
      }
    }
  } catch {
    // ignore
  }
  return { repos: [], activeRepoId: null };
}

function loadThemeMode(): ThemeMode {
  const saved = localStorage.getItem(MODE_KEY);
  if (saved === 'system' || saved === 'light' || saved === 'dark') return saved;
  return 'system';
}

function loadSkin(): SkinKey {
  const saved = localStorage.getItem(SKIN_KEY);
  return getSkinOption(saved || 'cinnabar').key;
}

function applyAppearanceToDom(nextMode: ThemeMode, nextSkin: SkinKey) {
  const resolved = resolveThemeMode(nextMode);
  const root = document.documentElement;
  root.setAttribute('data-mode', resolved);
  root.setAttribute('data-skin', nextSkin);
  document.body.setAttribute('data-mode', resolved);
  document.body.removeAttribute('data-skin');
  if (resolved === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');

  const skinOpt = getSkinOption(nextSkin);
  const color = resolved === 'dark' ? skinOpt.themeColorDark : skinOpt.themeColorLight;
  root.style.backgroundColor = color;
  document.body.style.backgroundColor = color;

  // Replace meta[name="theme-color"] so iOS standalone PWA repaints the status bar immediately
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const meta = document.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  meta.setAttribute('content', color);
  document.head.appendChild(meta);
}

function loadSpirit(): SpiritKey {
  const saved = localStorage.getItem(SPIRIT_KEY);
  return getSpiritOption(saved || 'mycat').key;
}

function loadCustomFolders(): string[] {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY);
    if (!raw) return [DEFAULT_FOLDER];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? parsed.filter((x) => typeof x === 'string' && x !== 'raw')
      : [];
    return list.includes(DEFAULT_FOLDER) ? list : [DEFAULT_FOLDER, ...list];
  } catch {
    return [DEFAULT_FOLDER];
  }
}

function loadTypography(): TypographyPrefs {
  try {
    const raw = localStorage.getItem(TYPO_KEY);
    if (!raw) return DEFAULT_TYPOGRAPHY;
    return { ...DEFAULT_TYPOGRAPHY, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_TYPOGRAPHY;
  }
}

function loadPinned(): Set<string> {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function loadStringArray(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function getFolderOfPath(path: string | null): string | null {
  if (!path || !path.includes('/')) return null;
  return path.split('/').slice(0, -1).join('/');
}

export default function App() {
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [customFolders, setCustomFolders] = useState<string[]>(() => loadCustomFolders());
  const [activePath, setActivePath] = useState<string | null>(null);
  const [activeFolder, setActiveFolder] = useState<string | null>(DEFAULT_FOLDER);
  const [mode, setMode] = useState<EditorMode>('read');

  const [folderOrder, setFolderOrder] = useState<string[]>(() => loadStringArray(FOLDER_ORDER_KEY));
  const [pinnedFolders, setPinnedFolders] = useState<string[]>(() =>
    loadStringArray(PINNED_FOLDERS_KEY)
  );

  // Layer 2: 全屏 100% 宽度常驻抽屉（顶部/空白区左滑平滑关闭，条目左滑归条目自身）
  const calcDrawerWidth = () =>
    typeof window !== 'undefined' ? window.innerWidth : 390;
  const [drawerWidth, setDrawerWidth] = useState<number>(calcDrawerWidth);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const drawerX = useMotionValue(-calcDrawerWidth());
  const drawerBackdropBg = useTransform(
    drawerX,
    [-drawerWidth, 0],
    ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.30)']
  );
  // 抽屉完全关闭时置为 display: none，避免常驻全屏 fixed inset-0 遮罩层劫持 iOS 26/27 顶栏采样
  const drawerDisplay = useTransform(drawerX, (x) =>
    x <= -drawerWidth + 0.5 ? 'none' : 'block'
  );

  useEffect(() => {
    const onResize = () => {
      const w = calcDrawerWidth();
      setDrawerWidth(w);
      if (!mobileDrawerOpen) {
        drawerX.set(-w);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [mobileDrawerOpen, drawerX]);

  // 目录抽屉展开时锁死底层笔记页面滚动，彻底防止 iOS 滚动穿透与右侧出现笔记页滚动条
  useEffect(() => {
    if (!mobileDrawerOpen || window.innerWidth >= 768) return;
    const scrollY = window.scrollY;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyPosition = body.style.position;
    const prevBodyTop = body.style.top;
    const prevBodyLeft = body.style.left;
    const prevBodyRight = body.style.right;
    const prevBodyWidth = body.style.width;
    const prevBodyOverflow = body.style.overflow;

    html.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.position = prevBodyPosition;
      body.style.top = prevBodyTop;
      body.style.left = prevBodyLeft;
      body.style.right = prevBodyRight;
      body.style.width = prevBodyWidth;
      body.style.overflow = prevBodyOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [mobileDrawerOpen]);

  const openMobileDrawer = useCallback(
    (velocity = 0) => {
      setMobileDrawerOpen(true);
      animate(drawerX, 0, {
        type: 'spring',
        stiffness: 560,
        damping: 32,
        mass: 0.72,
        velocity,
      });
    },
    [drawerX]
  );

  const closeMobileDrawer = useCallback(
    (velocity = 0) => {
      setMobileDrawerOpen(false);
      animate(drawerX, -drawerWidth, {
        type: 'spring',
        stiffness: 520,
        damping: 32,
        mass: 0.68,
        velocity,
      });
    },
    [drawerX, drawerWidth]
  );

  // Unified 1:1 interactive touch gesture for pulling open (right-swipe on note) & pushing closed (left-swipe on non-row areas of drawer)
  const edgeGestureRef = useRef<{
    dir: 'open' | 'close';
    startX: number;
    startY: number;
    samples: { x: number; t: number }[];
    locked: 'none' | 'h' | 'v';
  } | null>(null);

  const computeEdgeVelocity = (samples: { x: number; t: number }[]): number => {
    if (samples.length < 2) return 0;
    const last = samples[samples.length - 1];
    let first = samples[0];
    for (let i = samples.length - 2; i >= 0; i--) {
      if (last.t - samples[i].t >= 45) {
        first = samples[i];
        break;
      }
    }
    const dt = Math.max(1, last.t - first.t);
    return ((last.x - first.x) / dt) * 1000;
  };

  const handleRootTouchStart = (e: React.TouchEvent) => {
    if (window.innerWidth >= 768 || settingsOpen || paletteOpen) return;
    const t = e.touches[0];
    const now = performance.now();
    if (!mobileDrawerOpen) {
      if (mode === 'write') return;
      // 如果手指落在横向可滚动的代码/表格区域内，且还没滑回最左侧，先让内容滚回最左再拉出目录
      let el = e.target as HTMLElement | null;
      while (el && el !== document.body) {
        if (el.scrollWidth > el.clientWidth + 2 && el.scrollLeft > 2) {
          edgeGestureRef.current = null;
          return;
        }
        el = el.parentElement;
      }
      edgeGestureRef.current = {
        dir: 'open',
        startX: t.clientX,
        startY: t.clientY,
        samples: [{ x: t.clientX, t: now }],
        locked: 'none',
      };
    } else {
      // 右侧 1/5 缝隙，以及抽屉内的顶栏/空白区/底栏（非可左滑条目）均可左滑关闭目录；条目上左滑 100% 归条目
      const target = e.target as HTMLElement | null;
      if (t.clientX < drawerWidth && target?.closest('[data-swipe-row="true"]')) {
        edgeGestureRef.current = null;
        return;
      }
      edgeGestureRef.current = {
        dir: 'close',
        startX: t.clientX,
        startY: t.clientY,
        samples: [{ x: t.clientX, t: now }],
        locked: 'none',
      };
    }
  };

  const handleRootTouchMove = (e: React.TouchEvent) => {
    const g = edgeGestureRef.current;
    if (!g || settingsOpen || paletteOpen) return;
    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;

    if (g.locked === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      const isHoriz = Math.abs(dx) > Math.abs(dy) * 1.15;
      if (!isHoriz) {
        g.locked = 'v';
        return;
      }
      if (g.dir === 'open' && dx <= 0) {
        g.locked = 'v';
        return;
      }
      if (g.dir === 'close' && dx >= 0) {
        g.locked = 'v';
        return;
      }
      g.locked = 'h';
      drawerX.stop();
    }

    if (g.locked !== 'h') return;
    const now = performance.now();
    g.samples.push({ x: t.clientX, t: now });
    if (g.samples.length > 6) g.samples.shift();

    if (g.dir === 'open') {
      const next = Math.min(0, Math.max(-drawerWidth, -drawerWidth + dx));
      drawerX.set(next);
    } else {
      const next = Math.min(0, Math.max(-drawerWidth, dx));
      drawerX.set(next);
    }
  };

  const handleRootTouchEnd = () => {
    const g = edgeGestureRef.current;
    edgeGestureRef.current = null;
    if (!g || g.locked !== 'h') return;

    const cur = drawerX.get();
    const vx = computeEdgeVelocity(g.samples);
    if (g.dir === 'open') {
      // 轻拉超过 52px 或轻甩即可自动滑完剩余距离
      if (cur > -drawerWidth + 40 || vx > 180) {
        openMobileDrawer(vx);
      } else {
        closeMobileDrawer(vx);
      }
    } else {
      if (cur < -40 || vx < -180) {
        closeMobileDrawer(vx);
      } else {
        openMobileDrawer(vx);
      }
    }
  };

  const initialRepos = useMemo(() => {
    const state = loadInitialReposState();
    setActiveDbNamespace(state.activeRepoId);
    return state;
  }, []);
  const [repos, setRepos] = useState<GitHubConfig[]>(initialRepos.repos);
  const [activeRepoId, setActiveRepoId] = useState<string | null>(initialRepos.activeRepoId);
  const config = useMemo<GitHubConfig | null>(
    () => repos.find((r) => (r.id || r.repo) === activeRepoId) ?? null,
    [repos, activeRepoId]
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const [skin, setSkin] = useState<SkinKey>(() => loadSkin());
  const [typography, setTypography] = useState<TypographyPrefs>(() => loadTypography());
  const [spirit, setSpirit] = useState<SpiritKey>(() => loadSpirit());
  const [spiritEnabled, setSpiritEnabled] = useState<boolean>(() => localStorage.getItem(SPIRIT_ENABLED_KEY) !== 'false');
  const [pinnedPaths, setPinnedPaths] = useState<Set<string>>(() => loadPinned());

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatusText, setSyncStatusText] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | undefined>();
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [showDesktopSidebar, setShowDesktopSidebar] = useState(true);
  const [showToc, setShowToc] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'appearance' | 'sync'>('appearance');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const syncingRef = useRef(false);
  const pendingSyncRef = useRef<{ cfg: GitHubConfig; silent: boolean } | null>(null);
  const configRef = useRef<GitHubConfig | null>(config);
  configRef.current = config;
  const prevOnlineRef = useRef<boolean>(navigator.onLine);
  const lastSyncedAtRef = useRef<number>(0);
  const noteCheckTimeRef = useRef<Map<string, number>>(new Map());
  const autoSyncTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const flushEditorDraftRef = useRef<(() => Promise<string | null>) | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const handleChangeThemeMode = useCallback(
    (nextMode: ThemeMode) => {
      applyAppearanceToDom(nextMode, skin);
      setThemeMode(nextMode);
    },
    [skin]
  );

  const handleChangeSkin = useCallback(
    (nextSkin: SkinKey) => {
      applyAppearanceToDom(themeMode, nextSkin);
      setSkin(nextSkin);
    },
    [themeMode]
  );

  // Sync data-mode, data-skin, dark class, and theme-color meta tag
  useEffect(() => {
    const apply = () => applyAppearanceToDom(themeMode, skin);

    apply();
    localStorage.setItem(MODE_KEY, themeMode);
    localStorage.setItem(SKIN_KEY, skin);

    if (themeMode === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onVisibility = () => {
        if (document.visibilityState === 'visible') apply();
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', apply);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(apply);
      }
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pageshow', apply);
      window.addEventListener('focus', apply);
      return () => {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', apply);
        } else if (typeof mq.removeListener === 'function') {
          mq.removeListener(apply);
        }
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('pageshow', apply);
        window.removeEventListener('focus', apply);
      };
    }
  }, [themeMode, skin]);

  useEffect(() => {
    localStorage.setItem(TYPO_KEY, JSON.stringify(typography));
  }, [typography]);

  useEffect(() => {
    localStorage.setItem(SPIRIT_KEY, spirit);
  }, [spirit]);

  useEffect(() => {
    localStorage.setItem(SPIRIT_ENABLED_KEY, spiritEnabled ? 'true' : 'false');
  }, [spiritEnabled]);



  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);


  const reloadFromDB = useCallback(
    async (preferredPath?: string | null, overrideRepoMode?: 'notes' | 'code') => {
      const [all, meta, wsRecord] = await Promise.all([
        getAllNotes(),
        getSyncMeta(),
        getWorkspaceMetaRecord(),
      ]);
      setNotes(all);
      setLastSyncedAt(meta.lastSyncedAt);
      lastSyncedAtRef.current = meta.lastSyncedAt ?? 0;

      const isCodeRepo = (overrideRepoMode ?? configRef.current?.repoMode) === 'code';

      if (wsRecord?.meta) {
        const m = wsRecord.meta;
        setFolderOrder(m.folderOrder);
        setPinnedFolders(m.pinnedFolders);
        setPinnedPaths(new Set(m.pinnedNotes));
        const mergedFolders = isCodeRepo
          ? m.emptyFolders
          : m.emptyFolders.includes(DEFAULT_FOLDER)
            ? m.emptyFolders
            : [DEFAULT_FOLDER, ...m.emptyFolders];
        setCustomFolders(mergedFolders);
      } else {
        const ns = getActiveDbNamespace();
        if (ns !== 'default') {
          setFolderOrder([]);
          setPinnedFolders([]);
          setPinnedPaths(new Set());
          setCustomFolders(isCodeRepo ? [] : [DEFAULT_FOLDER]);
        } else {
          // 首次从旧版 localStorage 平滑迁移到 default 仓库的 IndexedDB WorkspaceMeta
          const legacyOrder = loadStringArray(FOLDER_ORDER_KEY);
          const legacyPinnedFolders = loadStringArray(PINNED_FOLDERS_KEY);
          const legacyPinnedNotes = loadPinned();
          const legacyFolders = isCodeRepo ? [] : loadCustomFolders();
          setFolderOrder(legacyOrder);
          setPinnedFolders(legacyPinnedFolders);
          setPinnedPaths(legacyPinnedNotes);
          setCustomFolders(legacyFolders);
        }
      }

      const visible = all
        .filter((n) => n.status !== 'deleted')
        .sort((a, b) => b.updatedAt - a.updatedAt);

      setActivePath((current) => {
        const target = preferredPath ?? current ?? localStorage.getItem(LAST_OPEN_KEY);
        if (target && visible.some((n) => n.path === target)) return target;
        return visible[0]?.path ?? null;
      });
    },
    []
  );

  const runSync = useCallback(
    async (overrideConfig?: GitHubConfig, silent = false) => {
      const cfg = overrideConfig ?? configRef.current;
      if (!cfg) return;
      if (syncingRef.current) {
        pendingSyncRef.current = { cfg, silent };
        return;
      }
      if (!navigator.onLine) {
        if (!silent) showToast('当前离线，改动已存在本地');
        return;
      }

      const syncNamespace = cfg.id || cfg.repo || 'default';
      syncingRef.current = true;
      setIsSyncing(true);
      setSyncStatusText('同步中...');
      try {
        const res = await syncWithGitHub(cfg, (msg) => {
          if (getActiveDbNamespace() === syncNamespace) {
            setSyncStatusText(msg);
          }
        });
        if (getActiveDbNamespace() === syncNamespace) {
          await reloadFromDB(undefined, cfg.repoMode);
          if (!silent) {
            if (res.failed > 0 || res.conflicts > 0) {
              const issues: string[] = [];
              if (res.conflicts > 0) issues.push(`${res.conflicts} 篇冲突`);
              if (res.failed > 0) issues.push(`${res.failed} 篇失败`);
              showToast(`同步完成（${issues.join('，')}，点左下角红条查看处理）`);
            } else if (res.pulled === 0 && res.pushed === 0 && res.deleted === 0) {
              showToast('已是最新');
            } else {
              const parts: string[] = [];
              if (res.pushed > 0) parts.push(`上传 ${res.pushed}`);
              if (res.pulled > 0) parts.push(`更新 ${res.pulled}`);
              if (res.deleted > 0) parts.push(`移除 ${res.deleted}`);
              showToast(`同步完成（${parts.join('，')}）`);
            }
          }
        }
      } catch (err) {
        if (getActiveDbNamespace() === syncNamespace) {
          const msg = err instanceof Error ? err.message : '同步失败';
          showToast(`同步失败：${msg}`);
        }
      } finally {
        syncingRef.current = false;
        setIsSyncing(false);
        setSyncStatusText('');
        const queued = pendingSyncRef.current;
        if (queued) {
          pendingSyncRef.current = null;
          const queuedNs = queued.cfg.id || queued.cfg.repo || 'default';
          if (queuedNs === getActiveDbNamespace()) {
            void runSync(queued.cfg, queued.silent);
          }
        }
      }
    },
    [reloadFromDB, showToast]
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      const cfg = initialRepos.repos.find((r) => r.id === initialRepos.activeRepoId) ?? null;
      setActiveDbNamespace(cfg?.id ?? null);
      const existing = await getAllNotes();
      if (existing.length === 0 && !cfg) {
        await saveNote(WELCOME_NOTE);
      }
      if (!mounted) return;
      await reloadFromDB(undefined, cfg?.repoMode);
      if (cfg && navigator.onLine) {
        void runSync(cfg, true);
      }
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 仅在网络从离线恢复为在线时自动补一次静默同步，避免与启动/切库同步重复触发
  useEffect(() => {
    const wasOnline = prevOnlineRef.current;
    prevOnlineRef.current = isOnline;
    if (!wasOnline && isOnline && config) {
      void runSync(config, true);
    }
  }, [isOnline, config, runSync]);

  // App 从后台切回前台且距上次同步超过 5 分钟时，静默拉一次增量同步
  useEffect(() => {
    const FOREGROUND_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      const cfg = configRef.current;
      if (!cfg || !navigator.onLine || syncingRef.current) return;
      if (Date.now() - lastSyncedAtRef.current >= FOREGROUND_SYNC_COOLDOWN_MS) {
        void runSync(cfg, true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [runSync]);

  // 打开单篇笔记时，先秒开本地缓存，后台顺手查远端这一篇有没有更新（30 秒内同篇不重复查）
  const refreshNoteFromRemote = useCallback(async (path: string) => {
    const cfg = configRef.current;
    if (!cfg || !navigator.onLine || syncingRef.current) return;
    const ns = cfg.id || cfg.repo || 'default';
    const cacheKey = `${ns}:${path}`;
    const now = Date.now();
    if (now - (noteCheckTimeRef.current.get(cacheKey) ?? 0) < 30_000) return;
    noteCheckTimeRef.current.set(cacheKey, now);

    try {
      const local = await getNote(path);
      if (!local || local.status === 'deleted' || !local.sha) return;

      const remote = await fetchFileByPath(cfg, path);
      if (getActiveDbNamespace() !== ns) return;
      if (remote.sha === local.sha) return;

      const fresh = await getNote(path);
      if (!fresh || fresh.status === 'deleted' || fresh.sha === remote.sha) return;

      let updated: NoteRecord | null = null;
      if (fresh.status === 'synced') {
        updated = {
          ...fresh,
          content: remote.content,
          sha: remote.sha,
          updatedAt: Date.now(),
          status: 'synced',
          conflictRemoteContent: undefined,
          conflictRemoteSha: undefined,
          syncError: undefined,
        };
      } else if (fresh.status === 'dirty') {
        updated =
          remote.content === fresh.content
            ? {
                ...fresh,
                sha: remote.sha,
                updatedAt: Date.now(),
                status: 'synced',
                conflictRemoteContent: undefined,
                conflictRemoteSha: undefined,
                syncError: undefined,
              }
            : {
                ...fresh,
                status: 'conflict',
                conflictRemoteContent: remote.content,
                conflictRemoteSha: remote.sha,
                updatedAt: Date.now(),
              };
      }

      if (updated) {
        await saveNote(updated);
        const saved = updated;
        setNotes((prev) => prev.map((n) => (n.path === path ? saved : n)));
      }
    } catch {
      // 后台单篇检查静默失败，不打断阅读
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void (async () => {
          await flushEditorDraftRef.current?.();
          if (config) runSync(config, false);
          else showToast('已保存在本地');
        })();
      } else if (e.key === 'Escape') {
        setSettingsOpen(false);
        closeMobileDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [config, runSync, showToast]);

  // 切入后台时：编辑中仅落盘本地防丢，非编辑态再静默同步
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushEditorDraftRef.current?.();
        if (mode !== 'write' && config && navigator.onLine && !syncingRef.current) {
          void runSync(config, true);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [config, mode, runSync]);

  const scheduleAutoSync = useCallback(() => {
    if (!config || !navigator.onLine) return;
    if (autoSyncTimerRef.current) window.clearTimeout(autoSyncTimerRef.current);
    autoSyncTimerRef.current = window.setTimeout(() => {
      runSync(config, true);
    }, 4500);
  }, [config, runSync]);

  const persistWorkspaceMeta = useCallback(
    async (patch: Partial<Omit<WorkspaceMeta, 'version' | 'updatedAt'>>) => {
      const prevRecord = await getWorkspaceMetaRecord();
      const nextMeta: WorkspaceMeta = {
        version: 1,
        folderOrder: patch.folderOrder ?? folderOrder,
        pinnedFolders: patch.pinnedFolders ?? pinnedFolders,
        pinnedNotes: patch.pinnedNotes ?? [...pinnedPaths],
        emptyFolders: patch.emptyFolders ?? customFolders,
        updatedAt: Date.now(),
      };
      await saveWorkspaceMetaRecord({
        meta: nextMeta,
        sha: prevRecord?.sha,
        dirty: true,
      });
      scheduleAutoSync();
    },
    [folderOrder, pinnedFolders, pinnedPaths, customFolders, scheduleAutoSync]
  );

  const handleRenameNote = useCallback(
    async (oldPath: string, newPath: string, silent = false) => {
      const targetExisting = await getNote(newPath);
      if (targetExisting && targetExisting.status !== 'deleted') {
        if (!silent) showToast('已存在同名笔记，请换个名字');
        return;
      }
      // 直接从 IndexedDB 读取最新落盘记录，避免非受控编辑刚 flush 后读到旧闭包空正文
      const existing = await getNote(oldPath);
      if (!existing || existing.status === 'deleted') return;

      if (existing.sha) {
        await saveNote({
          ...existing,
          status: 'deleted',
          updatedAt: Date.now(),
        });
      } else {
        await removeNoteRecord(oldPath);
      }

      const moved: NoteRecord = {
        path: newPath,
        content: existing.content,
        updatedAt: Date.now(),
        status: 'local-only',
      };
      await saveNote(moved);

      if (pinnedPaths.has(oldPath)) {
        const next = new Set(pinnedPaths);
        next.delete(oldPath);
        next.add(newPath);
        setPinnedPaths(next);
        await persistWorkspaceMeta({ pinnedNotes: [...next] });
      }

      await reloadFromDB(newPath);
      setActiveFolder(
        getFolderOfPath(newPath) || (configRef.current?.repoMode === 'code' ? null : DEFAULT_FOLDER)
      );
      localStorage.setItem(LAST_OPEN_KEY, newPath);
      scheduleAutoSync();
    },
    [pinnedPaths, persistWorkspaceMeta, reloadFromDB, scheduleAutoSync, showToast]
  );

  // Silently sync filename with the typed title when leaving write mode or switching notes
  const finalizeAutoTitleIfNeeded = useCallback(
    async (path: string | null, overrideContent?: string) => {
      if (!path || !isAutoDraftPath(path)) return;
      const note = await getNote(path);
      if (!note || note.status === 'deleted') return;
      const firstLine = extractFirstLineTitle(overrideContent ?? note.content);
      if (!firstLine) return;
      const safeName = sanitizeFileName(firstLine);
      if (!safeName) return;

      const allNotes = await getAllNotes();
      const folder = getFolderOfPath(path) || DEFAULT_FOLDER;
      const baseCandidate = `${folder}/${safeName}.md`;
      let candidate = baseCandidate;
      let idx = 1;
      while (
        candidate !== path &&
        allNotes.some((n) => n.path === candidate && n.status !== 'deleted')
      ) {
        candidate = baseCandidate.replace(/\.md$/, `-${idx++}.md`);
      }
      if (candidate !== path) {
        await handleRenameNote(path, candidate, true);
      }
    },
    [handleRenameNote]
  );

  const handleSelectNote = async (path: string) => {
    if (activePath && activePath !== path) {
      const committed = await flushEditorDraftRef.current?.();
      await finalizeAutoTitleIfNeeded(activePath, committed ?? undefined);
    }
    setActivePath(path);
    setActiveFolder(getFolderOfPath(path) || DEFAULT_FOLDER);
    localStorage.setItem(LAST_OPEN_KEY, path);
    closeMobileDrawer();
    void refreshNoteFromRemote(path);
    if (window.innerWidth < 768) {
      setMode('read');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  const handleChangeMode = async (nextMode: EditorMode) => {
    const leavingWrite = (mode === 'write' || mode === 'split') && nextMode === 'read';
    if (leavingWrite) {
      const committed = await flushEditorDraftRef.current?.();
      await finalizeAutoTitleIfNeeded(activePath, committed ?? undefined);
    }
    setMode(nextMode);
    if (leavingWrite && config && navigator.onLine) {
      void runSync(config, true);
    }
  };

  const createNoteAtPath = async (rawPath: string, initialContent = '') => {
    const isCodeRepo = configRef.current?.repoMode === 'code';
    const cleaned = rawPath.trim().replace(/^\/+|\/+$/g, '');
    const withFolder =
      isCodeRepo || cleaned.includes('/') ? cleaned : `${DEFAULT_FOLDER}/${cleaned}`;
    const withExt =
      isCodeRepo || /\.(md|markdown|txt)$/i.test(withFolder) ? withFolder : `${withFolder}.md`;
    let candidate = withExt;
    let n = 1;
    while (notes.some((item) => item.path === candidate && item.status !== 'deleted')) {
      candidate = withExt.replace(/(\.[^.]+)$/, `-${n++}$1`);
    }

    const newNote: NoteRecord = {
      path: candidate,
      content: initialContent,
      updatedAt: Date.now(),
      status: 'local-only',
    };
    await saveNote(newNote);
    await reloadFromDB(candidate);
    setActiveFolder(getFolderOfPath(candidate) || DEFAULT_FOLDER);
    localStorage.setItem(LAST_OPEN_KEY, candidate);
    setMode('write');
    closeMobileDrawer();
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  // Every new note ALWAYS goes into a directory:
  // explicit folder (from folder row +) -> current note's folder -> activeFolder -> default `one`
  const handleCreateNote = async (explicitFolder?: string) => {
    if (activePath) {
      const committed = await flushEditorDraftRef.current?.();
      await finalizeAutoTitleIfNeeded(activePath, committed ?? undefined);
    }
    const targetFolder =
      explicitFolder || getFolderOfPath(activePath) || activeFolder || DEFAULT_FOLDER;
    const tempName = `未命名-${Date.now()}.md`;
    await createNoteAtPath(`${targetFolder}/${tempName}`, '');
    showToast(`已在「${targetFolder}」下新建`);
  };

  const handleCreateFolder = (folderPath: string) => {
    const cleaned = folderPath.trim().replace(/^\/+|\/+$/g, '');
    if (!cleaned) return;
    const nextFolders = customFolders.includes(cleaned)
      ? customFolders
      : [...customFolders, cleaned];
    setCustomFolders(nextFolders);
    setActiveFolder(cleaned);
    void persistWorkspaceMeta({ emptyFolders: nextFolders });
    showToast(`已创建目录「${cleaned}」`);
  };

  const handleTogglePinFolder = (folderPath: string) => {
    const isPinned = pinnedFolders.includes(folderPath);
    const nextPinned = isPinned
      ? pinnedFolders.filter((p) => p !== folderPath)
      : [folderPath, ...pinnedFolders];
    setPinnedFolders(nextPinned);
    void persistWorkspaceMeta({ pinnedFolders: nextPinned });
    showToast(isPinned ? '已取消目录置顶' : `已置顶「${folderPath.split('/').pop()}」`);
  };

  const handleReorderFolder = (
    folderPath: string,
    direction: 'up' | 'down',
    siblingPaths: string[]
  ) => {
    const idx = siblingPaths.indexOf(folderPath);
    if (idx < 0) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= siblingPaths.length) return;

    const nextSiblings = [...siblingPaths];
    [nextSiblings[idx], nextSiblings[swapIdx]] = [nextSiblings[swapIdx], nextSiblings[idx]];

    // Preserve order of non-sibling folders while placing updated siblings in exact new sequence
    const siblingSet = new Set(siblingPaths);
    const preserved = folderOrder.filter((p) => !siblingSet.has(p));
    const nextOrder = [...preserved, ...nextSiblings];
    setFolderOrder(nextOrder);
    void persistWorkspaceMeta({ folderOrder: nextOrder });
  };

  const handleMoveNote = async (oldPath: string, targetFolder: string) => {
    const cleanedFolder = targetFolder.trim().replace(/^\/+|\/+$/g, '');
    if (!cleanedFolder) return;
    const fileName = oldPath.split('/').pop() || oldPath;
    const nextPath = `${cleanedFolder}/${fileName}`;
    if (nextPath === oldPath) return;

    // 保留原目录和目标目录，避免把目录里最后一篇笔记移走后目录莫名消失
    const sourceFolder = getFolderOfPath(oldPath);
    const nextFolders = [...customFolders];
    let changed = false;
    if (sourceFolder && !nextFolders.includes(sourceFolder)) {
      nextFolders.push(sourceFolder);
      changed = true;
    }
    if (!nextFolders.includes(cleanedFolder)) {
      nextFolders.push(cleanedFolder);
      changed = true;
    }
    if (changed) {
      setCustomFolders(nextFolders);
      await persistWorkspaceMeta({ emptyFolders: nextFolders });
    }

    await handleRenameNote(oldPath, nextPath);
    showToast(`已移动到「${cleanedFolder}」`);
  };

  const handleDeleteFolder = async (folderPath: string) => {
    const cleaned = folderPath.trim().replace(/^\/+|\/+$/g, '');
    if (!cleaned || cleaned === DEFAULT_FOLDER) return;

    const affected = notes.filter(
      (n) =>
        n.status !== 'deleted' &&
        (n.path.startsWith(`${cleaned}/`) || getFolderOfPath(n.path) === cleaned)
    );

    const occupied = new Set(
      notes
        .filter((n) => n.status !== 'deleted' && !affected.includes(n))
        .map((n) => n.path)
    );
    const nextPinned = new Set(pinnedPaths);
    let nextActivePath = activePath;

    for (const note of affected) {
      const baseName = note.path.split('/').pop() || note.path;
      let target = `${DEFAULT_FOLDER}/${baseName}`;
      let idx = 1;
      while (occupied.has(target)) {
        target = `${DEFAULT_FOLDER}/${baseName.replace(/(\.[^.]+)$/, `-${idx++}$1`)}`;
      }
      occupied.add(target);

      await saveNote({
        path: target,
        content: note.content,
        updatedAt: Date.now(),
        status: 'local-only',
      });
      if (note.sha) {
        await saveNote({
          ...note,
          status: 'deleted',
          updatedAt: Date.now(),
        });
      } else {
        await removeNoteRecord(note.path);
      }

      if (nextPinned.has(note.path)) {
        nextPinned.delete(note.path);
        nextPinned.add(target);
      }
      if (nextActivePath === note.path) {
        nextActivePath = target;
      }
    }

    const nextCustomFolders = customFolders.filter(
      (f) => f !== cleaned && !f.startsWith(`${cleaned}/`)
    );
    const nextFolderOrder = folderOrder.filter(
      (f) => f !== cleaned && !f.startsWith(`${cleaned}/`)
    );
    const nextPinnedFolders = pinnedFolders.filter(
      (f) => f !== cleaned && !f.startsWith(`${cleaned}/`)
    );
    setCustomFolders(nextCustomFolders);
    setFolderOrder(nextFolderOrder);
    setPinnedFolders(nextPinnedFolders);
    if (activeFolder && (activeFolder === cleaned || activeFolder.startsWith(`${cleaned}/`))) {
      setActiveFolder(DEFAULT_FOLDER);
    }
    await persistWorkspaceMeta({
      emptyFolders: nextCustomFolders,
      folderOrder: nextFolderOrder,
      pinnedFolders: nextPinnedFolders,
      pinnedNotes: [...nextPinned],
    });

    if (affected.length > 0) {
      setPinnedPaths(nextPinned);
      localStorage.setItem(PINNED_KEY, JSON.stringify([...nextPinned]));
      await reloadFromDB(nextActivePath);
      if (nextActivePath) localStorage.setItem(LAST_OPEN_KEY, nextActivePath);
      scheduleAutoSync();
      showToast(`已删除目录「${cleaned}」，${affected.length} 篇笔记已移至「${DEFAULT_FOLDER}」`);
    } else {
      showToast(`已删除目录「${cleaned}」`);
    }
  };

  const handleChangeContent = async (path: string, content: string) => {
    const existing = notes.find((n) => n.path === path);
    if (!existing) return;
    const dbLatest = await getNote(path);
    const latestSha = dbLatest?.sha ?? existing.sha;
    const baseStatus = dbLatest?.status ?? existing.status;
    const updated: NoteRecord = {
      ...existing,
      sha: latestSha,
      content,
      updatedAt: Date.now(),
      syncError: undefined,
      status:
        baseStatus === 'conflict'
          ? 'conflict'
          : latestSha
            ? 'dirty'
            : 'local-only',
    };
    setNotes((prev) => prev.map((n) => (n.path === path ? updated : n)));
    await saveNote(updated);
    // 编辑模式打字期间仅本地实时保存，退出编辑或切后台时再统一提交，避免边写边传引发自冲突
    if (mode !== 'write') {
      scheduleAutoSync();
    }
  };

  const handleDeleteNote = async (path: string) => {
    const existing = await getNote(path);
    if (!existing) return;
    const sourceFolder = getFolderOfPath(path);
    let nextFolders = customFolders;
    if (sourceFolder && !customFolders.includes(sourceFolder)) {
      nextFolders = [...customFolders, sourceFolder];
      setCustomFolders(nextFolders);
    }
    if (existing.sha) {
      await saveNote({
        ...existing,
        status: 'deleted',
        updatedAt: Date.now(),
      });
    } else {
      await removeNoteRecord(path);
    }
    const metaPatch: Partial<Omit<WorkspaceMeta, 'version' | 'updatedAt'>> = {};
    if (nextFolders !== customFolders) {
      metaPatch.emptyFolders = nextFolders;
    }
    if (pinnedPaths.has(path)) {
      const next = new Set(pinnedPaths);
      next.delete(path);
      setPinnedPaths(next);
      metaPatch.pinnedNotes = [...next];
    }
    if (Object.keys(metaPatch).length > 0) {
      await persistWorkspaceMeta(metaPatch);
    }
    await reloadFromDB(null);
    showToast('已删除笔记');
    scheduleAutoSync();
  };

  const handleTogglePin = (path: string) => {
    const next = new Set(pinnedPaths);
    if (next.has(path)) {
      next.delete(path);
      showToast('已取消收藏');
    } else {
      next.add(path);
      showToast('已收藏');
    }
    setPinnedPaths(next);
    void persistWorkspaceMeta({ pinnedNotes: [...next] });
  };

  const handleResolveConflict = async (
    path: string,
    strategy: 'keep-local' | 'use-remote' | 'save-both'
  ) => {
    const note = notes.find((n) => n.path === path);
    if (!note || note.status !== 'conflict') return;

    if (strategy === 'keep-local') {
      await saveNote({
        ...note,
        sha: note.conflictRemoteSha ?? note.sha,
        status: 'dirty',
        conflictRemoteContent: undefined,
        conflictRemoteSha: undefined,
        updatedAt: Date.now(),
      });
    } else if (strategy === 'use-remote') {
      await saveNote({
        ...note,
        content: note.conflictRemoteContent ?? note.content,
        sha: note.conflictRemoteSha ?? note.sha,
        status: 'synced',
        conflictRemoteContent: undefined,
        conflictRemoteSha: undefined,
        updatedAt: Date.now(),
      });
    } else {
      const copyPath = path.replace(/(\.[^.]+)$/, ' (本地副本)$1');
      await saveNote({
        path: copyPath,
        content: note.content,
        updatedAt: Date.now(),
        status: 'local-only',
      });
      await saveNote({
        ...note,
        content: note.conflictRemoteContent ?? note.content,
        sha: note.conflictRemoteSha ?? note.sha,
        status: 'synced',
        conflictRemoteContent: undefined,
        conflictRemoteSha: undefined,
        updatedAt: Date.now(),
      });
    }

    await reloadFromDB(path);
    if (config) runSync(config, false);
  };

  const handleResolveSyncIssue = async (
    path: string,
    action: 'force-push' | 'use-remote' | 'discard-local'
  ) => {
    const note = notes.find((n) => n.path === path);
    if (!note) return;

    if (action === 'discard-local') {
      await removeNoteRecord(path);
      await reloadFromDB(null);
      showToast('已清除本地卡死记录');
      if (config && navigator.onLine) void runSync(config, false);
      return;
    }

    if (!config) {
      showToast('尚未连接 GitHub');
      return;
    }

    try {
      if (action === 'use-remote') {
        try {
          const remote = await fetchFileByPath(config, path);
          await saveNote({
            path,
            content: remote.content,
            sha: remote.sha,
            updatedAt: Date.now(),
            status: 'synced',
            syncError: undefined,
            conflictRemoteContent: undefined,
            conflictRemoteSha: undefined,
          });
          showToast('已采用云端版本');
        } catch (err) {
          if (err instanceof GitHubError && err.status === 404) {
            await removeNoteRecord(path);
            showToast('云端已无此文件，已清理本地记录');
          } else {
            throw err;
          }
        }
        await reloadFromDB(path);
        return;
      }

      if (action === 'force-push') {
        let latestSha = note.conflictRemoteSha ?? note.sha;
        try {
          const remote = await fetchFileByPath(config, path);
          latestSha = remote.sha;
        } catch (err) {
          if (err instanceof GitHubError && err.status === 404) {
            latestSha = undefined;
          }
        }
        await saveNote({
          ...note,
          sha: latestSha,
          status: latestSha ? 'dirty' : 'local-only',
          syncError: undefined,
          conflictRemoteContent: undefined,
          conflictRemoteSha: undefined,
          updatedAt: Date.now(),
        });
        await reloadFromDB(path);
        await runSync(config, false);
      }
    } catch (err) {
      showToast(`处理失败：${err instanceof Error ? err.message : '网络错误'}`);
    }
  };

  const persistRepos = (nextRepos: GitHubConfig[], nextActiveId: string | null) => {
    setRepos(nextRepos);
    setActiveRepoId(nextActiveId);
    localStorage.setItem(REPOS_KEY, JSON.stringify(nextRepos));
    if (nextActiveId) {
      localStorage.setItem(ACTIVE_REPO_KEY, nextActiveId);
    } else {
      localStorage.removeItem(ACTIVE_REPO_KEY);
    }
    const nextActive = nextRepos.find((r) => r.id === nextActiveId) ?? null;
    if (nextActive) {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(nextActive));
    } else {
      localStorage.removeItem(CONFIG_KEY);
    }
  };

  const handleSelectRepo = async (repoId: string) => {
    const target = repos.find((r) => (r.id || r.repo) === repoId);
    if (!target) return;
    await flushEditorDraftRef.current?.();
    const targetId = target.id || target.repo;
    setActiveDbNamespace(targetId);
    persistRepos(repos, targetId);
    setActivePath(null);
    setMode('read');
    await reloadFromDB(null, target.repoMode);
    showToast(`已切换到「${target.label || target.repo.split('/').pop()}」`);
    if (navigator.onLine) {
      void runSync(target, false);
    }
  };

  const handleSaveRepo = async (nextConfig: GitHubConfig, activate = true) => {
    const normalized: GitHubConfig = {
      ...nextConfig,
      id: nextConfig.id || (repos.length === 0 ? 'default' : `repo_${Date.now().toString(36)}`),
      branch: nextConfig.branch || 'main',
      repoMode: nextConfig.repoMode || 'notes',
    };
    const exists = repos.some((r) => r.id === normalized.id);
    const nextRepos = exists
      ? repos.map((r) => (r.id === normalized.id ? normalized : r))
      : [...repos, normalized];
    const nextActiveId = activate ? normalized.id! : activeRepoId || normalized.id!;

    setActiveDbNamespace(nextActiveId);
    persistRepos(nextRepos, nextActiveId);

    if (nextActiveId === normalized.id) {
      const existingNotes = await getAllNotes(normalized.id);
      const welcome = existingNotes.find(
        (n) =>
          n.path === WELCOME_NOTE.path &&
          n.status === 'local-only' &&
          n.content === WELCOME_NOTE.content
      );
      if (welcome) {
        await removeNoteRecord(welcome.path, normalized.id);
      }
      setActivePath(null);
      setMode('read');
      await reloadFromDB(null);
      await runSync(normalized, false);
    }
  };

  const handleDeleteRepo = async (repoId: string) => {
    const nextRepos = repos.filter((r) => (r.id || r.repo) !== repoId);
    const nextActiveId =
      activeRepoId === repoId ? (nextRepos[0]?.id ?? null) : activeRepoId;
    await deleteRepoDatabase(repoId);
    setActiveDbNamespace(nextActiveId);
    persistRepos(nextRepos, nextActiveId);
    setActivePath(null);
    setMode('read');
    await reloadFromDB(null);
    showToast('已移除该仓库配置');
    const nextActive = nextRepos.find((r) => r.id === nextActiveId);
    if (nextActive && navigator.onLine) {
      void runSync(nextActive, true);
    }
  };

  const handleClearCache = async () => {
    await clearAllNotes();
    await reloadFromDB(null);
    if (config && navigator.onLine) {
      await runSync(config, false);
    } else {
      await saveNote(WELCOME_NOTE);
      await reloadFromDB(WELCOME_NOTE.path);
    }
  };

  const handleOverwriteRepoLocal = async (repoId: string) => {
    const target = repos.find((r) => (r.id || r.repo) === repoId);
    const name = target?.label || target?.repo.split('/').pop() || '该仓库';
    await deleteRepoDatabase(repoId);
    if (repoId === activeRepoId) {
      setActivePath(null);
      setMode('read');
      await reloadFromDB(null);
      if (target && navigator.onLine) {
        await runSync(target, false);
      } else {
        showToast(`已清空「${name}」本地缓存`);
      }
    } else {
      showToast(`已清空「${name}」本地缓存，切换时将从云端拉取`);
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') {
      showToast('纸坞已安装到你的设备');
      setInstallPrompt(null);
    }
  };

  const activeNote =
    notes.find((n) => n.path === activePath && n.status !== 'deleted') ?? null;

  const headings = useMemo(
    () => (activeNote ? extractHeadings(activeNote.content) : []),
    [activeNote?.content]
  );

  const availableFolders = useMemo(() => {
    const set = new Set<string>();
    for (const f of customFolders) {
      const cleaned = f.trim().replace(/^\/+|\/+$/g, '');
      if (cleaned) set.add(cleaned);
    }
    for (const n of notes) {
      if (n.status === 'deleted') continue;
      if (n.path.includes('/')) {
        const parts = n.path.split('/').slice(0, -1);
        for (let i = 0; i < parts.length; i++) {
          set.add(parts.slice(0, i + 1).join('/'));
        }
      }
    }
    return Array.from(set).sort((x, y) => x.localeCompare(y, 'zh-CN'));
  }, [customFolders, notes]);

  const handleJumpHeading = (id: string) => {
    if (mode === 'write') {
      setMode('read');
      requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } else {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const spiritSceneKey = `${mobileDrawerOpen ? 'drawer' : 'note'}:${settingsOpen ? 'modal' : 'main'}:${mode}`;

  return (
    <div
      className="min-h-[100dvh] md:h-[100dvh] md:overflow-hidden flex w-full zhiwu-backdrop text-paper-ink"
      onTouchStart={handleRootTouchStart}
      onTouchMove={handleRootTouchMove}
      onTouchEnd={handleRootTouchEnd}
      onTouchCancel={handleRootTouchEnd}
    >
      {/* 移动端顶部安全区实色顶帽：保证阅读/写作态与滚动时状态栏底色始终同步 */}
      <div
        aria-hidden="true"
        className="md:hidden fixed top-0 left-0 right-0 z-[35] pointer-events-none"
        style={{
          height: 'env(safe-area-inset-top, 0px)',
          backgroundColor: 'var(--paper-bg-solid)',
        }}
      />

      {/* ====================================================================
          DESKTOP SIDEBAR
          ==================================================================== */}
      {!isMobile && showDesktopSidebar && (
        <div className="w-64 lg:w-72 shrink-0 h-full">
          <Sidebar
            notes={notes}
            customFolders={customFolders}
            folderOrder={folderOrder}
            pinnedFolders={pinnedFolders}
            activePath={activePath}
            activeFolder={activeFolder}
            pinnedPaths={pinnedPaths}
            config={config}
            repos={repos}
            activeRepoId={activeRepoId}
            isSyncing={isSyncing}
            syncStatusText={syncStatusText}
            lastSyncedAt={lastSyncedAt}
            isOnline={isOnline}
            onSelectNote={handleSelectNote}
            onSelectFolder={setActiveFolder}
            onCreateNote={handleCreateNote}
            onCreateFolder={handleCreateFolder}
            onDeleteFolder={handleDeleteFolder}
            onTogglePinFolder={handleTogglePinFolder}
            onReorderFolder={handleReorderFolder}
            onTogglePinNote={handleTogglePin}
            onDeleteNote={handleDeleteNote}
            onMoveNote={handleMoveNote}
            onOpenCommandPalette={() => setPaletteOpen(true)}
            onSelectRepo={handleSelectRepo}
            onOpenRepoSettings={() => {
              setSettingsSection('sync');
              setSettingsOpen(true);
            }}
            onResolveSyncIssue={handleResolveSyncIssue}
            onSync={() => runSync(undefined, false)}
            onOpenSettings={() => {
              setSettingsSection('appearance');
              setSettingsOpen(true);
            }}
          />
        </div>
      )}

      {/* ====================================================================
          MOBILE LEFT SLIDE-OUT DIRECTORY DRAWER (移动端单实例常驻挂载 + Framer Motion 1:1 物理跟手弹簧)
          ==================================================================== */}
      {isMobile && <motion.div
        style={{ display: drawerDisplay, backgroundColor: drawerBackdropBg }}
        className={`fixed inset-0 z-40 md:hidden overflow-hidden touch-pan-y ${
          mobileDrawerOpen ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        aria-hidden={!mobileDrawerOpen}
        onClick={() => closeMobileDrawer()}
      >
        <motion.div
          style={{ x: drawerX, width: drawerWidth }}
          className="relative h-full bg-paper-sidebar"
          onClick={(e) => e.stopPropagation()}
        >
          {/* 左侧 40px 防过冲延展区：抽屉微弹超过 0 时不露白边 */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 -left-10 w-10 bg-paper-sidebar"
          />
          <Sidebar
            notes={notes}
            customFolders={customFolders}
            folderOrder={folderOrder}
            pinnedFolders={pinnedFolders}
            activePath={activePath}
            activeFolder={activeFolder}
            pinnedPaths={pinnedPaths}
            config={config}
            repos={repos}
            activeRepoId={activeRepoId}
            isSyncing={isSyncing}
            syncStatusText={syncStatusText}
            lastSyncedAt={lastSyncedAt}
            isOnline={isOnline}
            onSelectNote={handleSelectNote}
            onSelectFolder={setActiveFolder}
            onCreateNote={handleCreateNote}
            onCreateFolder={handleCreateFolder}
            onDeleteFolder={handleDeleteFolder}
            onTogglePinFolder={handleTogglePinFolder}
            onReorderFolder={handleReorderFolder}
            onTogglePinNote={handleTogglePin}
            onDeleteNote={handleDeleteNote}
            onMoveNote={handleMoveNote}
            onOpenCommandPalette={() => {
              closeMobileDrawer();
              setPaletteOpen(true);
            }}
            onSelectRepo={handleSelectRepo}
            onOpenRepoSettings={() => {
              setSettingsSection('sync');
              setSettingsOpen(true);
            }}
            onResolveSyncIssue={handleResolveSyncIssue}
            onSync={() => runSync(undefined, false)}
            onOpenSettings={() => {
              // Keep Layer 2 (Directory) completely still underneath Layer 3 (Settings BottomSheet)
              setSettingsSection('appearance');
              setSettingsOpen(true);
            }}
          />
        </motion.div>
      </motion.div>}

      {/* ====================================================================
          MAIN PAPER EDITOR (Always open on a note, zero bottom Dock)
          ==================================================================== */}
      <Editor
        note={activeNote}
        mode={mode}
        isPinned={!!(activeNote && pinnedPaths.has(activeNote.path))}
        isSyncing={isSyncing}
        showDesktopSidebar={showDesktopSidebar}
        showToc={showToc}
        typography={typography}
        githubConfig={config}
        onToggleDesktopSidebar={() => setShowDesktopSidebar((v) => !v)}
        onToggleToc={() => setShowToc((v) => !v)}
        onTogglePin={handleTogglePin}
        onChangeMode={handleChangeMode}
        onChangeContent={handleChangeContent}
        flushDraftRef={flushEditorDraftRef}
        availableFolders={availableFolders}
        onCreateNote={() => handleCreateNote()}
        onRenameNote={handleRenameNote}
        onMoveNote={handleMoveNote}
        onDeleteNote={handleDeleteNote}
        onResolveConflict={handleResolveConflict}
        onResolveSyncIssue={handleResolveSyncIssue}
        onOpenDrawer={() => openMobileDrawer()}
        onSync={() => runSync(undefined, false)}
        onToast={showToast}
      />

      {/* Desktop Right-side TOC Outline */}
      {showToc && activeNote && (
        <div className="hidden md:flex h-full">
          <TocPanel
            headings={headings}
            onJump={handleJumpHeading}
            onClose={() => setShowToc(false)}
          />
        </div>
      )}

      {/* Full-screen Roaming Spirit Companion */}
      <FloatingSpirit
        spirit={spirit}
        visible={spiritEnabled}
        sceneKey={spiritSceneKey}
        quietMode={mode === 'write'}
      />

      {/* Quick Search Palette (Cmd/Ctrl + K) */}
      {paletteOpen && (
        <CommandPalette
          notes={notes}
          pinnedPaths={pinnedPaths}
          onSelectNote={handleSelectNote}
          onCreateNoteWithName={(name) => createNoteAtPath(`${DEFAULT_FOLDER}/${name}`, `# ${name}\n\n`)}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {/* Settings Modal (Works on BOTH Mobile & Desktop, always has X close button!) */}
      {settingsOpen && (
        <SettingsModal
          initialSection={settingsSection}
          repos={repos}
          activeRepoId={activeRepoId}
          themeMode={themeMode}
          skin={skin}
          typography={typography}
          spirit={spirit}
          spiritEnabled={spiritEnabled}
          canInstallPwa={!!installPrompt}
          onChangeThemeMode={handleChangeThemeMode}
          onChangeSkin={handleChangeSkin}
          onChangeTypography={setTypography}
          onChangeSpirit={setSpirit}
          onChangeSpiritEnabled={setSpiritEnabled}
          onInstallPwa={handleInstallPwa}
          onSaveRepo={handleSaveRepo}
          onSelectRepo={handleSelectRepo}
          onDeleteRepo={handleDeleteRepo}
          onOverwriteRepoLocal={handleOverwriteRepoLocal}
          onClearCache={handleClearCache}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-paper-ink text-paper-bg text-xs font-medium shadow-lg pointer-events-none"
          style={{ bottom: 'calc(28px + env(safe-area-inset-bottom, 0px))' }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
