import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import robotsParser from 'robots-parser';
import {
  adapter,
  commerceSites,
  config,
  inventory,
  publicUrl,
  type CommerceSite,
  type Item,
} from './seo-domain';

const timeout = 10000;
const maxBytes = 3 * 1024 * 1024;
type Resource = {
  url: string;
  status: number;
  body: string;
  robots: string;
  contentType: string;
  redirects: { url: string; status: number }[];
};
type Check = boolean | null;

function asPublic(
  site: CommerceSite,
  raw: string,
  base: string,
): string | null {
  try {
    const url = new URL(raw, base);
    if (!raw.trim() || raw.trim().startsWith('#') || url.search) return null;
    url.hash = '';
    return publicUrl(site, url.href);
  } catch {
    return null;
  }
}

function normal(url: string) {
  return new URL(url).pathname.replace(/\/$/, '').normalize('NFC');
}

function clean(s: string) {
  return s
    .replace(/[\u200e\u200f]/g, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

async function resource(
  site: CommerceSite,
  raw: string,
  readBody: boolean,
): Promise<Resource> {
  let url = publicUrl(site, raw);
  const redirects: Resource['redirects'] = [];
  for (;;) {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
      headers: { 'User-Agent': 'RubiSEO/1.0' },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      if (redirects.length >= 5 || redirects.some((r) => r.url === url))
        throw new Error('redirect_loop');
      const target = response.headers.get('location');
      if (!target) throw new Error('redirect_missing_location');
      redirects.push({ url, status: response.status });
      url = publicUrl(site, new URL(target, url).href);
      continue;
    }
    const result = {
      url,
      status: response.status,
      body: '',
      redirects,
      robots: response.headers.get('x-robots-tag') || '',
      contentType: response.headers.get('content-type')?.toLowerCase() || '',
    };
    if (!readBody || !response.ok) {
      await response.body?.cancel();
      return result;
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error('no_content');
    const chunks: Buffer[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new Error('body_over_limit');
      }
      chunks.push(Buffer.from(value));
    }
    result.body = Buffer.concat(chunks).toString('utf8');
    return result;
  }
}

function parsePage(site: CommerceSite, page: Resource) {
  const $ = load(page.body);
  // React's streamed HTML places completed Suspense segments after the shell.
  // Follow only literal mount instructions with matching server-generated markers.
  // This parser does not run page scripts or include arbitrary hidden elements.
  let streamed = false;
  for (const script of $('script').toArray()) {
    const text = $(script).text();
    for (const mount of text.matchAll(
      /(?:^|[;}])\s*\$R(C|S|R)\("([BSP]:[\da-f]+)","([BSP]:[\da-f]+)"(?=\)|,\[)/gi,
    )) {
      const completed = mount[1] !== 'S';
      const marker = completed ? mount[2] : mount[3],
        source = completed ? mount[3] : mount[2];
      if (
        !marker?.startsWith(completed ? 'B:' : 'P:') ||
        !source?.startsWith('S:')
      )
        continue;
      const slot = $('template[id="' + marker + '"]'),
        segment = $('[hidden][id="' + source + '"]');
      if (slot.length !== 1 || segment.length !== 1) continue;
      if (completed) {
        let depth = 0;
        const fallback = [];
        for (let n = slot[0]?.nextSibling; n; n = n.nextSibling) {
          if (n.type === 'comment') {
            if (n.data === '/$' && depth-- === 0) {
              for (const node of fallback) $(node).remove();
              break;
            }
            if (['$', '$?', '$~', '$!'].includes(n.data)) depth++;
          }
          fallback.push(n);
        }
      }
      slot.replaceWith(segment.contents());
      segment.remove();
      streamed = true;
    }
  }
  $('script,style,template,noscript,[hidden]').remove();
  const canonical = $(streamed ? 'link[rel]' : 'head link[rel]').filter(
    (_, el) =>
      ($(el).attr('rel') || '')
        .toLowerCase()
        .split(/\s+/)
        .includes('canonical'),
  );
  const robots = [
    $('meta[name="robots" i]').attr('content'),
    $('meta[name="googlebot" i]').attr('content'),
    page.robots,
  ].join(', ');
  const article = $('main').length ? $('main') : $('article');
  const links = [
    ...new Set(
      article
        .find('a[href]')
        .map(
          (_, el) => asPublic(site, $(el).attr('href') || '', page.url) || '',
        )
        .get()
        .filter(Boolean),
    ),
  ];
  const htmlText = article
    .find('h1,h2,h3,p,li,blockquote')
    .map((_, el) => clean($(el).text()))
    .get();
  const canonicalUrl =
    canonical.length === 1
      ? asPublic(site, canonical.attr('href') || '', page.url)
      : null;
  return {
    title: clean(
      $(streamed ? 'title' : 'head title')
        .first()
        .text(),
    ),
    heading: clean($('h1').first().text()),
    h1Count: $('h1').length,
    description: clean(
      $(
        streamed
          ? 'meta[name="description" i]'
          : 'head meta[name="description" i]',
      ).attr('content') || '',
    ),
    links,
    htmlText,
    canonical: canonicalUrl,
    indexable: !/(?:^|[\s,:;])(?:noindex|none)(?:$|[\s,;])/i.test(robots),
  };
}

async function crawlPolicy(site: CommerceSite) {
  const page = await resource(site, '/robots.txt', true);
  if (page.status === 404 || page.status === 410) return () => true;
  if (page.status !== 200 || page.contentType.includes('text/html'))
    throw new Error('robots_unknown');
  const parsed = robotsParser(page.url, page.body);
  return (url: string): Check => parsed.isAllowed(url, 'Googlebot') ?? null;
}

async function mapUrls(site: CommerceSite) {
  const xml = await resource(site, '/sitemap.xml', true);
  if (xml.status !== 200 || !xml.contentType.includes('xml'))
    throw new Error('sitemap_unavailable');
  const $ = load(xml.body, { xmlMode: true });
  if (!$('urlset').length) throw new Error('sitemap_format_unverified');
  return new Map(
    $('urlset > url > loc')
      .map((_, el) => {
        const url = asPublic(site, $(el).text(), xml.url);
        return url || '';
      })
      .get()
      .filter(Boolean)
      .map((url) => [normal(url), url]),
  );
}

export async function inspectionPool(site: CommerceSite) {
  const [pages, sitemap] = await Promise.all([
    inventory(site),
    mapUrls(site).catch(() => null),
  ]);
  const urls = new Map(sitemap ?? []);
  for (const item of pages) {
    const url = asPublic(site, item.url, commerceSites[site].origin);
    if (item.data.state === 'published' && url) urls.set(normal(url), url);
  }
  return [...urls.values()].sort();
}

function inlineTargets(body: string) {
  return [...body.matchAll(/(?<!!)\[([^\]\n]+)\]\(([^\s)]+)\)/g)].map(
    (m) => m[2] as string,
  );
}

function bodySegments(body: string) {
  return body
    .split(/\n+/)
    .map((line) =>
      clean(
        line
          .replace(/!\[[^\]]*\]\(media:\d+\)/g, '')
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
          .replace(/^(?:#{1,6}\s+|[-*>]\s+|\d+\.\s+)/, '')
          .replace(/\*\*/g, ''),
      ),
    )
    .filter(Boolean);
}

function localLinks(data: Item['data']) {
  return Array.isArray(data.links)
    ? (data.links as { label: string; href: string }[]).filter(
        (link) => typeof link?.href === 'string',
      )
    : [];
}

export async function verifyPublished(site: CommerceSite, item: Item) {
  const url = publicUrl(site, item.url);
  const checks: Record<string, Check> = {
    published: item.data.state === 'published',
    http: null,
    title: null,
    heading: null,
    body: null,
    description: null,
    canonical: null,
    indexable: null,
    allowed: null,
    sitemap: null,
    links: null,
  };
  const [result, policy, sitemap] = await Promise.all([
    resource(site, url, true).catch(() => null),
    crawlPolicy(site).catch(() => null),
    mapUrls(site).catch(() => null),
  ]);
  checks.allowed = policy ? policy(url) : null;
  checks.sitemap = sitemap ? sitemap.has(normal(url)) : null;
  if (result) {
    checks.http =
      result.status === 200 && result.contentType.includes('text/html');
    if (checks.http) {
      const page = parsePage(site, result);
      const title = clean(String(item.data.metaTitle || item.data.title || ''));
      checks.title = Boolean(title) && page.title.includes(title);
      checks.heading =
        page.h1Count === 1 &&
        page.heading === clean(String(item.data.title || ''));
      const segments = bodySegments(String(item.data.body || ''));
      const text = clean(page.htmlText.join(' '));
      checks.body =
        segments.length > 0 &&
        segments.every((segment) => text.includes(segment));
      const description = String(
        item.data.metaDescription || item.data.summary || '',
      );
      checks.description = description
        ? page.description === clean(description)
        : Boolean(page.description);
      checks.canonical = Boolean(
        page.canonical && normal(page.canonical) === normal(url),
      );
      checks.indexable = page.indexable;
      const expected = [
        ...inlineTargets(String(item.data.body || '')),
        ...localLinks(item.data).map((link) => link.href),
      ]
        .map((href) => asPublic(site, href, url))
        .filter((v): v is string => !!v);
      const targets = [...new Set(expected)];
      checks.links =
        targets.length <= 40 &&
        targets.every((link) => page.links.includes(link));
      if (checks.links)
        for (const link of targets) {
          const target = await resource(site, link, false).catch(() => null);
          if (
            !target ||
            target.status !== 200 ||
            !target.contentType.includes('text/html')
          ) {
            checks.links = false;
            break;
          }
        }
    }
  }
  const issues = Object.keys(checks).filter((key) => checks[key] !== true);
  return {
    verified: issues.length === 0,
    url,
    checkedAt: new Date().toISOString(),
    checks,
    issues,
    reply: issues.length
      ? 'بررسی عمومی صفحه کامل نشد.'
      : 'صفحه، متن، پیوندها و تنظیمات انتشار در خروجی عمومی تأیید شدند.',
  };
}

type Replacement = { from: string; to: string };
type Repair = {
  requestId: string;
  resourceId: string;
  url: string;
  expectedVersion: string;
  patch: Record<string, unknown>;
  replacements: Replacement[];
  newVersion?: string;
  verified?: boolean;
  issue?: string;
};
type Options = {
  autoFix: boolean;
  onlyUrls?: string[];
  priorEvidence?: Record<string, unknown>;
  saveEvidence?: (e: Record<string, unknown>) => Promise<void>;
};

export function linkPatch(
  site: CommerceSite,
  item: Item,
  replacements: Replacement[],
) {
  const lookup = new Map(replacements.map((r) => [r.from, r.to]));
  function replace(raw: string) {
    const resolved = asPublic(site, raw, item.url);
    const target = resolved ? lookup.get(resolved) : null;
    // Fragment semantics can differ after a move. These require editorial review.
    if (!target || raw.includes('#')) return raw;
    return raw.startsWith('/') ? new URL(target).pathname : target;
  }
  const patch: Record<string, unknown> = {};
  if (typeof item.data.body === 'string') {
    const updated = item.data.body.replace(
      /(?<!!)\[([^\]\n]+)\]\(([^\s)]+)\)/g,
      (_, label: string, href: string) =>
        '[' + label + '](' + replace(href) + ')',
    );
    if (updated !== item.data.body) patch.body = updated;
  }
  const links = localLinks(item.data);
  if (links.some((link) => replace(link.href) !== link.href))
    patch.links = links.map((link) => ({ ...link, href: replace(link.href) }));
  return patch;
}

export async function assertLinkTarget(site: CommerceSite, url: string) {
  const res = await resource(site, url, false);
  if (
    res.redirects.length ||
    res.status !== 200 ||
    !res.contentType.includes('text/html')
  )
    throw new Error('LINK_TARGET_UNAVAILABLE');
}
export async function prepareLinkProposal(
  site: CommerceSite,
  findings: unknown,
  payload: Record<string, unknown>,
) {
  const url = publicUrl(site, String(payload.url)),
    from = publicUrl(site, String(payload.fromUrl)),
    to = publicUrl(site, String(payload.toUrl));
  if (
    from === to ||
    !Array.isArray(findings) ||
    !findings.some(
      (f) =>
        f.url === url &&
        f.target === from &&
        ['broken_link', 'permanent_redirect'].includes(f.issue),
    )
  )
    throw new Error('FINDING_CHANGED');
  const entry = (await inventory(site)).find(
    (i) =>
      i.data.state === 'published' &&
      normal(publicUrl(site, i.url)) === normal(url),
  );
  if (!entry) throw new Error('TARGET_NOT_EDITABLE');
  const before = await adapter<Item>(site, 'read', {
    resourceId: entry.resourceId,
    data: {},
  });
  if (before.data.state !== 'published' || before.version !== entry.version)
    throw new Error('SITE_409');
  await assertLinkTarget(site, to);
  const patch = linkPatch(site, before, [{ from, to }]);
  if (!Object.keys(patch).length) throw new Error('FINDING_CHANGED');
  return {
    reviewable: true,
    mode: 'update',
    before,
    item: { ...before, data: { ...before.data, ...patch } },
    patch,
    linkTo: to,
    sources: [to],
    reply: 'پیش‌نمایش اصلاح لینک آمادهٔ تأیید است.',
  };
}

async function applyRepair(
  site: CommerceSite,
  repair: Repair,
  persist: () => Promise<void>,
) {
  // Durable checkpoint BEFORE mutation: a restart replays the original request verbatim.
  if (!repair.newVersion) {
    try {
      const result = await adapter<Item>(site, 'update', {
        requestId: repair.requestId,
        resourceId: repair.resourceId,
        expectedVersion: repair.expectedVersion,
        data: repair.patch,
      });
      repair.newVersion = result.version;
      await persist();
    } catch (e) {
      if (!(e instanceof Error && e.message === 'SITE_409')) throw e;
      repair.issue = 'version_conflict';
      await persist();
      return;
    }
  }
  const live = await resource(site, repair.url, true);
  const links =
    live.status === 200 && live.contentType.includes('text/html')
      ? parsePage(site, live).links
      : null;
  repair.verified = Boolean(
    links &&
    repair.replacements.every(
      (r) => !links.includes(r.from) && links.includes(r.to),
    ),
  );
  if (!repair.verified) repair.issue = 'public_result_unverified';
  else delete repair.issue;
  await persist();
}

export async function auditSite(
  site: CommerceSite,
  jobId: string,
  options: Options = { autoFix: false },
) {
  const cfg = config(site);
  const origin = commerceSites[site].origin;
  const allowed =
    options.onlyUrls &&
    new Set(
      options.onlyUrls
        .map((raw) => asPublic(site, raw, origin))
        .filter((url): url is string => !!url)
        .map(normal),
    );
  const inScope = (url: string) => !allowed || allowed.has(normal(url));
  const items = (await inventory(site)).filter(
    (item) => item.data.state === 'published',
  );
  const [policy, sitemap] = await Promise.all([
    crawlPolicy(site).catch(() => null),
    mapUrls(site).catch(() => null),
  ]);
  const saved = (options.priorEvidence?.repairs ?? {}) as Record<
    string,
    Repair
  >;
  const repairs = Object.fromEntries(
    Object.entries(saved).filter(([, repair]) => inScope(repair.url)),
  );
  const persist = async () => {
    await options.saveEvidence?.({ repairs });
  };
  const findings: { url: string; issue: string; target?: string }[] = [];
  const checkedAt = new Date().toISOString();
  const titles = new Map<string, string>();
  let visited = 0;
  let inconclusive = 0;
  const cache = new Map<string, Resource | null>();
  const limit = Math.min(5000, Math.max(1, Number(cfg.crawlLimit) || 250));
  const targets = new Map<string, { url: string; item?: Item }>();
  for (const item of items) {
    const url = asPublic(site, item.url, origin);
    if (url && inScope(url)) targets.set(normal(url), { url, item });
  }
  for (const [path, url] of sitemap || []) {
    if (inScope(url) && !targets.has(path)) targets.set(path, { url });
  }
  const inspectLink = async (url: string) => {
    if (!cache.has(url)) {
      if (cache.size >= limit) return null;
      cache.set(url, await resource(site, url, false).catch(() => null));
    }
    return cache.get(url);
  };
  if (options.autoFix)
    for (const repair of Object.values(repairs))
      if (!repair.verified && repair.issue !== 'version_conflict')
        await applyRepair(site, repair, persist);
  const configured = new Map<string, string>();
  for (const [from, to] of Object.entries(cfg.linkReplacements || {})) {
    const old = asPublic(site, from, origin),
      target = typeof to === 'string' ? asPublic(site, to, origin) : null;
    if (old && target && old !== target) configured.set(old, target);
  }
  for (const { url, item } of [...targets.values()].slice(0, limit)) {
    const live = await resource(site, url, true).catch(() => null);
    visited++;
    if (
      !live ||
      live.status !== 200 ||
      !live.contentType.includes('text/html')
    ) {
      findings.push({ url, issue: 'page_unavailable' });
      continue;
    }
    const page = parsePage(site, live);
    if (!page.title) findings.push({ url, issue: 'empty_title' });
    else if (titles.has(page.title))
      findings.push({
        url,
        issue: 'duplicate_title',
        target: titles.get(page.title)!,
      });
    else titles.set(page.title, url);
    if (!page.description) findings.push({ url, issue: 'empty_description' });
    if (!page.indexable) findings.push({ url, issue: 'noindex' });
    if (!page.canonical || normal(page.canonical) !== normal(url))
      findings.push({ url, issue: 'canonical_mismatch' });
    if (policy?.(url) === false)
      findings.push({ url, issue: 'robots_disallow' });
    if (sitemap && !sitemap.has(normal(url)))
      findings.push({ url, issue: 'absent_from_sitemap' });
    const fixes: Replacement[] = [];
    for (const link of page.links) {
      const old = await inspectLink(link);
      if (!old) {
        inconclusive++;
        continue;
      }
      const broken = old.status === 404 || old.status === 410;
      const moved =
        old.redirects.length > 0 &&
        old.redirects.every((r) => r.status === 301 || r.status === 308);
      if (broken || moved) {
        findings.push({
          url,
          issue: broken ? 'broken_link' : 'permanent_redirect',
          target: link,
        });
        const target = configured.get(link);
        if (
          !target ||
          (moved && old.url !== target) ||
          (policy && policy(target) === false)
        )
          continue;
        const to = await inspectLink(target);
        if (
          to?.status === 200 &&
          to.contentType.includes('text/html') &&
          to.redirects.length === 0
        )
          fixes.push({ from: link, to: target });
      }
    }
    if (!item || !options.autoFix || repairs[item.resourceId] || !fixes.length)
      continue;
    const matched = fixes.filter(
      (pair) => Object.keys(linkPatch(site, item, [pair])).length,
    );
    if (!matched.length) continue;
    const repair: Repair = {
      requestId: createHash('sha256')
        .update(JSON.stringify([jobId, site, item.resourceId]))
        .digest('hex'),
      resourceId: item.resourceId,
      url,
      expectedVersion: item.version,
      replacements: matched,
      patch: linkPatch(site, item, matched),
    };
    repairs[item.resourceId] = repair;
    await persist();
    await applyRepair(site, repair, persist);
  }
  return {
    checkedAt,
    visited,
    knownPages: targets.size,
    pageLimitReached: targets.size > limit,
    inconclusiveLinks: inconclusive,
    findings,
    robotsObserved: Boolean(policy),
    sitemapObserved: Boolean(sitemap),
    repairs: Object.values(repairs).map((r) => ({
      requestId: r.requestId,
      resourceId: r.resourceId,
      url: r.url,
      expectedVersion: r.expectedVersion,
      replacements: r.replacements,
      newVersion: r.newVersion,
      verified: r.verified ?? false,
      issue: r.issue ?? null,
    })),
    reply:
      'بررسی ' +
      visited +
      ' صفحه انجام شد. ' +
      Object.values(repairs).filter((r) => r.verified).length +
      ' اصلاح در صفحهٔ عمومی تأیید شد.',
  };
}
