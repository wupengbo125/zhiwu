import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { HeadingItem } from '../types';

marked.setOptions({
  gfm: true,
  breaks: true,
});

export interface TextEditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

export interface PreviewAnchorResolution {
  charPos: number;
  lineRatio: number;
}

export interface NoteFrontmatterResult {
  frontmatter: string | null;
  body: string;
  created: string | null;
  updated: string | null;
}

const FRONTMATTER_RE = /^(\uFEFF?---\r?\n(?:([\s\S]*?)\r?\n)?---(?:\r?\n|$))(?:\r?\n)?([\s\S]*)$/;

function isValidFrontmatterYaml(innerYaml: string): boolean {
  const lines = innerYaml.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0) return true;
  let hasKeyValue = false;
  for (const line of lines) {
    if (/^[a-zA-Z0-9_-]+\s*:/.test(line)) {
      hasKeyValue = true;
      continue;
    }
    if (/^\s+/.test(line) || /^-\s+/.test(line) || /^#(?:\s|$)/.test(line)) {
      continue;
    }
    return false;
  }
  return hasKeyValue;
}

function matchNoteFrontmatter(content: string): { rawBlock: string; innerYaml: string; body: string } | null {
  const match = content.match(FRONTMATTER_RE);
  if (!match) return null;
  const innerYaml = match[2] ?? '';
  if (!isValidFrontmatterYaml(innerYaml)) return null;
  return {
    rawBlock: match[1].replace(/\r?\n$/, ''),
    innerYaml,
    body: match[3],
  };
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatNoteTimestamp(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function unquoteYamlValue(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Parse standard YAML frontmatter at the very top of a Markdown file,
 * extracting `created` and `updated` timestamps without altering other fields.
 */
export function parseNoteFrontmatter(content: string): NoteFrontmatterResult {
  if (!content) {
    return { frontmatter: null, body: '', created: null, updated: null };
  }
  const match = matchNoteFrontmatter(content);
  if (!match) {
    return { frontmatter: null, body: content, created: null, updated: null };
  }

  const { rawBlock, innerYaml, body } = match;

  let created: string | null = null;
  let updated: string | null = null;
  let fallbackDate: string | null = null;

  for (const line of innerYaml.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+?)\s*$/);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = unquoteYamlValue(kv[2]);
    if (!val) continue;
    if (key === 'created' || key === 'created_at' || key === 'createdat') {
      if (!created) created = val;
    } else if (
      key === 'updated' ||
      key === 'updated_at' ||
      key === 'updatedat' ||
      key === 'lastmod' ||
      key === 'modified'
    ) {
      if (!updated) updated = val;
    } else if (key === 'date') {
      if (!fallbackDate) fallbackDate = val;
    }
  }

  return {
    frontmatter: rawBlock,
    body,
    created: created ?? fallbackDate,
    updated,
  };
}

/**
 * Store or refresh `created` & `updated` directly inside the Markdown file's YAML frontmatter.
 * Preserves existing `created` and all other custom YAML fields untouched.
 */
export function upsertNoteTimestamps(content: string, now: Date = new Date()): string {
  if (!content || !content.trim()) return content;
  const stamp = formatNoteTimestamp(now);
  const match = matchNoteFrontmatter(content);

  if (!match) {
    return `---\ncreated: ${stamp}\nupdated: ${stamp}\n---\n\n${content}`;
  }

  const innerLines = match.innerYaml ? match.innerYaml.split(/\r?\n/) : [];
  const body = match.body;
  let hasCreated = false;
  let hasUpdated = false;

  const nextLines = innerLines.map((line) => {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:/);
    if (!kv) return line;
    const key = kv[1].toLowerCase();
    if (key === 'created' || key === 'created_at' || key === 'createdat' || key === 'date') {
      hasCreated = true;
      const val = unquoteYamlValue(line.slice(kv[0].length));
      return val ? line : `${kv[1]}: ${stamp}`;
    }
    if (
      key === 'updated' ||
      key === 'updated_at' ||
      key === 'updatedat' ||
      key === 'lastmod' ||
      key === 'modified'
    ) {
      hasUpdated = true;
      return `${kv[1]}: ${stamp}`;
    }
    return line;
  });

  if (!hasCreated) {
    nextLines.push(`created: ${stamp}`);
  }
  if (!hasUpdated) {
    nextLines.push(`updated: ${stamp}`);
  }

  const rebuiltFrontmatter = `---\n${nextLines.join('\n')}\n---`;
  return body ? `${rebuiltFrontmatter}\n\n${body}` : `${rebuiltFrontmatter}\n`;
}

export function attachFrontmatter(frontmatter: string | null, body: string): string {
  if (!frontmatter) return body;
  if (!body) return `${frontmatter}\n`;
  return `${frontmatter}\n\n${body}`;
}

function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ADD_TAGS: ['input', 'mark'],
    ADD_ATTR: ['type', 'checked', 'disabled'],
  });
}

/**
 * Single fenced-code-block state machine shared across highlights, headings, and task toggles.
 */
function mapLinesOutsideFences(md: string, transform: (line: string) => string): string {
  const lines = (md || '').split('\n');
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;

  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        const rest = fenceMatch[2];
        if (!fenceChar) {
          if (marker[0] === '`' && rest.includes('`')) {
            return transform(line);
          }
          fenceChar = marker[0] as '`' | '~';
          fenceLen = marker.length;
          return line;
        }
        if (marker[0] === fenceChar && marker.length >= fenceLen && rest.trim() === '') {
          fenceChar = null;
          fenceLen = 0;
        }
        return line;
      }
      if (fenceChar) return line;
      return transform(line);
    })
    .join('\n');
}

/**
 * Convert ==highlight== to <mark>...</mark> ONLY outside fenced code blocks and inline code spans.
 */
export function preprocessHighlights(md: string): string {
  return mapLinesOutsideFences(md, (line) => {
    const parts = line.split(/(`+[^`]*`+)/g);
    return parts
      .map((part, idx) =>
        idx % 2 === 1 ? part : part.replace(/==([^=\n]+)==/g, '<mark>$1</mark>')
      )
      .join('');
  });
}

export function isCodeFile(path: string): boolean {
  return !/\.(md|markdown|txt)$/i.test(path);
}

export function getCodeLanguageLabel(path: string): string {
  const name = (path.split('/').pop() || path).toLowerCase();
  if (name === 'dockerfile') return 'Dockerfile';
  if (name === 'makefile') return 'Makefile';
  const ext = name.includes('.') ? name.split('.').pop() || '' : '';
  const map: Record<string, string> = {
    ts: 'TypeScript',
    tsx: 'TSX',
    js: 'JavaScript',
    jsx: 'JSX',
    mjs: 'JavaScript',
    cjs: 'JavaScript',
    py: 'Python',
    go: 'Go',
    rs: 'Rust',
    java: 'Java',
    kt: 'Kotlin',
    swift: 'Swift',
    c: 'C',
    cpp: 'C++',
    h: 'C/C++ Header',
    hpp: 'C++ Header',
    cs: 'C#',
    rb: 'Ruby',
    php: 'PHP',
    sql: 'SQL',
    sh: 'Shell',
    bash: 'Bash',
    zsh: 'Zsh',
    json: 'JSON',
    jsonc: 'JSON',
    yaml: 'YAML',
    yml: 'YAML',
    toml: 'TOML',
    html: 'HTML',
    htm: 'HTML',
    css: 'CSS',
    scss: 'SCSS',
    less: 'Less',
    vue: 'Vue',
    svelte: 'Svelte',
    xml: 'XML',
    graphql: 'GraphQL',
    proto: 'Protobuf',
  };
  return map[ext] || (ext ? ext.toUpperCase() : 'TEXT');
}

/**
 * Extract H1-H3 headings for Table of Contents outline (skipping fenced code blocks).
 */
function sanitizeForHeadings(html: string): string {
  return typeof DOMPurify.sanitize === 'function'
    ? sanitizeHtml(html)
    : html.replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, '');
}

function transformTopLevelHeadings(
  safeHtml: string,
  onHeading: (level: number, inner: string, text: string, id: string) => string
): string {
  let hIdx = 0;
  let containerDepth = 0;
  return safeHtml
    .split(/(<\/?(?:blockquote|li)\b[^>]*>)/gi)
    .map((part) => {
      if (/^<(?:blockquote|li)\b/i.test(part)) {
        containerDepth++;
        return part;
      }
      if (/^<\/(?:blockquote|li)\b/i.test(part)) {
        if (containerDepth > 0) containerDepth--;
        return part;
      }
      if (containerDepth > 0) return part;
      return part.replace(/<h([1-3])>([\s\S]*?)<\/h\1>/gi, (match, level: string, inner: string) => {
        const text = inner.replace(/<[^>]+>/g, '').trim();
        if (!text) return match;
        const id = `zhiwu-h-${hIdx++}`;
        return onHeading(Number(level), inner, text, id);
      });
    })
    .join('');
}

export function extractHeadings(md: string): HeadingItem[] {
  const items: HeadingItem[] = [];
  const { body } = parseNoteFrontmatter(md || '');
  const raw = marked.parse(preprocessHighlights(body), { async: false }) as string;
  const safe = sanitizeForHeadings(raw);
  transformTopLevelHeadings(safe, (level, _inner, text, id) => {
    items.push({ id, text, level });
    return '';
  });
  return items;
}

/**
 * Render Markdown with:
 * - ==highlight== inline support (safe outside code)
 * - DOMPurify XSS sanitization
 * - heading anchor IDs matching extractHeadings()
 * - interactive task checkboxes matching toggleMarkdownTask()
 * - one-click copy button on every fenced code block
 */
export function renderMarkdown(md: string): string {
  const { body, created, updated } = parseNoteFrontmatter(md || '');
  const preprocessed = preprocessHighlights(body);
  const raw = marked.parse(preprocessed, { async: false }) as string;
  let safe = sanitizeHtml(raw);

  safe = transformTopLevelHeadings(
    safe,
    (level, inner, _text, id) => `<h${level} id="${id}">${inner}</h${level}>`
  );

  let taskIdx = 0;
  safe = safe.replace(
    /(<li[^>]*>\s*(?:<p>\s*)?)<input\s+([^>]*?)type="checkbox"([^>]*?)>/gi,
    (_match, liPrefix: string, before: string, after: string) => {
      const attrs = before + after;
      if (!/disabled/i.test(attrs)) return _match;
      const checked = /checked/i.test(attrs) ? 'checked' : '';
      const idx = taskIdx++;
      return `${liPrefix}<input type="checkbox" ${checked} data-task-index="${idx}" class="zhiwu-task-checkbox" />`;
    }
  );

  safe = safe.replace(
    /<pre><code([\s\S]*?)<\/code><\/pre>/gi,
    '<div class="zhiwu-code-wrap"><button type="button" class="zhiwu-code-copy" data-copy-code="1" aria-label="复制代码" title="复制代码"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg></button><pre><code$1</code></pre></div>'
  );

  safe = safe.replace(
    /<table>([\s\S]*?)<\/table>/gi,
    '<div class="zhiwu-table-wrap"><table>$1</table></div>'
  );

  if (created || updated) {
    const metaParts: string[] = [];
    if (created) {
      metaParts.push(`<span>创建于 ${escapeHtmlText(created)}</span>`);
    }
    if (updated) {
      metaParts.push(`<span>更新于 ${escapeHtmlText(updated)}</span>`);
    }
    const metaInner = metaParts.join('<span class="zhiwu-note-meta-sep" aria-hidden="true">·</span>');
    let metaBqDepth = 0;
    let insertedAfterH1 = false;
    const metaPartsSplit = safe.split(/(<\/?blockquote\b[^>]*>)/gi).map((part) => {
      if (/^<blockquote\b/i.test(part)) {
        metaBqDepth++;
        return part;
      }
      if (/^<\/blockquote\b/i.test(part)) {
        if (metaBqDepth > 0) metaBqDepth--;
        return part;
      }
      if (metaBqDepth > 0 || insertedAfterH1) return part;
      const h1Match = part.match(/<h1[^>]*>[\s\S]*?<\/h1>/i);
      if (h1Match && h1Match.index !== undefined) {
        insertedAfterH1 = true;
        const insertAt = h1Match.index + h1Match[0].length;
        const metaHtml = `<div class="zhiwu-note-meta">${metaInner}</div>`;
        return part.slice(0, insertAt) + metaHtml + part.slice(insertAt);
      }
      return part;
    });
    if (insertedAfterH1) {
      safe = metaPartsSplit.join('');
    } else {
      const metaHtml = `<div class="zhiwu-note-meta zhiwu-note-meta-top">${metaInner}</div>`;
      safe = metaHtml + safe;
    }
  }

  return safe;
}

/**
 * Toggle the Nth GFM task checkbox outside fenced code blocks.
 */
export function toggleMarkdownTask(md: string, targetIndex: number): string {
  const { frontmatter, body } = parseNoteFrontmatter(md || '');
  let idx = 0;
  const toggledBody = mapLinesOutsideFences(body, (line) => {
    const match = line.match(/^(\s*(?:>\s*)*(?:[-*+]|\d+\.)\s+\[)([ xX])(\])(\s+.*)$/);
    if (!match) return line;
    if (idx++ !== targetIndex) return line;
    const next = match[2] === ' ' ? 'x' : ' ';
    return `${match[1]}${next}${match[3]}${match[4]}`;
  });
  return attachFrontmatter(frontmatter, toggledBody);
}

export function stripMarkdownLineDecorators(line: string): string {
  return line
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/^[-*+]\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/[*_`~=[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface PreviewCaretHint {
  /** Text fragment surrounding the exact tapped character in preview DOM */
  fragment: string;
  /** Caret offset within `fragment` */
  offsetInFragment: number;
}

export function resolvePreviewAnchor(
  body: string,
  snippet: string,
  ratio: number,
  caretHint?: PreviewCaretHint | null
): PreviewAnchorResolution {
  const lines = body.split('\n');
  let matchedLineIdx = -1;

  if (snippet) {
    const candidates = [snippet, snippet.slice(0, 28), snippet.slice(0, 14)].filter(
      (c) => c.length >= 2
    );
    for (const cand of candidates) {
      matchedLineIdx = lines.findIndex((line) => {
        const cleaned = stripMarkdownLineDecorators(line);
        return cleaned.length > 0 && (cleaned.includes(cand) || cand.includes(cleaned));
      });
      if (matchedLineIdx >= 0) break;
    }
  }

  if (matchedLineIdx < 0 && caretHint?.fragment && caretHint.fragment.trim().length >= 2) {
    const frag = caretHint.fragment.trim();
    matchedLineIdx = lines.findIndex((line) => line.includes(frag));
  }

  if (matchedLineIdx < 0) {
    matchedLineIdx = Math.min(
      lines.length - 1,
      Math.max(0, Math.round(ratio * Math.max(0, lines.length - 1)))
    );
  }

  let lineStartPos = 0;
  for (let i = 0; i < matchedLineIdx; i++) {
    lineStartPos += lines[i].length + 1;
  }
  const targetLine = lines[matchedLineIdx] || '';
  let offsetInLine = targetLine.length;

  if (caretHint?.fragment) {
    const frag = caretHint.fragment;
    const exactIdx = targetLine.indexOf(frag);
    if (exactIdx >= 0) {
      offsetInLine = Math.min(
        targetLine.length,
        Math.max(0, exactIdx + caretHint.offsetInFragment)
      );
    } else {
      const trimmedFrag = frag.trim();
      if (trimmedFrag.length >= 2) {
        const trimIdx = targetLine.indexOf(trimmedFrag);
        if (trimIdx >= 0) {
          const leadingTrim = frag.length - frag.trimStart().length;
          offsetInLine = Math.min(
            targetLine.length,
            Math.max(0, trimIdx + Math.max(0, caretHint.offsetInFragment - leadingTrim))
          );
        }
      }
    }
  }

  const charPos = lineStartPos + offsetInLine;
  const lineRatio = lines.length > 1 ? matchedLineIdx / (lines.length - 1) : 0;
  return { charPos, lineRatio };
}

export function applyLinePrefixEdit(
  value: string,
  start: number,
  end: number,
  prefix: string
): TextEditResult {
  const lineStart = start <= 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  const rawLineEnd = value.indexOf('\n', end);
  const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;

  const selectedBlock = value.slice(lineStart, lineEnd);
  const lines = selectedBlock.split('\n');

  let updatedLines: string[];
  if (prefix === '1. ') {
    const allNumbered = lines.every((l) => /^\d+\.\s/.test(l));
    updatedLines = allNumbered
      ? lines.map((l) => l.replace(/^\d+\.\s/, ''))
      : lines.map((l, idx) => `${idx + 1}. ${l}`);
  } else if (prefix === '- [ ] ') {
    const allTasks = lines.every((l) => /^-\s+\[[ xX]\]\s/.test(l));
    updatedLines = allTasks
      ? lines.map((l) => l.replace(/^-\s+\[[ xX]\]\s/, ''))
      : lines.map((l) => prefix + l);
  } else {
    const allPrefixed = lines.every((l) => l.startsWith(prefix));
    updatedLines = allPrefixed
      ? lines.map((l) => l.slice(prefix.length))
      : lines.map((l) => prefix + l);
  }

  const replacement = updatedLines.join('\n');
  const nextValue = value.slice(0, lineStart) + replacement + value.slice(lineEnd);
  const deltaFirst = updatedLines[0].length - lines[0].length;
  const deltaTotal = replacement.length - selectedBlock.length;

  const selectionStart = Math.max(lineStart, start + deltaFirst);
  const selectionEnd = Math.max(selectionStart, end + deltaTotal);
  return { value: nextValue, selectionStart, selectionEnd };
}

export function wrapSelectionEdit(
  value: string,
  start: number,
  end: number,
  before: string,
  after = ''
): TextEditResult {
  const selected = value.slice(start, end);
  const nextValue = value.slice(0, start) + before + selected + after + value.slice(end);
  const selectionStart = start + before.length;
  const selectionEnd = selectionStart + selected.length;
  return { value: nextValue, selectionStart, selectionEnd };
}

interface EnclosingSpan {
  outerStart: number;
  innerStart: number;
  innerEnd: number;
  outerEnd: number;
}

function findEnclosingInlineSpan(
  value: string,
  start: number,
  end: number,
  marker: string
): EnclosingSpan | null {
  if (!marker || marker.includes('\n')) return null;
  if (value.slice(start, end).includes('\n')) return null;

  const lineStart = start <= 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  const rawLineEnd = value.indexOf('\n', end);
  const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;
  const line = value.slice(lineStart, lineEnd);

  const positions: number[] = [];
  let i = 0;
  while (i <= line.length - marker.length) {
    if (line.startsWith(marker, i)) {
      if (marker === '`') {
        let runEnd = i + 1;
        while (runEnd < line.length && line[runEnd] === '`') runEnd += 1;
        if (runEnd - i === 1) positions.push(i);
        i = runEnd;
        continue;
      }
      positions.push(i);
      i += marker.length;
    } else {
      i += 1;
    }
  }

  for (let p = 0; p + 1 < positions.length; p += 2) {
    const outerStart = lineStart + positions[p];
    const innerStart = outerStart + marker.length;
    const innerEnd = lineStart + positions[p + 1];
    const outerEnd = innerEnd + marker.length;
    if (outerStart <= start && end <= outerEnd) {
      return { outerStart, innerStart, innerEnd, outerEnd };
    }
  }
  return null;
}

function findEnclosingCodeBlock(
  value: string,
  start: number,
  end: number
): EnclosingSpan | null {
  const lines = value.split('\n');
  let offset = 0;
  let openOuterStart = -1;
  let openInnerStart = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineStart = offset;
    const lineEnd = offset + line.length;
    const nextOffset = lineEnd + 1;

    if (openOuterStart === -1) {
      if (/^\s*```/.test(line)) {
        openOuterStart = lineStart;
        openInnerStart = Math.min(value.length, nextOffset);
      }
    } else if (/^\s*```\s*$/.test(line)) {
      const innerEnd = Math.max(openInnerStart, lineStart - 1);
      const outerEnd = lineEnd;
      if (openOuterStart <= start && end <= outerEnd) {
        return { outerStart: openOuterStart, innerStart: openInnerStart, innerEnd, outerEnd };
      }
      openOuterStart = -1;
      openInnerStart = -1;
    }

    offset = nextOffset;
  }
  return null;
}

function unwrapSpan(value: string, start: number, end: number, span: EnclosingSpan): TextEditResult {
  const inner = value.slice(span.innerStart, span.innerEnd);
  const nextValue = value.slice(0, span.outerStart) + inner + value.slice(span.outerEnd);
  const mapPos = (pos: number) => {
    if (pos <= span.innerStart) return span.outerStart;
    if (pos >= span.innerEnd) return span.outerStart + inner.length;
    return span.outerStart + (pos - span.innerStart);
  };
  return {
    value: nextValue,
    selectionStart: mapPos(start),
    selectionEnd: mapPos(end),
  };
}

export function toggleWrapEdit(
  value: string,
  start: number,
  end: number,
  before: string,
  after = ''
): TextEditResult {
  const hasSurrounding =
    start >= before.length &&
    value.slice(start - before.length, start) === before &&
    value.slice(end, end + after.length) === after;

  if (hasSurrounding) {
    const nextValue =
      value.slice(0, start - before.length) +
      value.slice(start, end) +
      value.slice(end + after.length);
    const selectionStart = start - before.length;
    const selectionEnd = end - before.length;
    return { value: nextValue, selectionStart, selectionEnd };
  }

  const selected = value.slice(start, end);
  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    const inner = selected.slice(before.length, selected.length - after.length);
    const nextValue = value.slice(0, start) + inner + value.slice(end);
    return { value: nextValue, selectionStart: start, selectionEnd: start + inner.length };
  }

  if (before === after) {
    const inlineSpan = findEnclosingInlineSpan(value, start, end, before);
    if (inlineSpan) return unwrapSpan(value, start, end, inlineSpan);
  } else if (before.startsWith('```') && after.endsWith('```')) {
    const codeSpan = findEnclosingCodeBlock(value, start, end);
    if (codeSpan) return unwrapSpan(value, start, end, codeSpan);
  }

  return wrapSelectionEdit(value, start, end, before, after);
}

export function toggleDividerEdit(
  value: string,
  start: number,
  end: number
): TextEditResult {
  const divider = '\n---\n';
  if (start === end) {
    if (start >= divider.length && value.slice(start - divider.length, start) === divider) {
      const pos = start - divider.length;
      return {
        value: value.slice(0, pos) + value.slice(start),
        selectionStart: pos,
        selectionEnd: pos,
      };
    }

    const lineStart = start <= 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
    const rawLineEnd = value.indexOf('\n', start);
    const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;
    if (value.slice(lineStart, lineEnd).trim() === '---') {
      const removeStart = lineStart > 0 ? lineStart - 1 : lineStart;
      const removeEnd = rawLineEnd !== -1 && lineStart === 0 ? rawLineEnd + 1 : lineEnd;
      return {
        value: value.slice(0, removeStart) + value.slice(removeEnd),
        selectionStart: removeStart,
        selectionEnd: removeStart,
      };
    }
  } else if (value.slice(start, end).trim() === '---') {
    return {
      value: value.slice(0, start) + value.slice(end),
      selectionStart: start,
      selectionEnd: start,
    };
  }

  const nextValue = value.slice(0, start) + divider + value.slice(end);
  const pos = start + divider.length;
  return { value: nextValue, selectionStart: pos, selectionEnd: pos };
}

export function insertLinkEdit(
  value: string,
  start: number,
  end: number
): TextEditResult {
  const selected = value.slice(start, end);

  // Detect any enclosing markdown link [text](url) on the current line (skip image ![alt](url))
  if (!selected.includes('\n')) {
    const lineStart = start <= 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
    const rawLineEnd = value.indexOf('\n', end);
    const lineEnd = rawLineEnd === -1 ? value.length : rawLineEnd;
    const line = value.slice(lineStart, lineEnd);
    const linkRe = /\[([^\[\]\n]*)\]\(([^()\n]*)\)/g;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(line)) !== null) {
      const outerStart = lineStart + m.index;
      const outerEnd = outerStart + m[0].length;
      if (outerStart > 0 && value[outerStart - 1] === '!') continue;
      if (outerStart <= start && end <= outerEnd) {
        const text = m[1];
        const url = m[2];
        const replacement = text || url;
        const nextValue = value.slice(0, outerStart) + replacement + value.slice(outerEnd);
        // Empty link []() -> caret at outerStart; partial link -> restore selection; full link -> caret inside/end of text
        if (!replacement) {
          return { value: nextValue, selectionStart: outerStart, selectionEnd: outerStart };
        }
        if (!text || !url || (start === outerStart && end === outerEnd)) {
          return {
            value: nextValue,
            selectionStart: outerStart,
            selectionEnd: outerStart + replacement.length,
          };
        }
        const textStart = outerStart + 1;
        const textEnd = textStart + text.length;
        const mapPos = (pos: number) => {
          if (pos <= textStart) return outerStart;
          if (pos >= textEnd) return outerStart + text.length;
          return outerStart + (pos - textStart);
        };
        return {
          value: nextValue,
          selectionStart: mapPos(start),
          selectionEnd: mapPos(end),
        };
      }
    }
  }

  if (!selected) {
    const nextValue = value.slice(0, start) + '[]()' + value.slice(end);
    const pos = start + 1;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  if (/^https?:\/\//i.test(selected.trim())) {
    const url = selected.trim();
    const nextValue = value.slice(0, start) + `[](${url})` + value.slice(end);
    const pos = start + 1;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  const nextValue = value.slice(0, start) + `[${selected}]()` + value.slice(end);
  const pos = start + selected.length + 3;
  return { value: nextValue, selectionStart: pos, selectionEnd: pos };
}

export function applySmartEnterEdit(
  value: string,
  start: number,
  end: number
): TextEditResult | null {
  const lineStart = start <= 0 ? 0 : value.lastIndexOf('\n', start - 1) + 1;
  const lineBeforeCursor = value.slice(lineStart, start);

  const emptyListMatch = lineBeforeCursor.match(/^(\s*)(?:[-*+]\s+\[[ xX]\]|[-*+]|\d+\.)\s*$/);
  if (emptyListMatch) {
    const nextValue = value.slice(0, lineStart) + value.slice(end);
    return { value: nextValue, selectionStart: lineStart, selectionEnd: lineStart };
  }

  const taskMatch = lineBeforeCursor.match(/^(\s*)([-*+])\s+\[[ xX]\]\s+/);
  if (taskMatch) {
    const prefix = `\n${taskMatch[1]}${taskMatch[2]} [ ] `;
    const nextValue = value.slice(0, start) + prefix + value.slice(end);
    const pos = start + prefix.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  const bulletMatch = lineBeforeCursor.match(/^(\s*)([-*+])\s+/);
  if (bulletMatch) {
    const prefix = `\n${bulletMatch[1]}${bulletMatch[2]} `;
    const nextValue = value.slice(0, start) + prefix + value.slice(end);
    const pos = start + prefix.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  const orderedMatch = lineBeforeCursor.match(/^(\s*)(\d+)\.\s+/);
  if (orderedMatch) {
    const nextNum = Number(orderedMatch[2]) + 1;
    const prefix = `\n${orderedMatch[1]}${nextNum}. `;
    const nextValue = value.slice(0, start) + prefix + value.slice(end);
    const pos = start + prefix.length;
    return { value: nextValue, selectionStart: pos, selectionEnd: pos };
  }

  return null;
}

export function isAutoDraftPath(path: string): boolean {
  const base = (path.split('/').pop() || path).replace(/\.(md|markdown|txt)$/i, '');
  return /^未命名(?:-\d+)?$/.test(base) || /^_draft-\d+$/.test(base);
}

export function getNoteDisplayTitle(path: string, _content?: string): string {
  const base = path.split('/').pop() || path;
  if (isCodeFile(path)) {
    return base;
  }
  return base.replace(/\.(md|markdown|txt)$/i, '');
}

export function getNotePreview(content: string): string {
  const { body: stripped } = parseNoteFrontmatter(content || '');
  const lines = stripped
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('---') && !l.startsWith('```'));
  if (lines.length === 0) return '空白笔记';
  const candidate = lines.length > 1 ? lines[1] : lines[0];
  const cleaned = candidate.replace(/^#+\s*/, '').replace(/[*_`~[\]()>]/g, '').trim();
  return cleaned.slice(0, 64) || '空白笔记';
}

export function estimateReadingMinutes(content: string): number {
  const { body: stripped } = parseNoteFrontmatter(content || '');
  const chars = stripped.replace(/\s+/g, '').length;
  return Math.max(1, Math.ceil(chars / 400));
}

/** Single source of truth for collision-safe `-1`, `-2` suffixing (handles extensionless names too). */
export function resolveCollisionSafePath(
  desiredPath: string,
  occupiedPaths: Iterable<string>,
  excludePath?: string
): string {
  const occupied = new Set<string>();
  for (const p of occupiedPaths) {
    if (p !== excludePath) occupied.add(p);
  }
  if (!occupied.has(desiredPath)) return desiredPath;

  const baseName = desiredPath.split('/').pop() || desiredPath;
  const hasExt = /.+\.[^./]+$/.test(baseName);
  let idx = 1;
  let candidate = desiredPath;
  while (occupied.has(candidate)) {
    candidate = hasExt
      ? desiredPath.replace(/(\.[^./]+)$/, `-${idx++}$1`)
      : `${desiredPath}-${idx++}`;
  }
  return candidate;
}
