import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { SeoJobCard } from './components/seo-job-card';
import { chatCommand, type SeoJob, type SeoSite } from './api/seo';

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
