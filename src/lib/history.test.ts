import { describe, expect, it } from 'vitest';
import {
  canRedo,
  canUndo,
  createHistory,
  pushHistory,
  stepRedo,
  stepUndo,
} from './history';

describe('editor history stack', () => {
  it('initializes with a single entry and cannot undo or redo', () => {
    const h = createHistory('hello', 2, 5);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
    expect(h.entries[0]).toEqual({ value: 'hello', selectionStart: 2, selectionEnd: 5 });
    expect(stepUndo(h).entry).toBeNull();
    expect(stepRedo(h).entry).toBeNull();
  });

  it('pushes snapshots, skips identical values, and steps undo/redo with cursor positions', () => {
    let h = createHistory('a', 1, 1);
    h = pushHistory(h, { value: 'a', selectionStart: 0, selectionEnd: 1 });
    expect(h.entries).toHaveLength(1);

    h = pushHistory(h, { value: 'ab', selectionStart: 2, selectionEnd: 2 });
    h = pushHistory(h, { value: 'abc', selectionStart: 3, selectionEnd: 3 });
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);

    const u1 = stepUndo(h);
    expect(u1.entry).toEqual({ value: 'ab', selectionStart: 2, selectionEnd: 2 });
    expect(canUndo(u1.state)).toBe(true);
    expect(canRedo(u1.state)).toBe(true);

    const u2 = stepUndo(u1.state);
    expect(u2.entry).toEqual({ value: 'a', selectionStart: 1, selectionEnd: 1 });
    expect(canUndo(u2.state)).toBe(false);
    expect(canRedo(u2.state)).toBe(true);

    const r1 = stepRedo(u2.state);
    expect(r1.entry).toEqual({ value: 'ab', selectionStart: 2, selectionEnd: 2 });
    expect(canUndo(r1.state)).toBe(true);
    expect(canRedo(r1.state)).toBe(true);
  });

  it('truncates redo branch when a new edit is pushed after undo', () => {
    let h = createHistory('v0');
    h = pushHistory(h, { value: 'v1', selectionStart: 2, selectionEnd: 2 });
    h = pushHistory(h, { value: 'v2', selectionStart: 2, selectionEnd: 2 });
    h = stepUndo(h).state;
    expect(canRedo(h)).toBe(true);

    h = pushHistory(h, { value: 'v1-branch', selectionStart: 9, selectionEnd: 9 });
    expect(canRedo(h)).toBe(false);
    expect(h.entries.map((e) => e.value)).toEqual(['v0', 'v1', 'v1-branch']);
  });

  it('clamps history length to the configured limit', () => {
    let h = createHistory('0');
    for (let i = 1; i <= 6; i += 1) {
      h = pushHistory(h, { value: String(i), selectionStart: 1, selectionEnd: 1 }, 4);
    }
    expect(h.entries.map((e) => e.value)).toEqual(['3', '4', '5', '6']);
    expect(h.index).toBe(3);
  });

  it('clamps out-of-range selection offsets safely', () => {
    const h = createHistory('hi', -5, 99);
    expect(h.entries[0]).toEqual({ value: 'hi', selectionStart: 0, selectionEnd: 2 });
  });
});
