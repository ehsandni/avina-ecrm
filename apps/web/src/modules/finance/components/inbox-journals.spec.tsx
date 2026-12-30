import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FinanceInboxItemV1 as Item } from '@nora/contracts';
import { InboxJournals, journalScope } from './inbox-journals';

vi.mock('../finance-fiscal-context', () => ({
  useFinanceFiscalContext: () => ({
    period: { id: 'period', title: '۱۴۰۵' },
    data: { bookId: 'book' },
    key: 'ctx',
  }),
}));
vi.mock('@/modules/iam/access-context', () => ({
  useRouteAccess: () => () => true,
  useAccessPermissions: () => [
    'finance.journal.read',
    'finance.journal.create',
    'finance.read',
  ],
}));
const item = {
  id: 'sale',
  source: 'SALES',
  sourceContextReference: 'contract',
  financeVersion: 1,
} as Item;
const ticket = {
  kind: 'TICKET_PAYABLE',
  id: 'purchase',
  source: 'TICKET',
  currency: 'IRR',
  amount: '1250000',
  occurredAt: '2026-12-19T00:00:00Z',
};
function render(items: unknown[], target = item) {
  const client = new QueryClient();
  client.setQueryData(
    [
      'accounting',
      'financial-events',
      'book',
      'ctx',
      journalScope(target),
      '',
      target.financeVersion,
    ],
    { items, nextCursor: null },
  );
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <InboxJournals item={target} />
    </QueryClientProvider>,
  );
}
it('offers one manual purchase, distinguishes inventory and does not invent a payment', () => {
  const html = render([ticket]);
  expect(html).toContain('1,250,000 IRR');
  expect(html).toContain('کل خرید ظرفیت بلیت');
  expect(html).toContain('رویداد پرداختی در این دوره وجود ندارد');
  expect(html.match(/تنظیم و ایجاد سند/g)).toHaveLength(1);
  expect(html).toContain('فروش قرارداد');
  expect(html).toContain('دریافت مشتری');
});
it('links the numbered journal and blocks duplicate, daily and voided actions', () => {
  const html = render([
    {
      ...ticket,
      journal: { bookId: 'book', id: 'j1', status: 'POSTED', number: 25 },
    },
    { ...ticket, id: 'daily', dailyPosting: true },
    { ...ticket, id: 'void', kind: 'CUSTOMER_RECEIPT', voided: true },
  ]);
  expect(html).toContain('مشاهده سند 25');
  expect(html).toContain('journalId=j1');
  expect(html).toContain('پیگیری ثبت روزانه');
  expect(html).toContain('باطل‌شده');
  expect(html).not.toContain('تنظیم و ایجاد سند');
});
it('targets the exact cost revision for both review and payment rows and recovers only approved purchases', () => {
  const review = {
    id: 'r',
    purchaseReview: { sourceType: 'TICKET' },
    sourceReference: 'cost',
    sourceContextReference: 'request',
    status: 'APPROVED',
  } as Item;
  expect(journalScope(review)).toEqual({
    inboxSource: 'TICKET',
    inboxIds: 'cost',
  });
  expect(
    journalScope({
      ticketPurchase: {},
      sourceContextReference: 'cost',
    } as Item),
  ).toEqual(journalScope(review));
  expect(render([], review)).toContain('آماده‌سازی خرید تأییدشده');
  expect(render([], { ...review, status: 'REJECTED' })).not.toContain(
    'آماده‌سازی خرید تأییدشده',
  );
  expect(
    journalScope({
      reservationPurchase: {
        lines: [{ purchaseId: 'a' }, { purchaseId: 'b' }],
      },
    } as unknown as Item),
  ).toEqual({ inboxSource: 'SERVICE', inboxIds: 'a,b' });
});

it('explains refresh and distinguishes a receipt from an absent sale', () => {
  const html = render([
    {
      ...ticket,
      id: 'receipt',
      kind: 'CUSTOMER_RECEIPT',
      source: 'SALES',
      lastError: 'قاعده مصوب برای این رویداد تنظیم نشده است.',
    },
  ]);
  expect(html).toContain('۱۴۰۵');
  expect(html).toContain('تازه‌سازی فقط وضعیت اسناد');
  expect(html).toContain('تأیید قرارداد و تأیید مالی دریافت');
  expect(html).toContain('وجه دریافتی یا تخصیص آن');
  expect(html).toContain('می‌توانید سند را دستی');
  expect(html.match(/تنظیم و ایجاد سند/g)).toHaveLength(1);
  expect(html).toContain('reports?bookId=book&amp;daily=inbox#daily-posting');
});

it('keeps cancelled receipts visible without suggesting a missing sale or a purchase confirmation', () => {
  const target = {
    ...item,
    receiptContext: {
      customerId: 'customer',
      contractCancelled: true,
      paymentReference: 'R-1',
    },
  };
  const entry = {
    ...ticket,
    kind: 'CUSTOMER_RECEIPT',
    source: 'SALES',
    lastError: 'قاعده مصوب برای این رویداد تنظیم نشده است.',
  };
  const html = render([entry], target);
  expect(html).toContain('پیش از صدور دستی سند');
  expect(html).not.toContain('تأیید خرید را بررسی کنید');
  expect(html).not.toContain('قاعده خودکار تعریف نشده است');
  const voided = render([{ ...entry, voided: true }], target);
  expect(voided).toContain('باطل‌شده');
  expect(voided).not.toContain('پیش از صدور دستی سند');
});
