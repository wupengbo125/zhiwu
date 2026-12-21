import type { GitHubConfig } from '../types';

const API_BASE = 'https://api.github.com';

export interface GitHubTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree';
  sha: string;
  size?: number;
}

export interface GitHubTreeResponse {
  sha: string;
  tree: GitHubTreeItem[];
  truncated: boolean;
}

export interface GitHubFileResult {
  content: string;
  sha: string;
}

export class GitHubError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function decodeBase64Utf8(base64: string): string {
  const cleaned = base64.replace(/\s/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function encodeRepoPath(path: string): string {
  return path
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function normalizeRepoSlug(repo: string): string {
  return repo
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
}

function parseRepo(repo: string): { owner: string; name: string } {
  const trimmed = normalizeRepoSlug(repo);
  const parts = trimmed.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new GitHubError(400, '仓库格式应为 用户名/仓库名，例如 owner/repo');
  }
  return { owner: parts[0], name: parts[1] };
}

async function ghFetch<T>(config: GitHubConfig, url: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${config.token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(init.headers as Record<string, string> | undefined),
  };

  const res = await fetch(url, {
    ...init,
    headers,
    cache: 'no-store',
  });

  if (!res.ok) {
    let msg = `GitHub 请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.message) msg = `${data.message} (${res.status})`;
    } catch {
      // ignore json parse error
    }
    throw new GitHubError(res.status, msg);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function testGitHubConnection(
  config: GitHubConfig
): Promise<{ fullName: string; defaultBranch: string; isPrivate: boolean }> {
  const { owner, name } = parseRepo(config.repo);
  const data = await ghFetch<{ full_name: string; default_branch: string; private: boolean }>(
    config,
    `${API_BASE}/repos/${owner}/${name}`
  );
  return {
    fullName: data.full_name,
    defaultBranch: data.default_branch,
    isPrivate: data.private,
  };
}

export async function fetchRepoTree(config: GitHubConfig): Promise<GitHubTreeResponse> {
  const { owner, name } = parseRepo(config.repo);
  const branch = encodeURIComponent(config.branch.trim() || 'main');
  try {
    return await ghFetch<GitHubTreeResponse>(
      config,
      `${API_BASE}/repos/${owner}/${name}/git/trees/${branch}?recursive=1`
    );
  } catch (err) {
    if (err instanceof GitHubError && err.status === 409) {
      return { sha: '', tree: [], truncated: false };
    }
    if (err instanceof GitHubError && err.status === 404) {
      throw new GitHubError(404, '未找到该仓库或分支，请检查仓库名、分支名或 Token 权限');
    }
    throw err;
  }
}

export async function fetchBlobContent(config: GitHubConfig, sha: string): Promise<string> {
  const { owner, name } = parseRepo(config.repo);
  const data = await ghFetch<{ content: string; encoding: string }>(
    config,
    `${API_BASE}/repos/${owner}/${name}/git/blobs/${sha}`
  );
  if (data.encoding === 'base64') {
    return decodeBase64Utf8(data.content);
  }
  return data.content ?? '';
}

export async function fetchFileByPath(config: GitHubConfig, path: string): Promise<GitHubFileResult> {
  const { owner, name } = parseRepo(config.repo);
  const branch = encodeURIComponent(config.branch.trim() || 'main');
  const data = await ghFetch<{ content?: string; sha: string; encoding?: string; size?: number }>(
    config,
    `${API_BASE}/repos/${owner}/${name}/contents/${encodeRepoPath(path)}?ref=${branch}`
  );
  if (data.encoding === 'none' || (!data.content && data.sha && (data.size ?? 0) > 0)) {
    return {
      content: await fetchBlobContent(config, data.sha),
      sha: data.sha,
    };
  }
  return {
    content: data.encoding === 'base64' ? decodeBase64Utf8(data.content ?? '') : (data.content ?? ''),
    sha: data.sha,
  };
}

export async function putFileToGitHub(
  config: GitHubConfig,
  path: string,
  content: string,
  sha?: string
): Promise<{ sha: string }> {
  const { owner, name } = parseRepo(config.repo);
  const branch = config.branch.trim() || 'main';
  const body: Record<string, string> = {
    message: sha ? `Update ${path}` : `Create ${path}`,
    content: encodeBase64Utf8(content),
    branch,
  };
  if (sha) body.sha = sha;

  const data = await ghFetch<{ content: { sha: string } }>(
    config,
    `${API_BASE}/repos/${owner}/${name}/contents/${encodeRepoPath(path)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
  return { sha: data.content.sha };
}

export async function uploadBinaryToGitHub(
  config: GitHubConfig,
  path: string,
  base64Content: string
): Promise<{ path: string }> {
  const { owner, name } = parseRepo(config.repo);
  const branch = config.branch.trim() || 'main';
  await ghFetch(
    config,
    `${API_BASE}/repos/${owner}/${name}/contents/${encodeRepoPath(path)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Upload asset ${path}`,
        content: base64Content,
        branch,
      }),
    }
  );
  return { path };
}

const assetUrlCache = new Map<string, string>();

function normalizePosixPath(path: string): string {
  const parts = path.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

export function resolveRepoAssetCandidates(rawSrc: string, notePath?: string): string[] {
  const trimmed = rawSrc.trim().split(/[?#]/)[0];
  if (!trimmed) return [];
  const noteDir =
    notePath && notePath.includes('/')
      ? notePath.split('/').slice(0, -1).join('/')
      : '';

  const candidates: string[] = [];
  const add = (p: string) => {
    const clean = normalizePosixPath(p);
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };

  if (trimmed.startsWith('/')) {
    add(trimmed.slice(1));
  } else if (trimmed.startsWith('./') || trimmed.startsWith('../')) {
    if (noteDir) add(`${noteDir}/${trimmed}`);
    add(trimmed);
  } else if (noteDir) {
    if (trimmed.startsWith('assets/')) {
      add(trimmed);
      add(`${noteDir}/${trimmed}`);
    } else {
      add(`${noteDir}/${trimmed}`);
      add(trimmed);
    }
  } else {
    add(trimmed);
  }

  return candidates;
}

export async function fetchRepoImageDataUrl(
  config: GitHubConfig,
  assetPath: string
): Promise<string | null> {
  const clean = assetPath.replace(/^\.?\//, '');
  const branchName = config.branch.trim() || 'main';
  const cacheKey = `${config.repo}@${branchName}:${clean}`;
  if (assetUrlCache.has(cacheKey)) return assetUrlCache.get(cacheKey)!;

  try {
    const { owner, name } = parseRepo(config.repo);
    const branch = encodeURIComponent(config.branch.trim() || 'main');
    const data = await ghFetch<{ content?: string; encoding?: string; sha?: string }>(
      config,
      `${API_BASE}/repos/${owner}/${name}/contents/${encodeRepoPath(clean)}?ref=${branch}`
    );
    let base64 = data.content;
    if (!base64 && data.sha) {
      const blob = await ghFetch<{ content?: string; encoding?: string }>(
        config,
        `${API_BASE}/repos/${owner}/${name}/git/blobs/${data.sha}`
      );
      base64 = blob.content;
    }
    if (!base64) return null;
    const ext = clean.split('.').pop()?.toLowerCase() || 'png';
    const mime =
      ext === 'jpg' || ext === 'jpeg'
        ? 'image/jpeg'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
            ? 'image/gif'
            : ext === 'svg'
              ? 'image/svg+xml'
              : ext === 'heic'
                ? 'image/heic'
                : ext === 'heif'
                  ? 'image/heif'
                  : ext === 'avif'
                    ? 'image/avif'
                    : ext === 'bmp'
                      ? 'image/bmp'
                      : ext === 'ico'
                        ? 'image/x-icon'
                        : 'image/png';
    const url = `data:${mime};base64,${base64.replace(/\s/g, '')}`;
    assetUrlCache.set(cacheKey, url);
    return url;
  } catch {
    return null;
  }
}

export async function deleteFileFromGitHub(
  config: GitHubConfig,
  path: string,
  sha: string
): Promise<void> {
  const { owner, name } = parseRepo(config.repo);
  const branch = config.branch.trim() || 'main';
  await ghFetch(
    config,
    `${API_BASE}/repos/${owner}/${name}/contents/${encodeRepoPath(path)}`,
    {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Delete ${path}`,
        sha,
        branch,
      }),
    }
  );
}
