import {
  playbookPolicy,
  matchesPlaybookSchema,
} from '../assistant/seo-playbook.mjs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { boundedText } from './transport.mjs';

const skills = {
  compose: [
    'seomachine/.claude/commands/write.md',
    'seomachine/.claude/agents/internal-linker.md',
  ],
  revise: [
    'seomachine/.claude/commands/rewrite.md',
    'seomachine/.claude/agents/internal-linker.md',
  ],
  calendar: ['seomachine/.claude/commands/research.md'],
  links: ['seomachine/.claude/agents/internal-linker.md'],
  keywords: ['openseo/.agents/skills/keyword-clustering/SKILL.md'],
  outreach: [
    'beyondseo/playbooks/backlink-system/digital-pr-system.md',
    'beyondseo/playbooks/backlink-system/backlink-outreach-prompts.md',
  ],
};

const maxOutputBytes = 12 * 1024 * 1024;

async function run(
  binary,
  args,
  input,
  env,
  signal,
  { accept = [0], reportFile } = {},
) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'rubi-seo-'));
  try {
    const reportPath = reportFile && path.join(cwd, reportFile);
    const child = spawn(
      binary,
      reportPath ? [...args, '--output', reportPath] : args,
      {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        signal,
        stdio: ['pipe', reportPath ? 'ignore' : 'pipe', 'ignore'],
      },
    );
    let failure;
    child.once('error', (error) => {
      failure = error;
    });
    const closed = new Promise((resolve) => child.once('close', resolve));
    const stdout = boundedText(child.stdout, maxOutputBytes).catch((error) => {
      failure = error;
      child.kill();
      return '';
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
    const [code, output] = await Promise.all([closed, stdout]);
    if (failure) throw failure;
    if (!accept.includes(code)) throw new Error('TOOL_EXIT_' + code);
    // SquirrelScan's file export contains the complete machine-readable report.
    const text = reportPath
      ? await boundedText(createReadStream(reportPath), maxOutputBytes)
      : output;
    return JSON.parse(text);
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
}

function childEnv() {
  return Object.fromEntries(
    [
      'PATH',
      'Path',
      'SystemRoot',
      'TEMP',
      'TMP',
      'HOME',
      'LANG',
      'SSL_CERT_FILE',
      'NODE_EXTRA_CA_CERTS',
    ]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  );
}

export async function squirrel(
  url,
  maxPages,
  signal,
  categories = 'core,crawl,links,content,images,perf',
) {
  const binary = path.join(
    process.env.SEO_TOOL_ASSETS,
    process.platform === 'win32' ? 'squirrel.exe' : 'squirrel',
  );
  return run(
    binary,
    [
      'audit',
      url,
      '--no-external-links',
      '--max-pages',
      String(maxPages),
      '--rule-include',
      categories,
      '--format',
      'json',
    ],
    '',
    { ...childEnv(), NO_TELEMETRY: '1', NO_COLOR: '1' },
    signal,
    { accept: [0, 1], reportFile: 'audit.json' },
  );
}

// An unpublished page can be checked without disclosing a preview or website credential.
export async function draftScan(
  editorial,
  canonical,
  signal,
  scanner = squirrel,
) {
  const escape = (value) =>
    String(value || '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );
  function inline(line) {
    return escape(line).replace(
      /\[([^\]\n]+)\]\((https:\/\/[^)\s]+)\)/g,
      '<a href="$2">$1</a>',
    );
  }
  const paragraphs = String(editorial.body || '')
    .slice(0, 20000)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      if (!heading) return '<p>' + inline(line) + '</p>';
      const tag = 'h' + heading[1].length;
      return '<' + tag + '>' + inline(heading[2]) + '</' + tag + '>';
    });
  const html =
    '<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"><title>' +
    escape(editorial.metaTitle || editorial.title) +
    '</title><meta name="description" content="' +
    escape(editorial.metaDescription) +
    '"><link rel="canonical" href="' +
    escape(canonical) +
    '"></head><body><main><article><h1>' +
    escape(editorial.title) +
    '</h1>' +
    paragraphs.join('\n') +
    '</article></main></body></html>';
  const server = createServer((req, res) => {
    const ok = req.url === '/';
    res.writeHead(ok ? 200 : 404, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(ok ? html : '');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    return await scanner(
      'http://127.0.0.1:' + server.address().port + '/',
      1,
      signal,
      'core,content,images,links',
    );
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
}

export function rubiPlaybookEndpoint(env = process.env) {
  if (
    !env.SEO_MODEL_BASE_URL ||
    !env.SEO_MODEL_TOKEN ||
    env.SEO_MODEL_TOKEN.length < 32
  )
    return;
  const origin = new URL(env.SEO_MODEL_BASE_URL);
  if (
    origin.username ||
    origin.password ||
    (origin.protocol !== 'https:' &&
      !(
        origin.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(origin.hostname)
      ))
  ) {
    throw new Error('INVALID_SEO_MODEL_ORIGIN');
  }
  return new URL('/internal/seo/compose', origin);
}

export async function skill(kind, data, schema, signal) {
  const endpoint = rubiPlaybookEndpoint();
  if (!endpoint && !process.env.ANTHROPIC_API_KEY)
    throw new Error('NOT_CONFIGURED');
  const instructions = await Promise.all(
    skills[kind].map((file) =>
      readFile(path.join(process.env.SEO_TOOL_ASSETS, file), 'utf8'),
    ),
  );
  if (endpoint) {
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        authorization: 'Bearer ' + process.env.SEO_MODEL_TOKEN,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        mode: 'playbook',
        site: data.site,
        kind,
        instructions,
        evidence: data,
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('RUBI_MODEL_HTTP_' + response.status);
    }
    const result = JSON.parse(await boundedText(response.body, 128 * 1024));
    if (!matchesPlaybookSchema(schema, result.value))
      throw new Error('MODEL_OUTPUT_INVALID');
    return result.value;
  }
  const result = await run(
    'claude',
    [
      '-p',
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(schema),
      '--tools',
      '',
      '--strict-mcp-config',
      '--mcp-config',
      '{"mcpServers":{}}',
      '--no-session-persistence',
      '--system-prompt',
      playbookPolicy,
    ],
    JSON.stringify({ workflow: instructions, evidence: data }),
    {
      ...childEnv(),
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    },
    signal,
  );
  if (result.is_error || !result.structured_output)
    throw new Error('MODEL_OUTPUT_INVALID');
  const modelUsage =
    Number.isFinite(result.total_cost_usd) && result.total_cost_usd >= 0
      ? {
          usd: result.total_cost_usd,
          inputTokens: result.usage?.input_tokens,
          outputTokens: result.usage?.output_tokens,
        }
      : undefined;
  return { ...result.structured_output, ...(modelUsage ? { modelUsage } : {}) };
}
