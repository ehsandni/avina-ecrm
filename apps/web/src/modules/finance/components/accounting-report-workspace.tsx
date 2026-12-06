'use client';
import { useState } from 'react';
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
    [level, setLevel] = useState('SUBSIDIARY'),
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
  } | null>(null);
  const query = { from, to, periodId, level, structure, balanceType };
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
        `/finance/accounting/books/${book.book.id}/reports/turnover?${new URLSearchParams({ accountId, periodId, from, to, page: String(page) })}`,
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
  const browse = (id: string, nextPage = 1) => {
    setExportError('');
    if (showTurnover && id === accountId && nextPage === page)
      void turnoverQuery.refetch();
    setAccountId(id);
    setSelection({ filter, accountId: id, page: nextPage });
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
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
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
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (turnoverMode) void browse(accountId);
          else void generate();
        }}
      >
        <FormField label="از تاریخ">
          <DatePicker aria-label="از تاریخ" value={from} onChange={setFrom} />
        </FormField>
        <FormField label="تا تاریخ">
          <DatePicker aria-label="تا تاریخ" value={to} onChange={setTo} />
        </FormField>
        <FormField label="دوره مالی">
          <SearchCombobox
            label="دوره مالی"
            value={periodId}
            onValueChange={setPeriodId}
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
            <FormField label="سطح گزارش">
              <SearchCombobox
                label="سطح گزارش"
                value={level}
                onValueChange={setLevel}
                options={[
                  { value: 'GROUP', label: 'گروه' },
                  { value: 'GENERAL', label: 'کل' },
                  { value: 'SUBSIDIARY', label: 'معین' },
                ]}
              />
            </FormField>
          </>
        )}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button
            disabled={busy || !periodId || (turnoverMode && !accountId)}
            type="submit"
          >
            نمایش گزارش
          </Button>
          {currentReport ? (
            <Button
              disabled={busy}
              permission="finance.export"
              variant="outline"
              type="button"
              onClick={() => void download()}
            >
              خروجی Excel
            </Button>
          ) : null}
        </div>
      </form>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
      {currentReport && !turnoverMode && !currentTurnover ? (
        <>
          <p className="text-sm text-muted-foreground">
            مبنای گزارش: اسناد قطعی · ارز پایه {book.book.baseCurrency}
          </p>
          {currentReport.table ? (
            <div className="overflow-auto border">
              <table className="w-full text-xs" aria-label="گزارش تراز">
                <thead className="bg-muted">
                  <tr>
                    {currentReport.table.headers.slice(0, 2).map((header) => (
                      <th
                        key={header}
                        rowSpan={2}
                        scope="col"
                        className="border p-2 text-start"
                      >
                        {header}
                      </th>
                    ))}
                    {currentReport.table.headers
                      .slice(2)
                      .filter((_, index) => index % 2 === 0)
                      .map((header) => (
                        <th
                          key={header}
                          colSpan={2}
                          scope="colgroup"
                          className="border p-2 text-center"
                        >
                          {header.split(' — ')[0]}
                        </th>
                      ))}
                  </tr>
                  <tr>
                    {currentReport.table.headers.slice(2).map((header) => (
                      <th
                        key={header}
                        scope="col"
                        className="border p-2 text-center"
                      >
                        {header.split(' — ')[1]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {currentReport.table.rows.map((row) => (
                    <tr key={row.accountId} className="border-b">
                      {row.values.map((value, index) => (
                        <td
                          key={index}
                          className="border p-2"
                          dir={index > 1 ? 'ltr' : undefined}
                        >
                          {index === 1 ? (
                            <button
                              type="button"
                              className="text-primary underline"
                              disabled={busy}
                              onClick={() => void browse(row.accountId)}
                            >
                              {value}
                            </button>
                          ) : (
                            value
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-muted font-bold">
                  <tr>
                    {currentReport.table.totals.map((value, index) => (
                      <td
                        key={index}
                        className="border p-2"
                        dir={index > 1 ? 'ltr' : undefined}
                      >
                        {value}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div className="overflow-auto rounded-xl border">
              <table className="w-full text-sm">
                <thead className="bg-muted">
                  <tr>
                    {[
                      'کد',
                      'حساب',
                      'مانده اول دوره',
                      'بدهکار',
                      'بستانکار',
                      'مانده پایان',
                    ].map((t) => (
                      <th key={t} className="p-3 text-start">
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {currentReport.rows.map((r) => (
                    <tr key={r.accountId} className="border-t">
                      <td className="p-3">{r.code}</td>
                      <td className="p-3">
                        <Button
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void browse(r.accountId)}
                        >
                          {r.title}
                        </Button>
                      </td>
                      {[r.opening, r.debit, r.credit, r.balance].map(
                        (value, i) => (
                          <td key={i} className="p-3" dir="ltr">
                            {value}
                          </td>
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!currentReport.table && (
            <p className="font-bold">
              جمع بدهکار {currentReport.debit} · جمع بستانکار{' '}
              {currentReport.credit}
            </p>
          )}
        </>
      ) : null}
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
            {book.accounts.find((a) => a.id === accountId)?.title} · مانده
            ابتدای بازه {currentTurnover.opening}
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
                        {r.number}
                      </Link>
                    </td>
                    {[
                      r.accountCode,
                      r.date,
                      r.description,
                      r.debit,
                      r.credit,
                      r.balance,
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
