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
