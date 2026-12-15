import { describe, expect, it } from 'vitest';
import {
  applyLinePrefixEdit,
  applySmartEnterEdit,
  extractHeadings,
  joinTitleAndBody,
  parseNoteFrontmatter,
  preprocessHighlights,
  renderMarkdown,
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
});
