'use client';
import {
  accountingDetailLevels,
  accountingDetailTypeIds,
  isAccountingDetailLevelEnabled,
  type AccountingAccountV1,
  type AccountingDetailLevel,
} from '@nora/contracts';
import { chartDetailLevelTitle } from '../accounting-chart-form';

import { useState } from 'react';
import { AccountingWorkflowsPanel } from './accounting-workflows-panel';
import { DailyPostingPanel } from './daily-posting-panel';
import { ReceiptAllocationPanel } from './receipt-allocation-panel';
import { useQuery } from '@tanstack/react-query';
import type {
  AccountingSnapshotV1,
  AccountingFinancialEventV1,
  AccountingFinancialEventPageV1,
  AccountingCommandV1,
} from '@nora/contracts';
import { accountingFinancialEventLabels as labels } from '@nora/contracts';
import { Input, Textarea } from '@/components/ui/form-controls';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { FinanceSourceReferenceLinks } from './finance-source-references';
import { AccountingButton as Button } from './accounting-operations';
import { apiRequest, FinanceInboxApiError } from '../api/finance-inbox-api';

type Event = AccountingFinancialEventV1;
const allocationKind = (kind: string) =>
  kind === 'RECEIPT_ALLOCATION' || kind === 'RECEIPT_ALLOCATION_REVERSAL';

export function AccountingFinancialEvents({
  book,
  run,
  busy,
}: {
  book: AccountingSnapshotV1;
  busy: boolean;
  run: <T = unknown>(
    action: string,
    payload: AccountingCommandV1['payload'],
    version?: number,
  ) => Promise<T | undefined>;
}) {
  const [selected, setSelected] = useState<Event | null>(null);
  const [allocationEventId, setAllocationEventId] = useState<string | null>(
    null,
  );
  const [notice, setNotice] = useState('');
  const [cursor, setCursor] = useState('');
  const [pending, setPending] = useState(false);
  const query = useQuery({
    queryKey: ['accounting', 'financial-events', book.book.id, cursor, pending],
    queryFn: () =>
      apiRequest<AccountingFinancialEventPageV1>(
        `/finance/accounting/books/${book.book.id}/financial-events?${new URLSearchParams({ ...(cursor ? { before: cursor } : {}), ...(pending ? { pending: 'true' } : {}) })}`,
      ),
    refetchInterval: 30_000,
  });
  const reconciliation = useQuery({
    queryKey: ['accounting', 'financial-events-reconciliation', book.book.id],
    queryFn: () =>
      apiRequest<{
        rows: {
          kind: string;
          currency: string;
          state: string;
          count: number;
          amount: string;
        }[];
      }>(
        `/finance/accounting/books/${book.book.id}/financial-events/reconciliation`,
      ),
    refetchInterval: 30_000,
  });
  const states: Record<string, string> = {
    VOIDED: 'باطل‌شده',
    UNLINKED: 'بدون سند',
    DRAFT: 'پیش‌نویس',
    SUBMITTED: 'در انتظار تأیید',
    PENDING_APPROVAL: 'در انتظار تأیید',
    APPROVED: 'تأییدشده',
    POSTED: 'ثبت نهایی',
    CANCELLED: 'لغوشده',
    REVERSED: 'برگشت‌خورده؛ نیازمند تطبیق',
    OTHER_BOOK: 'ثبت در دفتر دیگر',
  };
  const denied = [query.error, reconciliation.error].some(
    (error) =>
      error instanceof FinanceInboxApiError &&
      [401, 403, 404].includes(error.status),
  );
  if (denied)
    return (
      <section>
        <p role="alert">
          دسترسی به اطلاعات این دفتر در دسترس نیست؛ صفحه را دوباره بارگذاری
          کنید.
        </p>
      </section>
    );
  return (
    <section
      className="space-y-4 rounded-xl border p-4"
      aria-label="رویدادهای مالی و ثبت حسابداری"
    >
      <DailyPostingPanel
        key={'daily-' + book.book.id}
        book={book}
        run={run}
        busy={busy}
      />
      <AccountingWorkflowsPanel
        key={book.book.id}
        book={book}
        run={run}
        busy={busy}
      />
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-bold">رویدادهای مالی و ثبت حسابداری</h3>
        <Button variant="outline" onClick={() => void query.refetch()}>
          به‌روزرسانی رویدادها
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        دریافت‌ها و پرداخت‌های تأییدشده، از زمان فعال‌سازی این قابلیت. صدور
        خودکار فقط پیش‌نویس می‌سازد؛ تأیید سند با حسابدار است.
      </p>
      {notice && <p role="status">{notice}</p>}
      <details className="rounded-xl border p-3">
        <summary>گزارش تطبیق عملیات و حسابداری به تفکیک ارز</summary>
        {reconciliation.error ? (
          <p role="alert">{reconciliation.error.message}</p>
        ) : reconciliation.isPending ? (
          <p role="status">در حال بارگذاری گزارش…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  {['عملیات', 'ارز', 'وضعیت', 'تعداد', 'مجموع مبلغ مبدأ'].map(
                    (x) => (
                      <th key={x} className="p-2 text-start">
                        {x}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {reconciliation.data?.rows.map((r) => (
                  <tr key={`${r.kind}:${r.currency}:${r.state}`}>
                    <td className="p-2">{labels[r.kind] ?? 'عملیات مالی'}</td>
                    <td className="p-2">{r.currency}</td>
                    <td className="p-2">
                      {states[r.state] ?? 'در حال رسیدگی'}
                    </td>
                    <td className="p-2">{r.count}</td>
                    <td className="p-2">{r.amount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>

      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          disabled={busy}
          checked={pending}
          onChange={(e) => {
            setPending(e.target.checked);
            setCursor('');
            setSelected(null);
          }}
        />
        فقط رویدادهای بدون سند
      </label>
      {query.error && (
        <p role="alert" className="text-destructive">
          {query.error.message}
        </p>
      )}
      {query.isPending ? (
        <p role="status">در حال بارگذاری…</p>
      ) : !query.data?.items.length ? (
        <p>رویداد مالی جدیدی ثبت نشده است.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                {[
                  'عملیات',
                  'تاریخ',
                  'مبلغ',
                  'مرجع',
                  'وضعیت حسابداری',
                  'اقدام',
                ].map((x) => (
                  <th key={x} className="p-2 text-start">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {query.data.items.map((event) => (
                <tr key={event.id} className="border-t">
                  <td className="p-2">{labels[event.kind] ?? 'پرداخت مالی'}</td>
                  <td className="p-2">
                    {new Date(event.occurredAt).toLocaleDateString('fa-IR', {
                      timeZone: 'Asia/Tehran',
                    })}
                  </td>
                  <td className="p-2">
                    {event.amount} {event.currency}
                  </td>
                  <td className="p-2">
                    {event.reference || '—'}
                    <FinanceSourceReferenceLinks
                      references={event.references}
                    />
                  </td>
                  <td className="p-2">
                    {event.journal
                      ? event.journal.status === 'POSTED'
                        ? 'ثبت نهایی'
                        : event.journal.status === 'CANCELLED'
                          ? 'سند لغوشده؛ نیازمند بررسی'
                          : 'سند ایجاد شده'
                      : event.lastError || 'در انتظار صدور سند'}
                  </td>
                  <td className="p-2">
                    {event.dailyPosting ? (
                      <span>ثبت روزانه</span>
                    ) : event.voided ? (
                      <span>باطل‌شده</span>
                    ) : event.journal ? (
                      <div className="flex flex-wrap gap-2">
                        {event.journal.status === 'DRAFT' &&
                        event.journal.bookId === book.book.id &&
                        event.journal.version ? (
                          <Button
                            permission="finance.journal.create"
                            disabled={busy}
                            onClick={() => {
                              setSelected(event);
                              setNotice('');
                            }}
                          >
                            اصلاح پیش‌نویس از مبدأ
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <Button
                        permission="finance.journal.create"
                        onClick={() => {
                          setSelected(event);
                          setNotice('');
                        }}
                      >
                        تنظیم و ایجاد سند
                      </Button>
                    )}
                    {event.source === 'SALES' &&
                      (event.kind === 'CUSTOMER_RECEIPT' ||
                        (allocationKind(event.kind) && event.basisEventId)) && (
                        <Button
                          permission="finance.journal.read"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            setAllocationEventId(event.basisEventId ?? event.id)
                          }
                        >
                          تخصیص‌های دریافت
                        </Button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={!cursor}
          onClick={() => {
            setCursor('');
            setSelected(null);
          }}
        >
          ابتدای رویدادها
        </Button>
        <Button
          variant="outline"
          disabled={!query.data?.nextCursor}
          onClick={() => {
            setCursor(query.data?.nextCursor ?? '');
            setSelected(null);
          }}
        >
          رویدادهای بعدی
        </Button>
      </div>
      {book.configurations.some(
        (c) => c.kind === 'financial-event-rules' && c.active,
      ) ? (
        <details className="rounded-xl border p-3">
          <summary>قواعد فعال صدور خودکار پیش‌نویس</summary>
          <ul className="space-y-2">
            {book.configurations
              .filter((c) => c.kind === 'financial-event-rules' && c.active)
              .map((c) => (
                <li
                  key={c.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span>{c.title}</span>
                  <Button
                    permission="finance.account.manage"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        'financial-rule-disable',
                        { id: c.id },
                        c.version,
                      )
                    }
                  >
                    غیرفعال‌کردن قاعده
                  </Button>
                </li>
              ))}
          </ul>
        </details>
      ) : null}
      {allocationEventId && (
        <ReceiptAllocationPanel
          key={allocationEventId}
          eventId={allocationEventId}
          onClose={() => setAllocationEventId(null)}
          onChanged={() => {
            void query.refetch();
            void reconciliation.refetch();
          }}
        />
      )}
      {selected && (
        <FinancialEventEditor
          key={selected.id}
          book={book}
          busy={busy}
          selected={selected}
          run={run}
          close={() => setSelected(null)}
          onNotice={setNotice}
          refresh={query.refetch}
        />
      )}
    </section>
  );
}

type Side = 'debit' | 'credit';
type Mapping = Record<string, string>;
const sides = ['debit', 'credit'] as const;

export function changeEventAccount(
  mapping: Mapping,
  side: Side,
  accountId: string,
) {
  if (mapping[side + 'AccountId'] === accountId) return mapping;
  const next = { ...mapping, [side + 'AccountId']: accountId };
  for (const level of accountingDetailLevels)
    delete next[side + 'Detail' + level + 'Id'];
  return next;
}

function accountHints(kind: string) {
  switch (kind) {
    case 'SALES_CONTRACT_CONFIRMED':
      return {
        debit: 'مطالبات از خریدار قرارداد',
        credit: 'تعهد ارائه خدمت به خریدار',
      };
    case 'CUSTOMER_RECEIPT':
      return {
        debit: 'بانک یا صندوق دریافت‌کننده',
        credit: 'حساب مشتری یا پیش‌دریافت',
      };
    case 'TICKET_PAYABLE':
    case 'RESERVATION_PAYABLE':
    case 'SUPPLIER_INVOICE_APPROVED':
      return {
        debit: 'خرید بلیت یا خدمات',
        credit: 'بدهی به کارگزار یا تأمین‌کننده',
      };
    case 'TICKET_PAYMENT':
    case 'RESERVATION_PAYMENT':
    case 'SUPPLIER_PAYMENT':
      return {
        debit: 'بدهی به کارگزار یا تأمین‌کننده',
        credit: 'بانک یا صندوق پرداخت‌کننده',
      };
    default:
      return { debit: 'انتخاب معین بدهکار', credit: 'انتخاب معین بستانکار' };
  }
}

function detailField(
  book: AccountingSnapshotV1,
  account: AccountingAccountV1,
  level: AccountingDetailLevel,
) {
  const attrs = account.attributes;
  const types = accountingDetailTypeIds(attrs, level);
  const legacy = attrs[`detail${level}TypeId`];
  const required = attrs[`detail${level}Required`] === true;
  const enabled = isAccountingDetailLevelEnabled(attrs, level);
  // Older accounts may accept an untyped detail at levels 4–6.
  if (!required && (!enabled || (level > 6 && !types.length))) return [];
  const details = book.details.filter(
    (d) =>
      enabled &&
      d.active &&
      d.bookId === book.book.id &&
      (!legacy || d.typeId === legacy) &&
      ((level <= 6 && !types.length) || types.includes(d.typeId)),
  );
  const titles = book.configurations
    .filter((t) => t.kind === 'detail-types' && types.includes(t.id))
    .map((t) => t.title);
  return [
    {
      level,
      required,
      details,
      title: chartDetailLevelTitle(attrs, level),
      types: titles.join('، '),
    },
  ];
}

export function eventSide(
  book: AccountingSnapshotV1,
  selected: Event,
  mapping: Mapping,
  side: Side,
) {
  const sale = selected.kind === 'SALES_CONTRACT_CONFIRMED';
  const foreign = selected.currency !== book.book.baseCurrency;
  const accounts = book.accounts.filter(
    (a) =>
      a.bookId === book.book.id &&
      a.active &&
      a.level === 'SUBSIDIARY' &&
      (!foreign || a.attributes.multiCurrency === true) &&
      (!sale ||
        (a.permanent &&
          (side === 'debit'
            ? a.nature === 'DEBIT'
            : a.nature === 'CREDIT' && a.attributes.revaluable !== true))),
  );
  const account = accounts.find((a) => a.id === mapping[side + 'AccountId']);
  const fields = account
    ? accountingDetailLevels.flatMap((level) =>
        detailField(book, account, level),
      )
    : [];
  const ready =
    !!account &&
    fields.every(({ level, details, required }) => {
      const value = mapping[side + 'Detail' + level + 'Id'];
      return value ? details.some((d) => d.id === value) : !required;
    });
  return { side, accounts, account, fields, ready };
}

export function FinancialEventEditor({
  book,
  busy,
  run,
  selected,
  close,
  onNotice,
  refresh,
  manual = false,
  initialTypeId,
}: Parameters<typeof AccountingFinancialEvents>[0] & {
  selected: Event;
  close: () => void;
  onNotice: (message: string) => void;
  refresh: () => Promise<unknown>;
  manual?: boolean;
  initialTypeId?: string;
}) {
  const derivedSelected = allocationKind(selected.kind);
  const [mapping, setMapping] = useState<Record<string, string>>(
    initialTypeId ? { typeId: initialTypeId } : {},
  );
  const options = (rows: { id: string; title: string; code?: string }[]) =>
    rows.map((r) => ({ value: r.id, label: `${r.code ?? ''} ${r.title}` }));
  const hints = accountHints(selected.kind);
  const columns = derivedSelected
    ? []
    : sides.map((side) => eventSide(book, selected, mapping, side));
  const sameAccount =
    !!mapping.debitAccountId &&
    mapping.debitAccountId === mapping.creditAccountId;
  const foreign =
    !derivedSelected && selected.currency !== book.book.baseCurrency;
  const rates = foreign
    ? book.fxRates.filter(
        (r) =>
          r.status === 'APPROVED' &&
          r.currency === selected.currency &&
          r.validFrom <= selected.occurredAt &&
          r.validTo >= selected.occurredAt,
      )
    : [];
  const validRate =
    !foreign ||
    (mapping.fxSnapshotId
      ? rates.some((r) => r.id === mapping.fxSnapshotId)
      : rates.length === 1);
  const validType = book.configurations.some(
    (t) => t.kind === 'voucher-types' && t.active && t.id === mapping.typeId,
  );
  const ready =
    derivedSelected ||
    (validType && validRate && !sameAccount && columns.every((c) => c.ready));
  const submit = async (rule: boolean) => {
    if (busy || !ready || (manual && rule)) return;
    const result = await run(
      rule ? 'financial-rule-save' : 'financial-event-journal',
      {
        eventId: selected.id,
        ...(derivedSelected
          ? {
              documentDate: mapping.documentDate ?? '',
              periodId: mapping.periodId ?? '',
              latePostingReason: mapping.latePostingReason ?? '',
            }
          : mapping),
        ...(!rule && selected.journal ? { rebuild: true } : {}),
      },
      !rule ? selected.journal?.version : undefined,
    );
    if (result) {
      onNotice(
        rule
          ? 'قاعده برای رویدادهای جدید همین طرف حساب، ارز و حساب پرداخت ذخیره شد. برای این رویداد، ایجاد پیش‌نویس را بزنید.'
          : 'پیش‌نویس ایجاد شد؛ تأیید و ثبت نهایی از فهرست اسناد انجام می‌شود.',
      );
      if (!rule) close();
      await refresh();
    }
  };
  return (
    <form
      className="space-y-4 rounded-xl bg-muted/30 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void submit(false);
      }}
    >
      <h4 className="font-bold text-base">
        سند {labels[selected.kind] ?? 'پرداخت مالی'} · {selected.amount}{' '}
        {selected.currency}
      </h4>
      <p className="text-sm">
        تاریخ عملیات{' '}
        <bdi>
          {new Date(selected.occurredAt).toLocaleDateString('fa-IR', {
            timeZone: 'Asia/Tehran',
          })}
        </bdi>
        {' · '}مبلغ از عملیات خوانده می‌شود. ثبت نهایی پس از بررسی پیش‌نویس
        انجام می‌شود.{' '}
        {selected.kind.endsWith('_PAYABLE')
          ? 'برای خرید تسویه‌نشده طرف بستانکار را حساب بدهی کارگزار انتخاب کنید. این سند پرداخت بانکی ایجاد نمی‌کند.'
          : selected.kind === 'CUSTOMER_RECEIPT'
            ? 'دریافت وجه به‌تنهایی درآمد نیست.'
            : ''}
      </p>
      {!derivedSelected && (
        <div className="space-y-1">
          <p className="text-sm font-semibold">نوع سند رویداد</p>
          <SearchCombobox
            required
            placeholder="نوع سند را انتخاب کنید"
            label="نوع سند رویداد"
            value={mapping.typeId ?? ''}
            onValueChange={(value) =>
              setMapping((m) => ({ ...m, typeId: value }))
            }
            options={options(
              book.configurations.filter(
                (c) => c.kind === 'voucher-types' && c.active,
              ),
            )}
          />
        </div>
      )}
      {derivedSelected && (
        <p>
          حساب، تفصیلی، نوع سند و نرخ حمل‌شده از دریافت اصلی حفظ می‌شوند؛ مبلغ
          دفتری این تخصیص {selected.carryingAmount} {selected.carryingCurrency}{' '}
          است.
        </p>
      )}
      <details className="rounded-xl border p-3">
        <summary>ثبت در دوره یا تاریخی متفاوت از عملیات</summary>
        <p className="text-sm">
          زمان اصلی عملیات حفظ می‌شود. تاریخ ثبت باید در دوره باز باشد و تغییر
          آن با علت و تأیید مستقل سند انجام می‌شود.
        </p>
        <div className="my-3 grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <p>تاریخ ثبت حسابداری رویداد</p>
            <DatePicker
              aria-label="تاریخ ثبت حسابداری رویداد"
              value={mapping.documentDate ?? ''}
              onChange={(value) =>
                setMapping((m) => ({ ...m, documentDate: value }))
              }
            />
          </div>
          <div className="space-y-1">
            <p>دوره ثبت رویداد</p>
            <SearchCombobox
              placeholder="دوره باز مرتبط با عملیات"
              label="دوره ثبت رویداد"
              value={mapping.periodId ?? ''}
              onValueChange={(value) =>
                setMapping((m) => ({ ...m, periodId: value }))
              }
              options={book.periods
                .filter((p) => p.status === 'OPEN')
                .map((p) => ({
                  value: p.id,
                  label: `${p.startDate} — ${p.endDate}`,
                }))}
            />
          </div>
        </div>
        <label>
          علت ثبت در تاریخ متفاوت
          <Textarea
            placeholder="علت تغییر تاریخ را حداقل در ۱۰ حرف بنویسید"
            maxLength={500}
            value={mapping.latePostingReason ?? ''}
            onChange={(e) =>
              setMapping((m) => ({
                ...m,
                latePostingReason: e.target.value,
              }))
            }
          />
        </label>
      </details>
      {foreign && (
        <div className="space-y-1">
          <p className="text-sm font-semibold">نرخ مصوب در تاریخ عملیات</p>
          {rates.length ? (
            <SearchCombobox
              label="نرخ مصوب در تاریخ عملیات"
              placeholder="نرخ مصوب را انتخاب کنید"
              value={
                mapping.fxSnapshotId || (rates.length === 1 ? rates[0]!.id : '')
              }
              onValueChange={(value) =>
                setMapping((m) => ({ ...m, fxSnapshotId: value }))
              }
              options={rates.map((r) => ({
                value: r.id,
                label: `${r.currency} · ${r.rate} · ${r.source}`,
              }))}
            />
          ) : (
            <p role="alert" className="text-destructive">
              برای این ارز در تاریخ عملیات نرخ مصوب وجود ندارد.
            </p>
          )}
        </div>
      )}
      {!derivedSelected && (
        <>
          {!manual && (
            <label className="block">
              عنوان قاعده (برای ذخیره خودکار)
              <Input
                placeholder="نام قاعده برای عملیات مشابه"
                maxLength={160}
                value={mapping.title ?? ''}
                onChange={(e) =>
                  setMapping((m) => ({ ...m, title: e.target.value }))
                }
              />
            </label>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {columns.map(({ side, accounts, account, fields }) => {
              const debit = side === 'debit';
              const name = debit ? 'بدهکار' : 'بستانکار';
              return (
                <fieldset
                  key={side}
                  className="min-w-0 space-y-3 rounded-xl border bg-background p-3"
                >
                  <legend
                    className={
                      debit
                        ? 'rounded-lg bg-emerald-100 px-3 py-1 font-bold text-emerald-900'
                        : 'rounded-lg bg-rose-100 px-3 py-1 font-bold text-rose-900'
                    }
                  >
                    {name}
                  </legend>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">
                      {debit ? 'معین بدهکار' : 'معین بستانکار'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {hints[side]}
                    </p>
                    <SearchCombobox
                      label={
                        debit ? 'حساب بدهکار رویداد' : 'حساب بستانکار رویداد'
                      }
                      placeholder="جست‌وجوی کد یا عنوان معین"
                      required
                      value={mapping[side + 'AccountId'] ?? ''}
                      onValueChange={(value) =>
                        setMapping((m) => changeEventAccount(m, side, value))
                      }
                      options={options(accounts)}
                    />
                    {!accounts.length && (
                      <p className="text-xs text-destructive">
                        معین فعال و سازگار با این عملیات در دفتر پیدا نشد.
                      </p>
                    )}
                  </div>
                  {account && !fields.length && (
                    <p className="text-xs text-muted-foreground">
                      این معین تفصیلی ندارد.
                    </p>
                  )}
                  {fields.map(({ level, required, title, details, types }) => {
                    const key = side + 'Detail' + level + 'Id';
                    return (
                      <div key={account!.id + key} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span>
                            تفصیلی {title}
                            {types && ' · ' + types}
                          </span>
                          {required ? (
                            <span className="text-destructive">الزامی</span>
                          ) : (
                            <span className="text-muted-foreground">
                              اختیاری
                            </span>
                          )}
                        </div>
                        <SearchCombobox
                          label={`تفصیلی ${level} ${name}`}
                          required={required}
                          placeholder={
                            details.length
                              ? 'جست‌وجوی کد یا نام تفصیلی'
                              : 'تفصیلی سازگار یافت نشد'
                          }
                          disabled={!details.length}
                          value={mapping[key] ?? ''}
                          onValueChange={(value) =>
                            setMapping((m) => ({ ...m, [key]: value }))
                          }
                          options={options(details)}
                        />
                      </div>
                    );
                  })}
                </fieldset>
              );
            })}
          </div>
          {sameAccount && (
            <p role="alert" className="text-destructive">
              حساب بدهکار و بستانکار باید متفاوت باشند.
            </p>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={busy || !ready}
          permission="finance.journal.create"
        >
          {selected.journal
            ? 'بازسازی پیش‌نویس از مبدأ'
            : 'ایجاد پیش‌نویس رویداد'}
        </Button>
        {!manual && !derivedSelected && (
          <Button
            type="button"
            disabled={busy || !ready}
            permission="finance.account.manage"
            onClick={() => void submit(true)}
          >
            ذخیره قاعده برای رویدادهای بعدی
          </Button>
        )}
        <Button type="button" variant="outline" onClick={close}>
          بستن فرم
        </Button>
      </div>
    </form>
  );
}
