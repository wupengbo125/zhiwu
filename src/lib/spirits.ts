export type SpiritKey =
  | 'mycat'
  | 'tea'
  | 'fox'
  | 'cloud'
  | 'butterfly'
  | 'scroll'
  | 'crane'
  | 'lantern'
  | 'phoenix'
  | 'sword'
  | 'butterfly_dress'
  | 'coin'
  | 'orb'
  | 'clock'
  | 'mech'
  | 'dragon';

export type SpiritMotion = 'ground' | 'swim' | 'fly';

export interface SpiritBehavior {
  /** Base horizontal/air/water speed in px/s */
  moveSpeed: number;
  /** Vertical border climbing speed in px/s (ground species) */
  climbSpeed?: number;
  /** Gentle pulsing propulsion (e.g. jellyfish) */
  pulse?: boolean;
  /** Wave amplitude for swimming/fluttering */
  waveAmp?: number;
  /** Rest duration range in seconds [min, max] */
  restRange: [number, number];
}

export interface SpiritOption {
  key: SpiritKey;
  label: string;
  motion: SpiritMotion;
  calm?: boolean;
  behavior: SpiritBehavior;
}

export const SPIRIT_OPTIONS: SpiritOption[] = [
  // 陆行攀爬系：每只陆地灵兽独立调参，共享屏幕边框攀爬与平台漫步引擎
  {
    key: 'mycat',
    label: '卷毛蓝眼猫',
    motion: 'ground',
    behavior: { moveSpeed: 76, climbSpeed: 56, restRange: [7, 13] },
  },
  {
    key: 'tea',
    label: '月羽灵猫',
    motion: 'ground',
    behavior: { moveSpeed: 72, climbSpeed: 54, restRange: [8, 14] },
  },
  {
    key: 'fox',
    label: '九尾白狐',
    motion: 'ground',
    behavior: { moveSpeed: 84, climbSpeed: 60, restRange: [7, 12] },
  },
  {
    key: 'sword',
    label: '霜月灵鹿',
    motion: 'ground',
    calm: true,
    behavior: { moveSpeed: 64, climbSpeed: 48, restRange: [9, 16] },
  },

  // 海洋游弋系：全屏当大海，绝不跳跃
  {
    key: 'lantern',
    label: '霓裳水母',
    motion: 'swim',
    calm: true,
    behavior: { moveSpeed: 38, pulse: true, waveAmp: 9, restRange: [3, 6] },
  },
  {
    key: 'scroll',
    label: '琉璃锦鲤',
    motion: 'swim',
    calm: true,
    behavior: { moveSpeed: 50, waveAmp: 13, restRange: [3, 6] },
  },
  {
    key: 'coin',
    label: '玄光灵龟',
    motion: 'swim',
    calm: true,
    behavior: { moveSpeed: 34, waveAmp: 7, restRange: [5, 9] },
  },
  {
    key: 'mech',
    label: '星海灵鲸',
    motion: 'swim',
    calm: true,
    behavior: { moveSpeed: 42, waveAmp: 11, restRange: [4, 7] },
  },

  // 飞羽滑翔系：慢速舒缓滑翔 + 软着陆停枝
  {
    key: 'cloud',
    label: '彩翼蜂鸟',
    motion: 'fly',
    behavior: { moveSpeed: 108, waveAmp: 6, restRange: [8, 14] },
  },
  {
    key: 'butterfly',
    label: '幻梦蝶灵',
    motion: 'fly',
    behavior: { moveSpeed: 86, waveAmp: 12, restRange: [8, 14] },
  },
  {
    key: 'butterfly_dress',
    label: '霓裳蝶灵',
    motion: 'fly',
    behavior: { moveSpeed: 84, waveAmp: 12, restRange: [8, 14] },
  },
  {
    key: 'crane',
    label: '云岫仙鹤',
    motion: 'fly',
    calm: true,
    behavior: { moveSpeed: 76, waveAmp: 5, restRange: [10, 17] },
  },
  {
    key: 'phoenix',
    label: '碧霄青鸾',
    motion: 'fly',
    calm: true,
    behavior: { moveSpeed: 82, waveAmp: 6, restRange: [10, 17] },
  },
  {
    key: 'orb',
    label: '星穹天马',
    motion: 'fly',
    calm: true,
    behavior: { moveSpeed: 88, waveAmp: 5, restRange: [9, 15] },
  },
  {
    key: 'clock',
    label: '极光灵蛾',
    motion: 'fly',
    behavior: { moveSpeed: 80, waveAmp: 10, restRange: [8, 14] },
  },
  {
    key: 'dragon',
    label: '星渊应龙',
    motion: 'fly',
    calm: true,
    behavior: { moveSpeed: 84, waveAmp: 9, restRange: [10, 17] },
  },
];

export function getSpiritOption(key: string): SpiritOption {
  return SPIRIT_OPTIONS.find((s) => s.key === key) || SPIRIT_OPTIONS[0];
}
