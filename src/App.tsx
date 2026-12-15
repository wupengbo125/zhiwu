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
import { defaultSyncEngine, resolveSyncNamespace } from './lib/sync';
import { defaultRepoRegistry } from './lib/repos';
import {
  collectAvailableFolders,
  DEFAULT_FOLDER,
  defaultWorkspaceStore,
  getFolderOfPath,
  resolveCollisionSafePath,
} from './lib/workspace';
import {
  extractFirstLineTitle,
  extractHeadings,
  isCodeFile,
  upsertNoteTimestamps,
  isAutoDraftPath,
  sanitizeFileName,
} from './lib/markdown';
import {
  applyAppearanceToDom,
  loadSkin,
  loadThemeMode,
  loadTypography,
  saveSkin,
  saveThemeMode,
  saveTypography,
  subscribeSystemAppearance,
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

const PINNED_KEY = 'zhiwu_pinned_paths_v1';
const LAST_OPEN_KEY = 'zhiwu_last_open_path_v1';
const SPIRIT_KEY = 'zhiwu_spirit_v1';
const SPIRIT_ENABLED_KEY = 'zhiwu_spirit_enabled_v1';
const FOLDERS_KEY = 'zhiwu_folders_v1';
const FOLDER_ORDER_KEY = 'zhiwu_folder_order_v1';
const PINNED_FOLDERS_KEY = 'zhiwu_pinned_folders_v1';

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
  const resetScrollOnDrawerUnlockRef = useRef(false);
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

  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  // 目录抽屉展开时锁死底层笔记页面滚动，彻底防止 iOS 滚动穿透与右侧出现笔记页滚动条
  useEffect(() => {
    if (!mobileDrawerOpen || !isMobile) return;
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
      const shouldReset = resetScrollOnDrawerUnlockRef.current;
      resetScrollOnDrawerUnlockRef.current = false;
      window.scrollTo(0, shouldReset ? 0 : scrollY);
    };
  }, [mobileDrawerOpen, isMobile]);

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
    startTime: number;
    samples: { x: number; t: number }[];
    locked: 'none' | 'h' | 'v';
  } | null>(null);

  const hasActiveTextSelection = () => {
    if (typeof window === 'undefined') return false;
    const sel = window.getSelection?.();
    return Boolean(sel && !sel.isCollapsed && sel.toString().length > 0);
  };

  // 长按选中正文准备复制时，立即取消拉出目录手势，避免右滑扩选文字把目录抽屉拉出来
  useEffect(() => {
    const onSelectionChange = () => {
      if (hasActiveTextSelection() && edgeGestureRef.current?.dir === 'open') {
        if (edgeGestureRef.current.locked === 'h') {
          drawerX.set(-drawerWidth);
        }
        edgeGestureRef.current = null;
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [drawerX, drawerWidth]);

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
      // 正文已选中文本（准备复制/拖动选区手柄）时，禁止触发目录右滑手势
      if (hasActiveTextSelection()) {
        edgeGestureRef.current = null;
        return;
      }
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
        startTime: now,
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
        startTime: now,
        samples: [{ x: t.clientX, t: now }],
        locked: 'none',
      };
    }
  };

  const handleRootTouchMove = (e: React.TouchEvent) => {
    const g = edgeGestureRef.current;
    if (!g || settingsOpen || paletteOpen) return;
    if (g.dir === 'open' && hasActiveTextSelection()) {
      if (g.locked === 'h') {
        drawerX.set(-drawerWidth);
      }
      edgeGestureRef.current = null;
      return;
    }
    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;

    if (g.locked === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      // 手指长按停留超过 320ms 后才开始滑动，属于长按选字/复制手势，不拉出目录
      if (g.dir === 'open' && performance.now() - g.startTime > 320) {
        edgeGestureRef.current = null;
        return;
      }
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
    const state = defaultRepoRegistry.load();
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

  const [showDesktopSidebar, setShowDesktopSidebar] = useState(true);
  const [showToc, setShowToc] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'appearance' | 'sync'>('appearance');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [findRequest, setFindRequest] = useState<{ query: string; nonce: number } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const syncingRef = useRef(false);
  const pendingSyncRef = useRef<{ cfg: GitHubConfig; silent: boolean } | null>(null);
  const configRef = useRef<GitHubConfig | null>(config);
  configRef.current = config;
  const prevOnlineRef = useRef<boolean>(navigator.onLine);
  const lastSyncedAtRef = useRef<number>(0);
  const autoSyncTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const reloadSeqRef = useRef(0);
  const flushEditorDraftRef = useRef<(() => Promise<string | null>) | null>(null);
  const discardEditorDraftRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches);
      if (!e.matches) {
        setMobileDrawerOpen(false);
        drawerX.set(-calcDrawerWidth());
      }
    };
    setIsMobile(mq.matches);
    if (!mq.matches) {
      setMobileDrawerOpen(false);
      drawerX.set(-calcDrawerWidth());
    }
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [drawerX]);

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
    saveThemeMode(themeMode);
    saveSkin(skin);
    if (themeMode === 'system') {
      return subscribeSystemAppearance(apply);
    }
  }, [themeMode, skin]);

  useEffect(() => {
    saveTypography(typography);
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
      const seq = ++reloadSeqRef.current;
      const ns = getActiveDbNamespace();
      const [all, meta, wsRecord] = await Promise.all([
        getAllNotes(ns),
        getSyncMeta(ns),
        getWorkspaceMetaRecord(ns),
      ]);
      if (seq !== reloadSeqRef.current || getActiveDbNamespace() !== ns) {
        return;
      }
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

      if (isCodeRepo) {
        setActiveFolder((cur) =>
          cur === DEFAULT_FOLDER && !visible.some((n) => n.path.startsWith(`${DEFAULT_FOLDER}/`))
            ? null
            : cur
        );
      }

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

      const syncNamespace = resolveSyncNamespace(cfg);
      syncingRef.current = true;
      setIsSyncing(true);
      setSyncStatusText('同步中...');
      try {
        const res = await defaultSyncEngine.sync(cfg, (msg) => {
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
          const queuedNs = resolveSyncNamespace(queued.cfg);
          if (queuedNs === getActiveDbNamespace()) {
            void runSync(queued.cfg, queued.silent);
          }
        }
      }
    },
    [reloadFromDB, showToast]
  );

  const handleManualSync = useCallback(async () => {
    await flushEditorDraftRef.current?.();
    await runSync(undefined, false);
  }, [runSync]);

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
    const ns = resolveSyncNamespace(cfg);
    try {
      const updated = await defaultSyncEngine.refreshNote(cfg, path);
      if (updated && getActiveDbNamespace() === ns) {
        setNotes((prev) => prev.map((n) => (n.path === path ? updated : n)));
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
        if (settingsOpen) {
          setSettingsOpen(false);
        } else if (mobileDrawerOpen) {
          closeMobileDrawer();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [config, runSync, showToast, settingsOpen, mobileDrawerOpen, closeMobileDrawer]);

  // 切入后台时：编辑中仅落盘本地防丢，非编辑态再静默同步
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void (async () => {
          await flushEditorDraftRef.current?.();
          if (mode !== 'write' && config && navigator.onLine && !syncingRef.current) {
            void runSync(config, true);
          }
        })();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [config, mode, runSync]);

  useEffect(() => {
    return () => {
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
    };
  }, [activeRepoId]);

  const scheduleAutoSync = useCallback(() => {
    if (!config || !navigator.onLine) return;
    if (autoSyncTimerRef.current) window.clearTimeout(autoSyncTimerRef.current);
    const cfg = config;
    autoSyncTimerRef.current = window.setTimeout(() => {
      autoSyncTimerRef.current = null;
      if (resolveSyncNamespace(cfg) !== getActiveDbNamespace()) return;
      runSync(cfg, true);
    }, 4500);
  }, [config, runSync]);

  const folderOrderRef = useRef(folderOrder);
  folderOrderRef.current = folderOrder;
  const pinnedFoldersRef = useRef(pinnedFolders);
  pinnedFoldersRef.current = pinnedFolders;
  const pinnedPathsRef = useRef(pinnedPaths);
  pinnedPathsRef.current = pinnedPaths;
  const customFoldersRef = useRef(customFolders);
  customFoldersRef.current = customFolders;

  const persistWorkspaceMeta = useCallback(
    async (patch: Partial<Omit<WorkspaceMeta, 'version' | 'updatedAt'>>) => {
      const nextFolderOrder = patch.folderOrder ?? folderOrderRef.current;
      const nextPinnedFolders = patch.pinnedFolders ?? pinnedFoldersRef.current;
      const nextPinnedNotes = patch.pinnedNotes ?? [...pinnedPathsRef.current];
      const nextEmptyFolders = patch.emptyFolders ?? customFoldersRef.current;

      folderOrderRef.current = nextFolderOrder;
      pinnedFoldersRef.current = nextPinnedFolders;
      pinnedPathsRef.current = new Set(nextPinnedNotes);
      customFoldersRef.current = nextEmptyFolders;

      const nextMeta: WorkspaceMeta = {
        version: 1,
        folderOrder: nextFolderOrder,
        pinnedFolders: nextPinnedFolders,
        pinnedNotes: nextPinnedNotes,
        emptyFolders: nextEmptyFolders,
        updatedAt: Date.now(),
      };
      await defaultWorkspaceStore.saveWorkspaceMeta(getActiveDbNamespace(), nextMeta);
      scheduleAutoSync();
    },
    [scheduleAutoSync]
  );

  const handleRenameNote = useCallback(
    async (oldPath: string, newPath: string, silent = false): Promise<boolean> => {
      const res = await defaultWorkspaceStore.renameNote(getActiveDbNamespace(), oldPath, newPath);
      if (!res.ok) {
        if (res.reason === 'duplicate' && !silent) showToast('已存在同名笔记，请换个名字');
        return false;
      }

      if (pinnedPathsRef.current.has(oldPath)) {
        const next = new Set(pinnedPathsRef.current);
        next.delete(oldPath);
        next.add(newPath);
        setPinnedPaths(next);
        await persistWorkspaceMeta({ pinnedNotes: [...next] });
      }

      const isRenamingActive = oldPath === activePath;
      await reloadFromDB(isRenamingActive ? newPath : undefined);
      if (isRenamingActive) {
        setActiveFolder(
          getFolderOfPath(newPath) || (configRef.current?.repoMode === 'code' ? null : DEFAULT_FOLDER)
        );
        localStorage.setItem(LAST_OPEN_KEY, newPath);
      }
      scheduleAutoSync();
      return true;
    },
    [activePath, persistWorkspaceMeta, reloadFromDB, scheduleAutoSync, showToast]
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
      const isCodeRepo = configRef.current?.repoMode === 'code';
      const folder = getFolderOfPath(path) || (isCodeRepo ? null : DEFAULT_FOLDER);
      const baseCandidate = folder ? `${folder}/${safeName}.md` : `${safeName}.md`;
      const occupied = allNotes.filter((n) => n.status !== 'deleted').map((n) => n.path);
      const candidate = resolveCollisionSafePath(baseCandidate, occupied, path);
      if (candidate !== path) {
        await handleRenameNote(path, candidate, true);
      }
    },
    [handleRenameNote]
  );

  const handleSelectNote = async (path: string, highlightQuery?: string) => {
    if (activePath && activePath !== path) {
      const committed = await flushEditorDraftRef.current?.();
      await finalizeAutoTitleIfNeeded(activePath, committed ?? undefined);
    }
    setActivePath(path);
    setActiveFolder(getFolderOfPath(path) || (configRef.current?.repoMode === 'code' ? null : DEFAULT_FOLDER));
    localStorage.setItem(LAST_OPEN_KEY, path);
    closeMobileDrawer();
    void refreshNoteFromRemote(path);
    if (highlightQuery && highlightQuery.trim()) {
      setFindRequest({ query: highlightQuery.trim(), nonce: Date.now() });
    } else {
      setFindRequest(null);
    }
    if (window.innerWidth < 768) {
      setMode('read');
      if (!highlightQuery?.trim()) {
        if (mobileDrawerOpen) resetScrollOnDrawerUnlockRef.current = true;
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    }
  };

  const handleChangeMode = (nextMode: EditorMode) => {
    const leavingWrite = (mode === 'write' || mode === 'split') && nextMode === 'read';
    if (!leavingWrite) {
      // 同步切换进入编辑态，保证 iOS Safari 可在同一用户手势栈内立刻 focus 并弹出键盘
      setMode(nextMode);
      return;
    }
    return (async () => {
      const committed = await flushEditorDraftRef.current?.();
      await finalizeAutoTitleIfNeeded(activePath, committed ?? undefined);
      setMode(nextMode);
      if (config && navigator.onLine) {
        void runSync(config, true);
      }
    })();
  };

  const createNoteAtPath = async (rawPath: string, initialContent = '') => {
    if (activePath) {
      const committed = await flushEditorDraftRef.current?.();
      await finalizeAutoTitleIfNeeded(activePath, committed ?? undefined);
    }
    const repoMode = configRef.current?.repoMode || 'notes';
    const created = await defaultWorkspaceStore.createNote(getActiveDbNamespace(), rawPath, {
      initialContent,
      repoMode,
    });
    const candidate = created.path;
    await reloadFromDB(candidate);
    setActiveFolder(getFolderOfPath(candidate) || (repoMode === 'code' ? null : DEFAULT_FOLDER));
    localStorage.setItem(LAST_OPEN_KEY, candidate);
    setMode('write');
    if (mobileDrawerOpen) resetScrollOnDrawerUnlockRef.current = true;
    closeMobileDrawer();
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  // Notes mode puts every new note into a directory; code mode allows root-level files when no folder is selected
  const handleCreateNote = async (explicitFolder?: string) => {
    if (activePath) {
      const committed = await flushEditorDraftRef.current?.();
      await finalizeAutoTitleIfNeeded(activePath, committed ?? undefined);
    }
    const isCodeRepo = configRef.current?.repoMode === 'code';
    const targetFolder =
      explicitFolder || getFolderOfPath(activePath) || activeFolder || (isCodeRepo ? null : DEFAULT_FOLDER);
    const tempName = `未命名-${Date.now()}.md`;
    const rawPath = targetFolder ? `${targetFolder}/${tempName}` : tempName;
    await createNoteAtPath(rawPath, '');
    showToast(targetFolder ? `已在「${targetFolder}」下新建` : '已在根目录新建');
  };

  const handleCreateFolder = (folderPath: string) => {
    const cleaned = folderPath.trim().replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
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

    if (oldPath === activePath) {
      await flushEditorDraftRef.current?.();
    }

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

    const ok = await handleRenameNote(oldPath, nextPath);
    if (ok) showToast(`已移动到「${cleanedFolder}」`);
  };

  const handleDeleteFolder = async (folderPath: string) => {
    const cleaned = folderPath.trim().replace(/^\/+|\/+$/g, '');
    const isCodeRepo = configRef.current?.repoMode === 'code';
    if (!cleaned || (!isCodeRepo && cleaned === DEFAULT_FOLDER)) return;

    if (activePath && (activePath.startsWith(`${cleaned}/`) || getFolderOfPath(activePath) === cleaned)) {
      await flushEditorDraftRef.current?.();
    }

    const fallbackFolder = isCodeRepo ? null : DEFAULT_FOLDER;
    const { movedCount, relocatedPaths } = await defaultWorkspaceStore.deleteFolder(
      getActiveDbNamespace(),
      cleaned,
      { fallbackFolder }
    );

    const nextPinned = new Set(pinnedPaths);
    let nextActivePath = activePath;
    for (const [oldPath, target] of relocatedPaths.entries()) {
      if (nextPinned.has(oldPath)) {
        nextPinned.delete(oldPath);
        nextPinned.add(target);
      }
      if (nextActivePath === oldPath) {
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
      setActiveFolder(fallbackFolder);
    }
    await persistWorkspaceMeta({
      emptyFolders: nextCustomFolders,
      folderOrder: nextFolderOrder,
      pinnedFolders: nextPinnedFolders,
      pinnedNotes: [...nextPinned],
    });

    if (movedCount > 0) {
      setPinnedPaths(nextPinned);
      await reloadFromDB(nextActivePath);
      if (nextActivePath) localStorage.setItem(LAST_OPEN_KEY, nextActivePath);
      scheduleAutoSync();
      showToast(
        fallbackFolder
          ? `已删除目录「${cleaned}」，${movedCount} 篇笔记已移至「${fallbackFolder}」`
          : `已删除目录「${cleaned}」，${movedCount} 个文件已移至根目录`
      );
    } else {
      showToast(`已删除目录「${cleaned}」`);
    }
  };

  const handleChangeContent = async (path: string, content: string) => {
    const existing = notes.find((n) => n.path === path && n.status !== 'deleted');
    if (!existing) return;
    const finalContent =
      !isCodeFile(path) && content.trim() ? upsertNoteTimestamps(content) : content;
    const updated = await defaultWorkspaceStore.updateNoteContent(
      getActiveDbNamespace(),
      path,
      finalContent,
      existing
    );
    if (!updated) return;
    setNotes((prev) => prev.map((n) => (n.path === path ? updated : n)));
    // 编辑模式打字期间仅本地实时保存，退出编辑或切后台时再统一提交，避免边写边传引发自冲突
    if (mode !== 'write') {
      scheduleAutoSync();
    }
  };

  const handleDeleteNote = async (path: string) => {
    const { deleted, sourceFolder } = await defaultWorkspaceStore.deleteNote(
      getActiveDbNamespace(),
      path
    );
    if (!deleted) return;
    let nextFolders = customFolders;
    if (sourceFolder && !customFolders.includes(sourceFolder)) {
      nextFolders = [...customFolders, sourceFolder];
      setCustomFolders(nextFolders);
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
    if (path === activePath) {
      setMode('read');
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
    const resolved = await defaultSyncEngine.resolveConflict(config, path, strategy);
    if (!resolved) return;
    await reloadFromDB(path);
    if (config) runSync(config, false);
  };

  const handleResolveSyncIssue = async (
    path: string,
    action: 'force-push' | 'use-remote' | 'discard-local'
  ) => {
    if (action !== 'discard-local' && !config) {
      showToast('尚未连接 GitHub');
      return;
    }
    try {
      if (action === 'force-push' && path === activePath) {
        await flushEditorDraftRef.current?.();
      }
      const res = await defaultSyncEngine.resolveSyncIssue(config, path, action);
      if (res.outcome === 'noop') return;
      if (action !== 'force-push' && path === activePath) {
        discardEditorDraftRef.current?.();
      }
      await reloadFromDB(res.preferredPath);
      if (res.outcome === 'discarded') {
        showToast('已清除本地卡死记录');
        if (res.shouldSync && config && navigator.onLine) void runSync(config, false);
      } else if (res.outcome === 'used-remote') {
        showToast('已采用云端版本');
      } else if (res.outcome === 'deleted-missing-remote') {
        showToast('云端已无此文件，已清理本地记录');
      } else if (res.outcome === 'queued-force-push' && config) {
        await runSync(config, false);
      }
    } catch (err) {
      showToast(`处理失败：${err instanceof Error ? err.message : '网络错误'}`);
    }
  };

  const persistRepos = (nextRepos: GitHubConfig[], nextActiveId: string | null) => {
    const savedState = defaultRepoRegistry.saveState(nextRepos, nextActiveId);
    setRepos(savedState.repos);
    setActiveRepoId(savedState.activeRepoId);
  };

  const handleSelectRepo = async (repoId: string) => {
    const target = repos.find((r) => (r.id || r.repo) === repoId);
    if (!target) return;
    if (autoSyncTimerRef.current) {
      window.clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }
    await flushEditorDraftRef.current?.();
    const targetId = target.id || target.repo;
    setActiveDbNamespace(targetId);
    persistRepos(repos, targetId);
    setActivePath(null);
    setActiveFolder(target.repoMode === 'code' ? null : DEFAULT_FOLDER);
    setMode('read');
    await reloadFromDB(null, target.repoMode);
    showToast(`已切换到「${target.label || target.repo.split('/').pop()}」`);
    if (navigator.onLine) {
      void runSync(target, false);
    }
  };

  const handleSaveRepo = async (nextConfig: GitHubConfig, activate = true) => {
    const committed = await flushEditorDraftRef.current?.();
    await finalizeAutoTitleIfNeeded(activePath, committed ?? undefined);
    const { state: nextState, saved: normalized } = defaultRepoRegistry.upsertRepo(
      { repos, activeRepoId },
      nextConfig,
      activate
    );
    const nextActiveId = nextState.activeRepoId;
    setActiveDbNamespace(nextActiveId);
    setRepos(nextState.repos);
    setActiveRepoId(nextActiveId);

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
    const isDeletingActive = repoId === activeRepoId;
    if (isDeletingActive) {
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
      await flushEditorDraftRef.current?.();
    }
    await deleteRepoDatabase(repoId);
    const nextState = defaultRepoRegistry.removeRepo({ repos, activeRepoId }, repoId);
    const nextRepos = nextState.repos;
    const nextActiveId = nextState.activeRepoId;
    setRepos(nextRepos);
    showToast('已移除该仓库配置');

    if (!isDeletingActive && nextActiveId === activeRepoId) {
      return;
    }

    setActiveDbNamespace(nextActiveId);
    setActiveRepoId(nextActiveId);
    setActivePath(null);
    setMode('read');
    await reloadFromDB(null);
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
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }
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
    () => (activeNote && !isCodeFile(activeNote.path) ? extractHeadings(activeNote.content) : []),
    [activeNote?.content, activeNote?.path]
  );

  const availableFolders = useMemo(
    () => collectAvailableFolders(notes, customFolders),
    [customFolders, notes]
  );

  const handleJumpHeading = async (id: string) => {
    if (mode === 'write') {
      await handleChangeMode('read');
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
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
            onSync={handleManualSync}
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
            onSync={handleManualSync}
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
        onCancelEdit={() => setMode('read')}
        onChangeContent={handleChangeContent}
        flushDraftRef={flushEditorDraftRef}
        discardDraftRef={discardEditorDraftRef}
        availableFolders={availableFolders}
        onCreateNote={() => handleCreateNote()}
        onRenameNote={async (oldPath, newPath) => { await handleRenameNote(oldPath, newPath); }}
        onMoveNote={handleMoveNote}
        onDeleteNote={handleDeleteNote}
        onResolveConflict={handleResolveConflict}
        onResolveSyncIssue={handleResolveSyncIssue}
        onOpenDrawer={() => openMobileDrawer()}
        onSync={handleManualSync}
        onToast={showToast}
        externalFindQuery={findRequest}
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
          onCreateNoteWithName={(name) => {
            const isCodeRepo = configRef.current?.repoMode === 'code';
            return isCodeRepo
              ? createNoteAtPath(name, '')
              : createNoteAtPath(`${DEFAULT_FOLDER}/${name}`, `# ${name}\n\n`);
          }}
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
