export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedMode = 'light' | 'dark';

export type SkinKey =
  | 'cinnabar'
  | 'mist'
  | 'cyber'
  | 'moss'
  | 'mauve'
  | 'sakura'
  | 'celestial'
  | 'aurora'
  | 'amethyst';

export interface SkinOption {
  key: SkinKey;
  label: string;
  desc: string;
  group: 'classic' | 'atmosphere';
  swatch: string;
  swatchGradient?: string;
  themeColorLight: string;
  themeColorDark: string;
}

export interface AppearanceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const THEME_MODE_STORAGE_KEY = 'zhiwu_theme_mode_v2';
export const SKIN_STORAGE_KEY = 'zhiwu_skin_v2';
export const TYPOGRAPHY_STORAGE_KEY = 'zhiwu_typo_v1';

export const MODE_OPTIONS: { key: ThemeMode; label: string }[] = [
  { key: 'system', label: '跟随系统' },
  { key: 'light', label: '白天' },
  { key: 'dark', label: '黑夜' },
];

export const SKIN_OPTIONS: SkinOption[] = [
  {
    key: 'cinnabar',
    label: '净白极简',
    desc: '通透素净',
    group: 'classic',
    swatch: '#1F242D',
    themeColorLight: '#FFFFFF',
    themeColorDark: '#0E0F12',
  },
  {
    key: 'mist',
    label: '雾蓝',
    desc: '沉静莫兰迪',
    group: 'classic',
    swatch: '#5B7A96',
    themeColorLight: '#F8FAFC',
    themeColorDark: '#0E0F12',
  },
  {
    key: 'cyber',
    label: '青石',
    desc: '清冽石青',
    group: 'classic',
    swatch: '#4FACB8',
    themeColorLight: '#F6FAFA',
    themeColorDark: '#090D12',
  },
  {
    key: 'moss',
    label: '松烟',
    desc: '护眼林绿',
    group: 'classic',
    swatch: '#6F987D',
    themeColorLight: '#F6F8F6',
    themeColorDark: '#0A0E0C',
  },
  {
    key: 'mauve',
    label: '藕灰',
    desc: '温柔烟紫',
    group: 'classic',
    swatch: '#A683A2',
    themeColorLight: '#F8F6F8',
    themeColorDark: '#0D0B0E',
  },
  {
    key: 'sakura',
    label: '樱雾粉霞',
    desc: '柔雾渐变',
    group: 'atmosphere',
    swatch: '#DE8BB3',
    swatchGradient: 'linear-gradient(135deg, #f4e2ec 0%, #f8d8e6 52%, #e6def7 100%)',
    themeColorLight: '#FBF6F8',
    themeColorDark: '#110D13',
  },
  {
    key: 'celestial',
    label: '雾岚空间',
    desc: '圆润通透',
    group: 'atmosphere',
    swatch: '#7FA6C4',
    swatchGradient: 'linear-gradient(135deg, #d7e6f2 0%, #99bbd6 55%, #6a8eab 100%)',
    themeColorLight: '#F4F8FC',
    themeColorDark: '#0A1017',
  },
  {
    key: 'aurora',
    label: '极光晨雾',
    desc: '清透流光',
    group: 'atmosphere',
    swatch: '#7FB3D9',
    swatchGradient: 'linear-gradient(135deg, #d9e8f8 0%, #e4dbf5 55%, #f2e2ee 100%)',
    themeColorLight: '#F5F7FC',
    themeColorDark: '#0B0F17',
  },
  {
    key: 'amethyst',
    label: '灰紫星谕',
    desc: '低饱和星雾',
    group: 'atmosphere',
    swatch: '#9E8FB2',
    swatchGradient: 'linear-gradient(135deg, #dcd2e8 0%, #a898bd 55%, #76698a 100%)',
    themeColorLight: '#F7F5FA',
    themeColorDark: '#0F0D15',
  },
];

export interface TypographyPrefs {
  fontFamily: 'sans' | 'serif';
  fontSize: 'sm' | 'md' | 'lg';
  contentWidth: 'comfort' | 'wide';
}

export const DEFAULT_TYPOGRAPHY: TypographyPrefs = {
  fontFamily: 'sans',
  fontSize: 'md',
  contentWidth: 'comfort',
};

function getDefaultStorage(): AppearanceStorage | null {
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

export function resolveThemeMode(mode: ThemeMode, systemDark?: boolean): ResolvedMode {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof systemDark === 'boolean') return systemDark ? 'dark' : 'light';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function getSkinOption(key: string): SkinOption {
  return SKIN_OPTIONS.find((s) => s.key === key) || SKIN_OPTIONS[0];
}

export function getSkinThemeColor(skin: SkinKey, resolvedMode: ResolvedMode): string {
  const opt = getSkinOption(skin);
  return resolvedMode === 'dark' ? opt.themeColorDark : opt.themeColorLight;
}

/** Single-source map injected into index.html at build time for iOS PWA cold-boot status bar sync. */
export function buildBootThemeColorMap(): Record<SkinKey, [string, string]> {
  const map = {} as Record<SkinKey, [string, string]>;
  for (const s of SKIN_OPTIONS) {
    map[s.key] = [s.themeColorLight, s.themeColorDark];
  }
  return map;
}

export function loadThemeMode(storage: AppearanceStorage | null = getDefaultStorage()): ThemeMode {
  try {
    const saved = storage?.getItem(THEME_MODE_STORAGE_KEY);
    if (saved === 'system' || saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access restrictions
  }
  return 'system';
}

export function saveThemeMode(
  mode: ThemeMode,
  storage: AppearanceStorage | null = getDefaultStorage()
): void {
  try {
    storage?.setItem(THEME_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

export function loadSkin(storage: AppearanceStorage | null = getDefaultStorage()): SkinKey {
  try {
    const saved = storage?.getItem(SKIN_STORAGE_KEY);
    return getSkinOption(saved || 'cinnabar').key;
  } catch {
    return 'cinnabar';
  }
}

export function saveSkin(
  skin: SkinKey,
  storage: AppearanceStorage | null = getDefaultStorage()
): void {
  try {
    storage?.setItem(SKIN_STORAGE_KEY, skin);
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

export function loadTypography(
  storage: AppearanceStorage | null = getDefaultStorage()
): TypographyPrefs {
  try {
    const raw = storage?.getItem(TYPOGRAPHY_STORAGE_KEY);
    if (!raw) return DEFAULT_TYPOGRAPHY;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_TYPOGRAPHY;
    }
    const obj = parsed as Record<string, unknown>;
    const fontFamily =
      obj.fontFamily === 'sans' || obj.fontFamily === 'serif'
        ? obj.fontFamily
        : DEFAULT_TYPOGRAPHY.fontFamily;
    const fontSize =
      obj.fontSize === 'sm' || obj.fontSize === 'md' || obj.fontSize === 'lg'
        ? obj.fontSize
        : DEFAULT_TYPOGRAPHY.fontSize;
    const contentWidth =
      obj.contentWidth === 'comfort' || obj.contentWidth === 'wide'
        ? obj.contentWidth
        : DEFAULT_TYPOGRAPHY.contentWidth;
    return { fontFamily, fontSize, contentWidth };
  } catch {
    return DEFAULT_TYPOGRAPHY;
  }
}

export function saveTypography(
  prefs: TypographyPrefs,
  storage: AppearanceStorage | null = getDefaultStorage()
): void {
  try {
    storage?.setItem(TYPOGRAPHY_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

export function applyAppearanceToDom(nextMode: ThemeMode, nextSkin: SkinKey): void {
  if (typeof document === 'undefined') return;
  const resolved = resolveThemeMode(nextMode);
  const root = document.documentElement;
  root.setAttribute('data-mode', resolved);
  root.setAttribute('data-skin', nextSkin);
  document.body.setAttribute('data-mode', resolved);
  document.body.removeAttribute('data-skin');
  if (resolved === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');

  const color = getSkinThemeColor(nextSkin, resolved);
  root.style.backgroundColor = color;
  document.body.style.backgroundColor = color;

  // Replace meta[name="theme-color"] so iOS standalone PWA repaints the status bar immediately
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const meta = document.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  meta.setAttribute('content', color);
  document.head.appendChild(meta);
}

export function subscribeSystemAppearance(onApply: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !window.matchMedia) {
    return () => {};
  }
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onVisibility = () => {
    if (document.visibilityState === 'visible') onApply();
  };
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onApply);
  } else if (typeof mq.addListener === 'function') {
    mq.addListener(onApply);
  }
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onApply);
  window.addEventListener('focus', onApply);
  return () => {
    if (typeof mq.removeEventListener === 'function') {
      mq.removeEventListener('change', onApply);
    } else if (typeof mq.removeListener === 'function') {
      mq.removeListener(onApply);
    }
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pageshow', onApply);
    window.removeEventListener('focus', onApply);
  };
}
