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
import { FinanceExportButtons } from './finance-export-buttons';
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
import { Search, ZoomIn } from 'lucide-react';
import styles from './accounting-account-browser.module.css';

const axes: readonly (readonly [string, string])[] = [
  ['GROUP', 'گروه'],
  ['GENERAL', 'کل'],
  ['SUBSIDIARY', 'معین'],
  ...accountingDetailLevels
    .filter((n) => n <= 6)
    .map((n) => [`DETAIL${n}`, chartDetailLevelTitles[n]] as const),
  ['CURRENCY', 'ارز'],
  ['TRACKING', 'پیگیری'],
  ['DETAIL', 'حساب تفصیلی'],
  ...accountingDetailLevels
    .filter((n) => n > 6)
    .map((n) => [`DETAIL${n}`, chartDetailLevelTitles[n]] as const),
  ['STRUCTURE', 'درخت حساب‌ها'],
];
type ReviewNode = { axis: string; key: string; code: string; title: string };
const groupColumns = [
  'code',
  'title',
  'debit',
  'credit',
  'debitBalance',
  'creditBalance',
] as const;
const decimalDigits = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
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
  total: number;
  totals: string[];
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
    header: string;
    reference: string | null;
    auxiliary: string | null;
    running: string;
    debit: string;
    credit: string;
  }[];
};
function pageTotals(rows: Result['rows']) {
  const sums = journalDisplayTotals(rows);
  const balances = journalDisplayTotals(
    rows.map((r) =>
      r.balance.startsWith('-')
        ? { debit: '0', credit: r.balance.slice(1) }
        : { debit: r.balance, credit: '0' },
    ),
  );
  return [sums.debit, sums.credit, balances.debit, balances.credit];
}
export function AccountingAccountBrowser({
  book,
  initialAccountId,
  initialTree = false,
  detailRange,
}: {
  initialAccountId?: string;
  initialTree?: boolean;
  detailRange?: { periodId: string; from: string; to: string } | undefined;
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
    detailRange ? JSON.stringify(detailRange) : '',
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
          pins?: ReviewNode[];
          highlight?: ReviewNode | null;
          lineId?: string;
          typeMode?: boolean;
          showClass?: boolean;
          lineColumnsFilter?: Record<string, string>;
          columns?: Record<string, string>;
          sort?: string;
          desc?: boolean;
          detailType: string;
        })
      : undefined;
  const canExport = useAccessPermissions()?.includes('finance.export');
  const [openContract, setOpenContract] = useState('');
  const [form, setForm] = useState<Filter>(
    previous?.form ?? {
      periodId:
        book.periods.find((p) => p.id === detailRange?.periodId)?.id ??
        book.periods[0]?.id ??
        '',
      from: detailRange?.from ?? '',
      to: detailRange?.to ?? '',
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
        (detailRange
          ? 'DETAIL'
          : initialTree
            ? 'STRUCTURE'
            : initialAccountId
              ? 'SUBSIDIARY'
              : ''),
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
  const [pins, setPins] = useState<ReviewNode[]>(previous?.pins ?? []);
  const [highlight, setHighlight] = useState<ReviewNode | null>(
    previous?.highlight ?? null,
  );
  const [lineId, setLineId] = useState(previous?.lineId ?? '');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [axisSearch, setAxisSearch] = useState('');
  const [more, setMore] = useState(
    axis === 'STRUCTURE' ||
      accountingDetailLevels.some((n) => n > 6 && axis === 'DETAIL' + n),
  );
  const [running, setRunning] = useState(false);
  const [columns, setColumns] = useState<Record<string, string>>(
    previous?.columns ?? {},
  );
  const [lineColumnsFilter, setLineColumnsFilter] = useState<
    Record<string, string>
  >(previous?.lineColumnsFilter ?? {});
  const [typeMode, setTypeMode] = useState(previous?.typeMode ?? false);
  const [showClass, setShowClass] = useState(previous?.showClass ?? false);
  const typeAxes = book.configurations
    .filter((c) => c.kind === 'detail-types')
    .map((c) => ['TYPE:' + c.id, c.title] as const);
  const labels = new Map([...axes, ...typeAxes]);
  const axisTitle = (value: string) => labels.get(value) ?? '';
  const menuAxes = typeMode
    ? [
        ...axes.filter(([k]) =>
          ['GROUP', 'GENERAL', 'SUBSIDIARY', 'CURRENCY', 'TRACKING'].includes(
            k,
          ),
        ),
        ...typeAxes,
      ]
    : axes;
  const detailAxis = axis.startsWith('DETAIL') || axis.startsWith('TYPE:');
  const classified = showClass && detailAxis && !selected;
  const classification = (id: string) =>
    String(
      book.details.find((d) => d.id === id)?.attributes?.classificationNumber ??
        '',
    );
  const [sort, setSort] = useState(previous?.sort ?? 'code');
  const [desc, setDesc] = useState(previous?.desc ?? false);
  const remember = (targetLine = lineId) =>
    window.history.replaceState(
      {
        ...window.history.state,
        accountBrowser: {
          scope,
          form: applied,
          pins,
          highlight,
          lineId: targetLine,
          columns,
          lineColumnsFilter,
          typeMode,
          showClass,
          sort,
          desc,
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
    setHighlight(null);
    setLineId('');
    setGroupPage(1);
    setPage(1);
  };
  function showAxis(next: string, path: ReviewNode[]) {
    setPins(path);
    setAxis(next);
    setColumns({});
    setSort('code');
    setDesc(false);
    setSearch('');
    setTerm('');
    setDetailType('');
    reset();
  }
  function showTurnover(row: { key: string; title: string }) {
    const match = report.data?.rows.find((r) => r.key === row.key);
    if (match)
      setHighlight({
        axis,
        key: match.key,
        code: match.code,
        title: match.title,
      });
    setSelected(row);
    setLineColumnsFilter({});
    setLineId('');
    setPage(1);
  }
  function openJournal(line: Result['lines'][number]) {
    remember(line.id);
    router.push(completionJournalHref(book.book.id, line.journalId, line.id));
  }
  const headers = [
    `کد ${axisTitle(axis)}`,
    `عنوان ${axisTitle(axis)}`,
    'گردش بدهکار',
    'گردش بستانکار',
    'مانده بدهکار',
    'مانده بستانکار',
  ];
  const { detailIds, ...scalars } = applied;
  const lineFields: (readonly [string | null, string])[] = [
    ['position', 'ردیف'],
    ['number', 'شماره سند'],
    ['reference', 'شماره عطف'],
    ['auxiliary', 'شماره فرعی'],
    [null, 'تاریخ سند'],
    ['header', 'شرح سربرگ'],
    ['description', 'شرح'],
    ['debit', 'بدهکار'],
    ['credit', 'بستانکار'],
    ['account', 'معین'],
    [null, 'سطوح تفصیلی'],
    ['currency', 'ارز'],
    ['foreignAmount', 'مبلغ ارزی ثبت‌شده'],
    ['rate', 'نرخ ثبت‌شده'],
    [null, 'قرارداد'],
    [null, 'تاریخ واقعی عملیات'],
    [null, 'نوع عملیات'],
    ['checkNumber', 'شماره چک'],
    ['trackingNumber', 'شماره پیگیری'],
    [null, 'تاریخ پیگیری'],
  ];
  if (running) lineFields.push([null, 'مانده در خط']);
  const lineHeaders = lineFields.map(([, label]) => label);
  const lineColumns = lineFields.map(([key]) => key);
  const params = {
    ...scalars,
    ...Object.fromEntries(pins.map((pin) => ['pin_' + pin.axis, pin.key])),
    ...(!selected
      ? Object.fromEntries(
          Object.entries(columns).map(([k, v]) => ['column_' + k, v]),
        )
      : {}),
    ...(selected
      ? Object.fromEntries(
          Object.entries(lineColumnsFilter).map(([k, v]) => ['line_' + k, v]),
        )
      : {}),
    sort,
    desc: String(desc),
    ...detailIds,
    accountIds: applied.accountIds.join(','),
    traceableOnly: String(applied.traceableOnly),
    currencyOnly: String(applied.currencyOnly),
    axis: axis.startsWith('TYPE:') ? 'DETAIL' : axis || 'GROUP',
    detailTypeId: axis.startsWith('TYPE:')
      ? axis.slice(5)
      : axis.startsWith('DETAIL')
        ? detailType
        : '',
    search: term,
    selectedKey: selected?.key ?? '',
    page: String(selected ? page : groupPage),
  };
  const report = useQuery({
    queryKey: ['accounting', 'account-browser', actorId, book.book.id, params],
    enabled: !!applied.periodId && (!!axis || filtersOpen),
    queryFn: () =>
      accountingApi.analytical<Result>(book.book.id, 'account-browser', params),
    retry: false,
  });
  const currentPage = selected ? page : groupPage;
  const lastPage = Math.max(1, Math.ceil((report.data?.total ?? 0) / 50));
  const goToPage = (next: number) => {
    setLineId('');
    setHighlight(null);
    (selected ? setPage : setGroupPage)(Math.min(lastPage, Math.max(1, next)));
  };
  const accounts = book.accounts.filter((row) =>
    (row.code + ' ' + row.title).includes(accountSearch.trim()),
  );
  const exportScope = JSON.stringify([scope, params, canExport]);
  const loadExportRows = async (all: boolean): Promise<string[][]> => {
    const exported = await accountingApi.analytical<Result>(
      book.book.id,
      'account-browser',
      {
        ...params,
        export: 'true',
        ...(all ? { page: '1', exportScope: 'all' } : {}),
      },
    );
    const sums = journalDisplayTotals(
      selected ? exported.lines : exported.rows,
    );
    return [
      ['گزارش قطعی دفتر کل', book.book.title, book.book.baseCurrency],
      [
        'دوره',
        book.configurations.find(
          (c) =>
            c.id ===
            book.periods.find((p) => p.id === applied.periodId)?.fiscalYearId,
        )?.title ?? '',
        applied.from ||
          book.periods.find((p) => p.id === applied.periodId)?.startDate ||
          '',
        applied.to ||
          book.periods.find((p) => p.id === applied.periodId)?.endDate ||
          '',
      ],
      [
        all ? 'تمام نتایج فیلترشده' : 'فقط صفحه جاری',
        all ? '' : String(selected ? page : groupPage),
        'قرارداد',
        applied.contractNumber,
      ],
      ['محور گزارش', axisTitle(axis) || axis, selected?.title ?? ''],
      ...pins.map((pin) => [axisTitle(pin.axis), pin.code, pin.title]),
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
        تفصیلی: book.details.find((d) => d.id === applied.partyDetailId)?.title,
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
            [...lineHeaders],
            ...exported.lines.map((r) => [
              String(r.position + 1),
              String(r.number),
              r.reference ?? '',
              r.auxiliary ?? '',
              r.date,
              r.header,
              r.description,
              r.debit,
              r.credit,
              r.account,
              r.details
                .map((id, i) => {
                  const d = book.details.find((d) => d.id === id);
                  return d ? `${i + 4} · ${d.code} — ${d.title}` : '';
                })
                .filter(Boolean)
                .join(' / '),
              r.currency ?? book.book.baseCurrency,
              r.foreignAmount ?? '',
              r.rate ?? '',
              r.contractNumber ?? applied.contractNumber,
              r.operationDate ?? '',
              r.kind ? kindName(r.kind) : '',
              r.checkNumber ?? '',
              r.trackingNumber ?? '',
              r.trackingDate ?? '',
              ...(running ? [r.running] : []),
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
              'مانده بدهکار',
              'مانده بستانکار',
              ...(classified ? ['شماره طبقه‌بندی'] : []),
            ],
            ...exported.rows.map((r) => [
              r.code,
              r.title,
              r.opening,
              r.debit,
              r.credit,
              r.balance,
              r.balance.startsWith('-') ? '0' : r.balance,
              r.balance.startsWith('-') ? r.balance.slice(1) : '0',
              ...(classified ? [classification(r.key)] : []),
            ]),
          ]),
      ...(selected ||
      (!['STRUCTURE', 'DETAIL'].includes(axis) && !axis.startsWith('TYPE:'))
        ? [
            [
              all ? 'جمع گردش نتایج' : 'جمع گردش صفحه',
              sums.debit,
              sums.credit,
              book.book.baseCurrency,
            ],
          ]
        : []),
    ];
  };
  return (
    <section className="space-y-4" dir="rtl">
      <header className={styles.top}>
        <h2 className="text-lg font-black">
          {selected ? 'ریز گردش' : 'مرور حساب‌ها'}
        </h2>
        <div>
          <details className={styles.mode}>
            <summary>مرور تفصیلی ها</summary>
            <div>
              <label>
                <input
                  type="radio"
                  name="review-detail-mode"
                  checked={!typeMode}
                  onChange={() => setTypeMode(false)}
                />{' '}
                بر اساس سطح تفصیلی
              </label>
              <label>
                <input
                  type="radio"
                  name="review-detail-mode"
                  checked={typeMode}
                  onChange={() => setTypeMode(true)}
                />{' '}
                بر اساس نوع تفصیلی
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showClass}
                  onChange={(e) => setShowClass(e.target.checked)}
                />{' '}
                نمایش ستون شماره طبقه بندی
              </label>
            </div>
          </details>
          <button
            type="button"
            aria-pressed={!filtersOpen}
            onClick={() => setFiltersOpen(false)}
          >
            گزارش
          </button>
          <button
            type="button"
            aria-pressed={filtersOpen}
            onClick={() => setFiltersOpen(true)}
          >
            فیلتر اسناد
          </button>
        </div>
      </header>
      <form
        hidden={!filtersOpen}
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(form);
          setFiltersOpen(false);
          setPins([]);
          setColumns({});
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
      <div hidden={filtersOpen}>
        <div className={styles.layout}>
          <aside className={styles.rail} aria-label="محور گزارش">
            <input
              type="search"
              aria-label="جستجوی سطح"
              placeholder="جستجو"
              value={axisSearch}
              onChange={(e) => setAxisSearch(e.target.value)}
            />
            {menuAxes
              .filter(
                ([, label], i) =>
                  (typeMode || i < 9 || more || axisSearch) &&
                  label.includes(axisSearch.trim()),
              )
              .map(([value, label]) => {
                const index = pins.findIndex((p) => p.axis === value);
                const canPin =
                  !!highlight && !selected && value !== axis && index < 0;
                const visited = axis === value || index >= 0;
                const go = () =>
                  showAxis(value, index >= 0 ? pins.slice(0, index) : []);
                return (
                  <div
                    key={value}
                    className={styles.axis}
                    data-current={axis === value}
                  >
                    <button
                      type="button"
                      aria-pressed={axis === value}
                      onClick={go}
                    >
                      {label}
                    </button>
                    {(canPin || visited) && (
                      <button
                        type="button"
                        aria-label={
                          (canPin ? 'تفکیک بر اساس ' : 'نمایش ') + label
                        }
                        title={(canPin ? 'تفکیک بر اساس ' : 'نمایش ') + label}
                        onClick={() =>
                          canPin && highlight
                            ? showAxis(value, [...pins, highlight])
                            : showAxis(
                                value,
                                index >= 0 ? pins.slice(0, index) : pins,
                              )
                        }
                      >
                        {canPin ? (
                          <ZoomIn size={17} className="text-green-700" />
                        ) : (
                          <Search size={16} />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            {!typeMode && (
              <button
                type="button"
                aria-expanded={more}
                onClick={() => setMore(!more)}
              >
                سطوح بیشتر
              </button>
            )}
          </aside>
          <div className={styles.panel}>
            <details className={styles.range}>
              <summary>محدوده اسناد</summary>
              <span>
                {book.book.title} · {book.book.baseCurrency} ·{' '}
                <AccountingDate
                  value={
                    applied.from ||
                    book.periods.find((p) => p.id === applied.periodId)
                      ?.startDate ||
                    ''
                  }
                />{' '}
                –{' '}
                <AccountingDate
                  value={
                    applied.to ||
                    book.periods.find((p) => p.id === applied.periodId)
                      ?.endDate ||
                    ''
                  }
                />
              </span>
            </details>
            {pins.length > 0 && (
              <nav aria-label="مسیر گزارش" className={styles.path}>
                {pins.map((pin, i) => (
                  <button
                    type="button"
                    key={pin.axis}
                    onClick={() => showAxis(pin.axis, pins.slice(0, i))}
                  >
                    {axisTitle(pin.axis)} · {pin.code} · {pin.title}
                  </button>
                ))}
              </nav>
            )}
            {!axis && (
              <p className={styles.empty}>سطری برای نمایش وجود ندارد.</p>
            )}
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
                <strong>
                  {axisTitle(axis)} · {highlight?.code} · {selected.title}
                </strong>
                <label>
                  <input
                    type="checkbox"
                    checked={running}
                    onChange={(e) => setRunning(e.target.checked)}
                  />{' '}
                  نمایش مانده در خط
                </label>
                <Button onClick={() => setSelected(null)}>
                  بازگشت به فهرست
                </Button>
              </div>
            )}
            {applied.contractNumber && (
              <details
                key={applied.contractNumber}
                onToggle={(e) =>
                  setOpenContract(
                    e.currentTarget.open ? applied.contractNumber : '',
                  )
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
            {report.error && (
              <div role="alert">
                {report.error.message}{' '}
                <Button
                  onClick={() => {
                    setColumns({});
                    setLineColumnsFilter({});
                    setFiltersOpen(true);
                  }}
                >
                  فیلتر مجدد
                </Button>
              </div>
            )}
            {axis && report.data && !report.isError && !report.isFetching && (
              <>
                <p>
                  گردش اسناد قطعی · {book.book.title} · {book.book.baseCurrency}
                </p>
                <div className={styles.scroller}>
                  <table
                    className={styles.table}
                    aria-label={selected ? 'ریز گردش' : 'مرور حساب‌ها'}
                  >
                    <thead>
                      <tr>
                        {(selected ? lineHeaders : headers).map((t, i) => (
                          <th
                            key={t}
                            aria-sort={
                              !selected && sort === groupColumns[i]
                                ? desc
                                  ? 'descending'
                                  : 'ascending'
                                : undefined
                            }
                          >
                            {selected ? (
                              t
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  const key = groupColumns[i]!;
                                  setDesc(key === sort && !desc);
                                  setSort(key);
                                  setGroupPage(1);
                                  setHighlight(null);
                                }}
                              >
                                {t}
                              </button>
                            )}
                          </th>
                        ))}
                        {classified && <th>شماره طبقه‌بندی</th>}
                      </tr>
                      {
                        <tr>
                          {(selected ? lineColumns : groupColumns).map(
                            (key, i) =>
                              key === null ? (
                                <th key={'blank' + i} />
                              ) : (
                                <th key={key}>
                                  <input
                                    aria-label={
                                      'فیلتر ' +
                                      (selected ? lineHeaders : headers)[i]
                                    }
                                    key={
                                      axis +
                                      '-' +
                                      key +
                                      '-' +
                                      ((selected ? lineColumnsFilter : columns)[
                                        key
                                      ] ?? '')
                                    }
                                    defaultValue={
                                      (selected ? lineColumnsFilter : columns)[
                                        key
                                      ] ?? ''
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter')
                                        e.currentTarget.blur();
                                    }}
                                    onBlur={(e) => {
                                      const old = selected
                                        ? lineColumnsFilter
                                        : columns;
                                      const value = [
                                        'title',
                                        'header',
                                        'description',
                                        'account',
                                      ].includes(key)
                                        ? e.target.value.trim()
                                        : decimalDigits(e.target.value.trim());
                                      if ((old[key] ?? '') === value) return;
                                      (selected
                                        ? setLineColumnsFilter
                                        : setColumns)({ ...old, [key]: value });
                                      (selected ? setPage : setGroupPage)(1);
                                      setLineId('');
                                      setHighlight(null);
                                    }}
                                  />
                                </th>
                              ),
                          )}
                          {classified && <th />}
                        </tr>
                      }
                    </thead>
                    <tbody>
                      {selected
                        ? report.data.lines.map((l) => (
                            <tr
                              key={l.id}
                              tabIndex={0}
                              data-selected={lineId === l.id}
                              onClick={() => setLineId(l.id)}
                              onKeyDown={(e) => {
                                if (
                                  e.target === e.currentTarget &&
                                  e.key === 'Enter'
                                )
                                  openJournal(l);
                              }}
                              onDoubleClick={() => openJournal(l)}
                            >
                              <td>{l.position + 1}</td>
                              <td>
                                <Link
                                  className="text-primary underline"
                                  onClick={() => remember(l.id)}
                                  href={completionJournalHref(
                                    book.book.id,
                                    l.journalId,
                                    l.id,
                                  )}
                                >
                                  {l.number}
                                </Link>
                              </td>
                              <td>{l.reference}</td>
                              <td>{l.auxiliary}</td>
                              <td>
                                <AccountingDate value={l.date} />
                              </td>
                              <td>{l.header}</td>
                              <td>{l.description}</td>
                              <td dir="ltr">{formatReportMoney(l.debit)}</td>
                              <td dir="ltr">{formatReportMoney(l.credit)}</td>
                              <td>{l.account}</td>
                              <td>
                                {l.details?.map((id, i) => {
                                  const d = book.details.find(
                                    (d) => d.id === id,
                                  );
                                  return d ? (
                                    <div key={i}>
                                      {i + 4} · {d.code} — {d.title}
                                    </div>
                                  ) : null;
                                })}
                              </td>
                              <td>{l.currency ?? book.book.baseCurrency}</td>
                              <td>
                                {l.foreignAmount
                                  ? formatReportMoney(l.foreignAmount)
                                  : '—'}
                              </td>
                              <td>
                                {l.rate ? formatReportMoney(l.rate) : '—'}
                              </td>
                              <td>
                                {l.contractNumber ?? applied.contractNumber}
                              </td>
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
                              {running && (
                                <td dir="ltr">
                                  {formatReportMoney(l.running)}
                                </td>
                              )}
                            </tr>
                          ))
                        : report.data.rows
                            .filter(
                              (r) =>
                                axis !== 'STRUCTURE' || !hiddenByParent(r.key),
                            )
                            .map((r) => (
                              <tr
                                key={r.key}
                                tabIndex={0}
                                data-selected={highlight?.key === r.key}
                                onClick={() =>
                                  setHighlight({
                                    axis,
                                    key: r.key,
                                    code: r.code,
                                    title: r.title,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.target !== e.currentTarget) return;
                                  if (e.key === 'Enter') showTurnover(r);
                                  if (e.key === ' ') {
                                    e.preventDefault();
                                    setHighlight({
                                      axis,
                                      key: r.key,
                                      code: r.code,
                                      title: r.title,
                                    });
                                  }
                                }}
                                onDoubleClick={() => showTurnover(r)}
                              >
                                <td>{r.code}</td>
                                <td>
                                  {axis === 'STRUCTURE' &&
                                    ['GROUP', 'GENERAL'].includes(
                                      treeAccounts.get(r.key)?.level ?? '',
                                    ) && (
                                      <button
                                        type="button"
                                        aria-label={
                                          'باز و بسته کردن ' + r.title
                                        }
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
                                {classified && <td>{classification(r.key)}</td>}
                              </tr>
                            ))}
                    </tbody>
                    {!selected &&
                      report.data.rows.length > 0 &&
                      !['STRUCTURE', 'DETAIL'].includes(axis) &&
                      !axis.startsWith('TYPE:') && (
                        <tfoot>
                          {[
                            ['جمع صفحه', ...pageTotals(report.data.rows)],
                            ['جمع کل', ...report.data.totals],
                          ].map(([label, ...values]) => (
                            <tr key={label}>
                              <th colSpan={2}>{label}</th>
                              {values.map((v, i) => (
                                <td key={i} dir="ltr">
                                  {formatReportMoney(v)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tfoot>
                      )}
                  </table>
                </div>
                {!(report.data.rows.length + report.data.lines.length) && (
                  <p>سطری برای نمایش وجود ندارد.</p>
                )}
                {canExport && (
                  <div className="flex gap-2">
                    <FinanceExportButtons
                      key={exportScope + '-page'}
                      load={() => loadExportRows(false)}
                      xlsxLabel="خروجی اکسل صفحه جاری"
                      pdfLabel="نسخه چاپی PDF صفحه جاری"
                    />
                    <FinanceExportButtons
                      key={exportScope + '-all'}
                      load={() => loadExportRows(true)}
                      xlsxLabel="اکسل تمام نتایج فیلترشده"
                      pdfLabel="PDF تمام نتایج فیلترشده"
                    />
                  </div>
                )}
                <div className={styles.footer}>
                  <Button
                    onClick={() => {
                      setHighlight(null);
                      setLineId('');
                      void report.refetch();
                    }}
                  >
                    بروز رسانی
                  </Button>
                  {!selected && (
                    <Button
                      disabled={!highlight}
                      onClick={() => highlight && showTurnover(highlight)}
                    >
                      مشاهده گردش
                    </Button>
                  )}
                  {selected && (
                    <Button
                      disabled={!lineId}
                      onClick={() => {
                        const line = report.data.lines.find(
                          (l) => l.id === lineId,
                        );
                        if (line) openJournal(line);
                      }}
                    >
                      مشاهده سند
                    </Button>
                  )}
                  <span>
                    {report.data.total} ردیف · صفحه {currentPage} / {lastPage}
                  </span>
                  <Button
                    disabled={currentPage <= 1}
                    onClick={() => goToPage(1)}
                  >
                    صفحه اول
                  </Button>
                  <Button
                    disabled={currentPage <= 1}
                    onClick={() => goToPage(currentPage - 1)}
                  >
                    صفحه قبل
                  </Button>
                  <Button
                    disabled={!report.data.hasNext}
                    onClick={() => goToPage(currentPage + 1)}
                  >
                    صفحه بعد
                  </Button>
                  <Button
                    disabled={!report.data.hasNext}
                    onClick={() => goToPage(lastPage)}
                  >
                    صفحه آخر
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
