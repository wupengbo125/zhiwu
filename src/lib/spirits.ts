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

export interface SpiritOption {
  key: SpiritKey;
  label: string;
  motion: 'run' | 'fly';
  calm?: boolean;
}

export const SPIRIT_OPTIONS: SpiritOption[] = [
  { key: 'mycat', label: '卷毛蓝眼猫', motion: 'run' },
  { key: 'tea', label: '月羽灵猫', motion: 'run' },
  { key: 'fox', label: '九尾白狐', motion: 'run' },
  { key: 'sword', label: '霜月灵鹿', motion: 'run' },
  { key: 'cloud', label: '彩翼蜂鸟', motion: 'fly' },
  { key: 'butterfly', label: '幻梦蝶灵', motion: 'fly' },
  { key: 'butterfly_dress', label: '霓裳蝶灵', motion: 'fly' },
  { key: 'scroll', label: '琉璃锦鲤', motion: 'fly', calm: true },
  { key: 'crane', label: '云岫仙鹤', motion: 'fly' },
  { key: 'lantern', label: '霓裳水母', motion: 'fly', calm: true },
  { key: 'phoenix', label: '碧霄青鸾', motion: 'fly' },
  { key: 'coin', label: '玄光灵龟', motion: 'fly', calm: true },
  { key: 'orb', label: '星穹天马', motion: 'fly' },
  { key: 'clock', label: '极光灵蛾', motion: 'fly' },
  { key: 'mech', label: '星海灵鲸', motion: 'fly', calm: true },
  { key: 'dragon', label: '星渊应龙', motion: 'fly' },
];

export function getSpiritOption(key: string): SpiritOption {
  return SPIRIT_OPTIONS.find((s) => s.key === key) || SPIRIT_OPTIONS[0];
}
