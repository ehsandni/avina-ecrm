'use client';
import { showActionFailure, showToast } from '@/components/ui/toast';
import { dailyBatchTitle, dailyBatchResult } from '../daily-posting-feedback';
import { generalBasePages, generalBasePrefix } from '../general-base-routes';
import { isGeneralBaseKind } from '@nora/contracts';
import { GeneralCurrencyPage } from './general-base-currency';
import { GeneralDefinitions } from './general-base-definitions';
import { GeneralRates } from './general-base-rates';
import { GeneralParties } from './general-base-parties';
import { GeneralNumbering } from './general-base-numbering';
import { MasterDataGeographyWorkspace } from '@/modules/master-data/components/master-data-geography-workspace';
import { useLegalEntityContext } from '@/modules/legal-entities/components/legal-entity-context';
import { useFinanceFiscalContext } from '../finance-fiscal-context';
import { financeRouteNeedsYear } from './finance-fiscal-boundary';

import { AccountingCodingStandard } from './accounting-coding-standard';
import { AccountingStandardMapping } from './accounting-standard-mapping';
import { AccountingStandardReport } from './accounting-standard-report';
import { accountingBookId } from '../accounting-book-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, FileText } from 'lucide-react';
import {
  useId,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import Link from '@/i18n/link';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import type {
  AccountingAttributes,
  AccountingJournalV1,
  AccountingLineV1,
  AccountingSnapshotV1,
} from '@nora/contracts';
import styles from './accounting-manual-journal.module.css';
import { AccountingButton as Button } from './accounting-operations';
import { Input, Textarea, FormField } from '@/components/ui/form-controls';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchCombobox } from '@/components/ui/search-combobox';
import {
  readHeaderSession,
  subscribeHeaderSession,
} from '@/lib/header-session';
import {
  useAccessActor,
  useAccessPermissions,
} from '@/modules/iam/access-context';
import { journalDisplayTotals } from '../accounting-money';
import { accountingApi } from '../api/accounting-api';
import { AccountingReportWorkspace } from './accounting-report-workspace';
import { AccountingAccountBrowser } from './accounting-account-browser';

import { SeasonalReportWorkspace } from './seasonal-report-workspace';
import { TreasuryDefinitionWorkspace } from './treasury-definition-workspace';
import { treasuryDefinitions } from '@nora/contracts';
import {
  AccountingSetupNotes,
  parseSetupNotes,
  type SetupNote,
} from './accounting-setup-notes';
import { AccountingDetailEditor } from './accounting-detail-editor';
import { AccountingDetailConversion } from './accounting-detail-conversion';
import {
  AccountingAccountsList,
  type AccountsListKind,
} from './accounting-accounts-list';
import { AccountingAccountGroups } from './accounting-account-groups';
import { AccountingSubsidiaryMapping } from './accounting-subsidiary-mapping';
import { AccountingLedgerEditor } from './accounting-ledger-editor';
import { AccountingFiscalDefault } from './accounting-fiscal-default';
import { AccountingFiscalYearList } from './accounting-fiscal-year-list';
import { AccountingBaseList } from './accounting-base-list';
import { AccountingDefinitionToolbar } from './accounting-definition-toolbar';
import {
  AccountingOperations,
  AccountingSaveButtons,
  accountingSaveDisposition,
} from './accounting-operations';
import { exportAccountingView } from '../accounting-view-export';
import { AccountingAdvancedWorkspace } from './accounting-advanced-workspace';
import { AccountingSourceWorkspace } from './accounting-source-workspace';
import { AccountingYearEndWorkspace } from './accounting-year-end-workspace';
import { AccountingCompletionWorkspace } from './accounting-completion-workspace';
import {
  accountingCompletionRoute,
  completionJournalHref,
} from '../accounting-completion-routes';
import { AccountingAutomationWorkspace } from './accounting-automation-workspace';
import { AccountingDocumentNumbering } from './accounting-document-numbering';
import { AccountingDocumentPosting } from './accounting-document-posting';
import { AccountingDocumentGeneral } from './accounting-document-general';
import { AccountingDocumentAutomatic } from './accounting-document-automatic';
import { AccountingDocumentRevaluation } from './accounting-document-revaluation';
import { AccountingDocumentGeneralList } from './accounting-document-general-list';
import { AccountingDocumentTransfer } from './accounting-document-transfer';
import { AccountingDocumentTemplate } from './accounting-document-template';
import { AccountingDocumentReorder } from './accounting-document-reorder';
import { AccountingDocumentList } from './accounting-document-list';
import { AccountingStatementList } from './accounting-statement-list';
import { AccountingDashboard } from './accounting-dashboard';
import { AccountingTaxpayerWorkspace } from './accounting-taxpayer-workspace';
import { AccountingInternalReport } from './accounting-internal-report';
import { internalAccountingReportKind } from '../accounting-internal-report-model';
import { DocumentIconAction } from './accounting-document-filter';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/overlays';
import {
  AccountingVoucherPrint,
  printVouchers,
} from './accounting-voucher-print';
import { AccountingJournalActivity } from './accounting-journal-activity';
import {
  copiedVoucherLines,
  journalStates,
  defaultVoucherType,
} from '../accounting-voucher-display';
import { AccountingJournalLines } from './accounting-journal-lines';
import { AccountingDocumentImportDialog } from './accounting-document-import-dialog';
import {
  accountingParityByRoute,
  accountingParityDefinitions,
} from './accounting-parity-definitions';
import {
  AccountingParityWorkspace,
  AccountingUnknownRoute,
} from './accounting-parity-workspace';
import {
  AccountingChartEditor,
  AccountingAnalyticalReport,
  AccountingTemplateEditor,
} from './accounting-parity-editors';

type Field = {
  key: string;
  label: string;
  kind?: 'date' | 'datetime' | 'check' | 'area' | 'select';
  options?: { value: string; label: string }[];
  required?: boolean;
  disabled?: boolean;
};
type Draft = Record<string, string | boolean>;
const writableJournalLines = (lines: AccountingLineV1[]) =>
  lines.map((source) => {
    const line = { ...source };
    delete line.postingSource;
    return {
      ...line,
      attributes: {
        ...(line.attributes.descriptionEn !== undefined
          ? { descriptionEn: line.attributes.descriptionEn }
          : {}),
        ...(line.attributes.trackingNumber !== undefined
          ? { trackingNumber: line.attributes.trackingNumber }
          : {}),
        ...(line.attributes.trackingDate !== undefined
          ? { trackingDate: line.attributes.trackingDate }
          : {}),
      },
    };
  });
const statuses: Record<string, string> = journalStates;
const internalSections: readonly (readonly [string, string])[] = [
  ['general-ledger/documents/list', 'فهرست اسناد'],
  ['receipts-payments/reports', 'گزارش پرداخت و دریافت'],
] as const;
const sections: readonly (readonly [string, string])[] = [
  ['dashboard', 'داشبورد حسابداری'],
  ...accountingParityDefinitions.map(
    (definition) => [definition.route, definition.title] as const,
  ),
  ...generalBasePages.map(
    ([route, title]) => [generalBasePrefix + route, title] as const,
  ),
  ...internalSections,
];
function FieldControl({
  field,
  value,
  onChange,
  disabled = false,
}: {
  field: Field;
  value: string | boolean;
  onChange: (v: string | boolean) => void;
  disabled?: boolean;
}) {
  const fieldId = useId();
  const id = `accounting-${field.key}-${fieldId}`;
  return (
    <FormField id={id} label={field.label} required={field.required ?? false}>
      {field.kind === 'check' ? (
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="size-5 accent-primary"
        />
      ) : field.kind === 'date' || field.kind === 'datetime' ? (
        <DatePicker
          id={id}
          required={field.required ?? false}
          includeTime={field.kind === 'datetime'}
          value={String(value || '')}
          disabled={disabled ?? false}
          onChange={onChange}
        />
      ) : field.kind === 'select' ? (
        <SearchCombobox
          id={id}
          aria-required={field.required}
          label={field.label}
          value={String(value || '')}
          disabled={disabled ?? false}
          options={field.options ?? []}
          onValueChange={onChange}
        />
      ) : field.kind === 'area' ? (
        <Textarea
          id={id}
          value={String(value || '')}
          disabled={disabled ?? false}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          id={id}
          required={field.required}
          value={String(value || '')}
          disabled={disabled ?? false}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </FormField>
  );
}
function Fields({
  fields,
  draft,
  set,
  disabled,
}: {
  fields: Field[];
  draft: Draft;
  set: (key: string, value: string | boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((f) => (
        <FieldControl
          key={f.key}
          field={f}
          value={draft[f.key] ?? ''}
          disabled={(disabled ?? false) || f.disabled === true}
          onChange={(value) => set(f.key, value)}
        />
      ))}
    </div>
  );
}
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-black">{title}</h2>
      {children}
    </section>
  );
}
function Table({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-start text-sm">
        <thead className="bg-muted">
          <tr>
            {headers.map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-3 text-start">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
const cell = 'border-t border-border px-3 py-3';

export function AccountingWorkspace({ pathname }: { pathname: string }) {
  const viewRef = useRef<HTMLDivElement>(null);
  const params = useSearchParams();
  if (
    pathname ===
    '/finance/accounting/general-ledger/base-information/lists/fiscal-years'
  )
    return <AccountingFiscalYearList />;

  return (
    <AccountingOperations
      key={`${pathname}:${params.get('bookId') ?? ''}:${params.get('new') ?? ''}:${params.get('recordId') ?? ''}`}
      exportView={async (format) => {
        if (viewRef.current)
          return await exportAccountingView(viewRef.current, format);
      }}
    >
      <div ref={viewRef}>
        <AccountingWorkspaceContent pathname={pathname} />
      </div>
    </AccountingOperations>
  );
}

function AccountingWorkspaceContent({ pathname }: { pathname: string }) {
  const fiscal = useFinanceFiscalContext();
  const permissions = useAccessPermissions();
  const can = (p: string) => !!permissions?.includes(p);
  const queryClient = useQueryClient();
  const { context: companyContext } = useLegalEntityContext();
  const companyKey = companyContext?.selection ?? 'pending';
  const booksQuery = useQuery({
    queryKey: ['accounting', 'books', companyKey],
    queryFn: accountingApi.books,
  });
  const books = booksQuery.data?.books ?? [],
    branches = booksQuery.data?.branches ?? [];
  const [selectedBookId, setBookId] = useState('');
  const [fiscalTab, setFiscalTab] = useState<'main' | 'notes'>('main');
  const urlParams = useSearchParams(),
    router = useRouter();
  const requestedBookId = urlParams.get('bookId');
  const legacyBook = booksQuery.data?.unassignedBooks?.find(
    (row) => row.id === requestedBookId,
  );
  const bookId =
    legacyBook?.id ??
    accountingBookId(
      books,
      pathname.includes('/documents/') ||
        pathname.includes('/general/base-information/') ||
        pathname.endsWith('/reports/trial-balance')
        ? requestedBookId || fiscal?.data?.bookId || selectedBookId
        : selectedBookId || requestedBookId,
    );
  const snapshotQuery = useQuery({
    queryKey: ['accounting', 'snapshot', bookId, companyKey],
    queryFn: () => accountingApi.snapshot(bookId),
    enabled: !!bookId,
  });
  const fullSnapshot = snapshotQuery.data ?? null;
  // Setup and explicit destination pickers retain the full calendar. Other screens
  // receive the active source year, including their default filter/form values.
  const snapshot =
    fullSnapshot &&
    fiscal?.active &&
    financeRouteNeedsYear(pathname) &&
    !pathname.includes('/year-end/') &&
    !pathname.endsWith('/documents/move')
      ? {
          ...fullSnapshot,
          periods: fullSnapshot.periods.filter(
            (period) => period.id === fiscal.period?.id,
          ),
        }
      : fullSnapshot;
  const loading = booksQuery.isPending || (!!bookId && snapshotQuery.isPending);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<Draft>({
    active: true,
    permanent: true,
    allowsPosting: true,
  });
  const [editing, setEditing] = useState<{
    id: string;
    version: number;
  } | null>(null);
  const [loadedRecord, setLoadedRecord] = useState('');
  const linkedRecordId = urlParams.get('recordId');
  const linkedRecord =
    linkedRecordId && pathname.endsWith('/base-information/fiscal-years')
      ? snapshot?.configurations.find(
          (record) =>
            record.id === linkedRecordId && record.kind === 'fiscal-years',
        )
      : undefined;
  if (linkedRecord && loadedRecord !== linkedRecord.id) {
    const values: Draft = {};
    for (const [key, value] of Object.entries({
      ...linkedRecord,
      ...linkedRecord.attributes,
    }))
      if (typeof value === 'string' || typeof value === 'boolean')
        values[key] = value;
    setLoadedRecord(linkedRecord.id);
    setDraft(values);
    setEditing({ id: linkedRecord.id, version: linkedRecord.version });
  }
  const pending = useRef<{ signature: string; key: string } | null>(null);
  const section = pathname.replace(/^\/finance\/accounting\/?/, '');
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['accounting'] }),
      queryClient.invalidateQueries({ queryKey: ['finance-fiscal-context'] }),
      queryClient.invalidateQueries({
        queryKey: ['accounting-taxpayer-drafts', bookId],
      }),
    ]);
  };

  const set = (key: string, value: string | boolean) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const run = async <T,>(
    action: string,
    payload: Record<string, unknown>,
    version?: number,
  ): Promise<T | undefined> => {
    setBusy(true);
    setError('');
    setNotice('');
    const batchTitle = dailyBatchTitle(action);
    const signature = JSON.stringify({ bookId, action, payload, version });
    if (pending.current?.signature !== signature)
      pending.current = { signature, key: crypto.randomUUID() };
    try {
      const result = await accountingApi.command<T>(bookId, action, {
        key: pending.current.key,
        payload,
        ...(version !== undefined ? { expectedVersion: version } : {}),
      });
      pending.current = null;
      if (batchTitle) {
        const outcome = dailyBatchResult(batchTitle, result);
        showToast(outcome);
        // DailyPostingPanel owns the inline status, including blocked and partial batches.
      } else {
        setNotice(
          action.endsWith('-preview')
            ? 'پیش‌نمایش آماده شد.'
            : 'عملیات ثبت شد.',
        );
      }
      // A failure to refresh after a confirmed write must not invite a second write.
      await refresh().catch(() => {
        setError(
          'فهرست به‌روز نشد. برای دیدن آخرین تغییرات، صفحه را تازه کنید.',
        );
      });
      return result;
    } catch (e) {
      if (batchTitle) showActionFailure(batchTitle, e);
      setError(e instanceof Error ? e.message : 'ثبت ناموفق بود.');
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  const home =
    pathname === '/finance' ||
    section === '' ||
    section === 'general-ledger' ||
    (!sections.some(([route]) => section === route) &&
      [
        'general/base-information',
        'general-ledger/base-information',
        'general-ledger/accounts',
        'general-ledger/documents',
        'general-ledger/year-end',
        'general-ledger/reports',
        'receipts-payments',
        'receipts-payments/base-information',
        'taxpayer-system',
        'taxpayer-system/lists',
        'tax-accounting',
        'tax-accounting/base-information',
        'tax-accounting/vat',
      ].includes(section));
  const title = sections.find(([r]) => r === section)?.[1] ?? 'حسابداری';
  const fields: Field[] = [
    { key: 'code', label: 'کد' },
    { key: 'title', label: 'عنوان' },
    { key: 'titleEn', label: 'عنوان به زبان دوم' },
    { key: 'description', label: 'توضیحات', kind: 'area' },
    { key: 'active', label: 'فعال', kind: 'check' },
  ];
  const options = (rows: { id: string; title: string; code?: string }[]) =>
    rows.map((r) => ({
      value: r.id,
      label: `${r.code ? `${r.code} — ` : ''}${r.title}`,
    }));
  const treasury = treasuryDefinitions.find(
    (d) => 'receipts-payments/' + d.path === section,
  );
  let content: ReactNode = null;
  const generalPage = section.startsWith(generalBasePrefix)
    ? section.slice(generalBasePrefix.length)
    : '';
  const generalKind = generalPage.replace(/^lists\//, '');
  if (generalPage === 'currency' || generalPage === 'lists/currencies')
    content = <GeneralCurrencyPage list={generalPage.startsWith('lists/')} />;
  else if (generalPage === 'geography')
    content = <MasterDataGeographyWorkspace regionsOnly />;
  else if (generalPage && sections.some(([r]) => r === section)) {
    if (!snapshot)
      content = (
        <p role="status">
          برای نمایش این بخش یک دفتر مالی در شرکت فعال لازم است.
        </p>
      );
    else if (isGeneralBaseKind(generalKind))
      content = (
        <GeneralDefinitions
          key={snapshot.book.id + section}
          kind={generalKind}
          book={snapshot}
          list={generalPage.startsWith('lists/')}
          run={run}
          canSave={can('finance.account.manage')}
        />
      );
    else if (generalPage === 'exchange-rates')
      content = (
        <GeneralRates key={snapshot.book.id} book={snapshot} run={run} />
      );
    else if (generalKind === 'numbering')
      content = (
        <GeneralNumbering
          key={snapshot.book.id + section}
          book={snapshot}
          list={generalPage.startsWith('lists/')}
        />
      );
    else
      content = (
        <GeneralParties
          key={snapshot.book.id + section}
          book={snapshot}
          mode={generalPage}
        />
      );
  } else if (!home && !sections.some(([route]) => route === section))
    content = <AccountingUnknownRoute route={section} />;
  else if (
    treasury &&
    (snapshot || ['banks', 'bank-branches'].includes(treasury.kind))
  )
    content = (
      <TreasuryDefinitionWorkspace
        key={bookId + section}
        definition={treasury}
        book={snapshot}
        run={run}
        busy={busy}
      />
    );
  else if (
    snapshot &&
    section === 'tax-accounting/vat/quarterly-sales-report'
  ) {
    const period = fiscal?.period ?? snapshot.periods[0];
    content = period ? (
      <SeasonalReportWorkspace
        key={bookId + period.id}
        bookId={bookId}
        period={period}
        canManage={can('finance.account.manage')}
        canFinalize={can('finance.export')}
      />
    ) : (
      <p>دوره مالی گزارش را انتخاب کنید.</p>
    );
  } else if (booksQuery.isPending || (!!bookId && snapshotQuery.isPending))
    content = <p role="status">در حال دریافت دفترهای حسابداری…</p>;
  else if (booksQuery.isError || snapshotQuery.isError)
    content = (
      <p role="alert">دریافت اطلاعات حسابداری ناموفق بود. صفحه را تازه کنید.</p>
    );
  else if (!books.length && section === 'general-ledger/accounts/detail-types')
    content = (
      <AccountingDetailEditor
        key="no-book-detail-type"
        book={null}
        kind="detail-types"
        run={run}
        busy={busy}
      />
    );
  else if (!books.length && section === 'general-ledger/accounts/chart')
    content = (
      <AccountingChartEditor key="no-book" book={null} run={run} busy={busy} />
    );
  else if (section === 'general-ledger/base-information/lists/ledgers')
    content = (
      <AccountingBaseList
        kind="ledgers"
        snapshot={snapshot}
        books={books}
        busy={busy || loading}
        refresh={refresh}
        run={run}
      />
    );
  else if (
    !books.length ||
    section === 'general-ledger/base-information/ledgers'
  )
    content = (
      <AccountingLedgerEditor
        key={`${bookId || 'new-ledger'}:${urlParams.get('new') ?? ''}`}
        startNew={urlParams.get('new') === '1'}
        snapshot={snapshot}
        branches={branches}
        company={booksQuery.data?.company}
        busy={busy}
        run={run}
        refresh={refresh}
        onCreated={async (book, after) => {
          setBookId(book.id);
          const params = new URLSearchParams(urlParams.toString());
          params.set('bookId', book.id);
          if (after === 'new') params.set('new', '1');
          else params.delete('new');
          if (after === 'close')
            router.push(
              `/finance/accounting/general-ledger/base-information/lists/ledgers?bookId=${book.id}`,
            );
          else router.replace(`${pathname}?${params}`, { scroll: false });
          await refresh();
        }}
      />
    );
  else if (
    snapshot &&
    section === 'general-ledger/reports/legal-reports/standards'
  )
    content = (
      <AccountingCodingStandard
        key={`${bookId}:${urlParams.get('recordId') ?? ''}`}
        book={snapshot}
        initialRecord={snapshot.configurations.find(
          (row) =>
            row.kind === 'coding-standards' &&
            row.id === urlParams.get('recordId'),
        )}
        run={run}
        busy={busy}
        refresh={refresh}
      />
    );
  else if (
    snapshot &&
    section === 'general-ledger/reports/legal-reports/mappings'
  )
    content = (
      <AccountingStandardMapping
        key={bookId}
        book={snapshot}
        run={run}
        busy={busy}
      />
    );
  else if (
    snapshot &&
    section === 'general-ledger/reports/legal-reports/report'
  )
    content = <AccountingStandardReport key={bookId} book={snapshot} />;
  else if (snapshot && section === 'dashboard')
    content = <AccountingDashboard key={bookId} book={snapshot} />;
  else if (snapshot && section === 'taxpayer-system/settings')
    content = (
      <>
        <AccountingTaxpayerWorkspace
          key={`${bookId}:secure-settings`}
          book={snapshot}
          route={section}
        />
        <details className="mt-5 rounded-xl border p-4">
          <summary className="cursor-pointer font-bold">
            درخواست‌های اتصال موجود
          </summary>
          <AccountingAdvancedWorkspace
            key={`${bookId}:legacy-settings`}
            book={snapshot}
            section={section}
            run={run}
            busy={busy}
          />
        </details>
      </>
    );
  else if (snapshot && accountingCompletionRoute(section))
    content = (
      <AccountingCompletionWorkspace
        canManage={can('finance.account.manage')}
        key={bookId + section}
        book={snapshot}
        route={section}
      />
    );
  else if (snapshot && internalAccountingReportKind(section))
    content = (
      <AccountingInternalReport
        key={`${bookId}:${section}`}
        book={snapshot}
        kind={internalAccountingReportKind(section)!}
      />
    );
  else if (
    snapshot &&
    section === 'general-ledger/reports/debit-credit-notices'
  )
    content = <AccountingStatementList key={bookId} book={snapshot} />;
  else if (snapshot && section === 'receipts-payments/reports')
    content = (
      <AccountingSourceWorkspace book={snapshot} run={run} busy={busy} />
    );
  else if (snapshot && section === 'general-ledger/documents/numbering')
    content = (
      <AccountingDocumentNumbering book={snapshot} run={run} busy={busy} />
    );
  else if (
    snapshot &&
    section === 'general-ledger/documents/subledger-transfer'
  )
    content = (
      <AccountingDocumentTransfer
        book={snapshot}
        run={run}
        busy={busy}
        canCreate={can('finance.journal.create')}
        canExport={can('finance.export')}
      />
    );
  else if (snapshot && section === 'general-ledger/documents/revaluation')
    content = (
      <AccountingDocumentRevaluation
        book={snapshot}
        run={run}
        busy={busy}
        canCreate={can('finance.journal.create')}
        canExport={can('finance.export')}
      />
    );
  else if (snapshot && section === 'general-ledger/documents/automatic-runs')
    content = (
      <AccountingDocumentAutomatic
        book={snapshot}
        run={run}
        busy={busy}
        canCreate={can('finance.journal.create')}
      />
    );
  else if (snapshot && section === 'general-ledger/documents/lists/gl-vouchers')
    content = (
      <AccountingDocumentGeneralList
        book={snapshot}
        run={run}
        busy={busy}
        canPost={can('finance.journal.post')}
        canExport={can('finance.export')}
      />
    );
  else if (snapshot && section === 'general-ledger/documents/issue-gl-voucher')
    content = (
      <AccountingDocumentGeneral
        book={snapshot}
        run={run}
        busy={busy}
        canPost={can('finance.journal.post')}
      />
    );
  else if (snapshot && section === 'general-ledger/documents/posting')
    content = (
      <AccountingDocumentPosting
        book={snapshot}
        run={run}
        busy={busy}
        canPost={can('finance.journal.post')}
      />
    );
  else if (
    snapshot &&
    section === 'general-ledger/documents/opening-deployment'
  )
    content = (
      <JournalWorkspace
        key={bookId + section + (fiscal?.period?.id ?? '')}
        book={snapshot}
        mode="edit"
        manualEntry
        busy={busy}
        run={run}
        can={can}
      />
    );
  else if (
    snapshot &&
    [
      'general-ledger/documents/automatic-templates',
      'general-ledger/documents/revaluation-templates',
      'general-ledger/documents/lists/automatic-templates',
      'general-ledger/documents/lists/revaluation-templates',
    ].includes(section)
  )
    content = (
      <AccountingDocumentTemplate
        key={bookId + section + (urlParams.get('id') ?? '')}
        book={snapshot}
        run={run}
        busy={busy}
        kind={
          section.includes('automatic-templates') ? 'AUTOMATIC' : 'REVALUATION'
        }
        listOnly={section.includes('/lists/')}
      />
    );
  else if (snapshot && section.endsWith('/allocation-templates'))
    content = (
      <AccountingAutomationWorkspace
        book={snapshot}
        run={run}
        busy={busy}
        mode="templates"
      />
    );
  else if (
    snapshot &&
    ['detail-types', 'details', 'detail-type-converters'].some(
      (kind) => section === `general-ledger/accounts/lists/${kind}`,
    )
  )
    content = (
      <AccountingAccountsList
        key={bookId + section}
        book={snapshot}
        kind={section.split('/').at(-1) as AccountsListKind}
      />
    );
  else if (
    snapshot &&
    [
      'general-ledger/accounts/detail-types',
      'general-ledger/accounts/details',
    ].includes(section)
  )
    content = (
      <AccountingDetailEditor
        key={bookId + section + (urlParams.get('id') ?? '')}
        book={snapshot}
        kind={section.endsWith('/details') ? 'details' : 'detail-types'}
        run={run}
        busy={busy}
      />
    );
  else if (
    snapshot &&
    section === 'general-ledger/accounts/detail-type-converter'
  )
    content = (
      <AccountingDetailConversion
        key={bookId + (urlParams.get('id') ?? '')}
        book={snapshot}
        run={run}
        busy={busy}
      />
    );
  else if (snapshot && section.endsWith('/mappings'))
    content = (
      <AccountingSubsidiaryMapping
        key={bookId}
        book={snapshot}
        run={run}
        busy={busy}
      />
    );
  else if (snapshot && section === 'general-ledger/accounts/chart')
    content = (
      <AccountingChartEditor
        key={bookId}
        book={snapshot}
        run={run}
        busy={busy}
      />
    );
  else if (
    snapshot &&
    [
      'general-ledger/accounts/account-groups',
      'general-ledger/accounts/detail-groups',
    ].includes(section)
  )
    content = (
      <AccountingAccountGroups
        key={bookId + section}
        book={snapshot}
        run={run}
        busy={busy}
        kind={section.endsWith('/detail-groups') ? 'detail' : 'account'}
      />
    );
  else if (
    snapshot &&
    accountingParityByRoute.get(section)?.implementation === 'template-list'
  ) {
    const templateKind = section.includes('revaluation')
      ? 'REVALUATION'
      : section.includes('closing')
        ? 'CLOSING'
        : 'AUTOMATIC';
    const legacyTemplate = snapshot.templates.find(
      (template) =>
        template.id === urlParams.get('legacyTemplateId') &&
        template.kind === templateKind &&
        !template.attributes?.sourceForm,
    );
    content =
      templateKind === 'CLOSING' && !legacyTemplate ? (
        <AccountingDocumentTemplate
          key={bookId + section}
          book={snapshot}
          run={run}
          busy={busy}
          kind="CLOSING"
          listOnly={section.includes('/lists/')}
        />
      ) : (
        <AccountingTemplateEditor
          key={legacyTemplate?.id ?? section}
          book={snapshot}
          run={run}
          busy={busy}
          kind={templateKind}
          {...(legacyTemplate ? { initialTemplate: legacyTemplate } : {})}
          readOnly={section.includes('/lists/')}
        />
      );
  } else if (
    snapshot &&
    accountingParityByRoute.get(section)?.implementation === 'move-drafts'
  ) {
    content = (
      <AccountingDocumentReorder book={snapshot} run={run} busy={busy} />
    );
  } else if (
    snapshot &&
    (section === 'general-ledger/reports/legal-reports/lists/standards' ||
      section === 'general-ledger/base-information/lists/ledgers' ||
      section === 'general-ledger/base-information/lists/voucher-types')
  ) {
    const kind = section.endsWith('/lists/standards')
      ? 'coding-standards'
      : section.endsWith('/lists/ledgers')
        ? 'ledgers'
        : 'voucher-types';
    content = (
      <AccountingBaseList
        key={`${bookId}:${kind}`}
        kind={kind}
        snapshot={snapshot}
        books={books}
        busy={busy || loading}
        refresh={refresh}
        run={run}
      />
    );
  } else if (home) content = null;
  else if (
    snapshot &&
    (section.endsWith('/documents/list') ||
      section === 'general-ledger/reports/journal-browser' ||
      section === 'general-ledger/documents/lists/journals' ||
      section === 'general-ledger/documents/lists/revaluations' ||
      section.endsWith('/documents/review') ||
      section.endsWith('/documents/deleted'))
  )
    content = (
      <AccountingDocumentList
        key={bookId + section + (fiscal?.period?.id ?? '')}
        book={snapshot}
        branch={branches.find((b) => b.id === snapshot.book.branchId)?.name}
        mode={
          section.endsWith('/review')
            ? 'review'
            : section.endsWith('/lists/revaluations')
              ? 'revaluation'
              : section.endsWith('/deleted')
                ? 'deleted'
                : 'list'
        }
        busy={busy}
        run={run}
        can={can}
      />
    );
  else if (
    snapshot &&
    (section.includes('/documents/journals') ||
      section.includes('/documents/list') ||
      accountingParityByRoute.get(section)?.implementation === 'journal-list' ||
      section.endsWith('/documents/review') ||
      section.endsWith('/documents/posting') ||
      section.endsWith('/documents/deleted'))
  )
    content = (
      <JournalWorkspace
        key={bookId + section + (fiscal?.period?.id ?? '')}
        book={snapshot}
        mode={
          section.endsWith('/journals')
            ? 'edit'
            : section.endsWith('/review')
              ? 'review'
              : section.endsWith('/posting')
                ? 'posting'
                : section.endsWith('/deleted')
                  ? 'deleted'
                  : 'list'
        }
        busy={busy}
        run={run}
        can={can}
      />
    );
  else if (
    snapshot &&
    (section.endsWith('/revaluation') ||
      section.endsWith('/transfer-batches') ||
      section === 'taxpayer-system/settings')
  )
    content = (
      <AccountingAdvancedWorkspace
        key={bookId + section}
        book={snapshot}
        section={section}
        run={run}
        busy={busy}
      />
    );
  else if (snapshot && section.endsWith('/catalog'))
    content = (
      <Panel title="فهرست گزارش‌ها">
        <div className="grid gap-3 sm:grid-cols-2">
          {sections
            .filter(
              ([route]) =>
                route.startsWith('general-ledger/reports/') &&
                !route.endsWith('/catalog'),
            )
            .map(([route, label]) => (
              <Link
                key={route}
                className="rounded-xl border p-4 text-primary"
                href={`/finance/accounting/${route}?bookId=${bookId}`}
              >
                {label}
              </Link>
            ))}
        </div>
        <p>
          گزارش‌های عملیاتی بر مبنای اسناد قطعی هستند. صورت‌های قانونی به قالب
          مصوب مرجع بیرونی نیاز دارند.
        </p>
      </Panel>
    );
  else if (
    snapshot &&
    accountingParityByRoute.get(section)?.implementation === 'analytical-report'
  )
    content = (
      <AccountingAnalyticalReport
        book={snapshot}
        kind={
          section.endsWith('/dormant-accounts')
            ? 'dormant'
            : section.endsWith('/nature-conflict-period')
              ? 'nature-conflict-period'
              : section.endsWith('/nature-conflict-range')
                ? 'nature-conflict-running'
                : 'comparative'
        }
      />
    );
  else if (snapshot && section === 'general-ledger/reports/account-browser')
    content = (
      <AccountingAccountBrowser
        key={bookId + (fiscal?.period?.id ?? '') + urlParams.toString()}
        detailRange={
          urlParams.get('view') === 'details'
            ? {
                periodId: urlParams.get('periodId') ?? '',
                from: urlParams.get('from') ?? '',
                to: urlParams.get('to') ?? '',
              }
            : undefined
        }
        book={snapshot}
      />
    );
  else if (snapshot && section === 'general-ledger/reports/trial-balance')
    content = (
      <AccountingReportWorkspace
        key={bookId + (fiscal?.period?.id ?? '')}
        book={snapshot}
      />
    );
  else if (
    snapshot &&
    [
      'general-ledger/year-end/closing',
      'general-ledger/year-end/opening',
      'general-ledger/year-end/final',
      'general-ledger/year-end/nature-adjustment',
    ].includes(section)
  )
    content = (
      <AccountingYearEndWorkspace
        book={snapshot}
        periodId={fiscal?.period?.id ?? snapshot.periods[0]?.id}
        run={run}
        busy={busy}
        mode={
          section.endsWith('/opening')
            ? 'opening'
            : section.endsWith('/final')
              ? 'final'
              : section.endsWith('/nature-adjustment')
                ? 'nature-adjustment'
                : 'closing'
        }
      />
    );
  else if (snapshot) {
    const chart = false,
      details = section.endsWith('/details');
    const kind = section.endsWith('fiscal-years')
      ? 'fiscal-years'
      : section.endsWith('voucher-types')
        ? 'voucher-types'
        : section.endsWith('detail-types')
          ? 'detail-types'
          : section.endsWith('mappings')
            ? 'account-mappings'
            : section.endsWith('automatic-templates')
              ? 'allocation-templates'
              : null;
    if (kind || chart || details) {
      const listOnly =
        accountingParityByRoute.get(section)?.implementation ===
        'configuration-list';
      const rows = chart
        ? snapshot.accounts
        : details
          ? snapshot.details
          : snapshot.configurations.filter((c) => c.kind === kind);
      const recordFields =
        kind === 'fiscal-years' ||
        kind === 'voucher-types' ||
        kind === 'detail-types'
          ? fields.filter(
              (field) =>
                field.key !== 'code' &&
                field.key !== 'active' &&
                (kind === 'fiscal-years' || field.key !== 'description'),
            )
          : fields.filter((field) => field.key !== 'description');
      const attrFields: Field[] =
        kind === 'fiscal-years'
          ? []
          : chart
            ? [
                {
                  key: 'natureControl',
                  label: 'کنترل ماهیت',
                  kind: 'select',
                  options: [
                    { value: 'NONE', label: 'بدون کنترل' },
                    { value: 'WARN', label: 'هشدار' },
                    { value: 'BLOCK', label: 'منع ثبت' },
                  ],
                },
                { key: 'traceable', label: 'دارای پیگیری', kind: 'check' },
                { key: 'multiCurrency', label: 'ارزی', kind: 'check' },
                { key: 'revaluable', label: 'تسعیرپذیر', kind: 'check' },
                {
                  key: 'zeroBalanceAtClose',
                  label: 'مانده صفر در پایان دوره',
                  kind: 'check',
                },
                ...[4, 5, 6].flatMap((n) => [
                  {
                    key: `detail${n}Required`,
                    label: `تفصیلی سطح ${n} اجباری`,
                    kind: 'check' as const,
                  },
                  {
                    key: `detail${n}TypeId`,
                    label: `نوع تفصیلی سطح ${n}`,
                    kind: 'select' as const,
                    options: options(
                      snapshot.configurations.filter(
                        (c) => c.kind === 'detail-types' && !c.testFixture,
                      ),
                    ),
                  },
                ]),
              ]
            : kind === 'detail-types'
              ? [
                  { key: 'defaultFirstCode', label: 'اولین کد پیش‌فرض' },
                  {
                    key: 'parentTypeId',
                    label: 'نوع تفصیلی پدر',
                    kind: 'select',
                    options: options(
                      snapshot.configurations.filter(
                        (c) => c.kind === 'detail-types' && !c.testFixture,
                      ),
                    ),
                  },
                  {
                    key: 'classificationNumberLength',
                    label: 'طول شماره طبقه‌بندی',
                  },
                  {
                    key: 'enforceParent',
                    label: 'کنترل والد',
                    kind: 'check',
                  },
                ]
              : details
                ? [
                    { key: 'classificationNumber', label: 'شماره طبقه‌بندی' },
                    { key: 'ownerReference', label: 'مرجع مشتری یا سازمان' },
                  ]
                : [];
      const specific: Field[] = chart
        ? [
            {
              key: 'level',
              label: 'سطح حساب',
              kind: 'select',
              options: [
                { value: 'GROUP', label: 'گروه' },
                { value: 'GENERAL', label: 'کل' },
                { value: 'SUBSIDIARY', label: 'معین' },
              ],
            },
            {
              key: 'parentId',
              label: 'حساب والد',
              kind: 'select',
              options: options(
                snapshot.accounts.filter((a) => a.level !== 'SUBSIDIARY'),
              ),
            },
            {
              key: 'nature',
              label: 'ماهیت',
              kind: 'select',
              options: [
                { value: 'DEBIT', label: 'بدهکار' },
                { value: 'CREDIT', label: 'بستانکار' },
              ],
            },
            { key: 'permanent', label: 'دائمی', kind: 'check' },
          ]
        : details
          ? [
              {
                key: 'typeId',
                label: 'نوع تفصیلی',
                kind: 'select',
                options: options(
                  snapshot.configurations.filter(
                    (c) => c.kind === 'detail-types' && !c.testFixture,
                  ),
                ),
              },
              {
                key: 'parentId',
                label: 'تفصیلی پدر',
                kind: 'select',
                options: options(snapshot.details),
              },
              { key: 'currency', label: 'ارز پیش‌فرض' },
            ]
          : [];
      const listRoute =
        accountingParityDefinitions.find(
          (definition) =>
            definition.implementation === 'configuration-list' &&
            definition.route.replace('/lists/', '/') === section,
        )?.route ?? 'general-ledger/accounts';
      const save = (after: 'stay' | 'new' | 'close' = 'stay') => {
        // Hidden legacy settings must survive ordinary edits unchanged.
        const attrs: AccountingAttributes = {
          ...(editing
            ? rows.find((row) => row.id === editing.id)?.attributes
            : {}),
        };
        if (kind === 'fiscal-years' && draft.notes !== undefined)
          attrs.notes = draft.notes;
        for (const f of attrFields) {
          const value = draft[f.key];
          if (value !== undefined) attrs[f.key] = value;
        }
        return run(
          chart
            ? 'save-account'
            : details
              ? 'save-detail'
              : 'save-configuration',
          {
            ...draft,
            kind,
            attributes: attrs,
            ...(editing ? { id: editing.id } : {}),
          },
          editing?.version,
        ).then((result) => {
          if (result) {
            if (after === 'stay') {
              const saved = result as { id: string; version: number };
              setEditing({ id: saved.id, version: saved.version });
            } else {
              setDraft({ active: true, permanent: true });
              setEditing(null);
              if (after === 'close' && listRoute)
                router.push(
                  `/finance/accounting/${listRoute}?bookId=${bookId}`,
                );
            }
          }
        });
      };
      content = (
        <Panel title={title}>
          {!listOnly ? (
            <form
              id={'accounting-base-definition'}
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void save('stay');
              }}
            >
              {
                <AccountingDefinitionToolbar
                  busy={busy}
                  canClose={!!listRoute}
                  {...(editing &&
                  (details ||
                    ['fiscal-years', 'voucher-types', 'detail-types'].includes(
                      kind ?? '',
                    ))
                    ? {
                        deleteRecord: (after: 'new' | 'close') => {
                          if (
                            !window.confirm(
                              'رکورد انتخاب‌شده برای همیشه حذف شود؟ رکورد استفاده‌شده حذف نمی‌شود.',
                            )
                          )
                            return;
                          void run(
                            'delete-base-record',
                            {
                              id: editing.id,
                              entity: details ? 'detail' : 'configuration',
                            },
                            editing.version,
                          ).then((result) => {
                            if (!result) return;
                            setEditing(null);
                            setDraft({ active: true, permanent: true });
                            if (after === 'close' && listRoute)
                              router.push(
                                `/finance/accounting/${listRoute}?bookId=${bookId}`,
                              );
                          });
                        },
                      }
                    : {})}
                  save={(after) => {
                    const form = document.getElementById(
                      'accounting-base-definition',
                    ) as HTMLFormElement | null;
                    if (form?.reportValidity()) void save(after);
                  }}
                  reset={() => {
                    setEditing(null);
                    setDraft({ active: true, permanent: true });
                  }}
                  refresh={() => void refresh()}
                  close={() => {
                    if (listRoute)
                      router.push(
                        `/finance/accounting/${listRoute}?bookId=${bookId}`,
                      );
                  }}
                />
              }
              {kind === 'fiscal-years' ? (
                <>
                  <div
                    role="tablist"
                    aria-label="دوره مالی"
                    className="flex border-b"
                  >
                    {(['main', 'notes'] as const).map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="tab"
                        aria-selected={fiscalTab === value}
                        className={`px-4 py-2 text-xs ${fiscalTab === value ? 'border-b-2 border-primary text-primary' : ''}`}
                        onClick={() => setFiscalTab(value)}
                      >
                        {value === 'main' ? 'اطلاعات اصلی' : 'یادداشت'}
                      </button>
                    ))}
                  </div>
                  <div
                    role="tabpanel"
                    hidden={fiscalTab !== 'main'}
                    className="min-h-32 border bg-muted/20 p-3 [&>div>div:last-child]:sm:col-span-2"
                  >
                    {editing && (
                      <div className="mb-3">
                        <AccountingFiscalDefault
                          book={snapshot}
                          yearId={editing.id}
                          busy={busy}
                          run={run}
                        />
                      </div>
                    )}
                    <Fields
                      fields={recordFields.map((field) =>
                        field.key === 'description'
                          ? { ...field, kind: 'area' as const }
                          : { ...field, required: field.key === 'title' },
                      )}
                      draft={draft}
                      set={set}
                    />
                  </div>
                  <div role="tabpanel" hidden={fiscalTab !== 'notes'}>
                    <AccountingSetupNotes
                      requireDate={false}
                      notes={parseSetupNotes(draft.notes)}
                      onChange={(notes) => set('notes', JSON.stringify(notes))}
                      book={snapshot}
                      {...(editing
                        ? {
                            record: {
                              id: editing.id,
                              entityType: 'AccountingConfiguration',
                              title: String(draft.title ?? ''),
                            },
                          }
                        : {})}
                    />
                  </div>
                </>
              ) : (
                <>
                  <Fields
                    fields={[...recordFields, ...specific]}
                    draft={draft}
                    set={set}
                  />
                  <details className="rounded-xl border p-4">
                    <summary className="cursor-pointer font-bold">
                      یادداشت‌ها
                    </summary>
                    <div className="pt-4">
                      <FieldControl
                        field={{
                          key: 'description',
                          label: 'یادداشت',
                          kind: 'area',
                        }}
                        value={draft.description ?? ''}
                        onChange={(value) => set('description', value)}
                      />
                    </div>
                  </details>
                </>
              )}
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">
              این مسیر فهرست مستقل منبع است؛ برای ثبت یا تغییر، فرم تعریف همان
              قلم را باز کنید.
            </p>
          )}
          {kind !== 'fiscal-years' && (
            <Table headers={['کد', 'عنوان', 'وضعیت', 'عملیات']}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={cell}>{r.code}</td>
                  <td className={cell}>{r.title}</td>
                  <td className={cell}>{r.active ? 'فعال' : 'غیرفعال'}</td>
                  <td className={cell}>
                    {listOnly ? (
                      <Link
                        className="inline-flex min-h-9 items-center rounded-lg border px-3 text-sm font-bold text-primary"
                        href={`/finance/accounting/${section.replace('/lists/', '/')}?bookId=${bookId}`}
                      >
                        بازکردن فرم
                      </Link>
                    ) : (
                      <Button
                        permission="finance.account.manage"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const base: Draft = {};
                          for (const [k, value] of Object.entries(r))
                            if (
                              typeof value === 'string' ||
                              typeof value === 'boolean'
                            )
                              base[k] = value;
                          for (const [k, value] of Object.entries(r.attributes))
                            if (
                              typeof value === 'string' ||
                              typeof value === 'boolean'
                            )
                              base[k] = value;
                          setDraft(base);
                          setEditing({ id: r.id, version: r.version });
                        }}
                      >
                        ویرایش
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      );
    } else {
      const definition = accountingParityByRoute.get(section);
      content = definition ? (
        <AccountingParityWorkspace definition={definition} />
      ) : (
        <AccountingUnknownRoute route={section} />
      );
    }
  }
  return (
    <div className="space-y-5">
      <div
        className={
          section === 'general-ledger/base-information/ledgers'
            ? 'hidden'
            : 'flex flex-wrap items-end gap-3'
        }
      >
        {!section.startsWith('general-ledger/base-information/lists/') &&
          section !== 'general-ledger/base-information/fiscal-years' && (
            <Button
              variant="outline"
              onClick={() => void refresh()}
              disabled={loading || busy}
            >
              به‌روزرسانی
            </Button>
          )}
      </div>
      {error || booksQuery.error || snapshotQuery.error ? (
        <div
          role="alert"
          className="rounded-xl bg-destructive/10 p-4 text-destructive"
        >
          {error}
        </div>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-xl bg-emerald-500/10 p-3 text-emerald-700"
        >
          {notice}
        </p>
      ) : null}
      {loading && !snapshot ? <p role="status">در حال بارگذاری…</p> : content}
    </div>
  );
}

type Run = <T = unknown>(
  action: string,
  payload: Record<string, unknown>,
  version?: number,
) => Promise<T | undefined>;
type JournalMode = 'edit' | 'list' | 'review' | 'posting' | 'deleted';
function JournalWorkspace(
  props: Omit<Parameters<typeof JournalEditorWorkspace>[0], 'initialJournal'>,
) {
  const params = useSearchParams();
  const copyFrom = params.get('copyFrom') ?? '';
  const linkedId = params.get('journalId') || copyFrom;
  const linked = useQuery({
    queryKey: [
      'accounting',
      'linked-journal',
      props.book.book.id,
      props.book.periods.map((p) => p.id),
      linkedId,
    ],
    queryFn: () => accountingApi.journals(props.book.book.id, { id: linkedId }),
    enabled: props.mode === 'edit' && Boolean(linkedId),
  });
  if (props.mode === 'edit' && linkedId) {
    if (linked.isPending)
      return (
        <Panel title="سند حسابداری">
          <p role="status">در حال خواندن سند…</p>
        </Panel>
      );
    if (linked.error)
      return (
        <Panel title="سند حسابداری">
          <p role="alert">{linked.error.message}</p>
        </Panel>
      );
    const record = linked.data?.items[0];
    if (!record)
      return (
        <Panel title="سند حسابداری">
          <p role="alert">سند در این دفتر در دسترس نیست.</p>
        </Panel>
      );
    return (
      <JournalEditorWorkspace
        key={`${record.id}:${record.version}:${copyFrom}:${params.get('lineId') ?? ''}:${params.get('contractNumber') ?? ''}`}
        {...props}
        {...(copyFrom && !params.get('journalId')
          ? { copySource: record }
          : { initialJournal: record })}
      />
    );
  }
  return <JournalEditorWorkspace {...props} />;
}
const journalHeader = (journal: AccountingJournalV1): Draft => ({
  periodId: journal.periodId ?? '',
  typeId: journal.typeId ?? '',
  documentDate: journal.documentDate ?? '',
  description: journal.description,
  reference: journal.reference ?? '',
  auxiliaryNumber: String(journal.attributes.auxiliaryNumber ?? ''),
  descriptionEn: String(journal.attributes.descriptionEn ?? ''),
});
function JournalEditorWorkspace({
  book,
  mode,
  busy,
  run,
  can,
  initialJournal,
  copySource,
  manualEntry = false,
}: {
  book: AccountingSnapshotV1;
  mode: JournalMode;
  busy: boolean;
  run: Run;
  can: (p: string) => boolean;
  initialJournal?: AccountingJournalV1;
  copySource?: AccountingJournalV1;
  manualEntry?: boolean;
}) {
  const router = useRouter();
  const editorPath = usePathname();
  const fiscalContext = useFinanceFiscalContext();
  const actorId = useAccessActor()?.userId;
  const currentMaker = useSyncExternalStore(
    subscribeHeaderSession,
    () =>
      actorId ? (readHeaderSession(undefined, actorId)?.displayName ?? '') : '',
    () => '',
  );
  const clearEditor = () => {
    setJournal(null);
    setHead(defaultHead());
    setLines([]);
    setShowCurrencyFields(undefined);
    setNotes([]);
    setTab('main');
  };
  const fresh = () => {
    clearEditor();
    if (initialJournal || copySource || linkedId)
      router.replace(
        editorPath + '?' + new URLSearchParams({ bookId: book.book.id }),
        { scroll: false },
      );
  };
  const closeEditor = () =>
    router.push(
      `/finance/accounting/general-ledger/documents/list?bookId=${book.book.id}`,
    );
  const defaultHead = (): Draft => {
    const today = new Date();
    const primary = defaultVoucherType(book);
    return {
      documentDate: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
      typeId: primary?.id ?? '',
    };
  };
  const [journal, setJournal] = useState<AccountingJournalV1 | null>(
      initialJournal ?? null,
    ),
    [head, setHead] = useState<Draft>(() =>
      initialJournal
        ? journalHeader(initialJournal)
        : copySource
          ? {
              ...defaultHead(),
              typeId: copySource.typeId ?? '',
              description: copySource.description,
              descriptionEn: String(copySource.attributes.descriptionEn ?? ''),
            }
          : defaultHead(),
    ),
    [reverseHead, setReverseHead] = useState<Draft>({}),
    [lines, setLines] = useState<AccountingLineV1[]>(
      initialJournal?.lines ??
        (copySource ? copiedVoucherLines(copySource.lines) : []),
    );
  const [notes, setNotes] = useState<SetupNote[]>(
    parseSetupNotes(initialJournal?.attributes.notes),
  );
  const [openVisible, setOpenVisible] = useState(false);
  const [tab, setTab] = useState<
    'main' | 'notes' | 'history' | 'conversations' | 'processes'
  >('main');
  const [printOpen, setPrintOpen] = useState(false);
  const [showCurrencyFields, setShowCurrencyFields] = useState<boolean>();
  const [selectedFxLine, setSelectedFxLine] = useState(-1);
  const selectedLine = lines[selectedFxLine];
  const supportsCurrency = selectedLine
    ? !!selectedLine.currency ||
      book.accounts.some(
        (account) =>
          account.id === selectedLine.accountId &&
          account.attributes.multiCurrency === true,
      )
    : lines.some((line) => !!line.currency);
  const currencyVisible =
    (showCurrencyFields ?? lines.some((line) => !!line.currency)) &&
    lines.some(
      (line) =>
        !!line.currency ||
        book.accounts.some(
          (account) =>
            account.id === line.accountId &&
            account.attributes.multiCurrency === true,
        ),
    );
  const toggleCurrency = () => {
    if (supportsCurrency) setShowCurrencyFields(!currencyVisible);
  };
  const journalParams = useSearchParams();
  const linkedId = journalParams.get('journalId') ?? '';
  const fixedStatus =
    mode === 'review'
      ? 'PENDING_APPROVAL'
      : mode === 'posting'
        ? 'APPROVED'
        : mode === 'deleted'
          ? 'CANCELLED'
          : '';
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(''),
    [status, setStatus] = useState(fixedStatus);
  const journalQuery = useQuery({
    queryKey: [
      'accounting',
      'journals',
      book.book.id,
      page,
      search,
      status,
      !status,
      linkedId,
    ],
    queryFn: () =>
      accountingApi.journals(book.book.id, {
        page: String(page),
        id: linkedId,
        search,
        status,
        excludeCancelled: status ? '' : 'true',
      }),
  });
  const items = journalQuery.data?.items ?? [],
    total = journalQuery.data?.total ?? 0,
    failure = journalQuery.error?.message ?? '';
  const eventQuery = useQuery({
    queryKey: ['accounting', 'journal-events', book.book.id, journal?.id],
    queryFn: () => accountingApi.journalEvents(book.book.id, journal!.id),
    enabled:
      (mode === 'deleted' || tab === 'history' || tab === 'processes') &&
      Boolean(journal),
  });
  const load = () => journalQuery.refetch();
  const open = (j: AccountingJournalV1) => {
    setJournal(j);
    setHead(journalHeader(j));
    setLines(j.lines);
    setShowCurrencyFields(undefined);
    setNotes(parseSetupNotes(j.attributes.notes));
    setOpenVisible(false);
  };
  const dirty = journal
    ? JSON.stringify(lines) !== JSON.stringify(journal.lines) ||
      JSON.stringify(head) !== JSON.stringify(journalHeader(journal)) ||
      JSON.stringify(notes) !==
        JSON.stringify(parseSetupNotes(journal.attributes.notes))
    : lines.length > 0 ||
      notes.length > 0 ||
      JSON.stringify(head) !== JSON.stringify(defaultHead());
  useEffect(() => {
    if (!dirty) return;
    const before = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const navigate = (event: MouseEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('a[href]') &&
        !window.confirm('تغییرات سند هنوز ذخیره نشده است. خارج می‌شوید؟')
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', before);
    document.addEventListener('click', navigate, true);
    return () => {
      window.removeEventListener('beforeunload', before);
      document.removeEventListener('click', navigate, true);
    };
  }, [dirty]);
  const showSavedJournal = (id: string) => {
    if (id === linkedId) return;
    router.replace(
      manualEntry
        ? `${editorPath}?${new URLSearchParams({ bookId: book.book.id, journalId: id })}`
        : completionJournalHref(book.book.id, id),
      { scroll: false },
    );
  };
  const openFromList = (record: AccountingJournalV1) => {
    open(record);
    showSavedJournal(record.id);
  };
  const readonly =
    !can('finance.journal.create') ||
    (journal !== null &&
      (!['DRAFT', 'MEMORANDUM'].includes(journal.status) ||
        journal.sourceKey?.startsWith('DAILY:') ||
        Boolean(journal.attributes.revaluationSourceChecksum)));
  const action = async (name: string) => {
    if (!journal) return;
    let current = journal;
    if (name === 'submit') {
      const { auxiliaryNumber, descriptionEn, ...header } = head;
      const saved = await run<AccountingJournalV1>(
        'journal-save',
        {
          ...header,
          periodId:
            book.periods.find(
              (period) =>
                period.status === 'OPEN' &&
                String(header.documentDate ?? '') >= period.startDate &&
                String(header.documentDate ?? '') <= period.endDate,
            )?.id ?? header.periodId,
          attributes: { auxiliaryNumber, descriptionEn },
          notes,
          lines: writableJournalLines(lines),
          id: journal.id,
        },
        journal.version,
      );
      if (!saved) return;
      current = saved;
      open(saved);
    }
    const result = await run<AccountingJournalV1>(
      name,
      { id: current.id },
      current.version,
    );
    if (result) {
      open(result);
      await load();
    }
  };
  const save = async (
    after: 'stay' | 'new' | 'close' = 'stay',
    memorandum = false,
  ) => {
    if (busy || readonly || !can('finance.journal.create')) return;
    const { auxiliaryNumber, descriptionEn, ...header } = head;
    const result = await run<AccountingJournalV1>(
      memorandum ? 'journal-memorandum-save' : 'journal-document-save',
      {
        ...header,
        periodId:
          book.periods.find(
            (period) =>
              period.status === 'OPEN' &&
              String(header.documentDate ?? '') >= period.startDate &&
              String(header.documentDate ?? '') <= period.endDate,
          )?.id ?? header.periodId,
        attributes: { auxiliaryNumber, descriptionEn },
        notes,
        lines: writableJournalLines(lines),
        ...(journal ? { id: journal.id } : {}),
      },
      journal?.version,
    );
    if (result) {
      open(result);
      await load();
      if (after === 'new') fresh();
      else if (after === 'close') closeEditor();
      else if (mode === 'edit') showSavedJournal(result.id);
    }
  };
  const headerFields: Field[] = [
    {
      key: 'typeId',
      label: 'نوع سند',
      required: true,
      kind: 'select',
      disabled: journal?.attributes.sourcePage === 'setup-opening',
      options: book.configurations
        .filter(
          (c) =>
            c.kind === 'voucher-types' && (c.active || c.id === head.typeId),
        )
        .map((c) => ({
          value: c.id,
          label:
            String(c.attributes.isDefault) === 'true'
              ? c.title + ' (پیش‌فرض)'
              : c.title,
        })),
    },
    {
      key: 'documentDate',
      label: 'تاریخ سند',
      kind: 'date',
      required: true,
    },
    { key: 'auxiliaryNumber', label: 'شماره فرعی' },
    {
      key: 'description',
      label: 'شرح',
      ...(manualEntry ? {} : { kind: 'area' as const }),
    },
    { key: 'descriptionEn', label: 'شرح به زبان دوم' },
  ];
  return (
    <Panel
      title={
        mode === 'review'
          ? 'بررسی اسناد'
          : mode === 'posting'
            ? 'قطعی کردن اسناد'
            : mode === 'deleted'
              ? 'اسناد حذف‌شده'
              : mode === 'edit'
                ? manualEntry
                  ? 'صدور سند دستی'
                  : 'صدور سند حسابداری'
                : 'فهرست اسناد حسابداری'
      }
    >
      {failure ? (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      ) : null}
      {mode === 'edit' ? (
        <>
          <div
            className={
              manualEntry
                ? 'flex flex-wrap items-center gap-1 border bg-muted/40 p-1'
                : undefined
            }
          >
            <AccountingDocumentImportDialog
              book={book}
              busy={busy}
              run={run}
              canCreate={can('finance.journal.create')}
              onOpen={openFromList}
              typeId={String(head.typeId ?? '')}
            />
            <DocumentIconAction
              label="باز کردن"
              shortcut="Ctrl+L"
              disabled={busy}
              onClick={() => setOpenVisible(true)}
            >
              <FolderOpen className="size-4" />
            </DocumentIconAction>
            {manualEntry && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!supportsCurrency}
                aria-pressed={currencyVisible}
                aria-keyshortcuts="Alt+C"
                onClick={toggleCurrency}
              >
                نمایش فیلدهای ارزی
              </Button>
            )}
          </div>
          <Dialog open={openVisible} onOpenChange={setOpenVisible}>
            <DialogContent className="max-h-[85vh] max-w-6xl overflow-auto">
              <DialogTitle>باز کردن سند حسابداری</DialogTitle>
              <AccountingDocumentList
                book={book}
                busy={busy}
                run={run}
                can={can}
                onOpen={openFromList}
              />
            </DialogContent>
          </Dialog>
        </>
      ) : null}
      {(['close', 'new'] as const).map((after) => (
        <Button
          key={after}
          type="button"
          permission="finance.journal.create"
          disabled={
            busy ||
            !journal ||
            journal.status === 'POSTED' ||
            journal.status === 'CANCELLED'
          }
          onClick={() => {
            if (
              !journal ||
              !window.confirm(
                'سند انتخاب‌شده به فهرست اسناد حذف‌شده منتقل شود؟ امکان بازیابی پیش‌نویس وجود دارد.',
              )
            )
              return;
            void run(
              'cancel',
              { id: journal.id, reason: 'حذف از نوار عملیات حسابداری' },
              journal.version,
            ).then(async (result) => {
              if (!result) return;
              fresh();
              await load();
              if (after === 'close') closeEditor();
            });
          }}
        >
          {after === 'close' ? 'حذف و بستن' : 'حذف و جدید'}
        </Button>
      ))}
      {mode !== 'edit' ? (
        <>
          <div className="flex flex-wrap gap-3">
            <Input
              aria-label="جست‌وجوی اسناد"
              placeholder="شرح یا شماره عطف"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="max-w-sm"
            />
            {fixedStatus ? (
              <p className="rounded-xl border bg-muted/30 px-4 py-2 text-sm">
                وضعیت فهرست: {statuses[fixedStatus]}
              </p>
            ) : (
              <SearchCombobox
                label="وضعیت سند"
                value={status}
                onValueChange={(value) => {
                  setStatus(value);
                  setPage(1);
                }}
                options={Object.entries(statuses).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            )}
            {mode === 'list' ? (
              <Button
                permission="finance.journal.create"
                variant="outline"
                onClick={fresh}
              >
                سند جدید
              </Button>
            ) : null}
          </div>
          <Table
            headers={[
              'شماره سند',
              'تاریخ',
              'وضعیت',
              'نوع سند',
              'شرح',
              'شماره عطف',
              'شماره فرعی',
              'شماره روزانه',
              'مبلغ سند',
              'صادرکننده',
              'پیوست',
              'عملیات',
            ]}
          >
            {items.map((j) => (
              <tr key={j.id}>
                <td className={cell}>{j.number ?? '—'}</td>
                <td className={cell}>{j.documentDate ?? '—'}</td>
                <td className={cell}>{statuses[j.status]}</td>
                <td className={cell}>
                  {book.configurations.find((item) => item.id === j.typeId)
                    ?.title ?? '—'}
                </td>
                <td className={cell}>{j.description || 'بدون شرح'}</td>
                <td className={cell}>{j.reference ?? '—'}</td>
                <td className={cell}>
                  {String(j.attributes.auxiliaryNumber ?? '—')}
                </td>
                <td className={cell}>—</td>
                <td className={cell} dir="ltr">
                  {journalDisplayTotals(j.lines).valid
                    ? journalDisplayTotals(j.lines).debit
                    : '—'}{' '}
                  {book.book.baseCurrency}
                </td>
                <td className={cell}>{j.makerName || 'نام در دسترس نیست'}</td>
                <td className={cell}>پس از مشاهده</td>
                <td className={cell}>
                  <Button size="sm" variant="outline" onClick={() => open(j)}>
                    مشاهده
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              disabled={page === 1}
              onClick={() => setPage((p) => p - 1)}
            >
              قبلی
            </Button>
            <span>
              صفحه {page} · {total} سند
            </span>
            <Button
              variant="outline"
              disabled={page * 30 >= total}
              onClick={() => setPage((p) => p + 1)}
            >
              بعدی
            </Button>
          </div>
        </>
      ) : null}
      {mode === 'deleted' && journal ? (
        <section className="space-y-3 rounded-xl border p-4">
          <h3 className="font-bold">سابقه لغو و بازیابی</h3>
          {eventQuery.data?.historicalGap ? (
            <p className="text-sm text-muted-foreground">
              این سند پیش از فعال‌شدن ثبت رویداد لغو شده است؛ عامل و زمان لغو
              تاریخی در دسترس نیست.
            </p>
          ) : null}
          {eventQuery.data?.events.map((event) => (
            <p className="text-sm" key={event.id}>
              {event.fromStatus ?? 'ایجاد'} ← {event.toStatus ?? '—'} ·{' '}
              {event.actorName ?? 'نام در دسترس نیست'} · {event.occurredAt}
              {event.reason ? ` · ${event.reason}` : ''}
            </p>
          ))}
        </section>
      ) : null}
      {mode === 'edit' || journal ? (
        <form
          className={
            manualEntry
              ? styles.editor
              : 'space-y-5 rounded-2xl border border-border p-4'
          }
          onKeyDown={(event) => {
            if (
              event.defaultPrevented ||
              !event.ctrlKey ||
              event.altKey ||
              event.metaKey ||
              busy
            )
              return;
            const key = event.key.toLowerCase();
            if (
              !event.shiftKey &&
              key === 'b' &&
              can('finance.journal.create')
            ) {
              event.preventDefault();
              fresh();
              return;
            }
            if (event.shiftKey && key === 'b' && !readonly) {
              event.preventDefault();
              void save('new');
              return;
            }
            if (event.shiftKey && key === 'f4' && !readonly) {
              event.preventDefault();
              void save('close');
              return;
            }
            if (!event.shiftKey && key === 's' && !readonly) {
              event.preventDefault();
              void save();
              return;
            }
            if (
              event.ctrlKey &&
              event.shiftKey &&
              event.key.toLowerCase() === 's' &&
              !busy &&
              !readonly
            ) {
              event.preventDefault();
              void save('stay', true);
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            void save(accountingSaveDisposition(e));
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold">
              {journal
                ? `سند ${journal.number ?? 'بدون شماره'} — ${journalStates[journal.status]}`
                : 'پیش‌نویس جدید'}
            </h3>
            {journal?.reversalOfId ? <span>سند برگشتی</span> : null}
            <DocumentIconAction
              label="ذخیره یادداشت"
              shortcut="Ctrl+Shift+S"
              disabled={busy || readonly}
              onClick={() => void save('stay', true)}
            >
              <FileText className="size-4" />
            </DocumentIconAction>
          </div>
          <div
            role="tablist"
            aria-label="بخش‌های سند"
            className="flex gap-2 border-b"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'main'}
              onClick={() => setTab('main')}
              className="px-4 py-2"
            >
              اطلاعات اصلی
            </button>
            {journal &&
              (['history', 'conversations'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  className="px-4 py-2"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                >
                  {key === 'history' ? 'تاریخچه تغییر وضعیت' : 'مکالمات'}
                </button>
              ))}
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'notes'}
              onClick={() => setTab('notes')}
              className="px-4 py-2"
            >
              یادداشت
            </button>
            {journal && (
              <button
                type="button"
                role="tab"
                className="px-4 py-2"
                aria-selected={tab === 'processes'}
                onClick={() => setTab('processes')}
              >
                فرآیندهای مرتبط
              </button>
            )}
          </div>
          {journal &&
            (tab === 'history' ||
              tab === 'conversations' ||
              tab === 'processes') && (
              <AccountingJournalActivity
                tab={tab}
                data={eventQuery.data}
                error={eventQuery.error?.message}
              />
            )}
          {journal && (
            <div className="flex flex-wrap gap-3">
              {can('finance.export') && (
                <>
                  <button type="button" onClick={() => setPrintOpen(true)}>
                    چاپ سند
                  </button>
                  <button
                    type="button"
                    onClick={() => printVouchers(book, [journal])}
                  >
                    چاپ مستقیم سند
                  </button>
                  <AccountingVoucherPrint
                    book={book}
                    items={printOpen ? [journal] : []}
                    onClose={() => setPrintOpen(false)}
                  />
                </>
              )}
              {can('finance.journal.create') && (
                <button
                  type="button"
                  onClick={() =>
                    router.push(
                      '/finance/accounting/general-ledger/documents/journals?' +
                        new URLSearchParams({
                          bookId: book.book.id,
                          copyFrom: journal.id,
                        }),
                    )
                  }
                >
                  کپی سند
                </button>
              )}
            </div>
          )}
          <div
            hidden={tab !== 'main'}
            className={manualEntry ? 'space-y-2' : 'space-y-4'}
          >
            <div className={manualEntry ? styles.header : 'space-y-4'}>
              <div
                className={
                  manualEntry ? 'contents' : 'grid gap-3 sm:grid-cols-4'
                }
              >
                <FormField label="شماره سند">
                  <Input
                    aria-label="شماره سند"
                    readOnly
                    value={journal?.number ?? ''}
                  />
                </FormField>
                <FormField label="شماره روزانه">
                  <Input
                    aria-label="شماره روزانه"
                    readOnly
                    value={String(journal?.attributes.dailyNumber ?? '')}
                  />
                </FormField>
                <FormField label="شماره عطف">
                  <Input
                    aria-label="شماره عطف"
                    readOnly
                    value={journal?.reference ?? ''}
                  />
                </FormField>
                <FormField label="صادر کننده">
                  <Input
                    aria-label="صادر کننده"
                    readOnly
                    value={
                      journal?.makerName ??
                      (!journal || journal.makerId === actorId
                        ? currentMaker
                        : '')
                    }
                  />
                </FormField>
              </div>
              {manualEntry ? (
                headerFields.map((field) => (
                  <div
                    key={field.key}
                    className={
                      field.key.startsWith('description')
                        ? 'col-span-2'
                        : undefined
                    }
                  >
                    <FieldControl
                      field={field}
                      value={head[field.key] ?? ''}
                      disabled={readonly || field.disabled === true}
                      onChange={(value) =>
                        setHead((h) => ({ ...h, [field.key]: value }))
                      }
                    />
                  </div>
                ))
              ) : (
                <Fields
                  fields={headerFields}
                  draft={head}
                  disabled={readonly}
                  set={(key, value) => setHead((h) => ({ ...h, [key]: value }))}
                />
              )}
            </div>
            <div
              className="flex flex-wrap gap-3 text-xs"
              aria-label="زمینه سند"
            >
              {fiscalContext?.data?.company && (
                <span>شرکت مالی {fiscalContext.data.company.title}</span>
              )}
              <span>دفتر {book.book.title}</span>
              {journal?.periodId && (
                <span>
                  دوره مالی{' '}
                  {
                    book.configurations.find(
                      (c) =>
                        c.id ===
                        book.periods.find((p) => p.id === journal.periodId)
                          ?.fiscalYearId,
                    )?.title
                  }
                </span>
              )}
              {journal?.dailySlot && (
                <>
                  <span>
                    {journal.dailySlot.category === 'TRADE'
                      ? 'سند تجمیعی خرید و فروش'
                      : 'سند تجمیعی دریافت و پرداخت'}
                  </span>
                  <span>
                    {journal.dailySlot.automatic
                      ? 'ثبت خودکار'
                      : 'ثبت با تأیید مالی'}
                  </span>
                  {journal.dailySlot.lastRunAt && (
                    <span>
                      آخرین اجرای موتور{' '}
                      {new Date(journal.dailySlot.lastRunAt).toLocaleString(
                        'fa-IR',
                        { timeZone: 'Asia/Tehran' },
                      )}
                    </span>
                  )}
                </>
              )}
            </div>
            <AccountingJournalLines
              key={`${journal?.id ?? 'new'}:${journal?.version ?? 0}`}
              book={book}
              rows={lines}
              documentDate={String(head.documentDate ?? '')}
              onChange={setLines}
              readonly={readonly}
              compact={manualEntry}
              onSelectLine={manualEntry ? setSelectedFxLine : undefined}
              currencyFields={
                manualEntry
                  ? { visible: currencyVisible, onToggle: toggleCurrency }
                  : undefined
              }
              initialLineId={journalParams.get('lineId') ?? undefined}
              initialContract={journalParams.get('contractNumber') ?? ''}
              saved={!!journal}
              onOverride={
                can('finance.journal.approve')
                  ? async (row, change, reason) => {
                      const source = row.postingSource;
                      if (source?.state !== 'PREPARED' || !journal)
                        return false;
                      const result = await run(
                        'daily-override',
                        {
                          id: source.id,
                          index: Number(row.attributes.dailyRulePosition),
                          ...change,
                          reason,
                        },
                        source.version,
                      );
                      if (result) {
                        const refreshed = await accountingApi.journals(
                          book.book.id,
                          { id: journal.id },
                        );
                        if (refreshed.items[0]) open(refreshed.items[0]);
                      }
                      return !!result;
                    }
                  : undefined
              }
              journalId={
                journal &&
                JSON.stringify(lines) === JSON.stringify(journal.lines)
                  ? journal.id
                  : undefined
              }
              canWriteStatement={can('finance.journal.create') && !busy}
              canExport={can('finance.export')}
              onAddDefaultDescription={
                can('finance.account.manage') && !busy
                  ? (row) => {
                      const account = book.accounts.find(
                        (account) => account.id === row.accountId,
                      );
                      if (account)
                        void run(
                          'add-line-default-description',
                          {
                            accountId: account.id,
                            description: row.description,
                            descriptionEn: String(
                              row.attributes.descriptionEn ?? '',
                            ),
                          },
                          account.version,
                        );
                    }
                  : undefined
              }
              periodId={
                book.periods.find(
                  (period) =>
                    String(head.documentDate ?? '') >= period.startDate &&
                    String(head.documentDate ?? '') <= period.endDate,
                )?.id
              }
            />
            {Array.isArray(journal?.attributes.warnings) ? (
              <div role="status" className="rounded-xl border p-3">
                {journal.attributes.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            ) : null}
          </div>
          <div hidden={tab !== 'notes'} className="space-y-4">
            <AccountingSetupNotes
              requireDate={false}
              notes={notes}
              onChange={setNotes}
              book={book}
              {...(journal
                ? {
                    record: {
                      id: journal.id,
                      entityType: 'AccountingJournal',
                      title: journal.description || 'سند حسابداری',
                    },
                  }
                : {})}
            />
            <Button
              type="button"
              permission="finance.journal.create"
              disabled={busy || !journal}
              onClick={() => {
                if (journal)
                  void run<AccountingJournalV1>(
                    'journal-notes-save',
                    { id: journal.id, notes },
                    journal.version,
                  ).then((result) => {
                    if (result) {
                      open(result);
                      void load();
                    }
                  });
              }}
            >
              ذخیره یادداشت‌های فرم
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {journal &&
            ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(
              journal.status,
            ) &&
            mode === 'list' ? (
              <Button
                permission="finance.journal.create"
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (window.confirm('این سند لغو شود؟')) void action('cancel');
                }}
              >
                لغو سند
              </Button>
            ) : null}
            {journal?.status === 'CANCELLED' &&
            (mode === 'deleted' || mode === 'list') ? (
              <Button
                permission="finance.journal.create"
                type="button"
                disabled={busy}
                onClick={() => void action('restore')}
              >
                بازیابی پیش‌نویس
              </Button>
            ) : null}
            {!readonly && (mode === 'edit' || mode === 'list') ? (
              <>
                <AccountingSaveButtons
                  busy={busy}
                  permission="finance.journal.create"
                />
              </>
            ) : null}
            {journal?.status === 'DRAFT' && mode === 'list' ? (
              <Button
                type="button"
                permission="finance.journal.create"
                disabled={busy}
                onClick={() => void action('submit')}
              >
                ارسال برای تأیید
              </Button>
            ) : null}
            {journal?.status === 'PENDING_APPROVAL' &&
            (mode === 'review' || mode === 'list') ? (
              <Button
                type="button"
                permission="finance.journal.approve"
                disabled={busy}
                onClick={() => void action('approve')}
              >
                تأیید سند
              </Button>
            ) : null}
            {journal?.status === 'APPROVED' &&
            (mode === 'posting' || mode === 'list') ? (
              <Button
                type="button"
                permission="finance.journal.post"
                disabled={busy}
                onClick={() => void action('post')}
              >
                ثبت قطعی
              </Button>
            ) : null}
            {journal &&
            ['PENDING_APPROVAL', 'APPROVED'].includes(journal.status) &&
            (mode === 'review' || mode === 'posting' || mode === 'list') &&
            can('finance.journal.create') ? (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void action('return')}
              >
                بازگشت به پیش‌نویس
              </Button>
            ) : null}
          </div>
          {journal?.status === 'POSTED' && mode !== 'edit' ? (
            <section className="space-y-3 rounded-xl border p-4">
              <h4 className="font-bold">برگشت سند قطعی</h4>
              <Fields
                fields={[
                  {
                    key: 'periodId',
                    label: 'دوره برگشت',
                    kind: 'select',
                    options: book.periods
                      .filter((p) => p.status === 'OPEN')
                      .map((p) => ({
                        value: p.id,
                        label: p.startDate + ' — ' + p.endDate,
                      })),
                  },
                  { key: 'documentDate', label: 'تاریخ برگشت', kind: 'date' },
                  { key: 'reason', label: 'دلیل برگشت', kind: 'area' },
                ]}
                draft={reverseHead}
                set={(key, value) =>
                  setReverseHead((h) => ({ ...h, [key]: value }))
                }
              />
              <Button
                permission="finance.journal.reverse"
                type="button"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  if (!window.confirm('سند برگشتی مستقل ایجاد شود؟')) return;
                  const r = await run<AccountingJournalV1>(
                    'reverse',
                    { id: journal.id, ...reverseHead },
                    journal.version,
                  );
                  if (r) {
                    open(r);
                    await load();
                  }
                }}
              >
                ایجاد پیش‌نویس برگشتی
              </Button>
            </section>
          ) : null}
        </form>
      ) : null}
    </Panel>
  );
}
