import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { fetchRepoStructure, fetchRepoFiles, summarizeRepoPatterns } from './tools.js';

// ─── Server definition ────────────────────────────────────────────────────────

const server = new Server(
  { name: 'repomuse', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

// ─── Tool registry ────────────────────────────────────────────────────────────

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'fetch_repo_structure',
      description:
        'Get a filtered, readable file-tree of any public GitHub repository. ' +
        'Call this first to orient yourself before reading specific files. ' +
        'Noise like node_modules, dist, lock files, images, and binaries is automatically excluded.',
      inputSchema: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description:
              'URL of the public GitHub repository. ' +
              'Examples: "https://github.com/expressjs/express", "github.com/fastapi/fastapi"',
          },
        },
        required: ['url'],
        additionalProperties: false,
      },
    },
    {
      name: 'fetch_repo_files',
      description:
        'Read the contents of specific files from any public GitHub repository. ' +
        'Pass targetFiles to read exact paths; omit it to auto-fetch the most relevant source files. ' +
        'Output is framed as inspiration context — not for copying. Token-safe (80k char ceiling).',
      inputSchema: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'URL of the public GitHub repository.',
          },
          targetFiles: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Optional list of file paths to fetch (e.g. ["src/router.ts", "lib/auth.py"]). ' +
              'Partial suffixes work too — "router.ts" will match "src/router.ts". ' +
              'Leave empty to auto-select core files.',
          },
        },
        required: ['url'],
        additionalProperties: false,
      },
    },
    {
      name: 'summarize_repo_patterns',
      description:
        'Fetch the file structure + key entry points of a public GitHub repo and return them ' +
        'wrapped in a structured analysis prompt. The calling agent should then produce a ' +
        'human-readable summary of the architecture, design patterns, and technology choices. ' +
        'Works for JS/TS, Python, Go, Rust, Ruby and more.',
      inputSchema: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'URL of the public GitHub repository.',
          },
        },
        required: ['url'],
        additionalProperties: false,
      },
    },
  ],
}));

// ─── Tool dispatch ────────────────────────────────────────────────────────────

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  const args = request.params.arguments ?? {};

  const url = typeof args.url === 'string' ? args.url.trim() : '';
  if (!url) {
    return {
      content: [{ type: 'text', text: '❌ Missing required argument: url' }],
      isError: true,
    };
  }

  try {
    if (name === 'fetch_repo_structure') {
      const result = await fetchRepoStructure(url);
      return { content: [{ type: 'text', text: result }] };
    }

    if (name === 'fetch_repo_files') {
      const targetFiles = Array.isArray(args.targetFiles) ? args.targetFiles as string[] : undefined;
      const result = await fetchRepoFiles(url, targetFiles);
      return { content: [{ type: 'text', text: result }] };
    }

    if (name === 'summarize_repo_patterns') {
      const result = await summarizeRepoPatterns(url);
      return { content: [{ type: 'text', text: result }] };
    }

    throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: "${name}"`);

  } catch (err: any) {
    // MCP errors bubble up as-is; all others become user-facing text errors
    if (err instanceof McpError) throw err;
    return {
      content: [{ type: 'text', text: `❌ ${err.message ?? 'Unknown error'}` }],
      isError: true,
    };
  }
});

// ─── Entry point ──────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('[RepoMuse] MCP server ready on stdio\n');
}

main().catch((err) => {
  process.stderr.write(`[RepoMuse] Fatal error: ${err.message}\n`);
  process.exit(1);
});
