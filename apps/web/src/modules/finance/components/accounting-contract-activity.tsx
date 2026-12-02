'use client';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { FinanceExportButtons } from './finance-export-buttons';
import {
  useAccessActor,
  useAccessPermissions,
} from '@/modules/iam/access-context';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../api/finance-inbox-api';
import { completionJournalHref } from '../accounting-completion-routes';
import { FinanceContractReadView } from './finance-source-references';
import { kindName } from './daily-posting-settings';
import { AccountingDate } from './accounting-date';
import Link from '@/i18n/link';
import type { ReactNode } from 'react';
import { formatReportMoney } from '@/modules/reports/model/report-money-format';
const displayMoney = (amount: string | null | undefined) =>
  amount == null ? null : formatReportMoney(amount);
interface Activity {
  postedAccounts?: {
    code: string;
    title: string;
    currency: string;
    debit: string;
    credit: string;
    balance: string;
  }[];
  contractId: string;
  hasNext: boolean;
  operationTotals: {
    state: string;
    kind: string;
    currency: string;
    count: number;
    amount: string;
  }[];
  workflows: {
    id: string;
    reference: string;
    journal: { id: string; number: number | null; status: string } | null;
  }[];
  refunds: {
    id: string;
    amount: string;
    createdAt: string;
    payment: { paymentReference: string | null; currencyCode: string };
  }[];
  balances: {
    currencyCode: string;
    amount: string;
    confirmedPaid: string;
    outstanding: string;
    pendingFinance: string;
  }[];
  requests: {
    id: string;
    kind: string;
    title: string;
    status: string;
    amount: string;
    currencyCode: string;
    sourceVersion: number | null;
    createdAt: string;
  }[];
  effects: {
    id: string;
    kind: string;
    state: string;
    amount: string;
    currency: string;
    occurredAt: string;
    error: string | null;
    originalId: string | null;
    lines: {
      line: {
        id: string;
        journalId: string;
        position: number;
        debit: string;
        credit: string;
      };
    }[];
  }[];
  purchases: {
    id: string;
    version: number;
    label: string;
    supplier: string;
    amount: string;
    currency: string;
    paid: string | null;
    remaining: string | null;
    reference: string | null;
    rate: string | null;
    rial: string | null;
    ambiguous: boolean;
    status: string | null;
  }[];
  checks: {
    id: string;
    bank: { name: string };
    cleared: string;
    uncleared: string;
    replacementOf: { number: string } | null;
    replacement: { number: string } | null;
    issueDate: string;
    number: string;
    type: string;
    status: string;
    imageStatus: string;
    originalStatus: string;
    amount: string;
    currencyCode: string;
    dueDate: string;
    events: {
      action: string;
      bankAmount: string | null;
      occurredAt: string;
      bounced: string | null;
    }[];
  }[];
  settlements: {
    id: string;
    amount: string;
    payment: {
      paymentReference: string | null;
      amount: string;
      currencyCode: string;
      status: string;
      createdAt: string;
    };
    settlement: {
      reference: string;
      occurredAt: string;
      currencyCode: string;
      account: { title: string };
      fee: string | null;
    };
  }[];
  allocations: {
    id: string;
    number: string;
    receipt: string;
    settled: string;
    amount: string;
    free: string;
    currency: string;
    reference: string;
    reason: string;
    reviewer: string;
    declared: string;
    tracking: string;
    verifiedAt: string;
    at: string;
  }[];
}
function Table({
  title,
  columns,
  rows,
  emptyMessage = 'ردیفی برای نمایش در این صفحه وجود ندارد.',
}: {
  title: string;
  columns: string[];
  emptyMessage?: string;
  rows: { id: string; values: ReactNode[] }[];
}) {
  return (
    <section>
      <h4 className="font-bold">{title}</h4>
      {rows.length ? (
        <div className="overflow-auto">
          <table className="w-full text-start">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  {r.values.map((c, i) => (
                    <td key={i} className="border p-2">
                      {c ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{emptyMessage}</p>
      )}
    </section>
  );
}
const status: Record<string, string> = {
  FINANCE_CONFIRMED: 'تأییدشدهٔ مالی',
  FINANCE_REJECTED: 'ردشدهٔ مالی',
  PENDING_FINANCE_CONFIRMATION: 'در انتظار تأیید مالی',
  PAID: 'پرداخت‌شده',
  PARTIALLY_PAID: 'پرداخت جزئی',
  REGISTERED: 'ثبت‌شده',
  ISSUED: 'صادرشده',
  DEPOSITED: 'واگذارشده به بانک',
  BOUNCED: 'برگشتی',
  RETURNED: 'عودت‌شده',
  REPLACED: 'تعویض‌شده',
  CLEARED: 'وصول‌شده',
  PARTIALLY_CLEARED: 'وصول جزئی',
  BANK_DEBIT: 'برداشت بانکی',
  PENDING: 'در انتظار بررسی',
  NEW: 'جدید',
  REJECTED: 'ردشده',
  CANCELLED: 'لغوشده',
  READY: 'آماده ثبت',
  POSTED: 'قطعی',
  PREPARED: 'در انتظار تأیید نهایی',
  ERROR: 'خطای ثبت',
  BLOCKED: 'متوقف',
  NO_ENTRY: 'بدون ثبت',
  APPROVED: 'تأییدشده',
};
export function AccountingContractActivity({
  bookId,
  number,
  periodId,
}: {
  bookId: string;
  number: string;
  periodId: string;
}) {
  const actorId = useAccessActor()?.userId;
  const [page, setPage] = useState(1);
  const canExport = useAccessPermissions()?.includes('finance.export');
  const [forExport, setForExport] = useState<Activity | null>(null);
  const exportRoot = useRef<HTMLDivElement>(null);
  const report = useQuery({
    queryKey: [
      'contract-ledger-activity',
      actorId,
      bookId,
      periodId,
      number,
      page,
    ],
    queryFn: () =>
      apiRequest<Activity>(
        `/finance/accounting/books/${bookId}/reports/contract-activity?${new URLSearchParams({ number, periodId, page: String(page) })}`,
      ),
    retry: false,
  });
  if (report.isError) return <p role="alert">{report.error.message}</p>;
  if (!report.data || report.isFetching)
    return <p role="status">در حال خواندن گردش قرارداد…</p>;
  return (
    <section aria-label="گردش مالی قرارداد" className="space-y-4 border p-3">
      <h3>گردش مالی قرارداد {number}</h3>
      {canExport && (
        <FinanceExportButtons
          key={[actorId, bookId, periodId, number].join(':')}
          load={async (isCurrent) => {
            const data = await apiRequest<Activity>(
              `/finance/accounting/books/${bookId}/reports/contract-activity?${new URLSearchParams({ number, periodId, export: 'true' })}`,
            );
            if (!isCurrent()) return [];
            flushSync(() => setForExport(data));
            try {
              if (!exportRoot.current)
                throw new Error('زمینه گزارش تغییر کرده است.');
              const rows = [
                ['گردش مالی قرارداد', number, 'دفتر', bookId, 'دوره', periodId],
              ];
              for (const section of exportRoot.current.querySelectorAll(
                'section',
              )) {
                const heading = section.querySelector('h4')?.textContent;
                if (heading) rows.push([heading]);
                const empty = section.querySelector(':scope > p')?.textContent;
                if (empty) rows.push([empty]);
                for (const tr of section.querySelectorAll('tr')) {
                  rows.push(
                    Array.from(tr.cells, (c) => c.textContent?.trim() ?? ''),
                  );
                }
              }
              return rows;
            } finally {
              setForExport(null);
            }
          }}
        />
      )}
      {forExport && (
        <div hidden ref={exportRoot}>
          <ContractTables
            data={forExport}
            bookId={bookId}
            number={number}
            exporting
          />
        </div>
      )}
      <ContractTables data={report.data} bookId={bookId} number={number} />
      <nav aria-label="صفحات گردش قرارداد" className="flex items-center gap-3">
        <button
          type="button"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          صفحه قبل
        </button>
        <span>صفحه {page.toLocaleString('fa-IR')}</span>
        <button
          type="button"
          disabled={!report.data.hasNext}
          onClick={() => setPage(page + 1)}
        >
          صفحه بعد
        </button>
      </nav>
    </section>
  );
}

function ContractTables({
  data,
  bookId,
  number,
  exporting = false,
}: {
  data: Activity;
  bookId: string;
  number: string;
  exporting?: boolean;
}) {
  const [sourceOpen, setSourceOpen] = useState(false);
  const { effects, purchases, checks, settlements, allocations } = data;
  const money = exporting
    ? (value: string | null | undefined) => value
    : displayMoney;
  return (
    <>
      <Table
        title="گردش و مانده آرتیکل‌های قطعی منتسب به قرارداد در دوره"
        emptyMessage="مانده دفتری منتسب به این قرارداد در دوره تعیین نشده است."
        columns={[
          'کد حساب',
          'عنوان',
          'ارز دفتر',
          'بدهکار',
          'بستانکار',
          'مانده بدهکار منهای بستانکار',
        ]}
        rows={(data.postedAccounts ?? []).map((a) => ({
          id: a.code,
          values: [
            a.code,
            a.title,
            a.currency,
            money(a.debit),
            money(a.credit),
            money(a.balance),
          ],
        }))}
      />
      <Table
        title="تعهد مشتری و دریافت‌های تأییدشده در کل قرارداد"
        columns={[
          'ارز',
          'مبلغ قرارداد',
          'دریافت تأییدشده',
          'در انتظار تأیید',
          'مانده عملیاتی مشتری',
        ]}
        rows={data.balances.map((b) => ({
          id: b.currencyCode,
          values: [
            b.currencyCode,
            money(b.amount),
            money(b.confirmedPaid),
            money(b.pendingFinance),
            money(b.outstanding),
          ],
        }))}
      />
      <Table
        title="درخواست‌های مالی این دوره"
        columns={[
          'عنوان',
          'نوع درخواست',
          'نسخه منبع',
          'مبلغ',
          'ارز',
          'وضعیت بررسی',
          'تاریخ درخواست',
        ]}
        rows={data.requests.map((r) => ({
          id: r.id,
          values: [
            r.title,
            kindName(r.kind),
            r.sourceVersion,
            money(r.amount),
            r.currencyCode,
            status[r.status] ?? r.status,
            <AccountingDate key="d" value={r.createdAt.slice(0, 10)} />,
          ],
        }))}
      />
      <details onToggle={(e) => setSourceOpen(e.currentTarget.open)}>
        <summary>قرارداد، دریافت‌های عملیاتی و برنامه اقساط</summary>
        {sourceOpen && <FinanceContractReadView id={data.contractId} />}
      </details>
      <Table
        title="خریدها و نسخه‌های ثبت‌شده"
        columns={[
          'خدمت',
          'طرف حساب',
          'نسخه',
          'مبلغ خرید',
          'ارز',
          'پرداخت تجمعی ثبت‌شده',
          'مانده ثبت‌شده',
          'مرجع پرداخت',
          'نرخ مستند',
          'معادل ریالی ثبت‌شده',
          'بررسی',
        ]}
        rows={purchases.map((p) => ({
          id: p.id,
          values: [
            p.label,
            p.supplier,
            p.version,
            money(p.amount),
            p.currency,
            money(p.paid),
            money(p.remaining),
            p.reference,
            money(p.rate),
            money(p.rial),
            p.ambiguous ? 'نیازمند تعیین تخصیص' : p.status,
          ],
        }))}
      />
      <Table
        title="رسیدهای تخصیص‌یافته مهمان نیایش"
        columns={[
          'رسید',
          'قرارداد اعلامی مهمان',
          'شماره پیگیری',
          'تاریخ پرداخت',
          'اصل رسید',
          'تسویه بانکی رسید',
          'سهم قرارداد',
          'مانده آزاد رسید',
          'ارز',
          'مرجع',
          'تاریخ',
          'کارشناس',
          'دلیل',
        ]}
        rows={allocations.map((a) => ({
          id: a.id,
          values: [
            a.number,
            a.declared,
            a.tracking,
            <AccountingDate key="v" value={a.verifiedAt.slice(0, 10)} />,
            money(a.receipt),
            money(a.settled),
            money(a.amount),
            money(a.free),
            a.currency,
            a.reference,
            <AccountingDate key="date" value={a.at.slice(0, 10)} />,
            a.reviewer,
            a.reason,
          ],
        }))}
      />
      <Table
        title="سهم پرداخت‌های قرارداد از تسویه درگاه"
        columns={[
          'مرجع پرداخت',
          'مبلغ پرداخت',
          'وضعیت مالی پرداخت',
          'مرجع تسویه',
          'حساب بانکی',
          'کارمزد کل تسویه',
          'سهم تسویه',
          'ارز',
          'تاریخ تسویه',
        ]}
        rows={settlements.map((s) => ({
          id: s.id,
          values: [
            s.payment?.paymentReference,
            money(s.payment?.amount),
            s.payment?.status
              ? (status[s.payment.status] ?? s.payment.status)
              : null,
            s.settlement.reference,
            s.settlement.account.title,
            money(s.settlement.fee),
            money(s.amount),
            s.settlement.currencyCode,
            <AccountingDate
              key="date"
              value={s.settlement.occurredAt.slice(0, 10)}
            />,
          ],
        }))}
      />
      <Table
        title="استردادهای ثبت‌شده این دوره"
        columns={['مرجع دریافت', 'مبلغ استرداد', 'ارز', 'تاریخ']}
        rows={data.refunds.map((r) => ({
          id: r.id,
          values: [
            r.payment.paymentReference,
            money(r.amount),
            r.payment.currencyCode,
            <AccountingDate key="d" value={r.createdAt.slice(0, 10)} />,
          ],
        }))}
      />
      <Table
        title="چک‌ها و ضمانت‌ها"
        columns={[
          'شماره',
          'بانک',
          'تاریخ صدور',
          'چک قبلی',
          'چک جایگزین',
          'نوع',
          'مبلغ اسمی',
          'ارز',
          'سررسید',
          'وضعیت',
          'تصویر',
          'اصل',
          'مبلغ وصول یا برداشت',
          'مانده اسمی وصول‌نشده',
          'گردش بانکی',
        ]}
        rows={checks.map((c) => ({
          id: c.id,
          values: [
            c.number,
            c.bank.name,
            <AccountingDate key="date" value={c.issueDate.slice(0, 10)} />,
            c.replacementOf?.number,
            c.replacement?.number,
            (
              {
                GUARANTEE: 'ضمانت',
                RECEIVABLE: 'دریافتی',
                PAYABLE: 'پرداختی',
              } as Record<string, string>
            )[c.type] ?? c.type,
            money(c.amount),
            c.currencyCode,
            <AccountingDate key="due" value={c.dueDate.slice(0, 10)} />,
            status[c.status] ?? c.status,
            status[c.imageStatus] ?? c.imageStatus,
            status[c.originalStatus] ?? c.originalStatus,
            money(c.cleared),
            money(c.uncleared),
            c.events
              .map(
                (e) =>
                  (status[e.action] ?? e.action) +
                  ' ' +
                  (e.bankAmount ?? e.bounced ?? ''),
              )
              .join('، '),
          ],
        }))}
      />
      <Table
        title="وضعیت ثبت عملیات"
        columns={[
          'عملیات',
          'مبلغ منبع',
          'ارز',
          'وضعیت ثبت',
          'علت توقف',
          'سابقه و اصلاحات',
        ]}
        rows={effects.map((e) => ({
          id: e.id,
          values: [
            kindName(e.kind),
            money(e.amount),
            e.currency,
            status[e.state] ?? e.state,
            e.error,
            <Link
              key="e"
              href={`/finance/accounting/receipts-payments/reports?bookId=${bookId}&effectId=${e.id}#daily-posting`}
            >
              مشاهده عملیات
            </Link>,
          ],
        }))}
      />
      <Table
        title="جمع عملیات به تفکیک وضعیت ثبت، نوع و ارز در کل دوره"
        columns={['وضعیت ثبت', 'عملیات', 'ارز', 'تعداد', 'مبلغ عملیات']}
        rows={data.operationTotals.map((r) => ({
          id: [r.state, r.kind, r.currency].join(':'),
          values: [
            status[r.state] ?? r.state,
            kindName(r.kind),
            r.currency,
            r.count,
            money(r.amount),
          ],
        }))}
      />
      <Table
        title="آرتیکل‌های قطعی مرتبط با قرارداد"
        columns={['عملیات', 'ردیف', 'بدهکار', 'بستانکار', 'سند']}
        rows={effects
          .filter((e) => e.state === 'POSTED')
          .flatMap((e) =>
            e.lines.map(({ line: l }) => ({
              id: l.id,
              values: [
                kindName(e.kind),
                l.position + 1,
                money(l.debit),
                money(l.credit),
                <Link
                  key="j"
                  href={completionJournalHref(
                    bookId,
                    l.journalId,
                    l.id,
                    number,
                  )}
                >
                  مشاهده سند
                </Link>,
              ],
            })),
          )}
      />
      <Table
        title="اسناد متصل از گردش‌های قبلی"
        columns={['مرجع', 'وضعیت', 'سند']}
        rows={(data.workflows ?? []).flatMap((w) =>
          w.journal
            ? [
                {
                  id: w.id,
                  values: [
                    w.reference,
                    status[w.journal.status] ?? w.journal.status,
                    <Link
                      key="j"
                      href={completionJournalHref(
                        bookId,
                        w.journal.id,
                        undefined,
                        number,
                      )}
                    >
                      {w.journal.number ?? 'مشاهده سند'}
                    </Link>,
                  ],
                },
              ]
            : [],
        )}
      />
    </>
  );
}
