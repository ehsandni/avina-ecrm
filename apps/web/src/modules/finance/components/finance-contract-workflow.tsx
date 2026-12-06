'use client';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BANK_CHECK_ACTIONS,
  type TreasuryCheckType,
  FINANCE_AUTHORIZATION_TYPES,
  type FinanceAuthorizationType,
  type FinanceContractWorkflowView,
  type FinanceWorkflowCheckInput,
  type FinanceCheckCommand,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-controls';
import { DatePicker } from '@/components/ui/date-picker';
import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { apiRequest, financeInboxApi } from '../api/finance-inbox-api';
import { useFinanceFiscalContext } from '../finance-fiscal-context';
import { masterDataApi } from '@/modules/master-data/api/client';
import { FinanceBoundProof } from './finance-bound-proof';
const labels: Record<FinanceAuthorizationType, string> = {
  RESERVATION_START: 'شروع رزرواسیون',
  RESERVATION_WITHOUT_DEPOSIT: 'رزرواسیون بدون پیش‌پرداخت',
  INSTALLMENTS_WITHOUT_DEPOSIT: 'اقساط بدون پیش‌پرداخت',
  DOCUMENT_ISSUE: 'صدور مدارک',
  DOCUMENT_RELEASE: 'آزادسازی مدارک',
  CHECK_DEADLINE_EXTENSION: 'تمدید مهلت چک',
  TRAVEL_WITHOUT_ORIGINAL: 'ادامه سفر باوجود نرسیدن اصل چک',
  CANCELLATION: 'کنسلی',
  REACTIVATION: 'فعال‌سازی مجدد',
};
const actionLabels: Record<FinanceCheckCommand['action'], string> = {
  ISSUED: 'صدور چک شرکت',
  HANDED_OVER: 'تحویل به ذی‌نفع',
  DEPOSITED: 'واگذاری به بانک',
  PARTIALLY_CLEARED: 'وصول جزئی',
  CLEARED: 'وصول کامل',
  BANK_DEBIT: 'برداشت واقعی بانک',
  BOUNCED: 'برگشت بانکی',
  IMAGE_APPROVED: 'تأیید تصویر',
  IMAGE_REJECTED: 'رد تصویر',
  ORIGINAL_RECEIVED: 'ثبت دریافت فیزیکی',
  ORIGINAL_APPROVED: 'تأیید اصل چک',
  ORIGINAL_REJECTED: 'رد اصل چک',
  RETURNED: 'عودت چک',
  CANCELLED: 'ابطال چک',
};
const statuses = {
  NOT_REQUIRED: 'تضمین لازم نیست',
  CORRECTION_REQUIRED: 'تضمین نیازمند اصلاح است',
  IMAGES_PENDING: 'در انتظار بررسی تصاویر',
  ORIGINALS_PENDING: 'در انتظار دریافت اصل چک',
  FINANCE_REVIEW_PENDING: 'اصل چک دریافت شده؛ در انتظار بررسی مالی',
  COMPLETE: 'تضامین تکمیل شده',
  OVERDUE: 'مهلت گذشته؛ نیازمند پیگیری مالی',
};
const emptyCheck: FinanceWorkflowCheckInput = {
  bankId: '',
  number: '',
  issuer: '',
  beneficiary: '',
  amount: '',
  currencyCode: 'IRR',
  issueDate: '',
  dueDate: '',
  location: '',
  description: '',
};
function CheckBranch({
  bankId,
  value,
  onChange,
}: {
  bankId: string;
  value: string;
  onChange: (s: string) => void;
}) {
  const [search, setSearch] = useState('');
  const branches = useQuery({
    queryKey: ['check-branches', bankId, search],
    enabled: !!bankId,
    queryFn: () =>
      masterDataApi.list('bank-branches', {
        bankId,
        search,
        status: 'active',
        sortBy: 'name',
        sortDirection: 'asc',
        page: 1,
        pageSize: 50,
      }),
  });
  return (
    <label>
      شعبه بانک
      <Input
        aria-label="جست‌وجوی شعبه بانک"
        disabled={!bankId}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <select
        className="block border p-2"
        value={value}
        disabled={!bankId}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">انتخاب شعبه</option>
        {branches.data?.data.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name} · {b.code}
          </option>
        ))}
      </select>
    </label>
  );
}
const checkTypes = {
  GUARANTEE: 'ضمانت',
  RECEIVABLE: 'دریافتی مشتری',
  PAYABLE: 'پرداختی شرکت',
};
export function FinanceContractWorkflowPanel({
  contractId,
}: {
  contractId: string;
}) {
  const fiscal = useFinanceFiscalContext(),
    permissions = useAccessPermissions();
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [reason, setReason] = useState('');
  const [type, setType] =
      useState<FinanceAuthorizationType>('RESERVATION_START'),
    [expiry, setExpiry] = useState('');
  const [checks, setChecks] = useState<FinanceWorkflowCheckInput[]>([]),
    [physicalAt, setPhysicalAt] = useState(''),
    [replacementId, setReplacementId] = useState<string | null>(null);
  const [instrument, setInstrument] = useState<TreasuryCheckType | 'GUARANTEE'>(
      'GUARANTEE',
    ),
    [sourceId, setSourceId] = useState(''),
    [bankAmount, setBankAmount] = useState('');
  const [proofs, setProofs] = useState<
    Record<string, { documentId: string; documentVersionId: string }>
  >({});
  const [bankSources, setBankSources] = useState<Record<string, string>>({});
  const pending = useRef<{ key: string; operationId: string } | null>(null);
  const query = useQuery({
    queryKey: ['finance-contract-workflow', fiscal?.key, contractId],
    queryFn: () =>
      apiRequest<{ data: FinanceContractWorkflowView }>(
        `/finance/contract-workflow/${contractId}`,
      ),
    enabled: !fiscal?.loading,
  });
  const banks = useQuery({
    queryKey: ['finance-workflow-banks'],
    queryFn: () => financeInboxApi.banks(),
  });
  const view = query.data?.data;
  async function command(path: string, input: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    const key = JSON.stringify([path, input]);
    if (pending.current?.key !== key)
      pending.current = { key, operationId: crypto.randomUUID() };
    try {
      await apiRequest(path, {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          operationId: pending.current.operationId,
        }),
      });
      pending.current = null;
      setChecks([]);
      setReplacementId(null);
      setError('');
      setProofs({});
      setReason('');
      setPhysicalAt('');
      setBankAmount('');
      setBankSources({});
      await query.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'عملیات ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }
  if (query.isPending) return <p role="status">در حال دریافت گردش مالی…</p>;
  if (query.error) return <p role="alert">{query.error.message}</p>;
  if (!view) return null;
  return (
    <section
      className="space-y-4 rounded-xl border p-3"
      aria-label="مجوزها و تضامین قرارداد"
    >
      <h4 className="font-bold">مجوزها و تضامین قرارداد</h4>
      {view.balances.map((balance) => (
        <p key={balance.currencyCode}>
          دریافت تأییدشده {formatSalesMoney(balance.confirmedPaid)} · ماندهٔ
          قرارداد {formatSalesMoney(balance.outstanding)} {balance.currencyCode}
        </p>
      ))}
      <p>
        رزرواسیون {view.reservationAllowed ? 'مجاز' : 'در انتظار تأیید'} · صدور
        مدارک {view.issueAllowed ? 'مجاز' : 'در انتظار تأیید'} · تحویل مدارک{' '}
        {view.releaseAllowed ? 'مجاز' : 'قفل'}
      </p>
      <p>
        {statuses[view.guaranteeStatus]}
        {view.deadlineAt &&
          ' · مهلت ' + new Date(view.deadlineAt).toLocaleString('fa-IR')}
      </p>
      {view.originalsReceivedOnTime && (
        <p>دریافت اصل چک‌ها در مهلت ثبت شده است.</p>
      )}
      {view.blockers.map((message) => (
        <p key={message}>{message}</p>
      ))}
      <label className="grid gap-1">
        علت اقدام
        <Textarea
          value={reason}
          maxLength={2000}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {permissions?.includes('finance.financial_release.approve') && (
        <div className="space-y-2 rounded-md border p-3">
          <label>
            نوع مجوز
            <select
              className="block rounded-md border p-2"
              value={type}
              onChange={(e) =>
                setType(e.target.value as FinanceAuthorizationType)
              }
            >
              {FINANCE_AUTHORIZATION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {labels[t]}
                </option>
              ))}
            </select>
          </label>
          <label>
            پایان اعتبار یا مهلت جدید
            <DatePicker includeTime value={expiry} onChange={setExpiry} />
          </label>
          {(['GRANT', 'REVOKE'] as const).map((action) => (
            <Button
              className="m-1"
              key={action}
              type="button"
              disabled={busy || !reason.trim()}
              variant={action === 'GRANT' ? 'primary' : 'secondary'}
              onClick={() =>
                void command(
                  `/finance/contract-workflow/${contractId}/authorizations`,
                  {
                    type,
                    action,
                    reason,
                    expiresAt: action === 'GRANT' ? expiry || null : null,
                    contractVersion: view.contractVersion,
                    expectedVersion:
                      view.authorizations.find((a) => a.type === type)
                        ?.version ?? 0,
                  },
                )
              }
            >
              {action === 'GRANT' ? 'صدور مجوز' : 'لغو مجوز'}
            </Button>
          ))}
        </div>
      )}
      {view.authorizations.length > 0 && (
        <details>
          <summary>تاریخچه مجوزها</summary>
          {view.authorizations.map((a) => (
            <p key={a.id}>
              {labels[a.type]} · {a.action === 'GRANT' ? 'صادر شد' : 'لغو شد'} ·{' '}
              {a.reason} · {new Date(a.createdAt).toLocaleString('fa-IR')}
            </p>
          ))}
        </details>
      )}
      {permissions?.includes('finance.request.manage') && (
        <>
          <label>
            نوع چک
            <select
              className="block border p-2"
              disabled={!!checks.length}
              value={instrument}
              onChange={(e) => {
                setInstrument(e.target.value as typeof instrument);
                setSourceId('');
              }}
            >
              {Object.entries(checkTypes).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {instrument !== 'GUARANTEE' && !replacementId && (
            <label>
              {instrument === 'RECEIVABLE' ? 'ردیف دریافت چکی' : 'خرید مرتبط'}
              <select
                className="block border p-2"
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
              >
                <option value="">انتخاب ردیف</option>
                {view.checkSources
                  .filter((r) => r.type === instrument)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label} · {r.amount} {r.currencyCode}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={
              busy ||
              (instrument === 'GUARANTEE'
                ? !view.canRegisterGuarantees
                : !sourceId || !!checks.length) ||
              Boolean(replacementId)
            }
            onClick={() => {
              const src = view.checkSources.find((r) => r.id === sourceId);
              setChecks([
                ...checks,
                {
                  ...emptyCheck,
                  ...(src
                    ? { amount: src.amount, currencyCode: src.currencyCode }
                    : {}),
                },
              ]);
            }}
          >
            افزودن چک
          </Button>
          {checks.map((check, index) => {
            const patch = (value: Partial<FinanceWorkflowCheckInput>) =>
              setChecks(
                checks.map((c, i) => (i === index ? { ...c, ...value } : c)),
              );
            return (
              <fieldset
                className="grid gap-2 rounded-md border p-3 sm:grid-cols-2"
                key={index}
              >
                <legend>مشخصات چک {index + 1}</legend>
                <label>
                  بانک
                  <select
                    className="block border p-2"
                    value={check.bankId}
                    onChange={(e) =>
                      patch({ bankId: e.target.value, bankBranchId: null })
                    }
                  >
                    <option value="">انتخاب بانک</option>
                    {banks.data?.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <CheckBranch
                  bankId={check.bankId}
                  value={check.bankBranchId ?? ''}
                  onChange={(bankBranchId) => patch({ bankBranchId })}
                />
                {(
                  [
                    'number',
                    'secureIdentifier',
                    'issuer',
                    'beneficiary',
                    'currencyCode',
                    'location',
                    'description',
                  ] as const
                ).map((field) => (
                  <label key={field}>
                    {
                      {
                        number: 'شماره چک',
                        secureIdentifier: 'شناسه صیادی',
                        issuer: 'صادرکننده',
                        beneficiary: 'ذی‌نفع',
                        currencyCode: 'ارز',
                        location: 'محل نگهداری',
                        description: 'شرح',
                      }[field]
                    }
                    <Input
                      value={check[field] ?? ''}
                      onChange={(e) => patch({ [field]: e.target.value })}
                    />
                  </label>
                ))}
                <label>
                  مبلغ
                  <MoneyInput
                    value={check.amount}
                    onValueChange={(amount) => patch({ amount })}
                  />
                </label>
                <label>
                  تاریخ صدور
                  <DatePicker
                    value={check.issueDate}
                    onChange={(issueDate) => patch({ issueDate })}
                  />
                </label>
                <label>
                  سررسید
                  <DatePicker
                    value={check.dueDate}
                    onChange={(dueDate) => patch({ dueDate })}
                  />
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setChecks(checks.filter((_, i) => i !== index))
                  }
                >
                  حذف ردیف
                </Button>
              </fieldset>
            );
          })}
          {checks.length > 0 && (
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                void command(
                  replacementId
                    ? `/finance/contract-workflow/checks/${replacementId}/replacement`
                    : `/finance/contract-workflow/${contractId}/${instrument === 'GUARANTEE' ? 'guarantees' : 'instruments'}`,
                  replacementId
                    ? {
                        expectedVersion: view.checks.find(
                          (c) => c.id === replacementId,
                        )!.version,
                        reason,
                        check: checks[0],
                      }
                    : instrument === 'GUARANTEE'
                      ? { contractVersion: view.contractVersion, checks }
                      : {
                          contractVersion: view.contractVersion,
                          type: instrument,
                          sourceId,
                          check: checks[0],
                        },
                )
              }
            >
              {replacementId ? 'ثبت چک جایگزین' : 'ثبت چک'}
            </Button>
          )}
          {view.checks.some((c) => c.type !== 'GUARANTEE') && (
            <label>
              مبلغ وصول یا برداشت واقعی
              <MoneyInput value={bankAmount} onValueChange={setBankAmount} />
            </label>
          )}
          {view.checks.length > 0 && (
            <label>
              زمان واقعی دریافت یا رخداد بانکی
              <DatePicker
                includeTime
                value={physicalAt}
                onChange={setPhysicalAt}
              />
            </label>
          )}
        </>
      )}
      {view.checks.map((check) => (
        <section key={check.id} className="space-y-2 rounded-md border p-3">
          <p>
            چک {checkTypes[check.type as keyof typeof checkTypes]}{' '}
            {check.number} ·{' '}
            <bdi>
              {formatSalesMoney(check.amount)} {check.currencyCode}
            </bdi>{' '}
            · تصویر{' '}
            {check.imageStatus === 'APPROVED'
              ? 'تأییدشده'
              : check.imageStatus === 'REJECTED'
                ? 'ردشده'
                : 'در انتظار بررسی'}
          </p>
          <p>
            اصل چک {check.originalReceivedAt ? 'دریافت شده' : 'دریافت نشده'} ·
            بررسی اصل{' '}
            {check.originalStatus === 'APPROVED'
              ? 'تأییدشده'
              : check.originalStatus === 'REJECTED'
                ? 'ردشده'
                : 'در انتظار بررسی'}
          </p>
          <p>
            {check.description} · {check.location}
          </p>
          <details>
            <summary>تاریخچه چک</summary>
            {check.history.map((e) => (
              <p key={e.version}>
                {actionLabels[e.action as FinanceCheckCommand['action']] ??
                  (
                    { REGISTERED: 'ثبت', REPLACED: 'تعویض' } as Record<
                      string,
                      string
                    >
                  )[e.action]}{' '}
                · {new Date(e.occurredAt).toLocaleString('fa-IR')} · {e.reason}{' '}
                {e.amount}
                {e.statementSequence != null &&
                  ' · ردیف صورتحساب ' + e.statementSequence}
              </p>
            ))}
          </details>
          {permissions?.includes('finance.request.manage') &&
            !['REPLACED', 'CANCELLED', 'RETURNED', 'CLEARED'].includes(
              check.status,
            ) && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setInstrument(check.type as typeof instrument);
                    setReplacementId(check.id);
                    setChecks([{ ...emptyCheck }]);
                  }}
                >
                  تعویض چک
                </Button>
                <FinanceBoundProof
                  branchId={view.branchId}
                  sourceType="finance_check"
                  sourceId={check.id}
                  onSelect={(proof) =>
                    setProofs({ ...proofs, [check.id]: proof })
                  }
                />
                {check.settlesByMovement &&
                  permissions.includes('finance.receipt.approve') && (
                    <label className="grid gap-1">
                      {check.type === 'PAYABLE'
                        ? 'پرداخت ثبت‌شدهٔ خرید با مرجع شماره چک یا شناسه صیادی'
                        : 'حساب بانکی دریافت‌کننده وجه چک'}
                      <select
                        className="border p-2"
                        value={bankSources[check.id] ?? ''}
                        onChange={(e) => {
                          setBankSources({
                            ...bankSources,
                            [check.id]: e.target.value,
                          });
                          const p = check.supplierPayments.find(
                            (p) => p.id === e.target.value,
                          );
                          if (p) {
                            setBankAmount(p.amount);
                            setPhysicalAt(p.transferAt);
                          }
                        }}
                      >
                        <option value="">انتخاب کنید</option>
                        {check.type === 'PAYABLE'
                          ? check.supplierPayments.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.reference} · {formatSalesMoney(p.amount)} ·{' '}
                                {new Date(p.transferAt).toLocaleDateString(
                                  'fa-IR',
                                )}
                              </option>
                            ))
                          : view.collectionAccounts
                              .filter(
                                (a) => a.currencyCode === check.currencyCode,
                              )
                              .map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.title} · {a.currencyCode}
                                </option>
                              ))}
                      </select>
                    </label>
                  )}
                <div className="flex flex-wrap gap-2">
                  {(
                    Object.keys(actionLabels) as FinanceCheckCommand['action'][]
                  )
                    .filter(
                      (action) =>
                        !BANK_CHECK_ACTIONS.some((a) => a === action) ||
                        (permissions.includes('finance.receipt.approve') &&
                          (check.type === 'PAYABLE'
                            ? [
                                'ISSUED',
                                'HANDED_OVER',
                                'BANK_DEBIT',
                                'BOUNCED',
                              ].includes(action)
                            : check.type === 'RECEIVABLE' &&
                              [
                                'DEPOSITED',
                                'PARTIALLY_CLEARED',
                                'CLEARED',
                                'BOUNCED',
                              ].includes(action))),
                    )
                    .map((action) => (
                      <Button
                        type="button"
                        variant="secondary"
                        key={action}
                        disabled={
                          busy ||
                          !reason.trim() ||
                          ([
                            'BANK_DEBIT',
                            'CLEARED',
                            'PARTIALLY_CLEARED',
                          ].includes(action) &&
                            (!bankAmount ||
                              (check.settlesByMovement &&
                                !bankSources[check.id]))) ||
                          ((action.includes('APPROVED') ||
                            action.includes('REJECTED')) &&
                            !permissions.includes('finance.receipt.approve')) ||
                          (BANK_CHECK_ACTIONS.some((a) => a === action) &&
                            (!proofs[check.id] || !physicalAt)) ||
                          (action.startsWith('IMAGE_') && !proofs[check.id]) ||
                          (action === 'ORIGINAL_RECEIVED' && !physicalAt)
                        }
                        onClick={() =>
                          void command(
                            `/finance/contract-workflow/checks/${check.id}/decisions`,
                            {
                              expectedVersion: check.version,
                              action,
                              reason,
                              ...([
                                'BANK_DEBIT',
                                'CLEARED',
                                'PARTIALLY_CLEARED',
                              ].includes(action)
                                ? {
                                    amount: bankAmount,
                                    ...(check.settlesByMovement
                                      ? check.type === 'PAYABLE'
                                        ? {
                                            supplierPaymentId:
                                              bankSources[check.id],
                                          }
                                        : {
                                            bankAccountId:
                                              bankSources[check.id],
                                          }
                                      : {}),
                                  }
                                : {}),
                              ...(action === 'ORIGINAL_RECEIVED' ||
                              BANK_CHECK_ACTIONS.some((a) => a === action)
                                ? { occurredAt: physicalAt }
                                : {}),
                              ...(action.startsWith('IMAGE_') ||
                              BANK_CHECK_ACTIONS.some((a) => a === action)
                                ? proofs[check.id]
                                : {}),
                            },
                          )
                        }
                      >
                        {actionLabels[action]}
                      </Button>
                    ))}
                </div>
              </>
            )}
        </section>
      ))}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
