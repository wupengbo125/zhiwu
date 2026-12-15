import { describe, expect, it } from 'vitest';
import {
  extractSearchSnippets,
  findTextMatches,
  highlightHtmlMatches,
  splitLineForHighlight,
} from './search';

describe('search helpers', () => {
  it('finds case-insensitive matches with accurate 1-based line numbers', () => {
    const content = 'Hello world\nsecond line\nhello AGAIN hello';
    const matches = findTextMatches(content, 'hello');
    expect(matches).toEqual([
      { start: 0, end: 5, line: 1 },
      { start: 24, end: 29, line: 3 },
      { start: 36, end: 41, line: 3 },
    ]);
  });

  it('extracts VS Code-style snippets and total match count', () => {
    const content = '# 标题\n这是一段关于纸坞搜索功能的测试文本\n另一行无关\n纸坞支持离线同步和纸坞快捷键';
    const res = extractSearchSnippets(content, '纸坞', 2, 6);
    expect(res.totalMatches).toBe(3);
    expect(res.snippets).toHaveLength(2);
    expect(res.snippets[0].line).toBe(2);
    expect(res.snippets[0].match).toBe('纸坞');
    expect(res.snippets[1].line).toBe(4);
  });

  it('highlights text nodes in HTML without corrupting tag attributes or buttons', () => {
    const html =
      '<p><a href="https://example.com/test">Visit Test</a></p>' +
      '<button title="test">test</button>' +
      '<p>Another TEST word</p>';
    const res = highlightHtmlMatches(html, 'test');
    expect(res.count).toBe(2);
    expect(res.html).toContain('href="https://example.com/test"');
    expect(res.html).toContain('<button title="test">test</button>');
    expect(res.html).toContain('<mark class="zhiwu-find-hit" data-find-index="0">Test</mark>');
    expect(res.html).toContain('<mark class="zhiwu-find-hit" data-find-index="1">TEST</mark>');
  });

  it('never corrupts HTML entities and matches special characters in entity-encoded text', () => {
    const html = '<p>a &amp; b -&gt; &lt;div&gt; &quot;ok&quot;</p>';

    // Searching entity names must not break &amp; / &gt; / &quot;
    expect(highlightHtmlMatches(html, 'amp')).toEqual({ html, count: 0 });
    expect(highlightHtmlMatches(html, 'gt')).toEqual({ html, count: 0 });
    expect(highlightHtmlMatches(html, 'quot')).toEqual({ html, count: 0 });

    // Searching decoded symbols matches cleanly while preserving valid HTML entities
    const arrow = highlightHtmlMatches(html, '->');
    expect(arrow.count).toBe(1);
    expect(arrow.html).toContain('<mark class="zhiwu-find-hit" data-find-index="0">-&gt;</mark>');

    const amp = highlightHtmlMatches(html, 'a & b');
    expect(amp.count).toBe(1);
    expect(amp.html).toContain('<mark class="zhiwu-find-hit" data-find-index="0">a &amp; b</mark>');

    const tag = highlightHtmlMatches(html, '<div>');
    expect(tag.count).toBe(1);
    expect(tag.html).toContain('<mark class="zhiwu-find-hit" data-find-index="0">&lt;div&gt;</mark>');
  });

  it('splits code lines into highlighted segments with sequential indices', () => {
    const res = splitLineForHighlight('const foo = foo + 1;', 'foo', 5);
    expect(res.nextIndex).toBe(7);
    expect(res.segments).toEqual([
      { text: 'const ', matchIndex: null },
      { text: 'foo', matchIndex: 5 },
      { text: ' = ', matchIndex: null },
      { text: 'foo', matchIndex: 6 },
      { text: ' + 1;', matchIndex: null },
    ]);
  });

  it('strips YAML frontmatter when extracting search snippets so hidden timestamps do not match', () => {
    const saved = '---\ncreated: 2026-12-15 14:00\nupdated: 2026-12-15 14:00\n---\n\n# Weekly Plan\n\nBuy apples';
    expect(extractSearchSnippets(saved, 'created')).toEqual({ totalMatches: 0, snippets: [] });
    const hit = extractSearchSnippets(saved, 'apples');
    expect(hit.totalMatches).toBe(1);
    expect(hit.snippets[0].line).toBe(3);
  });

  it('skips .zhiwu-note-meta banners and preserves mark boundaries after Unicode case expansion', () => {
    const html = '<h1 id="zhiwu-h-0">Plan</h1><div class="zhiwu-note-meta"><span>创建于 2026-12-15 14:00</span></div><p>İstanbul hello world</p>';
    expect(highlightHtmlMatches(html, '创建于').count).toBe(0);
    expect(highlightHtmlMatches(html, '2026').count).toBe(0);

    const unicodeRes = highlightHtmlMatches(html, 'hello');
    expect(unicodeRes.count).toBe(1);
    expect(unicodeRes.html).toContain('İstanbul <mark class="zhiwu-find-hit" data-find-index="0">hello</mark> world');
  });
  it('handles quoted > inside HTML tag attributes without breaking tag boundaries', () => {
    const html = '<p><a title="a > b" href="https://example.com">hello world</a></p>';
    const res = highlightHtmlMatches(html, 'hello');
    expect(res.count).toBe(1);
    expect(res.html).toBe('<p><a title="a > b" href="https://example.com"><mark class="zhiwu-find-hit" data-find-index="0">hello</mark> world</a></p>');
  });
});
