import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type {
  AccountingSnapshotV1,
  DailyPostingRegister,
} from '@nora/contracts';
import { DailyPostingPanel } from './daily-posting-panel';

const route = vi.hoisted(() => ({ daily: 'errors' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(route),
}));
vi.mock('../finance-fiscal-context', () => ({
  useFinanceFiscalContext: () => ({ key: 'year', loading: false }),
}));
const book = {
  book: { id: 'b', title: 'دفتر آزمایشی', baseCurrency: 'IRR' },
  accounts: [],
  details: [],
  configurations: [],
} as unknown as AccountingSnapshotV1;
function render(permissions: string[], denied = false) {
  const client = new QueryClient();
  const key = [
    'accounting',
    'daily-posting',
    'b',
    'year',
    route.daily === 'errors' ? 'ISSUES' : '',
    '',
    1,
    '',
  ];
  const data = {
    permissions,
    page: 1,
    total: 1,
    policy: null,
    rules: [],
    runs: [],
    postingKinds: ['CUSTOMER_RECEIPT'],
    items: [
      {
        id: 'one',
        kind: 'CUSTOMER_RECEIPT',
        category: 'FUNDS',
        state: 'ERROR',
        targetDate: '2026-03-21',
        amount: '1234000',
        currency: 'IRR',
        contractNumber: 'TEST-7654',
      },
    ],
  } as unknown as DailyPostingRegister;
  client.setQueryData(key, data);
  if (denied)
    client
      .getQueryCache()
      .find({ queryKey: key })!
      .setState({
        error: new Error('مجوز این دفتر تغییر کرده است.'),
        status: 'error',
      });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <DailyPostingPanel book={book} busy={false} run={vi.fn()} />
    </QueryClientProvider>,
  );
}
it('opens accounting errors directly and shows rules only to a finance manager with approval rights', () => {
  const read = render(['finance.journal.read']);
  expect(read).toContain('TEST-7654');
  expect(read).toContain('۲۳:۳۰ به وقت تهران');
  expect(read).toContain('به‌روزرسانی کارتابل');
  expect(
    render(['finance.account.manage', 'finance.journal.approve']),
  ).toContain('value="Asia/Tehran"');
  expect(read).toContain('خطای عملیات');
  expect(read).not.toContain('ذخیره تنظیمات دفتر');
  expect(
    render(['finance.account.manage', 'finance.journal.approve']),
  ).toContain('ذخیره تنظیمات دفتر');
});
it('hides cached operations when book access is revoked', () => {
  const html = render([], true);
  expect(html).toContain('مجوز این دفتر تغییر کرده است.');
  expect(html).not.toContain('TEST-7654');
});

it('opens daily posting from a contract without forcing the errors filter', () => {
  route.daily = 'inbox';
  try {
    const html = render(['finance.journal.read']);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('TEST-7654');
    expect(html).not.toContain('ذخیره تنظیمات دفتر');
  } finally {
    route.daily = 'errors';
  }
});
