'use client';
import { downloadStarted, downloadFailed } from '@/components/ui/file-feedback';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAccessActor } from '@/modules/iam/access-context';
import type {
  AccountingSnapshotV1,
  AccountingTurnoverV1,
} from '@nora/contracts';
import { AccountingButton as Button } from './accounting-operations';
import { FormField } from '@/components/ui/form-controls';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { authenticatedFetch } from '@/lib/authenticated-fetch';
import { apiRequest } from '../api/finance-inbox-api';
import { accountingApi } from '../api/accounting-api';
import Link from '@/i18n/link';
import { completionJournalHref } from '../accounting-completion-routes';
import {
  BalancePriorityPicker,
  BalanceSecondaryFilters,
  balanceAxisChoices,
  fiscalMonths,
} from './accounting-balance-options';
import { BalancePreview } from './accounting-balance-preview';
export function AccountingReportWorkspace({
  book,
  turnoverMode = false,
}: {
  book: AccountingSnapshotV1;
  turnoverMode?: boolean;
}) {
  const [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [periodId, setPeriodId] = useState(
      book.periods.find(
        (p) =>
          p.startDate <= new Date().toISOString().slice(0, 10) &&
          p.endDate >= new Date().toISOString().slice(0, 10),
      )?.id ??
        book.periods[0]?.id ??
        '',
    ),
    [axes, setAxes] = useState(['SUBSIDIARY']),
    [accountId, setAccountId] = useState('');
  const actorId = useAccessActor()?.userId;
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [reportFilter, setReportFilter] = useState('');
  const [structure, setStructure] = useState('4');
  const [balanceType, setBalanceType] = useState('ALL');
  const [selection, setSelection] = useState<{
    filter: string;
    accountId: string;
    page: number;
    title: string | undefined;
  } | null>(null);
  const [secondary, setSecondary] = useState(false),
    [options, setOptions] = useState<Record<string, string>>({}),
    [separate, setSeparate] = useState(false);
  const [dateMode, setDateMode] = useState('date');
  const [minNumber, setMinNumber] = useState('');
  const [maxNumber, setMaxNumber] = useState('');
  const [splitOpening, setSplitOpening] = useState(false);
  const [detailMode, setDetailMode] = useState('level');
  const choices = balanceAxisChoices(book, detailMode);
  const axisTitle = (axis: string) =>
    choices.find((c) => c.id === axis)?.label ?? axis;
  const statuses = options.statuses || 'POSTED';
  const period = book.periods.find((p) => p.id === periodId);
  const months = useMemo(
    () => (period ? fiscalMonths(period.startDate, period.endDate) : []),
    [period],
  );
  const query: Record<string, string> = turnoverMode
    ? { from, to, periodId }
    : {
        ...options,
        ...(dateMode === 'number' ? { minNumber, maxNumber } : {}),
        ...(structure === '8' && splitOpening ? { splitOpening: 'true' } : {}),
        from,
        to,
        periodId,
        priorities: axes.join(','),
        structure,
        balanceType,
      };
  function updateAxes(next: string[]) {
    setAxes(next);
    setOptions((previous) =>
      Object.fromEntries(
        Object.entries(previous).filter(
          ([k]) => !k.startsWith('only') || next.includes(k.slice(4)),
        ),
      ),
    );
  }
  function setOption(k: string, value: string) {
    setOptions((prev) => ({ ...prev, [k]: value }));
  }

  const filter = JSON.stringify([actorId, book.book.id, query]);
  const showReport = reportFilter === filter;
  const showTurnover =
    selection?.filter === filter && selection.accountId === accountId;
  const reportQuery = useQuery({
    queryKey: ['accounting', 'trial-balance', filter],
    enabled: showReport,
    queryFn: () => accountingApi.report(book.book.id, query),
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });
  const page = selection?.page ?? 1;
  const turnoverQuery = useQuery({
    queryKey: ['accounting', 'turnover', filter, accountId, page],
    enabled: showTurnover,
    queryFn: () =>
      apiRequest<AccountingTurnoverV1>(
        `/finance/accounting/books/${book.book.id}/reports/turnover?${new URLSearchParams({ ...query, ...(turnoverMode ? { accountId } : { scope: accountId }), page: String(page) })}`,
      ),
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });
  const currentReport =
    showReport && !reportQuery.isError ? reportQuery.data : null;
  const currentTurnover =
    showTurnover && !turnoverQuery.isError ? turnoverQuery.data : null;
  const busy = reportQuery.isFetching || turnoverQuery.isFetching || exporting;
  const error =
    exportError ||
    (showTurnover && turnoverQuery.error?.message) ||
    (showReport && reportQuery.error?.message);
  const generate = () => {
    setExportError('');
    setSelection(null);
    if (showReport) void reportQuery.refetch();
    else setReportFilter(filter);
  };
  const browse = (id: string, nextPage = 1, title = selection?.title) => {
    setExportError('');
    if (showTurnover && id === accountId && nextPage === page)
      void turnoverQuery.refetch();
    setAccountId(id);
    setSelection({ filter, accountId: id, page: nextPage, title });
  };
  const download = async () => {
    setExporting(true);
    setExportError('');
    try {
      const response = await authenticatedFetch(
        `${getPublicApiBaseUrl()}/finance/accounting/books/${book.book.id}/reports/trial-balance/export?${new URLSearchParams(query)}`,
        getPublicApiBaseUrl()!,
        { credentials: 'include', cache: 'no-store' },
      );
      if (!response.ok) throw new Error('دریافت خروجی گزارش ناموفق بود.');
      const url = URL.createObjectURL(await response.blob()),
        a = document.createElement('a');
      a.href = url;
      a.download = 'accounting-trial-balance.xlsx';
      a.click();
      downloadStarted('خروجی تراز آزمایشی');
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      downloadFailed('خروجی تراز آزمایشی', e);
      setExportError(
        e instanceof Error ? e.message : 'دریافت خروجی ناموفق بود.',
      );
    } finally {
      setExporting(false);
    }
  };
  return (
    <section className="space-y-5">
      <h2 className="text-lg font-black">
        {turnoverMode ? 'گردش حساب' : 'تراز حساب‌ها'}
      </h2>
      {(!showReport || turnoverMode) && (
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (turnoverMode) void browse(accountId);
            else void generate();
          }}
        >
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            {!turnoverMode && (
              <label className="flex items-center gap-2">
                مرور تفصیلی‌ها
                <select
                  className="rounded border bg-background p-1.5"
                  aria-label="مرور تفصیلی‌ها"
                  value={detailMode}
                  onChange={(event) => {
                    setDetailMode(event.target.value);
                    updateAxes(['SUBSIDIARY']);
                  }}
                >
                  <option value="level">سطح تفصیلی</option>
                  <option value="type">نوع تفصیلی</option>
                </select>
              </label>
            )}
            <Button
              disabled={
                busy || !periodId || (turnoverMode ? !accountId : !axes.length)
              }
              type="submit"
            >
              نمایش گزارش
            </Button>
          </div>
          {!turnoverMode && (
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button
                type="button"
                className="rounded border p-2"
                aria-pressed={!secondary}
                onClick={() => setSecondary(false)}
              >
                فیلتر اولیه
              </button>
              <button
                type="button"
                className="rounded border p-2"
                aria-pressed={secondary}
                onClick={() => setSecondary(true)}
              >
                فیلتر ثانویه
              </button>
              <label className="ms-auto">
                <input
                  type="checkbox"
                  checked={separate}
                  onChange={(e) => setSeparate(e.target.checked)}
                />{' '}
                چاپ حساب‌ها در صفحات مجزا
              </label>
            </div>
          )}
          {secondary && !turnoverMode ? (
            <BalanceSecondaryFilters
              book={book}
              axes={axes}
              choices={choices}
              options={{ ...options, statuses }}
              set={setOption}
            />
          ) : (
            <>
              {!turnoverMode && (
                <label>
                  فیلتر زمانی{' '}
                  <select
                    aria-label="فیلتر زمانی"
                    value={dateMode}
                    onChange={(e) => {
                      setDateMode(e.target.value);
                      setFrom('');
                      setTo('');
                    }}
                  >
                    <option value="date">تاریخ</option>
                    <option value="month">ماه</option>
                    <option value="number">شماره سند</option>
                  </select>
                </label>
              )}
              {dateMode === 'number' ? (
                <>
                  <label>
                    از شماره سند{' '}
                    <input
                      className="rounded border bg-background p-1.5"
                      inputMode="numeric"
                      value={minNumber}
                      onChange={(event) => setMinNumber(event.target.value)}
                    />
                  </label>
                  <label>
                    تا شماره سند{' '}
                    <input
                      className="rounded border bg-background p-1.5"
                      inputMode="numeric"
                      value={maxNumber}
                      onChange={(event) => setMaxNumber(event.target.value)}
                    />
                  </label>
                </>
              ) : dateMode === 'month' ? (
                <>
                  <label>
                    از ماه{' '}
                    <select
                      value={from || months[0]?.start || ''}
                      onChange={(e) => setFrom(e.target.value)}
                    >
                      {months.map((m) => (
                        <option key={m.start} value={m.start}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    تا ماه{' '}
                    <select
                      value={to || months.at(-1)?.end || ''}
                      onChange={(e) => setTo(e.target.value)}
                    >
                      {months.map((m) => (
                        <option key={m.end} value={m.end}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <FormField label="از تاریخ">
                    <DatePicker
                      aria-label="از تاریخ"
                      value={from}
                      onChange={setFrom}
                    />
                  </FormField>
                  <FormField label="تا تاریخ">
                    <DatePicker
                      aria-label="تا تاریخ"
                      value={to}
                      onChange={setTo}
                    />
                  </FormField>
                </>
              )}
              <FormField label="دوره مالی">
                <SearchCombobox
                  label="دوره مالی"
                  value={periodId}
                  onValueChange={(id) => {
                    setPeriodId(id);
                    setFrom('');
                    setTo('');
                  }}
                  options={book.periods.map((p) => ({
                    value: p.id,
                    label:
                      book.configurations.find((c) => c.id === p.fiscalYearId)
                        ?.title ?? p.startDate,
                  }))}
                />
              </FormField>
              {turnoverMode ? (
                <FormField label="حساب">
                  <SearchCombobox
                    label="حساب"
                    value={accountId}
                    onValueChange={setAccountId}
                    options={book.accounts.map((a) => ({
                      value: a.id,
                      label: `${a.code} — ${a.title}`,
                    }))}
                  />
                </FormField>
              ) : (
                <>
                  <FormField label="ساختار گزارش" required>
                    <SearchCombobox
                      label="ساختار گزارش"
                      value={structure}
                      onValueChange={setStructure}
                      options={[
                        { value: '2', label: 'دوستونی' },
                        { value: '4', label: 'چهار ستونی' },
                        { value: '6', label: 'شش ستونی' },
                        { value: '8', label: 'هشت ستونی' },
                      ]}
                    />
                  </FormField>
                  <FormField label="نوع مانده" required>
                    <SearchCombobox
                      label="نوع مانده"
                      value={balanceType}
                      onValueChange={setBalanceType}
                      options={[
                        { value: 'DEBIT', label: 'بدهکار' },
                        { value: 'CREDIT', label: 'بستانکار' },
                        { value: 'ALL', label: 'بدهکار بستانکار' },
                        {
                          value: 'NONZERO',
                          label: 'بدهکار بستانکار با مانده غیرصفر',
                        },
                        { value: 'ZERO', label: 'مانده صفر' },
                      ]}
                    />
                  </FormField>
                  {structure === '8' && (
                    <label className="sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={splitOpening}
                        onChange={(event) =>
                          setSplitOpening(event.target.checked)
                        }
                      />{' '}
                      افتتاحیه در ستون مجزا
                    </label>
                  )}
                  <BalancePriorityPicker
                    key={detailMode}
                    value={axes}
                    change={updateAxes}
                    choices={choices}
                  />
                </>
              )}
            </>
          )}
        </form>
      )}
      {showReport && !currentReport && !turnoverMode && (
        <button type="button" onClick={() => setReportFilter('')}>
          بازگشت به تنظیمات
        </button>
      )}
      {reportQuery.isFetching && showReport && (
        <p role="status">در حال دریافت گزارش…</p>
      )}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      {currentReport?.table && !turnoverMode && (
        <div hidden={!!currentTurnover}>
          <BalancePreview
            key={filter}
            table={currentReport.table}
            title={book.book.title + ' · گزارش تراز ' + structure + ' ستونی'}
            subtitle={[
              axes.map(axisTitle).join(' / '),
              [from || period?.startDate, to || period?.endDate]
                .map((d) =>
                  d
                    ? new Date(d).toLocaleDateString('fa-IR', {
                        timeZone: 'UTC',
                      })
                    : '',
                )
                .join(' — '),
              statuses === 'POSTED'
                ? 'اسناد قطعی'
                : 'پیش‌نمایش اسناد ثبت‌نشده در دفتر',
              options.amountBasis === 'FOREIGN'
                ? options.currency
                : book.book.baseCurrency,
            ].join(' · ')}
            separate={separate}
            back={() => {
              setSelection(null);
              setReportFilter('');
            }}
            browse={(r) => browse(JSON.stringify(r.scope), 1, r.values[1])}
            download={
              <Button
                disabled={busy}
                permission="finance.export"
                variant="outline"
                type="button"
                onClick={() => void download()}
              >
                خروجی Excel
              </Button>
            }
          />
        </div>
      )}
      {currentTurnover ? (
        <>
          {!turnoverMode && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setSelection(null)}
            >
              بازگشت
            </Button>
          )}
          <h3 className="font-bold">
            {selection?.title ??
              book.accounts.find((a) => a.id === accountId)?.title}{' '}
            · مانده ابتدای بازه {currentTurnover.opening}
          </h3>
          <div className="overflow-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted">
                <tr>
                  {[
                    'شماره',
                    'معین',
                    'تاریخ',
                    'شرح',
                    'بدهکار',
                    'بستانکار',
                    'مانده',
                    ...(options.amountBasis === 'BOTH'
                      ? ['بدهکار ارزی', 'بستانکار ارزی']
                      : []),
                  ].map((t) => (
                    <th className="p-3 text-start" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {currentTurnover.rows.map((r, i) => (
                  <tr key={r.lineId ?? i} className="border-t">
                    <td className="p-3">
                      <Link
                        href={completionJournalHref(
                          book.book.id,
                          r.journalId,
                          r.lineId,
                        )}
                        className="text-primary"
                      >
                        {r.number ?? 'بدون شماره'}
                      </Link>
                    </td>
                    {[
                      r.accountCode,
                      r.date,
                      r.description,
                      r.debit,
                      r.credit,
                      r.balance,
                      ...(options.amountBasis === 'BOTH'
                        ? [r.foreignDebit, r.foreignCredit]
                        : []),
                    ].map((v, n) => (
                      <td className="p-3" key={n}>
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex gap-3">
            <Button
              variant="outline"
              disabled={busy || currentTurnover.page === 1}
              onClick={() => void browse(accountId, currentTurnover.page - 1)}
            >
              قبلی
            </Button>
            <span>
              صفحه {currentTurnover.page} · {currentTurnover.total} ردیف · مانده
              پایان {currentTurnover.closing}
            </span>
            <Button
              variant="outline"
              disabled={
                busy || currentTurnover.page * 30 >= currentTurnover.total
              }
              onClick={() => void browse(accountId, currentTurnover.page + 1)}
            >
              بعدی
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
