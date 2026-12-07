import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { makeServer } from './server.mjs';
import { boundedText, callMcp } from './transport.mjs';
import { runWorkflow, writeArticle, kinds } from './workflows.mjs';
import { reviewedSeoArticle, seoInput } from '../assistant/seo-compose.mjs';

const signal = AbortSignal.timeout(60000);
const domains = {
  nss: 'niyayeshseir.ir',
  'jahan-bastan': 'jahanbastan.ir',
  ghestiroo: 'ghestiroo.ir',
};
const config = {
  seedKeywords: ['سفر'],
  openserp: { url: 'https://search.invalid', lang: 'FA', region: 'IR' },
  crawlseo: { siteId: 'current' },
  openseo: { projectId: 'bound' },
  analytics: { url: 'https://analytics.invalid/mcp', propertyId: '42' },
};
const periods = [
  { startDate: '2025-03-01', endDate: '2025-03-31' },
  { startDate: '2025-02-01', endDate: '2025-02-28' },
];
function input(site, kind) {
  const url = 'https://' + domains[site] + '/articles/travel';
  return {
    site,
    kind,
    url,
    brand: 'نمونه',
    pages: [
      { url, title: 'تور نمونه' },
      { url: url + '-two', title: 'تور دوم' },
    ],
    queries: [{ url, term: 'تور', clicks: 2, previousClicks: 4 }],
    searchStatus: 'observed',
    searchPeriod: new Date().toISOString().slice(0, 10),
    periods,
    ga4PropertyId: '42',
    keyEvent: 'booking_success',
    analyticsBearer: 'short-lived',
  };
}
const page =
  'A reference passage in an official travel publication with independently verifiable details.';
const hits = [
  'https://whc.unesco.org/en/travel',
  'https://japan.travel/en/guide',
].map((url, i) => ({
  url,
  title: 'Publisher ' + i,
  type: 'organic',
  rank: i + 1,
  snippet: 'publisher excerpt',
  extracted: { content: page },
}));
async function start(t, server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  return 'http://127.0.0.1:' + server.address().port;
}
test('real HTTP runner checks the token, brand and kind and calls the bound OpenSERP only', async (t) => {
  const seen = [];
  const base = await start(
    t,
    createServer((req, res) => {
      const u = new URL(req.url, 'http://fixture');
      seen.push(u);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ results: hits }));
    }),
  );
  const secret = randomBytes(32).toString('hex');
  const api = await start(
    t,
    makeServer({ nss: { ...config, openserp: { url: base } } }, secret),
  );
  const post = (body, token = secret) =>
    fetch(api + '/run', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  assert.equal((await post(input('nss', 'competitors'), 'bad')).status, 401);
  assert.equal((await post(input('ghestiroo', 'competitors'))).status, 422);
  assert.equal(
    (await post({ ...input('nss', 'competitors'), kind: 'publish' })).status,
    400,
  );
  const setup = await fetch(api + '/configuration', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + secret },
    body: JSON.stringify({ site: 'nss', ga4PropertyId: '42' }),
  });
  assert.equal(setup.status, 200);
  const configured = await setup.json();
  assert.equal(configured.OpenSERP, true);
  assert.equal(Object.keys(configured).length, 7);
  assert.ok(
    Object.values(configured).every((value) => typeof value === 'boolean'),
  );
  const r = await post(input('nss', 'competitors'));
  assert.equal(r.status, 200);
  const o = await r.json();
  assert.equal(o.rows[0].url, hits[0].url);
  assert.equal(o.providers[0].status, 'observed');
  assert.equal(seen[0].pathname, '/google/search');
  assert.equal(seen[0].searchParams.get('region'), 'IR');
});
test('MCP negotiates its own session, reads a matching SSE reply and closes it', async (t) => {
  const calls = [];
  const base = await start(
    t,
    createServer(async (req, res) => {
      assert.equal(req.headers.authorization, 'Bearer private-brand');
      if (req.method === 'DELETE') {
        calls.push('delete');
        res.writeHead(200);
        return res.end();
      }
      const msg = JSON.parse(await boundedText(req));
      calls.push(msg.method);
      if (msg.method === 'initialize') {
        res.writeHead(200, {
          'content-type': 'application/json',
          'mcp-session-id': 'site-session',
        });
        return res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { protocolVersion: '2025-03-26' },
          }),
        );
      }
      assert.equal(req.headers['mcp-session-id'], 'site-session');
      if (!msg.id) {
        res.writeHead(202);
        return res.end();
      }
      assert.deepEqual(msg.params, {
        name: 'get_crawl_issues',
        arguments: { siteId: 'one' },
      });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(
        'data: ' +
          JSON.stringify({ id: 'ignored' }) +
          '\n\ndata: ' +
          JSON.stringify({
            jsonrpc: '2.0',
            id: msg.id,
            result: { content: [{ type: 'text', text: '{"count":7}' }] },
          }) +
          '\n\n',
      );
    }),
  );
  assert.deepEqual(
    await callMcp(
      { url: base, token: 'private-brand' },
      'get_crawl_issues',
      { siteId: 'one' },
      signal,
    ),
    { count: 7 },
  );
  assert.deepEqual(calls, [
    'initialize',
    'notifications/initialized',
    'tools/call',
    'delete',
  ]);
});
test('ten workflows keep each brand, GA property, organic channel and event separate', async () => {
  for (const site of Object.keys(domains)) {
    const calls = [];
    const deps = {
      fetch: async () => Response.json({ results: hits }),
      mcp: async (conn, name, args) => {
        calls.push({ conn, name, args });
        return { source: name, total: 3 };
      },
      squirrel: async (url) => ({
        issues: [
          {
            name: 'Title',
            ruleId: 'core/meta-title',
            checks: [
              {
                status: 'fail',
                message: 'Missing title',
                affectedPages: [url],
              },
            ],
          },
        ],
      }),
      skill: async (kind, data) => ({
        rows: [
          {
            title: kind,
            detail: 'پیشنهاد مبتنی بر داده',
            url: kind === 'outreach' ? data.results[0].url : data.pages[0].url,
            target: kind === 'links' ? data.pages[1].url : '',
          },
        ],
      }),
    };
    for (const kind of kinds) {
      const o = await runWorkflow(input(site, kind), config, signal, deps);
      assert.equal(o.kind, kind);
      assert.ok(o.rows.length);
      assert.ok(
        o.providers.every((p) => p.status === 'observed'),
        JSON.stringify(o.providers),
      );
    }
    const ga = calls.filter((c) => c.name === 'run_report');
    assert.equal(ga.length, 2);
    assert.equal(ga[0].conn.token, 'short-lived');
    assert.equal(ga[0].args.property_id, '42');
    const filters = ga[1].args.dimension_filter.and_group.expressions.map(
      (f) => f.filter.string_filter.value,
    );
    assert.deepEqual(filters, [
      'Organic Search',
      domains[site],
      'booking_success',
    ]);
    assert.equal(
      calls.find((c) => c.name === 'get_backlinks_overview').args.target,
      domains[site],
    );
    assert.ok(!calls.some((c) => c.name === 'find_serp_competitors'));
    const bad = await runWorkflow(
      { ...input(site, 'monthly'), ga4PropertyId: '73' },
      config,
      signal,
      deps,
    );
    assert.ok(bad.providers.some((p) => p.reason === 'PROPERTY_NOT_BOUND'));
    await assert.rejects(
      runWorkflow(
        { ...input(site, 'links'), url: 'https://other.invalid/' },
        config,
        signal,
        deps,
      ),
      /INVALID_PUBLIC_PAGE/,
    );
  }
});
test('missing providers and preview remain distinguishable from measured zero', async () => {
  const scan = await runWorkflow(
    { ...input('nss', 'preflight'), stage: 'draft' },
    {},
    signal,
    {},
  );
  assert.equal(scan.providers[0].reason, 'PREVIEW_UNAVAILABLE');
  assert.deepEqual(scan.rows, []);
  const o = await runWorkflow(input('nss', 'competitors'), {}, signal, {});
  assert.equal(o.providers[0].status, 'not_configured');
  assert.deepEqual(o.rows, []);
});
test('research writer uses extracted evidence, an editable brand page and two independent publishers', async () => {
  const pageUrl = 'https://niyayeshseir.ir/articles/travel';
  const writer = seoInput({
    site: 'nss',
    research: true,
    message: 'راهنمای سفر',
    context: [
      {
        url: pageUrl,
        resourceId: 'target',
        data: { title: 'راهنما', state: 'published' },
      },
    ],
  });
  const args = {
    action: 'compose',
    reply: 'آماده',
    kind: 'guide',
    title: 'راهنمای بازدید',
    slug: 'travel-guide',
    summary: 'شرح راهنمای بازدید برای مسافر',
    body:
      '## راهنمای سفر\n\nبرای اطلاعات بیشتر [راهنما](' +
      pageUrl +
      ') را ببینید. دو منبع رسمی این نکته را تأیید کرده‌اند [1] [2].',
    metaTitle: 'راهنمای سفر',
    metaDescription: 'راهنمای برنامه‌ریزی و بازدید برای مسافر',
    sources: [pageUrl],
    evidence: [
      { id: 1, quote: page.slice(0, 33) },
      { id: 2, quote: page.slice(0, 36) },
    ],
  };
  const deps = {
    fetch: async () => Response.json({ results: hits }),
    skill: async () => structuredClone(args),
  };
  const { pages, value } = await writeArticle(writer, config, signal, deps);
  assert.equal(pages.length, 2);
  const article = reviewedSeoArticle(writer, pages, value);
  assert.equal(article.action, 'compose');
  assert.equal(article.researchSources.length, 2);
  assert.equal(article.kind, 'guide');
  value.evidence[0].quote = 'Unsupported factual assertion';
  assert.equal(reviewedSeoArticle(writer, pages, value).action, 'reply');
  const insufficient = await writeArticle(writer, config, signal, {
    ...deps,
    fetch: async () => Response.json({ results: [hits[0]] }),
  });
  assert.equal(insufficient.value.action, 'reply');
});

test('linked page evidence counts monthly pages while keyword workflows report unavailable queries', async () => {
  const linked = {
    searchQueryStatus: 'unavailable',
    searchPageCount: 12,
    queries: [],
  };
  const run = async (kind) => {
    const output = await runWorkflow(
      { ...input('nss', kind), ...linked },
      {},
      signal,
      {},
    );
    return output.providers.find((p) => p.provider === 'Search Console');
  };
  const monthly = await run('monthly');
  assert.equal(monthly.status, 'observed');
  assert.equal(monthly.count, 12);
  const refresh = await run('refresh');
  assert.equal(refresh.status, 'unavailable');
  assert.equal(refresh.reason, 'SEARCH_QUERIES_UNAVAILABLE');
});

test('private draft rendering escapes HTML and reaches the SEO scanner on loopback', async () => {
  const editorial = {
    title: 'راهنما',
    metaTitle: 'عنوان',
    metaDescription: 'شرح نمونه',
    body: '## بخش اول\nمتن <script>x</script>',
  };
  let rendered;
  const report = await runWorkflow(
    { ...input('nss', 'preflight'), stage: 'draft', editorial },
    config,
    signal,
    {
      squirrel: async (url, cap, c, rules) => {
        assert.equal(new URL(url).hostname, '127.0.0.1');
        assert.equal(cap, 1);
        assert.equal(rules, 'core,content,images,links');
        rendered = await (await fetch(url, { signal: c })).text();
        return { score: 85, issues: [] };
      },
    },
  );
  assert.match(rendered, /<h2>بخش اول<\/h2>/);
  assert.ok(rendered.includes('&lt;script&gt;'));
  assert.equal(report.rows[0].data.stage, 'draft_render');
});

test('a blocked scan with zero issues and a stale completed crawl do not pass QA', async () => {
  const deps = {
    squirrel: async () => ({ status: 'blocked', issues: [] }),
    mcp: async () =>
      'Crawl id (COMPLETED, finished 2020-01-01 12:00, health 10/100)',
  };
  const r = await runWorkflow(input('nss', 'technical'), config, signal, deps);
  assert.deepEqual(
    r.providers.map((p) => p.reason),
    ['STALE_CRAWL', 'SCAN_INCOMPLETE', 'NO_READABLE_HTML'],
  );
});

test('refresh identifies a measured page decline independently of missing search terms', async () => {
  const page = 'https://niyayeshseir.ir/tours';
  const base = input('nss', 'refresh');
  const record = (clicks) => ({ keys: [page], clicks, impressions: 20 });
  const result = await runWorkflow(
    {
      ...base,
      searchQueryStatus: 'unavailable',
      searchPages: [record(3)],
      previousSearchPages: [record(8)],
    },
    {},
    signal,
    {
      fetch: async () =>
        new Response(
          '<html><head><title>Tour</title></head><body><h1>Tour</h1></body></html>',
          { headers: { 'content-type': 'text/html' } },
        ),
    },
  );
  assert.ok(
    result.rows.some(
      (r) =>
        r.url === page && r.data?.previousClicks === 8 && r.data.clicks === 3,
    ),
  );
  assert.ok(result.rows.some((r) => r.data?.engine === 'LinkeDOM'));
});

test('public HTML reader rejects a redirect outside the selected brand', async () => {
  const visited = [];
  const result = await runWorkflow(
    { ...input('nss', 'monitor'), pages: [] },
    {},
    signal,
    {
      fetch: async (url) => {
        visited.push(url);
        return new Response(null, {
          status: 308,
          headers: { location: 'https://example.org/private' },
        });
      },
    },
  );
  assert.equal(visited.length, 1);
  assert.ok(result.providers.some((p) => p.reason === 'NO_READABLE_HTML'));
});

test('evidence-only links do not invoke the model', async () => {
  let calls = 0;
  const result = await runWorkflow(
    { ...input('nss', 'links'), evidenceOnly: true },
    {},
    signal,
    {
      skill: async () => {
        calls++;
        throw new Error('unexpected model call');
      },
      squirrel: async () => ({ status: 'completed', issues: [], score: 90 }),
      fetch: async () =>
        new Response(
          '<html><title>Tour</title><a href="/tours">Tours</a></html>',
          { headers: { 'content-type': 'text/html' } },
        ),
    },
  );
  assert.equal(calls, 0);
  assert.ok(result.rows.some((r) => r.data?.internalLinkCount === 1));
});
