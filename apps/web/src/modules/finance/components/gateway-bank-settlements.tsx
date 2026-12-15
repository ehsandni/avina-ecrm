'use client';
import { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FinanceSettlementAccountV1 } from '@nora/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Landmark, Plus, RefreshCw, X } from 'lucide-react';
import { remainingAfterAmount, sumDecimalAmounts } from '../model/finance-core';
import { DatePicker } from '@/components/ui/date-picker';
import { Button } from '@/components/ui/button';
import { FinanceBoundProof } from './finance-bound-proof';
import { apiRequest, FinanceInboxApiError } from '../api/finance-inbox-api';
type Source = {
  paymentId?: string;
  websiteReceiptId?: string;
  contract: string;
  reference: string;
  amount: string;
};
type Row = {
  id: string;
  accountId: string;
  reference: string;
  amount: string;
  currencyCode: string;
  fee: string | null;
  version: number;
  status: 'NEW' | 'APPROVED' | 'REJECTED';
  occurredAt: string;
  reason: string;
  allocations: { id: string; amount: string }[];
};
const base = '/finance/gateway-bank-settlements';
const field =
  'mt-1 block w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-sm focus-visible:outline-primary disabled:opacity-60';
const statusLabels = {
  NEW: 'در انتظار بررسی',
  APPROVED: 'تأییدشده',
  REJECTED: 'ردشده',
};
function displayAmount(value: string) {
  const [whole, fraction] = value.split('.');
  return (
    BigInt(whole!).toLocaleString('fa-IR') +
    (fraction
      ? '٫' + fraction.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!)
      : '')
  );
}

function normalize(value: string) {
  const input = value
    .trim()
    .replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) % 16))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');
  if (input.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(input))
    return '';
  const clean = input.replaceAll(',', '').replace(/^0+(?=\d)/, '');
  return /^\d{1,20}(\.\d{1,4})?$/.test(clean) ? clean : '';
}

export function settlementSummary(
  entries: { source: { amount: string }; amount: string }[],
  amount: string,
  fee: string,
) {
  const gross = sumDecimalAmounts(entries.map((r) => normalize(r.amount)));
  const net = normalize(amount);
  const difference = gross && remainingAfterAmount(gross, net);
  const validRows =
    entries.length > 0 &&
    entries.length <= 200 &&
    entries.every((r) => {
      const value = normalize(r.amount);
      return (
        value &&
        sumDecimalAmounts([value]) !== '0' &&
        remainingAfterAmount(r.source.amount, value) !== null
      );
    });
  const valid =
    validRows &&
    !!net &&
    sumDecimalAmounts([net]) !== '0' &&
    difference !== null &&
    (!fee.trim() || sumDecimalAmounts([normalize(fee)]) === difference);
  return { gross, difference, valid, validRows };
}

export function GatewayBankSettlements({
  accounts,
  open,
  accountState,
  scope,
  canManage,
}: {
  accounts: readonly FinanceSettlementAccountV1[];
  scope: string;
  open: boolean;
  accountState: 'loading' | 'ready' | 'error';
  canManage: boolean;
}) {
  const client = useQueryClient();
  const [creating, setCreating] = useState(false),
    [reviewId, setReviewId] = useState(''),
    [reviewReason, setReviewReason] = useState(''),
    [notice, notify] = useState(''),
    [accountId, account] = useState(''),
    [search, find] = useState(''),
    [reference, ref] = useState(''),
    [amount, value] = useState(''),
    [fee, charge] = useState(''),
    [date, when] = useState(''),
    [reason, explain] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const [proof, attach] = useState<{
      documentId: string;
      documentVersionId: string;
    }>(),
    [rows, select] = useState<{ source: Source; amount: string }[]>([]);
  const [id, newId] = useState(() => crypto.randomUUID()),
    decision = useRef({ key: '', id: '' });
  const banks = accounts.filter((a) => a.isActive && a.kind === 'BANK');
  const chosen = banks.find((a) => a.id === accountId);
  const summary = settlementSummary(rows, amount, fee);
  const list = useQuery({
    queryKey: ['gateway-settlements', scope],
    queryFn: () => apiRequest<{ data: Row[] }>(base),
    enabled: open,
    retry: false,
  });
  const receipts = useQuery({
    queryKey: ['gateway-receipts', scope, accountId, search],
    queryFn: () =>
      apiRequest<{ data: Source[] }>(
        base + '/receipts?' + new URLSearchParams({ accountId, search }),
      ),
    enabled: open && creating && list.isSuccess && !!chosen && canManage,
    retry: false,
  });
  const sourceId = (r: Source) => r.paymentId ?? r.websiteReceiptId!;
  async function save(row?: Row, action?: string) {
    if (busy || !canManage || !list.isSuccess) return;
    if (
      row &&
      (!reviewReason.trim() || row.id !== reviewId || row.status !== 'NEW')
    )
      return;
    if (
      !row &&
      (!summary.valid ||
        !reference.trim() ||
        !reason.trim() ||
        !receipts.isSuccess)
    )
      return;
    notify('');
    wait(true);
    fail('');
    try {
      if (row) {
        const key = JSON.stringify([row.id, action, reviewReason, row.version]);
        if (key !== decision.current.key)
          decision.current = { key, id: crypto.randomUUID() };
        await apiRequest(base + '/' + row.id + '/decision', {
          method: 'POST',
          body: JSON.stringify({
            operationId: decision.current.id,
            action,
            expectedVersion: row.version,
            reason: reviewReason,
          }),
        });
      } else {
        if (!chosen || !proof || !date)
          throw Error('حساب، تاریخ و مدرک تسویه لازم است.');
        await apiRequest(base, {
          method: 'POST',
          body: JSON.stringify({
            operationId: id,
            accountId,
            reference,
            amount: normalize(amount),
            currencyCode: chosen.currencyCode,
            fee: normalize(fee) || null,
            occurredAt: new Date(date).toISOString(),
            reason,
            ...proof,
            allocations: rows.map(({ source, amount }) => ({
              paymentId: source.paymentId,
              websiteReceiptId: source.websiteReceiptId,
              amount: normalize(amount),
            })),
          }),
        });
        newId(crypto.randomUUID());
        ref('');
        value('');
        charge('');
        select([]);
        attach(undefined);
        explain('');
        account('');
        find('');
        when('');
        setCreating(false);
      }
      setReviewId('');
      setReviewReason('');
      notify(
        row
          ? action === 'APPROVE'
            ? 'واریز بانکی تأیید شد.'
            : 'تسویه رد شد.'
          : 'تسویه برای بررسی ثبت شد.',
      );
      await client.invalidateQueries({
        queryKey: ['finance-guest-receipts', scope],
      });
      await client.invalidateQueries({ queryKey: ['gateway-receipts', scope] });
      await list.refetch();
    } catch (e) {
      fail(e instanceof Error ? e.message : 'ثبت تسویه ناموفق بود.');
    } finally {
      wait(false);
    }
  }

  if (!open && !list.data) return null;
  if (list.isError)
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-sm"
      >
        <span>
          {list.error instanceof FinanceInboxApiError &&
          list.error.status === 403
            ? 'مشاهده تسویه‌ها در این شرکت و دفتر مجاز نیست. شرکت فعال و دسترسی مالی خود را بررسی کنید.'
            : list.error.message}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={list.isFetching}
          onClick={() => void list.refetch()}
        >
          تلاش مجدد
        </Button>
      </div>
    );
  if (!list.data)
    return (
      <p role="status" className="border-t p-4 text-sm">
        در حال دریافت تسویه‌ها…
      </p>
    );
  return (
    <section
      aria-label="تطبیق واریز بانک"
      className="space-y-4 border-t p-4 text-sm [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-64 leading-6 text-muted-foreground">
          یک واریز بانک می‌تواند چند پرداخت درگاه را پوشش دهد. تطبیق آن، دریافت
          مشتری را دوباره ثبت نمی‌کند.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || list.isFetching}
            onClick={() => void list.refetch()}
          >
            <RefreshCw className="size-4" />
            به‌روزرسانی تسویه‌ها
          </Button>
          {canManage && banks.length > 0 && (
            <Button
              size="sm"
              aria-expanded={creating}
              disabled={busy}
              onClick={() => {
                setCreating(!creating);
                setReviewId('');
                setReviewReason('');
                fail('');
                notify('');
              }}
            >
              {creating ? (
                <X className="size-4" />
              ) : (
                <Plus className="size-4" />
              )}
              {creating ? 'بستن فرم' : 'ثبت تسویه جدید'}
            </Button>
          )}
        </div>
      </div>
      {!canManage ? (
        <p className="rounded-lg bg-muted p-3">
          دسترسی شما فقط برای مشاهده تسویه‌هاست.
        </p>
      ) : accountState !== 'ready' || !banks.length ? (
        <p role="status" className="rounded-lg bg-muted p-3">
          {accountState === 'loading'
            ? 'در حال دریافت حساب‌ها…'
            : accountState === 'error'
              ? 'بارگیری حساب‌ها ناموفق بود. از بالای کارتابل، به‌روزرسانی را بزنید.'
              : 'برای ثبت تسویه، ابتدا یک حساب بانکی فعال به این دفتر و شعبه متصل کنید.'}
        </p>
      ) : null}
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 p-3 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        >
          {notice}
        </p>
      )}
      {canManage && creating && banks.length > 0 && (
        <fieldset
          disabled={busy}
          className="min-w-0 space-y-4 rounded-xl border bg-muted/30 p-4"
        >
          <legend className="px-2 font-semibold">مشخصات واریز بانک</legend>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>label]:min-w-0">
            <label>
              حساب واریز بانک
              <select
                className={field}
                value={accountId}
                onChange={(e) => {
                  account(e.target.value);
                  select([]);
                  attach(undefined);
                  newId(crypto.randomUUID());
                  find('');
                  ref('');
                  value('');
                  charge('');
                  when('');
                  explain('');
                  fail('');
                }}
              >
                <option value="">انتخاب حساب</option>
                {banks.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} · {a.currencyCode}
                  </option>
                ))}
              </select>
            </label>
            {chosen && (
              <>
                <label>
                  شماره مرجع واریز
                  <input
                    className={field}
                    maxLength={160}
                    value={reference}
                    onChange={(e) => ref(e.target.value)}
                  />
                </label>
                <div className="min-w-0">
                  <label htmlFor="gateway-settlement-date">زمان واریز</label>
                  <DatePicker
                    id="gateway-settlement-date"
                    includeTime
                    value={date}
                    onChange={when}
                  />
                </div>
                <label>
                  مبلغ واقعی واریز ({chosen.currencyCode})
                  <input
                    className={field}
                    dir="ltr"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => value(e.target.value)}
                  />
                </label>
                <label>
                  کارمزد اعلام‌شده بانک (اختیاری)
                  <input
                    className={field}
                    dir="ltr"
                    inputMode="decimal"
                    value={fee}
                    onChange={(e) => charge(e.target.value)}
                  />
                </label>
                <label>
                  توضیح ثبت تسویه
                  <input
                    className={field}
                    maxLength={2000}
                    value={reason}
                    onChange={(e) => explain(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>
          {chosen && (
            <>
              <div className="grid gap-3 border-t pt-4 sm:grid-cols-2 [&>label]:min-w-0">
                <label>
                  جست‌وجوی قرارداد یا مرجع پرداخت
                  <input
                    className={field}
                    value={search}
                    maxLength={100}
                    onChange={(e) => find(e.target.value)}
                  />
                </label>
                <label>
                  افزودن دریافت مشتری
                  <select
                    aria-label="افزودن دریافت مشتری"
                    className={field}
                    value=""
                    disabled={!receipts.isSuccess || rows.length >= 200}
                    onChange={(e) => {
                      const source = receipts.data?.data.find(
                        (r) => sourceId(r) === e.target.value,
                      );
                      if (
                        source &&
                        !rows.some(
                          (r) => sourceId(r.source) === sourceId(source),
                        )
                      )
                        select([...rows, { source, amount: source.amount }]);
                    }}
                  >
                    <option value="">
                      {receipts.isPending
                        ? 'در حال جست‌وجو…'
                        : receipts.data?.data.length === 0
                          ? 'پرداختی یافت نشد'
                          : 'انتخاب پرداخت درگاه'}
                    </option>
                    {receipts.data?.data
                      .filter(
                        (s) =>
                          !rows.some((r) => sourceId(r.source) === sourceId(s)),
                      )
                      .map((s) => (
                        <option key={sourceId(s)} value={sourceId(s)}>
                          {s.contract} · {s.reference} ·{' '}
                          {displayAmount(s.amount)}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              {receipts.isError && (
                <p role="alert" className="text-destructive">
                  {receipts.error.message}{' '}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void receipts.refetch()}
                  >
                    تلاش مجدد
                  </Button>
                </p>
              )}
              {rows.map((r, i) => (
                <div
                  key={sourceId(r.source)}
                  className="flex flex-wrap items-center gap-3 rounded-lg border bg-surface p-3"
                >
                  <span className="min-w-0 flex-1 basis-36">
                    {r.source.contract} · {r.source.reference}
                    <span className="block text-xs text-muted-foreground">
                      مبلغ پرداخت {displayAmount(r.source.amount)}{' '}
                      {chosen.currencyCode}
                    </span>
                  </span>
                  <label className="min-w-0">
                    مبلغ تخصیص
                    <input
                      className={field}
                      inputMode="decimal"
                      dir="ltr"
                      value={r.amount}
                      onChange={(e) =>
                        select(
                          rows.map((x, j) =>
                            i === j ? { ...x, amount: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => select(rows.filter((_, j) => j !== i))}
                  >
                    حذف ردیف
                  </Button>
                </div>
              ))}
              {rows.length > 0 && (
                <div
                  role="status"
                  className="rounded-lg bg-muted p-3 leading-6"
                >
                  جمع تخصیص‌ها{' '}
                  {summary.gross ? displayAmount(summary.gross) : '—'}{' '}
                  {chosen.currencyCode}
                  {summary.difference !== null && (
                    <>
                      {' '}
                      · اختلاف با واریز {displayAmount(summary.difference)}{' '}
                      {chosen.currencyCode}
                    </>
                  )}
                  {!summary.validRows ? (
                    <p>مبلغ تخصیص باید مثبت و حداکثر برابر مبلغ پرداخت باشد.</p>
                  ) : amount && !summary.valid ? (
                    <p>
                      مبلغ واریز و کارمزد را با جمع تخصیص‌ها تطبیق دهید. حداکثر
                      ۴ رقم اعشار مجاز است.
                    </p>
                  ) : null}
                </div>
              )}
              <div className="min-w-0 [&_input]:max-w-full">
                <FinanceBoundProof
                  key={id}
                  branchId={chosen.branchId}
                  sourceType="gateway_bank_settlement"
                  sourceId={id}
                  onSelect={attach}
                />
              </div>
              <Button
                disabled={
                  busy ||
                  !summary.valid ||
                  !reason.trim() ||
                  !proof ||
                  !reference.trim() ||
                  !date ||
                  !receipts.isSuccess
                }
                onClick={() => void save()}
              >
                ثبت تسویه برای بررسی
              </Button>
            </>
          )}
        </fieldset>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 p-3 text-destructive"
        >
          {error}
        </p>
      )}
      {!list.data.data.length ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/30 p-5 text-muted-foreground">
          <Landmark className="size-5 shrink-0" />
          در این دوره مالی تسویه‌ای ثبت نشده است.
        </div>
      ) : (
        <div className="divide-y rounded-xl border">
          {list.data.data.map((row) => (
            <article key={row.id} className="space-y-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <strong>
                  مرجع {row.reference} · {displayAmount(row.amount)}{' '}
                  {row.currencyCode}
                </strong>
                <span className="rounded-full bg-muted px-3 py-1 text-xs">
                  {statusLabels[row.status]}
                </span>
              </div>
              <p className="text-xs leading-6 text-muted-foreground">
                {accounts.find((a) => a.id === row.accountId)?.title} ·{' '}
                {new Date(row.occurredAt).toLocaleString('fa-IR', {
                  timeZone: 'Asia/Tehran',
                })}{' '}
                · {row.allocations.length.toLocaleString('fa-IR')} تخصیص ·
                کارمزد{' '}
                {row.fee === null ? 'اعلام نشده' : displayAmount(row.fee)}
              </p>
              <p>{row.reason}</p>
              {row.status === 'NEW' && canManage && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  aria-expanded={reviewId === row.id}
                  onClick={() => {
                    setReviewId(reviewId === row.id ? '' : row.id);
                    setReviewReason('');
                    setCreating(false);
                    fail('');
                    notify('');
                  }}
                >
                  بررسی واریز
                </Button>
              )}
              {row.status === 'NEW' && canManage && reviewId === row.id && (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 basis-56">
                    علت تصمیم مالی
                    <input
                      className={field}
                      maxLength={2000}
                      disabled={busy}
                      value={reviewReason}
                      onChange={(e) => setReviewReason(e.target.value)}
                    />
                  </label>
                  <Button
                    size="sm"
                    disabled={busy || !reviewReason.trim()}
                    onClick={() => void save(row, 'APPROVE')}
                  >
                    تأیید واریز
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy || !reviewReason.trim()}
                    onClick={() => void save(row, 'REJECT')}
                  >
                    رد تسویه
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
