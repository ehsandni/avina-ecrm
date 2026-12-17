'use client';

import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpenText,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  ListFilter,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { FinanceSourceReferencesV1 } from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { formatSalesMoney } from '@/components/ui/money-input';
import { apiRequest, FinanceInboxApiError } from '../api/finance-inbox-api';
import { useFinanceFiscalContext } from '../finance-fiscal-context';
import { FinanceSourceReferenceLinks } from './finance-source-references';

type Broker = { id: string; name: string };
type Ledger = {
  brokers: Broker[];
  balances: {
    currency: string;
    credit: string;
    debit: string;
    balance: string;
    pending: string;
  }[];
  rows: {
    references: FinanceSourceReferencesV1;
    id: string;
    broker: Broker;
    office: string;
    currency: string;
    amount: string;
    sentAt: string;
    receivedAt: string | null;
    receiptId: string | null;
    receiptNumber: string | null;
    bill: { total: string; remaining: string; currency: string };
  }[];
  hasNext: boolean;
};

const columns = [
  'کارگزار و قرارداد',
  'تاریخ و شماره حواله',
  'مبلغ حواله',
  'بستانکار (خرید)',
  'بدهکار (وصول تأییدشده)',
  'مانده خرید',
  'رسید کارگزار',
];
const date = new Intl.DateTimeFormat('fa-IR', { timeZone: 'Asia/Tehran' });

function Amount({ value, currency }: { value: string; currency?: string }) {
  return (
    <bdi dir="ltr" className="font-semibold tabular-nums">
      {formatSalesMoney(value)}
      {currency && (
        <span className="ms-1 text-[11px] font-medium text-muted-foreground">
          {currency}
        </span>
      )}
    </bdi>
  );
}

function BrokerBalances({
  balances,
  name,
}: {
  balances: Ledger['balances'];
  name: string;
}) {
  return (
    <section
      aria-label="خلاصه مانده کارگزار"
      className="space-y-2 border-b bg-muted/30 p-4 [overflow-wrap:anywhere]"
    >
      <h3 className="text-xs font-bold">
        خلاصه کل گردش <bdi>{name}</bdi> به تفکیک ارز
      </h3>
      {balances.map((b) => (
        <div
          key={b.currency}
          className="flex flex-col gap-3 rounded-xl border bg-surface p-3 @2xl:flex-row @2xl:items-center"
        >
          <bdi className="self-start rounded-lg bg-primary/10 px-2.5 py-1 text-sm font-bold text-primary @2xl:self-center">
            {b.currency}
          </bdi>
          <dl className="grid flex-1 grid-cols-2 gap-3 text-sm @2xl:grid-cols-4">
            {(
              [
                ['جمع خرید', b.credit],
                ['پرداخت تأییدشده', b.debit],
                ['در انتظار رسید', b.pending],
                ['مانده', b.balance],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="space-y-1">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className={label === 'مانده' ? 'text-primary' : ''}>
                  <Amount value={value} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}

function LedgerRows({
  rows,
  onBroker,
}: {
  rows: Ledger['rows'];
  onBroker: (broker: Broker) => void;
}) {
  return (
    <table className="block w-full table-fixed text-start text-xs leading-5 [overflow-wrap:anywhere] @min-[52rem]:table">
      <caption className="sr-only">حواله‌ها و مانده خرید کارگزاران</caption>
      <thead className="sr-only bg-muted text-muted-foreground @min-[52rem]:not-sr-only">
        <tr>
          {columns.map((title, i) => (
            <th
              key={title}
              scope="col"
              className="px-2 py-3 text-start font-semibold first:w-[19%] first:ps-4 last:pe-4"
              style={i === 1 ? { width: '17%' } : undefined}
            >
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="grid gap-3 bg-muted/30 p-3 @min-[52rem]:table-row-group @min-[52rem]:bg-surface">
        {rows.map((r) => {
          const cells = [
            <div key="broker" className="space-y-1">
              <button
                type="button"
                className="text-start text-sm font-bold text-primary hover:underline"
                onClick={() => onBroker(r.broker)}
              >
                {r.broker.name}
              </button>
              <p className="text-muted-foreground">
                صرافی <bdi>{r.office}</bdi>
              </p>
              <FinanceSourceReferenceLinks references={r.references} />
            </div>,
            <div key="transfer" className="space-y-1">
              <time dateTime={r.sentAt}>{date.format(new Date(r.sentAt))}</time>
              <bdi
                dir="ltr"
                className="block select-all text-[11px] leading-4 text-muted-foreground"
              >
                {r.id}
              </bdi>
            </div>,
            <Amount key="amount" value={r.amount} currency={r.currency} />,
            <Amount
              key="total"
              value={r.bill.total}
              currency={r.bill.currency}
            />,
            r.receivedAt ? (
              <Amount key="debit" value={r.amount} currency={r.currency} />
            ) : (
              '—'
            ),
            <span key="remaining" className="text-primary">
              <Amount value={r.bill.remaining} currency={r.bill.currency} />
            </span>,
            r.receiptId ? (
              <a
                key="receipt"
                href={'/documents?document=' + encodeURIComponent(r.receiptId)}
                className="inline-flex max-w-full items-center gap-1 font-semibold text-primary underline underline-offset-4"
              >
                <FileText aria-hidden className="size-4 shrink-0" />
                <bdi>{r.receiptNumber || 'مشاهده رسید'}</bdi>
              </a>
            ) : r.receivedAt ? (
              'وصول تأییدشده'
            ) : (
              <span
                key="waiting"
                className="inline-block rounded-lg bg-amber-500/10 px-2 py-1 font-medium text-amber-900 dark:text-amber-200"
              >
                در انتظار رسید
              </span>
            ),
          ];
          return (
            <tr
              key={r.id}
              className="grid grid-cols-2 gap-3 rounded-xl border bg-surface p-3 @min-[52rem]:table-row @min-[52rem]:border-x-0 @min-[52rem]:border-t-0 @min-[52rem]:last:border-b-0 @min-[52rem]:hover:bg-muted/50"
            >
              {cells.map((cell, i) => (
                <td
                  key={columns[i]}
                  className="min-w-0 align-top last:col-span-2 last:border-t last:pt-2 @min-[52rem]:px-2 @min-[52rem]:py-3 @min-[52rem]:first:ps-4 @min-[52rem]:last:border-0 @min-[52rem]:last:pe-4"
                >
                  <span
                    aria-hidden
                    className="mb-1 block text-[11px] text-muted-foreground @min-[52rem]:hidden"
                  >
                    {columns[i]}
                  </span>
                  {cell}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function BrokerLedgerContent({ open }: { open: boolean }) {
  const fiscal = useFinanceFiscalContext();
  const [search, setSearch] = useState('');
  const [broker, setBroker] = useState<Broker | null>(null);
  const [brokerSearch, setBrokerSearch] = useState('');
  const [page, setPage] = useState(1);
  const brokerId = broker?.id ?? '';
  const q = useQuery({
    enabled: open,
    queryKey: [
      'broker-ledger',
      fiscal?.key,
      search,
      brokerId,
      brokerSearch,
      page,
    ],
    queryFn: ({ signal }) =>
      apiRequest<Ledger>(
        '/finance/bank-controls/ledger?' +
          new URLSearchParams({
            search,
            brokerId,
            brokerSearch,
            page: String(page),
          }),
        { signal },
      ),
  });
  const chooseBroker = (value: Broker | null) => {
    setBroker(value);
    setPage(1);
  };
  const reset = () => {
    chooseBroker(null);
    setSearch('');
    setBrokerSearch('');
  };
  const brokers = q.data?.brokers ?? [];
  const filtered = Boolean(broker || search);
  if (!open) return null;
  return (
    <>
      <div className="grid items-end gap-3 border-b p-4 text-xs font-medium @lg:grid-cols-2 @min-[49rem]:grid-cols-[1fr_1fr_1.35fr_auto]">
        <label className="grid min-w-0 gap-2">
          جستجوی کارگزار
          <Input
            type="search"
            maxLength={120}
            className="h-10 text-xs"
            placeholder="فیلتر فهرست با نام کارگزار"
            value={brokerSearch}
            onChange={(e) => setBrokerSearch(e.target.value)}
          />
        </label>
        <label className="grid min-w-0 gap-2">
          انتخاب کارگزار
          <select
            className="h-10 w-full min-w-0 truncate rounded-xl border border-input bg-surface px-3 text-foreground shadow-xs focus:border-primary focus:ring-2 focus:ring-ring/30 focus:outline-none"
            value={brokerId}
            onChange={(e) =>
              chooseBroker(brokers.find((b) => b.id === e.target.value) ?? null)
            }
          >
            <option value="">همه کارگزاران</option>
            {broker && !brokers.some((b) => b.id === brokerId) && (
              <option value={broker.id}>{broker.name}</option>
            )}
            {brokers.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
            {brokerSearch && q.isSuccess && !brokers.length && (
              <option disabled>کارگزاری پیدا نشد</option>
            )}
          </select>
        </label>
        <label className="grid min-w-0 gap-2">
          جستجو در حواله‌ها
          <span className="relative">
            <Search
              className="pointer-events-none absolute start-3 top-3 size-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              maxLength={120}
              className="h-10 ps-9 text-xs"
              placeholder="شماره قرارداد یا نام کارگزار"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </span>
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-10"
          disabled={!filtered && !brokerSearch && page === 1}
          onClick={reset}
        >
          <RotateCcw className="size-4" aria-hidden />
          پاک کردن فیلترها
        </Button>
      </div>
      {q.error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
        >
          {q.error instanceof FinanceInboxApiError && q.error.status === 403
            ? 'مشاهده گردش کارگزاران در این دفتر مجاز نیست.'
            : 'دریافت گردش کارگزاران انجام نشد.'}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void q.refetch()}
          >
            تلاش دوباره
          </Button>
        </div>
      ) : !q.data ? (
        <p
          role="status"
          className="p-6 text-center text-sm text-muted-foreground"
        >
          در حال دریافت گردش کارگزاران…
        </p>
      ) : (
        <>
          {broker && q.data.balances.length > 0 && (
            <BrokerBalances balances={q.data.balances} name={broker.name} />
          )}
          {q.data.rows.length ? (
            <LedgerRows rows={q.data.rows} onBroker={chooseBroker} />
          ) : (
            <div
              role="status"
              className="flex flex-wrap items-center justify-center gap-2 p-6 text-sm text-muted-foreground"
            >
              <ListFilter aria-hidden className="size-5" />
              {page > 1
                ? 'در این صفحه حواله‌ای وجود ندارد.'
                : filtered
                  ? 'حواله‌ای با این فیلترها پیدا نشد.'
                  : 'برای این دوره مالی حواله‌ای ثبت نشده است.'}
            </div>
          )}
          {(page > 1 || q.data.hasNext) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronRight aria-hidden className="size-4" />
                صفحه قبل
              </Button>
              <span role="status">صفحه {page.toLocaleString('fa-IR')}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!q.data.hasNext}
                onClick={() => setPage(page + 1)}
              >
                صفحه بعد
                <ChevronLeft aria-hidden className="size-4" />
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}

export function BrokerLedger() {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section
      dir="rtl"
      aria-label="گردش کارگزاران و مانده خریدها"
      className="@container min-w-0 overflow-hidden rounded-2xl border bg-surface text-foreground shadow-sm"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 p-4 text-start transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary aria-expanded:border-b aria-expanded:bg-muted/50"
      >
        <span className="rounded-xl bg-primary/10 p-2.5 text-primary">
          <BookOpenText className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">
            گردش کارگزاران و مانده خریدها
          </span>
          <span className="mt-1 block text-xs leading-5 text-muted-foreground">
            بررسی حواله‌ها، رسیدها و مانده هر کارگزار به تفکیک ارز
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={
            'size-4 shrink-0 text-muted-foreground transition-transform ' +
            (open ? 'rotate-180' : '')
          }
        />
      </button>
      <div id={id} hidden={!open}>
        <BrokerLedgerContent open={open} />
      </div>
    </section>
  );
}
