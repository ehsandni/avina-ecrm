import { generateKeyPairSync } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureSitemap, googleInspect, googleReport } from './seo-google';

const site = 'nss';
const origin = 'https://niyayeshseir.ir';
const page = origin + '/articles/test';
const cfg = {
  enabled: true,
  searchConsoleProperty: 'sc-domain:niyayeshseir.ir',
  ga4PropertyId: '12345',
};
const pem = generateKeyPairSync('rsa', {
  modulusLength: 2048,
}).privateKey.export({ format: 'pem', type: 'pkcs8' });
function settings(value: object) {
  vi.stubEnv('SEO_SITES_JSON', JSON.stringify({ nss: value }));
}

beforeEach(() => {
  settings(cfg);
  vi.stubEnv(
    'SITE_COMMERCE_BINDINGS',
    JSON.stringify({
      nss: { branchId: '00000000-0000-4000-8000-000000000001' },
    }),
  );
  vi.stubEnv(
    'SEO_NSS_GOOGLE_SERVICE_ACCOUNT_JSON',
    JSON.stringify({
      type: 'service_account',
      client_email: 'seo@example.invalid',
      private_key: pem.toString(),
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const access = () =>
  Response.json({ access_token: 'fixture', expires_in: 3600 });

describe('Google SEO observations', () => {
  it('only treats an index inspection verdict as confirmation', async () => {
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com')) return access();
      expect(url).toBe(
        'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
      );
      expect(JSON.parse(String(init?.body))).toMatchObject({
        siteUrl: cfg.searchConsoleProperty,
        inspectionUrl: page,
      });
      return Response.json({
        inspectionResult: {
          indexStatusResult: { verdict: 'PASS', coverageState: 'Indexed' },
        },
      });
    });
    vi.stubGlobal('fetch', fetcher);
    expect(await googleInspect(site, page)).toMatchObject({
      indexed: true,
      status: 'observed',
    });
    settings({ ...cfg, searchConsoleProperty: 'sc-domain:other.invalid' });
    expect(await googleInspect(site, page)).toMatchObject({
      indexed: null,
      reason: 'search_console_property_unverified',
    });
  });
  it('separates sitemap registration from indexing and schedules quota retries', async () => {
    let puts = 0;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com')) return access();
      if (url === origin + '/sitemap.xml')
        return new Response('<urlset/>', {
          headers: { 'content-type': 'application/xml' },
        });
      if (url.includes('urlInspection'))
        return Response.json(
          { error: { status: 'RESOURCE_EXHAUSTED' } },
          { status: 429, headers: { 'retry-after': '180' } },
        );
      if (init?.method === 'PUT') {
        puts++;
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    });
    expect(await ensureSitemap(site)).toMatchObject({ status: 'submitted' });
    expect(puts).toBe(1);
    expect(await googleInspect(site, page)).toMatchObject({
      indexed: null,
      status: 'quota_limited',
      retryAt: expect.any(String),
    });
  });
  it('preserves observed sessions when key-event measurement is unavailable', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com')) return access();
      const request = JSON.parse(String(init?.body));
      if (url.includes('analyticsdata.googleapis.com')) {
        expect(request.dimensionFilter.andGroup.expressions).toContainEqual({
          filter: {
            fieldName: 'sessionDefaultChannelGroup',
            stringFilter: { matchType: 'EXACT', value: 'Organic Search' },
          },
        });
        return Response.json({
          rows: [
            {
              dimensionValues: [{ value: '/articles/test' }],
              metricValues: [{ value: '9' }],
            },
          ],
        });
      }
      return Response.json({
        rows: [
          { keys: [page], clicks: 4, impressions: 9, ctr: 4 / 9, position: 4 },
        ],
      });
    });
    const report = await googleReport(site, [page]);
    expect(report.periods).toHaveLength(2);
    expect(report.periods[0]?.analytics).toMatchObject({
      sessions: { rows: [{ url: page, value: 9 }] },
      keyEvents: { status: 'unknown' },
    });
  });
  it('exposes Google report retry time even when only key-event measurement was rate-limited', async () => {
    settings({ ...cfg, keyEvent: 'lead_created' });
    const now = Date.now();
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com')) return access();
      const request = JSON.parse(String(init?.body));
      if (request.metrics?.[0]?.name === 'keyEvents')
        return Response.json(
          { error: { status: 'RESOURCE_EXHAUSTED' } },
          { status: 429, headers: { 'retry-after': '240' } },
        );
      return Response.json({ rows: [] });
    });
    const report = await googleReport(site);
    expect(Date.parse(report.retryAt!)).toBeGreaterThanOrEqual(now + 240000);
    expect(report.periods[0]?.analytics).toMatchObject({
      status: 'observed',
      sessions: { rows: [] },
      keyEvents: { status: 'quota_limited' },
    });
  });
});

describe('linked Search Console page metrics', () => {
  const period = { startDate: '2026-11-01', endDate: '2026-11-30' };
  const confirmed = { ...cfg, linkedSearchGa4PropertyId: cfg.ga4PropertyId };
  const denied = () =>
    new Response('<html>Forbidden</html>', {
      status: 403,
      headers: { 'content-type': 'text/html; charset=UTF-8' },
    });

  function responses(
    direct: () => Response,
    linked: (body: object) => Response,
  ) {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2.googleapis.com')) return access();
      if (url.includes('/searchAnalytics/query')) return direct();
      const body = JSON.parse(String(init?.body));
      if (body.dimensions[0]?.name === 'landingPagePlusQueryString') {
        expect(url).toBe(
          'https://analyticsdata.googleapis.com/v1beta/properties/12345:runReport',
        );
        return linked(body);
      }
      return Response.json({ rows: [] });
    });
  }

  it('keeps only selected public pages and preserves the scale of all four Google metrics', async () => {
    settings(confirmed);
    responses(denied, (body) => {
      expect(body).toMatchObject({
        dateRanges: [period],
        dimensions: [{ name: 'landingPagePlusQueryString' }],
        metrics: [
          'organicGoogleSearchClicks',
          'organicGoogleSearchImpressions',
          'organicGoogleSearchClickThroughRate',
          'organicGoogleSearchAveragePosition',
        ].map((name) => ({ name })),
      });
      return Response.json({
        rowCount: 40000,
        rows: [
          '/articles/test',
          '/tours/another',
          '/account',
          '//foreign.invalid/articles/test',
          '/articles/test?preview=1',
          '(not set)',
        ].map((value) => ({
          dimensionValues: [{ value }],
          metricValues: ['4', '20', '0.2', '3.7'].map((value) => ({ value })),
        })),
      });
    });
    const report = await googleReport(site, [page], [period]);
    expect(report.complete).toBe(false);
    expect(report.periods[0]?.search).toEqual({
      status: 'observed',
      source: 'Search Console via GA4',
      searchConsoleProperty: cfg.searchConsoleProperty,
      queryStatus: 'unavailable',
      limited: true,
      pages: [
        { keys: [page], clicks: 4, impressions: 20, ctr: 0.2, position: 3.7 },
      ],
    });
  });

  it('requires an explicitly confirmed property and keeps permission and quota errors intact', async () => {
    const linked = vi.fn(() => Response.json({}));
    settings({ ...confirmed, linkedSearchGa4PropertyId: '98765' });
    responses(denied, linked);
    const readSearch = async () =>
      (await googleReport(site, undefined, [period])).periods[0]?.search;
    expect(await readSearch()).toMatchObject({
      status: 'unknown',
      reason: 'google_http_403',
    });
    settings(confirmed);
    responses(
      () =>
        Response.json(
          { error: { status: 'PERMISSION_DENIED' } },
          { status: 403 },
        ),
      linked,
    );
    expect(await readSearch()).toMatchObject({
      status: 'unknown',
      reason: 'PERMISSION_DENIED',
    });
    responses(
      () =>
        Response.json(
          { error: { status: 'RESOURCE_EXHAUSTED' } },
          { status: 429 },
        ),
      linked,
    );
    expect(await readSearch()).toMatchObject({
      status: 'quota_limited',
      retryAt: expect.any(String),
    });
    expect(linked).not.toHaveBeenCalled();
  });

  it('distinguishes an empty linked report from an invalid metric or a missing Google association', async () => {
    settings(confirmed);
    const readSearch = async () =>
      (await googleReport(site, undefined, [period])).periods[0]?.search;
    responses(denied, () => Response.json({ rowCount: 0 }));
    expect(await readSearch()).toMatchObject({
      status: 'observed',
      pages: [],
      queryStatus: 'unavailable',
    });
    responses(denied, () =>
      Response.json({
        rows: [
          {
            dimensionValues: [{ value: '/tours' }],
            metricValues: [{ value: '' }],
          },
        ],
      }),
    );
    expect(await readSearch()).toMatchObject({
      status: 'unknown',
      reason: 'google_search_metrics_invalid',
    });
    responses(denied, () =>
      Response.json(
        { error: { status: 'FAILED_PRECONDITION' } },
        { status: 400 },
      ),
    );
    expect(await readSearch()).toMatchObject({
      status: 'unknown',
      reason: 'FAILED_PRECONDITION',
    });
  });
});
