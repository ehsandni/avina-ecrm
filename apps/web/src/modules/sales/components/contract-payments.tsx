'use client';
import { RECEIPT_FILE_ACCEPT, receiptFileSupported } from '@nora/contracts';
import {
  paymentReceiptsApi,
  type PaymentReceiptEntry,
} from '../api/payment-receipts';
import { validatePaymentEvidenceFile } from '../model/payment-evidence';
import { DocumentsApiError } from '@/modules/documents/api/client';
import { showActionFailure, showToast } from '@/components/ui/toast';

import { canSelfServeSalesContract } from '@nora/contracts';
import { useAccessActor } from '@/modules/iam/access-context';
import { currencySymbol } from '@/lib/currency-symbol';
import { SalesThemedSelect } from './sales-themed-select';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { PaymentDocuments } from './payment-documents';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  MasterDataRecord,
  SalesBalance,
  SalesContractDetail,
  SalesPaymentInput,
  SalesPaymentMethod,
  SalesPaymentAccountV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { SalesDatePicker as DatePicker } from './sales-date-picker';
import { FormField, Input } from '@/components/ui/form-controls';
import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import { Alert } from '@/components/ui/surfaces';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/overlays';
import { salesApi } from '../api/client';
import { loadPaymentCurrencies } from '../api/payment-currencies';
import {
  defaultSalesCurrency,
  salesCurrencyOptions,
  validateSalesCurrencySelection,
} from './sales-currency-select';
import { calculateContractPaymentShare } from '../model/contract-payment-share';
import {
  paymentDestinationIsRequired,
  paymentDestinationIsValid,
} from '../model/payment-destination';

const empty: SalesPaymentInput = {
  amount: '',
  currencyCode: '',
  method: 'BANK_TRANSFER',
  dueAt: '',
};
export function ContractPaymentAccountSelect({
  method,
  accounts,
  currencyCode,
  value,
  onChange,
}: {
  method?: SalesPaymentMethod;
  accounts: readonly SalesPaymentAccountV1[];
  currencyCode: string;
  value: string;
  onChange: (value: string) => void;
}) {
  if (method === 'CASH') return null;
  const required = paymentDestinationIsRequired({ method, currencyCode });
  const eligible = accounts.filter(
    (account) => account.currencyCode === currencyCode,
  );
  const selected = eligible.find((account) => account.id === value);
  const accountLabel = (account: SalesPaymentAccountV1) => (
    <span className="flex min-w-0 flex-col gap-1 whitespace-normal text-start">
      <span className="font-medium">
        {[account.bankName, account.title].filter(Boolean).join(' · ')}
      </span>
      {(
        [
          ['شماره حساب', account.accountNumber],
          ['شماره کارت', account.cardNumber],
          ['شماره شبا', account.iban],
        ] as const
      ).map(([label, number]) =>
        number ? (
          <span key={label} className="text-xs">
            {label}:{' '}
            <bdi dir="ltr" className="break-all font-mono">
              {number}
            </bdi>
          </span>
        ) : null,
      )}
      {!account.accountNumber &&
      !account.cardNumber &&
      !account.iban &&
      account.maskedIdentifier ? (
        <bdi dir="ltr">{account.maskedIdentifier}</bdi>
      ) : null}
    </span>
  );
  return (
    <FormField label="حساب مقصد پرداخت" required={required}>
      <SearchCombobox
        label="حساب مقصد پرداخت"
        placeholder="انتخاب حساب مقصد"
        required={required}
        value={value}
        disabled={!eligible.length}
        onValueChange={onChange}
        options={[
          { value: '', label: 'انتخاب حساب مقصد' },
          ...eligible.map((account) => ({
            value: account.id,
            label: accountLabel(account),
          })),
        ]}
      />
      {selected ? (
        <div className="mt-2 rounded-xl border border-input bg-surface p-3">
          {accountLabel(selected)}
        </div>
      ) : null}
      {!eligible.length ? (
        <p role="status" className="text-sm text-muted-foreground">
          حساب فعالی برای ارز پرداخت در این شعبه موجود نیست.
        </p>
      ) : null}
    </FormField>
  );
}
export function ContractPaymentCurrencySelect({
  currencies,
  value,
  onChange,
}: {
  currencies: readonly MasterDataRecord[];
  value: string;
  onChange: (value: string) => void;
}) {
  const options = salesCurrencyOptions(currencies);
  return (
    <FormField label="ارز" required>
      <SalesThemedSelect
        label="ارز پرداخت"
        required
        disabled={!options.length}
        value={value}
        onValueChange={onChange}
        options={[
          { value: '', label: 'انتخاب ارز' },
          ...options.map((option) => ({
            value: option.id,
            label: option.name,
          })),
        ]}
      />
      {!options.length ? (
        <p role="status" className="text-xs text-muted-foreground">
          فهرست ارزهای فعال در دسترس نیست.
        </p>
      ) : null}
    </FormField>
  );
}

const paymentMoney = (amount: string, currencyCode: string) =>
  `${formatSalesMoney(amount)} ${currencySymbol(currencyCode)}`;

export function ContractPaymentShareSummary({
  balances,
  currencyCode,
  amount,
}: {
  balances: readonly SalesBalance[];
  currencyCode: string;
  amount: string;
}) {
  const balance = balances.find((item) => item.currencyCode === currencyCode);
  if (!currencyCode)
    return (
      <p className="md:col-span-2 text-sm text-muted-foreground">
        برای مشاهده سهم پرداخت، ابتدا ارز را انتخاب کنید.
      </p>
    );
  if (!balance)
    return (
      <Alert
        tone="warning"
        title={`برای ارز ${currencySymbol(currencyCode)} مبلغی در قرارداد ثبت نشده است.`}
        className="md:col-span-2"
      />
    );
  const share = calculateContractPaymentShare(balance, amount);
  return (
    <section
      aria-label="خلاصه مبلغ پرداخت"
      className="md:col-span-2 rounded-2xl border border-primary/20 bg-primary/5 p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <strong>خلاصه مبلغ این پرداخت</strong>
        <span className="text-xs text-muted-foreground">
          همه مبالغ به {currencySymbol(currencyCode ?? '')}
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl bg-background p-3 shadow-sm">
          <span className="text-xs text-muted-foreground">مبلغ کل قرارداد</span>
          <p className="mt-1 font-semibold">
            {paymentMoney(balance.amount, currencyCode)}
          </p>
        </div>
        <div className="rounded-xl bg-background p-3 shadow-sm">
          <span className="text-xs text-muted-foreground">تأییدشده مالی</span>
          <p className="mt-1 font-semibold">
            {paymentMoney(balance.confirmedPaid, currencyCode)}
          </p>
          {balance.pendingFinance !== '0' ? (
            <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
              در انتظار مالی:{' '}
              {paymentMoney(balance.pendingFinance, currencyCode)}
            </p>
          ) : null}
        </div>
        <div className="rounded-xl bg-background p-3 shadow-sm">
          <span className="text-xs text-muted-foreground">مبلغ این پرداخت</span>
          <p className="mt-1 font-semibold">
            {share.entered === null
              ? '—'
              : paymentMoney(share.entered, currencyCode)}
          </p>
          <p className="mt-1 text-xs text-primary">
            {share.percentOfTotal === null
              ? 'مبلغ را وارد کنید'
              : `${share.percentOfTotal}٪ از کل قرارداد`}
          </p>
        </div>
        <div className="rounded-xl bg-background p-3 shadow-sm">
          <span className="text-xs text-muted-foreground">
            مانده پس از تأیید این پرداخت
          </span>
          <p className="mt-1 font-semibold">
            {paymentMoney(share.remainingAfterConfirmation, currencyCode)}
          </p>
          {share.overpayment !== '0' ? (
            <p role="alert" className="mt-1 text-xs text-destructive">
              مازاد بر مانده: {paymentMoney(share.overpayment, currencyCode)}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function ContractPayments({
  id,
  onClose,
  onSaved,
  onSearchContracts,
}: {
  id: string;
  onClose: () => void;
  onSaved: () => void;
  onSearchContracts: (reference: string) => void;
}) {
  const actor = useAccessActor();
  const [contract, setContract] = useState<SalesContractDetail | null>(null);
  const selfService = Boolean(
    actor && contract && canSelfServeSalesContract(actor, contract),
  );
  const [payment, setPayment] = useState(empty);
  const [accounts, setAccounts] = useState<readonly SalesPaymentAccountV1[]>(
    [],
  );
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountsError, setAccountsError] = useState('');
  const [accountsRetry, setAccountsRetry] = useState(0);
  const [banks, setBanks] = useState<readonly MasterDataRecord[]>([]);
  const [currencies, setCurrencies] = useState<readonly MasterDataRecord[]>([]);
  const [currencyLoading, setCurrencyLoading] = useState(true);
  const [currencyError, setCurrencyError] = useState('');
  const [currencyRetry, setCurrencyRetry] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [referenceSearch, setReferenceSearch] = useState('');
  const [receiptPaymentId, setReceiptPaymentId] = useState('');
  const [adding, setAdding] = useState(false);
  const [savedPaymentId, setSavedPaymentId] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptUnknown, setReceiptUnknown] = useState(false);
  const [receiptEntries, setReceiptEntries] = useState<PaymentReceiptEntry[]>(
    [],
  );
  const attempt = useRef({ fingerprint: '', key: '' });
  useEffect(() => {
    if (!adding) return;
    let active = true;
    void salesApi
      .paymentAccounts(id)
      .then((response) => {
        if (active) setAccounts(response.data);
      })
      .catch(() => {
        if (active)
          setAccountsError(
            'دریافت حساب‌های مقصد ناموفق بود؛ دوباره تلاش کنید.',
          );
      })
      .finally(() => {
        if (active) setAccountsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, adding, accountsRetry]);
  const validAccount = paymentDestinationIsValid(
    payment,
    accounts,
    accountsLoading,
    accountsError,
  );
  useEffect(() => {
    let active = true;
    void loadPaymentCurrencies()
      .then((records) => {
        if (!active) return;
        setCurrencies(records);
        setPayment((current) => ({
          ...current,
          currencyCode: salesCurrencyOptions(records).some(
            (option) => option.id === current.currencyCode,
          )
            ? current.currencyCode
            : defaultSalesCurrency(records),
        }));
      })
      .catch(() => {
        if (active)
          setCurrencyError('دریافت فهرست ارزها ناموفق بود؛ دوباره تلاش کنید.');
      })
      .finally(() => {
        if (active) setCurrencyLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, currencyRetry]);
  const validCurrency =
    !currencyLoading &&
    !currencyError &&
    salesCurrencyOptions(currencies).some(
      (option) => option.id === payment.currencyCode,
    );
  useEffect(() => {
    let active = true;
    void paymentReceiptsApi
      .entries(id)
      .then((r) => {
        if (active) setReceiptEntries(r.data);
      })
      .catch(() => {
        if (active) setError('دریافت مدارک ناموفق بود.');
      });
    void salesApi
      .detail(id)
      .then((response) => {
        if (active) setContract(response.data);
      })
      .catch(() => {
        if (active) setError('دریافت پرداخت‌ها ناموفق بود.');
      });
    void salesApi
      .listReferences('banks', {
        search: '',
        status: 'active',
        sortBy: 'name',
        sortDirection: 'asc',
        page: 1,
        pageSize: 100,
      })
      .then((response) => {
        if (active) setBanks(response.data);
      })
      .catch(() => {
        if (active) setError('دریافت بانک‌ها ناموفق بود.');
      });
    return () => {
      active = false;
    };
  }, [id]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!contract || busy || savedPaymentId) return;
    setBusy(true);
    setError('');
    try {
      if (!validCurrency)
        throw new Error('ارز پرداخت را از فهرست ارزهای فعال انتخاب کنید.');
      if (!validAccount) throw new Error('حساب مقصد پرداخت را انتخاب کنید.');
      validateSalesCurrencySelection(
        { priceComponents: [], payments: [payment] },
        currencies,
      );
      const input = {
        ...payment,
        destinationAccountId:
          payment.method === 'CASH'
            ? null
            : payment.destinationAccountId || null,
        dueAt: new Date(payment.dueAt).toISOString(),
        version: contract.version,
      };
      const fingerprint = JSON.stringify(input);
      if (fingerprint !== attempt.current.fingerprint)
        attempt.current = { fingerprint, key: crypto.randomUUID() };
      const response = await salesApi.addPayment(
        id,
        input,
        attempt.current.key,
      );
      setContract(response.data);
      const previousIds = new Set(contract.payments.map((item) => item.id));
      const added = response.data.payments.find(
        (item) => !previousIds.has(item.id),
      );
      if (added) {
        setSavedPaymentId(added.id);
        let receiptComplete = !receiptFile;
        if (receiptFile) {
          let submitted = false;
          try {
            const options = await paymentReceiptsApi.options(id, added.id);
            validatePaymentEvidenceFile(options.data, receiptFile);
            const form = new FormData();
            form.set('file', receiptFile);
            submitted = true;
            await paymentReceiptsApi.upload(id, added.id, form);
            setReceiptFile(null);
            receiptComplete = true;
          } catch (reason) {
            showToast({
              key: 'ثبت پرداخت',
              tone: 'warning',
              title: 'پرداخت ثبت شد',
              description:
                'ثبت مدرک پرداخت تأیید نشد. مدارک قرارداد را بررسی کنید.',
            });
            setError(
              reason instanceof Error
                ? reason.message
                : 'عملیات مدرک ناموفق بود.',
            );
            setReceiptUnknown(
              submitted &&
                !(
                  reason instanceof DocumentsApiError &&
                  reason.status >= 400 &&
                  reason.status < 500 &&
                  reason.status !== 408
                ),
            );
          }
        }
        if (receiptComplete) {
          setAdding(false);
          showToast({
            key: 'ثبت پرداخت',
            tone: 'success',
            title: 'پرداخت ثبت شد',
            description: 'جزئیات پرداخت در قرارداد قابل مشاهده است.',
          });
        }
      } else {
        showToast({
          key: 'ثبت پرداخت',
          tone: 'warning',
          title: 'وضعیت پرداخت',
          description: 'پیش از ثبت مجدد، پرداخت‌های این قرارداد را بررسی کنید.',
        });
      }
      onSaved();
    } catch (reason) {
      showActionFailure('ثبت پرداخت', reason);
      setError(
        reason instanceof Error ? reason.message : 'ثبت پرداخت ناموفق بود.',
      );
    } finally {
      setBusy(false);
    }
  };
  const patchCheck = (
    field: 'bankId' | 'secureIdentifier' | 'ownerName' | 'dueDate',
    value: string,
  ) =>
    setPayment({
      ...payment,
      check: {
        bankId: '',
        secureIdentifier: '',
        ownerName: '',
        dueDate: '',
        ...payment.check,
        [field]: value,
      },
    });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        dir="rtl"
        className="grid max-h-[85dvh] gap-4 overflow-y-auto sm:max-w-3xl"
      >
        {contract?.cancellationProgress && (
          <p role="status">
            {contract.cancellationProgress === 'REQUESTED'
              ? 'درخواست کنسلی در حال بررسی است.'
              : 'کنسلی پس از بررسی مالی تأیید شد.'}
          </p>
        )}
        <DialogTitle className="pe-10">
          پرداخت‌ها و اقساط قرارداد {contract?.contractNumber}
        </DialogTitle>
        {error ? <Alert tone="error" title={error} /> : null}
        <section className="space-y-3 rounded-2xl bg-primary/5 p-4">
          {contract?.balances.map((balance) => (
            <div
              key={balance.currencyCode}
              className="grid gap-3 sm:grid-cols-3"
            >
              {[
                ['مبلغ کل', balance.amount],
                ['پرداخت تأییدشده', balance.confirmedPaid],
                ['مانده', balance.outstanding],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-xl border bg-background p-4"
                >
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="mt-2 text-xl font-bold">
                    <bdi>{formatSalesMoney(value!)}</bdi>{' '}
                    {currencySymbol(balance.currencyCode)}
                  </p>
                </div>
              ))}
            </div>
          ))}
        </section>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (referenceSearch.trim())
              onSearchContracts(referenceSearch.trim());
          }}
        >
          <div className="min-w-48 flex-1">
            <FormField label="جست‌وجوی شماره پیگیری در همه قراردادها">
              <Input
                value={referenceSearch}
                maxLength={160}
                onChange={(event) => setReferenceSearch(event.target.value)}
              />
            </FormField>
          </div>
          <Button
            type="submit"
            variant="outline"
            disabled={!referenceSearch.trim()}
          >
            پیدا کردن قرارداد
          </Button>
        </form>
        {!contract && !error ? (
          <p role="status">در حال دریافت پرداخت‌ها…</p>
        ) : null}
        {contract && !contract.payments.length ? (
          <p>هنوز پرداختی برای این قرارداد ثبت نشده است.</p>
        ) : null}
        {contract?.payments.map((item) => (
          <div
            key={item.id}
            className="grid gap-3 rounded-2xl border border-border bg-muted/20 p-4 shadow-sm sm:grid-cols-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
              <strong className="text-lg text-primary">
                {formatSalesMoney(item.amount)}{' '}
                {currencySymbol(item.currencyCode ?? '')}
              </strong>
              <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                {
                  {
                    FINANCE_CONFIRMED: 'تأییدشده مالی',
                    CHECK_INSTRUMENT: 'چک در گردش خزانه',
                    FINANCE_VOIDED: 'باطل‌شده',
                    FINANCE_REJECTED: 'ردشده توسط مالی',
                    SCHEDULED: 'برنامه‌ریزی‌شده',
                    PENDING_FINANCE_CONFIRMATION: 'در انتظار تأیید مالی',
                  }[item.status]
                }
              </span>
            </div>
            <p>
              شماره پیگیری: <bdi>{item.paymentReference || 'ثبت نشده'}</bdi>
            </p>
            {item.destinationAccountTitle ? (
              <p>حساب مقصد پرداخت: {item.destinationAccountTitle}</p>
            ) : null}
            <p>
              سررسید: {new Date(item.dueAt).toLocaleDateString('fa-IR')}
              {item.check ? ` · تاریخ چک: ${item.check.dueDate}` : ''}
            </p>
            {item.financeDecisionReason ? (
              <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                توضیح مالی: {item.financeDecisionReason}
              </p>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => {
                setReceiptPaymentId(item.id);
              }}
            >
              آپلود رسید / مشاهده مدارک
            </Button>
            {receiptPaymentId === item.id && contract ? (
              <PaymentDocuments
                key={item.id}
                contract={contract}
                paymentId={item.id}
                expanded
              />
            ) : null}
          </div>
        ))}
        {contract &&
          receiptEntries
            .filter(
              (entry) => !contract.payments.some((p) => p.id === entry.id),
            )
            .map((entry) => (
              <div
                key={entry.id}
                className="grid gap-3 rounded-2xl border border-border bg-muted/20 p-4 shadow-sm sm:grid-cols-2"
              >
                <p>
                  شماره پیگیری:{' '}
                  <bdi>{entry.paymentReference || 'ثبت نشده'}</bdi>
                </p>
                <PaymentDocuments contract={contract} paymentId={entry.id} />
              </div>
            ))}
        <Dialog
          open={adding}
          onOpenChange={(open) => {
            if (busy) return;
            setAdding(open);
            if (open) {
              setAccountsLoading(true);
              setAccountsError('');
              setSavedPaymentId('');
              setReceiptFile(null);
              setReceiptUnknown(false);
              setPayment({
                ...empty,
                currencyCode: defaultSalesCurrency(currencies),
              });
              attempt.current = { fingerprint: '', key: '' };
              setError('');
            }
          }}
        >
          <DialogTrigger asChild>
            <Button
              {...(selfService ? {} : { permission: 'sales.payments.create' })}
              disabled={!contract}
            >
              افزودن پرداخت
            </Button>
          </DialogTrigger>
          <DialogContent
            aria-describedby={undefined}
            dir="rtl"
            className="grid max-h-[85dvh] gap-4 overflow-y-auto sm:max-w-2xl"
          >
            <DialogTitle className="pe-10">
              افزودن پرداخت · {contract?.contractNumber}
            </DialogTitle>
            {error ? <Alert tone="error" title={error} /> : null}
            {savedPaymentId ? (
              <p role="status" className="rounded-xl bg-primary/10 p-3">
                پرداخت ثبت شد. اکنون می‌توانید رسید را در زیر بارگذاری کنید.
              </p>
            ) : null}
            <form
              className="grid gap-4 md:grid-cols-2"
              onSubmit={(event) => void submit(event)}
            >
              <ContractPaymentShareSummary
                balances={contract?.balances ?? []}
                currencyCode={payment.currencyCode}
                amount={payment.amount}
              />
              <fieldset
                disabled={busy || !!savedPaymentId}
                className="contents"
              >
                <FormField label="مبلغ" required>
                  <MoneyInput
                    required
                    value={payment.amount}
                    onValueChange={(amount) =>
                      setPayment({ ...payment, amount })
                    }
                  />
                </FormField>
                <div>
                  {currencyLoading ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      در حال دریافت فهرست ارزها…
                    </p>
                  ) : (
                    <ContractPaymentCurrencySelect
                      currencies={currencies}
                      value={payment.currencyCode}
                      onChange={(currencyCode) =>
                        setPayment({
                          ...payment,
                          currencyCode,
                          destinationAccountId: null,
                        })
                      }
                    />
                  )}
                  {!currencyLoading &&
                  (currencyError ||
                    !salesCurrencyOptions(currencies).length) ? (
                    <div className="mt-2 space-y-2">
                      {currencyError ? (
                        <p role="alert" className="text-sm text-destructive">
                          {currencyError}
                        </p>
                      ) : null}
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setCurrencyLoading(true);
                          setCurrencyError('');
                          setCurrencies([]);
                          setCurrencyRetry((value) => value + 1);
                        }}
                      >
                        دریافت دوبارهٔ ارزها
                      </Button>
                    </div>
                  ) : null}
                </div>
                <FormField label="سررسید پرداخت" required>
                  <DatePicker
                    value={payment.dueAt}
                    onChange={(dueAt) => setPayment({ ...payment, dueAt })}
                  />
                </FormField>
                <FormField label="روش پرداخت">
                  <SalesThemedSelect
                    label="روش پرداخت"
                    value={payment.method}
                    onValueChange={(method) =>
                      setPayment({
                        ...payment,
                        check: null,
                        destinationAccountId:
                          method === 'CASH'
                            ? null
                            : payment.destinationAccountId || null,
                        method: method as SalesPaymentMethod,
                      })
                    }
                    options={[
                      { value: 'BANK_TRANSFER', label: 'حواله بانکی' },
                      { value: 'CASH', label: 'نقد' },
                      { value: 'POS', label: 'کارت‌خوان' },
                      { value: 'ONLINE_GATEWAY', label: 'درگاه' },
                      { value: 'CHECK', label: 'چک' },
                    ]}
                  />
                </FormField>
                {payment.method === 'CHECK' ? (
                  <>
                    <FormField label="بانک" required>
                      <SalesThemedSelect
                        label="بانک"
                        required
                        value={payment.check?.bankId ?? ''}
                        onValueChange={(bankId) => patchCheck('bankId', bankId)}
                        options={[
                          { value: '', label: 'انتخاب بانک' },
                          ...banks.map((bank) => ({
                            value: bank.id,
                            label: bank.name,
                          })),
                        ]}
                      />
                    </FormField>
                    <FormField label="شناسه چک" required>
                      <Input
                        required
                        value={payment.check?.secureIdentifier ?? ''}
                        onChange={(event) =>
                          patchCheck('secureIdentifier', event.target.value)
                        }
                      />
                    </FormField>
                    <FormField label="صاحب چک" required>
                      <Input
                        required
                        value={payment.check?.ownerName ?? ''}
                        onChange={(event) =>
                          patchCheck('ownerName', event.target.value)
                        }
                      />
                    </FormField>
                    <FormField label="تاریخ چک" required>
                      <DatePicker
                        value={payment.check?.dueDate ?? ''}
                        onChange={(value) => patchCheck('dueDate', value)}
                      />
                    </FormField>
                  </>
                ) : null}
                <FormField label="شماره پیگیری پرداخت (اختیاری)">
                  <Input
                    dir="ltr"
                    maxLength={160}
                    value={payment.paymentReference ?? ''}
                    onChange={(event) =>
                      setPayment({
                        ...payment,
                        paymentReference: event.target.value,
                      })
                    }
                  />
                </FormField>
                {payment.method === 'CASH' ? null : accountsLoading ? (
                  <p role="status">در حال دریافت حساب‌های مقصد…</p>
                ) : accountsError ? (
                  <div>
                    <Alert tone="error" title={accountsError} />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setAccountsLoading(true);
                        setAccountsError('');
                        setAccountsRetry((value) => value + 1);
                      }}
                    >
                      تلاش مجدد
                    </Button>
                  </div>
                ) : (
                  <ContractPaymentAccountSelect
                    method={payment.method}
                    accounts={accounts}
                    currencyCode={payment.currencyCode}
                    value={payment.destinationAccountId ?? ''}
                    onChange={(destinationAccountId) =>
                      setPayment({ ...payment, destinationAccountId })
                    }
                  />
                )}
                <div className="md:col-span-2">
                  <FormField label="انتخاب فایل مدرک پرداخت">
                    <Input
                      type="file"
                      accept={RECEIPT_FILE_ACCEPT}
                      aria-label="انتخاب فایل مدرک پرداخت"
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null;
                        if (
                          file &&
                          (!receiptFileSupported(file.name, file.type) ||
                            file.size <= 0 ||
                            file.size > 25 * 1024 * 1024)
                        ) {
                          event.target.value = '';
                          setReceiptFile(null);
                          setError(
                            'مدرک باید تصویر، PDF یا فایل Excel و در محدودهٔ حجم مجاز باشد.',
                          );
                        } else {
                          setReceiptFile(file);
                          setError('');
                        }
                      }}
                    />
                  </FormField>
                </div>
              </fieldset>
              <div className="md:col-span-2">
                {adding && savedPaymentId && contract && !busy ? (
                  <PaymentDocuments
                    initialFile={receiptFile}
                    initialUnknown={receiptUnknown}
                    key={savedPaymentId}
                    contract={contract}
                    paymentId={savedPaymentId}
                    expanded
                  />
                ) : null}
              </div>
              {!savedPaymentId ? (
                <Button
                  {...(selfService
                    ? {}
                    : { permission: 'sales.payments.create' })}
                  type="submit"
                  loading={busy}
                  disabled={!contract || !validCurrency || !validAccount}
                >
                  ثبت پرداخت
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAdding(false)}
                >
                  بازگشت به سوابق پرداخت
                </Button>
              )}
            </form>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
