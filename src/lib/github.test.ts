import { describe, expect, it, vi } from 'vitest';
import { fetchFileByPath, fetchRepoImageDataUrl, normalizeRepoSlug, resolveRepoAssetCandidates } from './github';

describe('GitHub API helpers', () => {
  it('strips .git even when followed by trailing slashes', () => {
    expect(normalizeRepoSlug('https://github.com/owner/repo.git/')).toBe('owner/repo');
    expect(normalizeRepoSlug('/owner/repo.git///')).toBe('owner/repo');
  });

  it('scopes fetchRepoImageDataUrl cache by branch as well as repo and path', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => ({
        content: btoa(url.includes('ref=dev') ? 'DEV_IMG' : 'MAIN_IMG'),
        encoding: 'base64',
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const mainImg = await fetchRepoImageDataUrl({ repo: 'a/b', branch: 'main', token: 't' }, 'assets/logo.png');
      const devImg = await fetchRepoImageDataUrl({ repo: 'a/b', branch: 'dev', token: 't' }, 'assets/logo.png');
      expect(mainImg).toBe(`data:image/png;base64,${btoa('MAIN_IMG')}`);
      expect(devImg).toBe(`data:image/png;base64,${btoa('DEV_IMG')}`);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('falls back to git blobs in fetchFileByPath and fetchRepoImageDataUrl when contents omits content', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/contents/large.md')) {
        return { ok: true, status: 200, json: async () => ({ encoding: 'none', sha: 'blob-large', size: 2000000 }) };
      }
      if (url.includes('/contents/empty-content.md')) {
        return { ok: true, status: 200, json: async () => ({ content: '', sha: 'blob-empty-field', size: 42 }) };
      }
      if (url.includes('/contents/assets/big.png')) {
        return { ok: true, status: 200, json: async () => ({ encoding: 'none', sha: 'blob-img', size: 1500000 }) };
      }
      if (url.includes('/git/blobs/blob-large')) {
        return { ok: true, status: 200, json: async () => ({ encoding: 'base64', content: btoa('LARGE_BODY') }) };
      }
      if (url.includes('/git/blobs/blob-empty-field')) {
        return { ok: true, status: 200, json: async () => ({ encoding: 'base64', content: btoa('FALLBACK_BODY') }) };
      }
      if (url.includes('/git/blobs/blob-img')) {
        return { ok: true, status: 200, json: async () => ({ encoding: 'base64', content: btoa('BIG_PNG') }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const cfg = { repo: 'owner/repo', branch: 'main', token: 'tok' };
      expect(await fetchFileByPath(cfg, 'large.md')).toEqual({ content: 'LARGE_BODY', sha: 'blob-large' });
      expect(await fetchFileByPath(cfg, 'empty-content.md')).toEqual({ content: 'FALLBACK_BODY', sha: 'blob-empty-field' });
      expect(await fetchRepoImageDataUrl(cfg, 'assets/big.png')).toBe(`data:image/png;base64,${btoa('BIG_PNG')}`);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('resolves repo-relative and note-relative asset path candidates', () => {
    expect(resolveRepoAssetCandidates('assets/img-1.png', 'one/zhiwu.md')).toEqual([
      'assets/img-1.png',
      'one/assets/img-1.png',
    ]);
    expect(resolveRepoAssetCandidates('../assets/img-1.png', 'one/zhiwu.md')).toEqual([
      'assets/img-1.png',
    ]);
    expect(resolveRepoAssetCandidates('./pic.jpg', 'one/zhiwu.md')).toEqual([
      'one/pic.jpg',
      'pic.jpg',
    ]);
    expect(resolveRepoAssetCandidates('/assets/root.webp', 'one/zhiwu.md')).toEqual([
      'assets/root.webp',
    ]);
    expect(resolveRepoAssetCandidates('pic.png?v=1#top', 'notes/sub/a.md')).toEqual([
      'notes/sub/pic.png',
      'pic.png',
    ]);
  });

  it('returns correct MIME types for heic, heif, and avif images', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ content: btoa('IMG'), encoding: 'base64' }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const cfg = { repo: 'mime/test', branch: 'main', token: 't' };
      expect(await fetchRepoImageDataUrl(cfg, 'assets/a.heic')).toBe(`data:image/heic;base64,${btoa('IMG')}`);
      expect(await fetchRepoImageDataUrl(cfg, 'assets/b.heif')).toBe(`data:image/heif;base64,${btoa('IMG')}`);
      expect(await fetchRepoImageDataUrl(cfg, 'assets/c.avif')).toBe(`data:image/avif;base64,${btoa('IMG')}`);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
