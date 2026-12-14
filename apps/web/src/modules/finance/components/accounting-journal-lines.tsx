'use client';

import { formatReportMoney } from '@/modules/reports/model/report-money-format';
import {
  accountingReportingAmount,
  accountingDetailLevelLimit,
  accountingDetailLevels,
  accountingDetailTypeIds,
  isAccountingDetailLevelEnabled,
} from '@nora/contracts';
import { useQuery } from '@tanstack/react-query';
import { accountingApi } from '../api/accounting-api';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AccountingLineV1, AccountingSnapshotV1 } from '@nora/contracts';
import {
  Plus,
  Trash2,
  Search,
  ArrowUp,
  ArrowDown,
  Copy,
  Scissors,
  ClipboardPaste,
  Undo2,
  Redo2,
  ArrowLeftRight,
  Languages,
  ListEnd,
  BookPlus,
  ListChecks,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchCombobox } from '@/components/ui/search-combobox';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/overlays';
import { journalDisplayTotals, manualFxAmounts } from '../accounting-money';
import {
  descriptionRows,
  chartDetailLevelTitle,
} from '../accounting-chart-form';
import {
  baseFigures,
  journalCurrencyBalances,
} from '../accounting-voucher-display';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/overlays';
import { DailyLineFields, kindName } from './daily-posting-settings';
import type { DailyPostingRuleLine } from '@nora/contracts';
import { AccountingDate } from './accounting-date';
import { FinanceExportButtons } from './finance-export-buttons';
import { apiRequest } from '../api/finance-inbox-api';
import type { FinanceJournalReadV1 } from '@nora/contracts';
import { AccountingJournalFigures } from './accounting-journal-figures';
import { AccountingDocumentStatement } from './accounting-document-statement';
import {
  copyJournalRows,
  journalRowIndices,
  pasteJournalRows,
  removeJournalRows,
} from '../accounting-journal-row-selection';

export const emptyJournalLine = (): AccountingLineV1 => ({
  accountId: null,
  detail4Id: null,
  detail5Id: null,
  detail6Id: null,
  description: '',
  debit: '0',
  credit: '0',
  currency: null,
  foreignAmount: null,
  rate: null,
  fxSnapshotId: null,
  attributes: {},
});
const cloneRows = (rows: AccountingLineV1[]) => structuredClone(rows);
function RowAction({
  label,
  shortcut,
  disabled,
  onClick,
  children,
}: {
  label: string;
  shortcut: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={label}
          aria-keyshortcuts={shortcut}
          disabled={disabled}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label} <span dir="ltr">({shortcut})</span>
      </TooltipContent>
    </Tooltip>
  );
}
export function AccountingJournalLines({
  book,
  rows,
  onChange,
  readonly,
  onOverride,
  initialLineId,
  saved = false,
  initialContract = '',
  periodId,
  onAddDefaultDescription,
  journalId,
  canWriteStatement = false,
  canExport = false,
  compact = false,
  currencyFields,
  onSelectLine,
  documentDate,
}: {
  book: AccountingSnapshotV1;
  rows: AccountingLineV1[];
  onChange: (rows: AccountingLineV1[]) => void;
  readonly: boolean;
  onOverride?:
    | ((
        row: AccountingLineV1,
        change: {
          accountId: string;
          description: string;
          details: Record<string, string>;
        },
        reason: string,
      ) => Promise<boolean>)
    | undefined;
  initialLineId?: string | undefined;
  initialContract?: string;
  saved?: boolean;
  periodId?: string | undefined;
  onAddDefaultDescription?: ((row: AccountingLineV1) => void) | undefined;
  journalId?: string | undefined;
  canWriteStatement?: boolean;
  canExport?: boolean;
  compact?: boolean;
  documentDate?: string;
  onSelectLine?: ((index: number) => void) | undefined;
  currencyFields?: { visible: boolean; onToggle: () => void } | undefined;
}) {
  const revealedLine = useRef<string | undefined>(undefined);
  const initialIndex = initialLineId
    ? rows.findIndex((row) => row.id === initialLineId)
    : initialContract
      ? rows.findIndex(
          (r) => r.postingSource?.contractNumber === initialContract,
        )
      : saved
        ? -1
        : 0;
  const [focus, setFocus] = useState<{
    id?: string | undefined;
    index: number;
  }>({ id: initialLineId, index: initialIndex });
  const selected = focus.id
    ? rows.findIndex((row) => row.id === focus.id)
    : focus.index;
  useEffect(() => {
    onSelectLine?.(selected);
  }, [onSelectLine, selected]);
  const setSelected = (index: number) =>
    setFocus({ id: rows[index]?.id, index });
  const [edit, setEdit] = useState<{
    id: string | undefined;
    index: number;
    original: AccountingLineV1;
  } | null>(null);
  const [viewPage, setViewPage] = useState(
    Math.max(
      0,
      Math.floor(
        (initialContract
          ? rows
              .filter(
                (r) => r.postingSource?.contractNumber === initialContract,
              )
              .findIndex((r) => r.id === initialLineId)
          : initialIndex) / 50,
      ),
    ),
  );
  const [contract, setContract] = useState(
    rows.some((r) => r.postingSource?.contractNumber === initialContract)
      ? initialContract
      : '',
  );
  const [operation, setOperation] = useState('');
  const operations = new Map(
    rows.flatMap((r) =>
      r.postingSource &&
      (!contract || r.postingSource.contractNumber === contract)
        ? [[r.postingSource.id, r.postingSource] as const]
        : [],
    ),
  );
  const contracts = [
    ...new Set(
      rows.flatMap((r) =>
        r.postingSource?.contractNumber ? [r.postingSource.contractNumber] : [],
      ),
    ),
  ];
  const [override, setOverride] = useState<{
    row: AccountingLineV1;
    change: DailyPostingRuleLine;
  } | null>(null);
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  const startEditing = (row: AccountingLineV1, index: number) => {
    if (onOverride && row.postingSource?.state === 'PREPARED') {
      setReason('');
      setOverride({
        row,
        change: {
          accountId: row.accountId ?? '',
          description: row.description,
          details: Object.fromEntries(
            accountingDetailLevels.flatMap((n) =>
              row[`detail${n}Id`]
                ? [[`detail${n}Id`, row[`detail${n}Id`]!]]
                : [],
            ),
          ),
          side: row.debit === '0' ? 'credit' : 'debit',
          component: 'amount',
          percent: '100',
        },
      });
      return;
    }
    if (!readonly)
      setEdit({ id: row.id, index, original: structuredClone(row) });
  };
  const [multiple, setMultiple] = useState(false);
  const [selectedRows, setSelectedRows] = useState<number[]>([]);
  const [localCurrencyVisible, setLocalCurrencyVisible] = useState(() =>
    rows.some((line) => !!line.currency),
  );
  const currencyVisible = currencyFields?.visible ?? localCurrencyVisible;
  const currencyDirectory = useQuery({
    queryKey: ['accounting', 'journal-currencies', book.book.id],
    queryFn: () =>
      accountingApi.analytical<{ value: string; label: string }[]>(
        book.book.id,
        'journal-currencies',
        {},
      ),
    enabled: currencyVisible && !readonly,
  });
  const toggleCurrency =
    currencyFields?.onToggle ??
    (() => setLocalCurrencyVisible((value) => !value));
  const [showBalance, setShowBalance] = useState(false);
  const balances = showBalance
    ? journalCurrencyBalances(rows, book.book.baseCurrency)
    : null;
  const [searchVisible, setSearchVisible] = useState(false);
  const [search, setSearch] = useState('');
  const [targetVisible, setTargetVisible] = useState(false);
  const [target, setTarget] = useState('');
  const [revision, setRevision] = useState(0);
  const history = useRef<{
    past: AccountingLineV1[][];
    future: AccountingLineV1[][];
  }>({ past: [], future: [] });
  const [clipboard, setClipboard] = useState<AccountingLineV1[]>([]);
  const [historyDepth, setHistoryDepth] = useState({ past: 0, future: 0 });
  const selectedRow = rows[selected];
  const change = (next: AccountingLineV1[]) => {
    if (readonly) return;
    history.current.past.push(cloneRows(rows));
    if (history.current.past.length > 100) history.current.past.shift();
    history.current.future = [];
    setHistoryDepth({ past: history.current.past.length, future: 0 });
    onChange(next);
    setSelectedRows([]);
    setRevision((value) => value + 1);
  };
  const undo = (redo = false) => {
    const from = redo ? history.current.future : history.current.past;
    const to = redo ? history.current.past : history.current.future;
    const next = from.pop();
    if (!next || readonly) return;
    to.push(cloneRows(rows));
    setHistoryDepth({
      past: history.current.past.length,
      future: history.current.future.length,
    });
    onChange(next);
    setSelectedRows([]);
    setRevision((value) => value + 1);
  };
  const update = (index: number, data: Partial<AccountingLineV1>) =>
    change(rows.map((row, n) => (n === index ? { ...row, ...data } : row)));
  const copyPrevious = () => {
    const previous = rows[selected - 1];
    if (readonly || !selectedRow || !previous) return;
    update(selected, {
      accountId: previous.accountId,
      currency: previous.currency,
      rate: previous.rate,
      fxSnapshotId: previous.fxSnapshotId ?? null,
      reportingFxSnapshotId: previous.reportingFxSnapshotId ?? null,
      reportingCurrency: previous.reportingCurrency ?? null,
      reportingRate: previous.reportingRate ?? null,
      reportingAmount: previous.reportingAmount ?? null,
      foreignAmount: previous.foreignAmount,
      description: previous.description,
      debit: previous.debit,
      credit: previous.credit,
      attributes: {
        ...selectedRow.attributes,
        descriptionEn: previous.attributes.descriptionEn ?? '',
      },
    });
  };
  const move = (to: number) => {
    if (!selectedRow || to < 0 || to >= rows.length || to === selected) return;
    const next = [...rows];
    next.splice(selected, 1);
    next.splice(to, 0, selectedRow);
    change(next);
    setFocus({ id: selectedRow.id, index: to });
  };
  const copy = (cut = false) => {
    if (!selectedRow) return;
    if (cut && readonly) return;
    setClipboard(copyJournalRows(rows, selectedRows, selected));
    if (cut) {
      change(removeJournalRows(rows, selectedRows, selected));
      setSelected(Math.max(0, selected - 1));
    }
    setRevision((value) => value + 1);
  };
  const paste = () => {
    if (!clipboard.length || readonly) return;
    const pasted = pasteJournalRows(rows, clipboard, selected);
    change(pasted.rows);
    setSelectedRows(pasted.indices);
    setSelected(pasted.indices[0] ?? selected);
  };
  const add = () => {
    const position = rows.length;
    const line = emptyJournalLine();
    change([...rows, line]);
    setEdit({
      id: undefined,
      index: position,
      original: structuredClone(line),
    });
    setFocus({ index: position });
    setViewPage(Math.floor(position / 50));
  };
  const remove = () => {
    change(removeJournalRows(rows, selectedRows, selected));
    setSelected(Math.max(0, selected - 1));
  };
  const reverse = () => {
    const indices = new Set(
      journalRowIndices(rows.length, selectedRows, selected),
    );
    change(
      rows.map((row, index) =>
        indices.has(index)
          ? { ...row, debit: row.credit, credit: row.debit }
          : row,
      ),
    );
  };
  const accountsById = new Map(book.accounts.map((item) => [item.id, item]));
  const account = accountsById.get(selectedRow?.accountId ?? '');
  const general = accountsById.get(account?.parentId ?? '');
  const group = accountsById.get(general?.parentId ?? '');
  const supportsCurrency = selectedRow
    ? account?.attributes.multiCurrency === true || !!selectedRow.currency
    : rows.some((line) => !!line.currency);
  const availableRates = (
    currency: string | null,
    retainedId?: string | null,
  ) =>
    book.fxRates.filter(
      (rate) =>
        rate.status === 'APPROVED' &&
        rate.currency === currency &&
        (rate.id === retainedId ||
          (!!documentDate &&
            rate.validFrom.slice(0, 10) <= documentDate &&
            rate.validTo.slice(0, 10) >= documentDate) ||
          (!compact && !documentDate)),
    );
  const reportingQuotes = (book.fxRates ?? []).filter(
    (rate) =>
      rate.status === 'APPROVED' &&
      rate.currency !== book.book.baseCurrency &&
      documentDate &&
      rate.validFrom.slice(0, 10) <= documentDate &&
      rate.validTo.slice(0, 10) >= documentDate,
  );
  const totals = journalDisplayTotals(rows);
  const td = 'border border-border p-1 align-top';
  const query = search.trim().toLocaleLowerCase();
  const detailColumns = accountingDetailLevels.filter(
    (level) =>
      level <= accountingDetailLevelLimit(account?.attributes ?? {}) ||
      rows.some(
        (row) =>
          row[`detail${level}Id`] ||
          isAccountingDetailLevelEnabled(
            accountsById.get(row.accountId ?? '')?.attributes ?? {},
            level,
          ),
      ),
  );
  const displayAccount = (node: { code: string; title: string } | undefined) =>
    node ? node.code + ' — ' + node.title : '';
  const matches = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => {
      if (operation && row.postingSource?.id !== operation) return false;
      if (contract && row.postingSource?.contractNumber !== contract)
        return false;
      const a = accountsById.get(row.accountId ?? '');
      return (
        !query ||
        [
          a?.code,
          a?.title,
          row.description,
          row.attributes.trackingNumber,
          row.debit,
          row.credit,
        ]
          .join(' ')
          .toLocaleLowerCase()
          .includes(query)
      );
    });
  const page = Math.min(
    viewPage,
    Math.max(0, Math.ceil(matches.length / 50) - 1),
  );
  const filteredTotals = journalDisplayTotals(matches.map((m) => m.row));
  const summary = [
    ['گروه حساب', displayAccount(group)],
    ['حساب کل', displayAccount(general)],
    ['حساب معین', displayAccount(account)],
    ...detailColumns.map((level) => [
      chartDetailLevelTitle(account?.attributes ?? {}, level),
      displayAccount(
        book.details.find(
          (item) => item.id === selectedRow?.[`detail${level}Id`],
        ),
      ),
    ]),
  ];
  const rowToolbar = (
    <div
      className="flex flex-wrap justify-start gap-1"
      role="toolbar"
      aria-label="عملیات ردیف سند"
    >
      <RowAction
        label="افزودن"
        shortcut="Insert"
        disabled={readonly}
        onClick={add}
      >
        <Plus className="size-5 rounded-full bg-green-600 p-0.5 text-white" />
      </RowAction>

      <RowAction
        label="انتخاب چند ردیف"
        shortcut="Alt+M"
        onClick={() => {
          setMultiple((value) => !value);
          setSelectedRows([]);
        }}
      >
        <ListChecks className="size-4" />
      </RowAction>
      <AccountingJournalFigures
        book={book}
        row={selectedRow}
        periodId={periodId}
        canExport={canExport}
      />
      <button
        type="button"
        className="rounded border px-2 text-xs"
        disabled={!rows.length}
        onClick={() => setShowBalance(true)}
      >
        تراز ارزی سند
      </button>
      <Dialog open={showBalance} onOpenChange={setShowBalance}>
        <DialogContent>
          <DialogTitle>تراز ارزی سند</DialogTitle>
          {balances ? (
            <table>
              <thead>
                <tr>
                  {['ارز', 'بدهکار', 'بستانکار', 'مانده'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {balances.map((r) => (
                  <tr key={r.currency}>
                    {[r.currency, r.debit, r.credit, r.difference].map(
                      (v, i) => (
                        <td key={i}>
                          <bdi>{v}</bdi>
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p role="alert">مبالغ ردیف‌ها معتبر نیستند.</p>
          )}
        </DialogContent>
      </Dialog>
      <AccountingDocumentStatement
        book={book}
        journalId={journalId}
        lineIds={journalRowIndices(rows.length, selectedRows, selected).flatMap(
          (index) => (rows[index]?.id ? [rows[index]!.id!] : []),
        )}
        canWrite={canWriteStatement}
        canExport={canExport}
      />
      <RowAction
        label="کپی اطلاعات ردیف قبلی"
        shortcut="Ctrl+Shift+Y"
        disabled={readonly || selected < 1 || !selectedRow}
        onClick={copyPrevious}
      >
        <Copy className="h-4 w-4" />
      </RowAction>
      {!currencyFields && (
        <RowAction
          label="نمایش فیلدهای ارزی"
          shortcut="Alt+C"
          disabled={!supportsCurrency}
          onClick={toggleCurrency}
        >
          <Languages className="size-4" />
        </RowAction>
      )}
      <RowAction
        label="جستجو"
        shortcut="Ctrl+F"
        onClick={() => setSearchVisible((value) => !value)}
      >
        <Search className="size-4" />
      </RowAction>

      <RowAction
        label="افزودن شرح به شرح‌های پیش‌فرض معین"
        shortcut="Alt+Shift+Q"
        disabled={
          readonly ||
          !onAddDefaultDescription ||
          !selectedRow?.accountId ||
          !selectedRow.description.trim()
        }
        onClick={() => {
          if (selectedRow) onAddDefaultDescription?.(selectedRow);
        }}
      >
        <BookPlus className="size-4" />
      </RowAction>
      <RowAction
        label="حذف"
        shortcut="Delete"
        disabled={readonly || !selectedRow}
        onClick={remove}
      >
        <Trash2 className="size-4" />
      </RowAction>
      <RowAction
        label="جابجایی بدهکار و بستانکار"
        shortcut="Ctrl+Shift+L"
        disabled={readonly || !selectedRow}
        onClick={reverse}
      >
        <ArrowLeftRight className="size-4" />
      </RowAction>
      <RowAction
        label="کپی"
        shortcut="Ctrl+Shift+C"
        disabled={!selectedRow}
        onClick={() => copy()}
      >
        <Copy className="size-4" />
      </RowAction>
      <RowAction
        label="بریدن"
        shortcut="Ctrl+Shift+X"
        disabled={readonly || !selectedRow}
        onClick={() => copy(true)}
      >
        <Scissors className="size-4" />
      </RowAction>
      <RowAction
        label="درج"
        shortcut="Ctrl+Shift+V"
        disabled={readonly || !clipboard.length}
        onClick={paste}
      >
        <ClipboardPaste className="size-4" />
      </RowAction>
      <RowAction
        label="بالا"
        shortcut="Ctrl+Shift+U"
        disabled={readonly || selected <= 0}
        onClick={() => move(selected - 1)}
      >
        <ArrowUp className="size-4" />
      </RowAction>
      <RowAction
        label="پایین"
        shortcut="Ctrl+Shift+D"
        disabled={readonly || selected >= rows.length - 1}
        onClick={() => move(selected + 1)}
      >
        <ArrowDown className="size-4" />
      </RowAction>
      <RowAction
        label="انتقال به ردیف مورد نظر"
        shortcut="Alt+G"
        disabled={readonly || !selectedRow}
        onClick={() => setTargetVisible((value) => !value)}
      >
        <ListEnd className="size-4" />
      </RowAction>
      <RowAction
        label="لغو تغییرات"
        shortcut="Ctrl+Shift+Z"
        disabled={readonly || !historyDepth.past}
        onClick={() => undo()}
      >
        <Undo2 className="size-4" />
      </RowAction>
      <RowAction
        label="اعمال مجدد تغییرات"
        shortcut="Ctrl+Shift+R"
        disabled={readonly || !historyDepth.future}
        onClick={() => undo(true)}
      >
        <Redo2 className="size-4" />
      </RowAction>
    </div>
  );
  return (
    <section
      className="space-y-2"
      data-revision={revision}
      onKeyDown={(event) => {
        const key = event.key.toLowerCase();
        if (
          event.altKey &&
          !event.shiftKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          key === 'm'
        ) {
          event.preventDefault();
          setMultiple((value) => !value);
          setSelectedRows([]);
          return;
        }
        if (
          event.altKey &&
          event.shiftKey &&
          key === 'q' &&
          !readonly &&
          selectedRow?.accountId &&
          selectedRow.description.trim() &&
          onAddDefaultDescription
        ) {
          event.preventDefault();
          onAddDefaultDescription(selectedRow);
          return;
        }
        if (supportsCurrency && event.altKey && key === 'c') {
          event.preventDefault();
          toggleCurrency();
          return;
        }
        if (event.altKey && key === 'g' && !readonly && selectedRow) {
          event.preventDefault();
          setTargetVisible((value) => !value);
          return;
        }
        if (event.ctrlKey && !event.shiftKey && key === 'f') {
          event.preventDefault();
          setSearchVisible((value) => !value);
          return;
        }
        if (event.ctrlKey && event.shiftKey && key === 'y') {
          if (!readonly && selected > 0 && selectedRow) {
            event.preventDefault();
            copyPrevious();
          }
          return;
        }
        if (
          event.target instanceof HTMLElement &&
          event.target.closest('input, textarea, [role="combobox"]')
        )
          return;
        if (event.ctrlKey && event.shiftKey && key === 'c') {
          event.preventDefault();
          copy();
          return;
        }
        if (readonly) return;
        if (key === 'insert') {
          event.preventDefault();
          add();
        } else if (key === 'delete' && selectedRow) {
          event.preventDefault();
          remove();
        } else if (
          event.ctrlKey &&
          event.shiftKey &&
          ['c', 'x', 'v', 'u', 'd', 'z', 'r', 'l'].includes(key)
        ) {
          event.preventDefault();
          if (key === 'c') copy();
          if (key === 'x') copy(true);
          if (key === 'v') paste();
          if (key === 'u') move(selected - 1);
          if (key === 'd') move(selected + 1);
          if (key === 'z') undo();
          if (key === 'r') undo(true);
          if (key === 'l' && selectedRow) reverse();
        }
      }}
    >
      {canExport && journalId && periodId && (
        <FinanceExportButtons
          key={[book.book.id, periodId, journalId].join(':')}
          load={async () => {
            const j = await apiRequest<FinanceJournalReadV1>(
              `/finance/accounting/books/${book.book.id}/journals/${journalId}/export?periodId=${encodeURIComponent(periodId)}`,
            );
            return [
              [
                'تمام آرتیکل‌های سند ذخیره‌شده',
                String(j.number ?? ''),
                j.bookTitle,
                j.periodTitle ?? '',
                j.documentDate ?? '',
                j.baseCurrency,
              ],
              [
                'ردیف',
                'گروه',
                'کل',
                'معین',
                ...accountingDetailLevels.map((n) => 'سطح ' + n),
                'شرح',
                'بدهکار',
                'بستانکار',
                'ارز',
                'مبلغ ارزی',
                'نرخ',
                'ارز مبنای ردیف',
                'نرخ ارز مبنا',
                'مبلغ به ارز مبنا',
              ],
              ...j.lines.map((l) => [
                String(l.position),
                ...[l.group, l.general, l.account].map((a) =>
                  a ? a.code + ' — ' + a.title : '',
                ),
                ...accountingDetailLevels.map((n) => {
                  const d = l.details.find((v) => v.level === n);
                  return d ? d.code + ' — ' + d.title : '';
                }),
                l.description ?? '',
                l.debit,
                l.credit,
                l.currency ?? '',
                l.foreignAmount ?? '',
                l.rate ?? '',
                l.reportingCurrency ?? j.baseCurrency,
                l.reportingRate ?? '1',
                l.reportingAmount ?? (l.debit === '0' ? l.credit : l.debit),
              ]),
              ['جمع کل سند', j.debit, j.credit, j.baseCurrency],
            ];
          }}
        />
      )}
      {!compact && rowToolbar}
      {searchVisible ? (
        <Input
          aria-label="جستجوی ردیف"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setFocus({ index: -1 });
            setViewPage(0);
          }}
        />
      ) : null}
      {targetVisible ? (
        <div className="flex gap-2">
          <Input
            aria-label="ردیف مقصد"
            inputMode="numeric"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          />
          <Button
            type="button"
            onClick={() => {
              const to = Number(target) - 1;
              if (Number.isSafeInteger(to) && to >= 0 && to < rows.length) {
                move(to);
                setTargetVisible(false);
              }
            }}
          >
            انتقال
          </Button>
        </div>
      ) : null}
      {contracts.length > 0 && (
        <label>
          شماره قرارداد{' '}
          <select
            value={contract}
            onChange={(e) => {
              setContract(e.target.value);
              setOperation('');
              setViewPage(0);
              setFocus({ index: -1 });
            }}
          >
            <option value="">همه قراردادها</option>
            {contracts.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      )}
      {operations.size > 0 && (
        <label>
          عملیات منبع{' '}
          <select
            value={operation}
            onChange={(e) => {
              setOperation(e.target.value);
              setViewPage(0);
              setFocus({ index: -1 });
            }}
          >
            <option value="">همه عملیات</option>
            {[...operations.values()].map((s) => (
              <option key={s.id} value={s.id}>
                {[
                  kindName(s.kind),
                  s.contractNumber,
                  s.occurredAt.slice(0, 10),
                  s.id,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </option>
            ))}
          </select>
        </label>
      )}
      <div
        className={
          compact
            ? 'min-h-[14rem] max-h-[42vh] overflow-auto border border-border'
            : 'overflow-auto rounded border border-border'
        }
      >
        <table
          className={
            compact
              ? currencyVisible
                ? 'w-full min-w-[82rem] text-xs'
                : 'w-full min-w-[60rem] text-xs'
              : 'w-full min-w-[90rem] text-xs'
          }
        >
          <thead
            className={compact ? 'sticky top-0 z-10 bg-muted' : 'bg-muted'}
          >
            <tr>
              {multiple ? (
                <th className="border border-border p-2">
                  <span className="sr-only">انتخاب ردیف</span>
                </th>
              ) : null}
              {[
                'وضعیت مالیاتی',
                'ردیف',
                'کد حساب معین',
                ...detailColumns.map((level) => {
                  const titles = new Set(
                    rows
                      .filter((row) => row.accountId)
                      .map((row) =>
                        chartDetailLevelTitle(
                          accountsById.get(row.accountId ?? '')?.attributes ??
                            {},
                          level,
                        ),
                      ),
                  );
                  return titles.size === 1
                    ? [...titles][0]!
                    : chartDetailLevelTitle({}, level);
                }),
                'شرح',
                'بدهکار',
                'بستانکار',
                ...(currencyVisible
                  ? [
                      'ارز',
                      'ارز مبنا',
                      'نرخ ارز',
                      'مبلغ ارز',
                      'نرخ تبدیل ارز (' + book.book.baseCurrency + ')',
                      'مبلغ به ارز مبنا',
                    ]
                  : []),
                'شماره پیگیری',
                'تاریخ پیگیری',
                'شرح به زبان دوم',
              ].map((title, column) => (
                <th
                  className={
                    compact
                      ? 'whitespace-nowrap border border-border px-2 py-1 text-start font-semibold'
                      : 'border border-border p-2 text-right font-semibold'
                  }
                  key={column}
                >
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matches.slice(page * 50, (page + 1) * 50).map(({ row, index }) => {
              const conversion = baseFigures(row, book.book);
              const reportingQuote = book.fxRates.find(
                (rate) => rate.id === row.reportingFxSnapshotId,
              );
              const reportingCurrency =
                reportingQuote?.currency ??
                row.reportingCurrency ??
                book.book.baseCurrency;
              const reportingRate = reportingQuote?.rate ?? row.reportingRate;
              const reportingAmount = row.reportingFxSnapshotId
                ? readonly || !reportingQuote
                  ? row.reportingAmount
                  : accountingReportingAmount(
                      conversion.amount,
                      reportingQuote.rate,
                      reportingQuote.currencyPolicy?.foreignDigits ?? 18,
                      reportingQuote.currencyPolicy?.foreignRounding,
                    )
                : conversion.amount;
              const chosen = accountsById.get(row.accountId ?? '');
              const allowsFx = chosen?.attributes.multiCurrency === true;
              const selectedRate = book.fxRates.find(
                (rate) =>
                  rate.id === row.fxSnapshotId &&
                  rate.currency === row.currency,
              );
              const hasAmount = (value: string) =>
                !!value.trim() && !/^0*(?:\.0*)?$/.test(value);
              const enteredSide = hasAmount(row.credit) ? 'credit' : 'debit';
              const expected =
                selectedRate && row.foreignAmount
                  ? manualFxAmounts(
                      row,
                      selectedRate,
                      book.book.baseCurrency,
                      'foreignAmount',
                    )[enteredSide]
                  : undefined;
              const amountMismatch =
                expected !== undefined &&
                journalDisplayTotals([
                  { debit: expected, credit: row[enteredSide] },
                ]).difference !== '0';
              const editing =
                !readonly &&
                (!saved ||
                  (!!edit &&
                    (edit.id ? edit.id === row.id : edit.index === index)));
              const showEditor = () => {
                setSelected(index);
                startEditing(row, index);
              };
              return (
                <tr
                  key={row.id ?? index}
                  ref={
                    row.id && row.id === initialLineId
                      ? (element) => {
                          if (
                            element &&
                            revealedLine.current !== initialLineId
                          ) {
                            revealedLine.current = initialLineId;
                            element.scrollIntoView({
                              block: 'nearest',
                              inline: 'nearest',
                            });
                          }
                        }
                      : undefined
                  }
                  onDoubleClick={showEditor}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && e.key === 'Enter') {
                      e.preventDefault();
                      showEditor();
                    }
                  }}
                  aria-selected={
                    selectedRows.length
                      ? selectedRows.includes(index)
                      : index === selected
                  }
                  tabIndex={0}
                  onFocus={() => setSelected(index)}
                  onClick={() => setSelected(index)}
                  className={
                    saved && editing
                      ? 'bg-amber-400/15 outline outline-1 -outline-offset-1 outline-amber-500'
                      : selectedRows.includes(index) || index === selected
                        ? 'bg-amber-100 dark:bg-amber-950'
                        : 'even:bg-muted/20'
                  }
                >
                  {multiple ? (
                    <td className={td}>
                      <input
                        type="checkbox"
                        aria-label={`انتخاب ردیف ${index + 1}`}
                        checked={selectedRows.includes(index)}
                        onClick={(event) => event.stopPropagation()}
                        onChange={() =>
                          setSelectedRows((current) =>
                            current.includes(index)
                              ? current.filter((item) => item !== index)
                              : [...current, index],
                          )
                        }
                      />
                    </td>
                  ) : null}
                  <td className={td}>
                    {String(row.attributes.taxStatus ?? '')}
                  </td>
                  <td className={td}>{index + 1}</td>
                  {!editing ? (
                    <>
                      {[
                        chosen?.code,
                        ...detailColumns.map(
                          (level) =>
                            book.details.find(
                              (d) => d.id === row[`detail${level}Id`],
                            )?.code,
                        ),
                        row.description,
                        formatReportMoney(row.debit),
                        formatReportMoney(row.credit),
                        ...(currencyVisible
                          ? [
                              row.currency,
                              reportingCurrency,
                              row.rate,
                              row.foreignAmount,
                              reportingRate ?? '1',
                              reportingAmount,
                            ]
                          : []),
                        row.attributes.trackingNumber,
                      ].map((cell, i) => (
                        <td key={i} className={td}>
                          {String(cell ?? '—') || '—'}
                        </td>
                      ))}
                      <td className={td}>
                        {typeof row.attributes.trackingDate === 'string' &&
                        row.attributes.trackingDate ? (
                          <AccountingDate value={row.attributes.trackingDate} />
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className={td}>
                        {String(row.attributes.descriptionEn ?? '') || '—'}
                      </td>
                    </>
                  ) : (
                    <>
                      {' '}
                      <td className={td}>
                        <SearchCombobox
                          label={`حساب معین ردیف ${index + 1}`}
                          optionLimit={book.accounts.length}
                          disabled={readonly}
                          value={row.accountId ?? ''}
                          options={book.accounts
                            .filter(
                              (item) =>
                                (item.active || item.id === row.accountId) &&
                                item.level === 'SUBSIDIARY',
                            )
                            .map((item) => ({
                              value: item.id,
                              label: `${item.code} — ${item.title}`,
                            }))}
                          onValueChange={(value) =>
                            update(index, {
                              accountId: value || null,
                              ...(accountsById.get(value)?.attributes
                                .multiCurrency === true
                                ? {}
                                : {
                                    currency: null,
                                    reportingFxSnapshotId: null,
                                    reportingCurrency: null,
                                    reportingRate: null,
                                    reportingAmount: null,
                                    foreignAmount: null,
                                    rate: null,
                                    fxSnapshotId: null,
                                  }),
                              ...Object.fromEntries(
                                accountingDetailLevels.map((level) => [
                                  `detail${level}Id`,
                                  null,
                                ]),
                              ),
                            })
                          }
                        />
                      </td>
                      {detailColumns.map((level) => {
                        const attributes = chosen?.attributes ?? {};
                        const typeIds = accountingDetailTypeIds(
                          attributes,
                          level,
                        );
                        const enabled = isAccountingDetailLevelEnabled(
                          attributes,
                          level,
                        );
                        const value = row[`detail${level}Id`] ?? '';
                        return (
                          <td key={level} className={td}>
                            <SearchCombobox
                              label={`${chartDetailLevelTitle(attributes, level)} ردیف ${index + 1}`}
                              disabled={readonly || !enabled || !typeIds.length}
                              value={value}
                              options={book.details
                                .filter(
                                  (item) =>
                                    item.id === value ||
                                    (item.active &&
                                      typeIds.includes(item.typeId)),
                                )
                                .map((item) => ({
                                  value: item.id,
                                  label: `${item.code} — ${item.title}`,
                                }))}
                              onValueChange={(value) =>
                                update(index, {
                                  [`detail${level}Id`]: value || null,
                                })
                              }
                            />
                          </td>
                        );
                      })}
                      <td className={td}>
                        <Input
                          aria-label={`شرح ردیف ${index + 1}`}
                          disabled={readonly}
                          value={row.description}
                          onChange={(event) =>
                            update(index, { description: event.target.value })
                          }
                        />
                        {chosen && descriptionRows(chosen.attributes).length ? (
                          <select
                            className="mt-1 h-8 w-full rounded border bg-background text-xs"
                            aria-label={`شرح پیش فرض ردیف ${index + 1}`}
                            disabled={readonly}
                            value=""
                            onChange={(event) => {
                              const item = descriptionRows(chosen.attributes)[
                                Number(event.target.value)
                              ];
                              if (item)
                                update(index, {
                                  description: item.text,
                                  attributes: {
                                    ...row.attributes,
                                    descriptionEn: item.textEn,
                                  },
                                });
                            }}
                          >
                            <option value="" disabled>
                              شرح پیش فرض
                            </option>
                            {descriptionRows(chosen.attributes).map(
                              (item, position) => (
                                <option key={position} value={position}>
                                  {item.text}
                                </option>
                              ),
                            )}
                          </select>
                        ) : null}
                      </td>
                      {(['debit', 'credit'] as const).map((key) => (
                        <td className={td} key={key}>
                          <Input
                            aria-label={`${key === 'debit' ? 'بدهکار' : 'بستانکار'} ردیف ${index + 1}`}
                            disabled={
                              readonly ||
                              (compact &&
                                !hasAmount(row[key]) &&
                                hasAmount(
                                  row[key === 'debit' ? 'credit' : 'debit'],
                                ))
                            }
                            inputMode="decimal"
                            dir="ltr"
                            value={row[key]}
                            onChange={(event) => {
                              const next = {
                                ...row,
                                [key]: event.target.value,
                              };
                              update(index, {
                                [key]: event.target.value,
                                ...(allowsFx && selectedRate
                                  ? manualFxAmounts(
                                      next,
                                      selectedRate,
                                      book.book.baseCurrency,
                                      key,
                                    )
                                  : {}),
                              });
                            }}
                          />
                        </td>
                      ))}
                      {currencyVisible ? (
                        <>
                          <td className={td}>
                            <SearchCombobox
                              label={`ارز ردیف ${index + 1}`}
                              disabled={readonly || !allowsFx}
                              value={
                                row.currency ??
                                (allowsFx ? book.book.baseCurrency : '')
                              }
                              options={[
                                {
                                  value: book.book.baseCurrency,
                                  label: book.book.baseCurrency,
                                },
                                ...(currencyDirectory.data ?? []),
                                ...(row.currency &&
                                row.currency !== book.book.baseCurrency &&
                                !currencyDirectory.data?.some(
                                  (item) => item.value === row.currency,
                                )
                                  ? [
                                      {
                                        value: row.currency,
                                        label: row.currency,
                                      },
                                    ]
                                  : []),
                              ]}
                              onValueChange={(value) => {
                                const currency =
                                  value && value !== book.book.baseCurrency
                                    ? value
                                    : null;
                                const rates = availableRates(currency);
                                const rate =
                                  rates.length === 1 ? rates[0] : undefined;
                                update(index, {
                                  currency,
                                  rate: rate?.rate ?? null,
                                  fxSnapshotId: rate?.id ?? null,
                                  foreignAmount: null,
                                  ...(rate
                                    ? manualFxAmounts(
                                        row,
                                        rate,
                                        book.book.baseCurrency,
                                        hasAmount(row.credit)
                                          ? 'credit'
                                          : 'debit',
                                      )
                                    : {}),
                                });
                              }}
                            />
                          </td>
                          <td className={td}>
                            <SearchCombobox
                              label={`ارز مبنای ردیف ${index + 1}`}
                              disabled={readonly || !allowsFx}
                              value={
                                row.reportingFxSnapshotId ||
                                book.book.baseCurrency
                              }
                              options={[
                                {
                                  value: book.book.baseCurrency,
                                  label: book.book.baseCurrency,
                                },
                                ...reportingQuotes.map((rate) => ({
                                  value: rate.id,
                                  label: `${rate.currency} · ${rate.rate} ${book.book.baseCurrency} · ${rate.validFrom.slice(0, 10)}`,
                                })),
                                ...(row.reportingFxSnapshotId &&
                                !reportingQuotes.some(
                                  (rate) =>
                                    rate.id === row.reportingFxSnapshotId,
                                )
                                  ? [
                                      {
                                        value: row.reportingFxSnapshotId,
                                        label:
                                          reportingCurrency +
                                          ' · ' +
                                          (reportingRate ?? '') +
                                          ' (نرخ قبلی)',
                                      },
                                    ]
                                  : []),
                              ]}
                              onValueChange={(value) => {
                                const quote = reportingQuotes.find(
                                  (rate) => rate.id === value,
                                );
                                update(index, {
                                  reportingFxSnapshotId: quote?.id ?? null,
                                  reportingCurrency: quote?.currency ?? null,
                                  reportingRate: quote?.rate ?? null,
                                  reportingAmount: null,
                                });
                              }}
                            />
                            {currencyDirectory.isError && (
                              <p role="alert">دریافت فهرست ارز ناموفق بود.</p>
                            )}
                          </td>
                          <td className={td}>
                            <SearchCombobox
                              label={`نرخ ارز ردیف ${index + 1}`}
                              disabled={readonly || !allowsFx || !row.currency}
                              value={row.fxSnapshotId ?? ''}
                              options={availableRates(
                                row.currency,
                                row.fxSnapshotId,
                              ).map((rate) => ({
                                value: rate.id,
                                label:
                                  rate.rate +
                                  ' · ' +
                                  rate.validFrom.slice(0, 10),
                              }))}
                              onValueChange={(value) => {
                                const rate = book.fxRates.find(
                                  (item) => item.id === value,
                                );
                                update(index, {
                                  fxSnapshotId: value || null,
                                  rate: rate?.rate ?? null,
                                  ...(rate
                                    ? manualFxAmounts(
                                        row,
                                        rate,
                                        book.book.baseCurrency,
                                        row.foreignAmount
                                          ? 'foreignAmount'
                                          : hasAmount(row.credit)
                                            ? 'credit'
                                            : 'debit',
                                      )
                                    : {}),
                                });
                              }}
                            />
                            {!readonly && row.currency && (
                              <a
                                className="text-xs text-primary underline"
                                target="_blank"
                                rel="noopener noreferrer"
                                href={
                                  '/finance/accounting/general/base-information/exchange-rates?' +
                                  new URLSearchParams({
                                    bookId: book.book.id,
                                    currency: row.currency,
                                    date: documentDate ?? '',
                                  })
                                }
                              >
                                نرخ تاریخ سند
                              </a>
                            )}
                          </td>
                          <td className={td}>
                            <Input
                              aria-label={`مبلغ ارز ردیف ${index + 1}`}
                              disabled={readonly || !allowsFx || !row.currency}
                              inputMode="decimal"
                              dir="ltr"
                              value={
                                row.foreignAmount ??
                                (allowsFx && !row.currency
                                  ? conversion.amount
                                  : '')
                              }
                              onChange={(event) =>
                                update(index, {
                                  foreignAmount: event.target.value || null,
                                  ...(selectedRate
                                    ? manualFxAmounts(
                                        {
                                          ...row,
                                          foreignAmount: event.target.value,
                                        },
                                        selectedRate,
                                        book.book.baseCurrency,
                                        'foreignAmount',
                                      )
                                    : {}),
                                })
                              }
                            />
                          </td>
                          <td className={td}>
                            {amountMismatch && (
                              <p
                                role="status"
                                className="text-xs text-amber-800"
                              >
                                معادل مبلغ ارز با نرخ انتخاب‌شده {expected} است.
                                مبلغ یا نرخ را بررسی کنید.
                              </p>
                            )}
                            <bdi>
                              {allowsFx || row.currency
                                ? (reportingRate ?? '1')
                                : '—'}
                            </bdi>
                          </td>
                          <td className={td}>
                            <bdi>
                              {allowsFx || row.currency
                                ? (reportingAmount ?? '—')
                                : '—'}
                            </bdi>
                          </td>
                        </>
                      ) : null}
                      <td className={td}>
                        <Input
                          aria-label={`شماره پیگیری ردیف ${index + 1}`}
                          disabled={readonly || !chosen?.attributes.traceable}
                          value={String(row.attributes.trackingNumber ?? '')}
                          onChange={(event) =>
                            update(index, {
                              attributes: {
                                ...row.attributes,
                                trackingNumber: event.target.value,
                              },
                            })
                          }
                        />
                      </td>
                      <td className={td}>
                        <DatePicker
                          aria-label={`تاریخ پیگیری ردیف ${index + 1}`}
                          disabled={readonly || !chosen?.attributes.traceable}
                          value={String(row.attributes.trackingDate ?? '')}
                          onChange={(value) =>
                            update(index, {
                              attributes: {
                                ...row.attributes,
                                trackingDate: value,
                              },
                            })
                          }
                        />
                      </td>
                      <td className={td}>
                        <Input
                          aria-label={`شرح به زبان دوم ردیف ${index + 1}`}
                          disabled={readonly}
                          value={String(row.attributes.descriptionEn ?? '')}
                          onChange={(event) =>
                            update(index, {
                              attributes: {
                                ...row.attributes,
                                descriptionEn: event.target.value,
                              },
                            })
                          }
                        />
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length ? (
          <p className="p-5 text-center text-muted-foreground">
            سطری برای نمایش وجود ندارد.
          </p>
        ) : null}
      </div>
      {compact && rowToolbar}
      {override && (
        <fieldset
          className="flex flex-wrap gap-3 border p-3"
          disabled={sending}
        >
          <legend>
            اصلاح پیشنهاد ردیف{' '}
            {rows.findIndex((r) => r.id === override.row.id) + 1}
          </legend>
          <DailyLineFields
            book={book}
            line={override.change}
            change={(change) => setOverride({ ...override, change })}
          />
          <label>
            دلیل اصلاح
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={!reason.trim()}
            onClick={async () => {
              if (sending) return;
              setSending(true);
              try {
                const { accountId, description, details } = override.change;
                if (
                  await onOverride?.(
                    override.row,
                    { accountId, description, details },
                    reason.trim(),
                  )
                )
                  setOverride(null);
              } finally {
                setSending(false);
              }
            }}
          >
            ذخیره اصلاح آرتیکل
          </button>
          <button type="button" onClick={() => setOverride(null)}>
            لغو
          </button>
        </fieldset>
      )}
      {edit && saved && !readonly && (
        <button
          type="button"
          onClick={() => {
            const i = edit.id
              ? rows.findIndex((r) => r.id === edit.id)
              : edit.index;
            if (i >= 0) update(i, edit.original);
            setEdit(null);
          }}
        >
          لغو تغییرات ردیف
        </button>
      )}
      {matches.length > 50 && (
        <nav aria-label="صفحات آرتیکل">
          <button
            type="button"
            disabled={!page}
            onClick={() => {
              setViewPage(page - 1);
              setFocus({ index: -1 });
            }}
          >
            صفحه قبل
          </button>{' '}
          {page + 1} / {Math.ceil(matches.length / 50)}{' '}
          <button
            type="button"
            disabled={(page + 1) * 50 >= matches.length}
            onClick={() => {
              setViewPage(page + 1);
              setFocus({ index: -1 });
            }}
          >
            صفحه بعد
          </button>
        </nav>
      )}
      <fieldset className="border border-border p-3">
        <legend className="px-2 font-semibold">خلاصه</legend>
        <div
          dir="rtl"
          className={
            compact
              ? 'grid items-start gap-2 @min-[34rem]:grid-cols-2 @min-[48rem]:grid-cols-3'
              : 'grid items-start gap-4 lg:grid-cols-3'
          }
        >
          {[summary.slice(0, 3), summary.slice(3)].map((fields, column) => (
            <div key={column} className="grid gap-1">
              {fields.map(([title, value], index) => (
                <label
                  key={index}
                  className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-2 text-xs"
                >
                  <span>{title}</span>
                  <Input aria-label={title} readOnly value={value} />
                </label>
              ))}
            </div>
          ))}
          <div className="space-y-2">
            <p>
              تراز کل سند · {rows.length} آرتیکل · {book.book.baseCurrency} ·{' '}
              {totals.balanced ? 'تراز' : 'تراز نیست'}
            </p>
            <div
              aria-label="جمع و مانده سند"
              role="group"
              className="grid grid-cols-[auto_1fr_1fr] items-stretch gap-1 text-center text-xs tabular-nums"
            >
              <div className="grid grid-rows-3 items-center text-start">
                <span />
                <span>مجموع</span>
                <span>مانده</span>
              </div>
              {(['debit', 'credit'] as const).map((side) => {
                const label = side === 'debit' ? 'بدهکار' : 'بستانکار';
                const negative = totals.difference.startsWith('-');
                const balance =
                  (side === 'credit') === negative
                    ? totals.difference.replace('-', '')
                    : '0';
                return (
                  <div
                    key={side}
                    className={
                      side === 'debit'
                        ? 'grid grid-rows-[auto_1fr_1fr] gap-1 border border-teal-300 p-1'
                        : 'grid grid-rows-[auto_1fr_1fr] gap-1 border border-pink-300 p-1'
                    }
                  >
                    <strong
                      className={
                        side === 'debit'
                          ? 'bg-teal-100 py-1 text-teal-950'
                          : 'bg-pink-100 py-1 text-pink-950'
                      }
                    >
                      {label}
                    </strong>
                    {[
                      ['مجموع', totals[side]],
                      ['مانده', balance],
                    ].map(([title, value]) => (
                      <output
                        key={title}
                        aria-label={title + ' ' + label}
                        dir="ltr"
                        className="overflow-x-auto border border-border bg-surface px-1 py-1 text-right"
                      >
                        {rows.length && totals.valid
                          ? formatReportMoney(value!)
                          : ''}
                      </output>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {selectedRow?.postingSource ? (
          <p>
            {selectedRow.postingSource.contractNumber} ·{' '}
            <a
              className="text-primary underline"
              href={
                '/finance/accounting/receipts-payments/reports?bookId=' +
                encodeURIComponent(book.book.id) +
                '&effectId=' +
                encodeURIComponent(selectedRow.postingSource.id) +
                '#daily-posting'
              }
            >
              عملیات منبع و سابقه ثبت
            </a>
          </p>
        ) : (
          saved && selectedRow && <p>مرجع ثبت‌شدهٔ ردیف موجود نیست.</p>
        )}
        {readonly && <p>این سند در این فرم فقط قابل مشاهده است.</p>}
        {(contract || operation || query) && (
          <p>
            جمع ردیف‌های فیلترشده · بدهکار {filteredTotals.debit} · بستانکار{' '}
            {filteredTotals.credit}
          </p>
        )}

        {!totals.valid ? <p role="alert">مبالغ ردیف‌ها معتبر نیستند.</p> : null}
      </fieldset>
    </section>
  );
}
