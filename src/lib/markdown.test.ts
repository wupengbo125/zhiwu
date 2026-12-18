import DOMPurify from 'dompurify';
import { describe, expect, it } from 'vitest';
import {
  applyLinePrefixEdit,
  applySmartEnterEdit,
  extractHeadings,
  getNoteDisplayTitle,
  isAutoDraftPath,
  joinTitleAndBody,
  parseNoteFrontmatter,
  preprocessHighlights,
  renderMarkdown,
  resolveCollisionSafePath,
  resolvePreviewAnchor,
  splitTitleAndBody,
  toggleMarkdownTask,
  upsertNoteTimestamps,
  wrapSelectionEdit,
} from './markdown';

describe('Markdown Document Module', () => {
  it('skips fenced code blocks consistently for highlights, headings, and task toggles', () => {
    const doc = [
      '# Real Heading',
      'Outside ==yes== and `==no==`',
      '- [ ] first task',
      '```md',
      '# Fake Heading',
      '==inside fence==',
      '- [ ] fake task',
      '```',
      '- [ ] second task',
    ].join('\n');

    expect(extractHeadings(doc)).toEqual([{ id: 'zhiwu-h-0', text: 'Real Heading', level: 1 }]);

    const hl = preprocessHighlights(doc);
    expect(hl).toContain('<mark>yes</mark>');
    expect(hl).toContain('`==no==`');
    expect(hl).toContain('==inside fence==');

    const toggled = toggleMarkdownTask(doc, 1);
    expect(toggled).toContain('- [ ] first task');
    expect(toggled).toContain('- [ ] fake task');
    expect(toggled).toContain('- [x] second task');
  });

  it('round-trips H1 title and body cleanly', () => {
    expect(splitTitleAndBody('# Hello\n\nBody text')).toEqual({
      title: 'Hello',
      body: 'Body text',
    });
    expect(joinTitleAndBody('Hello', 'Body text')).toBe('# Hello\n\nBody text');
    expect(joinTitleAndBody('', 'Plain body')).toBe('Plain body');
  });

  it('toggles line prefixes and numbered lists accurately', () => {
    const added = applyLinePrefixEdit('alpha\nbeta', 0, 10, '- ');
    expect(added.value).toBe('- alpha\n- beta');

    const removed = applyLinePrefixEdit(added.value, 0, added.value.length, '- ');
    expect(removed.value).toBe('alpha\nbeta');

    const numbered = applyLinePrefixEdit('one\ntwo', 0, 7, '1. ');
    expect(numbered.value).toBe('1. one\n2. two');
  });

  it('wraps selections and preserves inner selection range', () => {
    const res = wrapSelectionEdit('hello world', 6, 11, '**', '**');
    expect(res.value).toBe('hello **world**');
    expect(res.selectionStart).toBe(8);
    expect(res.selectionEnd).toBe(13);
  });

  it('handles smart Enter for tasks, bullets, ordered lists, and empty list exit', () => {
    const task = applySmartEnterEdit('- [x] done item', 15, 15);
    expect(task?.value).toBe('- [x] done item\n- [ ] ');

    const ordered = applySmartEnterEdit('2. second', 9, 9);
    expect(ordered?.value).toBe('2. second\n3. ');

    const exit = applySmartEnterEdit('- ', 2, 2);
    expect(exit?.value).toBe('');
    expect(exit?.selectionStart).toBe(0);
  });

  it('resolves preview double-click anchors to title, matched body line, or ratio fallback', () => {
    expect(resolvePreviewAnchor('My Title', 'line1\nline2', false, 'My Title', 0)).toEqual({
      target: 'title',
    });

    const bodyMatch = resolvePreviewAnchor('T', 'alpha\n- [ ] target line\nomega', false, 'target line', 0);
    expect(bodyMatch.target).toBe('body');
    if (bodyMatch.target === 'body') {
      expect(bodyMatch.charPos).toBe('alpha\n- [ ] target line'.length);
    }

    const exactCharMatch = resolvePreviewAnchor(
      'T',
      'alpha\n- [ ] hello world again\nomega',
      false,
      'hello world again',
      0,
      { fragment: 'lo world ag', offsetInFragment: 3 }
    );
    expect(exactCharMatch.target).toBe('body');
    if (exactCharMatch.target === 'body') {
      expect(exactCharMatch.charPos).toBe('alpha\n- [ ] hello '.length);
    }
  });

  it('stores and preserves created/updated timestamps in YAML frontmatter and renders them under H1', () => {
    const t1 = new Date(2026, 11, 15, 12, 22);
    const t2 = new Date(2026, 11, 15, 13, 45);

    const firstSaved = upsertNoteTimestamps('# My Note\n\nHello world', t1);
    expect(firstSaved).toContain('created: 2026-12-15 12:22');
    expect(firstSaved).toContain('updated: 2026-12-15 12:22');
    expect(splitTitleAndBody(firstSaved)).toEqual({ title: 'My Note', body: 'Hello world' });

    const withCustomField = firstSaved.replace('updated: 2026-12-15 12:22', 'tags: [journal]\nupdated: 2026-12-15 12:22');
    const secondSaved = upsertNoteTimestamps(withCustomField, t2);
    expect(secondSaved).toContain('created: 2026-12-15 12:22');
    expect(secondSaved).toContain('updated: 2026-12-15 13:45');
    expect(secondSaved).toContain('tags: [journal]');

    const parsed = parseNoteFrontmatter(secondSaved);
    expect(parsed.created).toBe('2026-12-15 12:22');
    expect(parsed.updated).toBe('2026-12-15 13:45');
    expect(parsed.body).toBe('# My Note\n\nHello world');
  });

  it('does not misclassify leading horizontal rules as YAML frontmatter and handles empty frontmatter', () => {
    const hrNote = '---\n\n# Real Heading\n\nImportant paragraph\n\n---\n\nSecond section';
    const parsedHr = parseNoteFrontmatter(hrNote);
    expect(parsedHr.frontmatter).toBeNull();
    expect(parsedHr.body).toBe(hrNote);

    const upsertedHr = upsertNoteTimestamps(hrNote, new Date(2026, 11, 15, 14, 0));
    expect(upsertedHr.startsWith('---\ncreated: 2026-12-15 14:00\nupdated: 2026-12-15 14:00\n---\n\n---')).toBe(true);
    expect(parseNoteFrontmatter(upsertedHr).body).toBe(hrNote);

    const emptyFm = '---\n---\n\n# Title\nBody';
    const upsertedEmpty = upsertNoteTimestamps(emptyFm, new Date(2026, 11, 15, 14, 0));
    expect(upsertedEmpty.match(/^---$/gm)?.length).toBe(2);
    expect(parseNoteFrontmatter(upsertedEmpty).body).toBe('# Title\nBody');
  });

  it('updates lastmod/modified in place and preserves date as created without duplicating keys', () => {
    const legacy = '---\ntitle: Legacy\ndate: 2025-01-01\nlastmod: 2025-01-02\n---\n\n# Legacy\n\nBody';
    const saved = upsertNoteTimestamps(legacy, new Date(2026, 11, 15, 14, 30));
    const parsed = parseNoteFrontmatter(saved);
    expect(parsed.created).toBe('2025-01-01');
    expect(parsed.updated).toBe('2026-12-15 14:30');
    expect(saved).not.toContain('updated:');
  });

  it('skips frontmatter in toggleMarkdownTask, avoids false title jumps, handles CRLF/leading spaces/dotfiles', () => {
    const docWithFmTask = '---\ncreated: 2026-12-15 10:00\ntags:\n  - [ ] not-a-task\n---\n\n- [ ] real task 1\n- [ ] real task 2';
    const toggled = toggleMarkdownTask(docWithFmTask, 0);
    expect(toggled).toContain('  - [ ] not-a-task');
    expect(toggled).toContain('- [x] real task 1');

    const anchor = resolvePreviewAnchor('Git', 'Intro line\n\nUse Git daily for version control', false, 'Use Git daily for version control', 0.9);
    expect(anchor.target).toBe('body');

    const headings = extractHeadings(' # Leading Space Heading\n\n## Real Section');
    expect(headings).toEqual([
      { id: 'zhiwu-h-0', text: 'Leading Space Heading', level: 1 },
      { id: 'zhiwu-h-1', text: 'Real Section', level: 2 },
    ]);

    expect(splitTitleAndBody('# Hello\r\n\r\nWorld\r\n')).toEqual({
      title: 'Hello',
      body: 'World\r\n',
    });

    expect(resolveCollisionSafePath('.env', ['.env'])).toBe('.env-1');
  });

  it('fills empty date/created frontmatter keys and toggles blockquoted/ordered tasks consistently', () => {
    const filled = upsertNoteTimestamps('---\ndate:\n---\n\n# Title\nBody', new Date(2026, 11, 15, 14, 30));
    expect(parseNoteFrontmatter(filled).created).toBe('2026-12-15 14:30');

    const mixedTasks = '> - [ ] quoted task\n1. [ ] ordered task\n- [ ] normal task';
    expect(toggleMarkdownTask(mixedTasks, 0)).toContain('> - [x] quoted task');
    expect(toggleMarkdownTask(mixedTasks, 1)).toContain('1. [x] ordered task');
    expect(toggleMarkdownTask(mixedTasks, 2)).toContain('- [x] normal task');
  });

  it('applies line prefix cleanly when cursor starts at 0 on a leading empty line', () => {
    expect(applyLinePrefixEdit('\nHello world', 0, 0, '## ')).toEqual({
      value: '## \nHello world',
      selectionStart: 3,
      selectionEnd: 3,
    });
    expect(applyLinePrefixEdit('\nline2', 0, 6, '- ')).toEqual({
      value: '- \n- line2',
      selectionStart: 2,
      selectionEnd: 10,
    });
  });
  it('requires whitespace after ] in toggleMarkdownTask and handles inline/non-empty-closing fences', () => {
    const noSpace = '- [ ]not-a-task\n- [ ] real-task';
    const toggled = toggleMarkdownTask(noSpace, 0);
    expect(toggled).toBe('- [ ]not-a-task\n- [x] real-task');

    const trickyFences = [
      '```inline``` ==yes==',
      '```md',
      '```not-a-close',
      '==still-in-fence==',
      '```',
      '==outside==',
    ].join('\n');
    const hl = preprocessHighlights(trickyFences);
    expect(hl).toContain('```inline``` <mark>yes</mark>');
    expect(hl).toContain('==still-in-fence==');
    expect(hl).toContain('<mark>outside</mark>');
  });

  it('keeps extractHeadings and renderMarkdown heading IDs aligned for setext and raw HTML headings', () => {
    const md = [
      'Setext One',
      '==========',
      '',
      '<h2>Raw HTML Two</h2>',
      '',
      '### ATX Three',
    ].join('\n');
    const headings = extractHeadings(md);
    expect(headings).toEqual([
      { id: 'zhiwu-h-0', text: 'Setext One', level: 1 },
      { id: 'zhiwu-h-1', text: 'Raw HTML Two', level: 2 },
      { id: 'zhiwu-h-2', text: 'ATX Three', level: 3 },
    ]);
    const dp = DOMPurify as unknown as { sanitize?: (html: string) => string };
    const origSanitize = dp.sanitize;
    dp.sanitize = (html: string) => html;
    try {
      const html = renderMarkdown(md);
      expect(html).toContain('<h1 id="zhiwu-h-0">Setext One</h1>');
      expect(html).toContain('<h2 id="zhiwu-h-1">Raw HTML Two</h2>');
      expect(html).toContain('<h3 id="zhiwu-h-2">ATX Three</h3>');
    } finally {
      dp.sanitize = origSanitize;
    }
  });

  it('keeps extractHeadings and renderMarkdown IDs aligned for symbol-only and sanitized HTML headings', () => {
    const md = [
      '## *',
      '',
      '<h1><script>alert(1)</script></h1>',
      '',
      '## Real Section',
    ].join('\n');
    const dp = DOMPurify as unknown as { sanitize?: (html: string) => string };
    const origSanitize = dp.sanitize;
    dp.sanitize = (html: string) => html.replace(/<script[\s\S]*?<\/script>/gi, '');
    try {
      const headings = extractHeadings(md);
      const html = renderMarkdown(md);
      expect(headings).toEqual([
        { id: 'zhiwu-h-0', text: '*', level: 2 },
        { id: 'zhiwu-h-1', text: 'Real Section', level: 2 },
      ]);
      expect(html).toContain('<h2 id="zhiwu-h-0">*</h2>');
      expect(html).toContain('<h2 id="zhiwu-h-1">Real Section</h2>');
    } finally {
      dp.sanitize = origSanitize;
    }
  });

  it('treats filename as the single source of truth without substituting body content', () => {
    expect(getNoteDisplayTitle('交易心法与策略/未命名.md', '# 正文标题\n正文内容')).toBe('未命名');
    expect(getNoteDisplayTitle('交易心法与策略/大本子.md', '')).toBe('大本子');
    expect(isAutoDraftPath('交易心法与策略/未命名.md')).toBe(true);
    expect(isAutoDraftPath('交易心法与策略/未命名-1.md')).toBe(true);
    expect(isAutoDraftPath('交易心法与策略/未命名-1797577123456.md')).toBe(true);
    expect(isAutoDraftPath('交易心法与策略/大本子.md')).toBe(false);
  });
});
