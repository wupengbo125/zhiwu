import DOMPurify from 'dompurify';
import { describe, expect, it } from 'vitest';
import {
  applyLinePrefixEdit,
  applySmartEnterEdit,
  extractHeadings,
  getNoteDisplayTitle,
  isAutoDraftPath,
  parseNoteFrontmatter,
  preprocessHighlights,
  renderMarkdown,
  resolveCollisionSafePath,
  resolvePreviewAnchor,
  toggleMarkdownTask,
  upsertNoteTimestamps,
  insertLinkEdit,
  toggleDividerEdit,
  toggleWrapEdit,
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

  it('inserts empty markdown links without prefilling https://', () => {
    const empty = insertLinkEdit('see ', 4, 4);
    expect(empty.value).toBe('see []()');
    expect(empty.selectionStart).toBe(5);
    expect(empty.selectionEnd).toBe(5);

    const textSelected = insertLinkEdit('open 官网 now', 5, 7);
    expect(textSelected.value).toBe('open [官网]() now');
    expect(textSelected.selectionStart).toBe(10);
    expect(textSelected.selectionEnd).toBe(10);

    const urlSelected = insertLinkEdit('https://example.com', 0, 19);
    expect(urlSelected.value).toBe('[](https://example.com)');
    expect(urlSelected.selectionStart).toBe(1);
    expect(urlSelected.selectionEnd).toBe(1);
  });

  it('toggles inline/block wrappers, dividers, and links off on second click', () => {
    // Bold, highlight, inline code, code block: empty caret and selected text round-trip
    for (const [before, after] of [
      ['**', '**'],
      ['==', '=='],
      ['`', '`'],
      ['```\n', '\n```'],
    ] as const) {
      const inserted = toggleWrapEdit('hello', 5, 5, before, after);
      const removed = toggleWrapEdit(inserted.value, inserted.selectionStart, inserted.selectionEnd, before, after);
      expect(removed).toEqual({ value: 'hello', selectionStart: 5, selectionEnd: 5 });

      const wrapped = toggleWrapEdit('hello world', 6, 11, before, after);
      const unwrapped = toggleWrapEdit(wrapped.value, wrapped.selectionStart, wrapped.selectionEnd, before, after);
      expect(unwrapped).toEqual({ value: 'hello world', selectionStart: 6, selectionEnd: 11 });
    }

    // Unwrap when markers themselves are included in selection
    const outerSelected = toggleWrapEdit('hello **world**', 6, 15, '**', '**');
    expect(outerSelected).toEqual({ value: 'hello world', selectionStart: 6, selectionEnd: 11 });

    // Divider round-trip
    const divOn = toggleDividerEdit('hello', 5, 5);
    expect(divOn.value).toBe('hello\n---\n');
    const divOff = toggleDividerEdit(divOn.value, divOn.selectionStart, divOn.selectionEnd);
    expect(divOff).toEqual({ value: 'hello', selectionStart: 5, selectionEnd: 5 });

    // Link round-trips: empty caret, selected text, selected URL, and full link selection
    const emptyOn = insertLinkEdit('see ', 4, 4);
    const emptyOff = insertLinkEdit(emptyOn.value, emptyOn.selectionStart, emptyOn.selectionEnd);
    expect(emptyOff).toEqual({ value: 'see ', selectionStart: 4, selectionEnd: 4 });

    const textOn = insertLinkEdit('open 官网 now', 5, 7);
    const textOff = insertLinkEdit(textOn.value, textOn.selectionStart, textOn.selectionEnd);
    expect(textOff).toEqual({ value: 'open 官网 now', selectionStart: 5, selectionEnd: 7 });

    const urlOn = insertLinkEdit('https://example.com', 0, 19);
    const urlOff = insertLinkEdit(urlOn.value, urlOn.selectionStart, urlOn.selectionEnd);
    expect(urlOff).toEqual({ value: 'https://example.com', selectionStart: 0, selectionEnd: 19 });

    const fullLinkOff = insertLinkEdit('[官网](https://example.com)', 0, 25);
    expect(fullLinkOff).toEqual({ value: '官网', selectionStart: 0, selectionEnd: 2 });
  });

  it('cancels existing saved formatting when caret is placed anywhere inside it later', () => {
    // Caret in the middle of saved **bold**, ==highlight==, `code`
    const boldOff = toggleWrapEdit('这是 **加粗文字** 内容', 7, 7, '**', '**');
    expect(boldOff).toEqual({ value: '这是 加粗文字 内容', selectionStart: 5, selectionEnd: 5 });

    // Does not wrongly unwrap when caret sits between two separate bold spans
    const betweenSpans = toggleWrapEdit('**一** 普通 **二**', 7, 7, '**', '**');
    expect(betweenSpans).toEqual({ value: '**一** 普****通 **二**', selectionStart: 9, selectionEnd: 9 });

    const hiOff = toggleWrapEdit('看 ==高亮词== 吧', 6, 6, '==', '==');
    expect(hiOff).toEqual({ value: '看 高亮词 吧', selectionStart: 4, selectionEnd: 4 });

    const codeOff = toggleWrapEdit('用 `npm test` 跑', 6, 6, '`', '`');
    expect(codeOff).toEqual({ value: '用 npm test 跑', selectionStart: 5, selectionEnd: 5 });

    // Caret anywhere inside a saved fenced code block (with language tag)
    const doc = '前文\n```ts\nconst a = 1;\nconst b = 2;\n```\n后文';
    const caretInBlock = doc.indexOf('const b');
    const blockOff = toggleWrapEdit(doc, caretInBlock, caretInBlock, '```\n', '\n```');
    expect(blockOff.value).toBe('前文\nconst a = 1;\nconst b = 2;\n后文');
    expect(blockOff.selectionStart).toBe('前文\nconst a = 1;\n'.length);

    // Caret anywhere inside a saved complete markdown link (title or URL)
    const linkDoc = '访问 [纸坞官网](https://zhiwu.pages.dev) 看看';
    const inTitle = linkDoc.indexOf('官网');
    expect(insertLinkEdit(linkDoc, inTitle, inTitle)).toEqual({
      value: '访问 纸坞官网 看看',
      selectionStart: 5,
      selectionEnd: 5,
    });
    const inUrl = linkDoc.indexOf('pages.dev');
    expect(insertLinkEdit(linkDoc, inUrl, inUrl)).toEqual({
      value: '访问 纸坞官网 看看',
      selectionStart: 7,
      selectionEnd: 7,
    });

    // Does not strip image markdown ![alt](url)
    const imgDoc = '![图](https://a.com/1.png)';
    const imgClick = insertLinkEdit(imgDoc, 3, 3);
    expect(imgClick.value).toBe('![图[]()](https://a.com/1.png)');

    // Checked todo (- [x] ) also toggles off when clicking todo button
    const todoOff = applyLinePrefixEdit('- [x] 已完成事项', 8, 8, '- [ ] ');
    expect(todoOff.value).toBe('已完成事项');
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

  it('resolves preview double-click anchors to matched body line or ratio fallback', () => {
    const bodyMatch = resolvePreviewAnchor('alpha\n- [ ] target line\nomega', 'target line', 0);
    expect(bodyMatch.charPos).toBe('alpha\n- [ ] target line'.length);

    const exactCharMatch = resolvePreviewAnchor(
      'alpha\n- [ ] hello world again\nomega',
      'hello world again',
      0,
      { fragment: 'lo world ag', offsetInFragment: 3 }
    );
    expect(exactCharMatch.charPos).toBe('alpha\n- [ ] hello '.length);
  });

  it('stores and preserves created/updated timestamps in YAML frontmatter and renders them under H1', () => {
    const t1 = new Date(2026, 11, 15, 12, 22);
    const t2 = new Date(2026, 11, 15, 13, 45);

    const firstSaved = upsertNoteTimestamps('# My Note\n\nHello world', t1);
    expect(firstSaved).toContain('created: 2026-12-15 12:22');
    expect(firstSaved).toContain('updated: 2026-12-15 12:22');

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

    const anchor = resolvePreviewAnchor('Intro line\n\nUse Git daily for version control', 'Use Git daily for version control', 0.9);
    expect(anchor.charPos).toBe('Intro line\n\nUse Git daily for version control'.length);

    const headings = extractHeadings(' # Leading Space Heading\n\n## Real Section');
    expect(headings).toEqual([
      { id: 'zhiwu-h-0', text: 'Leading Space Heading', level: 1 },
      { id: 'zhiwu-h-1', text: 'Real Section', level: 2 },
    ]);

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
