import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { AccountingSnapshotV1 } from '@nora/contracts';
import { GeneralCurrencyPage } from './general-base-currency';
import { GeneralDefinitions } from './general-base-definitions';
import { GeneralRates } from './general-base-rates';

const { location, actor } = vi.hoisted(() => ({
  location: { query: '' },
  actor: { userId: 'maker' },
}));
vi.mock('@/components/ui/date-picker', () => ({
  DatePicker: ({ value }: { value: string }) => (
    <input type="date" value={value} readOnly />
  ),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(location.query),
}));
vi.mock('@/modules/iam/access-context', () => ({
  useRouteAccess: () => () => true,
  useAccessActor: () => actor,
  useAccessPermissions: () => [
    'finance.account.manage',
    'finance.journal.approve',
    'master_data.read',
    'master_data.create',
  ],
}));
const book = {
  book: { id: 'book-a', baseCurrency: 'IRR', title: 'دفتر آزمایشی' },
  accounts: [],
  details: [],
  configurations: [],
  fxRates: [],
} as unknown as AccountingSnapshotV1;
const run = async () => undefined;

describe('general base accounting screens', () => {
  it('exposes currency metadata with exchange-unit and precision defaults', () => {
    location.query = '';
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <GeneralCurrencyPage list={false} />
      </QueryClientProvider>,
    );
    for (const field of [
      'حروف اختصاری',
      'واحد مبادله',
      'تعداد ارقام اعشار',
      'عنوان واحد فرعی به زبان دوم',
      'گرد کردن به سمت پایین',
      'ذخیره و جدید',
    ])
      expect(html).toContain(field);
  });
  it('shows only parameters of the selected feature type', () => {
    location.query = 'recordId=text';
    const records: AccountingSnapshotV1['configurations'] = [
      {
        id: 'text',
        bookId: 'book-a',
        code: 'TEXT',
        active: true,
        version: 1,
        kind: 'features',
        title: 'Test',
        attributes: { featureType: 'متنی', length: '20', lengthMode: 'حداکثر' },
      },
    ];
    const html = renderToStaticMarkup(
      <GeneralDefinitions
        kind="features"
        book={{ ...book, configurations: records }}
        list={false}
        run={run}
        canSave
      />,
    );
    expect(html).toContain('حداکثر تعداد حروف');
    expect(html).not.toContain('حداقل مقدار');
  });
  it('renders the dated central rate separately from the independently approved book rate', () => {
    location.query = 'currency=EUR&date=2026-01-19';
    const client = new QueryClient();
    client.setQueryData(
      ['accounting', 'journal-currencies', 'book-a'],
      [{ value: 'EUR', label: 'EUR' }],
    );
    client.setQueryData(['accounting', 'reference-rates', 1, 'EUR'], {
      data: [
        {
          id: 'q',
          fromCurrencyCode: 'EUR',
          toCurrencyCode: 'IRR',
          rate: '2543.21',
          status: 'APPROVED',
        },
      ],
      meta: { total: 1 },
    });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <GeneralRates book={book} run={run} />
      </QueryClientProvider>,
    );
    expect(html).toContain('2026-01-19');
    expect(html).toContain('2543.21');
    expect(html).toContain('انتخاب برای دفتر');
    expect(html).toContain('نرخ‌های دفتر');
    client.clear();
  });
});
