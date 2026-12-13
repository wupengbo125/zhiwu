import { marked } from 'marked';

marked.setOptions({
  gfm: true,
  breaks: true,
});

/**
 * Lightweight sanitization to strip script tags & inline JS event handlers
 * while preserving clean Markdown HTML output.
 */
function sanitizeHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

/**
 * Renders Markdown to clean HTML and tags task-list checkboxes with sequential
 * data-task-index attributes so users can click checkboxes directly in Reading Mode.
 */
export function renderMarkdown(md: string): string {
  const raw = marked.parse(md || '', { async: false }) as string;
  const safe = sanitizeHtml(raw);
  let taskIdx = 0;
  return safe.replace(
    /<input\s+([^>]*?)type="checkbox"([^>]*?)>/gi,
    (_match, before: string, after: string) => {
      const checked = /checked/i.test(before + after) ? 'checked' : '';
      const idx = taskIdx++;
      return `<input type="checkbox" ${checked} data-task-index="${idx}" class="zhiwu-task-checkbox" />`;
    }
  );
}

/**
 * Toggle the Nth markdown task checkbox (- [ ] / - [x]) in raw markdown text.
 */
export function toggleMarkdownTask(md: string, targetIndex: number): string {
  let idx = 0;
  return md.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/gm, (full, pre, state, post) => {
    if (idx++ !== targetIndex) return full;
    const next = state === ' ' ? 'x' : ' ';
    return `${pre}${next}${post}`;
  });
}

/**
 * Extract display title from note path (strip folder prefix and .md/.txt extension).
 */
export function getNoteDisplayTitle(path: string): string {
  const base = path.split('/').pop() || path;
  return base.replace(/\.(md|markdown|txt)$/i, '');
}

/**
 * Extract a short plain-text preview snippet from Markdown content.
 */
export function getNotePreview(content: string): string {
  const lines = content
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('---') && !l.startsWith('```'));
  const first = (lines[0] || '').replace(/[*_`~[\]()>]/g, '').trim();
  return first.slice(0, 60) || '空白笔记';
}
