'use client';
import { SalesCoupons } from './sales-coupons';
import { WebsiteContractPayments } from './website-contract-payments';
import { showActionFailure, showToast } from '@/components/ui/toast';
import { downloadFailed, downloadStarted } from '@/components/ui/file-feedback';
import { FloatingContractPurchaseDialog } from './floating-contract-purchase-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import {
  canSelfServeSalesContract,
  canViewSalesListProfit,
} from '@nora/contracts';
import { useAccessActor, useRouteAccess } from '@/modules/iam/access-context';
import { currencySymbol } from '@/lib/currency-symbol';

import {
  Banknote,
  CalendarCheck,
  FilePlus2,
  FileText,
  ReceiptText,
  UsersRound,
  RefreshCw,
  WalletCards,
  ArrowLeft,
  CheckCheck,
  FileSpreadsheet,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react';
import Link from '@/components/access-link';
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  SalesContractListQuery,
  SalesContractSummary,
  SalesContractPage,
  SalesDashboard,
} from '@nora/contracts';

import { Button, buttonVariants } from '@/components/ui/button';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  Skeleton,
} from '@/components/ui/surfaces';
import { salesApi } from '../api/client';
import { ContractPayments } from './contract-payments';
import { SalesTravelDocuments } from './sales-travel-documents';
import { ContractOutputButton } from './contract-output';
import {
  ContractCell,
  ContractTableScroll,
  visibleContractHeadings,
} from './contract-table-scroll';
import { SalesReceivablesCard } from './sales-receivables-card';
import { PassengerCorrectionButton } from './passenger-correction';
import pagerStyles from './sales-report-pagination.module.css';

export const DEFAULT_CONTRACT_PAGE_SIZE = 10;
export const DATE_FILTERED_CONTRACT_PAGE_SIZE = 10_000;

export function contractRowClassName(
  contract: Pick<
    SalesContractSummary,
    'customerDocumentDeliveryApproved' | 'reservationContractChanged'
  >,
  selected = false,
) {
  if (selected)
    return 'group cursor-pointer border-t border-primary/30 bg-blue-100/80 transition-colors hover:bg-blue-100 dark:bg-blue-950/55 dark:hover:bg-blue-900/60';
  if (contract.customerDocumentDeliveryApproved)
    return 'group border-t border-emerald-300 bg-emerald-100/70 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/60';
  return contract.reservationContractChanged
    ? 'group border-t border-amber-300 bg-amber-100/70 transition-colors hover:bg-amber-100 dark:bg-amber-950/40'
    : 'group border-t border-border/70 transition-colors odd:bg-muted/[0.12] hover:bg-primary/[0.055]';
}

export function ContractListContactRouteDate({
  contract,
}: {
  contract: SalesContractSummary;
}) {
  return (
    <>
      <ContractCell column="phone" className="px-4 py-3 whitespace-nowrap">
        <bdi dir="ltr">{contract.customerPhone || '—'}</bdi>
      </ContractCell>
      <ContractCell column="route" className="px-4 py-3 whitespace-nowrap">
        <bdi dir="rtl">
          {contract.originName || '—'} ← {contract.destinationName || '—'}
        </bdi>
      </ContractCell>
      <ContractCell column="created" className="px-4 py-3 whitespace-nowrap">
        {new Date(contract.createdAt).toLocaleDateString('en-GB', {
          calendar: 'gregory',
          timeZone: 'Asia/Tehran',
        })}
      </ContractCell>
    </>
  );
}

export function ContractListNumber({
  contract,
}: {
  contract: Pick<
    SalesContractSummary,
    'contractNumber' | 'reservationContractChanged' | 'isFloating'
  >;
}) {
  return (
    <ContractCell
      column="number"
      className="px-4 py-3 font-bold first:pr-5 whitespace-nowrap"
      title={
        contract.reservationContractChanged
          ? [contract.contractNumber, 'اصلاح قرارداد توسط رزرواسیون'].join(
              ' · ',
            )
          : contract.contractNumber
      }
    >
      <div className="inline-flex flex-col items-start gap-1">
        {contract.isFloating && (
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">
            شناوری
          </span>
        )}
        <div className="inline-flex items-center gap-2 rounded-lg border border-primary/15 bg-primary/[0.055] px-2.5 py-1.5 text-primary shadow-sm">
          <FileText className="size-3.5" />
          <span dir="ltr">{contract.contractNumber}</span>
        </div>
      </div>
    </ContractCell>
  );
}

export function ContractListTravelDates({
  contract,
}: {
  contract: SalesContractSummary;
}) {
  return (
    <>
      {(['outbound', 'returning'] as const).map((direction) => {
        const value = contract.travelDates?.[direction];
        return (
          <ContractCell
            column={direction}
            key={direction}
            className="px-4 py-3 whitespace-nowrap"
          >
            <bdi dir="ltr">
              {value
                ? new Date(`${value.date}T00:00:00Z`).toLocaleDateString(
                    'en-GB',
                    { timeZone: 'UTC', calendar: 'gregory' },
                  )
                : '—'}
            </bdi>
          </ContractCell>
        );
      })}
    </>
  );
}

export function ContractListPassengers({
  contract,
}: {
  contract: SalesContractSummary;
}) {
  const counts = contract.passengerComposition;
  const composition = counts
    ? [
        [counts.adults, 'بزرگسال'],
        [counts.children2To6, 'کودک ۲ تا ۶ سال'],
        [counts.children6To12, 'کودک ۶ تا ۱۲ سال'],
        [counts.infants, 'نوزاد'],
        [counts.childrenUnknownAge, 'کودک (سن ثبت نشده)'],
      ]
        .filter(([count]) => Number(count) > 0)
        .map(
          ([count, label]) =>
            `${Number(count).toLocaleString('fa-IR')} ${label}`,
        )
        .join('، ')
    : '';
  return (
    <div>
      <div className="flex items-center gap-1.5 font-semibold text-foreground">
        <UsersRound className="size-4 text-primary" />
        <p>
          {(
            contract.passengerCount ?? contract.passengerNames.length
          ).toLocaleString('fa-IR')}{' '}
          مسافر
        </p>
      </div>
      {composition ? (
        <p className="mt-1 min-w-48 max-w-64 text-xs leading-5 text-muted-foreground">
          {composition}
        </p>
      ) : null}
    </div>
  );
}

export function hasContractDateFilter(query: SalesContractListQuery): boolean {
  return Boolean(
    query.createdFrom || query.createdTo || query.travelFrom || query.travelTo,
  );
}

export function ContractListProfit({
  profit,
}: {
  profit: SalesContractSummary['profit'];
}) {
  return (
    <>
      {(['forecast', 'actual'] as const).map((field) => {
        const amounts = profit?.[field];
        return (
          <ContractCell column={field} key={field} className="px-4 py-3">
            {amounts?.length ? (
              amounts.map(({ amount, currencyCode }) => (
                <div
                  key={currencyCode}
                  className={`text-xs font-semibold leading-5 tabular-nums whitespace-nowrap ${amount.startsWith('-') ? 'text-destructive' : 'text-foreground'}`}
                >
                  <bdi dir="ltr">{formatMoney(amount, currencyCode)}</bdi>
                </div>
              ))
            ) : (
              <span
                className="text-muted-foreground"
                title={profit ? 'هزینه‌های لازم هنوز کامل نیست' : undefined}
              >
                —
              </span>
            )}
          </ContractCell>
        );
      })}
    </>
  );
}

export function ContractListAmounts({
  contract,
}: {
  contract: Pick<SalesContractSummary, 'balances'>;
}) {
  return (
    <>
      {(['amount', 'outstanding'] as const).map((field) => (
        <ContractCell
          column={field}
          key={field}
          className="px-4 py-3 font-semibold text-foreground"
        >
          <div className="max-w-44 text-xs leading-5">
            {contract.balances.length
              ? contract.balances.map((balance) => (
                  <div key={balance.currencyCode}>
                    {formatMoney(balance[field], balance.currencyCode)}
                  </div>
                ))
              : '—'}
          </div>
        </ContractCell>
      ))}
    </>
  );
}

export async function loadSalesWorkspace(
  api: Pick<typeof salesApi, 'dashboard' | 'list'> = salesApi,
  query: SalesContractListQuery = {},
) {
  const [dashboard, contracts] = await Promise.allSettled([
    api.dashboard(),
    api.list({
      ...query,
      page: query.page ?? 1,
      pageSize: hasContractDateFilter(query)
        ? DATE_FILTERED_CONTRACT_PAGE_SIZE
        : DEFAULT_CONTRACT_PAGE_SIZE,
      sortBy: query.sortBy ?? 'updatedAt',
      sortDirection: query.sortDirection ?? 'desc',
    }),
  ]);
  return { dashboard, contracts };
}

function failureMessage(reason: unknown): string {
  return reason instanceof Error
    ? reason.message
    : 'دریافت اطلاعات فروش ناموفق بود.';
}

export function formatMoney(amount: string, currencyCode: string) {
  const [integer = '0', fraction] = amount.split('.');
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, '٬')}${fraction ? `٫${fraction}` : ''} ${currencySymbol(currencyCode)}`.replace(
    /\d/g,
    (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]!,
  );
}

export function paymentReferenceSearchQuery(
  reference: string,
): SalesContractListQuery {
  // Start a server-side search across authorized contracts, without stale filters/page.
  return { search: reference.trim(), page: 1 };
}

export function SalesContractPagination({
  query,
  total,
  onPage,
}: {
  query: SalesContractListQuery;
  total: number;
  onPage: (page: number) => void;
}) {
  const canOpenRoute = useRouteAccess();
  const page = query.page ?? 1;
  const pages = Math.ceil(total / DEFAULT_CONTRACT_PAGE_SIZE);
  function control(target: number, label: string) {
    if (target < 1 || target > pages || target === page)
      return (
        <Button variant="outline" type="button" disabled>
          {label}
        </Button>
      );
    if (query.salesPeriodAsOf) {
      const params = new URLSearchParams({
        salesPeriodAsOf: query.salesPeriodAsOf,
        page: String(target),
      });
      if (!canOpenRoute(`/sales?${params}`)) return null;
      return (
        <a
          href={`?${params}`}
          className={buttonVariants({ variant: 'outline' })}
        >
          {label}
        </a>
      );
    }
    return (
      <Button variant="outline" type="button" onClick={() => onPage(target)}>
        {label}
      </Button>
    );
  }
  return (
    <nav
      aria-label="صفحه‌بندی قراردادها"
      className={
        query.salesPeriodAsOf
          ? pagerStyles.periodPager
          : 'flex items-center justify-between'
      }
    >
      {control(Math.min(page - 1, pages), 'صفحه قبل')}
      <span className="text-sm text-muted-foreground">
        صفحه {page.toLocaleString('fa-IR')} از {pages.toLocaleString('fa-IR')}
      </span>
      {control(page + 1, 'صفحه بعد')}
    </nav>
  );
}

export function SalesWorkspace({
  initialContract = '',
  initialRecord = '',
  initialSalesPeriodAsOf = '',
  initialReportPage = 1,
}: {
  initialContract?: string;
  initialRecord?: string;
  initialSalesPeriodAsOf?: string;
  initialReportPage?: number;
} = {}) {
  const contractsSearchPanel = useRef<HTMLElement>(null);
  const actor = useAccessActor();
  const showProfit = canViewSalesListProfit(actor?.permissions ?? []);
  const [purchaseContractId, setPurchaseContractId] = useState<string | null>(
    null,
  );
  const [paymentContractId, setPaymentContractId] = useState<string | null>(
    null,
  );
  const [dashboard, setDashboard] = useState<SalesDashboard['data'] | null>(
    null,
  );
  const [contracts, setContracts] = useState<SalesContractPage['data']>([]);
  const [selectedContractId, setSelectedContractId] = useState<string | null>(
    initialRecord || null,
  );
  const [query, setQuery] = useState<SalesContractListQuery>(
    initialSalesPeriodAsOf
      ? {
          salesPeriodAsOf: initialSalesPeriodAsOf,
          page: initialReportPage,
          sortBy: 'createdAt',
          sortDirection: 'desc',
        }
      : initialContract
        ? { search: initialContract }
        : {},
  );
  const [total, setTotal] = useState(0);
  const requestVersion = useRef(0);
  const [loading, setLoading] = useState(true);
  const [draftAction, setDraftAction] = useState<{
    contract: SalesContractSummary;
    cancel: boolean;
  } | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  const [draftError, setDraftError] = useState('');
  const draftLock = useRef(false);
  const [error, setError] = useState('');
  const [dashboardError, setDashboardError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportNotice, setExportNotice] = useState('');
  const dateFilterApplied = hasContractDateFilter(query);
  const filtersApplied = Boolean(
    query.salesPeriodAsOf ||
    query.ownerUserId ||
    (query.supplyType && query.supplyType !== 'ALL') ||
    query.search ||
    query.settlementStatus ||
    query.originId ||
    query.destinationId ||
    query.agencyCustomerId ||
    (query.customerType && query.customerType !== 'ALL') ||
    dateFilterApplied,
  );
  async function downloadExcel() {
    setExporting(true);
    setExportError('');
    setExportNotice('');
    try {
      const blob = await salesApi.exportXlsx(query);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `sales-contracts-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.append(link);
      link.click();
      link.remove();
      globalThis.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setExportNotice('فایل Excel نتایج فیلترشده برای دانلود آماده شد.');
      downloadStarted('خروجی اکسل قراردادها');
    } catch (cause) {
      downloadFailed('خروجی اکسل قراردادها', cause);
      setExportError(
        cause instanceof Error
          ? cause.message
          : 'دریافت Excel ناموفق بود؛ دوباره تلاش کنید.',
      );
    } finally {
      setExporting(false);
    }
  }
  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError('');
    setDashboardError('');
    const result = await loadSalesWorkspace(salesApi, query);
    if (version !== requestVersion.current) return;
    if (result.dashboard.status === 'fulfilled')
      setDashboard(result.dashboard.value.data);
    else {
      setDashboard(null);
      setDashboardError(failureMessage(result.dashboard.reason));
    }
    if (result.contracts.status === 'fulfilled') {
      setContracts(result.contracts.value.data);
      setTotal(result.contracts.value.meta.total);
    } else {
      setContracts([]);
      setError(failureMessage(result.contracts.reason));
    }
    setLoading(false);
  }, [query]);
  useEffect(() => {
    const timer = globalThis.setTimeout(() => void load(), 0);
    return () => globalThis.clearTimeout(timer);
  }, [load]);

  return (
    <div
      data-nora-sales-filters={JSON.stringify(query)}
      className="mx-auto grid w-full max-w-7xl gap-5"
    >
      <header className="relative flex flex-wrap items-center justify-between gap-5 overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-l from-primary/10 via-surface to-surface p-6">
        <div>
          <h1 className="text-2xl font-black">داشبورد قراردادها</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {actor?.permissions.includes('sales.contracts.create') ||
          (actor?.permissions.includes('sales.contracts.read.all') &&
            actor.permissions.includes('sales.contracts.confirm')) ? (
            <SalesCoupons />
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void load()}
            aria-label="به‌روزرسانی قراردادها"
          >
            <RefreshCw className="size-4" />
          </Button>
          <Link
            className={`${buttonVariants({ size: 'sm' })} !text-white`}
            href="/sales/contracts/new"
          >
            <FilePlus2 className="size-4" />
            قرارداد جدید
          </Link>
        </div>
      </header>
      {loading ? (
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton className="h-24" key={index} />
          ))}
        </div>
      ) : null}
      {error || dashboardError ? (
        <ErrorState
          title={
            error
              ? 'فهرست قراردادها در دسترس نیست'
              : 'آمار قراردادها در دسترس نیست'
          }
          description={[error, dashboardError]
            .filter(
              (message, index, all) =>
                message && all.indexOf(message) === index,
            )
            .join(' · ')}
          action={
            <Button onClick={() => void load()} variant="outline">
              <RefreshCw className="size-4" />
              تلاش دوباره
            </Button>
          }
        />
      ) : null}
      {dashboard && !loading ? (
        <SalesDashboardMetrics dashboard={dashboard} />
      ) : null}
      <div className="grid gap-4">
        <SalesReceivablesCard
          key={JSON.stringify(query)}
          listQuery={query}
          onApply={setQuery}
          refreshVersion={dashboard}
          formatAmount={formatMoney}
        />
      </div>
      <section
        ref={contractsSearchPanel}
        aria-label="جست‌وجو و فهرست قراردادها"
        className="relative overflow-hidden rounded-3xl border border-primary/15 bg-gradient-to-br from-surface via-surface to-primary/5 p-4 shadow-sm sm:p-5"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
          <h2 className="flex items-center gap-2 text-base font-black text-foreground">
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <FileText className="size-4" />
            </span>
            قراردادها{' '}
            <span className="mr-2 text-xs font-normal text-muted-foreground">
              {!loading && !error
                ? `${total.toLocaleString('fa-IR')} نتیجه`
                : ''}
            </span>
          </h2>
          <Button
            type="button"
            variant="outline"
            permission="sales.export"
            disabled={loading || !!error || exporting || total === 0}
            onClick={() => void downloadExcel()}
            title="خروجی همه نتایج فیلترشده، نه فقط این صفحه"
          >
            {exporting ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="size-4" />
            )}
            {exporting ? 'در حال ساخت Excel…' : 'خروجی Excel'}
          </Button>
        </div>
        {exportError ? (
          <p role="alert" className="mb-3 text-sm text-red-600">
            {exportError}
          </p>
        ) : null}
        {exportNotice ? (
          <p role="status" className="mb-3 text-sm text-emerald-700">
            {exportNotice}
          </p>
        ) : null}
        {query.salesPeriodAsOf &&
        Number.isFinite(Date.parse(query.salesPeriodAsOf)) ? (
          <div className="flex items-center gap-2 text-sm">
            <span>فروش تأییدشدهٔ ۱۴ روز اخیر تا</span>
            <time dateTime={query.salesPeriodAsOf}>
              {new Date(query.salesPeriodAsOf).toLocaleString('fa-IR', {
                timeZone: 'Asia/Tehran',
              })}
            </time>
            <Button
              type="button"
              variant="outline"
              onClick={() => setQuery({})}
            >
              نمایش همه قراردادها
            </Button>
          </div>
        ) : null}
        {dateFilterApplied ? (
          <p className="mt-3 text-xs text-muted-foreground">
            همهٔ قراردادهای بازهٔ تاریخ ثبت انتخاب‌شده نمایش داده می‌شوند.
          </p>
        ) : null}
      </section>
      {actor?.permissions.includes('sales.payments.read') &&
        (actor.permissions.includes('sales.contracts.read.all') ||
          actor.permissions.includes('sales.contracts.read.branch')) && (
          <WebsiteContractPayments />
        )}
      {!loading && !error && contracts.length === 0 ? (
        <EmptyState
          title={
            filtersApplied
              ? 'قراردادی با این فیلترها پیدا نشد'
              : 'اولین قرارداد سفر را ثبت کنید'
          }
          description={
            filtersApplied
              ? 'عبارت جست‌وجو یا وضعیت تسویه را تغییر دهید.'
              : 'مشتری و خدمات سفر را انتخاب کنید؛ قرارداد و پیگیری پرداخت‌ها از همین‌جا در دسترس خواهند بود.'
          }
          action={
            filtersApplied ? (
              <Button
                variant="outline"
                onClick={() => {
                  setQuery({});
                }}
              >
                نمایش همه قراردادها
              </Button>
            ) : (
              <Link
                className={`${buttonVariants({})} !text-white`}
                href="/sales/contracts/new"
              >
                <FilePlus2 className="size-4" />
                ثبت قرارداد جدید
                <ArrowLeft className="size-4" />
              </Link>
            )
          }
        />
      ) : null}
      {contracts.length && !loading ? (
        <Card className="overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-md shadow-primary/[0.035]">
          <ContractTableScroll>
            <table
              className={`w-full text-sm ${showProfit ? 'min-w-[122rem]' : 'min-w-[104rem]'}`}
            >
              <caption className="sr-only">
                فهرست قراردادهای فروش؛ عملیات هر قرارداد در ستون آخر قرار دارد.
              </caption>
              <thead className="bg-gradient-to-l from-primary/[0.10] via-muted/70 to-surface text-xs font-bold text-muted-foreground">
                <tr>
                  {visibleContractHeadings(showProfit).map((label) => (
                    <th
                      className="px-4 py-3 text-start whitespace-nowrap first:pr-5 last:pl-5"
                      key={label}
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {contracts.map((contract) => (
                  <tr
                    className={contractRowClassName(
                      contract,
                      selectedContractId === contract.id,
                    )}
                    key={contract.id}
                    data-nora-contract-id={
                      selectedContractId === contract.id
                        ? contract.id
                        : undefined
                    }
                    aria-selected={selectedContractId === contract.id}
                    onClick={() => setSelectedContractId(contract.id)}
                    onFocusCapture={() => setSelectedContractId(contract.id)}
                  >
                    <ContractListNumber contract={contract} />
                    <ContractCell column="customer" className="px-4 py-3">
                      <span className="inline-block max-w-40 truncate align-middle font-semibold text-foreground">
                        {contract.customerNameSnapshot}
                      </span>
                    </ContractCell>
                    <ContractCell column="seller" className="px-4 py-3">
                      {contract.sellerName ?? '—'}
                    </ContractCell>
                    {showProfit && (
                      <ContractListProfit profit={contract.profit} />
                    )}
                    <ContractListContactRouteDate contract={contract} />
                    <ContractListTravelDates contract={contract} />
                    <ContractCell column="services" className="px-4 py-3">
                      <ContractListPassengers contract={contract} />
                      <p className="mt-1 max-w-52 text-xs leading-5 text-muted-foreground">
                        {contract.services
                          .map(
                            (kind) =>
                              ({
                                FLIGHT: 'پرواز',
                                HOTEL: 'هتل',
                                VISA: 'ویزا',
                                TRANSFER: 'ترانسفر',
                                INSURANCE: 'بیمه',
                                TOUR: 'تور',
                                BUS: 'اتوبوس',
                                TRAIN: 'قطار',
                                CIP: 'CIP',
                                OTHER: 'سایر',
                              })[kind],
                          )
                          .join('، ')}
                      </p>
                    </ContractCell>
                    <ContractCell column="status" className="px-4 py-3">
                      <Badge className="rounded-full border border-primary/10 bg-primary/[0.07] px-2.5 py-1 text-primary shadow-sm">
                        {
                          {
                            DRAFT: 'پیش‌نویس',
                            PENDING_CONFIRMATION: 'منتظر تأیید',
                            CONFIRMED: 'تأییدشده',
                            SENT_TO_RESERVATIONS: 'ارسال به رزرواسیون',
                            IN_PROGRESS: 'در حال انجام',
                            COMPLETED: 'تکمیل‌شده',
                            CANCELLED: 'لغوشده',
                          }[contract.status]
                        }
                      </Badge>
                    </ContractCell>
                    <ContractCell column="settlement" className="px-4 py-3">
                      <Badge
                        className={
                          contract.settlementStatus === 'SETTLED'
                            ? 'bg-emerald-500/10 text-emerald-700'
                            : 'bg-amber-500/10 text-amber-700'
                        }
                      >
                        {contract.settlementStatus === 'SETTLED' ? (
                          <CheckCheck className="ml-1 size-3" />
                        ) : null}
                        {(
                          {
                            UNPAID: 'تسویه نشده',
                            PARTIALLY_SETTLED: 'تسویه ناقص',
                            SETTLED: 'تسویه شده',
                            OVERPAID: 'بستانکار',
                          } as Record<string, string>
                        )[contract.settlementStatus] ??
                          contract.settlementStatus}
                      </Badge>
                    </ContractCell>
                    <ContractListAmounts contract={contract} />
                    <ContractCell
                      column="updated"
                      className="px-4 py-3 text-xs text-muted-foreground"
                    >
                      {new Date(contract.updatedAt).toLocaleDateString(
                        'en-GB',
                        {
                          calendar: 'gregory',
                          timeZone: 'Asia/Tehran',
                        },
                      )}
                    </ContractCell>
                    <ContractCell
                      column="actions"
                      className="px-4 py-3 last:pl-5"
                    >
                      <div data-contract-actions="">
                        {contract.status === 'DRAFT' ? (
                          <>
                            {actor &&
                              ((actor.permissions.includes(
                                'sales.contracts.create',
                              ) &&
                                canSelfServeSalesContract(actor, contract)) ||
                                (actor.permissions.includes(
                                  'sales.contracts.confirm',
                                ) &&
                                  actor.permissions.includes(
                                    'sales.reservation_request.create',
                                  ))) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setDraftError('');
                                    setDraftAction({ contract, cancel: false });
                                  }}
                                >
                                  ادامه پیش‌نویس قرارداد
                                </Button>
                              )}
                            {actor?.permissions.includes(
                              'sales.contracts.cancel',
                            ) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setDraftError('');
                                  setDraftAction({ contract, cancel: true });
                                }}
                              >
                                لغو پیش‌نویس
                              </Button>
                            )}
                          </>
                        ) : (
                          <PassengerCorrectionButton
                            contractId={contract.id}
                            ownerUserId={contract.ownerUserId}
                            branchId={contract.branchId}
                            status={contract.status}
                            onSaved={() => void load()}
                          />
                        )}
                        <Button
                          {...(actor &&
                          canSelfServeSalesContract(actor, contract)
                            ? {}
                            : { permission: 'sales.payments.read' })}
                          size="sm"
                          variant="outline"
                          className="h-8 min-w-0 bg-surface px-2 text-xs shadow-sm"
                          onClick={() => setPaymentContractId(contract.id)}
                        >
                          <ReceiptText className="size-3.5" />
                          پرداخت‌ها
                        </Button>
                        {contract.isFloating &&
                        ((actor &&
                          canSelfServeSalesContract(actor, contract)) ||
                          actor?.permissions.includes(
                            'sales.payments.create',
                          )) ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 min-w-0 px-2 text-xs"
                            onClick={() => setPurchaseContractId(contract.id)}
                          >
                            خرید
                          </Button>
                        ) : null}
                        <ContractOutputButton
                          contractId={contract.id}
                          ownerUserId={contract.ownerUserId}
                          branchId={contract.branchId}
                          label="قرارداد"
                          className="h-8 min-w-0 px-2 text-xs shadow-sm"
                        />
                        <SalesTravelDocuments
                          contractId={contract.id}
                          label="مدارک"
                          className="h-8 min-w-0 px-2 text-xs shadow-sm"
                        />
                      </div>
                    </ContractCell>
                  </tr>
                ))}
              </tbody>
            </table>
          </ContractTableScroll>
        </Card>
      ) : null}
      {!loading &&
      !error &&
      !dateFilterApplied &&
      (total > DEFAULT_CONTRACT_PAGE_SIZE ||
        (total > 0 && (query.page ?? 1) > 1)) ? (
        <SalesContractPagination
          query={query}
          total={total}
          onPage={(page) => setQuery((current) => ({ ...current, page }))}
        />
      ) : null}
      {draftAction && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !draftLock.current) setDraftAction(null);
          }}
        >
          <DialogContent dir="rtl">
            <DialogTitle>
              {draftAction.cancel ? 'لغو پیش‌نویس' : 'ادامه پیش‌نویس قرارداد'}
            </DialogTitle>
            <DialogDescription>
              شماره قرارداد: <bdi>{draftAction.contract.contractNumber}</bdi>
            </DialogDescription>
            {!draftAction.cancel && (
              <ContractOutputButton
                contractId={draftAction.contract.id}
                ownerUserId={draftAction.contract.ownerUserId}
                branchId={draftAction.contract.branchId}
              />
            )}
            {draftError && <p role="alert">{draftError}</p>}
            <Button
              disabled={draftBusy}
              onClick={async () => {
                if (draftLock.current) return;
                draftLock.current = true;
                setDraftBusy(true);
                setDraftError('');
                try {
                  const { id, version } = draftAction.contract;
                  if (draftAction.cancel)
                    await salesApi.cancel(id, version, 'لغو پیش‌نویس');
                  else {
                    await salesApi.confirm(id, version);
                    showToast({
                      key: 'تأیید قرارداد',
                      tone: 'success',
                      title: 'قرارداد تأیید شد',
                      description:
                        'وضعیت جدید در فهرست قراردادها قابل مشاهده است.',
                    });
                  }
                  setDraftAction(null);
                  await load();
                } catch (reason) {
                  if (!draftAction.cancel)
                    showActionFailure('تأیید قرارداد', reason);
                  setDraftError(
                    reason instanceof Error
                      ? reason.message
                      : 'عملیات ناموفق بود.',
                  );
                } finally {
                  draftLock.current = false;
                  setDraftBusy(false);
                }
              }}
            >
              {draftAction.cancel ? 'لغو پیش‌نویس' : 'ثبت و ارسال به رزرواسیون'}
            </Button>
          </DialogContent>
        </Dialog>
      )}
      {purchaseContractId ? (
        <FloatingContractPurchaseDialog
          id={purchaseContractId}
          onClose={() => setPurchaseContractId(null)}
          onSaved={() => void load()}
        />
      ) : null}
      {paymentContractId ? (
        <ContractPayments
          key={paymentContractId}
          id={paymentContractId}
          onClose={() => setPaymentContractId(null)}
          onSaved={() => void load()}
          onSearchContracts={(reference) => {
            setQuery(paymentReferenceSearchQuery(reference));
            setPaymentContractId(null);
            contractsSearchPanel.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          }}
        />
      ) : null}
    </div>
  );
}

const salesMetricThemes = [
  'border-blue-300/60 from-blue-500/20 via-blue-100/60 to-surface dark:via-blue-950/40',
  'border-cyan-300/60 from-cyan-500/20 via-cyan-100/60 to-surface dark:via-cyan-950/40',
  'border-amber-300/60 from-amber-500/20 via-amber-100/60 to-surface dark:via-amber-950/40',
  'border-emerald-300/60 from-emerald-500/20 via-emerald-100/60 to-surface dark:via-emerald-950/40',
];
export function SalesDashboardMetrics({
  dashboard,
}: {
  dashboard: Pick<
    SalesDashboard['data'],
    | 'todayContracts'
    | 'activeContracts'
    | 'unpaidContracts'
    | 'partiallySettledContracts'
    | 'rialSales'
  >;
}) {
  return (
    <section
      aria-label="شاخص‌های فروش"
      data-erp-metrics=""
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {(
        [
          [
            'قرارداد امروز',
            dashboard.todayContracts.toLocaleString('fa-IR'),
            CalendarCheck,
          ],
          [
            'قرارداد فعال',
            dashboard.activeContracts.toLocaleString('fa-IR'),
            FilePlus2,
          ],
          [
            'نیازمند تسویه',
            (
              dashboard.unpaidContracts + dashboard.partiallySettledContracts
            ).toLocaleString('fa-IR'),
            WalletCards,
          ],
          ['فروش ریالی', formatMoney(dashboard.rialSales, 'IRR'), Banknote],
        ] satisfies ReadonlyArray<readonly [string, string, LucideIcon]>
      ).map(([label, value, Icon], index) => (
        <Card
          className={`${salesMetricThemes[index]} @container min-w-0 bg-gradient-to-br p-4`}
          key={label}
        >
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-muted-foreground">
              {label}
            </p>
            <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
          </div>
          <p
            className={`mt-3 ${index === 3 ? 'whitespace-nowrap text-[clamp(0.875rem,6cqi,1.25rem)] leading-8 tracking-tight' : 'break-words text-3xl'} font-black tabular-nums`}
          >
            {value}
          </p>
        </Card>
      ))}
    </section>
  );
}
