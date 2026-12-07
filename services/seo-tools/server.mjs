import { rubiPlaybookEndpoint } from './local-tools.mjs';
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { boundedText } from './transport.mjs';
import { runWorkflow, writeArticle, kinds } from './workflows.mjs';
import { seoInput, reviewedSeoArticle } from '../assistant/seo-compose.mjs';

const sites = ['jahan-bastan', 'nss', 'ghestiroo'];
async function configuration(cfg, property) {
  const has = (value) =>
    typeof value === 'string' && value.trim() && !value.startsWith('REPLACE');
  const endpoint = (c) =>
    Boolean(
      c?.url &&
      URL.canParse(c.url) &&
      !new URL(c.url).hostname.endsWith('.invalid'),
    );
  const asset = async (file) =>
    Boolean(process.env.SEO_TOOL_ASSETS) &&
    access(path.join(process.env.SEO_TOOL_ASSETS, file)).then(
      () => true,
      () => false,
    );
  const model = Boolean(
    rubiPlaybookEndpoint() || process.env.ANTHROPIC_API_KEY,
  );
  return {
    CrawlSEO: Boolean(
      endpoint(cfg.crawlseo) &&
      has(cfg.crawlseo.siteId) &&
      has(cfg.crawlseo.token),
    ),
    OpenSERP: endpoint(cfg.openserp),
    OpenSEO: Boolean(
      endpoint(cfg.openseo) &&
      has(cfg.openseo.projectId) &&
      has(cfg.openseo.token),
    ),
    'SEO Machine':
      model && (await asset('seomachine/.claude/commands/write.md')),
    SquirrelScan: await asset(
      process.platform === 'win32' ? 'squirrel.exe' : 'squirrel',
    ),
    BeyondSEO:
      model &&
      (await asset('beyondseo/playbooks/backlink-system/digital-pr-system.md')),
    'Google Analytics MCP': Boolean(
      endpoint(cfg.analytics) &&
      /^\d+$/.test(String(property)) &&
      String(cfg.analytics.propertyId) === String(property),
    ),
  };
}
export function makeServer(bindings, token) {
  if (typeof token !== 'string' || token.length < 32)
    throw new Error('SEO_TOOLS_TOKEN_INVALID');
  const secret = Buffer.from('Bearer ' + token);
  return createServer(async (req, res) => {
    const send = (code, body) => {
      res.writeHead(code, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && req.url === '/health')
      return send(200, { ok: true });
    const supplied = Buffer.from(req.headers.authorization || '');
    if (supplied.length !== secret.length || !timingSafeEqual(secret, supplied))
      return send(401, { error: 'UNAUTHORIZED' });
    if (
      req.method !== 'POST' ||
      !['/run', '/run-evidence', '/compose', '/configuration'].includes(req.url)
    )
      return send(404, { error: 'NOT_FOUND' });
    const disconnect = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) disconnect.abort();
    });
    const signal = AbortSignal.any([
      disconnect.signal,
      AbortSignal.timeout(176000),
    ]);
    try {
      const body = JSON.parse(await boundedText(req, 256 * 1024));
      if (!sites.includes(body.site) || !Object.hasOwn(bindings, body.site))
        return send(422, { error: 'SITE_NOT_BOUND' });
      const cfg = bindings[body.site];
      if (req.url === '/configuration')
        return send(200, await configuration(cfg, body.ga4PropertyId));
      if (req.url === '/compose') {
        const input = seoInput(body);
        const { pages, value } = await writeArticle(input, cfg, signal);
        return send(200, {
          ...reviewedSeoArticle(input, pages, value),
          ...(value.modelUsage ? { modelUsage: value.modelUsage } : {}),
        });
      }
      if (!kinds.includes(body.kind))
        return send(400, { error: 'INVALID_WORKFLOW' });
      if (
        req.url === '/run-evidence' &&
        !['keywords', 'links', 'outreach'].includes(body.kind)
      )
        return send(400, { error: 'INVALID_EVIDENCE_WORKFLOW' });
      return send(
        200,
        await runWorkflow(
          { ...body, evidenceOnly: req.url === '/run-evidence' },
          cfg,
          signal,
        ),
      );
    } catch (error) {
      const status =
        error instanceof SyntaxError
          ? 400
          : error.message === 'RESPONSE_TOO_LARGE'
            ? 413
            : 502;
      if (!res.destroyed)
        send(status, {
          error: status === 400 ? 'INVALID_JSON' : 'SEO_PROVIDER_UNAVAILABLE',
        });
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const cfg = JSON.parse(
    await readFile(process.env.SEO_TOOLS_CONFIG_FILE, 'utf8'),
  );
  makeServer(cfg, process.env.SEO_TOOLS_TOKEN).listen(
    Number(process.env.PORT || 4311),
    process.env.HOST || '127.0.0.1',
  );
}
