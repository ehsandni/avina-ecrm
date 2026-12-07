import { createHash, createSign } from 'node:crypto';
import { config, publicUrl, type CommerceSite } from './seo-domain';

const tokenUrl = 'https://oauth2.googleapis.com/token';
const googleAuth = 'https://www.googleapis.com/auth/';
const apiRoot = 'https://www.googleapis.com/webmasters/v3/sites/';
const tokenCache = new Map<string, { token: string; until: number }>();

class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    readonly retryAt?: string,
    readonly htmlForbidden = false,
  ) {
    super(reason);
  }
}

function failure(error: unknown) {
  const err =
    error instanceof ApiFailure ? error : new ApiFailure(0, 'unavailable');
  const limited =
    err.status === 429 ||
    /quota|rate.?limit|resource_exhausted/i.test(err.reason);
  return {
    status: limited ? 'quota_limited' : 'unknown',
    reason: err.reason,
    ...(limited
      ? { retryAt: err.retryAt || new Date(Date.now() + 3600000).toISOString() }
      : {}),
  };
}

async function token(site: CommerceSite, scope: string) {
  const key =
    'SEO_' +
    site.toUpperCase().replace(/-/g, '_') +
    '_GOOGLE_SERVICE_ACCOUNT_JSON';
  const raw = process.env[key] || process.env.SEO_GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new ApiFailure(0, 'credentials_missing');
  const cacheKey = createHash('sha256')
    .update(raw + site + scope)
    .digest('hex');
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.until > Date.now()) return cached.token;
  const credentials = JSON.parse(raw);
  if (
    credentials.type !== 'service_account' ||
    !credentials.client_email ||
    !credentials.private_key
  )
    throw new ApiFailure(0, 'credentials_invalid');
  const encode = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const claims =
    encode({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    encode({
      iss: credentials.client_email,
      aud: tokenUrl,
      scope: googleAuth + scope,
      iat: now,
      exp: now + 3600,
    });
  const jwt =
    claims +
    '.' +
    createSign('RSA-SHA256')
      .update(claims)
      .sign(credentials.private_key, 'base64url');
  const response = await fetch(tokenUrl, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!response.ok)
    throw new ApiFailure(response.status, 'google_authentication_failed');
  const body = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!body.access_token)
    throw new ApiFailure(0, 'google_authentication_failed');
  tokenCache.set(cacheKey, {
    token: body.access_token,
    until: Date.now() + ((Number(body.expires_in) || 3600) - 90) * 1000,
  });
  return body.access_token;
}

export const analyticsReadToken = (site: CommerceSite) =>
  token(site, 'analytics.readonly');

async function google<T>(
  site: CommerceSite,
  scope: string,
  url: string,
  method = 'GET',
  body?: object,
): Promise<T> {
  const access = await token(site, scope);
  const result = await fetch(url, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(18000),
    headers: {
      authorization: 'Bearer ' + access,
      'content-type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const raw = await result.text();
  if (!result.ok) {
    let code = 'google_http_' + result.status;
    try {
      const err = JSON.parse(raw).error;
      code = String(err?.errors?.[0]?.reason || err?.status || code).slice(
        0,
        100,
      );
    } catch {
      /* An intermediary may return an HTML error page. */
    }
    const wait = Number(result.headers.get('retry-after'));
    throw new ApiFailure(
      result.status,
      code,
      wait > 0 ? new Date(Date.now() + wait * 1000).toISOString() : undefined,
      result.status === 403 &&
        /^text\/html\b/i.test(result.headers.get('content-type') || ''),
    );
  }
  return (raw ? JSON.parse(raw) : {}) as T;
}

function property(site: CommerceSite) {
  const cfg = config(site);
  const name = cfg.searchConsoleProperty;
  const origin = new URL(cfg.origin);
  if (name !== 'sc-domain:' + origin.hostname && name !== origin.origin + '/')
    throw new ApiFailure(0, 'search_console_property_unverified');
  return name as string;
}

export async function googleInspect(site: CommerceSite, raw: string) {
  const url = publicUrl(site, raw);
  const checkedAt = new Date().toISOString();
  try {
    const data = await google<{
      inspectionResult?: {
        indexStatusResult?: {
          verdict?: string;
          coverageState?: string;
          lastCrawlTime?: string;
          googleCanonical?: string;
          referringUrls?: string[];
        };
      };
    }>(
      site,
      'webmasters.readonly',
      'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
      'POST',
      { siteUrl: property(site), inspectionUrl: url, languageCode: 'en-US' },
    );
    const observed = data.inspectionResult?.indexStatusResult;
    const indexed =
      observed?.verdict === 'PASS'
        ? true
        : observed?.verdict === 'FAIL' || observed?.verdict === 'NEUTRAL'
          ? false
          : null;
    return {
      status: indexed === null ? 'unknown' : 'observed',
      url,
      checkedAt,
      indexed,
      verdict: observed?.verdict ?? null,
      coverage: observed?.coverageState ?? null,
      lastCrawlTime: observed?.lastCrawlTime ?? null,
      googleCanonical: observed?.googleCanonical ?? null,
      referringUrls: (observed?.referringUrls ?? [])
        .filter((raw) => {
          try {
            const ref = new URL(raw);
            return (
              ['https:', 'http:'].includes(ref.protocol) &&
              !ref.username &&
              !ref.password &&
              ref.hostname.replace(/^www\./, '') !==
                new URL(url).hostname.replace(/^www\./, '')
            );
          } catch {
            return false;
          }
        })
        .slice(0, 20),
      reply:
        indexed === true
          ? 'گوگل ایندکس این آدرس را تأیید کرده است.'
          : 'تأیید ایندکس برای این آدرس از گوگل دریافت نشد.',
    };
  } catch (error) {
    return {
      ...failure(error),
      url,
      checkedAt,
      indexed: null,
      reply: 'وضعیت ایندکس در گوگل هنوز تأیید نشده است.',
    };
  }
}

export async function ensureSitemap(site: CommerceSite) {
  const url = publicUrl(site, '/sitemap.xml');
  const checkedAt = new Date().toISOString();
  try {
    const endpoint =
      apiRoot +
      encodeURIComponent(property(site)) +
      '/sitemaps/' +
      encodeURIComponent(url);
    try {
      const existing = await google<{
        lastSubmitted?: string;
        errors?: string;
      }>(site, 'webmasters.readonly', endpoint);
      return {
        status: 'registered',
        url,
        checkedAt,
        lastSubmitted: existing.lastSubmitted ?? null,
        errors: existing.errors ?? null,
        reply: 'نقشهٔ سایت قبلاً در سرچ کنسول ثبت شده است.',
      };
    } catch (err) {
      if (!(err instanceof ApiFailure) || err.status !== 404) throw err;
    }
    const response = await fetch(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    try {
      if (
        !response.ok ||
        !response.headers.get('content-type')?.toLowerCase().includes('xml')
      )
        throw new ApiFailure(0, 'sitemap_not_available');
    } finally {
      await response.body?.cancel();
    }
    await google(site, 'webmasters', endpoint, 'PUT');
    return {
      status: 'submitted',
      url,
      checkedAt,
      reply: 'نقشهٔ سایت به گوگل معرفی شد. وضعیت ایندکس جداگانه بررسی می‌شود.',
    };
  } catch (error) {
    return {
      ...failure(error),
      url,
      checkedAt,
      reply: 'ثبت نقشهٔ سایت در گوگل تأیید نشد.',
    };
  }
}

type Period = { startDate: string; endDate: string };
function dateWindows(zone: string) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const midnight = Date.parse(today + 'T00:00:00Z');
  const day = (n: number) =>
    new Date(midnight - n * 86400000).toISOString().slice(0, 10);
  return [
    { startDate: day(30), endDate: day(3) },
    { startDate: day(58), endDate: day(31) },
  ];
}

function scopedUrl(
  site: CommerceSite,
  value: string,
  selected: Set<string> | null,
) {
  try {
    const url = publicUrl(site, value);
    return !selected || selected.has(new URL(url).pathname.replace(/\/$/, ''))
      ? url
      : null;
  } catch {
    return null;
  }
}

type SearchRow = {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};
async function searchMetrics(
  site: CommerceSite,
  period: Period,
  selected: Set<string> | null,
) {
  const endpoint =
    apiRoot + encodeURIComponent(property(site)) + '/searchAnalytics/query';
  const fetchRows = async (dimensions: string[]) => {
    const { rows = [] } = await google<{ rows?: SearchRow[] }>(
      site,
      'webmasters.readonly',
      endpoint,
      'POST',
      {
        ...period,
        dimensions,
        type: 'web',
        dataState: 'final',
        rowLimit: 25000,
      },
    );
    const scoped = rows.filter(
      (row) => row.keys[0] && scopedUrl(site, row.keys[0], selected),
    );
    return {
      rows: scoped.slice(0, 500),
      limited: rows.length === 25000 || scoped.length > 500,
    };
  };
  try {
    const [pages, queries] = await Promise.all([
      fetchRows(['page']),
      fetchRows(['page', 'query']),
    ]);
    return {
      status: 'observed',
      source: 'Search Console',
      pages: pages.rows,
      queryStatus: 'observed',
      queries: queries.rows,
      limited: pages.limited || queries.limited,
    };
  } catch (error) {
    const cfg = config(site);
    if (
      !(error instanceof ApiFailure && error.htmlForbidden) ||
      !cfg.linkedSearchGa4PropertyId ||
      String(cfg.linkedSearchGa4PropertyId) !== String(cfg.ga4PropertyId)
    )
      throw error;
    return linkedSearchPages(site, period, selected);
  }
}

type AnalyticsRow = {
  dimensionValues?: { value: string }[];
  metricValues?: { value: string }[];
};
function ga4ReportEndpoint(site: CommerceSite) {
  const { ga4PropertyId } = config(site);
  if (!/^\d+$/.test(String(ga4PropertyId ?? '')))
    throw new ApiFailure(0, 'ga4_property_unverified');
  return `https://analyticsdata.googleapis.com/v1beta/properties/${ga4PropertyId}:runReport`;
}

async function linkedSearchPages(
  site: CommerceSite,
  period: Period,
  selected: Set<string> | null,
) {
  const metricNames = [
    'organicGoogleSearchClicks',
    'organicGoogleSearchImpressions',
    'organicGoogleSearchClickThroughRate',
    'organicGoogleSearchAveragePosition',
  ];
  const { rows = [], rowCount } = await google<{
    rows?: AnalyticsRow[];
    rowCount?: number;
  }>(site, 'analytics.readonly', ga4ReportEndpoint(site), 'POST', {
    dateRanges: [period],
    dimensions: [{ name: 'landingPagePlusQueryString' }],
    metrics: metricNames.map((name) => ({ name })),
    orderBys: [
      { metric: { metricName: 'organicGoogleSearchClicks' }, desc: true },
      { metric: { metricName: 'organicGoogleSearchImpressions' }, desc: true },
    ],
    limit: '25000',
  });
  const pages: SearchRow[] = [];
  for (const row of rows) {
    const path = row.dimensionValues?.[0]?.value;
    if (!path?.startsWith('/') || path.startsWith('//')) continue;
    const url = scopedUrl(site, path, selected);
    if (!url) continue;
    const values = row.metricValues?.map(({ value }) =>
      typeof value === 'string' && value.trim() ? Number(value) : NaN,
    );
    if (values?.length !== metricNames.length || !values.every(Number.isFinite))
      throw new ApiFailure(0, 'google_search_metrics_invalid');
    const [clicks, impressions, ctr, position] = values as [
      number,
      number,
      number,
      number,
    ];
    pages.push({ keys: [url], clicks, impressions, ctr, position });
  }
  return {
    status: 'observed',
    source: 'Search Console via GA4',
    searchConsoleProperty: property(site),
    pages: pages.slice(0, 500),
    queryStatus: 'unavailable',
    limited: Number(rowCount) > rows.length || pages.length > 500,
  };
}

async function analyticsMetrics(
  site: CommerceSite,
  period: Period,
  selected: Set<string> | null,
) {
  const cfg = config(site);
  const endpoint = ga4ReportEndpoint(site);
  const filter = (fieldName: string, value: string) => ({
    filter: { fieldName, stringFilter: { matchType: 'EXACT', value } },
  });
  const host = new URL(cfg.origin).hostname;
  const fetchRows = async (metric: string, event?: string) => {
    const expressions: object[] = [
      filter('sessionDefaultChannelGroup', 'Organic Search'),
      {
        filter: {
          fieldName: 'hostName',
          inListFilter: { values: [host, 'www.' + host] },
        },
      },
    ];
    if (event) expressions.push(filter('eventName', event));
    const { rows = [], rowCount } = await google<{
      rows?: AnalyticsRow[];
      rowCount?: number;
    }>(site, 'analytics.readonly', endpoint, 'POST', {
      dateRanges: [period],
      dimensions: [{ name: 'landingPage' }],
      metrics: [{ name: metric }],
      dimensionFilter: { andGroup: { expressions } },
      limit: '10000',
    });
    return {
      rows: rows.flatMap((row) => {
        const path = row.dimensionValues?.[0]?.value;
        const url = path?.startsWith('/') && scopedUrl(site, path, selected);
        return url
          ? [{ url, value: Number(row.metricValues?.[0]?.value ?? 0) }]
          : [];
      }),
      limited: Number(rowCount) > rows.length,
    };
  };
  const sessions = await fetchRows('sessions');
  let keyEvents;
  if (
    typeof cfg.keyEvent === 'string' &&
    /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(cfg.keyEvent)
  ) {
    try {
      keyEvents = {
        status: 'observed',
        event: cfg.keyEvent,
        ...(await fetchRows('keyEvents', cfg.keyEvent)),
      };
    } catch (error) {
      keyEvents = failure(error);
    }
  } else keyEvents = { status: 'unknown', reason: 'key_event_not_verified' };
  return { status: 'observed', source: 'GA4', sessions, keyEvents };
}

export async function googleReport(
  site: CommerceSite,
  urls?: string[],
  windows?: Period[],
) {
  const cfg = config(site);
  const timeZone = cfg.timeZone || 'Asia/Tehran';
  const selected = urls
    ? new Set(
        urls.flatMap((raw) => {
          const url = scopedUrl(site, raw, null);
          return url ? [new URL(url).pathname.replace(/\/$/, '')] : [];
        }),
      )
    : null;
  const periods = await Promise.all(
    (windows ?? dateWindows(timeZone)).map(async (period) => {
      const [search, analytics] = await Promise.all([
        searchMetrics(site, period, selected).catch(failure),
        analyticsMetrics(site, period, selected).catch(failure),
      ]);
      return { ...period, search, analytics };
    }),
  );
  const complete = periods.every(
    (p) =>
      p.search.status === 'observed' &&
      'queryStatus' in p.search &&
      p.search.queryStatus === 'observed' &&
      p.analytics.status === 'observed' &&
      (!cfg.keyEvent ||
        ('keyEvents' in p.analytics &&
          p.analytics.keyEvents.status === 'observed')),
  );
  // The job re-queries both periods and providers, so honor the longest outstanding cooldown.
  const retryAt = periods
    .flatMap(({ search, analytics }) => [
      search,
      analytics,
      ...('keyEvents' in analytics ? [analytics.keyEvents] : []),
    ])
    .flatMap((part) =>
      part.status === 'quota_limited' && 'retryAt' in part && part.retryAt
        ? [part.retryAt]
        : [],
    )
    .sort()
    .at(-1);
  return {
    checkedAt: new Date().toISOString(),
    timeZone,
    periods,
    ...(windows ? {} : { sourceDelayDays: 3 }),
    ...(retryAt ? { retryAt } : {}),
    complete,
    reply:
      complete && windows
        ? 'گزارش دو ماه تقویمی آماده است.'
        : complete
          ? 'گزارش جست‌وجو و ورودی طبیعی برای دو دورهٔ ۲۸ روزه آماده است.'
          : periods.some(
                (p) =>
                  'queryStatus' in p.search &&
                  p.search.queryStatus === 'unavailable',
              )
            ? 'آمار صفحات از پیوند سرچ کنسول با آنالیتیکس دریافت شد. جزئیات عبارت‌های جست‌وجو در این مسیر در دسترس نیست.'
            : 'گزارش آماده است. بعضی داده‌های گوگل در دسترس نبودند.',
  };
}
