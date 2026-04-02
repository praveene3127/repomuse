import ignore from 'ignore';

// Files and folders to exclude — focused on keeping only real source code
const DEFAULT_IGNORES = [
  // Version control
  '.git',

  // Dependencies
  'node_modules',
  'bower_components',
  'vendor',
  'venv',
  '.venv',
  'env',
  '.env',

  // Build outputs & caches
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.vuepress',
  '.svelte-kit',
  '.cache',
  '.sass-cache',
  '.parcel-cache',
  'coverage',
  '.nyc_output',
  '__pycache__',
  '*.egg-info',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  '.tox',
  'target',          // Rust build dir

  // IDE/Editor
  '.idea',
  '.vscode',
  '.fleet',
  '*.swp',
  '*.swo',
  '*~',

  // Lock files — noisy, zero inspiration value
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'Cargo.lock',
  'Gemfile.lock',
  'poetry.lock',
  'composer.lock',
  'uv.lock',
  'go.sum',

  // Images, video, audio
  '*.jpg', '*.jpeg', '*.png', '*.gif', '*.ico', '*.bmp', '*.webp', '*.svg',
  '*.mp4', '*.mov', '*.webm', '*.avi', '*.mkv',
  '*.mp3', '*.wav', '*.ogg', '*.flac',

  // Fonts
  '*.ttf', '*.otf', '*.woff', '*.woff2', '*.eot',

  // Archives & Binaries
  '*.zip', '*.tar', '*.gz', '*.rar', '*.7z',
  '*.exe', '*.dll', '*.so', '*.dylib', '*.bin', '*.dat', '*.pyc', '*.pyo',
  '*.class', '*.jar', '*.war',
  '*.o', '*.a', '*.lib',
  '*.wasm',

  // Logs, minified, and source maps
  '*.log',
  '*.min.js',
  '*.min.css',
  '*.map',

  // Generated/noise docs
  'CHANGELOG.md',
  'CHANGELOG',
  'CHANGELOG.rst',
  'LICENSE',
  'LICENSE.md',
  'LICENSE.txt',
  'NOTICE',

  // Test fixtures & snapshots — too noisy for inspiration reading
  '__tests__',
  '__snapshots__',
  'test',
  'tests',
  'fixtures',
  '*.test.ts', '*.spec.ts',
  '*.test.tsx', '*.spec.tsx',
  '*.test.js', '*.spec.js',
  '*.test.jsx', '*.spec.jsx',
  '*.test.py',
  '*_test.go',
  '*_test.rs',
  'conftest.py',

  // Docker and CI (low inspiration value, often project-specific)
  'Dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  '.github',
  '.circleci',
  '.travis.yml',

  // Misc noise
  '.DS_Store',
  'Thumbs.db',
  '.editorconfig',
  '.prettierrc',
  '.prettierrc.*',
  '.eslintrc',
  '.eslintrc.*',
  'eslint.config.*',
  '.prettierignore',
  '.eslintignore',
  '.gitattributes',
  '.npmignore',
  '.npmrc',
  '.nvmrc',
  '.node-version',
  '.python-version',
  '.tool-versions',
];

export function createFilter(additionalIgnores: string[] = []) {
  const ig = ignore().add(DEFAULT_IGNORES).add(additionalIgnores);

  return {
    ignores: (filePath: string): boolean => {
      // `ignore` library requires paths without leading slashes
      const normalized = filePath.replace(/^\/+/, '');
      if (!normalized) return false;
      try {
        return ig.ignores(normalized);
      } catch {
        // If `ignore` throws on unusual paths, don't crash — just include the file
        return false;
      }
    },
  };
}
