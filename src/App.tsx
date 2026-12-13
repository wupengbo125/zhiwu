import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, PenLine, User } from 'lucide-react';
import type { GitHubConfig, NoteRecord } from './types';
import {
  clearAllNotes,
  getAllNotes,
  getSyncMeta,
  removeNoteRecord,
  saveNote,
} from './lib/db';
import { syncWithGitHub } from './lib/sync';
import { extractHeadings } from './lib/markdown';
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
import { SettingsContent, SettingsModal } from './components/SettingsModal';
import { CommandPalette } from './components/CommandPalette';
import { TocPanel } from './components/TocPanel';
import { FloatingSpirit } from './components/SpiritPet';

const CONFIG_KEY = 'zhiwu_github_config_v1';
const MODE_KEY = 'zhiwu_theme_mode_v2';
const SKIN_KEY = 'zhiwu_skin_v2';
const TYPO_KEY = 'zhiwu_typo_v1';
const PINNED_KEY = 'zhiwu_pinned_paths_v1';
const LAST_OPEN_KEY = 'zhiwu_last_open_path_v1';
const SPIRIT_KEY = 'zhiwu_spirit_v1';
const SPIRIT_VISIBLE_KEY = 'zhiwu_spirit_visible_v1';
const FOLDERS_KEY = 'zhiwu_folders_v1';

type MobileScreen = 'library' | 'note' | 'me';

const WELCOME_NOTE: NoteRecord = {
  path: '欢迎来到纸坞.md',
  content: `# 欢迎来到纸坞

一张安静的纸，把 Markdown 笔记存进自己的 GitHub 仓库。

## 常用操作
- [ ] 在「我的 → GitHub 同步」填入 \`wupengbo125/zhiwu-notes\` 和 Token
- [ ] 电脑端按 \`⌘K\` / \`Ctrl+K\` 快速搜索，按 \`⌘S\` / \`Ctrl+S\` 立即同步
- [ ] 编辑时支持直接粘贴截图，自动存到仓库 \`assets/\` 目录
- [ ] 阅读模式下可直接点击上方待办方框打勾
`,
  updatedAt: Date.now(),
  status: 'local-only',
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function loadConfig(): GitHubConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GitHubConfig;
    if (parsed?.repo && parsed?.token) return parsed;
    return null;
  } catch {
    return null;
  }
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

function loadSpirit(): SpiritKey {
  const saved = localStorage.getItem(SPIRIT_KEY);
  return getSpiritOption(saved || 'mycat').key;
}

function loadSpiritVisible(): boolean {
  const saved = localStorage.getItem(SPIRIT_VISIBLE_KEY);
  if (saved === '0') return false;
  return true;
}

function loadCustomFolders(): string[] {
  try {
    const raw = localStorage.getItem(FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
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

function getFolderOfPath(path: string | null): string | null {
  if (!path || !path.includes('/')) return null;
  return path.split('/').slice(0, -1).join('/');
}

export default function App() {
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [customFolders, setCustomFolders] = useState<string[]>(() => loadCustomFolders());
  const [activePath, setActivePath] = useState<string | null>(null);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [mode, setMode] = useState<EditorMode>('read');
  const [mobileScreen, setMobileScreen] = useState<MobileScreen>('library');

  const [config, setConfig] = useState<GitHubConfig | null>(() => loadConfig());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const [skin, setSkin] = useState<SkinKey>(() => loadSkin());
  const [typography, setTypography] = useState<TypographyPrefs>(() => loadTypography());
  const [spirit, setSpirit] = useState<SpiritKey>(() => loadSpirit());
  const [spiritVisible, setSpiritVisible] = useState<boolean>(() => loadSpiritVisible());
  const [pinnedPaths, setPinnedPaths] = useState<Set<string>>(() => loadPinned());

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatusText, setSyncStatusText] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | undefined>();
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  const [showDesktopSidebar, setShowDesktopSidebar] = useState(true);
  const [showToc, setShowToc] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const syncingRef = useRef(false);
  const autoSyncTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Sync data-mode, data-skin, dark class, and single theme-color meta tag
  useEffect(() => {
    const apply = () => {
      const resolved = resolveThemeMode(themeMode);
      const root = document.documentElement;
      root.setAttribute('data-mode', resolved);
      root.setAttribute('data-skin', skin);
      document.body.setAttribute('data-mode', resolved);
      document.body.setAttribute('data-skin', skin);
      if (resolved === 'dark') root.classList.add('dark');
      else root.classList.remove('dark');

      const skinOpt = getSkinOption(skin);
      const color = resolved === 'dark' ? skinOpt.themeColorDark : skinOpt.themeColorLight;
      let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
      if (!meta) {
        meta = document.createElement('meta');
        meta.name = 'theme-color';
        document.head.appendChild(meta);
      }
      meta.content = color;
    };

    apply();
    localStorage.setItem(MODE_KEY, themeMode);
    localStorage.setItem(SKIN_KEY, skin);

    if (themeMode === 'system' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [themeMode, skin]);

  useEffect(() => {
    localStorage.setItem(TYPO_KEY, JSON.stringify(typography));
  }, [typography]);

  useEffect(() => {
    localStorage.setItem(SPIRIT_KEY, spirit);
  }, [spirit]);

  useEffect(() => {
    localStorage.setItem(SPIRIT_VISIBLE_KEY, spiritVisible ? '1' : '0');
  }, [spiritVisible]);

  useEffect(() => {
    localStorage.setItem(FOLDERS_KEY, JSON.stringify(customFolders));
  }, [customFolders]);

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

  const reloadFromDB = useCallback(async (preferredPath?: string | null) => {
    const all = await getAllNotes();
    const meta = await getSyncMeta();
    setNotes(all);
    setLastSyncedAt(meta.lastSyncedAt);

    const visible = all
      .filter((n) => n.status !== 'deleted')
      .sort((a, b) => b.updatedAt - a.updatedAt);

    setActivePath((current) => {
      const target = preferredPath ?? current ?? localStorage.getItem(LAST_OPEN_KEY);
      if (target && visible.some((n) => n.path === target)) return target;
      return visible[0]?.path ?? null;
    });
  }, []);

  const runSync = useCallback(
    async (overrideConfig?: GitHubConfig, silent = false) => {
      const cfg = overrideConfig ?? config;
      if (!cfg || syncingRef.current) return;
      if (!navigator.onLine) {
        if (!silent) showToast('当前离线，改动已存在本地');
        return;
      }

      syncingRef.current = true;
      setIsSyncing(true);
      setSyncStatusText('同步中...');
      try {
        const res = await syncWithGitHub(cfg, (msg) => setSyncStatusText(msg));
        await reloadFromDB();
        if (!silent) {
          if (res.conflicts > 0) {
            showToast(`同步完成，有 ${res.conflicts} 篇笔记存在冲突`);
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
      } catch (err) {
        const msg = err instanceof Error ? err.message : '同步失败';
        showToast(`同步失败：${msg}`);
      } finally {
        syncingRef.current = false;
        setIsSyncing(false);
        setSyncStatusText('');
      }
    },
    [config, reloadFromDB, showToast]
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      const existing = await getAllNotes();
      const cfg = loadConfig();
      if (existing.length === 0 && !cfg) {
        await saveNote(WELCOME_NOTE);
      }
      if (!mounted) return;
      await reloadFromDB();
      if (cfg && navigator.onLine) {
        runSync(cfg, true);
      }
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isOnline && config) {
      runSync(config, true);
    }
  }, [isOnline, config, runSync]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (config) runSync(config, false);
        else showToast('已保存在本地');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [config, runSync, showToast]);

  const scheduleAutoSync = useCallback(() => {
    if (!config || !navigator.onLine) return;
    if (autoSyncTimerRef.current) window.clearTimeout(autoSyncTimerRef.current);
    autoSyncTimerRef.current = window.setTimeout(() => {
      runSync(config, true);
    }, 4500);
  }, [config, runSync]);

  const handleSelectNote = (path: string) => {
    setActivePath(path);
    setActiveFolder(getFolderOfPath(path));
    localStorage.setItem(LAST_OPEN_KEY, path);
    if (window.innerWidth < 768) {
      setMode('read');
      setMobileScreen('note');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  const createNoteAtPath = async (rawPath: string, titleHeading?: string) => {
    const cleaned = rawPath.trim().replace(/^\/+|\/+$/g, '');
    const withExt = /\.(md|markdown|txt)$/i.test(cleaned) ? cleaned : `${cleaned}.md`;
    let candidate = withExt;
    let n = 1;
    while (notes.some((item) => item.path === candidate && item.status !== 'deleted')) {
      candidate = withExt.replace(/(\.[^.]+)$/, `-${n++}$1`);
    }
    const heading =
      titleHeading || candidate.split('/').pop()!.replace(/\.(md|markdown|txt)$/i, '');

    const newNote: NoteRecord = {
      path: candidate,
      content: `# ${heading}\n\n`,
      updatedAt: Date.now(),
      status: 'local-only',
    };
    await saveNote(newNote);
    await reloadFromDB(candidate);
    localStorage.setItem(LAST_OPEN_KEY, candidate);
    setMode('write');
    setMobileScreen('note');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    scheduleAutoSync();
  };

  const handleCreateNote = async (explicitFolder?: string) => {
    const targetFolder = explicitFolder ?? activeFolder ?? getFolderOfPath(activePath);
    const now = new Date();
    const baseName = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
    const prefix = targetFolder ? `${targetFolder}/` : '';
    await createNoteAtPath(`${prefix}${baseName}.md`, baseName);
    if (targetFolder) {
      showToast(`已在「${targetFolder}」下新建笔记`);
    }
  };

  const handleCreateFolder = (folderPath: string) => {
    const cleaned = folderPath.trim().replace(/^\/+|\/+$/g, '');
    if (!cleaned) return;
    setCustomFolders((prev) => (prev.includes(cleaned) ? prev : [...prev, cleaned]));
    setActiveFolder(cleaned);
    showToast(`已创建目录「${cleaned}」`);
  };

  const handleChangeContent = async (path: string, content: string) => {
    const existing = notes.find((n) => n.path === path);
    if (!existing) return;
    const updated: NoteRecord = {
      ...existing,
      content,
      updatedAt: Date.now(),
      status:
        existing.status === 'conflict'
          ? 'conflict'
          : existing.sha
            ? 'dirty'
            : 'local-only',
    };
    setNotes((prev) => prev.map((n) => (n.path === path ? updated : n)));
    await saveNote(updated);
    scheduleAutoSync();
  };

  const handleRenameNote = async (oldPath: string, newPath: string) => {
    if (notes.some((n) => n.path === newPath && n.status !== 'deleted')) {
      showToast('已存在同名笔记，请换个名字');
      return;
    }
    const existing = notes.find((n) => n.path === oldPath);
    if (!existing) return;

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
      localStorage.setItem(PINNED_KEY, JSON.stringify([...next]));
    }

    await reloadFromDB(newPath);
    setActiveFolder(getFolderOfPath(newPath));
    localStorage.setItem(LAST_OPEN_KEY, newPath);
    scheduleAutoSync();
  };

  const handleDeleteNote = async (path: string) => {
    const existing = notes.find((n) => n.path === path);
    if (!existing) return;
    if (existing.sha) {
      await saveNote({
        ...existing,
        status: 'deleted',
        updatedAt: Date.now(),
      });
    } else {
      await removeNoteRecord(path);
    }
    if (pinnedPaths.has(path)) {
      const next = new Set(pinnedPaths);
      next.delete(path);
      setPinnedPaths(next);
      localStorage.setItem(PINNED_KEY, JSON.stringify([...next]));
    }
    await reloadFromDB(null);
    setMobileScreen('library');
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
      showToast('已收藏置顶');
    }
    setPinnedPaths(next);
    localStorage.setItem(PINNED_KEY, JSON.stringify([...next]));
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

  const handleSaveConfig = async (nextConfig: GitHubConfig) => {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(nextConfig));
    setConfig(nextConfig);
    const welcome = notes.find(
      (n) =>
        n.path === WELCOME_NOTE.path &&
        n.status === 'local-only' &&
        n.content === WELCOME_NOTE.content
    );
    if (welcome) {
      await removeNoteRecord(welcome.path);
    }
    await runSync(nextConfig, false);
  };

  const handleDisconnect = () => {
    localStorage.removeItem(CONFIG_KEY);
    setConfig(null);
    showToast('已断开 GitHub 连接，本地笔记不受影响');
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

  const spiritSceneKey = `${mobileScreen}:${settingsOpen ? 'modal' : 'main'}:${mode}`;

  return (
    <div className="min-h-[100dvh] md:h-[100dvh] md:overflow-hidden flex w-full zhiwu-backdrop text-paper-ink">
      {/* ====================================================================
          DESKTOP WORKSPACE (md and up)
          ==================================================================== */}
      {showDesktopSidebar && (
        <div className="hidden md:block w-64 lg:w-72 shrink-0 h-full">
          <Sidebar
            notes={notes}
            customFolders={customFolders}
            activePath={activePath}
            activeFolder={activeFolder}
            pinnedPaths={pinnedPaths}
            config={config}
            isSyncing={isSyncing}
            syncStatusText={syncStatusText}
            lastSyncedAt={lastSyncedAt}
            isOnline={isOnline}
            onSelectNote={handleSelectNote}
            onSelectFolder={setActiveFolder}
            onCreateNote={handleCreateNote}
            onCreateFolder={handleCreateFolder}
            onOpenCommandPalette={() => setPaletteOpen(true)}
            onSync={() => runSync(undefined, false)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </div>
      )}

      {/* ====================================================================
          MOBILE LAYER-1: 目录 (library)
          ==================================================================== */}
      {mobileScreen === 'library' && (
        <div className="md:hidden flex-1 flex w-full">
          <Sidebar
            notes={notes}
            customFolders={customFolders}
            activePath={activePath}
            activeFolder={activeFolder}
            pinnedPaths={pinnedPaths}
            config={config}
            isSyncing={isSyncing}
            syncStatusText={syncStatusText}
            lastSyncedAt={lastSyncedAt}
            isOnline={isOnline}
            isMobileHome
            onSelectNote={handleSelectNote}
            onSelectFolder={setActiveFolder}
            onCreateNote={handleCreateNote}
            onCreateFolder={handleCreateFolder}
            onOpenCommandPalette={() => setPaletteOpen(true)}
            onSync={() => runSync(undefined, false)}
            onOpenSettings={() => setMobileScreen('me')}
          />
        </div>
      )}

      {/* ====================================================================
          MOBILE LAYER-1: 我的 (me)
          ==================================================================== */}
      {mobileScreen === 'me' && (
        <div className="md:hidden flex-1 flex flex-col min-h-[100dvh] w-full">
          <header className="fixed top-0 left-0 right-0 z-40 zhiwu-mobile-header">
            <div className="px-5 pb-2.5 flex items-center justify-between min-h-[44px]">
              <h1 className="font-bold text-[17px] tracking-[0.02em] text-paper-ink">我的</h1>
              <span className="text-[11.5px] text-paper-muted">
                {config ? config.repo : '本地离线'}
              </span>
            </div>
          </header>
          <div className="flex-1 px-4 pt-[calc(env(safe-area-inset-top,0px)+66px)] pb-[calc(112px+env(safe-area-inset-bottom,0px))]">
            <SettingsContent
              config={config}
              themeMode={themeMode}
              skin={skin}
              typography={typography}
              spirit={spirit}
              spiritVisible={spiritVisible}
              canInstallPwa={!!installPrompt}
              onChangeThemeMode={setThemeMode}
              onChangeSkin={setSkin}
              onChangeTypography={setTypography}
              onChangeSpirit={setSpirit}
              onToggleSpiritVisible={setSpiritVisible}
              onInstallPwa={handleInstallPwa}
              onSaveConfig={handleSaveConfig}
              onDisconnect={handleDisconnect}
              onClearCache={handleClearCache}
            />
          </div>
        </div>
      )}

      {/* ====================================================================
          MAIN EDITOR
          ==================================================================== */}
      <div className={`${mobileScreen === 'note' ? 'flex' : 'hidden md:flex'} flex-1 min-w-0`}>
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
          onChangeMode={setMode}
          onChangeContent={handleChangeContent}
          onRenameNote={handleRenameNote}
          onDeleteNote={handleDeleteNote}
          onResolveConflict={handleResolveConflict}
          onBackToLibrary={() => {
            setMode('read');
            setMobileScreen('library');
            window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
          }}
          onOpenSettings={() => {
            if (window.innerWidth < 768) {
              setMobileScreen('me');
              window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
            } else {
              setSettingsOpen(true);
            }
          }}
          onSync={() => runSync(undefined, false)}
          onToast={showToast}
        />
      </div>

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

      {/* ====================================================================
          MOBILE LAYER-1 FLOATING BAR: 轻胶囊导航 (目录 | 我的) + 独立圆形写字键
          ==================================================================== */}
      {mobileScreen !== 'note' && (
        <nav
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 px-5 pointer-events-none flex items-center justify-between gap-3 max-w-[420px] mx-auto"
          style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))' }}
        >
          <div
            data-spirit-perch="dock"
            className="zhiwu-mobile-dock pointer-events-auto flex-1 grid grid-cols-2 gap-1 p-1.5 rounded-full"
          >
            <button
              type="button"
              onClick={() => {
                setMobileScreen('library');
                window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
              }}
              className={`h-[42px] rounded-full flex items-center justify-center gap-1.5 text-[13.5px] transition-colors ${
                mobileScreen === 'library'
                  ? 'bg-paper-sub text-paper-ink font-semibold'
                  : 'text-paper-muted font-medium active:bg-paper-sub/70'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
              <span>目录</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileScreen('me');
                window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
              }}
              className={`h-[42px] rounded-full flex items-center justify-center gap-1.5 text-[13.5px] transition-colors ${
                mobileScreen === 'me'
                  ? 'bg-paper-sub text-paper-ink font-semibold'
                  : 'text-paper-muted font-medium active:bg-paper-sub/70'
              }`}
            >
              <User className="w-4 h-4" />
              <span>我的</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleCreateNote()}
            className="pointer-events-auto btn-primary w-[54px] h-[54px] !rounded-full flex items-center justify-center shrink-0"
            style={{ boxShadow: 'var(--paper-dock-shadow)' }}
            aria-label="新建笔记"
            data-spirit-perch="fab"
          >
            <PenLine className="w-5 h-5" />
          </button>
        </nav>
      )}

      {/* Dock-anchored Spirit Companion */}
      <FloatingSpirit
        spirit={spirit}
        visible={spiritVisible}
        sceneKey={spiritSceneKey}
        quietMode={mobileScreen === 'note'}
      />

      {/* Quick Search Palette (Cmd/Ctrl + K) */}
      {paletteOpen && (
        <CommandPalette
          notes={notes}
          pinnedPaths={pinnedPaths}
          onSelectNote={handleSelectNote}
          onCreateNoteWithName={(name) => createNoteAtPath(name, name)}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {/* Desktop Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          config={config}
          themeMode={themeMode}
          skin={skin}
          typography={typography}
          spirit={spirit}
          spiritVisible={spiritVisible}
          canInstallPwa={!!installPrompt}
          onChangeThemeMode={setThemeMode}
          onChangeSkin={setSkin}
          onChangeTypography={setTypography}
          onChangeSpirit={setSpirit}
          onToggleSpiritVisible={setSpiritVisible}
          onInstallPwa={handleInstallPwa}
          onSaveConfig={handleSaveConfig}
          onDisconnect={handleDisconnect}
          onClearCache={handleClearCache}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-paper-ink text-paper-bg text-xs font-medium shadow-lg pointer-events-none"
          style={{ bottom: 'calc(88px + env(safe-area-inset-bottom, 0px))' }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
