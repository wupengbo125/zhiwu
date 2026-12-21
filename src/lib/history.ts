export interface HistoryEntry {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export interface HistoryState {
  entries: HistoryEntry[];
  index: number;
}

export const DEFAULT_HISTORY_LIMIT = 100;

function clampEntry(entry: HistoryEntry): HistoryEntry {
  const len = entry.value.length;
  const selectionStart = Math.max(0, Math.min(entry.selectionStart, len));
  const selectionEnd = Math.max(selectionStart, Math.min(entry.selectionEnd, len));
  return {
    value: entry.value,
    selectionStart,
    selectionEnd,
  };
}

export function createHistory(
  initialValue: string,
  selectionStart = initialValue.length,
  selectionEnd = selectionStart
): HistoryState {
  return {
    entries: [clampEntry({ value: initialValue, selectionStart, selectionEnd })],
    index: 0,
  };
}

export function canUndo(state: HistoryState): boolean {
  return state.index > 0;
}

export function canRedo(state: HistoryState): boolean {
  return state.index < state.entries.length - 1;
}

export function pushHistory(
  state: HistoryState,
  entry: HistoryEntry,
  limit = DEFAULT_HISTORY_LIMIT
): HistoryState {
  const current = state.entries[state.index];
  if (current && current.value === entry.value) {
    return state;
  }
  const maxEntries = Math.max(2, limit);
  const nextEntries = state.entries.slice(0, state.index + 1);
  nextEntries.push(clampEntry(entry));
  if (nextEntries.length > maxEntries) {
    nextEntries.splice(0, nextEntries.length - maxEntries);
  }
  return {
    entries: nextEntries,
    index: nextEntries.length - 1,
  };
}

export function stepUndo(
  state: HistoryState
): { state: HistoryState; entry: HistoryEntry | null } {
  if (!canUndo(state)) return { state, entry: null };
  const nextIndex = state.index - 1;
  return {
    state: { entries: state.entries, index: nextIndex },
    entry: state.entries[nextIndex],
  };
}

export function stepRedo(
  state: HistoryState
): { state: HistoryState; entry: HistoryEntry | null } {
  if (!canRedo(state)) return { state, entry: null };
  const nextIndex = state.index + 1;
  return {
    state: { entries: state.entries, index: nextIndex },
    entry: state.entries[nextIndex],
  };
}
