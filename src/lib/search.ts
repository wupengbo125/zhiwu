import { parseNoteFrontmatter } from './markdown';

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

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

function decodeKnownEntity(
  dec: string | undefined,
  hex: string | undefined,
  named: string | undefined
): string | null {
  if (dec !== undefined) {
    const cp = Number.parseInt(dec, 10);
    return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : null;
  }
  if (hex !== undefined) {
    const cp = Number.parseInt(hex, 16);
    return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : null;
  }
  if (named !== undefined) {
    return NAMED_HTML_ENTITIES[named.toLowerCase()] ?? null;
  }
  return null;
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
  const searchable = parseNoteFrontmatter(content || '').body;
  if (!q || !searchable) return { totalMatches: 0, snippets: [] };

  const matches = findTextMatches(searchable, q);
  if (matches.length === 0) return { totalMatches: 0, snippets: [] };

  const lines = searchable.split('\n');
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
 * Highlight matches in a raw HTML text segment without ever splitting HTML entities
 * (e.g., `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`), while allowing queries like `a & b`
 * or `->` to match their entity-encoded forms cleanly.
 */
function highlightHtmlTextSegment(
  rawText: string,
  lowerQuery: string,
  nextIndex: () => number
): string {
  const entityRegex = /&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z]+));/g;
  let decoded = '';
  const rawStarts: number[] = [];
  const rawEnds: number[] = [];

  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = entityRegex.exec(rawText)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    for (let i = cursor; i < start; i++) {
      decoded += rawText[i];
      rawStarts.push(i);
      rawEnds.push(i + 1);
    }

    const decodedChar = decodeKnownEntity(match[1], match[2], match[3]);
    if (decodedChar !== null) {
      for (let j = 0; j < decodedChar.length; j++) {
        decoded += decodedChar[j];
        rawStarts.push(start);
        rawEnds.push(end);
      }
    } else {
      for (let i = start; i < end; i++) {
        decoded += rawText[i];
        rawStarts.push(i);
        rawEnds.push(i + 1);
      }
    }
    cursor = end;
  }

  for (let i = cursor; i < rawText.length; i++) {
    decoded += rawText[i];
    rawStarts.push(i);
    rawEnds.push(i + 1);
  }

  let lowerDecoded = '';
  const lowerRawStarts: number[] = [];
  const lowerRawEnds: number[] = [];
  for (let i = 0; i < decoded.length; i++) {
    const lowered = decoded[i].toLowerCase();
    for (let j = 0; j < lowered.length; j++) {
      lowerDecoded += lowered[j];
      lowerRawStarts.push(rawStarts[i]);
      lowerRawEnds.push(rawEnds[i]);
    }
  }

  const qLen = lowerQuery.length;
  let pos = lowerDecoded.indexOf(lowerQuery, 0);
  if (pos === -1) return rawText;

  let out = '';
  let rawCursor = 0;

  while (pos !== -1) {
    const rStart = lowerRawStarts[pos];
    const rEnd = lowerRawEnds[pos + qLen - 1];
    if (rStart > rawCursor) {
      out += rawText.slice(rawCursor, rStart);
    }
    const idx = nextIndex();
    out += `<mark class="zhiwu-find-hit" data-find-index="${idx}">${rawText.slice(rStart, rEnd)}</mark>`;
    rawCursor = rEnd;
    pos = lowerDecoded.indexOf(lowerQuery, pos + qLen);
  }

  if (rawCursor < rawText.length) {
    out += rawText.slice(rawCursor);
  }

  return out;
}

/**
 * Safely wrap case-insensitive matches inside rendered HTML text nodes with
 * `<mark class="zhiwu-find-hit" data-find-index="N">`, never mutating tags, attributes,
 * HTML entities, `<button>`, or `<svg>` elements.
 */
export function highlightHtmlMatches(
  html: string,
  query: string
): { html: string; count: number } {
  const q = query.trim();
  if (!q || !html) return { html, count: 0 };

  const lowerQuery = q.toLowerCase();
  const parts = html.split(/(<(?:[^>"']|"[^"]*"|'[^']*')*>)/g);
  let count = 0;
  let skipDepth = 0;
  let skipMetaDivDepth = 0;

  const out = parts.map((part, i) => {
    if (i % 2 === 1) {
      // HTML tag token: track <button> / <svg> / <style> / <script> and .zhiwu-note-meta depth
      const lower = part.toLowerCase();
      if (/^<(button|svg|style|script)\b/.test(lower) && !/\/>$/.test(lower)) {
        skipDepth++;
      } else if (/^<\/(button|svg|style|script)\b/.test(lower) && skipDepth > 0) {
        skipDepth--;
      } else if (/^<div\b/.test(lower) && !/\/>$/.test(lower)) {
        if (skipMetaDivDepth > 0 || /\bzhiwu-note-meta\b/.test(lower)) {
          skipMetaDivDepth++;
        }
      } else if (/^<\/div\b/.test(lower) && skipMetaDivDepth > 0) {
        skipMetaDivDepth--;
      }
      return part;
    }

    if (skipDepth > 0 || skipMetaDivDepth > 0 || !part) return part;

    return highlightHtmlTextSegment(part, lowerQuery, () => count++);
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
