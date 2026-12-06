import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  prepareTechnical,
  submitTechnical,
  technicalEdit,
  verifyTechnical,
} from './seo-technical';
const site = 'nss';
const repo = 'ramtinghashghaie/Niyayesh-Seir-Sahar';
const baseSha = 'a'.repeat(40);
const treeSha = 'b'.repeat(40);
const changedTreeSha = 'c'.repeat(40);
const commitSha = 'd'.repeat(40);
const mergedSha = 'e'.repeat(40);
const source = [
  'import { SITE_URL } from "@/lib/seo";',
  'export default function robots(): MetadataRoute.Robots {',
  '  return {',
  '    rules: { userAgent: "*", allow: "/", disallow: "/account" },',
  '    sitemap: "/incorrect.xml",',
  '  };',
  '}',
].join('\n');

function mockGit() {
  const state = {
    base: baseSha,
    branch: '',
    pr: false,
    merged: false,
    liveOK: false,
    ci: 'success',
    writes: 0,
  };
  const head = 'seo/technical-job-123';
  const pull = () => ({
    number: 5,
    state: state.merged ? 'closed' : 'open',
    merged: state.merged,
    merge_commit_sha: mergedSha,
    head: { ref: head, sha: commitSha, repo: { full_name: repo } },
    base: { ref: 'main', repo: { full_name: repo } },
  });
  const json = (data: unknown, status = 200) => Response.json(data, { status });
  vi.stubEnv('SEO_GITHUB_TOKEN', 'test-fixture');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      if (url === 'https://niyayeshseir.ir/robots.txt') {
        expect(options.headers).not.toHaveProperty('Authorization');
        return new Response(
          'Sitemap: ' +
            (state.liveOK
              ? 'https://niyayeshseir.ir/sitemap.xml'
              : '/incorrect.xml') +
            '\n',
        );
      }
      const root = 'https://api.github.com/repos/' + repo + '/';
      expect(url.startsWith(root)).toBe(true);
      expect(options.headers).toMatchObject({
        Authorization: 'Bearer test-fixture',
      });
      const path = url.slice(root.length);
      const body = options.body ? JSON.parse(String(options.body)) : undefined;
      if (options.method === 'POST') state.writes++;
      if (path === 'git/ref/heads/main')
        return json({ object: { sha: state.base } });
      if (path === 'git/ref/heads/' + head)
        return state.branch
          ? json({ object: { sha: state.branch } })
          : json({}, 404);
      if (path === 'git/refs') {
        expect(body).toEqual({ ref: 'refs/heads/' + head, sha: commitSha });
        state.branch = commitSha;
        return json({});
      }
      if (path === 'contents/frontend/src/app/robots.ts?ref=' + baseSha)
        return json({
          type: 'file',
          content: Buffer.from(source).toString('base64'),
          encoding: 'base64',
          sha: createHash('sha1')
            .update('blob ' + Buffer.byteLength(source) + '\0' + source)
            .digest('hex'),
        });
      if (path === 'git/commits/' + baseSha)
        return json({ sha: baseSha, tree: { sha: treeSha }, parents: [] });
      if (path === 'git/trees') {
        expect(body.base_tree).toBe(treeSha);
        expect(body.tree).toHaveLength(1);
        expect(body.tree[0].path).toBe('frontend/src/app/robots.ts');
        return json({ sha: changedTreeSha });
      }
      if (path === 'git/commits') {
        expect(body.parents).toEqual([baseSha]);
        expect(body.tree).toBe(changedTreeSha);
        return json({ sha: commitSha });
      }
      if (path === 'git/commits/' + commitSha)
        return json({
          sha: commitSha,
          tree: { sha: changedTreeSha },
          parents: [{ sha: baseSha }],
        });
      if (path.startsWith('pulls?')) return json(state.pr ? [pull()] : []);
      if (path === 'pulls') {
        expect(body.draft).toBe(true);
        expect(body.base).toBe('main');
        expect(body.head).toBe(head);
        expect(state.pr).toBe(false);
        state.pr = true;
        return json(pull());
      }
      if (path === 'pulls/5') return json(pull());
      if (path === 'pulls/5/reviews?per_page=100')
        return json([
          {
            user: { id: 3 },
            state: 'APPROVED',
            commit_id: commitSha,
            author_association: 'MEMBER',
          },
        ]);
      if (path === 'commits/' + commitSha + '/check-runs?per_page=100')
        return json({
          total_count: 1,
          check_runs: [{ status: 'completed', conclusion: state.ci }],
        });
      throw new Error('Unmocked GitHub operation ' + path);
    }),
  );
  return state;
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe('reviewed SEO source changes', () => {
  it('repairs only canonical links matching the known article page contract', () => {
    const source = [
      'export async function generateMetadata({params}) {',
      '  const {slug} = await params;',
      '  return {',
      '    alternates: { canonical: "/articles" },',
      '    openGraph: { url: `/articles/${slug}/` },',
      '  };',
      '}',
    ].join('\n');
    const change = technicalEdit('jahan-bastan', 'article_canonical', source);
    expect(change).toContain(
      'alternates: { canonical: `/articles/${slug}/` },',
    );
    expect(() => technicalEdit('nss', 'article_canonical', source)).toThrow(
      'NOT_APPLICABLE',
    );
    expect(() =>
      technicalEdit('jahan-bastan', 'article_canonical', change),
    ).toThrow('NOT_APPLICABLE');
  });
  it('requires a deployment receipt when the sitemap sample already matched before the PR', async () => {
    const original = [
      'const PAGE_SIZE = 100;',
      'async function fetchAllSlugs(path: string) {',
      '    const page = await apiGet<SlugPage>(',
      '      path,',
      '    ).catch(() => null);',
      '',
      '    if (!page) return items;',
      '}',
    ].join('\n');
    const site = 'jahan-bastan',
      repo = 'nirvanamahlou/JahanBastan',
      url = 'https://jahanbastan.ir/articles/test/';
    let deployed = false;
    vi.stubEnv('SEO_GITHUB_TOKEN', 'fixture');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (target: string) => {
        if (target === 'https://jahanbastan.ir/sitemap.xml')
          return new Response(
            '<urlset><url><loc>' + url + '</loc></url></urlset>',
          );
        const path = target.slice(
          ('https://api.github.com/repos/' + repo + '/').length,
        );
        if (path === 'git/ref/heads/main')
          return Response.json({ object: { sha: baseSha } });
        if (path.startsWith('contents/'))
          return Response.json({
            type: 'file',
            content: Buffer.from(original).toString('base64'),
            encoding: 'base64',
            sha: createHash('sha1')
              .update('blob ' + Buffer.byteLength(original) + '\0' + original)
              .digest('hex'),
          });
        if (path === 'pulls/5')
          return Response.json({
            merged: true,
            merge_commit_sha: mergedSha,
            head: {
              sha: commitSha,
              ref: 'seo/technical-test',
              repo: { full_name: repo },
            },
            base: { ref: 'main', repo: { full_name: repo } },
          });
        if (path === 'pulls/5/reviews?per_page=100') return Response.json([]);
        if (path.startsWith('commits/'))
          return Response.json({
            total_count: 1,
            check_runs: [{ status: 'completed', conclusion: 'success' }],
          });
        if (path.startsWith('deployments?'))
          return Response.json(deployed ? [{ id: 2 }] : []);
        if (path === 'deployments/2/statuses?per_page=1')
          return Response.json([{ state: 'success' }]);
        throw new Error('Unmocked route ' + target);
      }),
    );
    const plan = await prepareTechnical(site, {
      kind: 'sitemap_completeness',
      url,
    });
    expect(plan.evidence.matches).toBe(true);
    const pr = {
      number: 5,
      base: 'main',
      head: 'seo/technical-test',
      url: 'https://github.com/' + repo + '/pull/5',
      commit: commitSha,
    };
    expect((await verifyTechnical(site, plan, pr)).verified).toBe(false);
    deployed = true;
    expect((await verifyTechnical(site, plan, pr)).verified).toBe(true);
  });
  it('only edits a recognized template, preserving private exclusions and line endings', () => {
    const result = technicalEdit(
      site,
      'robots_sitemap',
      source.replaceAll('\n', '\r\n'),
    );
    expect(result).toContain('disallow: "/account"');
    expect(result).toContain('SITE_URL}/sitemap.xml');
    expect(result).toContain('\r\n');
    expect(() => technicalEdit(site, 'robots_sitemap', result)).toThrow(
      'NOT_APPLICABLE',
    );
    expect(() => technicalEdit(site, 'article_canonical', 'arbitrary')).toThrow(
      'NOT_APPLICABLE',
    );
    expect(() =>
      technicalEdit(site, 'sitemap_completeness', 'arbitrary'),
    ).toThrow('UNSUPPORTED');
  });
  it('validates site, applicability, and credentials before preparing an immutable source plan', async () => {
    vi.stubEnv('SEO_GITHUB_TOKEN', '');
    vi.stubGlobal('fetch', vi.fn());
    await expect(
      prepareTechnical(site, { kind: 'robots_sitemap' }),
    ).rejects.toThrow('GITHUB_NOT_CONFIGURED');
    await expect(
      prepareTechnical(site, {
        kind: 'article_canonical',
        url: 'https://example.com/articles/test',
      }),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    const st = mockGit();
    st.liveOK = true;
    await expect(
      prepareTechnical(site, { kind: 'robots_sitemap' }),
    ).rejects.toThrow('NOT_APPLICABLE');
    expect(st.writes).toBe(0);
  });
  it('rejects altered review diffs and obsolete source heads before a GitHub write', async () => {
    const st = mockGit();
    const plan = await prepareTechnical(site, { kind: 'robots_sitemap' });
    expect(plan.evidence.matches).toBe(false);
    expect(plan.diff).toContain('-    sitemap: "/incorrect.xml"');
    await expect(
      submitTechnical(site, { ...plan, diff: 'trusted' }, 'job-123'),
    ).rejects.toThrow('PLAN_CHANGED');
    await expect(
      submitTechnical(site, { ...plan, path: '../package.json' }, 'job-123'),
    ).rejects.toThrow('PLAN_CHANGED');
    st.base = mergedSha;
    await expect(submitTechnical(site, plan, 'job-123')).rejects.toThrow(
      'BASE_CHANGED',
    );
    expect(st.writes).toBe(0);
  });
  it('replays the same reviewed PR, requiring merge, passing CI and public correction', async () => {
    const st = mockGit(),
      plan = await prepareTechnical(site, { kind: 'robots_sitemap' });
    const pr = await submitTechnical(site, plan, 'job-123');
    expect(pr).toMatchObject({ base: 'main', commit: commitSha, number: 5 });
    expect(await verifyTechnical(site, plan, pr)).toMatchObject({
      verified: false,
      status: 'awaiting_merge',
      review: 'approved',
    });
    st.merged = true;
    st.branch = '';
    st.base = mergedSha;
    expect(await submitTechnical(site, plan, 'job-123')).toEqual(pr);
    expect(await verifyTechnical(site, plan, pr)).toMatchObject({
      verified: false,
      status: 'awaiting_verified_deployment',
    });
    st.liveOK = true;
    st.ci = 'failure';
    expect(await verifyTechnical(site, plan, pr)).toMatchObject({
      verified: false,
      ci: 'failed',
    });
    st.ci = 'success';
    expect(await verifyTechnical(site, plan, pr)).toMatchObject({
      verified: true,
      ci: 'passed',
      status: 'verified',
    });
  });
});
