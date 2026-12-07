import { inspectPages } from './page-evidence.mjs';
import { editorialReferences } from './editorial-references.mjs';
import { rowsSchema, articleSchema } from '../assistant/seo-playbook.mjs';
import { callMcp, boundedText } from './transport.mjs';
import { skill, squirrel, draftScan } from './local-tools.mjs';

const origins = {
  nss: 'https://niyayeshseir.ir',
  ghestiroo: 'https://ghestiroo.ir',
  'jahan-bastan': 'https://jahanbastan.ir',
};
import { publishers as facts } from '../assistant/seo-research.mjs';
const services = { mcp: callMcp, skill, squirrel, fetch };
const text = (v, max = 600) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';
export function httpsUrl(value, base) {
  try {
    const u = new URL(value, base);
    if (u.protocol === 'https:' && !u.username && !u.password) return u;
  } catch {
    /* untrusted external evidence */
  }
}

function ownPage(site, value) {
  const u = httpsUrl(value);
  if (!u || u.origin !== origins[site] || u.search || u.hash) return;
  if (
    /\/(?:api|account|admin|checkout|reservation|passengers?|booking|payment|select|login|dashboard|preview)(?:\/|$)/i.test(
      decodeURIComponent(u.pathname),
    )
  )
    return;
  return u.href;
}

function endpoint(config) {
  if (!config?.url) throw new Error('NOT_CONFIGURED');
  const url = new URL(config.url);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error('CONFIG_INVALID');
  return url;
}

async function serp(config, query, signal, deps, extract = false) {
  const path = new URL(
    endpoint(config).href.replace(/\/$/, '') + '/google/search',
  );
  for (const [k, v] of Object.entries({
    text: query,
    limit: 8,
    lang: config.lang || 'FA',
    region: config.region || 'IR',
  }))
    path.searchParams.set(k, String(v));
  if (extract) path.searchParams.set('extract', '5');
  const response = await deps.fetch(path, {
    redirect: 'error',
    signal,
    headers: config.token ? { authorization: 'Bearer ' + config.token } : {},
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('PROVIDER_HTTP_' + response.status);
  }
  const data = JSON.parse(await boundedText(response.body, 6 * 1024 * 1024));
  if (
    !Array.isArray(data.results) ||
    data.meta?.engines_failed?.includes('google')
  )
    throw new Error('SERP_UNAVAILABLE');
  return data.results
    .filter((x) => (!x.type || x.type === 'organic') && httpsUrl(x.url))
    .slice(0, 8);
}

function authorizedPublisher(raw) {
  const u = httpsUrl(raw);
  return (
    u &&
    facts.find((host) => u.hostname === host || u.hostname.endsWith('.' + host))
  );
}

// The existing Rubi composer independently validates every quote and inline citation.
export async function writeArticle(input, config, signal, deps = services) {
  if (!origins[input.site]) throw new Error('SITE_UNKNOWN');
  const pages = await editorialReferences(
    input.site,
    input.message,
    signal,
    deps.fetch,
  );
  const hosts = new Set(pages.map((page) => page.publisher));
  for (const group of [
    facts.slice(0, 7),
    facts.slice(7, 13),
    facts.slice(13),
  ]) {
    if (hosts.size >= 2) break;
    const query =
      text(input.message, 180) +
      ' (' +
      group.map((x) => 'site:' + x).join(' OR ') +
      ')';
    const hits = await serp(config.openserp, query, signal, deps, true);
    for (const hit of hits) {
      const publisher = authorizedPublisher(hit.url);
      const final = hit.extracted?.url || hit.extracted?.final_url;
      if (
        !publisher ||
        (final && authorizedPublisher(final) !== publisher) ||
        pages.some((x) => x.url === hit.url)
      )
        continue;
      const passage = text(hit.extracted?.content, 4200);
      if (passage.length < 60 || hit.extracted?.error) continue;
      hosts.add(publisher);
      pages.push({
        id: pages.length + 1,
        publisher,
        url: hit.url,
        title: text(hit.title, 240),
        passage,
        checkedAt: new Date().toISOString(),
      });
    }
    if (hosts.size >= 2) break;
  }
  if (hosts.size < 2) return { pages, value: { action: 'reply' } };
  const value = await deps.skill(
    input.target ? 'revise' : 'compose',
    {
      site: input.site,
      topic: input.message,
      context: input.context,
      target: input.target,
      queries: input.queries,
      pages,
      contract:
        'Cite factual claims inline as [id] in ASCII and return evidence [{id,quote}] with exact excerpts from at least two publishers. Only link to provided brand context URLs in Markdown; put those URLs in sources. Use kind guide only for an nss travel guide.',
    },
    articleSchema,
    signal,
  );
  if (input.target?.resourceId && value.action === 'compose')
    value.targetResourceId = input.target.resourceId;
  return { pages, value };
}

function observation(provider, title, detail, url, data) {
  return {
    provider,
    title: text(title, 240),
    detail: text(detail, 1200),
    url: httpsUrl(url)?.href,
    data,
  };
}

function providerResult(provider, title, value) {
  const content = typeof value === 'string' ? value : JSON.stringify(value);
  return observation(provider, title, content, undefined, {
    response: text(content, 12000),
  });
}

export const kinds = [
  'monitor',
  'keywords',
  'competitors',
  'technical',
  'calendar',
  'preflight',
  'refresh',
  'links',
  'outreach',
  'monthly',
];
export async function runWorkflow(input, config, signal, deps = services) {
  const { site, kind } = input;
  if (!origins[site] || !kinds.includes(kind))
    throw new Error('INVALID_WORKFLOW');
  const origin = origins[site],
    domain = new URL(origin).hostname;
  const siteUrl = ownPage(site, input.url || origin);
  if (!siteUrl) throw new Error('INVALID_PUBLIC_PAGE');
  const rows = [],
    providers = [],
    usage = [];
  const pages = (input.pages || [])
    .filter((p) => ownPage(site, p.url))
    .slice(0, 50);
  const gsc = (
    input.searchQueryStatus === 'unavailable' ? [] : input.queries || []
  )
    .filter((q) => ownPage(site, q.url) && typeof q.term === 'string')
    .slice(0, 50);
  const terms = [
    ...new Set(
      [
        input.topic,
        ...gsc.map((q) => q.term),
        ...(config.seedKeywords || []),
        ...pages.map((p) => p.title),
      ]
        .map((v) => text(v, 120))
        .filter(Boolean),
    ),
  ].slice(0, 4);
  const known = new Set([
    ...pages.map((x) => x.url),
    ...gsc.map((x) => x.url),
    origin,
    siteUrl,
  ]);
  async function collect(provider, action) {
    const at = new Date().toISOString();
    try {
      const result = await action();
      rows.push(...result.slice(0, 35));
      providers.push({
        provider,
        status: 'observed',
        at,
        count: result.length,
      });
    } catch (error) {
      if (signal.aborted) throw error;
      const code = error?.message || '';
      providers.push({
        provider,
        at,
        status: code === 'NOT_CONFIGURED' ? 'not_configured' : 'unavailable',
        reason: /^[A-Z][A-Z0-9_]{0,64}$/.test(code)
          ? code
          : 'UPSTREAM_UNAVAILABLE',
      });
    }
  }
  const mcp = (connection, name, args) =>
    deps.mcp(connection, name, args, signal);
  const byKind = (...allowed) => allowed.includes(kind);
  if (byKind('monitor', 'technical', 'refresh', 'links')) {
    const tools =
      kind === 'monitor'
        ? ['list_crawls', 'get_crawl_issues', 'get_vitals', 'get_opportunities']
        : [kind === 'refresh' ? 'get_opportunities' : 'get_crawl_issues'];
    for (const tool of tools)
      await collect('CrawlSEO', async () => {
        if (!config.crawlseo?.siteId) throw new Error('NOT_CONFIGURED');
        const args = { siteId: config.crawlseo.siteId };
        if (tool !== 'get_opportunities')
          args.limit = tool === 'get_vitals' ? 3 : 20;
        const response = await mcp(config.crawlseo, tool, args);
        const row = providerResult('CrawlSEO', tool, response);
        if (tool === 'get_crawl_issues' && typeof response === 'string') {
          const finished = /finished (\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2})/.exec(
            response,
          )?.[1];
          if (finished) {
            const at = Date.parse(finished.replace(' ', 'T') + ':00Z');
            if (Number.isFinite(at)) {
              row.data.sourceObservedAt = new Date(at).toISOString();
              if (
                Date.now() - at >
                (config.crawlseo.maxAgeDays || 8) * 86400000
              ) {
                rows.push(row);
                throw new Error('STALE_CRAWL');
              }
            }
          }
          if (
            /no (?:completed )?crawls? (?:yet|found|available)/i.test(response)
          )
            throw new Error('NO_COMPLETED_CRAWL');
        }
        return [row];
      });
  }
  if (byKind('keywords', 'refresh', 'monitor', 'monthly')) {
    const current =
      input.searchPeriod &&
      Date.now() - Date.parse(input.searchPeriod) <
        (kind === 'monthly' ? 45 : 17) * 86400000;
    const needsQueries = kind !== 'monthly';
    const missingQueries =
      needsQueries && input.searchQueryStatus === 'unavailable';
    const ok = input.searchStatus === 'observed' && current && !missingQueries;
    providers.push({
      provider: 'Search Console',
      status: ok ? 'observed' : 'unavailable',
      at: new Date().toISOString(),
      ...(ok
        ? {
            count:
              !needsQueries && Number.isInteger(input.searchPageCount)
                ? input.searchPageCount
                : gsc.length,
          }
        : {
            reason: missingQueries
              ? 'SEARCH_QUERIES_UNAVAILABLE'
              : input.searchStatus === 'observed'
                ? 'STALE_SEARCH_PERIOD'
                : 'SEARCH_DATA_UNAVAILABLE',
          }),
    });
  }
  if (byKind('keywords', 'refresh', 'monitor') && gsc.length) {
    const selected =
      kind === 'refresh'
        ? gsc
            .filter(
              (q) => q.previousClicks != null && q.clicks < q.previousClicks,
            )
            .sort(
              (a, b) =>
                b.previousClicks - b.clicks - (a.previousClicks - a.clicks),
            )
        : gsc;
    for (const q of selected.slice(0, 12))
      rows.push(
        observation(
          'Search Console',
          q.term,
          kind === 'refresh'
            ? 'افت کلیک در مقایسه با دورهٔ پیشین'
            : 'صفحهٔ مشاهده‌شده برای این عبارت در سرچ کنسول',
          q.url,
          { ...q, periodEnd: input.searchPeriod },
        ),
      );
  }
  if (
    byKind('monitor', 'refresh') &&
    input.searchStatus === 'observed' &&
    input.searchQueryStatus === 'unavailable' &&
    Date.now() - Date.parse(input.searchPeriod) >= 0 &&
    Date.now() - Date.parse(input.searchPeriod) < 17 * 86400000
  ) {
    const validPage = (p) =>
      p &&
      Array.isArray(p.keys) &&
      ownPage(site, p.keys[0]) &&
      Number.isFinite(p.clicks) &&
      Number.isFinite(p.impressions);
    const previous = new Map(
      (input.previousSearchPages || [])
        .filter(validPage)
        .map((p) => [p.keys[0], p.clicks]),
    );
    const matching = (input.searchPages || [])
      .filter(validPage)
      .map((p) => ({ ...p, previousClicks: previous.get(p.keys[0]) }))
      .filter(
        (p) =>
          kind === 'monitor' ||
          (Number.isFinite(p.previousClicks) && p.clicks < p.previousClicks),
      )
      .sort((a, b) =>
        kind === 'monitor'
          ? b.clicks - a.clicks
          : b.previousClicks - b.clicks - (a.previousClicks - a.clicks),
      );
    for (const p of matching.slice(0, 10))
      rows.push(
        observation(
          'Search Console',
          kind === 'monitor'
            ? 'عملکرد صفحه در جست‌وجوی گوگل'
            : 'صفحهٔ پیشنهادی برای بازنویسی',
          'کلیک: ' +
            p.clicks +
            '، نمایش: ' +
            p.impressions +
            (p.previousClicks != null
              ? '، کلیک دوره قبل: ' + p.previousClicks
              : ''),
          p.keys[0],
          {
            source: 'page performance',
            periodEnd: input.searchPeriod,
            clicks: p.clicks,
            impressions: p.impressions,
            previousClicks: p.previousClicks,
          },
        ),
      );
  }
  const found = [];
  if (byKind('keywords', 'competitors', 'outreach'))
    await collect('OpenSERP', async () => {
      const queries =
        kind === 'outreach'
          ? ['"' + input.brand + '" -site:' + domain]
          : terms.slice(0, 3);
      if (!queries.length) throw new Error('NO_QUERY_EVIDENCE');
      const observations = [];
      for (const query of queries) {
        const results = await serp(
          config.openserp,
          query,
          signal,
          deps,
          kind === 'outreach',
        );
        for (const r of results) {
          known.add(r.url);
          const row = {
            query,
            url: r.url,
            title: text(r.title, 220),
            rank: r.rank ?? r.position?.absolute,
            snippet: text(r.snippet),
            language: config.openserp.lang || 'FA',
            region: config.openserp.region || 'IR',
          };
          if (kind === 'outreach') {
            if (new URL(r.url).hostname.replace(/^www\./, '') === domain)
              continue;
            const refs = [
              ...text(r.extracted?.content, 25000).matchAll(
                /\[[^\]]+\]\((https?:\/\/[^\s)]+)\)/g,
              ),
            ];
            const verifiedLink = refs
              .map((match) => ownPage(site, match[1]))
              .find(Boolean);
            row.placement = verifiedLink ? 'observed_link' : 'prospect';
            if (verifiedLink) row.linkedPage = verifiedLink;
          }
          found.push(row);
          observations.push(
            observation('OpenSERP', row.title, row.snippet, r.url, row),
          );
        }
      }
      return observations;
    });
  if (kind === 'competitors' && config.openseo?.labsMarket)
    await collect('OpenSEO', async () => {
      const { projectId, labsMarket } = config.openseo;
      if (!projectId || !terms.length) throw new Error('NO_QUERY_EVIDENCE');
      if (
        !labsMarket.locationCode ||
        !labsMarket.languageCode ||
        labsMarket.languageCode === 'fa' ||
        labsMarket.locationCode === 2364
      )
        throw new Error('MARKET_UNAVAILABLE');
      const data = await mcp(config.openseo, 'find_serp_competitors', {
        projectId,
        ...labsMarket,
        keywords: terms,
      });
      return [
        providerResult('OpenSEO', 'دامنه‌های رقیب در بازار انتخاب‌شده', data),
      ];
    });
  if (byKind('outreach', 'monthly')) {
    for (const tool of ['get_backlinks_overview', 'get_backlinks_profile'])
      await collect('OpenSEO', async () => {
        if (!config.openseo?.projectId) throw new Error('NOT_CONFIGURED');
        const response = await mcp(config.openseo, tool, {
          projectId: config.openseo.projectId,
          target: domain,
        });
        const row = providerResult('OpenSEO', tool, response);
        const summary = response?.overview?.overview?.summary;
        if (summary) {
          const metrics = Object.fromEntries(
            [
              'backlinks',
              'newBacklinks',
              'lostBacklinks',
              'referringDomains',
              'newReferringDomains',
              'lostReferringDomains',
            ]
              .filter((k) => Number.isFinite(summary[k]))
              .map((k) => [k, summary[k]]),
          );
          row.data = { ...row.data, ...metrics };
          if (Object.keys(metrics).length)
            row.detail = Object.entries(metrics)
              .map(([k, v]) => k + ' ' + v)
              .join(' · ');
        }
        return [row];
      });
  }
  if (byKind('technical', 'preflight', 'links'))
    await collect('SquirrelScan', async () => {
      let target = siteUrl;
      let stage = 'live',
        result;
      if (kind === 'preflight' && input.stage === 'draft') {
        if (config.previewOrigin) {
          const preview = httpsUrl(config.previewOrigin);
          if (!preview) throw new Error('CONFIG_INVALID');
          target = new URL(new URL(siteUrl).pathname, preview.origin).href;
          stage = 'site_preview';
        } else {
          if (!input.editorial?.body) throw new Error('PREVIEW_UNAVAILABLE');
          result = await draftScan(
            input.editorial,
            siteUrl,
            signal,
            deps.squirrel,
          );
          stage = 'draft_render';
        }
      }
      result ??= await deps.squirrel(
        target,
        kind === 'preflight' ? 1 : 20,
        signal,
      );
      if (
        (result.status && result.status !== 'completed') ||
        !Array.isArray(result.issues)
      )
        throw new Error('SCAN_INCOMPLETE');
      const items = result.issues.flatMap((issue) =>
        (issue.checks || []).slice(0, 3).map((c) =>
          observation(
            'SquirrelScan',
            issue.name || issue.ruleId,
            c.message || issue.solution,
            siteUrl,
            {
              rule: issue.ruleId,
              status: c.status,
              pages: c.affectedPages?.slice(0, 6),
              stage,
            },
          ),
        ),
      );
      if (!items.length)
        items.push(
          observation(
            'SquirrelScan',
            'نتیجهٔ اسکن سئو',
            'در پاسخ اسکن ایرادی ثبت نشده است.',
            siteUrl,
            { score: result.score, stage },
          ),
        );
      return items;
    });
  if (byKind('keywords', 'calendar', 'links', 'outreach')) {
    const provider =
      kind === 'outreach'
        ? 'BeyondSEO'
        : kind === 'keywords'
          ? 'OpenSEO'
          : 'SEO Machine';
    await collect(provider, async () => {
      if (input.evidenceOnly) throw new Error('MODEL_BUDGET_EXHAUSTED');
      if (kind === 'outreach' && !found.length)
        throw new Error('NO_PROSPECT_EVIDENCE');
      if (kind === 'links' && pages.length < 2) throw new Error('NO_LINK_PAIR');
      if (!pages.length && !found.length && !gsc.length && !terms.length)
        throw new Error('NO_INPUT_EVIDENCE');
      const result = await deps.skill(
        kind,
        {
          site,
          kind,
          month: input.period,
          terms,
          pages,
          search: gsc,
          results: found,
          task: {
            keywords:
              'Group terms by intent, priority and target page. Do not estimate Iranian market volume.',
            calendar:
              'Build a monthly editorial calendar. Each detail includes date, brief, intent, trusted sources to check and CTA.',
            links:
              'Recommend specific source page, target page, anchor and placement using supplied brand pages.',
            outreach:
              'For supplied external prospects write the publication idea, target and contact draft. Label unverified mentions as prospects.',
          }[kind],
        },
        rowsSchema,
        signal,
      );
      if (result.modelUsage) usage.push({ provider, ...result.modelUsage });
      return result.rows.slice(0, 15).map((r) => {
        if (
          kind === 'links' &&
          (!pages.some((p) => p.url === r.url) ||
            !pages.some((p) => p.url === r.target) ||
            r.url === r.target)
        )
          throw new Error('UNKNOWN_LINK_PAIR');
        if (kind === 'outreach' && !found.some((f) => f.url === r.url))
          throw new Error('UNKNOWN_PROSPECT');
        if ([r.url, r.target].some((u) => u && !known.has(u)))
          throw new Error('UNKNOWN_EVIDENCE_URL');
        return observation(provider, r.title, r.detail, r.url, {
          target: r.target || undefined,
        });
      });
    });
  }
  if (kind === 'monthly')
    await collect('Google Analytics MCP', async () => {
      if (!config.analytics?.url) throw new Error('NOT_CONFIGURED');
      const property = String(config.analytics?.propertyId || '');
      if (!/^\d+$/.test(property) || property !== String(input.ga4PropertyId))
        throw new Error('PROPERTY_NOT_BOUND');
      const token = input.analyticsBearer || config.analytics.token;
      if (!token) throw new Error('NOT_CONFIGURED');
      const connection = { ...config.analytics, token };
      const organic = {
        filter: {
          field_name: 'sessionDefaultChannelGroup',
          string_filter: { match_type: 'EXACT', value: 'Organic Search' },
        },
      };
      const host = {
        filter: {
          field_name: 'hostName',
          string_filter: { match_type: 'EXACT', value: domain },
        },
      };
      const filters = [organic, host];
      const args = {
        property_id: property,
        date_ranges: input.periods.map((p) => ({
          start_date: p.startDate,
          end_date: p.endDate,
        })),
        dimensions: ['landingPage'],
        metrics: ['sessions'],
        dimension_filter: { and_group: { expressions: filters } },
        limit: 30,
      };
      const result = [
        providerResult(
          'Google Analytics MCP',
          'نشست‌های ارگانیک صفحات ورودی',
          await mcp(connection, 'run_report', args),
        ),
      ];
      if (input.keyEvent) {
        const event = {
          filter: {
            field_name: 'eventName',
            string_filter: { match_type: 'EXACT', value: input.keyEvent },
          },
        };
        result.push(
          providerResult(
            'Google Analytics MCP',
            'رویداد موفق ' + input.keyEvent,
            await mcp(connection, 'run_report', {
              ...args,
              metrics: ['keyEvents'],
              dimension_filter: {
                and_group: { expressions: [...filters, event] },
              },
            }),
          ),
        );
      }
      return result;
    });
  if (
    kind === 'monthly' &&
    providers.some((p) => p.provider === 'OpenSEO' && p.status !== 'observed')
  ) {
    await collect('Google Analytics MCP', async () => {
      const property = String(config.analytics?.propertyId || '');
      const token = input.analyticsBearer || config.analytics?.token;
      if (
        !token ||
        !config.analytics?.url ||
        !/^\d+$/.test(property) ||
        property !== String(input.ga4PropertyId)
      )
        throw new Error('PROPERTY_NOT_BOUND');
      const report = await mcp({ ...config.analytics, token }, 'run_report', {
        property_id: property,
        date_ranges: input.periods.map((p) => ({
          start_date: p.startDate,
          end_date: p.endDate,
        })),
        dimensions: ['sessionSource'],
        metrics: ['sessions'],
        limit: 30,
        dimension_filter: {
          and_group: {
            expressions: [
              ['hostName', domain],
              ['sessionMedium', 'referral'],
            ].map(([field_name, value]) => ({
              filter: {
                field_name,
                string_filter: { match_type: 'EXACT', value },
              },
            })),
          },
        },
      });
      return [
        providerResult(
          'Google Analytics MCP',
          'نشست‌های ارجاعی به تفکیک منبع',
          report,
        ),
      ];
    });
  }
  if (
    kind === 'outreach' &&
    found.length &&
    providers.some((p) => p.provider === 'BeyondSEO' && p.status !== 'observed')
  ) {
    await collect('Rubi', async () =>
      [...new Map(found.map((r) => [r.url, r])).values()].slice(0, 5).map((r) =>
        observation(
          'Rubi',
          'پیش‌نویس پیگیری: ' + r.title,
          'سلام، دربارهٔ مطلب «' +
            r.title +
            '» با شما تماس می‌گیریم. آیا برای بررسی یک منبع تکمیلی مرتبط از ' +
            input.brand +
            ' تمایل دارید؟',
          r.url,
          {
            source: 'OpenSERP',
            placement: r.placement,
            linkedPage: r.linkedPage,
            stage: 'unsent_template',
          },
        ),
      ),
    );
  }
  if (
    byKind('monitor', 'keywords', 'technical', 'refresh', 'links') &&
    providers.some((p) => p.status !== 'observed')
  ) {
    await collect('Rubi', () =>
      inspectPages({
        site,
        siteUrl,
        pages,
        kind,
        ownPage,
        fetchPage: deps.fetch,
        signal,
        boundedText,
      }),
    );
  }
  return { kind, rows, providers, usage, checkedAt: new Date().toISOString() };
}
