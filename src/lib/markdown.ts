import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { HeadingItem } from '../types';

marked.setOptions({
  gfm: true,
  breaks: true,
});

function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ADD_TAGS: ['input', 'mark'],
    ADD_ATTR: ['type', 'checked', 'disabled'],
  });
}

/**
 * Convert ==highlight== to <mark>...</mark> ONLY outside fenced code blocks and inline code spans.
 */
function preprocessHighlights(md: string): string {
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

      // Split by inline code spans (`...`) and only transform non-code segments
      const parts = line.split(/(`+[^`]*`+)/g);
      return parts
        .map((part, idx) =>
          idx % 2 === 1 ? part : part.replace(/==([^=\n]+)==/g, '<mark>$1</mark>')
        )
        .join('');
    })
    .join('\n');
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
  const lines = (md || '').split('\n');
  const items: HeadingItem[] = [];
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;
  let idx = 0;

  for (const line of lines) {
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
      continue;
    }
    if (fenceChar) continue;
    const match = line.match(/^(#{1,3})\s+(.+?)\s*#*$/);
    if (match) {
      const level = match[1].length;
      const text = match[2].replace(/[*_`~[\]]/g, '').trim();
      if (text) {
        items.push({ id: `zhiwu-h-${idx++}`, text, level });
      }
    }
  }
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

  return safe;
}

/**
 * Toggle the Nth GFM task checkbox outside fenced code blocks.
 */
export function toggleMarkdownTask(md: string, targetIndex: number): string {
  const lines = (md || '').split('\n');
  let fenceChar: '`' | '~' | null = null;
  let fenceLen = 0;
  let idx = 0;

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

      const match = line.match(/^(\s*[-*+]\s+\[)([ xX])(\])(.*)$/);
      if (!match) return line;
      if (idx++ !== targetIndex) return line;
      const next = match[2] === ' ' ? 'x' : ' ';
      return `${match[1]}${next}${match[3]}${match[4]}`;
    })
    .join('\n');
}

export function isAutoDraftPath(path: string): boolean {
  const base = (path.split('/').pop() || path).replace(/\.(md|markdown|txt)$/i, '');
  return /^未命名-\d+$/.test(base) || /^_draft-\d+$/.test(base);
}

export function extractFirstLineTitle(content: string): string | null {
  const lines = (content || '').split('\n');
  for (const raw of lines) {
    const cleaned = raw
      .trim()
      .replace(/^#+\s*/, '')
      .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, '')
      .replace(/^>\s*/, '')
      .replace(/[*_`~[\]]/g, '')
      .trim();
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
