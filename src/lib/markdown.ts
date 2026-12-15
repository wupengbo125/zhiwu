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

export type PreviewAnchorResolution =
  | { target: 'title' }
  | { target: 'body'; charPos: number; lineRatio: number };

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
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!fenceChar) {
          fenceChar = marker[0] as '`' | '~';
          fenceLen = marker.length;
        } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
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
export function extractHeadings(md: string): HeadingItem[] {
  const items: HeadingItem[] = [];
  let idx = 0;

  mapLinesOutsideFences(md, (line) => {
    const match = line.match(/^(#{1,3})\s+(.+?)\s*#*$/);
    if (match) {
      const level = match[1].length;
      const text = match[2].replace(/[*_`~[\]]/g, '').trim();
      if (text) {
        items.push({ id: `zhiwu-h-${idx++}`, text, level });
      }
    }
    return line;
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
  const preprocessed = preprocessHighlights(md || '');
  const raw = marked.parse(preprocessed, { async: false }) as string;
  let safe = sanitizeHtml(raw);

  // Only assign TOC IDs to top-level headings (matching extractHeadings), skipping headings inside blockquotes
  let hIdx = 0;
  const bqParts = safe.split(/(<blockquote[\s\S]*?<\/blockquote>)/gi);
  safe = bqParts
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part.replace(/<h([1-3])>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => {
        const id = `zhiwu-h-${hIdx++}`;
        return `<h${level} id="${id}">${inner}</h${level}>`;
      });
    })
    .join('');

  let taskIdx = 0;
  safe = safe.replace(
    /<input\s+([^>]*?)type="checkbox"([^>]*?)>/gi,
    (_match, before: string, after: string) => {
      const checked = /checked/i.test(before + after) ? 'checked' : '';
      const idx = taskIdx++;
      return `<input type="checkbox" ${checked} data-task-index="${idx}" class="zhiwu-task-checkbox" />`;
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

  return safe;
}

/**
 * Toggle the Nth GFM task checkbox outside fenced code blocks.
 */
export function toggleMarkdownTask(md: string, targetIndex: number): string {
  let idx = 0;
  return mapLinesOutsideFences(md, (line) => {
    const match = line.match(/^(\s*[-*+]\s+\[)([ xX])(\])(.*)$/);
    if (!match) return line;
    if (idx++ !== targetIndex) return line;
    const next = match[2] === ' ' ? 'x' : ' ';
    return `${match[1]}${next}${match[3]}${match[4]}`;
  });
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

export function splitTitleAndBody(content: string): { title: string; body: string } {
  if (!content) return { title: '', body: '' };
  const match = content.match(/^#\s+([^\n]*)(?:\r?\n)?(?:\r?\n)?([\s\S]*)$/);
  if (match) {
    return { title: match[1], body: match[2] };
  }
  return { title: '', body: content };
}

export function joinTitleAndBody(title: string, body: string): string {
  const trimmedTitle = title.replace(/\r?\n/g, ' ');
  if (!trimmedTitle && !body) return '';
  if (!trimmedTitle) return body;
  if (!body) return `# ${trimmedTitle}\n\n`;
  return `# ${trimmedTitle}\n\n${body}`;
}

export interface PreviewCaretHint {
  /** Text fragment surrounding the exact tapped character in preview DOM */
  fragment: string;
  /** Caret offset within `fragment` */
  offsetInFragment: number;
}

export function resolvePreviewAnchor(
  title: string,
  body: string,
  isCode: boolean,
  snippet: string,
  ratio: number,
  caretHint?: PreviewCaretHint | null
): PreviewAnchorResolution {
  const normTitle = stripMarkdownLineDecorators(title);
  if (!isCode && title && snippet && normTitle && (normTitle === snippet || snippet.includes(normTitle))) {
    return { target: 'title' };
  }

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
  return { target: 'body', charPos, lineRatio };
}

export function applyLinePrefixEdit(
  value: string,
  start: number,
  end: number,
  prefix: string
): TextEditResult {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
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

export function applySmartEnterEdit(
  value: string,
  start: number,
  end: number
): TextEditResult | null {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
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
  return /^未命名-\d+$/.test(base) || /^_draft-\d+$/.test(base);
}

export function extractFirstLineTitle(content: string): string | null {
  const lines = (content || '').split('\n');
  for (const raw of lines) {
    const cleaned = stripMarkdownLineDecorators(raw);
    if (cleaned) {
      return cleaned.slice(0, 42);
    }
  }
  return null;
}

export function sanitizeFileName(title: string): string {
  return title
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function getNoteDisplayTitle(path: string, content?: string): string {
  const base = path.split('/').pop() || path;
  if (isCodeFile(path)) {
    return base;
  }
  if (content !== undefined && isAutoDraftPath(path)) {
    const first = extractFirstLineTitle(content);
    return first || '未命名笔记';
  }
  return base.replace(/\.(md|markdown|txt)$/i, '');
}

export function getNotePreview(content: string): string {
  const lines = (content || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('---') && !l.startsWith('```'));
  if (lines.length === 0) return '空白笔记';
  const candidate = lines.length > 1 ? lines[1] : lines[0];
  const cleaned = candidate.replace(/^#+\s*/, '').replace(/[*_`~[\]()>]/g, '').trim();
  return cleaned.slice(0, 64) || '空白笔记';
}

export function estimateReadingMinutes(content: string): number {
  const chars = content.replace(/\s+/g, '').length;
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

  const hasExt = /\.[^./]+$/.test(desiredPath);
  let idx = 1;
  let candidate = desiredPath;
  while (occupied.has(candidate)) {
    candidate = hasExt
      ? desiredPath.replace(/(\.[^./]+)$/, `-${idx++}$1`)
      : `${desiredPath}-${idx++}`;
  }
  return candidate;
}
