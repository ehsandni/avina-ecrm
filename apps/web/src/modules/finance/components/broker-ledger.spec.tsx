import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { BrokerLedger, BrokerLedgerContent } from './broker-ledger';
import { FinanceInboxApiError } from '../api/finance-inbox-api';

const key = ['broker-ledger', undefined, '', '', '', 1];
const empty = { brokers: [], rows: [], balances: [], hasNext: false };

function render(client: QueryClient, open = true) {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      {open ? <BrokerLedgerContent open /> : <BrokerLedger />}
    </QueryClientProvider>,
  );
}

it('starts collapsed without loading transfers or displaying controls', () => {
  const client = new QueryClient();
  const html = render(client, false);
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('گردش کارگزاران و مانده خریدها');
  expect(html).not.toContain('بررسی حواله‌ها، رسیدها و مانده هر کارگزار');
  expect(html).not.toContain('<input');
  expect(client.isFetching()).toBe(0);
});

it('distinguishes loading from empty results without headers or inactive pagers', () => {
  const client = new QueryClient();
  expect(render(client)).toContain('در حال دریافت گردش');
  client.setQueryData(key, empty);
  const html = render(client);
  expect(html).toContain('حواله‌ای ثبت نشده است');
  expect(html).toContain('جستجوی کارگزار');
  expect(html).toContain('انتخاب کارگزار');
  expect(html).toContain('جستجو در حواله‌ها');
  expect(html).not.toContain('<table');
  expect(html).not.toContain('صفحه بعد');
});

it('keeps contract and receipt links, exact decimals and pending status on separate transfers', () => {
  const client = new QueryClient();
  const first = {
    id: 'transfer1',
    broker: { name: 'کارگزار اول', id: 'a' },
    office: 'نمونه',
    currency: 'USD',
    amount: '456.50',
    sentAt: '2026-12-10',
    receivedAt: '2026-12-11',
    receiptId: 'rc1',
    receiptNumber: 'R-100',
    bill: {
      total: '9007199254740993.99',
      remaining: '1234.99',
      currency: 'USD',
    },
    references: { contracts: [{ number: '222', id: 'c' }], journals: [] },
  };
  client.setQueryData(key, {
    ...empty,
    brokers: [first.broker],
    rows: [
      first,
      {
        ...first,
        id: 'transfer2',
        receivedAt: null,
        receiptId: null,
        receiptNumber: null,
        amount: '121.22',
      },
    ],
    hasNext: true,
  });
  const html = render(client);
  expect(html).toContain('9,007,199,254,740,993.99');
  expect(html).toContain('1,234.99');
  expect(html).toContain('مشاهده قرارداد 222');
  expect(html).toContain('/documents?document=rc1');
  expect(html).toContain('در انتظار رسید');
  expect(html.match(/456\.50/g)).toHaveLength(2);
  expect(html.match(/121\.22/g)).toHaveLength(1);
  expect(html).toContain('صفحه بعد');
});
it('shows a permission error with retry instead of empty results', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retryOnMount: false } },
  });
  await client.prefetchQuery({
    queryKey: key,
    retry: false,
    queryFn: async () => {
      throw new FinanceInboxApiError('blocked', 403);
    },
  });
  const html = render(client);
  expect(html).toContain('در این دفتر مجاز نیست');
  expect(html).toContain('تلاش دوباره');
  expect(html).not.toContain('حواله‌ای ثبت نشده است');
});
