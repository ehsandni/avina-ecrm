import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import {
  commerceSites,
  type CommerceSite,
} from '../site-commerce/commerce-sites';
import { publicUrl } from './seo-domain';

const repository = {
  'jahan-bastan': {
    repo: 'nirvanamahlou/JahanBastan',
    base: 'main',
    app: 'frontend/src/app',
    robotsSitemap: 'sitemap: absoluteSiteUrl("/sitemap.xml"),',
    robotsImport: 'import { absoluteSiteUrl, SITE_URL }',
  },
  nss: {
    repo: 'ramtinghashghaie/Niyayesh-Seir-Sahar',
    base: 'main',
    app: 'frontend/src/app',
    robotsSitemap: 'sitemap: `${SITE_URL}/sitemap.xml`,',
    robotsImport: 'import { SITE_URL }',
  },
  ghestiroo: {
    repo: 'ehsandni/Ghestiroo',
    base: 'develop',
    app: 'app',
    robotsSitemap: 'sitemap: `${siteOrigin()}/sitemap.xml`,',
    robotsImport: 'import { siteOrigin }',
  },
} as const;
type Kind = 'article_canonical' | 'robots_sitemap' | 'sitemap_completeness';
const kinds: Kind[] = [
  'article_canonical',
  'robots_sitemap',
  'sitemap_completeness',
];
type PublicCheck = { status: number; observed: string[]; matches: boolean };
export type TechnicalPlan = {
  site: CommerceSite;
  kind: Kind;
  url: string;
  repo: string;
  base: string;
  baseSha: string;
  path: string;
  sourceBlob: string;
  before: string;
  after: string;
  diff: string;
  evidence: PublicCheck;
};
export type TechnicalPr = {
  number: number;
  url: string;
  head: string;
  base: string;
  commit: string;
};
const fail = (code: string): never => {
  throw new Error('TECHNICAL_' + code);
};
function sha(value: string): string {
  if (!/^[a-f0-9]{40}$/.test(value)) fail('INVALID_GIT_RESPONSE');
  return value;
}
function blobId(content: string) {
  return createHash('sha1')
    .update('blob ' + Buffer.byteLength(content) + '\0')
    .update(content)
    .digest('hex');
}
function spec(site: CommerceSite, raw: Record<string, unknown>) {
  if (!Object.hasOwn(repository, site) || !kinds.includes(raw.kind as Kind))
    return fail('UNSUPPORTED');
  const kind = raw.kind as Kind;
  if (kind === 'sitemap_completeness' && site !== 'jahan-bastan')
    return fail('UNSUPPORTED');
  const url = publicUrl(
    site,
    kind === 'robots_sitemap' ? '/robots.txt' : String(raw.url ?? ''),
  );
  if (
    kind !== 'robots_sitemap' &&
    !/^\/articles\/[^/]+\/?$/.test(new URL(url).pathname)
  )
    return fail('ARTICLE_URL_REQUIRED');
  const cfg = repository[site];
  const file =
    kind === 'robots_sitemap'
      ? 'robots.ts'
      : kind === 'sitemap_completeness'
        ? 'sitemap.ts'
        : (site === 'jahan-bastan' ? '(public)/' : '') +
          'articles/[slug]/page.tsx';
  return {
    site,
    kind,
    url,
    repo: cfg.repo,
    base: cfg.base,
    path: cfg.app + '/' + file,
  };
}
function once(source: string, old: string, replacement: string) {
  const pos = source.indexOf(old);
  if (pos < 0 || source.indexOf(old, pos + old.length) >= 0)
    return fail('NOT_APPLICABLE');
  return source.slice(0, pos) + replacement + source.slice(pos + old.length);
}
/** Only fixed substitutions in recognized templates. No supplied code, path or branch. */
export function technicalEdit(
  site: CommerceSite,
  kind: Kind,
  original: string,
): string {
  const source = original.replaceAll('\r\n', '\n');
  let next: string;
  if (kind === 'robots_sitemap') {
    if (
      !source.includes('function robots(): MetadataRoute.Robots') ||
      !source.includes('rules:') ||
      !source.includes(repository[site].robotsImport)
    )
      return fail('NOT_APPLICABLE');
    const expected = repository[site].robotsSitemap;
    if (source.includes(expected)) return fail('NOT_APPLICABLE');
    const bad = source.match(/^\s*sitemap: (?:"[^"\n]*"|'[^'\n]*'),$/gm);
    if (bad?.length === 1)
      next = once(source, bad[0], bad[0].replace(/sitemap:.*$/, expected));
    else if (!/\bsitemap\s*:/.test(source))
      next = once(source, '  return {\n', '  return {\n    ' + expected + '\n');
    else return fail('NOT_APPLICABLE');
  } else if (kind === 'article_canonical') {
    if (!source.includes('export async function generateMetadata('))
      return fail('NOT_APPLICABLE');
    if (site === 'ghestiroo') {
      next = once(
        source,
        'detailMetadata("/articles", item.metaTitle',
        'detailMetadata(`/articles/${encodeURIComponent(item.slug)}`, item.metaTitle',
      );
    } else {
      const path =
        site === 'nss' ? '`/articles/${item.slug}`' : '`/articles/${slug}/`';
      if (!source.includes('url: ' + path)) return fail('NOT_APPLICABLE');
      const expected = 'alternates: { canonical: ' + path + ' },';
      if (source.includes(expected)) return fail('NOT_APPLICABLE');
      const incorrect = source.match(
        /alternates: \{ canonical: "\/articles\/?" \},/g,
      );
      if (incorrect?.length === 1) next = once(source, incorrect[0], expected);
      else if (
        !source.includes('alternates:') &&
        source.includes('openGraph: {')
      )
        next = once(
          source,
          '    openGraph: {',
          '    ' + expected + '\n    openGraph: {',
        );
      else return fail('NOT_APPLICABLE');
    }
  } else if (kind === 'sitemap_completeness' && site === 'jahan-bastan') {
    if (
      !source.includes('async function fetchAllSlugs(') ||
      !source.includes('const PAGE_SIZE = 100;')
    )
      return fail('NOT_APPLICABLE');
    next = once(
      source,
      '    ).catch(() => null);\n\n    if (!page) return items;',
      '    );\n    if (page.total !== undefined && page.items.length < PAGE_SIZE &&\n' +
        '        offset + page.items.length < page.total) {\n' +
        '      throw new Error("Incomplete sitemap source: " + path);\n    }',
    );
  } else return fail('UNSUPPORTED');
  return original.includes('\r\n') ? next.replaceAll('\n', '\r\n') : next;
}

function difference(before: string, after: string) {
  const a = before.split(/\r?\n/),
    b = after.split(/\r?\n/);
  let start = 0,
    tail = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (
    tail < a.length - start &&
    tail < b.length - start &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  return [
    '@@ ' + String(start + 1) + ' @@',
    ...a.slice(start, a.length - tail).map((s) => '-' + s),
    ...b.slice(start, b.length - tail).map((s) => '+' + s),
  ].join('\n');
}
async function bounded(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) return fail('EMPTY_RESPONSE');
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) return fail('RESPONSE_TOO_LARGE');
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
async function git<T>(repo: string, path: string, body?: unknown) {
  const token = process.env.SEO_GITHUB_TOKEN;
  if (!token) return fail('GITHUB_NOT_CONFIGURED');
  const response = await fetch(
    'https://api.github.com/repos/' + repo + '/' + path,
    {
      method: body === undefined ? 'GET' : 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'User-Agent': 'Rubi-SEO',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  );
  if (!response.ok) {
    await response.body?.cancel();
    return fail('GITHUB_' + response.status);
  }
  return JSON.parse(await bounded(response, 1024 * 1024)) as T;
}
async function live(
  site: CommerceSite,
  kind: Kind,
  url: string,
): Promise<PublicCheck> {
  const origin = commerceSites[site].origin;
  const target =
    kind === 'sitemap_completeness'
      ? publicUrl(site, '/sitemap.xml')
      : publicUrl(site, url);
  const response = await fetch(target, {
    redirect: 'manual',
    signal: AbortSignal.timeout(12000),
    headers: { 'User-Agent': 'Rubi-SEO-Verification' },
  });
  if (response.status !== 200) {
    await response.body?.cancel();
    return { status: response.status, observed: [], matches: false };
  }
  const text = await bounded(
    response,
    kind === 'sitemap_completeness' ? 4 * 1024 * 1024 : 1024 * 1024,
  );
  let observed: string[], matches: boolean;
  if (kind === 'robots_sitemap') {
    observed = [...text.matchAll(/^Sitemap:\s*(\S+)\s*$/gim)].flatMap((m) =>
      m[1] ? [m[1]] : [],
    );
    matches = observed.includes(origin + '/sitemap.xml');
  } else {
    const $ = load(text, { xmlMode: kind === 'sitemap_completeness' });
    if (kind === 'sitemap_completeness') {
      const urls = $('urlset > url > loc')
        .map((_, el) => $(el).text())
        .get();
      matches = urls.includes(url);
      observed = matches ? [url] : [];
    } else {
      observed = $('link[rel="canonical"]')
        .map((_, el) => $(el).attr('href'))
        .get();
      matches =
        observed.length === 1 &&
        (() => {
          try {
            return new URL(observed[0]!, url).href === url;
          } catch {
            return false;
          }
        })();
    }
  }
  return {
    status: 200,
    observed: observed.slice(0, 8).map((s) => s.slice(0, 1500)),
    matches,
  };
}
type GitRef = { object: { sha: string } };
type GitCommit = {
  sha: string;
  tree: { sha: string };
  parents: { sha: string }[];
};
type Pull = {
  number: number;
  html_url: string;
  head: { sha: string; ref: string; repo: { full_name: string } };
  base: { ref: string; repo: { full_name: string } };
  merged?: boolean;
  draft?: boolean;
  merge_commit_sha?: string;
  state: string;
};
function filePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/');
}
async function readFile(repo: string, baseSha: string, path: string) {
  const file = await git<{
    type: string;
    sha: string;
    content: string;
    encoding: string;
  }>(repo, 'contents/' + filePath(path) + '?ref=' + sha(baseSha));
  if (file.type !== 'file' || file.encoding !== 'base64')
    return fail('UNSUPPORTED_FILE');
  const content = Buffer.from(file.content, 'base64').toString('utf8');
  if (
    Buffer.byteLength(content) > 128 * 1024 ||
    blobId(content) !== sha(file.sha)
  )
    return fail('UNSUPPORTED_FILE');
  return { content, sha: file.sha };
}
export async function prepareTechnical(
  site: CommerceSite,
  payload: Record<string, unknown>,
): Promise<TechnicalPlan> {
  const item = spec(site, payload);
  const baseSha = sha(
    (await git<GitRef>(item.repo, 'git/ref/heads/' + item.base)).object.sha,
  );
  const source = await readFile(item.repo, baseSha, item.path);
  const after = technicalEdit(site, item.kind, source.content);
  const evidence = await live(site, item.kind, item.url);
  if (evidence.matches && item.kind !== 'sitemap_completeness')
    return fail('NOT_APPLICABLE');
  return {
    ...item,
    baseSha,
    sourceBlob: source.sha,
    before: source.content,
    after,
    diff: difference(source.content, after),
    evidence,
  };
}
function validatePlan(site: CommerceSite, plan: TechnicalPlan) {
  const s = spec(site, { kind: plan.kind, url: plan.url });
  if (
    plan.site !== site ||
    plan.repo !== s.repo ||
    plan.base !== s.base ||
    plan.path !== s.path ||
    plan.url !== s.url ||
    blobId(plan.before) !== sha(plan.sourceBlob) ||
    technicalEdit(site, s.kind, plan.before) !== plan.after ||
    difference(plan.before, plan.after) !== plan.diff ||
    !sha(plan.baseSha)
  )
    return fail('PLAN_CHANGED');
  return s;
}
async function readBranch(repo: string, name: string) {
  try {
    return (await git<GitRef>(repo, 'git/ref/heads/' + name)).object.sha;
  } catch (e) {
    if (e instanceof Error && e.message === 'TECHNICAL_GITHUB_404') return null;
    throw e;
  }
}
export async function submitTechnical(
  site: CommerceSite,
  plan: TechnicalPlan,
  jobId: string,
): Promise<TechnicalPr> {
  const s = validatePlan(site, plan);
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(jobId)) return fail('INVALID_JOB_ID');
  const head = 'seo/technical-' + jobId;
  const query =
    'pulls?state=all&head=' +
    encodeURIComponent(s.repo.split('/')[0] + ':' + head) +
    '&base=' +
    s.base;
  let pull = (await git<Pull[]>(s.repo, query))[0];
  // Reuse a merged or closed PR even if GitHub already removed its branch.
  let commit = pull?.head.sha ?? (await readBranch(s.repo, head));
  if (!commit && (await readBranch(s.repo, s.base)) !== plan.baseSha)
    return fail('BASE_CHANGED');
  // Derive the entire candidate tree from the immutable, reviewed base.
  const source = await readFile(s.repo, plan.baseSha, s.path);
  if (source.sha !== plan.sourceBlob || source.content !== plan.before)
    return fail('PLAN_CHANGED');
  const baseCommit = await git<GitCommit>(
    s.repo,
    'git/commits/' + sha(plan.baseSha),
  );
  const tree = await git<{ sha: string }>(s.repo, 'git/trees', {
    base_tree: sha(baseCommit.tree.sha),
    tree: [{ path: s.path, mode: '100644', type: 'blob', content: plan.after }],
  });
  if (!commit) {
    if ((await readBranch(s.repo, s.base)) !== plan.baseSha)
      return fail('BASE_CHANGED');
    const candidate = await git<GitCommit>(s.repo, 'git/commits', {
      message: 'SEO: ' + s.kind,
      tree: sha(tree.sha),
      parents: [plan.baseSha],
    });
    try {
      await git(s.repo, 'git/refs', {
        ref: 'refs/heads/' + head,
        sha: sha(candidate.sha),
      });
    } catch (e) {
      if (!(e instanceof Error) || e.message !== 'TECHNICAL_GITHUB_422')
        throw e;
    }
    commit = await readBranch(s.repo, head);
  }
  if (!commit) return fail('BRANCH_MISSING');
  const actual = await git<GitCommit>(s.repo, 'git/commits/' + sha(commit));
  if (
    actual.parents.length !== 1 ||
    actual.parents[0]?.sha !== plan.baseSha ||
    actual.tree.sha !== tree.sha
  )
    return fail('BRANCH_CHANGED');
  if (!pull) {
    if ((await readBranch(s.repo, s.base)) !== plan.baseSha)
      return fail('BASE_CHANGED');
    try {
      pull = await git<Pull>(s.repo, 'pulls', {
        base: s.base,
        head,
        title: 'SEO: ' + s.kind,
        draft: true,
        body:
          'Reviewed Rubi change for ' +
          s.site +
          '.\n\n' +
          s.path +
          '\n\nSample: ' +
          s.url,
      });
    } catch (e) {
      if (!(e instanceof Error) || e.message !== 'TECHNICAL_GITHUB_422')
        throw e;
      pull = (await git<Pull[]>(s.repo, query))[0];
    }
  }
  if (
    !pull ||
    pull.head.sha !== commit ||
    pull.head.ref !== head ||
    pull.base.ref !== s.base ||
    pull.head.repo?.full_name !== s.repo ||
    pull.base.repo?.full_name !== s.repo
  )
    return fail('PR_CHANGED');
  return {
    number: pull.number,
    url: 'https://github.com/' + s.repo + '/pull/' + pull.number,
    head,
    base: s.base,
    commit,
  };
}

async function reviewStatus(repo: string, number: number, commit: string) {
  type Review = {
    user: { id: number } | null;
    state: string;
    commit_id: string;
    author_association: string;
  };
  const reviews = await git<Review[]>(
    repo,
    'pulls/' + number + '/reviews?per_page=100',
  );
  if (reviews.length === 100) return 'unknown';
  const latest = new Map<number, string>();
  for (const entry of reviews) {
    if (
      entry.commit_id === commit &&
      entry.user &&
      ['MEMBER', 'OWNER', 'COLLABORATOR'].includes(entry.author_association) &&
      ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(entry.state)
    ) {
      latest.set(entry.user.id, entry.state);
    }
  }
  const decisions = [...latest.values()];
  if (decisions.includes('CHANGES_REQUESTED')) return 'changes_requested';
  return decisions.includes('APPROVED') ? 'approved' : 'pending';
}

export async function verifyTechnical(
  site: CommerceSite,
  plan: TechnicalPlan,
  pr: TechnicalPr,
) {
  const s = validatePlan(site, plan);
  if (
    !Number.isSafeInteger(pr.number) ||
    pr.number < 1 ||
    pr.base !== s.base ||
    !/^seo\/technical-[a-zA-Z0-9-]{1,80}$/.test(pr.head)
  )
    return fail('INVALID_PR');
  const pull = await git<Pull>(s.repo, 'pulls/' + pr.number);
  if (
    pull.head.sha !== sha(pr.commit) ||
    pull.head.ref !== pr.head ||
    pull.base.ref !== s.base ||
    pull.base.repo?.full_name !== s.repo ||
    pull.head.repo?.full_name !== s.repo
  )
    return fail('PR_CHANGED');
  const runs = await git<{
    total_count: number;
    check_runs: { status: string; conclusion: string | null }[];
  }>(s.repo, 'commits/' + pr.commit + '/check-runs?per_page=100');
  const ci =
    runs.total_count === 0 || runs.total_count > runs.check_runs.length
      ? 'unknown'
      : runs.check_runs.some((c) => c.status !== 'completed')
        ? 'pending'
        : runs.check_runs.every((c) =>
              ['success', 'neutral', 'skipped'].includes(c.conclusion ?? ''),
            ) && runs.check_runs.some((c) => c.conclusion === 'success')
          ? 'passed'
          : 'failed';
  const review = pull.draft
    ? 'draft'
    : await reviewStatus(s.repo, pr.number, pr.commit);
  const checks = pull.merged ? await live(site, s.kind, s.url) : undefined;
  // A URL may already be present in a partially generated sitemap. In that case
  // its presence alone cannot demonstrate that the reviewed release is running.
  let deploymentConfirmed = false;
  if (
    pull.merged &&
    ci === 'passed' &&
    checks?.matches &&
    plan.evidence.matches &&
    pull.merge_commit_sha
  ) {
    const deployments = await git<{ id: number }[]>(
      s.repo,
      'deployments?sha=' +
        sha(pull.merge_commit_sha) +
        '&environment=production&per_page=5',
    );
    for (const deployment of deployments) {
      if (!Number.isSafeInteger(deployment.id)) continue;
      const statuses = await git<{ state: string }[]>(
        s.repo,
        'deployments/' + deployment.id + '/statuses?per_page=1',
      );
      if (statuses[0]?.state === 'success') {
        deploymentConfirmed = true;
        break;
      }
    }
  }
  const verified = Boolean(
    pull.merged &&
    ci === 'passed' &&
    checks?.matches &&
    (!plan.evidence.matches || deploymentConfirmed),
  );
  return {
    verified,
    merged: !!pull.merged,
    ci,
    review,
    status: verified
      ? 'verified'
      : pull.merged
        ? 'awaiting_verified_deployment'
        : pull.state === 'closed'
          ? 'closed'
          : review === 'approved'
            ? 'awaiting_merge'
            : review === 'changes_requested'
              ? 'changes_requested'
              : 'awaiting_review',
    checks: checks ?? null,
    deploymentConfirmed,
    url: s.url,
    prUrl: 'https://github.com/' + s.repo + '/pull/' + pr.number,
  };
}
