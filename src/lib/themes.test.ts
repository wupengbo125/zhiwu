import { describe, expect, it } from 'vitest';
import {
  buildBootThemeColorMap,
  DEFAULT_TYPOGRAPHY,
  getSkinThemeColor,
  loadSkin,
  loadThemeMode,
  loadTypography,
  resolveThemeMode,
  saveSkin,
  saveThemeMode,
  saveTypography,
  SKIN_OPTIONS,
  TYPOGRAPHY_STORAGE_KEY,
  type AppearanceStorage,
} from './themes';

function createMemoryStorage(): AppearanceStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('Appearance Module (themes.ts)', () => {
  it('builds a boot color map matching every skin option 1-to-1', () => {
    const bootMap = buildBootThemeColorMap();
    expect(Object.keys(bootMap)).toHaveLength(SKIN_OPTIONS.length);
    for (const skin of SKIN_OPTIONS) {
      expect(bootMap[skin.key]).toEqual([skin.themeColorLight, skin.themeColorDark]);
      expect(getSkinThemeColor(skin.key, 'light')).toBe(skin.themeColorLight);
      expect(getSkinThemeColor(skin.key, 'dark')).toBe(skin.themeColorDark);
    }
  });

  it('persists and loads theme mode, skin, and typography with safe defaults', () => {
    const storage = createMemoryStorage();
    expect(loadThemeMode(storage)).toBe('system');
    expect(loadSkin(storage)).toBe('cinnabar');
    expect(loadTypography(storage)).toEqual(DEFAULT_TYPOGRAPHY);

    saveThemeMode('dark', storage);
    saveSkin('sakura', storage);
    saveTypography({ fontFamily: 'serif', fontSize: 'lg', contentWidth: 'wide' }, storage);

    expect(loadThemeMode(storage)).toBe('dark');
    expect(loadSkin(storage)).toBe('sakura');
    expect(loadTypography(storage)).toEqual({
      fontFamily: 'serif',
      fontSize: 'lg',
      contentWidth: 'wide',
    });

    // Corrupted JSON falls back safely
    storage.setItem(TYPOGRAPHY_STORAGE_KEY, '{broken');
    expect(loadTypography(storage)).toEqual(DEFAULT_TYPOGRAPHY);
  });

  it('resolves system theme mode against explicit systemDark signal', () => {
    expect(resolveThemeMode('light', true)).toBe('light');
    expect(resolveThemeMode('dark', false)).toBe('dark');
    expect(resolveThemeMode('system', true)).toBe('dark');
    expect(resolveThemeMode('system', false)).toBe('light');
  });

  it('handles storage exceptions gracefully and validates stored typography JSON', () => {
    const throwingStorage = {
      getItem: () => { throw new Error('SecurityError'); },
      setItem: () => { throw new Error('QuotaExceededError'); },
    };
    expect(loadThemeMode(throwingStorage)).toBe('system');
    expect(loadSkin(throwingStorage)).toBe('cinnabar');
    expect(() => saveThemeMode('dark', throwingStorage)).not.toThrow();
    expect(() => saveSkin('sakura', throwingStorage)).not.toThrow();
    expect(() => saveTypography(DEFAULT_TYPOGRAPHY, throwingStorage)).not.toThrow();

    const invalidStore = {
      getItem: (k: string) =>
        k === TYPOGRAPHY_STORAGE_KEY ? '{"fontFamily":"comic","fontSize":999,"contentWidth":null}' : null,
      setItem: () => {},
    };
    expect(loadTypography(invalidStore)).toEqual(DEFAULT_TYPOGRAPHY);

    const primitiveStore = {
      getItem: (k: string) => (k === TYPOGRAPHY_STORAGE_KEY ? '"abc"' : null),
      setItem: () => {},
    };
    expect(loadTypography(primitiveStore)).toEqual(DEFAULT_TYPOGRAPHY);
  });
});
