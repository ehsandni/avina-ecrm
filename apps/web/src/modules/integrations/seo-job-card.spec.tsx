import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { linkResolutionCommand, SeoJobCard } from './components/seo-job-card';
import { recentSeoTasks, SiteChat } from './components/seo-workspace';
import {
  chatCommand,
  workflowLabels,
  type SeoJob,
  type SeoSite,
} from './api/seo';

const site: SeoSite = {
  site: 'nss',
  name: 'نیایش سیر سحر',
  capabilities: ['read', 'draft', 'publish'],
  paused: false,
};
const draft: SeoJob = {
  id: 'review-id',
  state: 'review',
  action: 'chat',
  message: 'مقاله',
  created_at: '2026-12-01T10:00:00Z',
  result: {
    reviewable: true,
    item: {
      resourceId: '1',
      version: 'v2',
      url: 'https://niyayeshseir.ir/articles/a',
      data: { title: 'عنوان تازه', body: 'متن', state: 'draft' },
    },
    before: {
      resourceId: '1',
      version: 'v1',
      url: '',
      data: { title: 'عنوان قبلی' },
    },
  },
};
function card(job: SeoJob, scope = site) {
  return renderToStaticMarkup(
    <SeoJobCard
      site={scope}
      job={job}
      busy={false}
      submit={vi.fn()}
      select={vi.fn()}
    />,
  );
}
it('offers a reviewed same-brand replacement scoped to the precise unresolved finding', () => {
  const finding = {
    issue: 'broken_link',
    url: 'https://niyayeshseir.ir/articles/a',
    target: 'https://niyayeshseir.ir/tours/old',
  };
  const job = { ...draft, action: 'audit', result: { findings: [finding] } };
  expect(card(job)).toContain('پیش‌نمایش اصلاح');
  expect(card(job, { ...site, capabilities: ['read'] })).not.toContain(
    'پیش‌نمایش اصلاح',
  );
  expect(linkResolutionCommand(site, job.id, finding, '/tours/new')).toEqual({
    action: 'resolveLink',
    message: 'پیش‌نمایش اصلاح لینک',
    sourceJobId: job.id,
    url: finding.url,
    fromUrl: finding.target,
    toUrl: 'https://niyayeshseir.ir/tours/new',
  });
  expect(
    linkResolutionCommand(
      site,
      job.id,
      finding,
      'https://ghestiroo.ir/tours/new',
    ),
  ).toBeNull();
  expect(
    linkResolutionCommand(site, job.id, finding, finding.target),
  ).toBeNull();
  expect(
    linkResolutionCommand(
      site,
      job.id,
      { ...finding, issue: 'empty_title' },
      '/tours/new',
    ),
  ).toBeNull();
});
it('distinguishes configured Google credentials from the recorded branch catalog receipt for a read-only user', () => {
  const scoped = {
    ...site,
    capabilities: ['read'],
    readiness: {
      adapterConfigured: true,
      modelConfigured: false,
      searchConfigured: true,
      analyticsConfigured: false,
      catalogCurrent: false,
      deliveredRevision: 'r-17',
      deliveredAt: '2026-12-01T10:00:00Z',
    },
  };
  const html = renderToStaticMarkup(
    <SiteChat site={scoped} refreshSites={vi.fn()} />,
  );
  expect(html).toContain('niyayeshseir.ir');
  expect(html).toContain('بررسی صفحات');
  expect(html).toContain('پیکربندی ناقص');
  expect(html).toContain('۳ مورد نیازمند بررسی');
  expect(html).toContain('آخرین تحویل ثبت‌شده در روبی');
  expect(html).toContain('تحویل نسخهٔ جاری تأیید نشده');
  expect(html).toContain('r-17');
  expect(html).toContain('2026-12-01T10:00:00Z');
  expect(html).not.toContain('توقف نوشتن این سایت');
  const pending = renderToStaticMarkup(
    <SiteChat
      site={{
        ...scoped,
        readiness: {
          ...scoped.readiness,
          deliveredAt: null,
          deliveredRevision: '0',
        },
      }}
      refreshSites={vi.fn()}
    />,
  );
  expect(pending).toContain('رسید تحویل هنوز ثبت نشده');
  expect(pending).not.toContain('نسخهٔ تحویل‌شده');
});
it('binds chat approvals and revisions to the exact selected version', () => {
  expect(chatCommand(' منتشر کن ', site, draft.id, [draft])).toMatchObject({
    action: 'publish',
    sourceJobId: draft.id,
    expectedVersion: 'v2',
  });
  expect(
    chatCommand('عنوان را بهتر کن', site, draft.id, [draft]),
  ).toMatchObject({
    action: 'chat',
    sourceJobId: draft.id,
    expectedVersion: 'v2',
  });
  expect(chatCommand('پیش‌نویس بنویس', site, '', [])).toEqual({
    action: 'chat',
    message: 'پیش‌نویس بنویس',
  });
  expect(() => chatCommand('منتشر کن', site, '', [])).toThrow();
  expect(() =>
    chatCommand('منتشر کن', { ...site, paused: true }, draft.id, [draft]),
  ).toThrow();
  expect(() =>
    chatCommand('منتشر کن', { ...site, capabilities: ['read'] }, draft.id, [
      draft,
    ]),
  ).toThrow();
  expect(() => chatCommand('ویرایش کن', site, 'stale-id', [draft])).toThrow();
});
it('shows the to-be-approved version and brand, without presenting the draft as a live URL', () => {
  const html = card(draft);
  expect(html).toContain('عنوان قبلی');
  expect(html).toContain('عنوان تازه');
  expect(html).toContain('تأیید و انتشار برای');
  expect(html).not.toContain('href="https://niyayeshseir.ir/articles/a"');
  expect(card(draft, { ...site, capabilities: ['read'] })).not.toContain(
    'تأیید و انتشار برای',
  );
});
it('only exposes verified public links to this brand', () => {
  const item = {
    ...draft.result!.item!,
    data: { state: 'published', title: 'عنوان' },
  };
  expect(card({ ...draft, result: { verified: true, item } })).toContain(
    'href="https://niyayeshseir.ir/articles/a"',
  );
  expect(card({ ...draft, result: { verified: false, item } })).not.toContain(
    'href=',
  );
  expect(
    card({
      ...draft,
      result: {
        verified: true,
        item: { ...item, url: 'https://ghestiroo.ir/articles/a' },
      },
    }),
  ).not.toContain('href=');
});
it('labels missing measurements and prevents unauthorized per-page rollback', () => {
  const html = card({
    ...draft,
    result: {
      repairs: [
        {
          resourceId: '1',
          url: '/articles/example',
          newVersion: 'v3',
          verified: false,
        },
      ],
      periods: [
        {
          startDate: '2026-11-01',
          endDate: '2026-11-27',
          analytics: { status: 'unknown' },
        },
      ],
    },
  });
  expect(html).toContain('تأیید نشده');
  expect(html).not.toContain('بازگردانی اصلاح این صفحه');
});
it('displays the retrieved evidence in the article approval card', () => {
  const ref = {
    id: 1,
    title: 'Official visitor guide',
    publisher: 'japan.travel',
    url: 'https://www.japan.travel/en/',
    checkedAt: '2026-12-02T00:00:00Z',
    quote: 'Excerpt from the official visitor guide.',
  };
  const html = card({
    ...draft,
    result: { ...draft.result, researchSources: [ref] },
  });
  for (const text of [ref.url, ref.quote, ref.title, ref.publisher])
    expect(html).toContain(text);
});

it('exposes all ten provider workflows only for an enabled brand and labels partial evidence', () => {
  const render = (enabled: boolean) =>
    renderToStaticMarkup(
      <SiteChat
        site={{ ...site, providerWorkflows: enabled }}
        refreshSites={() => {}}
      />,
    );
  expect(render(false)).not.toContain('گردش‌کارهای سئو');
  for (const name of Object.values(workflowLabels))
    expect(render(true)).toContain(name);
  const html = card({
    ...draft,
    state: 'unverified',
    result: {
      providerWorkflow: 'technical',
      providerChecks: [
        { provider: 'CrawlSEO', status: 'unavailable', at: '2025-03-01' },
      ],
      observationCount: 0,
    },
  });
  expect(html).toContain('بخشی از داده‌ها در دسترس نیست');
  expect(html).toContain('CrawlSEO');
});

it('shows linked landing pages and opens the correct Search Console property for query details', () => {
  const html = card({
    ...draft,
    result: {
      periods: [
        {
          startDate: '2026-11-01',
          endDate: '2026-11-30',
          search: {
            status: 'observed',
            queryStatus: 'unavailable',
            searchConsoleProperty: 'sc-domain:niyayeshseir.ir',
            pages: [
              {
                keys: ['https://niyayeshseir.ir/tours'],
                clicks: 6,
                impressions: 24,
              },
            ],
          },
        },
      ],
    },
  });
  expect(html).toContain('صفحات جست‌وجو');
  expect(html).toContain('مشاهدهٔ عبارت‌های جست‌وجو در سرچ کنسول');
  expect(html).toContain('resource_id=sc-domain%3Aniyayeshseir.ir');
});

it('reports an unknown monthly conversion change when GA returns no event rows', () => {
  const month = (startDate: string, clicks: number) => ({
    startDate,
    endDate: startDate,
    search: {
      status: 'observed',
      pages: [{ keys: [], clicks, impressions: 4 }],
    },
    analytics: { status: 'observed', keyEvents: { status: 'observed' } },
  });
  const html = card({
    ...draft,
    result: {
      providerWorkflow: 'monthly',
      periods: [month('2025-03-01', 3), month('2025-02-01', 1)],
    },
  });
  expect(html).toContain('تغییر نسبت به ماه قبل');
  expect(html).toContain('نامشخص');
});

it('applies the status filter within the latest ten tasks', () => {
  const jobs = Array.from({ length: 12 }, (_, i) => ({
    ...draft,
    id: String(i),
    state: i >= 9 ? 'review' : 'done',
  }));
  expect(recentSeoTasks(jobs, '')).toEqual(jobs.slice(0, 10));
  expect(recentSeoTasks(jobs, 'review').map((job) => job.id)).toEqual(['9']);
});
