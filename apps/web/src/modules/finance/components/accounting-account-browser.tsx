'use client';
import { journalDisplayTotals } from '../accounting-money';
import { kindName } from './daily-posting-settings';
import { accountingDetailLevels } from '@nora/contracts';
import { chartDetailLevelTitles } from '../accounting-chart-form';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AccountingSnapshotV1 } from '@nora/contracts';
import Link from '@/i18n/link';
import { AccountingContractActivity } from './accounting-contract-activity';
import { useRouter } from 'next/navigation';
import { exportAccountingRows } from '../accounting-view-export';
import {
  useAccessActor,
  useAccessPermissions,
} from '@/modules/iam/access-context';
import { FormField } from '@/components/ui/form-controls';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { accountingApi } from '../api/accounting-api';
import { completionJournalHref } from '../accounting-completion-routes';
import { AccountingDate } from './accounting-date';
import { AccountingButton as Button } from './accounting-operations';

import { formatReportMoney } from '@/modules/reports/model/report-money-format';
const axes: readonly (readonly [string, string])[] = [
  ['STRUCTURE', 'درخت حساب‌ها'],
  ['GROUP', 'گروه حساب'],
  ['GENERAL', 'حساب کل'],
  ['SUBSIDIARY', 'حساب معین'],
  ...accountingDetailLevels.map(
    (level) =>
      [`DETAIL${level}`, `تفصیلی ${chartDetailLevelTitles[level]}`] as const,
  ),
  ['DETAIL', 'حساب تفصیلی (همه سطوح)'],
  ['CURRENCY', 'ارز'],
  ['TRACKING', 'پیگیری'],
];
type Filter = {
  periodId: string;
  from: string;
  to: string;
  minAmount: string;
  maxAmount: string;
  typeId: string;
  traceableOnly: boolean;
  currencyOnly: boolean;
  accountIds: string[];
  contractNumber: string;
  number: string;
  currency: string;
  trackingNumber: string;
  operationFrom: string;
  operationTo: string;
  kind: string;
  checkNumber: string;
  supplierName: string;
  issuerName: string;
  partyDetailId: string;
  detailIds: Record<string, string>;
};
type Result = {
  hasNext: boolean;
  availableKinds?: string[];
  rows: {
    key: string;
    code: string;
    title: string;
    opening: string;
    debit: string;
    credit: string;
    balance: string;
  }[];
  lines: {
    id: string;
    journalId: string;
    position: number;
    account: string;
    currency: string | null;
    foreignAmount: string | null;
    rate: string | null;
    contractNumber: string | null;
    operationDate: string | null;
    kind: string | null;
    trackingNumber: string | null;
    trackingDate: string | null;
    checkNumber: string | null;
    details: (string | null)[];
    number: number;
    date: string;
    description: string;
    debit: string;
    credit: string;
  }[];
};
export function AccountingAccountBrowser({
  book,
  initialAccountId,
  initialTree = false,
}: {
  initialAccountId?: string;
  initialTree?: boolean;
  book: AccountingSnapshotV1;
}) {
  const router = useRouter();
  const actorId = useAccessActor()?.userId;
  const scope = [
    actorId,
    book.book.id,
    book.periods.map((p) => p.id).join(','),
    initialAccountId ?? '',
    initialTree ? 'tree' : '',
  ].join(':');
  const previous =
    typeof window !== 'undefined' &&
    window.history.state?.accountBrowser?.scope === scope
      ? (window.history.state.accountBrowser as {
          form: Filter;
          axis: string;
          term: string;
          selected: { key: string; title: string } | null;
          page: number;
          groupPage: number;
          detailType: string;
        })
      : undefined;
  const canExport = useAccessPermissions()?.includes('finance.export');
  const [openContract, setOpenContract] = useState('');
  const [exportError, setExportError] = useState('');
  const [form, setForm] = useState<Filter>(
    previous?.form ?? {
      periodId: book.periods[0]?.id ?? '',
      from: '',
      to: '',
      minAmount: '',
      maxAmount: '',
      typeId: '',
      traceableOnly: false,
      currencyOnly: false,
      accountIds: initialAccountId ? [initialAccountId] : [],
      contractNumber: '',
      number: '',
      currency: '',
      trackingNumber: '',
      operationFrom: '',
      operationTo: '',
      kind: '',
      checkNumber: '',
      supplierName: '',
      issuerName: '',
      partyDetailId: '',
      detailIds: {},
    },
  );
  const [applied, setApplied] = useState(form);
  const [axis, setAxis] = useState(
      previous?.axis ??
        (initialTree ? 'STRUCTURE' : initialAccountId ? 'SUBSIDIARY' : 'GROUP'),
    ),
    [search, setSearch] = useState(previous?.term ?? ''),
    [term, setTerm] = useState(previous?.term ?? '');
  const [folded, setFolded] = useState<string[]>([]);
  const treeAccounts = new Map(book.accounts.map((a) => [a.id, a]));
  function hiddenByParent(id: string) {
    const parent = treeAccounts.get(id)?.parentId;
    const group = parent && treeAccounts.get(parent)?.parentId;
    return Boolean(
      (parent && folded.includes(parent)) || (group && folded.includes(group)),
    );
  }
  const [detailType, setDetailType] = useState(previous?.detailType ?? '');
  const [selected, setSelected] = useState<{
    key: string;
    title: string;
  } | null>(previous?.selected ?? null);
  const [page, setPage] = useState(previous?.page ?? 1),
    [groupPage, setGroupPage] = useState(previous?.groupPage ?? 1);
  const remember = () =>
    window.history.replaceState(
      {
        ...window.history.state,
        accountBrowser: {
          scope,
          form: applied,
          axis,
          term,
          selected,
          page,
          groupPage,
          detailType,
        },
      },
      '',
    );
  const [accountSearch, setAccountSearch] = useState('');
  const change = <K extends keyof Filter>(key: K, value: Filter[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const reset = () => {
    setSelected(null);
    setGroupPage(1);
    setPage(1);
  };
  const { detailIds, ...scalars } = applied;
  const params = {
    ...scalars,
    ...detailIds,
    accountIds: applied.accountIds.join(','),
    traceableOnly: String(applied.traceableOnly),
    currencyOnly: String(applied.currencyOnly),
    axis,
    detailTypeId: axis.startsWith('DETAIL') ? detailType : '',
    search: term,
    selectedKey: selected?.key ?? '',
    page: String(selected ? page : groupPage),
  };
  const report = useQuery({
    queryKey: ['accounting', 'account-browser', actorId, book.book.id, params],
    enabled: !!applied.periodId,
    queryFn: () =>
      accountingApi.analytical<Result>(book.book.id, 'account-browser', params),
    retry: false,
  });
  const accounts = book.accounts.filter((row) =>
    (row.code + ' ' + row.title).includes(accountSearch.trim()),
  );
  const exportPage = async (format: 'xlsx' | 'pdf') => {
    try {
      setExportError('');
      const exported = await accountingApi.analytical<Result>(
        book.book.id,
        'account-browser',
        { ...params, export: 'true' },
      );
      const sums = journalDisplayTotals(
        selected ? exported.lines : exported.rows,
      );
      const file = await exportAccountingRows(
        [
          ['گزارش قطعی دفتر کل', book.book.title, book.book.baseCurrency],
          [
            'دوره',
            book.configurations.find(
              (c) =>
                c.id ===
                book.periods.find((p) => p.id === applied.periodId)
                  ?.fiscalYearId,
            )?.title ?? '',
            applied.from ||
              book.periods.find((p) => p.id === applied.periodId)?.startDate ||
              '',
            applied.to ||
              book.periods.find((p) => p.id === applied.periodId)?.endDate ||
              '',
          ],
          [
            'فقط صفحه جاری',
            String(selected ? page : groupPage),
            'قرارداد',
            applied.contractNumber,
          ],
          [
            'محور گزارش',
            axes.find(([key]) => key === axis)?.[1] ?? axis,
            selected?.title ?? '',
          ],
          ...Object.entries({
            'شماره سند': applied.number,
            ارز: applied.currency,
            'شماره پیگیری': applied.trackingNumber,
            'شماره چک': applied.checkNumber,
            صادرکننده: applied.issuerName,
            تأمین‌کننده: applied.supplierName,
            'نوع عملیات': applied.kind,
            'تاریخ واقعی از': applied.operationFrom,
            'تاریخ واقعی تا': applied.operationTo,
            'حداقل مبلغ': applied.minAmount,
            'حداکثر مبلغ': applied.maxAmount,
            جست‌وجو: term,
            'نوع سند': book.configurations.find((c) => c.id === applied.typeId)
              ?.title,
            حساب‌ها: book.accounts
              .filter((a) => applied.accountIds.includes(a.id))
              .map((a) => a.code + ' ' + a.title)
              .join('، '),
            تفصیلی: book.details.find((d) => d.id === applied.partyDetailId)
              ?.title,
            'نوع تفصیلی': book.configurations.find((c) => c.id === detailType)
              ?.title,
            'فقط ارزی': applied.currencyOnly ? 'بله' : '',
            'فقط پیگیری‌دار': applied.traceableOnly ? 'بله' : '',
          }).flatMap(([label, value]) => (value ? [[label, value]] : [])),
          ...Object.entries(detailIds).flatMap(([key, id]) => {
            const d = book.details.find((d) => d.id === id);
            return d
              ? [[key.replace(/detail(\d+)Id/, 'سطح $1'), d.code, d.title]]
              : [];
          }),
          ...(selected
            ? [
                [
                  'شماره سند',
                  'تاریخ',
                  'معین',
                  'شرح',
                  'بدهکار',
                  'بستانکار',
                  'ارز',
                  'مبلغ ارزی',
                  'نرخ ثبت‌شده',
                  'قرارداد',
                  'شماره پیگیری',
                  'شماره چک',
                ],
                ...exported.lines.map((r) => [
                  String(r.number),
                  r.date,
                  r.account,
                  r.description,
                  r.debit,
                  r.credit,
                  r.currency ?? book.book.baseCurrency,
                  r.foreignAmount ?? '',
                  r.rate ?? '',
                  r.contractNumber ?? applied.contractNumber,
                  r.trackingNumber ?? '',
                  r.checkNumber ?? '',
                ]),
              ]
            : [
                [
                  'کد',
                  'عنوان',
                  'مانده ابتدا',
                  'گردش بدهکار',
                  'گردش بستانکار',
                  'مانده پایان',
                ],
                ...exported.rows.map((r) => [
                  r.code,
                  r.title,
                  r.opening,
                  r.debit,
                  r.credit,
                  r.balance,
                ]),
              ]),
          ...(selected || !['STRUCTURE', 'DETAIL'].includes(axis)
            ? [
                [
                  'جمع گردش صفحه',
                  sums.debit,
                  sums.credit,
                  book.book.baseCurrency,
                ],
              ]
            : []),
        ],
        format,
      );
      window.setTimeout(() => URL.revokeObjectURL(file.url), 60000);
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'خطای خروجی');
    }
  };
  return (
    <section className="space-y-4" dir="rtl">
      <h2 className="text-lg font-black">مرور حساب‌ها</h2>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(form);
          setTerm(search.trim());
          reset();
        }}
      >
        <fieldset className="grid gap-3 border p-3 sm:grid-cols-3">
          <legend>فیلتر اسناد</legend>
          <FormField label="دوره مالی">
            <SearchCombobox
              label="دوره مالی"
              value={form.periodId}
              onValueChange={(val) => change('periodId', val)}
              options={book.periods.map((p) => ({
                value: p.id,
                label:
                  book.configurations.find((c) => c.id === p.fiscalYearId)
                    ?.title ?? p.startDate,
              }))}
            />
          </FormField>
          <FormField label="از تاریخ">
            <DatePicker
              aria-label="از تاریخ"
              value={form.from}
              onChange={(val) => change('from', val)}
            />
          </FormField>
          <FormField label="تا تاریخ">
            <DatePicker
              aria-label="تا تاریخ"
              value={form.to}
              onChange={(val) => change('to', val)}
            />
          </FormField>
          <FormField label="حداقل مبلغ سند">
            <input
              value={form.minAmount}
              inputMode="decimal"
              onChange={(e) => change('minAmount', e.target.value)}
            />
          </FormField>
          <FormField label="حداکثر مبلغ سند">
            <input
              value={form.maxAmount}
              inputMode="decimal"
              onChange={(e) => change('maxAmount', e.target.value)}
            />
          </FormField>
          {(
            [
              ['contractNumber', 'شماره قرارداد'],
              ['number', 'شماره سند'],
              ['checkNumber', 'شماره چک'],
              ['supplierName', 'نام تأمین‌کننده یا کارگزار در عملیات'],
              ['currency', 'ارز آرتیکل'],
              ['trackingNumber', 'شماره پیگیری'],
              ['issuerName', 'نام صادرکننده تجاری'],
            ] as const
          ).map(([field, label]) => (
            <FormField key={field} label={label}>
              <input
                value={form[field]}
                onChange={(e) => change(field, e.target.value)}
              />
            </FormField>
          ))}
          {(
            [
              ['operationFrom', 'از تاریخ واقعی عملیات'],
              ['operationTo', 'تا تاریخ واقعی عملیات'],
            ] as const
          ).map(([field, label]) => (
            <FormField key={field} label={label}>
              <DatePicker
                aria-label={label}
                value={form[field]}
                onChange={(v) => change(field, v)}
              />
            </FormField>
          ))}
          <FormField label="مشتری، پرسنل یا حساب بانکی تفصیلی">
            <SearchCombobox
              label="طرف حساب تفصیلی"
              value={form.partyDetailId}
              onValueChange={(v) => change('partyDetailId', v)}
              options={[
                { value: '', label: 'همه' },
                ...book.details.map((d) => ({
                  value: d.id,
                  label: d.code + ' — ' + d.title,
                })),
              ]}
            />
          </FormField>
          <FormField label="نوع عملیات">
            <SearchCombobox
              label="نوع عملیات"
              value={form.kind}
              onValueChange={(v) => change('kind', v)}
              options={[
                { value: '', label: 'همه عملیات' },
                ...(report.data?.availableKinds ?? []).map((k) => ({
                  value: k,
                  label: kindName(k),
                })),
              ]}
            />
          </FormField>
          <FormField label="نوع سند">
            <SearchCombobox
              label="نوع سند"
              value={form.typeId}
              onValueChange={(val) => change('typeId', val)}
              options={[
                { value: '', label: 'همه' },
                ...book.configurations
                  .filter((c) => c.kind === 'voucher-types')
                  .map((c) => ({ value: c.id, label: c.title })),
              ]}
            />
          </FormField>
          <label>
            <input
              type="checkbox"
              checked={form.traceableOnly}
              onChange={(e) => change('traceableOnly', e.target.checked)}
            />{' '}
            فقط معین‌های دارای ویژگی پیگیری
          </label>
          <label>
            <input
              type="checkbox"
              checked={form.currencyOnly}
              onChange={(e) => change('currencyOnly', e.target.checked)}
            />{' '}
            فقط مشاهده اسناد ارزی
          </label>
        </fieldset>
        <details className="border p-2">
          <summary>انتخاب حساب‌ها ({form.accountIds.length})</summary>
          <input
            aria-label="جستجوی حساب"
            placeholder="کد یا عنوان حساب"
            value={accountSearch}
            onChange={(e) => setAccountSearch(e.target.value)}
          />
          <div className="grid max-h-48 overflow-auto sm:grid-cols-2">
            {accounts.map((a) => (
              <label key={a.id}>
                <input
                  type="checkbox"
                  checked={form.accountIds.includes(a.id)}
                  onChange={(e) =>
                    change(
                      'accountIds',
                      e.target.checked
                        ? [...form.accountIds, a.id]
                        : form.accountIds.filter((id) => id !== a.id),
                    )
                  }
                />{' '}
                {a.code} ـ {a.title}
              </label>
            ))}
          </div>
        </details>
        <details className="border p-2">
          <summary>ترکیب سطوح تفصیلی</summary>
          <div className="grid gap-2 sm:grid-cols-3">
            {accountingDetailLevels.map((level) => {
              const field = `detail${level}Id`;
              const title = 'تفصیلی ' + chartDetailLevelTitles[level];
              return (
                <FormField key={level} label={title}>
                  <SearchCombobox
                    label={title}
                    value={form.detailIds?.[field] ?? ''}
                    options={[
                      { value: '', label: 'همه' },
                      ...book.details.map((d) => ({
                        value: d.id,
                        label: d.code + ' — ' + d.title,
                      })),
                    ]}
                    onValueChange={(value) =>
                      change('detailIds', { ...form.detailIds, [field]: value })
                    }
                  />
                </FormField>
              );
            })}
          </div>
        </details>
        <FormField label="جستجوی کد یا عنوان">
          <input value={search} onChange={(e) => setSearch(e.target.value)} />
        </FormField>
        <Button type="submit" disabled={!form.periodId}>
          اعمال فیلتر
        </Button>
      </form>
      <div
        role="tablist"
        aria-label="سطوح حساب"
        className="flex flex-wrap border-b"
      >
        {axes.map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={axis === value}
            className="px-3 py-2 aria-selected:border-b-2 aria-selected:border-primary"
            onClick={() => {
              setAxis(value);
              reset();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {axis.startsWith('DETAIL') && (
        <FormField label="نوع تفصیلی">
          <SearchCombobox
            label="نوع تفصیلی"
            value={detailType}
            onValueChange={(val) => {
              setDetailType(val);
              reset();
            }}
            options={[
              { value: '', label: 'همه' },
              ...book.configurations
                .filter((c) => c.kind === 'detail-types')
                .map((c) => ({ value: c.id, label: c.title })),
            ]}
          />
        </FormField>
      )}
      {selected && (
        <div className="flex items-center gap-3">
          <strong>{selected.title}</strong>
          <Button onClick={() => setSelected(null)}>بازگشت به فهرست</Button>
        </div>
      )}
      {applied.contractNumber && (
        <details
          key={applied.contractNumber}
          onToggle={(e) =>
            setOpenContract(e.currentTarget.open ? applied.contractNumber : '')
          }
        >
          <summary>پرونده مالی قرارداد {applied.contractNumber}</summary>
          {openContract === applied.contractNumber && (
            <AccountingContractActivity
              key={JSON.stringify([
                book.book.id,
                applied.periodId,
                applied.contractNumber,
              ])}
              bookId={book.book.id}
              number={applied.contractNumber}
              periodId={applied.periodId}
            />
          )}
        </details>
      )}
      {report.isFetching && <p role="status">در حال دریافت گزارش…</p>}
      {report.error && <p role="alert">{report.error.message}</p>}
      {exportError && <p role="alert">{exportError}</p>}
      {report.data && !report.isError && !report.isFetching && (
        <>
          <p>
            گردش اسناد قطعی · {book.book.title} · {book.book.baseCurrency}
          </p>
          {canExport && (
            <div className="flex gap-2">
              <Button onClick={() => exportPage('xlsx')}>
                خروجی اکسل صفحه جاری
              </Button>
              <Button onClick={() => exportPage('pdf')}>
                نسخه چاپی PDF صفحه جاری
              </Button>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-start">
              <thead>
                <tr>
                  {(selected
                    ? [
                        'شماره سند',
                        'تاریخ سند',
                        'ردیف',
                        'معین',
                        'سطوح تفصیلی',
                        'شرح',
                        'بدهکار',
                        'بستانکار',
                        'ارز',
                        'مبلغ ارزی ثبت‌شده',
                        'نرخ ثبت‌شده',
                        'قرارداد',
                        'تاریخ واقعی عملیات',
                        'نوع عملیات',
                        'شماره چک',
                        'شماره پیگیری',
                        'تاریخ پیگیری',
                      ]
                    : [
                        'کد',
                        'عنوان',
                        'مانده بدهکار ابتدا',
                        'مانده بستانکار ابتدا',
                        'بدهکار',
                        'بستانکار',
                        'مانده بدهکار پایان',
                        'مانده بستانکار پایان',
                        'گردش حساب',
                      ]
                  ).map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selected
                  ? report.data.lines.map((l) => (
                      <tr
                        key={l.id}
                        onDoubleClick={() => {
                          remember();
                          router.push(
                            completionJournalHref(
                              book.book.id,
                              l.journalId,
                              l.id,
                              applied.contractNumber,
                            ),
                          );
                        }}
                      >
                        <td>
                          <Link
                            className="text-primary underline"
                            onClick={remember}
                            href={completionJournalHref(
                              book.book.id,
                              l.journalId,
                              l.id,
                              applied.contractNumber,
                            )}
                          >
                            {l.number}
                          </Link>
                        </td>
                        <td>
                          <AccountingDate value={l.date} />
                        </td>
                        <td>{l.position + 1}</td>
                        <td>{l.account}</td>
                        <td>
                          {l.details?.map((id, i) => {
                            const d = book.details.find((d) => d.id === id);
                            return d ? (
                              <div key={i}>
                                {i + 4} · {d.code} — {d.title}
                              </div>
                            ) : null;
                          })}
                        </td>
                        <td>{l.description}</td>
                        <td dir="ltr">{formatReportMoney(l.debit)}</td>
                        <td dir="ltr">{formatReportMoney(l.credit)}</td>
                        <td>{l.currency ?? book.book.baseCurrency}</td>
                        <td>
                          {l.foreignAmount
                            ? formatReportMoney(l.foreignAmount)
                            : '—'}
                        </td>
                        <td>{l.rate ? formatReportMoney(l.rate) : '—'}</td>
                        <td>{l.contractNumber ?? applied.contractNumber}</td>
                        <td>
                          {l.operationDate && (
                            <AccountingDate value={l.operationDate} />
                          )}
                        </td>
                        <td>{l.kind && kindName(l.kind)}</td>
                        <td>{l.checkNumber}</td>
                        <td>{l.trackingNumber}</td>
                        <td>
                          {l.trackingDate && (
                            <AccountingDate value={l.trackingDate} />
                          )}
                        </td>
                      </tr>
                    ))
                  : report.data.rows
                      .filter(
                        (r) => axis !== 'STRUCTURE' || !hiddenByParent(r.key),
                      )
                      .map((r) => (
                        <tr
                          key={r.key}
                          onDoubleClick={() => {
                            setSelected(r);
                            setPage(1);
                          }}
                        >
                          <td>{r.code}</td>
                          <td>
                            {axis === 'STRUCTURE' &&
                              ['GROUP', 'GENERAL'].includes(
                                treeAccounts.get(r.key)?.level ?? '',
                              ) && (
                                <button
                                  type="button"
                                  aria-label={'باز و بسته کردن ' + r.title}
                                  aria-expanded={!folded.includes(r.key)}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setFolded((ids) =>
                                      ids.includes(r.key)
                                        ? ids.filter((id) => id !== r.key)
                                        : [...ids, r.key],
                                    );
                                  }}
                                >
                                  {folded.includes(r.key) ? '＋' : '−'}
                                </button>
                              )}{' '}
                            {r.title}
                          </td>
                          <td>
                            {r.opening.startsWith('-')
                              ? '0'
                              : formatReportMoney(r.opening)}
                          </td>
                          <td>
                            {r.opening.startsWith('-')
                              ? formatReportMoney(r.opening.slice(1))
                              : '0'}
                          </td>
                          <td dir="ltr">{formatReportMoney(r.debit)}</td>
                          <td dir="ltr">{formatReportMoney(r.credit)}</td>
                          <td>
                            {r.balance.startsWith('-')
                              ? '0'
                              : formatReportMoney(r.balance)}
                          </td>
                          <td>
                            {r.balance.startsWith('-')
                              ? formatReportMoney(r.balance.slice(1))
                              : '0'}
                          </td>
                          <td>
                            <Button
                              onClick={() => {
                                setSelected(r);
                                setPage(1);
                              }}
                            >
                              مشاهده گردش
                            </Button>
                          </td>
                        </tr>
                      ))}
              </tbody>
            </table>
          </div>
          {!(report.data.rows.length + report.data.lines.length) && (
            <p>سطری برای نمایش وجود ندارد.</p>
          )}
          <div className="flex gap-2">
            <Button
              disabled={(selected ? page : groupPage) <= 1}
              onClick={() => (selected ? setPage : setGroupPage)((p) => p - 1)}
            >
              صفحه قبل
            </Button>
            <Button
              disabled={!report.data.hasNext}
              onClick={() => (selected ? setPage : setGroupPage)((p) => p + 1)}
            >
              صفحه بعد
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
