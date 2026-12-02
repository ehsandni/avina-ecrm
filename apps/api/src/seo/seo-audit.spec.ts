import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inspectionPool,
  auditSite,
  linkPatch,
  verifyPublished,
  prepareLinkProposal,
} from './seo-audit';
import type { Item } from './seo-domain';

const origin = 'https://ghestiroo.ir';
const url = origin + '/articles/test';
const before: Item = {
  resourceId: 'item',
  version: '1',
  url,
  data: {
    kind: 'article',
    state: 'published',
    title: 'Test Article',
    summary: 'Public summary',
    body: 'See [details](/tours/old) and [reverse](/tours/oldish).',
  },
};
const headers = { 'content-type': 'text/html;charset=utf-8' };
function html(old: boolean) {
  return (
    '<html><head><title>Test Article | Ghestiroo</title><link rel="canonical" href="' +
    url +
    '"><meta name="description" content="Public summary"></head><body><main><article><h1>Test Article</h1>' +
    '<p>See <a href="/tours/' +
    (old ? 'old' : 'new') +
    '">details</a> and <a href="/tours/oldish">reverse</a>.</p></article></main></body></html>'
  );
}
beforeEach(() => {
  vi.stubEnv(
    'SEO_SITES_JSON',
    JSON.stringify({
      ghestiroo: {
        enabled: true,
        linkReplacements: { '/tours/old': '/tours/new' },
        crawlLimit: 12,
      },
    }),
  );
  vi.stubEnv(
    'SITE_COMMERCE_BINDINGS',
    JSON.stringify({
      ghestiroo: { branchId: '00000000-0000-4000-8000-000000000001' },
    }),
  );
  vi.stubEnv('SEO_GHESTIROO_TOKEN', 'fixture-credential-'.repeat(3));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function server(lostResponse = false) {
  let applied = false;
  const writes: unknown[] = [];
  vi.stubGlobal('fetch', async (raw: string, init?: RequestInit) => {
    const req = new URL(raw, origin);
    if (req.origin !== origin) throw new Error('Other brand reached');
    if (req.pathname === '/robots.txt')
      return new Response('User-agent: *\nDisallow: /admin', {
        headers: { 'content-type': 'text/plain' },
      });
    if (req.pathname === '/sitemap.xml')
      return new Response(
        '<urlset><url><loc>' + url + '</loc></url></urlset>',
        { headers: { 'content-type': 'application/xml' } },
      );
    if (req.pathname === '/api/v1/seo/inventory')
      return Response.json({ items: [before] });
    if (req.pathname === '/api/v1/seo/read') return Response.json(before);
    if (req.pathname === '/api/v1/seo/update') {
      const body = JSON.parse(String(init?.body));
      expect(body.expectedVersion).toBe('1');
      expect(body.data.body).toBe(
        'See [details](/tours/new) and [reverse](/tours/oldish).',
      );
      writes.push(body);
      applied = true;
      if (lostResponse && writes.length === 1)
        throw new Error('Response lost after site commit');
      return Response.json({
        ...before,
        version: '2',
        data: { ...before.data, ...body.data },
      });
    }
    if (req.pathname === '/tours/old')
      return new Response(null, { status: 404 });
    if (req.href === url) return new Response(html(!applied), { headers });
    return new Response('<main>Tour</main>', { headers });
  });
  return writes;
}

describe('SEO public evidence', () => {
  it('rotates through sitemap-only public pages and excludes private route variants', async () => {
    server();
    const existing = fetch;
    vi.stubGlobal('fetch', async (raw: string, init?: RequestInit) =>
      String(raw).endsWith('/sitemap.xml')
        ? new Response(
            '<urlset><url><loc>' +
              origin +
              '/about</loc></url><url><loc>' +
              origin +
              '/flights/123/passengers/person</loc></url></urlset>',
            { headers: { 'content-type': 'application/xml' } },
          )
        : existing(raw, init),
    );
    expect(await inspectionPool('ghestiroo')).toEqual([origin + '/about', url]);
  });
  it('only edits explicit link targets and preserves similar paths', () => {
    expect(
      linkPatch('ghestiroo', before, [
        { from: origin + '/tours/old', to: origin + '/tours/new' },
      ]),
    ).toEqual({
      body: 'See [details](/tours/new) and [reverse](/tours/oldish).',
    });
    expect(
      linkPatch(
        'ghestiroo',
        { ...before, data: { body: 'Do not edit plain /tours/old.' } },
        [{ from: origin + '/tours/old', to: origin + '/tours/new' }],
      ),
    ).toEqual({});
  });
  it('verifies live body, link, metadata and sitemap independently', async () => {
    server();
    expect(await verifyPublished('ghestiroo', before)).toMatchObject({
      verified: false,
      issues: ['links'],
    });
    expect(
      await verifyPublished('ghestiroo', {
        ...before,
        data: { ...before.data, title: 'Wrong' },
      }),
    ).toMatchObject({ verified: false, checks: { heading: false } });
  });
  it('reads completed React stream segments and ignores stale fallback and unmounted HTML', async () => {
    server();
    const fetchSite = fetch;
    vi.stubGlobal('fetch', async (raw: string, init?: RequestInit) => {
      if (String(raw) !== url) return fetchSite(raw, init);
      return new Response(
        `<html><head></head><body><main><!--$?--><template id="B:0"></template><h1>Loading</h1><!--/$--></main>
        <div id="S:0" hidden><title>Test Article</title><link rel="canonical" href="${url}"><meta name="description" content="Public summary">
        <h1>Test Article</h1><p>Live details</p><article>Related tour</article></div><script>$RC("B:0","S:0")</script>
        <div id="S:1" hidden><h1>Never mounted</h1></div></body></html>`,
        { headers },
      );
    });
    expect(
      await verifyPublished('ghestiroo', {
        ...before,
        data: { ...before.data, body: 'Live details' },
      }),
    ).toMatchObject({ verified: true });
  });
  it('prepares an editor-selected replacement from the matching finding without writing', async () => {
    const writes = server();
    const input = {
      url,
      fromUrl: origin + '/tours/old',
      toUrl: origin + '/tours/new',
    };
    const findings = [{ url, target: input.fromUrl, issue: 'broken_link' }];
    expect(
      await prepareLinkProposal('ghestiroo', findings, input),
    ).toMatchObject({
      reviewable: true,
      mode: 'update',
      before,
      patch: {
        body: 'See [details](/tours/new) and [reverse](/tours/oldish).',
      },
    });
    await expect(prepareLinkProposal('ghestiroo', [], input)).rejects.toThrow(
      'FINDING_CHANGED',
    );
    expect(writes).toEqual([]);
  });
  it('persists before sending, retries identically and verifies the visible repair', async () => {
    const writes = server(true);
    let checkpoint: Record<string, unknown> = {};
    const saveEvidence = async (value: Record<string, unknown>) => {
      checkpoint = structuredClone(value);
    };
    await expect(
      auditSite('ghestiroo', 'job', { autoFix: true, saveEvidence }),
    ).rejects.toThrow('Response lost');
    expect(checkpoint.repairs).toBeTruthy();
    const report = await auditSite('ghestiroo', 'job', {
      autoFix: true,
      saveEvidence,
      priorEvidence: checkpoint,
    });
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(report.repairs[0]).toMatchObject({
      expectedVersion: '1',
      newVersion: '2',
      verified: true,
    });
    const final = await auditSite('ghestiroo', 'job', {
      autoFix: true,
      saveEvidence,
      priorEvidence: checkpoint,
    });
    expect(writes).toHaveLength(2);
    expect(final.repairs).toEqual(report.repairs);
  });
  it('records broken links during a read-only audit without any writes', async () => {
    const writes = server();
    const report = await auditSite('ghestiroo', 'read-only', {
      autoFix: false,
    });
    expect(report.findings).toContainEqual({
      url,
      issue: 'broken_link',
      target: origin + '/tours/old',
    });
    expect(writes).toEqual([]);
  });
  it('limits a catalog-triggered audit and replay of saved repairs to its affected URLs', async () => {
    const writes = server();
    const first = await auditSite('ghestiroo', 'limited', {
      autoFix: true,
      onlyUrls: ['/articles/another'],
      priorEvidence: {
        repairs: { item: { url, resourceId: 'item', requestId: 'prior' } },
      },
    });
    expect(first).toMatchObject({ visited: 0, knownPages: 0, repairs: [] });
    expect(writes).toEqual([]);
    expect(
      await auditSite('ghestiroo', 'limited', {
        autoFix: false,
        onlyUrls: [url],
      }),
    ).toMatchObject({ visited: 1 });
  });
});
