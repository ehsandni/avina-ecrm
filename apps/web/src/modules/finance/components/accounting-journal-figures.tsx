'use client';
import { accountingDetailLevels } from '@nora/contracts';
import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListTree, Coins, ChevronLeft, ChevronRight } from 'lucide-react';
import type { AccountingLineV1, AccountingSnapshotV1 } from '@nora/contracts';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/overlays';
import { DocumentIconAction } from './accounting-document-filter';
import { FinanceJournalReadView } from './finance-source-references';
import { DatePicker } from '@/components/ui/date-picker';
import { AccountingDate } from './accounting-date';
import {
  exportAccountingRows,
  loadExportData,
} from '../accounting-view-export';
import { accountingApi } from '../api/accounting-api';

type Figures = {
  page?: number;
  pageSize?: number;
  total?: number;
  totals?: { debit: string; credit: string; balance: string };
  rows: {
    id?: string;
    journalId?: string;
    position?: number;
    reference?: string | null;
    number?: number | null;
    documentDate?: string;
    description?: string;
    periodId?: string;
    currency?: string;
    debit: string;
    credit: string;
    balance: string;
  }[];
};
export function AccountingJournalFigures({
  book,
  row,
  periodId,
  canExport,
}: {
  book: AccountingSnapshotV1;
  row: AccountingLineV1 | undefined;
  periodId: string | undefined;
  canExport: boolean;
}) {
  const [kind, setKind] = useState<
    'document-turnover' | 'document-fx-balance' | null
  >(null);
  const [chooseLevel, setChooseLevel] = useState(false);
  const [level, setLevel] = useState(3);
  const [page, setPage] = useState(1);
  const [term, setTerm] = useState('');
  const [documentDate, setDocumentDate] = useState('');
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<'' | 'documentDate' | 'journalId'>('');
  const [detail, setDetail] = useState<Figures['rows'][number] | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const headers = [
    'شماره عطف',
    'شماره سند',
    'تاریخ سند',
    'شرح',
    'بدهکار',
    'بستانکار',
    'مانده',
  ];
  const cells = (r: Figures['rows'][number]) => [
    r.reference ?? '',
    String(r.number ?? ''),
    r.documentDate ?? '',
    r.description ?? '',
    r.debit,
    r.credit,
    r.balance,
  ];
  const request = {
    accountId: row?.accountId ?? '',
    level: String(level),
    page: String(page),
    search,
    documentDate,
    ...(periodId ? { periodId } : {}),
    ...Object.fromEntries(
      accountingDetailLevels
        .filter((n) => n <= level)
        .map((n) => [`detail${n}Id`, row?.[`detail${n}Id`] ?? '']),
    ),
  };
  const download = async () => {
    if (!canExport || exporting) return;
    setExporting(true);
    setError('');
    try {
      const all = await loadExportData(
        'دریافت اطلاعات گردش حساب',
        accountingApi.analytical<Figures>(book.book.id, 'document-turnover', {
          ...request,
          export: 'true',
        }),
      );
      const file = await exportAccountingRows(
        [['گردش حساب'], headers, ...all.rows.map(cells)],
        'xlsx',
      );
      window.setTimeout(() => URL.revokeObjectURL(file.url), 30000);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'خروجی ساخته نشد.');
    } finally {
      setExporting(false);
    }
  };
  const account = book.accounts.find(
    (account) => account.id === row?.accountId,
  );
  const query = useQuery({
    queryKey: [
      'accounting',
      'document-figures',
      book.book.id,
      kind,
      search,
      documentDate,
      row?.accountId,
      ...accountingDetailLevels.map((n) => row?.[`detail${n}Id`]),
      periodId,
      level,
      page,
    ],
    enabled:
      !!kind && !!account && (kind !== 'document-turnover' || !!periodId),
    queryFn: () =>
      accountingApi.analytical<Figures>(book.book.id, kind!, request),
  });
  const periodTitle = (id: string | undefined) => {
    const period = book.periods.find((period) => period.id === id);
    return (
      book.configurations.find((config) => config.id === period?.fiscalYearId)
        ?.title ??
      period?.startDate ??
      ''
    );
  };
  const open = (next: NonNullable<typeof kind>, selectedLevel: number) => {
    setTerm('');
    setSearch('');
    setDocumentDate('');
    setGroup('');
    setError('');
    setDetail(null);
    setLevel(selectedLevel);
    setPage(1);
    setChooseLevel(false);
    setKind(next);
  };
  return (
    <>
      <div className="relative">
        <DocumentIconAction
          label="گردش"
          shortcut="Alt+T"
          disabled={!account || !periodId}
          onClick={() => setChooseLevel((value) => !value)}
        >
          <ListTree className="size-4" />
        </DocumentIconAction>
        {chooseLevel ? (
          <div
            role="menu"
            aria-label="سطح گردش حساب"
            className="absolute bottom-full z-30 mb-1 min-w-32 rounded border bg-surface p-1 shadow-lg"
          >
            {([3, ...accountingDetailLevels] as const).map((n) => (
              <button
                key={n}
                type="button"
                role="menuitem"
                disabled={n !== 3 && !row?.[`detail${n}Id`]}
                className="block w-full rounded px-3 py-2 text-right text-sm hover:bg-muted disabled:opacity-40"
                onClick={() => open('document-turnover', n)}
              >
                {n === 3 ? 'معین' : `سطح ${n}`}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <DocumentIconAction
        label="تراز ارزی"
        shortcut="Ctrl+Shift+Q"
        disabled={!account || account.attributes.multiCurrency !== true}
        onClick={() =>
          open(
            'document-fx-balance',
            accountingDetailLevels.findLast((n) => row?.[`detail${n}Id`]) ?? 3,
          )
        }
      >
        <Coins className="size-4" />
      </DocumentIconAction>
      <Dialog
        open={!!kind}
        onOpenChange={(value) => {
          if (!value) setKind(null);
        }}
      >
        <DialogContent
          className="max-h-[85vh] max-w-6xl overflow-auto"
          data-document-shortcut-scope
        >
          <DialogTitle>
            {kind === 'document-turnover' ? 'گردش حساب' : 'تراز ارزی'}
          </DialogTitle>
          {kind === 'document-turnover' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="جستجوی گردش حساب"
                placeholder="شماره سند، عطف، تاریخ یا شرح"
                className="rounded border px-2"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setPage(1);
                    setSearch(term.trim());
                  }
                }}
              />
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  setSearch(term.trim());
                }}
              >
                جستجو
              </button>
              <DatePicker
                aria-label="تاریخ سند"
                value={documentDate}
                onChange={(value) => {
                  setDocumentDate(value);
                  setPage(1);
                }}
              />
              <select
                aria-label="گروه بندی"
                value={group}
                onChange={(e) => setGroup(e.target.value as typeof group)}
              >
                <option value="">بدون گروه‌بندی</option>
                <option value="documentDate">تاریخ سند</option>
                <option value="journalId">شماره سند</option>
              </select>
              {canExport && (
                <button
                  type="button"
                  disabled={exporting || !query.data?.total}
                  onClick={() => void download()}
                >
                  خروجی اکسل
                </button>
              )}
              {error && <p role="alert">{error}</p>}
            </div>
          )}
          {query.error ? (
            <p role="alert" className="text-destructive">
              {query.error.message}
            </p>
          ) : null}
          <div
            aria-busy={query.isFetching}
            className="overflow-auto rounded border"
          >
            <table className="w-full min-w-[40rem] text-xs">
              <thead className="bg-muted/40">
                <tr>
                  {(kind === 'document-turnover'
                    ? headers
                    : ['ارز', 'بدهکار', 'بستانکار', 'مانده']
                  ).map((label) => (
                    <th key={label} className="border p-2 text-right">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {query.data?.rows.map((item, index) => (
                  <Fragment
                    key={item.id ?? `${item.periodId}:${item.currency}`}
                  >
                    {kind === 'document-fx-balance' &&
                    (index === 0 ||
                      query.data?.rows[index - 1]?.periodId !==
                        item.periodId) ? (
                      <tr
                        key={`period:${item.periodId}`}
                        className="bg-muted/20"
                      >
                        <td colSpan={4} className="border p-2">
                          دوره مالی: {periodTitle(item.periodId)}
                        </td>
                      </tr>
                    ) : null}
                    {kind === 'document-turnover' &&
                      group &&
                      (!index ||
                        item[group] !==
                          query.data?.rows[index - 1]?.[group]) && (
                        <tr>
                          <th colSpan={7} className="text-start">
                            {group === 'journalId' ? (
                              (item.number ?? '—')
                            ) : item.documentDate ? (
                              <AccountingDate value={item.documentDate} />
                            ) : (
                              '—'
                            )}
                          </th>
                        </tr>
                      )}
                    <tr
                      key={item.id ?? `${item.periodId}:${item.currency}`}
                      onDoubleClick={() => {
                        if (item.journalId) setDetail(item);
                      }}
                    >
                      {(kind === 'document-turnover'
                        ? cells(item)
                        : [
                            item.currency ?? '',
                            item.debit,
                            item.credit,
                            item.balance,
                          ]
                      ).map((value, n) => (
                        <td key={n} className="border p-2">
                          {kind === 'document-turnover' &&
                          n === 1 &&
                          item.journalId ? (
                            <button
                              type="button"
                              className="text-primary underline"
                              aria-label={`مشاهده سند ${item.number ?? ''}`}
                              onClick={() => setDetail(item)}
                            >
                              {value || 'مشاهده سند'}
                            </button>
                          ) : kind === 'document-turnover' &&
                            n === 2 &&
                            item.documentDate ? (
                            <AccountingDate value={item.documentDate} />
                          ) : (
                            value
                          )}
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
              {query.data?.totals ? (
                <tfoot>
                  <tr>
                    <td colSpan={4} className="border p-2">
                      مجموع
                    </td>
                    {[
                      query.data.totals.debit,
                      query.data.totals.credit,
                      query.data.totals.balance,
                    ].map((value, n) => (
                      <td key={n} className="border p-2">
                        {value}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              ) : null}
            </table>
            {!query.isFetching && !query.data?.rows.length ? (
              <p className="p-4 text-sm text-muted-foreground">
                سطری برای نمایش وجود ندارد.
              </p>
            ) : null}
          </div>
          {kind === 'document-turnover' ? (
            <div className="flex items-center justify-end gap-2">
              <DocumentIconAction
                label="قبلی"
                shortcut="Alt+Right"
                disabled={query.isFetching || page <= 1}
                onClick={() => setPage((n) => n - 1)}
              >
                <ChevronRight className="size-4" />
              </DocumentIconAction>
              <span className="text-xs">صفحه {page}</span>
              <DocumentIconAction
                label="بعدی"
                shortcut="Alt+Left"
                disabled={
                  query.isFetching || page * 50 >= (query.data?.total ?? 0)
                }
                onClick={() => setPage((n) => n + 1)}
              >
                <ChevronLeft className="size-4" />
              </DocumentIconAction>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-6xl overflow-auto">
          <DialogTitle>مشاهده سند</DialogTitle>
          {detail?.journalId && (
            <FinanceJournalReadView
              bookId={book.book.id}
              id={detail.journalId}
              position={detail.position}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
