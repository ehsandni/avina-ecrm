import { FinanceInboxApiError } from '../api/finance-inbox-api';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type {
  AccountingFinancialEventV1,
  AccountingSnapshotV1,
} from '@nora/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  AccountingFinancialEvents,
  FinancialEventEditor,
  eventSide,
  changeEventAccount,
} from './accounting-financial-events';

vi.mock('@/i18n/link', () => ({
  default: ({ children, ...props }: ComponentProps<'a'>) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('@/modules/iam/access-context', () => ({
  useRouteAccess: () => () => true,
  useTabAccess: () => () => true,
  useScreenAccess: () => () => true,
  useAccessPermissions: () => [
    'finance.read',
    'finance.journal.read',
    'finance.journal.create',
    'finance.account.manage',
  ],
}));
const book = {
  book: { id: 'book', baseCurrency: 'IRR' },
  periods: [],
  accounts: [],
  details: [],
  configurations: [],
} as unknown as AccountingSnapshotV1;
const event: AccountingFinancialEventV1 = {
  id: 'source-event',
  source: 'SALES',
  kind: 'CUSTOMER_RECEIPT',
  requestId: 'source-contract',
  reference: 'manual-receipt',
  amount: '1234567890123456.0001',
  currency: 'USD',
  occurredAt: '2026-10-18T08:00:00Z',
  createdAt: '2026-10-18T08:00:01Z',
  lastError: null,
  journal: null,
};
function render(items: AccountingFinancialEventV1[], denied = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(['accounting', 'financial-events', 'book', '', false], {
    version: 1,
    items,
    nextCursor: null,
  });
  client.setQueryData(
    ['accounting', 'financial-events-reconciliation', 'book'],
    { version: 1, rows: [] },
  );
  if (denied)
    client
      .getQueryCache()
      .find({
        queryKey: ['accounting', 'financial-events', 'book', '', false],
      })!
      .setState({
        error: new FinanceInboxApiError('دسترسی تغییر کرده است.', 403),
        status: 'error',
      });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <AccountingFinancialEvents book={book} busy={false} run={vi.fn()} />
    </QueryClientProvider>,
  );
}
describe('financial source accounting screen', () => {
  it('shows the exact source decimal, currency, manual receipt and missing-rule reason', () => {
    const html = render([
      { ...event, lastError: 'قاعده مصوب تنظیم نشده است.' },
    ]);
    expect(html).toContain(event.amount);
    expect(html).toContain('USD');
    expect(html).toContain('manual-receipt');
    expect(html).toContain('قاعده مصوب تنظیم نشده است.');
    expect(html).toContain('تنظیم و ایجاد سند');
    expect(html).not.toContain('role="dialog"');
  });
  it('links the actual existing journal instead of offering a second creation', () => {
    const html = render([
      {
        ...event,
        references: {
          contracts: [{ id: 'source-contract', number: '00025' }],
          journals: [
            {
              id: 'actual-journal',
              bookId: 'actual-book',
              periodId: 'old-year',
              number: 17,
              documentDate: '2025-10-01',
              status: 'POSTED',
            },
          ],
        },
        journal: {
          id: 'actual-journal',
          bookId: 'actual-book',
          status: 'POSTED',
        },
      },
    ]);
    expect(html).toContain('aria-label="مشاهده سند 17"');
    expect(html).toContain('aria-label="مشاهده قرارداد 00025"');
    expect(html).not.toContain('/documents/list?');
    expect(html).toContain('ثبت نهایی');
    expect(html).not.toContain('تنظیم و ایجاد سند');
  });
  it('hides cached amounts and receipts when current authorization is denied', () => {
    const html = render([event], true);
    expect(html).not.toContain(event.amount);
    expect(html).not.toContain('manual-receipt');
    expect(html).toContain('دسترسی به اطلاعات این دفتر');
  });
  it('does not fabricate financial rows for an empty book', () => {
    const html = render([]);
    expect(html).toContain('رویداد مالی جدیدی ثبت نشده است.');
    expect(html).not.toContain('manual-receipt');
  });
});

describe('guided financial event editor', () => {
  const local = { ...event, currency: 'IRR' };
  const account = {
    id: 'ar',
    bookId: 'book',
    active: true,
    level: 'SUBSIDIARY',
    permanent: true,
    nature: 'DEBIT',
    attributes: {
      detailLevels: ['4', '5', '9'],
      detailLevelLimit: '9',
      detail4TypeIds: ['customer'],
      detail4Required: true,
      detail5TypeId: 'bank',
      detail9TypeIds: ['project'],
    },
  };
  const detail = {
    id: 'customer1',
    bookId: 'book',
    typeId: 'customer',
    active: true,
  };
  const chart = {
    ...book,
    accounts: [
      account,
      {
        ...account,
        id: 'liability',
        nature: 'CREDIT',
        attributes: { detailLevels: [] },
      },
      {
        ...account,
        id: 'wrong',
        nature: 'CREDIT',
        attributes: { revaluable: true },
      },
      {
        ...account,
        id: 'fx',
        permanent: false,
        attributes: { multiCurrency: true },
      },
      { ...account, id: 'other', bookId: 'other' },
      { ...account, id: 'closed', active: false },
    ],
    details: [
      detail,
      { ...detail, id: 'disabled', active: false },
      { ...detail, id: 'other', bookId: 'other' },
      { ...detail, id: 'bank1', typeId: 'bank' },
      { ...detail, id: 'pr1', typeId: 'project' },
    ],
    fxRates: [],
  } as unknown as AccountingSnapshotV1;
  function editor(kind: string, currency = 'IRR') {
    return renderToStaticMarkup(
      <FinancialEventEditor
        manual
        book={chart}
        selected={{ ...local, kind, currency }}
        busy={false}
        close={vi.fn()}
        refresh={vi.fn()}
        run={vi.fn()}
        onNotice={vi.fn()}
      />,
    );
  }
  it('starts with type and two labelled accounts, without premature details or rule creation', () => {
    const html = editor('CUSTOMER_RECEIPT');
    expect(html).toContain('معین بدهکار');
    expect(html).toContain('معین بستانکار');
    expect(html).toContain('بانک یا صندوق دریافت‌کننده');
    expect(html.match(/placeholder="جست‌وجوی کد یا عنوان معین"/g)).toHaveLength(
      2,
    );
    expect(html).not.toContain('تفصیلی 4');
    expect(html).not.toContain('ذخیره قاعده');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>ایجاد پیش‌نویس رویداد/);
  });
  it.each([
    ['TICKET_PAYABLE', 'بدهی به کارگزار'],
    ['TICKET_PAYMENT', 'بانک یا صندوق پرداخت‌کننده'],
    ['SALES_CONTRACT_CONFIRMED', 'تعهد ارائه خدمت'],
  ])('guides %s', (kind, hint) => {
    expect(editor(kind)).toContain(hint);
  });
  it('reports missing approved rates and respects carried allocations', () => {
    expect(editor('CUSTOMER_RECEIPT', 'USD')).toContain('نرخ مصوب وجود ندارد');
    expect(editor('RECEIPT_ALLOCATION')).not.toContain('معین بدهکار');
  });
  it('respects legacy and multi-type levels, active book and mandatory details', () => {
    const side = (id: string) =>
      eventSide(
        chart,
        local,
        { debitAccountId: 'ar', debitDetail4Id: id },
        'debit',
      );
    expect(
      side('').fields.map((f) => [f.level, f.details.map((d) => d.id)]),
    ).toEqual([
      [4, ['customer1']],
      [5, ['bank1']],
      [9, ['pr1']],
    ]);
    expect(side('').ready).toBe(false);
    expect(side('bank1').ready).toBe(false);
    expect(side('customer1').ready).toBe(true);
    expect(
      eventSide(chart, local, { creditAccountId: 'liability' }, 'credit')
        .fields,
    ).toEqual([]);
  });
  it('uses the sale account constraints and the foreign currency flag', () => {
    const sale = { ...local, kind: 'SALES_CONTRACT_CONFIRMED' };
    expect(
      eventSide(chart, sale, {}, 'credit').accounts.map((a) => a.id),
    ).toEqual(['liability']);
    expect(
      eventSide(chart, sale, {}, 'debit').accounts.map((a) => a.id),
    ).toEqual(['ar']);
    expect(
      eventSide(chart, event, {}, 'debit').accounts.map((a) => a.id),
    ).toEqual(['fx']);
  });
  it('removes all stale detail IDs on only the changed side', () => {
    const m = {
      debitAccountId: 'ar',
      debitDetail4Id: 'customer1',
      debitDetail12Id: 'x',
      creditDetail4Id: 'bank1',
      typeId: 'type',
    };
    expect(changeEventAccount(m, 'debit', 'ar')).toBe(m);
    expect(changeEventAccount(m, 'debit', 'liability')).toEqual({
      debitAccountId: 'liability',
      creditDetail4Id: 'bank1',
      typeId: 'type',
    });
  });
});
