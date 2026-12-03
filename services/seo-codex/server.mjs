import { contextTool, draftTool } from './editorial-tools.mjs';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const origin = 'https://avinaofficial.ir';
const issuer = origin + '/seo-connect';
const client = 'avina-codex';
const scope = 'seo.read seo.draft';
const brands = {
  'jahan-bastan': 'جهان باستان',
  ghestiroo: 'قسطی‌رو',
  nss: 'نیایش سیر',
};
const hash = (value) => createHash('sha256').update(value).digest('base64url');
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const challenge = /^[A-Za-z0-9_-]{43}$/;
const escape = (s) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
function reject(status, error) {
  throw Object.assign(new Error(error), { status });
}
function callback(uri) {
  const u = new URL(uri);
  return (
    u.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) &&
    u.port &&
    /^\/callback(?:\/[A-Za-z0-9_-]{1,128})?$/.test(u.pathname) &&
    !u.username &&
    !u.password &&
    !u.search &&
    !u.hash
  );
}
async function body(req, limit = 32768) {
  let size = 0;
  const chunks = [];
  for await (const part of req) {
    size += part.length;
    if (size > limit) reject(413, 'request_too_large');
    chunks.push(part);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export function gateway(fetcher = fetch) {
  // All grants are short-lived. A restart revokes them, including their upstream sessions.
  const entries = new Map();
  function store(type, value, seconds) {
    if (entries.size >= 4096) reject(503, 'temporarily_unavailable');
    const key = randomBytes(32).toString('base64url');
    entries.set(hash(key), { type, value, until: Date.now() + seconds * 1000 });
    return key;
  }
  function lookup(type, key, consume = false) {
    const id = hash(key ?? '');
    const entry = entries.get(id);
    if (!entry || entry.type !== type || entry.until <= Date.now()) return null;
    if (consume) entries.delete(id);
    return entry.value;
  }
  const timer = setInterval(() => {
    for (const [id, e] of entries)
      if (e.until <= Date.now()) entries.delete(id);
  }, 30000);
  timer.unref();
  async function api(site, path, cookie, command) {
    const url =
      origin + '/api/v1/integrations/v1/seo/' + (site ? site + '/' : '') + path;
    const r = await fetcher(url, {
      method: command ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        cookie,
        'content-type': 'application/json',
        'x-rubi-seo': '1',
      },
      body: command ? JSON.stringify(command) : undefined,
    });
    if (!r.ok)
      reject(
        [400, 401, 403, 409, 413, 429].includes(r.status) ? r.status : 502,
        'upstream_rejected',
      );
    const data = await r.json();
    return data.data ?? data;
  }
  async function membership(site, cookie) {
    const sites = (await api('', 'sites', cookie)).sites;
    const current = sites?.find((s) => s.site === site);
    if (
      !current?.capabilities.includes('read') ||
      !current.capabilities.includes('draft')
    )
      reject(403, 'insufficient_scope');
    return current;
  }
  const server = createServer(async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader(
      'content-security-policy',
      "default-src 'none'; form-action 'self' http://127.0.0.1:* http://localhost:* http://[::1]:*; frame-ancestors 'none'; base-uri 'none'",
    );
    function json(status, data) {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    }
    function html(content) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>اتصال Codex به آوینا</title><main>' +
          content +
          '</main></html>',
      );
    }
    try {
      const u = new URL(req.url, origin),
        p = u.pathname,
        q = u.searchParams;
      const match = p.match(
        /^\/(?:\.well-known\/oauth-protected-resource\/)?seo-connect\/mcp\/(jahan-bastan|nss|ghestiroo)$/,
      );
      const site = match?.[1],
        resource = site ? issuer + '/mcp/' + site : null;
      if (
        p.startsWith('/.well-known/oauth-protected-resource/') &&
        site &&
        req.method === 'GET'
      )
        return json(200, {
          resource,
          authorization_servers: [issuer],
          scopes_supported: scope.split(' '),
          bearer_methods_supported: ['header'],
        });
      if (
        p === '/.well-known/oauth-authorization-server/seo-connect' &&
        req.method === 'GET'
      )
        return json(200, {
          issuer,
          authorization_endpoint: issuer + '/authorize',
          token_endpoint: issuer + '/token',
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code'],
          code_challenge_methods_supported: ['S256'],
          scopes_supported: scope.split(' '),
          token_endpoint_auth_methods_supported: ['none'],
          authorization_response_iss_parameter_supported: true,
        });
      const cookie = (req.headers.cookie ?? '')
        .split(';')
        .map((s) => s.trim())
        .find((s) => s.startsWith('nora_access='));
      if (p === '/seo-connect/authorize' && req.method === 'GET') {
        const brand = Object.keys(brands).find(
          (s) => q.get('resource') === issuer + '/mcp/' + s,
        );
        if (
          !brand ||
          q.get('client_id') !== client ||
          q.get('response_type') !== 'code' ||
          q.get('code_challenge_method') !== 'S256' ||
          !challenge.test(q.get('code_challenge') ?? '') ||
          !callback(q.get('redirect_uri')) ||
          !q.get('state') ||
          (q.get('scope') ?? scope).split(' ').sort().join(' ') !==
            scope.split(' ').sort().join(' ')
        )
          reject(400, 'invalid_request');
        if (!cookie)
          return html(
            '<h1>ورود به آوینا</h1><p>در آوینا وارد شوید، سپس به این صفحه برگردید و آن را تازه کنید.</p><a href="/login" target="_blank" rel="noopener">ورود به آوینا</a>',
          );
        await membership(brand, cookie);
        const csrf = store(
          'consent',
          {
            session: hash(cookie),
            site: brand,
            uri: q.get('redirect_uri'),
            challenge: q.get('code_challenge'),
            state: q.get('state'),
          },
          300,
        );
        return html(
          '<h1>اتصال Codex به ' +
            brands[brand] +
            '</h1><p>با حساب فعلی آوینا، Codex می‌تواند اطلاعات عمومی این برند را بخواند، متن و منابع مقاله را برای بازبینی ذخیره کند و نتیجهٔ درخواست‌های همین اتصال را بخواند. این مجوز ۳۰ دقیقه اعتبار دارد. انتشار در پنل آوینا تأیید می‌شود.</p><form method="post" action="/seo-connect/consent"><input type="hidden" name="csrf" value="' +
            escape(csrf) +
            '"><button name="choice" value="allow">اجازهٔ اتصال</button> <button name="choice" value="deny">انصراف</button></form>',
        );
      }
      if (p === '/seo-connect/consent' && req.method === 'POST') {
        if (req.headers.origin !== origin || !cookie)
          reject(403, 'access_denied');
        const form = new URLSearchParams(await body(req)),
          grant = lookup('consent', form.get('csrf'), true);
        if (!grant || grant.session !== hash(cookie))
          reject(403, 'access_denied');
        const redirect = new URL(grant.uri);
        redirect.searchParams.set('state', grant.state);
        redirect.searchParams.set('iss', issuer);
        if (form.get('choice') === 'allow') {
          await membership(grant.site, cookie);
          redirect.searchParams.set(
            'code',
            store('code', { ...grant, cookie }, 60),
          );
        } else redirect.searchParams.set('error', 'access_denied');
        res.writeHead(303, { location: redirect.href });
        return res.end();
      }
      if (p === '/seo-connect/token' && req.method === 'POST') {
        const f = new URLSearchParams(await body(req)),
          g = lookup('code', f.get('code'), true),
          v = f.get('code_verifier') ?? '';
        if (
          !g ||
          f.get('client_id') !== client ||
          f.get('grant_type') !== 'authorization_code' ||
          g.uri !== f.get('redirect_uri') ||
          (f.has('resource') &&
            f.get('resource') !== issuer + '/mcp/' + g.site) ||
          !/^[A-Za-z0-9._~-]{43,128}$/.test(v) ||
          hash(v) !== g.challenge
        )
          reject(400, 'invalid_grant');
        return json(200, {
          access_token: store(
            'access',
            { site: g.site, cookie: g.cookie, jobs: new Set() },
            1800,
          ),
          token_type: 'Bearer',
          scope,
          expires_in: 1800,
        });
      }
      if (!resource || p !== '/seo-connect/mcp/' + site)
        reject(404, 'not_found');
      const g = lookup(
        'access',
        /^Bearer ([A-Za-z0-9_-]+)$/i.exec(req.headers.authorization ?? '')?.[1],
      );
      res.setHeader(
        'WWW-Authenticate',
        'Bearer resource_metadata="' +
          origin +
          '/.well-known/oauth-protected-resource/seo-connect/mcp/' +
          site +
          '"',
      );
      if (!g || g.site !== site) reject(401, 'invalid_token');
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST');
        return json(405, { error: 'method_not_allowed' });
      }
      if (req.headers.origin && req.headers.origin !== origin)
        reject(403, 'access_denied');
      await membership(site, g.cookie);
      const b = JSON.parse(await body(req, 256 * 1024));
      if (!b || b.jsonrpc !== '2.0' || typeof b.method !== 'string')
        reject(400, 'invalid_request');
      const rpc = (result) => json(200, { jsonrpc: '2.0', id: b.id, result });
      const fail = (message) =>
        json(200, {
          jsonrpc: '2.0',
          id: b.id,
          error: { code: -32602, message },
        });
      if (b.id === undefined) {
        res.writeHead(202);
        return res.end();
      }
      if (b.method === 'initialize')
        return rpc({
          protocolVersion: ['2025-11-25', '2025-06-18', '2025-03-26'].includes(
            b.params?.protocolVersion,
          )
            ? b.params.protocolVersion
            : '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'avina-seo', version: '1.0.0' },
        });
      if (b.method === 'ping') return rpc({});
      if (b.method === 'tools/list')
        return rpc({
          tools: [
            contextTool,
            draftTool,
            {
              name: 'seo_compose',
              description:
                'Use only when the user explicitly delegates writing to the Rubi model. For ordinary Codex writing requests, research in Codex with seo_site_context and save using seo_save_draft.',
              inputSchema: {
                type: 'object',
                additionalProperties: false,
                properties: {
                  message: { type: 'string' },
                  requestId: { type: 'string', format: 'uuid' },
                },
                required: ['message', 'requestId'],
              },
            },
            {
              name: 'seo_job_status',
              description: 'خواندن نتیجهٔ پیش‌نویس همین اتصال',
              inputSchema: {
                type: 'object',
                additionalProperties: false,
                properties: { id: { type: 'string', format: 'uuid' } },
                required: ['id'],
              },
            },
          ],
        });
      if (b.method !== 'tools/call') return fail('Unknown method');
      const args = b.params?.arguments ?? {};
      let result;
      if (b.params?.name === contextTool.name) {
        const offset = args.offset ?? 0;
        if (!Number.isSafeInteger(offset) || offset < 0)
          return fail('Invalid offset');
        result = await api(
          site,
          'editorial-context?offset=' + offset,
          g.cookie,
        );
      } else if (b.params?.name === draftTool.name) {
        if (g.jobs.size >= 100) reject(429, 'grant_limit');
        result = await api(site, 'editorial-drafts', g.cookie, {
          article: args,
        });
        if (!uuid.test(result.id)) reject(502, 'upstream_rejected');
        g.jobs.add(result.id);
      } else if (
        b.params?.name === 'seo_compose' &&
        uuid.test(args.requestId) &&
        typeof args.message === 'string' &&
        args.message.trim() &&
        args.message.length <= 4000
      ) {
        if (g.jobs.size >= 100) reject(429, 'grant_limit');
        result = await api(site, 'jobs', g.cookie, {
          action: 'compose',
          requestId: args.requestId,
          message: args.message,
        });
        if (!uuid.test(result.id)) reject(502, 'upstream_rejected');
        g.jobs.add(result.id);
      } else if (b.params?.name === 'seo_job_status' && g.jobs.has(args.id)) {
        const reply = await api(site, 'mcp', g.cookie, {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'seo_job_status', arguments: { id: args.id } },
        });
        if (!reply.result) return fail('Job unavailable');
        return rpc(reply.result);
      } else return fail('Tool or arguments unavailable to this grant');
      return rpc({ content: [{ type: 'text', text: JSON.stringify(result) }] });
    } catch (e) {
      if (!res.headersSent)
        json(e.status ?? 400, {
          error: e.status ? e.message : 'invalid_request',
        });
      else res.end();
    }
  });
  server.on('close', () => clearInterval(timer));
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  gateway().listen(19437, '127.0.0.1');
