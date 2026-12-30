'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  accountingFinancialEventLabels as labels,
  type AccountingFinancialEventPageV1,
  type AccountingCommandV1,
  type FinanceInboxItemV1 as Item,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { formatSalesMoney } from '@/components/ui/money-input';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { useFinanceFiscalContext } from '../finance-fiscal-context';
import { accountingApi } from '../api/accounting-api';
import { apiRequest } from '../api/finance-inbox-api';
import { FinancialEventEditor } from './accounting-financial-events';

const ledger = '/finance/accounting/general-ledger/';
const phases = ['فروش', 'دریافت', 'خرید', 'پرداخت'] as const;
const phaseByKind: Record<string, number> = {
  SALES_CONTRACT_CONFIRMED: 0,
  CUSTOMER_RECEIPT: 1,
  RECEIPT_ALLOCATION: 1,
  RECEIPT_ALLOCATION_REVERSAL: 1,
  TICKET_PAYABLE: 2,
  RESERVATION_PAYABLE: 2,
  SUPPLIER_INVOICE_APPROVED: 2,
  TICKET_PAYMENT: 3,
  RESERVATION_PAYMENT: 3,
  SUPPLIER_PAYMENT: 3,
};
const phaseHints = [
  'تعهد فروش به مبلغ خالص قرارداد، به تفکیک ارز',
  'وجه دریافتی یا تخصیص آن به قرارداد',
  'ثبت هزینه خرید و بدهی به کارگزار، حتی پیش از پرداخت',
  'تسویه بدهی پس از انتقال وجه به کارگزار',
];
const statusLabels: Record<string, string> = {
  DRAFT: 'پیش‌نویس',
  SUBMITTED: 'در انتظار تأیید',
  PENDING_APPROVAL: 'در انتظار تأیید',
  APPROVED: 'تأییدشده',
  POSTED: 'قطعی',
  CANCELLED: 'لغوشده',
  REVERSED: 'برگشت‌خورده',
};
export function journalScope(item: Item) {
  if (item.purchaseReview)
    return {
      inboxSource: item.purchaseReview.sourceType,
      inboxIds: item.sourceReference,
    };
  if (item.ticketPurchase)
    return { inboxSource: 'TICKET', inboxIds: item.sourceContextReference };
  if (item.reservationPurchase?.lines.length)
    return {
      inboxSource: 'SERVICE',
      inboxIds: item.reservationPurchase.lines
        .map((l) => l.purchaseId)
        .join(','),
    };
  if (item.source === 'SALES')
    return { inboxSource: 'SALES', inboxIds: item.sourceContextReference };
  if (item.id.startsWith('purchases:invoice:'))
    return { inboxSource: 'INVOICE', inboxIds: item.sourceReference };
  return null;
}

type Scope = NonNullable<ReturnType<typeof journalScope>>;
export function InboxJournals({ item }: { item: Item }) {
  const scope = journalScope(item);
  const fiscal = useFinanceFiscalContext();
  const permissions = useAccessPermissions();
  if (
    !scope?.inboxIds ||
    !permissions?.includes('finance.journal.read') ||
    !fiscal?.period ||
    fiscal.data?.isAggregate ||
    !fiscal.data?.bookId
  )
    return null;
  return (
    <JournalPanel
      key={[fiscal.key, item.id, item.financeVersion, item.sourceVersion].join(
        ':',
      )}
      context={fiscal.key}
      periodTitle={fiscal.period.title}
      bookId={fiscal.data.bookId}
      scope={scope}
      item={item}
    />
  );
}
function JournalPanel({
  bookId,
  context,
  periodTitle,
  item,
  scope,
}: {
  bookId: string;
  context: string;
  periodTitle: string;
  item: Item;
  scope: Scope;
}) {
  const client = useQueryClient();
  const [cursor, setCursor] = useState('');
  const [selectedId, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  const pending = useRef<{ key: string; signature: string } | null>(null);
  const query = useQuery({
    queryKey: [
      'accounting',
      'financial-events',
      bookId,
      context,
      scope,
      cursor,
      item.financeVersion,
    ],
    queryFn: () =>
      apiRequest<AccountingFinancialEventPageV1>(
        '/finance/accounting/books/' +
          bookId +
          '/financial-events?' +
          new URLSearchParams({
            ...scope,
            ...(cursor ? { before: cursor } : {}),
          }),
      ),
    refetchInterval: 30000,
  });
  const rows = query.data?.items ?? [];
  const selected = rows.find(
    (e) => e.id === selectedId && !e.journal && !e.voided && !e.dailyPosting,
  );
  const snapshot = useQuery({
    queryKey: ['accounting', 'inbox-snapshot', bookId, context],
    queryFn: () => accountingApi.snapshot(bookId),
    enabled: Boolean(selected),
  });
  async function refresh() {
    await client.invalidateQueries({
      queryKey: ['accounting', 'financial-events', bookId],
    });
  }
  async function write<T>(fn: () => Promise<T>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      return await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت ناموفق بود.');
      await refresh();
      return undefined;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function run<T>(
    action: string,
    payload: AccountingCommandV1['payload'],
  ) {
    if (
      action !== 'financial-event-journal' ||
      !selected ||
      (!payload.typeId && !selected.kind.startsWith('RECEIPT_ALLOCATION'))
    )
      return;
    return write(async () => {
      const signature = JSON.stringify(payload);
      if (pending.current?.signature !== signature)
        pending.current = { signature, key: crypto.randomUUID() };
      const result = await accountingApi.command<T>(bookId, action, {
        key: pending.current.key,
        payload,
      });
      pending.current = null;
      return result;
    });
  }
  const prepare = () =>
    write(async () => {
      await apiRequest(
        '/finance/inbox/purchase-reviews/' +
          scope.inboxSource +
          '/' +
          scope.inboxIds +
          '/payable',
        { method: 'POST', body: '{}' },
      );
      await refresh();
    });
  const dailyLink =
    '/finance/accounting/receipts-payments/reports?' +
    new URLSearchParams({ bookId, daily: 'inbox' }) +
    '#daily-posting';
  const sales = scope.inboxSource === 'SALES';
  const types =
    snapshot.data?.configurations.filter(
      (c) => c.kind === 'voucher-types' && c.active,
    ) ?? [];
  const complete = !cursor && !query.data?.nextCursor;
  return (
    <section
      aria-label="اسناد حسابداری عملیات"
      className="min-w-0 space-y-3 rounded-xl border bg-background p-3 text-sm"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold">
            {sales ? 'اسناد حسابداری قرارداد' : 'اسناد خرید و پرداخت کارگزار'}
          </h3>
          <span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">
            {periodTitle}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={busy || query.isFetching}
          onClick={() => void refresh()}
        >
          {query.isFetching ? 'در حال دریافت وضعیت…' : 'تازه‌سازی وضعیت اسناد'}
        </Button>
      </header>
      <p className="text-xs leading-6 text-muted-foreground">
        تازه‌سازی فقط وضعیت اسناد دوره انتخابی را می‌خواند و سندی ایجاد یا
        ویرایش نمی‌کند.
      </p>
      {query.isError ? (
        <p role="alert">{query.error.message}</p>
      ) : query.isPending ? (
        <p role="status">در حال دریافت رویدادها…</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-start text-xs">
              <thead className="bg-muted text-start">
                <tr>
                  {['عملیات و تاریخ', 'مبلغ', 'وضعیت سند', 'شماره و اقدام'].map(
                    (t) => (
                      <th className="p-3 text-start" key={t}>
                        {t}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {phases.flatMap((phase, i) => {
                  if (!sales && i < 2) return [];
                  const events = rows.filter((e) => phaseByKind[e.kind] === i);
                  if (!events.length && complete)
                    return [
                      <tr
                        key={phase}
                        className="border-t text-muted-foreground"
                      >
                        <td className="p-3">
                          {
                            [
                              'فروش قرارداد',
                              'دریافت مشتری',
                              'خرید بلیت یا خدمات',
                              'پرداخت کارگزار',
                            ][i]
                          }
                          <p className="mt-1 text-xs text-muted-foreground">
                            {phaseHints[i]}
                          </p>
                        </td>
                        <td className="p-3" colSpan={3}>
                          {item.receiptContext?.contractCancelled &&
                          (i === 0 || i === 2) ? (
                            'قرارداد لغو شده است و در دوره انتخابی رویدادی برای این مرحله وجود ندارد.'
                          ) : i === 2 &&
                            item.purchaseReview &&
                            item.status === 'APPROVED' &&
                            item.fiscalBucket !== 'CARRY_FORWARD' ? (
                            <Button
                              type="button"
                              variant="outline"
                              permission="finance.journal.create"
                              disabled={busy}
                              onClick={() => void prepare()}
                            >
                              آماده‌سازی خرید تأییدشده برای صدور سند
                            </Button>
                          ) : i === 2 ? (
                            'رویداد خرید موجود نیست. تأیید خرید را بررسی کنید.'
                          ) : i === 3 ? (
                            'رویداد پرداختی در این دوره وجود ندارد.'
                          ) : i === 0 ? (
                            'رویداد فروش در این دوره دیده نمی‌شود. تأیید قرارداد و تأیید مالی دریافت یا مسیر ثبت روزانه را بررسی کنید.'
                          ) : (
                            'رویدادی در این دوره یافت نشد.'
                          )}
                        </td>
                      </tr>,
                    ];
                  return events.map((e) => {
                    const journal = e.journal;
                    const missingRule = e.lastError?.includes(
                      'قاعده مصوب برای این رویداد تنظیم نشده',
                    );
                    const held =
                      item.receiptContext?.contractCancelled &&
                      e.kind === 'CUSTOMER_RECEIPT' &&
                      e.source === 'SALES';
                    const errorText = held
                      ? 'قرارداد لغو شده است. پیش از صدور دستی سند، واریز را بررسی کنید.'
                      : missingRule
                        ? 'قاعده خودکار تعریف نشده است. می‌توانید سند را دستی تنظیم کنید.'
                        : e.lastError;
                    const shared = sales && e.source === 'TICKET';
                    return (
                      <tr
                        key={e.id}
                        className={
                          'border-t ' +
                          (e.id === selectedId ? 'bg-primary/5' : '')
                        }
                      >
                        <td className="p-3 leading-6">
                          <strong>{labels[e.kind] ?? phase}</strong>
                          <p className="text-xs text-muted-foreground">
                            {phaseHints[i]}
                          </p>
                          {shared && (
                            <div className="text-amber-700">
                              مبلغ کل خرید ظرفیت بلیت، مستقل از سهم قرارداد
                            </div>
                          )}
                          <div className="text-muted-foreground">
                            {new Date(e.occurredAt).toLocaleDateString(
                              'fa-IR',
                              { timeZone: 'Asia/Tehran' },
                            )}{' '}
                            {e.reference}
                          </div>
                        </td>
                        <td className="whitespace-nowrap p-3 font-semibold tabular-nums">
                          <bdi>
                            {formatSalesMoney(e.amount)} {e.currency}
                          </bdi>
                        </td>
                        <td className="p-3">
                          <span
                            className={
                              'inline-block rounded-md px-2 py-1 ' +
                              (journal?.status === 'POSTED'
                                ? 'bg-emerald-100 text-emerald-900'
                                : 'bg-muted')
                            }
                          >
                            {e.voided
                              ? 'باطل‌شده'
                              : journal
                                ? (statusLabels[journal.status] ??
                                  journal.status)
                                : e.dailyPosting
                                  ? 'در مسیر ثبت روزانه'
                                  : 'بدون سند'}
                          </span>
                          {!journal &&
                            !e.voided &&
                            !e.dailyPosting &&
                            errorText && (
                              <div
                                className={
                                  missingRule
                                    ? 'mt-1 max-w-xs text-muted-foreground'
                                    : 'mt-1 max-w-xs text-destructive'
                                }
                              >
                                {errorText}
                              </div>
                            )}
                        </td>
                        <td className="p-3">
                          {journal ? (
                            journal.bookId === bookId ? (
                              <Link
                                prefetch={false}
                                className="text-primary underline"
                                href={
                                  ledger +
                                  'documents/journals?' +
                                  new URLSearchParams({
                                    bookId,
                                    journalId: journal.id,
                                  })
                                }
                              >
                                مشاهده سند {journal.number ?? ''}
                              </Link>
                            ) : (
                              'دفتر دیگر'
                            )
                          ) : e.voided ? (
                            '—'
                          ) : e.dailyPosting ? (
                            <Link
                              prefetch={false}
                              className="text-primary underline"
                              href={dailyLink}
                            >
                              پیگیری ثبت روزانه
                            </Link>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              permission="finance.journal.create"
                              disabled={busy}
                              onClick={() => {
                                select(e.id);
                                setError('');
                                setNotice('');
                              }}
                            >
                              تنظیم و ایجاد سند
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  });
                })}
              </tbody>
            </table>
          </div>
          {!complete && (
            <div className="flex gap-2">
              <Button
                type="button"
                disabled={!cursor || busy}
                onClick={() => {
                  select('');
                  setCursor('');
                }}
              >
                ابتدا
              </Button>
              <Button
                type="button"
                disabled={!query.data?.nextCursor || busy}
                onClick={() => {
                  select('');
                  setCursor(query.data?.nextCursor ?? '');
                }}
              >
                ادامه رویدادها
              </Button>
            </div>
          )}
          {selected &&
            (snapshot.isError ? (
              <p role="alert">{snapshot.error.message}</p>
            ) : snapshot.isPending ? (
              <p role="status">در حال دریافت حساب‌های دفتر…</p>
            ) : !types.length &&
              !selected.kind.startsWith('RECEIPT_ALLOCATION') ? (
              <Link
                prefetch={false}
                href={
                  ledger +
                  'base-information/lists/voucher-types?bookId=' +
                  bookId
                }
              >
                ابتدا نوع سند فعال را در دفتر تعریف کنید.
              </Link>
            ) : (
              <FinancialEventEditor
                key={selected.id}
                manual
                initialTypeId={
                  types.find(
                    (t) => t.title === phases[phaseByKind[selected.kind]!],
                  )?.id ?? ''
                }
                selected={selected}
                book={snapshot.data}
                run={run}
                busy={busy}
                close={() => select('')}
                refresh={refresh}
                onNotice={setNotice}
              />
            ))}
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Link
          prefetch={false}
          className="inline-block text-xs text-primary underline"
          href={ledger + 'documents/lists/journals?bookId=' + bookId}
        >
          فهرست اسناد برای بررسی و ثبت نهایی
        </Link>
        {sales && (
          <Link
            prefetch={false}
            className="text-xs text-primary underline"
            href={dailyLink}
          >
            ثبت روزانه و قواعد خودکار دفتر
          </Link>
        )}
      </div>
    </section>
  );
}
