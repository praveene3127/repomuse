export interface RepoInfo {
  owner: string;
  repo: string;
  branch?: string;
}

export interface GitHubTreeItem {
  path: string;
  mode: string;
  type: 'blob' | 'tree' | string;
  sha: string;
  size?: number;
  url: string;
}

/**
 * Parse a GitHub URL into owner/repo. Handles:
 *   https://github.com/owner/repo
 *   https://github.com/owner/repo/tree/branch/...
 *   github.com/owner/repo  (no protocol)
 */
export function parseGitHubUrl(rawUrl: string): RepoInfo | null {
  try {
    // Normalise: add https if missing
    const url = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    const parsed = new URL(url);

    if (parsed.hostname !== 'github.com') return null;

    const parts = parsed.pathname.replace(/^\/|\/$/g, '').split('/');
    if (parts.length < 2 || !parts[0] || !parts[1]) return null;

    // e.g. github.com/owner/repo/tree/main/... → extract branch too
    const branch = parts[2] === 'tree' ? parts[3] : undefined;
    return { owner: parts[0], repo: parts[1], branch };
  } catch {
    return null;
  }
}

function getHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'RepoMuse-MCP/1.0',
  };
  if (process.env.GITHUB_TOKEN) {
    headers['Authorization'] = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  return headers;
}

function handleApiError(status: number, context: string): never {
  if (status === 401 || status === 403) {
    throw new Error(
      `${context}: GitHub API access denied (${status}). ` +
      `If this is a private repo, it is not supported. ` +
      `For higher rate limits, set the GITHUB_TOKEN environment variable.`
    );
  }
  if (status === 404) {
    throw new Error(
      `${context}: Repository not found (404). ` +
      `Check that the URL is correct and the repo is public.`
    );
  }
  if (status === 429) {
    throw new Error(
      `${context}: GitHub API rate limit exceeded (429). ` +
      `Set the GITHUB_TOKEN environment variable to increase your limit to 5,000 req/hr.`
    );
  }
  throw new Error(`${context}: GitHub API returned ${status}. Please try again later.`);
}

export async function getDefaultBranch(owner: string, repo: string): Promise<string> {
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
    headers: getHeaders(),
  });

  if (!res.ok) handleApiError(res.status, `Fetching repo info for ${owner}/${repo}`);

  const data = await res.json() as { default_branch?: string };
  return data.default_branch ?? 'main';
}

export async function getRepoTree(
  owner: string,
  repo: string,
  branch: string
): Promise<GitHubTreeItem[]> {
  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`,
    { headers: getHeaders() }
  );

  if (!res.ok) handleApiError(res.status, `Fetching file tree for ${owner}/${repo}`);

  const data = await res.json() as { tree?: GitHubTreeItem[]; truncated?: boolean };

  if (data.truncated) {
    // Log to stderr (not visible to agent), don't crash
    process.stderr.write(
      `[RepoMuse] Warning: ${owner}/${repo} tree is very large and was truncated by GitHub.\n`
    );
  }

  return data.tree ?? [];
}

export async function getFileContent(
  owner: string,
  repo: string,
  path: string,
  branch: string
): Promise<string> {
  const res = await fetch(
    `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`,
    {
      headers: {
        'User-Agent': 'RepoMuse-MCP/1.0',
        ...(process.env.GITHUB_TOKEN
          ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
          : {}),
      },
    }
  );

  if (!res.ok) {
    throw new Error(
      `Could not fetch "${path}" from ${owner}/${repo}@${branch} (HTTP ${res.status})`
    );
  }

  return res.text();
}
