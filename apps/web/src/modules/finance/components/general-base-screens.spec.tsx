import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { AccountingSnapshotV1 } from '@nora/contracts';
import type { MasterDataRecord } from '@nora/contracts';
import { currencySymbolCatalogue } from '../accounting-currency-symbols';
import {
  currencyCell,
  currencyListColumns,
  fetchCurrencyRegister,
} from './general-currency-register';
import { masterDataApi } from '@/modules/master-data/api/client';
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
  it('keeps all 56 reference signs individually selectable with named labels', () => {
    expect(
      new Set(currencySymbolCatalogue.map(([symbol]) => symbol)).size,
    ).toBe(56);
    expect(
      currencySymbolCatalogue.every(([, name]) => name.trim().length > 0),
    ).toBe(true);
    expect(
      currencySymbolCatalogue.find(([symbol]) => symbol === '〒')?.[1],
    ).toContain('پستی');
    expect(
      currencySymbolCatalogue.find(([symbol]) => symbol === '€')?.[2],
    ).toBe('EUR');
  });
  it('lists Persian denominations and all seven fields, preserving legacy codes and zero precision', () => {
    location.query = '';
    const client = new QueryClient();
    const row: MasterDataRecord = {
      id: 'coin',
      name: 'ربع سکه',
      code: 'XAQ',
      resource: 'currencies',
      status: 'active',
      version: 1,
      createdAt: '',
      updatedAt: '',
      attributes: {
        abbreviation: 'ربع',
        exchangeUnit: 1,
        decimalDigits: 0,
        roundingMethod: 'UP',
        symbol: '¤',
      },
    };
    client.setQueryData(['accounting', 'general-currencies', true], [row]);
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <GeneralCurrencyPage list />
      </QueryClientProvider>,
    );
    for (const [, label] of currencyListColumns) expect(html).toContain(label);
    for (const text of ['ربع سکه', '>ربع<', 'گرد کردن به سمت بالا'])
      expect(html).toContain(text);
    expect(currencyCell(row, 'decimalDigits')).toBe('0');
    expect(currencyCell({ ...row, attributes: {} }, 'abbreviation')).toBe(
      'XAQ',
    );
    client.clear();
  });
  it('reads every directory page through the accounting projection for restricted users', async () => {
    const row = { id: 'first' } as MasterDataRecord;
    const spy = vi
      .spyOn(masterDataApi, 'list')
      .mockResolvedValueOnce({
        data: [row],
        meta: { page: 1, pageSize: 100, total: 101 },
      })
      .mockResolvedValueOnce({
        data: [{ ...row, id: 'last' }],
        meta: { page: 2, pageSize: 100, total: 101 },
      });
    try {
      const signal = new AbortController().signal;
      expect(
        (await fetchCurrencyRegister(false, signal)).map((r) => r.id),
      ).toEqual(['first', 'last']);
      expect(spy).toHaveBeenLastCalledWith(
        'currencies',
        expect.objectContaining({ page: 2, status: 'active' }),
        'accounting',
        signal,
      );
    } finally {
      spy.mockRestore();
    }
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
