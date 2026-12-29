'use client';
import { FinanceBoundProof } from './finance-bound-proof';
import { DatePicker } from '@/components/ui/date-picker';
import {
  BrokerPaymentControls,
  emptyBankSelection,
} from './broker-payment-controls';
import { isOptionalOperationReason } from '@nora/contracts';

import { currencySymbol } from '@/lib/currency-symbol';
import { useEffect, useRef, useState } from 'react';
import type {
  FinanceInboxItemV1,
  SalesCancellationPolicy,
  FinanceSettlementAccountV1,
  FinancePaymentMethodOptionV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-controls';
import { MoneyInput } from '@/components/ui/money-input';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { FinanceInboxApiError, apiRequest } from '../api/finance-inbox-api';
import { FinanceHistoryPanel } from './finance-history-panel';
import { PayingSupplierPicker } from './paying-supplier-picker';
import {
  AdvanceFacts,
  AdvanceOperations,
  advancePaymentInput,
  isEmployeeAdvance,
  needsBankPayee,
  type EmployeeAdvanceDetail,
  type OperationalRevision,
} from './finance-employee-advance';

type Detail = {
  employeeAdvance?: EmployeeAdvanceDetail;
  contractRefunds?: {
    id: string;
    title: string;
    currencyCode: string;
    requested: string;
    paid: string;
  }[];
  missionFinance?: boolean;
  kind: string;
  pettyFundId: string | null;
  pettyBalance: {
    funded: string;
    expenses: string;
    returned: string;
    available: string;
  } | null;
  version: number;
  status: string;
  caseSummary?: {
    refundReview?: {
      status: string;
      acceptedPolicy: SalesCancellationPolicy | null;
    };
    outcomes?: {
      sourceId: string;
      status: string;
      fee: string;
      currencyCode: string;
      reference: string;
    }[];
    workflow: {
      balances: {
        currencyCode: string;
        confirmedPaid: string;
        outstanding: string;
      }[];
    };
    reservations: {
      id: string;
      servicePurchases: {
        id: string;
        serviceTitleSnapshot: string;
        supplierNameSnapshot: string;
        amount: string;
        currencyCode: string;
      }[];
      ticketDocuments: { number: string }[];
    }[];
    reason: string;
  };
  remainingAmount: string;
  revisions: OperationalRevision[];
};
const actionLabels: Record<string, string> = {
  CREATE: 'ثبت درخواست',
  REVIEW: 'شروع بررسی',
  APPROVE: 'تأیید',
  CORRECTION_REQUIRED: 'برگشت برای اصلاح',
  REJECT: 'رد درخواست',
  RESUBMIT: 'بازارسال',
  PAY: 'ثبت پرداخت یا دریافت',
  CLOSE: 'بستن تنخواه',
  PAYMENT_FAILED: 'پرداخت ناموفق',
  CANCEL: 'لغو درخواست',
  REVERSE: 'برگشت پرداخت',
};
export function FinancePayrollActions({
  item,
  accounts,
  methods,
  onChanged,
}: {
  item: FinanceInboxItemV1;
  accounts: readonly FinanceSettlementAccountV1[];
  methods: readonly FinancePaymentMethodOptionV1[];
  onChanged: () => void;
}) {
  const permissions = useAccessPermissions();
  const [proof, setProof] = useState<{
      documentId: string;
      documentVersionId: string;
    } | null>(null),
    [paidAt, setPaidAt] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [payingSupplierId, setPayingSupplierId] = useState('');
  const foreignPayment =
    Boolean(item.amount?.currencyCode) &&
    item.amount?.currencyCode !== 'IRR' &&
    !detail?.kind.startsWith('PETTY_CASH_');
  const [selection, change] = useState(emptyBankSelection);
  const [verifiedPayee, setVerifiedPayee] = useState('');
  const [methodId, setMethodId] = useState('');
  const [receiptMethods, setReceiptMethods] = useState<
    readonly FinancePaymentMethodOptionV1[]
  >([]);
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const attempt = useRef<{
    action: string;
    payload: string;
    originalPaymentId: string | undefined;
  } | null>(null);
  useEffect(() => {
    let active = true;
    void apiRequest<Detail>(`/finance/requests/${item.sourceReference}`)
      .then((value) => {
        if (active) setDetail(value);
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error ? cause.message : 'دریافت سوابق ناموفق بود.',
          );
      });
    return () => {
      active = false;
    };
  }, [item.sourceReference, item.financeVersion]);
  useEffect(() => {
    if (detail?.kind !== 'PETTY_CASH_RETURN') return;
    let active = true;
    void apiRequest<{ data: FinancePaymentMethodOptionV1[] }>(
      '/finance/payment-methods?direction=RECEIPT',
    )
      .then((result) => {
        if (active) setReceiptMethods(result.data);
      })
      .catch((cause) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : 'روش دریافت در دسترس نیست.',
          );
      });
    return () => {
      active = false;
    };
  }, [detail?.kind]);
  const caseReview = [
    'CONTRACT_FINAL_REVIEW',
    'CONTRACT_AMENDMENT',
    'CANCELLATION_RESULT',
  ].includes(item.operationSubtype ?? '');
  const advance = isEmployeeAdvance(item);
  const bankPayee = needsBankPayee(
    advance,
    accounts.find((account) => account.id === accountId)?.kind,
    methods.find((method) => method.id === methodId)?.channel,
  );
  const advanceInput =
    advance && detail?.employeeAdvance
      ? advancePaymentInput(
          amount,
          detail.remainingAmount,
          paidAt,
          detail.employeeAdvance.approvedAt,
          reference,
          detail.revisions,
        )
      : null;
  const actionDisabled = busy || (advance && uncertain);
  async function act(action: string, originalPaymentId?: string) {
    if (lock.current || !detail) return;
    if (
      attempt.current &&
      (attempt.current.action !== action ||
        attempt.current.originalPaymentId !== originalPaymentId)
    ) {
      setError('ابتدا نتیجه عملیات قبلی را با تکرار همان عملیات مشخص کنید.');
      return;
    }
    if (
      advance &&
      action === 'PAY' &&
      !attempt.current &&
      !advanceInput?.transferAt
    )
      return;
    const payload =
      attempt.current?.payload ??
      JSON.stringify({
        operationId: crypto.randomUUID(),
        expectedVersion: detail.version,
        action,
        reason,
        ...(originalPaymentId ? { originalPaymentId } : {}),
        ...(action === 'PAY'
          ? {
              paidAmount: amount,
              accountId: foreignPayment ? null : accountId,
              payingSupplierId: foreignPayment ? payingSupplierId : null,
              ...(selection.beneficiaryId
                ? { beneficiaryId: selection.beneficiaryId }
                : {}),
              methodId,
              transferAt: advance
                ? advanceInput?.transferAt
                : detail.missionFinance
                  ? paidAt
                  : new Date().toISOString(),
              ...(detail.missionFinance ? { paymentProof: proof } : {}),
              paymentReference: advance ? reference.trim() : reference,
            }
          : {}),
      });
    attempt.current = { action, payload, originalPaymentId };
    setUncertain(true);
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const value = await apiRequest<Detail>(
        `/finance/requests/${item.sourceReference}/${caseReview ? 'case-review' : 'action'}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
        },
      );
      if (caseReview) {
        setDetail(
          (previous) =>
            previous && {
              ...previous,
              status: value.status,
              version: value.version,
            },
        );
      } else setDetail(value);
      attempt.current = null;
      setUncertain(false);
      setReason('');
      setAmount('');
      setProof(null);
      setPaidAt('');
      if (advance) setReference('');
      onChanged();
      window.dispatchEvent(new Event('finance-transactions-changed'));
      if (caseReview) {
        try {
          const refreshed = await apiRequest<Detail>(
            `/finance/requests/${item.sourceReference}`,
          );
          setDetail(refreshed);
        } catch {
          setError(
            'تصمیم ثبت شد. برای دریافت جزئیات تازه، پرونده را دوباره باز کنید.',
          );
        }
      }
    } catch (cause) {
      if (
        cause instanceof FinanceInboxApiError &&
        ([400, 403].includes(cause.status) ||
          (advance && [409, 422].includes(cause.status)))
      ) {
        attempt.current = null;
        setUncertain(false);
      }
      setError(
        cause instanceof Error ? cause.message : 'ثبت عملیات ناموفق بود.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const manage = permissions?.includes('finance.request.manage');
  const canPay =
    permissions?.includes('finance.payment.create') &&
    (detail?.kind !== 'PETTY_CASH_RETURN' ||
      permissions.includes('finance.receipt.approve'));
  const status = detail?.status ?? item.status;
  if (advance && !detail) return error ? <p role="alert">{error}</p> : null;
  if (
    (advance || detail?.kind === 'EMPLOYEE_ADVANCE') &&
    (!advance ||
      detail?.kind !== 'EMPLOYEE_ADVANCE' ||
      !detail.employeeAdvance ||
      item.amount?.currencyCode !== 'IRR')
  )
    return <p role="alert">جزئیات مساعده در دسترس نیست.</p>;
  return (
    <div className="space-y-3 rounded-xl border p-3">
      {caseReview && detail?.caseSummary ? (
        <section>
          <strong>
            {item.title} · {item.contractReference}
          </strong>
          <p>{detail.caseSummary.reason}</p>
          {item.operationSubtype === 'CANCELLATION_RESULT' && (
            <div className="space-y-1">
              <strong>مبنای بررسی استرداد</strong>
              {detail.caseSummary.refundReview?.acceptedPolicy ? (
                <p className="whitespace-pre-wrap">
                  نسخه {detail.caseSummary.refundReview.acceptedPolicy.version}{' '}
                  · {detail.caseSummary.refundReview.acceptedPolicy.text}
                </p>
              ) : (
                <p>نسخهٔ پذیرفته‌شدهٔ شرایط استرداد ثبت نشده است.</p>
              )}
              <p>
                تعیین مبلغ استرداد به تصمیم مالی نیاز دارد. پرداخت از درخواست
                استردادِ رسید مشتری پیگیری می‌شود.
              </p>
              {!!detail.contractRefunds?.length && (
                <div>
                  <strong>
                    درخواست‌های استرداد همین قرارداد در دورهٔ مالی پرونده
                  </strong>
                  {detail.contractRefunds.map((r) => (
                    <p key={r.id}>
                      {r.title} · مبلغ درخواستی {r.requested} · پرداخت واقعی{' '}
                      {r.paid} {r.currencyCode}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
          {detail.caseSummary.outcomes?.map((o) => (
            <p key={o.sourceId}>
              {
                (
                  {
                    CANCELLED: 'کنسل شد',
                    RETAINED: 'برقرار ماند',
                    PENDING: 'در انتظار پاسخ',
                  } as Record<string, string>
                )[o.status]
              }{' '}
              · {o.reference} · هزینه {o.fee} {o.currencyCode}
            </p>
          ))}
          {detail.caseSummary.workflow.balances.map((b) => (
            <p key={b.currencyCode}>
              دریافت تأییدشده {b.confirmedPaid} · مانده {b.outstanding}{' '}
              {b.currencyCode}
            </p>
          ))}
          {detail.caseSummary.reservations.map((r) => (
            <div key={r.id}>
              {r.servicePurchases.map((p) => (
                <p key={p.id}>
                  {p.serviceTitleSnapshot} · {p.supplierNameSnapshot} ·{' '}
                  {p.amount} {p.currencyCode}
                </p>
              ))}
              {r.ticketDocuments.map((t) => (
                <p key={t.number}>بلیت {t.number}</p>
              ))}
            </div>
          ))}
        </section>
      ) : null}
      {advance && detail?.employeeAdvance ? (
        <AdvanceFacts advance={detail.employeeAdvance} />
      ) : (
        !caseReview && (
          <p>
            {item.kind === 'PAYROLL_REQUEST'
              ? 'حقوق قابل پرداخت تأییدشده منابع انسانی'
              : 'درخواست مستقیم مالی'}{' '}
            — مانده: {detail?.remainingAmount ?? item.amount?.amount}{' '}
            {currencySymbol(item.amount?.currencyCode ?? '')}
          </p>
        )
      )}
      {detail?.kind === 'PETTY_CASH_ADVANCE' ? (
        <p>شناسه تنخواه: {item.sourceReference}</p>
      ) : null}
      {detail?.pettyBalance ? (
        <div className="grid gap-2 sm:grid-cols-4" aria-label="خلاصه تنخواه">
          <p>کل تأمین: {detail.pettyBalance.funded}</p>
          <p>هزینه تأییدشده: {detail.pettyBalance.expenses}</p>
          <p>بازگشت وجه: {detail.pettyBalance.returned}</p>
          <p>مانده نزد مسئول: {detail.pettyBalance.available}</p>
        </div>
      ) : null}
      {detail?.pettyFundId ? <p>تنخواه مرجع: {detail.pettyFundId}</p> : null}
      <label>
        توضیح / علت برگشت
        <Textarea
          value={reason}
          maxLength={advance ? 2000 : undefined}
          disabled={busy || uncertain}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      {advance && detail && (
        <AdvanceOperations
          revisions={detail.revisions}
          status={status}
          disabled={actionDisabled || !reason.trim()}
          act={act}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {manage && !caseReview && status === 'NEW' ? (
          <Button disabled={actionDisabled} onClick={() => void act('REVIEW')}>
            شروع بررسی
          </Button>
        ) : null}
        {manage &&
        (status === 'UNDER_REVIEW' || (caseReview && status === 'NEW')) ? (
          <Button
            disabled={actionDisabled || (caseReview && !reason.trim())}
            onClick={() => void act('APPROVE')}
          >
            {caseReview
              ? 'تأیید پرونده'
              : detail?.kind === 'PETTY_CASH_EXPENSE'
                ? 'تأیید مدرک و ثبت هزینه تنخواه'
                : 'تأیید برای پرداخت یا دریافت'}
          </Button>
        ) : null}
        {manage && ['NEW', 'UNDER_REVIEW'].includes(status) ? (
          <>
            <Button
              disabled={actionDisabled || !reason.trim()}
              variant="outline"
              onClick={() => void act('CORRECTION_REQUIRED')}
            >
              برگشت با علت
            </Button>
            <Button
              disabled={actionDisabled || !reason.trim()}
              variant="outline"
              onClick={() => void act('REJECT')}
            >
              رد درخواست
            </Button>
          </>
        ) : null}
        {manage &&
        !caseReview &&
        !advance &&
        !detail?.missionFinance &&
        detail?.kind !== 'PAYROLL_WORKSHEET' &&
        status === 'CORRECTION_REQUIRED' ? (
          <Button
            disabled={busy || !isOptionalOperationReason(reason)}
            onClick={() => void act('RESUBMIT')}
          >
            بازارسال توسط درخواست‌کننده
          </Button>
        ) : null}
      </div>
      {manage &&
      detail?.kind === 'PETTY_CASH_ADVANCE' &&
      ['APPROVED', 'PAYING', 'PAID'].includes(status) ? (
        <Button
          disabled={busy}
          variant="outline"
          onClick={() => void act('CLOSE')}
        >
          بستن تنخواه پس از تسویه
        </Button>
      ) : null}
      {canPay &&
      !caseReview &&
      detail &&
      detail.kind !== 'PAYROLL_WORKSHEET' &&
      ['APPROVED', 'PAYING'].includes(status) ? (
        <div className="space-y-2">
          <label>
            مبلغ این پرداخت
            <MoneyInput
              value={amount}
              disabled={busy || uncertain}
              onValueChange={setAmount}
            />
          </label>
          {foreignPayment ? (
            <PayingSupplierPicker
              value={payingSupplierId}
              onChange={setPayingSupplierId}
              disabled={busy || uncertain}
            />
          ) : (
            <label>
              {detail?.kind === 'PETTY_CASH_RETURN'
                ? 'حساب مقصد بازگشت وجه'
                : 'حساب مبدأ'}
              <select
                className="block w-full rounded border p-2"
                value={accountId}
                disabled={busy || uncertain}
                onChange={(event) => {
                  if (advance) change(emptyBankSelection);
                  setAccountId(event.target.value);
                }}
              >
                <option value="">انتخاب حساب</option>
                {accounts
                  .filter(
                    (account) =>
                      account.branchId === item.branchReference &&
                      account.currencyCode === item.amount?.currencyCode &&
                      account.isActive,
                  )
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.title}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {!foreignPayment &&
            !detail?.kind.startsWith('PETTY_CASH_') &&
            !(advance && uncertain) &&
            bankPayee && (
              <BrokerPaymentControls
                item={item}
                exchange={false}
                direct={true}
                office=""
                amount={amount}
                rate="1"
                date=""
                selection={selection}
                change={change}
                {...(advance && { onVerifiedPayee: setVerifiedPayee })}
                selectTransfer={() => {}}
              />
            )}
          <label>
            روش پرداخت
            <select
              className="block w-full rounded border p-2"
              value={methodId}
              disabled={busy || uncertain}
              onChange={(event) => {
                if (advance) change(emptyBankSelection);
                setMethodId(event.target.value);
              }}
            >
              <option value="">انتخاب روش</option>
              {(detail?.kind === 'PETTY_CASH_RETURN'
                ? receiptMethods
                : methods
              ).map((method) => (
                <option key={method.id} value={method.id}>
                  {method.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            شماره رسید / مرجع
            <Input
              value={reference}
              maxLength={advance ? 160 : undefined}
              disabled={busy || uncertain}
              onChange={(event) => setReference(event.target.value)}
            />
          </label>
          {advance && (
            <label className="grid gap-1">
              زمان واقعی پرداخت به وقت تهران
              <DatePicker
                withinDialog
                includeTime
                required
                aria-label="زمان واقعی پرداخت به وقت تهران"
                disabled={busy || uncertain}
                value={paidAt}
                onChange={setPaidAt}
              />
            </label>
          )}
          {advanceInput?.error && <p role="alert">{advanceInput.error}</p>}
          {detail.missionFinance && item.branchReference && (
            <>
              <label>
                زمان واقعی پرداخت
                <DatePicker includeTime value={paidAt} onChange={setPaidAt} />
              </label>
              <FinanceBoundProof
                key={detail.version}
                branchId={item.branchReference}
                sourceType="finance_mission_payment"
                sourceId={item.sourceReference}
                onSelect={setProof}
              />
            </>
          )}
          <Button
            disabled={
              actionDisabled ||
              (advance &&
                (!advanceInput?.transferAt ||
                  (bankPayee &&
                    (!selection.beneficiaryId ||
                      verifiedPayee !== selection.beneficiaryId)))) ||
              (detail.missionFinance &&
                (!proof || !paidAt || !reference.trim())) ||
              !amount ||
              !(foreignPayment ? payingSupplierId : accountId) ||
              !methodId
            }
            onClick={() => void act('PAY')}
          >
            {busy
              ? 'در حال ثبت…'
              : detail?.kind === 'PETTY_CASH_RETURN'
                ? 'تأیید دستی دریافت وجه برگشتی'
                : 'ثبت پرداخت جزئی یا تسویه'}
          </Button>
        </div>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {advance && uncertain && !busy && (
        <Button
          onClick={() => {
            const previous = attempt.current;
            if (previous) void act(previous.action, previous.originalPaymentId);
          }}
        >
          پیگیری نتیجه عملیات قبلی
        </Button>
      )}
      <ol>
        {detail?.revisions.map((revision) => (
          <li key={revision.id}>
            {actionLabels[revision.action] ?? revision.action} —{' '}
            {revision.reason} —{' '}
            {new Date(revision.createdAt).toLocaleString('fa-IR', {
              timeZone: 'Asia/Tehran',
            })}
          </li>
        ))}
      </ol>
      <FinanceHistoryPanel
        requestId={item.sourceReference}
        source="OPERATIONAL"
        compact
      />
    </div>
  );
}
