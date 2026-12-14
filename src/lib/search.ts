export interface TextMatch {
  start: number;
  end: number;
  line: number;
}

export interface SearchSnippet {
  line: number;
  before: string;
  match: string;
  after: string;
}

export interface NoteSearchHit {
  totalMatches: number;
  snippets: SearchSnippet[];
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Find all case-insensitive occurrences of `query` in `content` with 1-based line numbers.
 */
export function findTextMatches(content: string, query: string): TextMatch[] {
  const q = query.trim();
  if (!q || !content) return [];

  const lowerContent = content.toLowerCase();
  const lowerQuery = q.toLowerCase();
  const qLen = lowerQuery.length;
  const matches: TextMatch[] = [];

  let line = 1;
  let lastScanned = 0;
  let pos = lowerContent.indexOf(lowerQuery, 0);

  while (pos !== -1) {
    for (let i = lastScanned; i < pos; i++) {
      if (content.charCodeAt(i) === 10) line++;
    }
    lastScanned = pos;
    matches.push({ start: pos, end: pos + qLen, line });
    pos = lowerContent.indexOf(lowerQuery, pos + qLen);
  }

  return matches;
}

/**
 * Extract VS Code-style context snippets around matched lines in a note.
 */
export function extractSearchSnippets(
  content: string,
  query: string,
  maxSnippets = 2,
  contextChars = 22
): NoteSearchHit {
  const q = query.trim();
  if (!q || !content) return { totalMatches: 0, snippets: [] };

  const matches = findTextMatches(content, q);
  if (matches.length === 0) return { totalMatches: 0, snippets: [] };

  const lines = content.split('\n');
  const seenLines = new Set<number>();
  const snippets: SearchSnippet[] = [];
  const lowerQuery = q.toLowerCase();

  for (const m of matches) {
    if (snippets.length >= maxSnippets) break;
    if (seenLines.has(m.line)) continue;
    seenLines.add(m.line);

    const rawLine = lines[m.line - 1] ?? '';
    const trimmed = rawLine.trim();
    const idx = trimmed.toLowerCase().indexOf(lowerQuery);
    if (idx === -1) continue;

    const matchEnd = idx + q.length;
    const sliceStart = Math.max(0, idx - contextChars);
    const sliceEnd = Math.min(trimmed.length, matchEnd + contextChars);

    const before = (sliceStart > 0 ? '…' : '') + trimmed.slice(sliceStart, idx);
    const match = trimmed.slice(idx, matchEnd);
    const after = trimmed.slice(matchEnd, sliceEnd) + (sliceEnd < trimmed.length ? '…' : '');

    snippets.push({ line: m.line, before, match, after });
  }

  return { totalMatches: matches.length, snippets };
}

/**
 * Safely wrap case-insensitive matches inside rendered HTML text nodes with
 * `<mark class="zhiwu-find-hit" data-find-index="N">`, never mutating tags, attributes,
 * `<button>`, or `<svg>` elements.
 */
export function highlightHtmlMatches(
  html: string,
  query: string
): { html: string; count: number } {
  const q = query.trim();
  if (!q || !html) return { html, count: 0 };

  const regex = new RegExp(escapeRegExp(q), 'gi');
  const parts = html.split(/(<[^>]+>)/g);
  let count = 0;
  let skipDepth = 0;

  const out = parts.map((part, i) => {
    if (i % 2 === 1) {
      // HTML tag token: track <button> / <svg> / <style> / <script> depth so we never touch UI controls
      const lower = part.toLowerCase();
      if (/^<(button|svg|style|script)\b/.test(lower) && !/\/>$/.test(lower)) {
        skipDepth++;
      } else if (/^<\/(button|svg|style|script)\b/.test(lower) && skipDepth > 0) {
        skipDepth--;
      }
      return part;
    }

    if (skipDepth > 0 || !part) return part;

    return part.replace(regex, (matched) => {
      const idx = count++;
      return `<mark class="zhiwu-find-hit" data-find-index="${idx}">${matched}</mark>`;
    });
  });

  return { html: out.join(''), count };
}

/**
 * Split a plain-text line into highlighted segments with monotonically increasing match indices
 * (used for code-file preview tables).
 */
export function splitLineForHighlight(
  line: string,
  query: string,
  startIndex: number
): { segments: Array<{ text: string; matchIndex: number | null }>; nextIndex: number } {
  const q = query.trim();
  if (!q || !line) {
    return { segments: [{ text: line, matchIndex: null }], nextIndex: startIndex };
  }

  const lowerLine = line.toLowerCase();
  const lowerQuery = q.toLowerCase();
  const qLen = lowerQuery.length;
  const segments: Array<{ text: string; matchIndex: number | null }> = [];
  let cursor = 0;
  let idx = startIndex;
  let pos = lowerLine.indexOf(lowerQuery, 0);

  while (pos !== -1) {
    if (pos > cursor) {
      segments.push({ text: line.slice(cursor, pos), matchIndex: null });
    }
    segments.push({ text: line.slice(pos, pos + qLen), matchIndex: idx++ });
    cursor = pos + qLen;
    pos = lowerLine.indexOf(lowerQuery, cursor);
  }

  if (cursor < line.length) {
    segments.push({ text: line.slice(cursor), matchIndex: null });
  }

  return { segments, nextIndex: idx };
}
