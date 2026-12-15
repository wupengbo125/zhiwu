import { describe, expect, it, vi } from 'vitest';
import { fetchRepoImageDataUrl, normalizeRepoSlug } from './github';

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
});
