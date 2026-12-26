import { AccountingStandardCodes } from './accounting-standard-mapping';
import { TooltipProvider } from '@/components/ui/overlays';
import type { ComponentProps, ReactNode } from 'react';
import type * as AccountingOperationsModule from './accounting-operations';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { accountingTaxForms, type AccountingSnapshotV1 } from '@nora/contracts';
import { taxpayerPages } from '../accounting-taxpayer-catalog';
import { accountingTaxRoute } from '../accounting-tax-model';
import { describe, expect, it, vi } from 'vitest';
import {
  AccountingJournalLines,
  emptyJournalLine,
} from './accounting-journal-lines';
import { AccountingWorkspace } from './accounting-workspace';
import { accountingCompletionRoute } from '../accounting-completion-routes';
import { accountingParityDefinitions } from './accounting-parity-definitions';
import { accountingNavigationGroups } from './accounting-navigation-workspace';

vi.mock('@/modules/legal-entities/components/legal-entity-context', () => ({
  useLegalEntityContext: () => ({
    context: { selection: 'NIYAYESH_SEIR_SAHAR' },
  }),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('bookId=book-b'),
  usePathname: () =>
    '/finance/accounting/general-ledger/documents/opening-deployment',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('@/i18n/link', () => ({
  default: ({ children, ...props }: ComponentProps<'a'>) => (
    <a {...props}>{children}</a>
  ),
}));
vi.mock('@/modules/iam/access-context', () => ({
  useAccessActor: () => undefined,
  useAccessPermissions: () => [
    'finance.read',
    'finance.journal.read',
    'finance.journal.create',
    'finance.account.manage',
  ],
  useRouteAccess: () => () => true,
  useTabAccess: () => () => true,
  useScreenAccess: () => () => true,
}));
vi.mock('./accounting-operations', async (original) => ({
  ...(await original<typeof AccountingOperationsModule>()),
  AccountingOperations: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('./accounting-completion-workspace', () => ({
  AccountingCompletionWorkspace: ({
    book,
    route,
  }: {
    book: AccountingSnapshotV1;
    route: string;
  }) => <div data-completion={route} data-book={book.book.id} />,
}));
vi.mock('./accounting-year-end-workspace', () => ({
  AccountingYearEndWorkspace: ({ mode }: { mode: string }) => (
    <div data-year-end={mode} />
  ),
}));
vi.mock('./accounting-advanced-workspace', () => ({
  AccountingAdvancedWorkspace: () => <div data-legacy-settings="true" />,
}));

function render(route: string, failed = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(['accounting', 'books', 'NIYAYESH_SEIR_SAHAR'], {
    books: [{ id: 'book-a' }, { id: 'book-b' }],
    branches: [],
  });
  client.setQueryData(
    ['accounting', 'snapshot', 'book-b', 'NIYAYESH_SEIR_SAHAR'],
    {
      book: { id: 'book-b' },
      periods: [],
      accounts: [],
      details: [],
      configurations: [
        {
          id: 'general-type',
          kind: 'voucher-types',
          active: true,
          title: 'عمومی',
          attributes: {},
        },
        {
          id: 'opening-type',
          kind: 'voucher-types',
          active: true,
          title: 'افتتاحیه استقرار',
          attributes: {},
        },
      ],
      templates: [],
    },
  );
  if (failed)
    client
      .getQueryCache()
      .find({
        queryKey: ['accounting', 'snapshot', 'book-b', 'NIYAYESH_SEIR_SAHAR'],
      })!
      .setState({ status: 'error', error: new Error('Denied') });
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <AccountingWorkspace pathname={'/finance/accounting/' + route} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  client.clear();
  return html;
}

describe('prepared accounting screen integration', () => {
  it('shows the dated reporting quote and independent EUR amount on a USD row', () => {
    const client = new QueryClient();
    const quote = {
      id: 'eur-rate',
      currency: 'EUR',
      rate: '960000',
      status: 'APPROVED',
      validFrom: '2026-01-04',
      validTo: '2026-01-04',
      currencyPolicy: { foreignDigits: 2 },
    };
    const book = {
      book: { id: 'book', baseCurrency: 'IRR' },
      accounts: [
        {
          id: 'cash',
          code: '111006',
          level: 'SUBSIDIARY',
          title: 'FX',
          active: true,
          attributes: { multiCurrency: true },
        },
      ],
      details: [],
      periods: [],
      configurations: [],
      fxRates: [quote],
      detailTypes: [],
      journals: [],
    } as unknown as AccountingSnapshotV1;
    const row = {
      ...emptyJournalLine(),
      accountId: 'cash',
      currency: 'USD',
      rate: '840000',
      foreignAmount: '2.5',
      debit: '2100000',
      credit: '0',
      reportingFxSnapshotId: 'eur-rate',
    };
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <AccountingJournalLines
            book={book}
            rows={[row]}
            readonly={false}
            onChange={() => undefined}
            documentDate="2026-01-04"
            currencyFields={{ visible: true, onToggle: () => undefined }}
          />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    expect(html).toMatch(
      /aria-label="ارز مبنای ردیف 1"[^>]*value="EUR · 960000 IRR · 2026-01-04"/,
    );
    expect(html).toContain('<bdi>2.19</bdi>');
    client.clear();
  });
  it('opens the annotated destination as a regular manual journal', () => {
    const route = 'general-ledger/documents/opening-deployment';
    const html = render(route);
    expect(html).toContain('صدور سند دستی');
    expect(html).toMatch(
      /role="combobox"[^>]*aria-label="نوع سند"[^>]*value="عمومی"/,
    );
    expect(html).toMatch(
      /<button[^>]*disabled[^>]*aria-pressed="false"[^>]*aria-keyshortcuts="Alt\+C"/,
    );
    expect(html).toContain('aria-label="مجموع بدهکار"');
    expect(html).toContain('aria-label="مانده بستانکار"');
    expect(html).toContain('aria-label="افزودن"');
    expect(html).not.toContain('مبلغ به ارز مبنا');
    const items = accountingNavigationGroups.flatMap((group) =>
      group.sections.flatMap((section) => section.items),
    );
    expect(
      items.find((item) => item.href === '/finance/accounting/' + route)?.title,
    ).toBe('صدور سند دستی');
  });
  it('recognizes the general base-information group without accepting arbitrary children', () => {
    const route = 'general/base-information';
    const missing = 'مسیر حسابداری تعریف نشده است';
    expect(render(route)).not.toContain(missing);
    expect(render(route + '/unknown')).toContain(missing);
  });

  it('reaches daily posting from the existing payments report only with a loaded book', () => {
    const route = 'receipts-payments/reports';
    const panel = 'ثبت روزانه و کارتابل خطاهای حسابداری';
    expect(render(route)).toContain(panel);
    expect(render(route, true)).not.toContain(panel);
    expect(render(route + '/unknown')).not.toContain(panel);
  });

  it('keeps standard code actions from submitting the surrounding configuration form', () => {
    const client = new QueryClient();
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <form>
          <AccountingStandardCodes
            bookId="book-b"
            standardId="standard"
            rowId="row"
            readonly={false}
            run={async () => undefined}
          />
        </form>
      </QueryClientProvider>,
    );
    const controls = html.match(/<button\b[^>]*>/g) ?? [];
    expect(controls).toHaveLength(4);
    for (const control of controls) expect(control).toContain('type="button"');
  });

  it('mounts standard mapping and turnover in the authorized book workspace', () => {
    expect(render('general-ledger/reports/legal-reports/mappings')).toContain(
      'جستجوی کد استاندارد',
    );
    expect(render('general-ledger/reports/legal-reports/report')).toContain(
      'گردش داخلی اسناد قطعی',
    );
    expect(
      render('general-ledger/reports/legal-reports/mappings', true),
    ).not.toContain('جستجوی کد استاندارد');
    const items = accountingNavigationGroups.flatMap((group) =>
      group.sections.flatMap((section) => section.items),
    );
    for (const route of ['mappings', 'report', 'formulas', 'validation'])
      expect(
        items.filter(
          (item) =>
            item.href ===
            `/finance/accounting/general-ledger/reports/legal-reports/${route}`,
        ),
      ).toHaveLength(1);
  });
  it('mounts every prepared route with the requested authorized book', () => {
    const routes = accountingParityDefinitions.filter((item) =>
      accountingCompletionRoute(item.route),
    );
    const expected = new Set([
      ...taxpayerPages
        .map((p) => p.route)
        .filter((r) => r !== 'taxpayer-system/settings'),
      ...accountingTaxForms.flatMap((f) =>
        [f.route, accountingTaxRoute(f.route)?.listRoute].filter(
          (r): r is string => !!r,
        ),
      ),
      'general-ledger/reports/chart-structure',
      'general-ledger/reports/journal-lines',
      'general-ledger/reports/journal-browser',
      'general-ledger/reports/electronic-trade-books',
    ]);
    expect(routes.map((r) => r.route).sort()).toEqual([...expected].sort());
    for (const { route } of routes) {
      const html = render(route);
      expect(html).toContain(`data-completion="${route}"`);
      expect(html).toContain('data-book="book-b"');
    }
  });
  it('does not mount the prepared screen after a failed book snapshot', () => {
    expect(render('taxpayer-system/seller-information', true)).not.toContain(
      'data-completion',
    );
  });
  it('preserves existing closing/opening and connection settings handlers', () => {
    for (const mode of ['closing', 'opening', 'final', 'nature-adjustment'])
      expect(render('general-ledger/year-end/' + mode)).toContain(
        `data-year-end="${mode}"`,
      );
    expect(render('taxpayer-system/settings')).toContain(
      'data-legacy-settings',
    );
    expect(render('taxpayer-system/execute')).not.toContain('data-completion');
  });
  it('makes both inherited tax lists reachable without claiming operational support', () => {
    const items = accountingNavigationGroups.flatMap((g) =>
      g.sections.flatMap((s) => s.items),
    );
    for (const key of ['tax-parties', 'aggregate-history']) {
      const route = 'tax-accounting/vat/lists/' + key;
      expect(
        items.filter((i) => i.href === '/finance/accounting/' + route),
      ).toHaveLength(1);
      expect(
        accountingParityDefinitions.find((i) => i.route === route)?.support,
      ).toBe('dependency');
    }
    for (const route of ['taxpayer-system/cancellation-invoice'])
      expect(
        accountingParityDefinitions.find((i) => i.route === route)?.support,
      ).toBe('dependency');
  });
});
