import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RequestFields, RequestProgress } from './request-progress';
import { expect, it } from 'vitest';
import { requestStage } from './request-progress';
it('uses the reviewer role and respects terminal and revision states', () => {
  const row = {
    recipientName: 'Reviewer',
    destinationUnit: 'منابع انسانی',
    status: 'NEW',
    leave: {
      mode: 'روزانه' as const,
      from: '2026-10-10',
      to: '2026-10-10',
      reason: '',
    },
  };
  expect(requestStage(row).label).toBe('در انتظار تأیید مدیر منابع انسانی');
  expect(requestStage({ ...row, status: 'APPROVED' }).tone).toBe('done');
  expect(requestStage({ ...row, status: 'REJECTED' }).tone).toBe('stop');
  expect(requestStage({ ...row, status: 'NEEDS_REVISION' }).tone).toBe(
    'revision',
  );
});

it('renders structured leave details and stops tracking on rejection', () => {
  const row = {
    id: '1',
    trackingNumber: '',
    subject: '',
    description: 'Example',
    destinationUnit: null,
    priority: '',
    nextActionAt: '',
    updatedAt: '',
    direction: 'outgoing' as const,
    senderName: 'Test',
    recipientName: 'Reviewer',
    status: 'NEW',
    leave: {
      mode: 'روزانه' as const,
      from: '2026-10-10',
      to: '2026-10-10',
      reason: 'Reason',
    },
  };
  const fields = renderToStaticMarkup(createElement(RequestFields, { row }));
  expect(fields.indexOf('جانشین احتمالی')).toBeLessThan(
    fields.indexOf('از تاریخ'),
  );
  expect(fields.indexOf('تا تاریخ')).toBeLessThan(fields.indexOf('دلیل مرخصی'));
  expect(fields.match(/<dt /g)?.length).toBeGreaterThan(4);
  expect(
    renderToStaticMarkup(createElement(RequestProgress, { row })),
  ).toContain('aria-current="step"');
  expect(
    renderToStaticMarkup(
      createElement(RequestProgress, { row: { ...row, status: 'REJECTED' } }),
    ),
  ).not.toContain('نتیجه نهایی');
});
