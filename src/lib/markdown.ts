import { marked } from 'marked';
import type { HeadingItem } from '../types';

marked.setOptions({
  gfm: true,
  breaks: true,
});

function sanitizeHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

/**
 * Extract H1-H3 headings for Table of Contents outline.
 */
export function extractHeadings(md: string): HeadingItem[] {
  const lines = (md || '').split('\n');
  const items: HeadingItem[] = [];
  let inCodeBlock = false;
  let idx = 0;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;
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
 * - ==highlight== inline support
 * - heading anchor IDs matching extractHeadings()
 * - interactive task checkboxes
 * - one-click copy button on every fenced code block
 */
export function renderMarkdown(md: string): string {
  // Support ==highlighted text== outside fenced code blocks
  const preprocessed = (md || '').replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
  const raw = marked.parse(preprocessed, { async: false }) as string;
  let safe = sanitizeHtml(raw);

  // Inject sequential heading anchor IDs for TOC jumping
  let hIdx = 0;
  safe = safe.replace(/<h([1-3])>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => {
    const id = `zhiwu-h-${hIdx++}`;
    return `<h${level} id="${id}">${inner}</h${level}>`;
  });

  // Tag task-list checkboxes for click-to-toggle in Reading Mode
  let taskIdx = 0;
  safe = safe.replace(
    /<input\s+([^>]*?)type="checkbox"([^>]*?)>/gi,
    (_match, before: string, after: string) => {
      const checked = /checked/i.test(before + after) ? 'checked' : '';
      const idx = taskIdx++;
      return `<input type="checkbox" ${checked} data-task-index="${idx}" class="zhiwu-task-checkbox" />`;
    }
  );

  // Wrap <pre><code> blocks with a one-click Copy button
  safe = safe.replace(
    /<pre><code([\s\S]*?)<\/code><\/pre>/gi,
    '<div class="zhiwu-code-wrap"><button type="button" class="zhiwu-code-copy" data-copy-code="1">复制</button><pre><code$1</code></pre></div>'
  );

  return safe;
}

export function toggleMarkdownTask(md: string, targetIndex: number): string {
  let idx = 0;
  return md.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/gm, (full, pre, state, post) => {
    if (idx++ !== targetIndex) return full;
    const next = state === ' ' ? 'x' : ' ';
    return `${pre}${next}${post}`;
  });
}

export function getNoteDisplayTitle(path: string): string {
  const base = path.split('/').pop() || path;
  return base.replace(/\.(md|markdown|txt)$/i, '');
}

export function getNotePreview(content: string): string {
  const lines = content
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('---') && !l.startsWith('```'));
  const first = (lines[0] || '').replace(/[*_`~[\]()>]/g, '').trim();
  return first.slice(0, 64) || '空白笔记';
}

export function estimateReadingMinutes(content: string): number {
  const chars = content.replace(/\s+/g, '').length;
  return Math.max(1, Math.ceil(chars / 400));
}
