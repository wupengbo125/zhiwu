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

export function resolveThemeMode(mode: ThemeMode): ResolvedMode {
  if (mode === 'light' || mode === 'dark') return mode;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getSkinOption(key: string): SkinOption {
  return SKIN_OPTIONS.find((s) => s.key === key) || SKIN_OPTIONS[0];
}
