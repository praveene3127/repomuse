import { parseGitHubUrl, getDefaultBranch, getRepoTree, getFileContent, GitHubTreeItem } from './github.js';
import { createFilter } from './filter.js';

// ─── Token budget constants ──────────────────────────────────────────────────
const MAX_STRUCTURE_FILES  = 500;
const MAX_AUTO_FILES       = 10;       // smart-picked core source files
const MAX_EXPLICIT_FILES   = 15;
const TOTAL_CHARS_LIMIT    = 80_000;   // ~20k tokens
const PER_FILE_CHARS_LIMIT = 25_000;

// ─── Source code extensions (real code, not config) ──────────────────────────
const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.pyx',
  '.go',
  '.rs',
  '.java', '.kt', '.kts', '.scala',
  '.rb', '.erb',
  '.cs', '.fs',
  '.c', '.cpp', '.cc', '.h', '.hpp',
  '.swift',
  '.lua',
  '.ex', '.exs',
  '.clj', '.cljs',
  '.zig',
  '.dart',
  '.vue', '.svelte',
  '.php',
]);

// ─── Smart file scoring ─────────────────────────────────────────────────────
/** Score a file path by how likely it is to be important source code.
 *  Higher = more important. Used for auto-selecting files when no targets given. */
function scoreFile(path: string): number {
  const lower = path.toLowerCase();
  const parts = lower.split('/');
  const filename = parts[parts.length - 1];
  const ext = filename.includes('.') ? '.' + filename.split('.').pop() : '';
  let score = 0;

  // Must be actual source code to get a high score
  if (CODE_EXTENSIONS.has(ext)) {
    score += 50;
  } else {
    // Non-code files (configs, markdown, etc.) get very low priority
    score += 5;
  }

  // Boost files in core source directories
  const coreDirs = ['src', 'lib', 'core', 'pkg', 'internal', 'app', 'server', 'api', 'routes', 'middleware', 'services', 'models', 'controllers', 'handlers', 'utils', 'helpers'];
  if (parts.some(p => coreDirs.includes(p))) {
    score += 30;
  }

  // Boost entry point filenames heavily
  const entryNames = ['index', 'main', 'app', 'server', 'mod', 'lib', 'router', 'routes', 'middleware', 'handler', 'controller', 'service', 'model', 'schema', 'config', 'database', 'db'];
  const baseName = filename.replace(/\.[^.]+$/, '');
  if (entryNames.includes(baseName)) {
    score += 25;
  }

  // Top-level source files are more important than deeply nested ones
  const depth = parts.length;
  if (depth === 1) score += 15;
  else if (depth === 2) score += 12;
  else if (depth === 3) score += 8;
  else score += Math.max(0, 5 - depth);

  // Penalize example/sample/demo files
  if (parts.some(p => ['examples', 'example', 'samples', 'sample', 'demo', 'demos', 'docs', 'documentation', 'scripts', 'bin'].includes(p))) {
    score -= 30;
  }

  // Penalize very generic config files
  if (['.json', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.env'].includes(ext) && !entryNames.includes(baseName)) {
    score -= 20;
  }

  return score;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function resolveBranch(owner: string, repo: string, urlBranch?: string): Promise<string> {
  return urlBranch ?? await getDefaultBranch(owner, repo);
}

function renderTree(paths: string[]): string {
  const sorted = [...paths].sort();
  const lines: string[] = [];
  let prevParts: string[] = [];

  for (const p of sorted) {
    const parts = p.split('/');
    const depth = parts.length - 1;

    let common = 0;
    while (common < prevParts.length && common < depth && prevParts[common] === parts[common]) {
      common++;
    }

    for (let i = common; i < depth; i++) {
      lines.push('  '.repeat(i) + `📁 ${parts[i]}/`);
    }
    lines.push('  '.repeat(depth) + `📄 ${parts[parts.length - 1]}`);
    prevParts = parts.slice(0, depth);
  }

  return lines.join('\n');
}

function filterTree(tree: GitHubTreeItem[], extra: string[] = []): string[] {
  const filter = createFilter(extra);
  return tree
    .filter(item => item.type === 'blob')
    .map(item => item.path)
    .filter(path => !filter.ignores(path));
}

/** Pick the N most important source files from a list by score */
function smartPickFiles(allPaths: string[], count: number): string[] {
  return [...allPaths]
    .map(path => ({ path, score: scoreFile(path) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map(x => x.path);
}

// ─── Tool 1: fetch_repo_structure ─────────────────────────────────────────────

export async function fetchRepoStructure(url: string): Promise<string> {
  const info = parseGitHubUrl(url);
  if (!info) {
    throw new Error(`Invalid GitHub URL: "${url}". Expected: https://github.com/owner/repo`);
  }

  const branch = await resolveBranch(info.owner, info.repo, info.branch);
  const tree   = await getRepoTree(info.owner, info.repo, branch);

  let paths = filterTree(tree);
  const totalFiles = paths.length;

  if (paths.length > MAX_STRUCTURE_FILES) {
    paths = paths.slice(0, MAX_STRUCTURE_FILES);
  }

  const truncNote = totalFiles > MAX_STRUCTURE_FILES
    ? `\n⚠️  Showing ${MAX_STRUCTURE_FILES} of ${totalFiles} files. Use fetch_repo_files with targetFiles to read specific paths.\n`
    : '';

  return [
    `📦 Repository: ${info.owner}/${info.repo}  (branch: ${branch})`,
    `📊 ${paths.length} source files${totalFiles > MAX_STRUCTURE_FILES ? ` (${totalFiles} total)` : ''}`,
    truncNote,
    '─'.repeat(60),
    renderTree(paths),
    '─'.repeat(60),
    '',
    '💡 Next steps:',
    '  • fetch_repo_files — read the actual source code of specific files',
    '  • summarize_repo_patterns — auto-detect and read the key source files + architecture overview',
  ].join('\n');
}

// ─── Tool 2: fetch_repo_files ─────────────────────────────────────────────────

export async function fetchRepoFiles(url: string, targetFiles?: string[]): Promise<string> {
  const info = parseGitHubUrl(url);
  if (!info) {
    throw new Error(`Invalid GitHub URL: "${url}". Expected: https://github.com/owner/repo`);
  }

  const branch = await resolveBranch(info.owner, info.repo, info.branch);
  const tree   = await getRepoTree(info.owner, info.repo, branch);

  const filter = createFilter();
  const allCandidates = tree
    .filter(item => item.type === 'blob')
    .filter(item => !filter.ignores(item.path));

  const hasExplicit = targetFiles && targetFiles.length > 0;
  let filePaths: string[];

  if (hasExplicit) {
    // Match by exact path OR suffix — "router.ts" matches "src/router.ts"
    filePaths = allCandidates
      .filter(item =>
        targetFiles!.some(t => {
          const tNorm = t.replace(/^\/+/, '');
          return item.path === tNorm || item.path.endsWith(`/${tNorm}`);
        })
      )
      .map(item => item.path);

    if (filePaths.length === 0) {
      return [
        `⚠️  None of the requested files were found in ${info.owner}/${info.repo}.`,
        `Requested: ${targetFiles!.join(', ')}`,
        ``,
        `💡 Call fetch_repo_structure first to see available file paths.`,
      ].join('\n');
    }
    filePaths = filePaths.slice(0, MAX_EXPLICIT_FILES);
  } else {
    // SMART AUTO-SELECT: pick the most important source code files by score
    filePaths = smartPickFiles(
      allCandidates.map(item => item.path),
      MAX_AUTO_FILES
    );
  }

  const parts: string[] = [
    `📦 ${info.owner}/${info.repo}  (branch: ${branch})`,
    `📁 Fetching ${filePaths.length} file(s) — actual source code for reference`,
    '─'.repeat(60),
  ];

  let totalChars = 0;
  let truncatedEarly = false;

  for (const filePath of filePaths) {
    try {
      let content = await getFileContent(info.owner, info.repo, filePath, branch);

      if (content.length > PER_FILE_CHARS_LIMIT) {
        content = content.slice(0, PER_FILE_CHARS_LIMIT) +
          '\n\n... [file truncated — too large]';
      }

      parts.push('', `━━━ FILE: ${filePath} ━━━`, '', content, '', `━━━ END: ${filePath} ━━━`);
      totalChars += content.length;

      if (totalChars > TOTAL_CHARS_LIMIT) {
        truncatedEarly = true;
        break;
      }
    } catch (err: any) {
      parts.push(`⚠️  Could not fetch ${filePath}: ${err.message}`);
    }
  }

  if (truncatedEarly) {
    parts.push('', '⚠️  Output stopped early to stay within token budget. Fetch fewer or more specific files.');
  }

  parts.push('', '─'.repeat(60));
  parts.push('💡 Use the code above as design inspiration. Understand the patterns and architecture — adapt, don\'t copy.');
  return parts.join('\n');
}

// ─── Tool 3: summarize_repo_patterns ──────────────────────────────────────────

export async function summarizeRepoPatterns(url: string): Promise<string> {
  const info = parseGitHubUrl(url);
  if (!info) {
    throw new Error(`Invalid GitHub URL: "${url}". Expected: https://github.com/owner/repo`);
  }

  const branch = await resolveBranch(info.owner, info.repo, info.branch);
  const tree   = await getRepoTree(info.owner, info.repo, branch);

  const allPaths = filterTree(tree);

  // ── Step 1: Fetch README for project context ──────────────────────────────
  let readmeContent = '';
  const readmeFile = tree.find(item => item.path.toLowerCase() === 'readme.md');
  if (readmeFile) {
    try {
      let content = await getFileContent(info.owner, info.repo, readmeFile.path, branch);
      if (content.length > 10_000) {
        content = content.slice(0, 10_000) + '\n... [truncated]';
      }
      readmeContent = content;
    } catch {}
  }

  // ── Step 2: Fetch manifest for dependency/tech stack context ──────────────
  const MANIFESTS = ['package.json', 'pyproject.toml', 'setup.py', 'cargo.toml', 'go.mod', 'gemfile', 'build.gradle', 'pom.xml'];
  let manifestContent = '';
  for (const manifest of MANIFESTS) {
    const match = tree.find(item => item.path.toLowerCase() === manifest);
    if (match) {
      try {
        let content = await getFileContent(info.owner, info.repo, match.path, branch);
        if (content.length > 8_000) {
          content = content.slice(0, 8_000) + '\n... [truncated]';
        }
        manifestContent += `\n━━━ ${match.path} ━━━\n${content}\n━━━ END ${match.path} ━━━\n`;
      } catch {}
      break; // only need one manifest
    }
  }

  // ── Step 3: SMART PICK the most important source code files ───────────────
  const topCodeFiles = smartPickFiles(allPaths, 8);
  let sourceContent = '';
  let sourceChars = 0;

  for (const filePath of topCodeFiles) {
    try {
      let content = await getFileContent(info.owner, info.repo, filePath, branch);
      if (content.length > PER_FILE_CHARS_LIMIT) {
        content = content.slice(0, PER_FILE_CHARS_LIMIT) + '\n... [truncated]';
      }
      sourceContent += `\n━━━ ${filePath} ━━━\n${content}\n━━━ END ${filePath} ━━━\n`;
      sourceChars += content.length;

      if (sourceChars > 50_000) break; // keep summarize leaner than fetch
    } catch {}
  }

  // ── Step 4: Build the structured output ───────────────────────────────────
  const structureSlice = allPaths.slice(0, 300).join('\n');
  const moreNote = allPaths.length > 300 ? `\n... and ${allPaths.length - 300} more files` : '';

  return [
    `# RepoMuse — Architecture & Pattern Analysis`,
    ``,
    `You are analyzing **${info.owner}/${info.repo}** as a reference for inspiration.`,
    `Below is the directory structure, project manifest, and the most important source code files.`,
    ``,
    `Your task:`,
    `1. **What kind of project is this?** (library, CLI, web server, framework, etc.)`,
    `2. **How is the code organized?** (module boundaries, folder structure rationale)`,
    `3. **What design patterns are used?** (middleware, plugins, DI, event-driven, etc.)`,
    `4. **What is the tech stack?** (frameworks, runtime, key dependencies)`,
    `5. **How does execution flow?** (entry points → routing → handlers → response)`,
    ``,
    `⚠️  Explain the IDEAS and PATTERNS. Do not reproduce code verbatim.`,
    ``,
    `---`,
    ``,
    `## Repository: ${info.owner}/${info.repo} (branch: ${branch})`,
    ``,
    `### Directory Structure (${allPaths.length} source files)`,
    ``,
    structureSlice + moreNote,
    ``,
    readmeContent ? `### Project README\n\n${readmeContent}\n` : '',
    manifestContent ? `### Project Manifest\n${manifestContent}\n` : '',
    `### Key Source Code`,
    ``,
    `These are the most architecturally significant source files, auto-detected by importance:`,
    ``,
    sourceContent || '_Could not detect key source files. Try fetch_repo_files with specific paths._',
  ].join('\n');
}
