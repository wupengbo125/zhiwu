import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { GitHubConfig, NoteRecord } from './types';
import {
  clearAllNotes,
  getAllNotes,
  getSyncMeta,
  removeNoteRecord,
  saveNote,
} from './lib/db';
import { syncWithGitHub } from './lib/sync';
import { Sidebar } from './components/Sidebar';
import { Editor, type EditorMode } from './components/Editor';
import { SettingsModal } from './components/SettingsModal';

const CONFIG_KEY = 'zhiwu_github_config_v1';
const THEME_KEY = 'zhiwu_theme_v1';
const LAST_OPEN_KEY = 'zhiwu_last_open_path_v1';

const WELCOME_NOTE: NoteRecord = {
  path: '欢迎来到纸坞.md',
  content: `# 欢迎来到纸坞

一张干净的纸，把想法稳稳停靠在自己的 GitHub 仓库里。

## 为什么做纸坞
- **告别块状割裂**：回归一整页的流畅读写，随便选中、整段复制，没有多余控件打扰。
- **本地优先，秒开离线**：笔记自动缓存在设备本地，断网照常看和写，下次打开无需重新下载。
- **增量同步**：只拉取云端有变动的文件，手机端极省流量。

## 开始使用
- [ ] 点击左下角「连接 GitHub 同步」，填好你的私人笔记仓库和 Token
- [ ] 在手机 Safari 里点「分享 → 添加到主屏幕」，当原生 App 用
- [ ] 双击任意正文，或点右上角「写作」开始记第一篇笔记

> 在阅读模式下，上面这些待办方框可以直接点选打勾。
`,
  updatedAt: Date.now(),
  status: 'local-only',
};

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

function loadTheme(): 'light' | 'dark' {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [mode, setMode] = useState<EditorMode>('read');
  const [config, setConfig] = useState<GitHubConfig | null>(() => loadConfig());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadTheme());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncStatusText, setSyncStatusText] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | undefined>();
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const syncingRef = useRef(false);
  const autoSyncTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Apply theme class to <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  // Track online/offline state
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
        if (!silent) showToast('当前离线，改动已安全存在本地');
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

  // Initial instant boot from IndexedDB, followed by silent incremental sync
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

  // Auto-sync when returning online
  useEffect(() => {
    if (isOnline && config) {
      runSync(config, true);
    }
  }, [isOnline, config, runSync]);

  // Keyboard shortcut: Cmd/Ctrl + S to sync immediately
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (config) {
          runSync(config, false);
        } else {
          showToast('已保存在本地');
        }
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
    localStorage.setItem(LAST_OPEN_KEY, path);
    // Open existing notes in comfortable reading mode on mobile; keep current mode on desktop
    if (window.innerWidth < 768) {
      setMode('read');
    }
  };

  const handleCreateNote = async (folderPrefix?: string) => {
    const now = new Date();
    const baseName = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
    const prefix = folderPrefix ? `${folderPrefix}/` : '';
    let candidate = `${prefix}${baseName}.md`;
    let n = 1;
    while (notes.some((item) => item.path === candidate && item.status !== 'deleted')) {
      candidate = `${prefix}${baseName}-${n++}.md`;
    }

    const newNote: NoteRecord = {
      path: candidate,
      content: `# ${baseName}\n\n`,
      updatedAt: Date.now(),
      status: 'local-only',
    };
    await saveNote(newNote);
    await reloadFromDB(candidate);
    localStorage.setItem(LAST_OPEN_KEY, candidate);
    setMode('write');
    setMobileMenuOpen(false);
    scheduleAutoSync();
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

    // Mark old remote file for deletion, or remove directly if local-only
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
    await reloadFromDB(newPath);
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
    await reloadFromDB(null);
    showToast('已删除笔记');
    scheduleAutoSync();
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
      // Save remote as the main path, and preserve local edits as a copy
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
    // Remove default welcome note if user never edited it and is connecting their real repo
    const welcome = notes.find(
      (n) => n.path === WELCOME_NOTE.path && n.status === 'local-only' && n.content === WELCOME_NOTE.content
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

  const activeNote = notes.find((n) => n.path === activePath && n.status !== 'deleted') ?? null;

  return (
    <div className="flex h-full w-full overflow-hidden bg-paper-bg text-paper-ink">
      {/* Desktop Sidebar */}
      <div className="hidden md:block w-68 lg:w-72 shrink-0 h-full">
        <Sidebar
          notes={notes}
          activePath={activePath}
          config={config}
          isSyncing={isSyncing}
          syncStatusText={syncStatusText}
          lastSyncedAt={lastSyncedAt}
          isOnline={isOnline}
          onSelectNote={handleSelectNote}
          onCreateNote={handleCreateNote}
          onSync={() => runSync(undefined, false)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      </div>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 md:hidden flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="fixed inset-0 bg-black/40 backdrop-blur-[1px]" />
          <div
            className="relative z-10 w-[82vw] max-w-[310px] h-full shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Sidebar
              notes={notes}
              activePath={activePath}
              config={config}
              isSyncing={isSyncing}
              syncStatusText={syncStatusText}
              lastSyncedAt={lastSyncedAt}
              isOnline={isOnline}
              onSelectNote={handleSelectNote}
              onCreateNote={handleCreateNote}
              onSync={() => runSync(undefined, false)}
              onOpenSettings={() => {
                setMobileMenuOpen(false);
                setSettingsOpen(true);
              }}
              onCloseMobile={() => setMobileMenuOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Editor */}
      <Editor
        note={activeNote}
        mode={mode}
        isSyncing={isSyncing}
        onChangeMode={setMode}
        onChangeContent={handleChangeContent}
        onRenameNote={handleRenameNote}
        onDeleteNote={handleDeleteNote}
        onResolveConflict={handleResolveConflict}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onSync={() => runSync(undefined, false)}
        hasGitHubConfig={!!config}
      />

      {/* Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          config={config}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onSaveConfig={handleSaveConfig}
          onDisconnect={handleDisconnect}
          onClearCache={handleClearCache}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Subtle Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-paper-ink text-paper-bg text-xs font-medium shadow-lg pointer-events-none">
          {toast}
        </div>
      )}
    </div>
  );
}
