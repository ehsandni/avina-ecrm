import Link from 'next/link';
import { InboxPaymentPanels } from './inbox-payment-panels';
import { useFinanceFiscalContext as useSettlementScope } from '../finance-fiscal-context';
import { FinanceSaleReview } from './finance-sale-review';
import { MissionDetails } from '@/modules/workbench/mission-fields';
import {
  BrokerLedger,
  BrokerPaymentControls,
  emptyBankSelection,
} from './broker-payment-controls';
import { ReceiptVoidDialog } from './receipt-void-dialog';
import { useAccessPermissions } from '@/modules/iam/access-context';
import {
  FinanceContractReadView,
  FinanceSourceReferenceLinks,
} from './finance-source-references';
import {
  RECEIPT_FILE_ACCEPT,
  attachmentMimeType,
  documentMimeTypes,
} from '@nora/contracts';
import { FinanceRequestReceipts } from './finance-request-receipts';
import { PartyReceipts } from './party-receipts';
import {
  initialReceiptAccount,
  receiptAccountLabel,
  declaredReceiptAccountLabel,
  receiptReviewMessage,
} from '../model/receipt-account';
import {
  PurchaseFxSummary,
  PurchaseFxPaymentPreview,
} from '../purchase-fx/purchase-fx';
import { currencySymbol } from '@/lib/currency-symbol';
import { InboxJournals } from './inbox-journals';
import { ContractFinancialSummary } from './contract-financial-summary';
import { ContractProfit } from './contract-profit';
import { HotelPurchaseSavings } from '@/modules/reservations/components/hotel-purchase-savings';
import styles from './finance-inbox.module.css';
import { exchangeOfficesApi } from '../api/exchange-offices-api';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronLeft,
  CircleAlert,
  Clock3,
  FileUp,
  Landmark,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  WalletCards,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isActionablePayment } from '../model/inbox-filters';
import { paymentWithReceipt } from '../model/payment-with-receipt';
import { FinanceExportActions } from './finance-export-actions';
import { FinancePayrollActions } from './finance-payroll-actions';
import type {
  FinanceInboxItemV1,
  FinanceInboxSource,
  FinanceInboxQueryV1,
  FinanceInboxPageV1,
  FinanceBankOptionV1,
  FinancePaymentMethodOptionV1,
  FinanceRequestStatus,
  FinanceSettlementAccountKind,
  FinanceSettlementAccountV1,
  FinanceTicketPaymentCommandV1,
} from '@nora/contracts';

import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import { purchasePaymentActualIrr } from '../purchase-fx/payment-preview';
import {
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui/form-controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { Alert, Badge, Card, EmptyState } from '@/components/ui/surfaces';
import {
  FinanceInboxApiError,
  financeInboxApi,
} from '../api/finance-inbox-api';
import { documentsApi } from '@/modules/documents/api/client';

const sourceLabels: Record<FinanceInboxSource, string> = {
  SALES: 'فروش',
  HR: 'منابع انسانی',
  RESERVATIONS: 'رزرواسیون',
  PURCHASES: 'تنخواه / خرید و تأمین',
  FINANCE: 'درخواست مستقیم مالی',
};
const statusLabels: Partial<Record<FinanceRequestStatus, string>> = {
  RECEIPT_VOIDED: 'باطل‌شده',
  CLOSED: 'بسته‌شده',
  NEW: 'جدید',
  UNDER_REVIEW: 'در حال بررسی',
  APPROVED: 'تأییدشده',
  READY_FOR_PAYMENT: 'آماده پرداخت',
  PAYING: 'پرداخت جزئی',
  PAID: 'تسویه‌شده',
  RECEIPT_CONFIRMED: 'دریافت تأییدشده',
  CORRECTION_REQUIRED: 'نیازمند اصلاح',
  REJECTED: 'ردشده',
  CANCELLED: 'لغوشده',
};
const closed = new Set<FinanceRequestStatus>([
  'CLOSED',
  'APPROVED',
  'PAID',
  'RECEIPT_CONFIRMED',
  'RECEIPT_VOIDED',
  'REJECTED',
  'CANCELLED',
  'RETURNED',
  'CORRECTION_REQUIRED',
]);

const isClosed = (item: FinanceInboxItemV1) =>
  item.status === 'APPROVED'
    ? ['HR_REFERRAL', 'SALE_REVIEW', 'PURCHASE_REVIEW'].includes(item.kind)
    : closed.has(item.status);

function faDate(value: string | null) {
  if (!value) return 'بدون سررسید';
  return new Date(value).toLocaleString('fa-IR', {
    timeZone: 'Asia/Tehran',
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
  });
}

function money(item: FinanceInboxItemV1) {
  if (!item.amount) return 'بدون مبلغ مالی';
  return `${formatSalesMoney(item.amount.amount)} ${currencySymbol(item.amount.currencyCode)}`;
}

function sourceTone(source: FinanceInboxSource) {
  return {
    SALES:
      'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200',
    HR: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-200',
    RESERVATIONS:
      'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-200',
    PURCHASES:
      'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
    FINANCE: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  }[source];
}

export function FinanceInboxLiveWorkspace() {
  const scope = useSettlementScope();
  return <ScopedInbox key={scope?.key} />;
}

function ScopedInbox() {
  const permissions = useAccessPermissions();
  const fiscalScope = useSettlementScope();
  const settlementScope = fiscalScope?.key ?? '';
  const [voidItem, setVoidItem] = useState<FinanceInboxItemV1 | null>(null);
  const supplierPaymentKey = useRef<string | null>(null);
  const uploadedTransferProof = useRef<{
    paymentId: string;
    file: File;
    id: string;
  } | null>(null);
  const ticketCommand = useRef<FinanceTicketPaymentCommandV1 | null>(null);
  const [paymentUncertain, setPaymentUncertain] = useState(false);
  const submitting = useRef(false);
  const hrResponseKey = useRef('');
  const [receiptRetries, setReceiptRetries] = useState<
    { id: string; item: FinanceInboxItemV1; file: File }[]
  >([]);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptError, setReceiptError] = useState('');
  const [receiptEvidence, setReceiptEvidence] = useState<{
    documentId: string;
    versionId: string;
  } | null>(null);
  const [checkAction, setCheckAction] = useState<
    'COLLECTION' | 'GUARANTEE' | 'CLEAR'
  >('COLLECTION');
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    revision: number;
    queryKey: string;
    data: FinanceInboxPageV1 | null;
    error: string;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [fiscalBucket, setFiscalBucket] = useState<'CURRENT' | 'CARRY_FORWARD'>(
    'CURRENT',
  );
  const [source, setSource] = useState<FinanceInboxSource | 'ALL'>('ALL');
  const [category, setCategory] = useState<
    'ALL' | NonNullable<FinanceInboxQueryV1['category']>
  >('ALL');
  const [approvalGroup, setApprovalGroup] =
    useState<NonNullable<FinanceInboxQueryV1['approvalGroup']>>('PENDING');
  const [status, setStatus] = useState<
    'ALL' | 'OPEN' | 'CLOSED' | FinanceRequestStatus
  >('ALL');
  const [currencyCode, setCurrencyCode] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'dueAt' | 'amount'>(
    'createdAt',
  );
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [pagination, setPagination] = useState({ key: '', page: 1 });
  const [generalItem, setGeneralItem] = useState<FinanceInboxItemV1 | null>(
    null,
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const filterKey = JSON.stringify({
    fiscalBucket,
    approvalGroup,
    category,
    search,
    source,
    status,
    fromDate,
    toDate,
    currencyCode,
    minAmount,
    maxAmount,
    sortBy,
    sortDirection,
  });
  const page = pagination.key === filterKey ? pagination.page : 1;
  const setPage = (value: number | ((current: number) => number)) =>
    setPagination({
      key: filterKey,
      page: typeof value === 'function' ? value(page) : value,
    });
  const [accountState, setAccountState] = useState<
    'loading' | 'ready' | 'error'
  >('loading');
  const [accounts, setAccounts] = useState<
    readonly FinanceSettlementAccountV1[]
  >([]);
  const [methods, setMethods] = useState<
    readonly FinancePaymentMethodOptionV1[]
  >([]);
  const [methodsError, setMethodsError] = useState('');
  const [banks, setBanks] = useState<readonly FinanceBankOptionV1[]>([]);
  const [actionItem, setActionItem] = useState<FinanceInboxItemV1 | null>(null);
  const [actionKind, setActionKind] = useState<
    | 'APPROVE'
    | 'CORRECTION_REQUIRED'
    | 'PAYMENT'
    | 'HR_REVIEW'
    | 'HR_ANSWER'
    | 'HR_REJECT'
    | null
  >(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [reason, setReason] = useState('');
  const [issueDocumentDelivery, setIssueDocumentDelivery] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [exchangeOfficeId, setExchangeOfficeId] = useState('');
  const [paymentSourceKind, setPaymentSourceKind] = useState<
    'ACCOUNT' | 'EXCHANGE'
  >('ACCOUNT');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierPage, setSupplierPage] = useState(1);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [supplierMore, setSupplierMore] = useState(false);
  const [supplierError, setSupplierError] = useState('');
  const [supplierBusy, setSupplierBusy] = useState(false);
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [exchangeRate, setExchangeRate] = useState('');
  const [paidAt, setPaidAt] = useState(new Date().toISOString());
  const [bankSelection, setBankSelection] = useState(emptyBankSelection);
  const [paymentReference, setPaymentReference] = useState('');
  const [ticketReceiptFile, setTicketReceiptFile] = useState<File | null>(null);
  const [accountDialog, setAccountDialog] = useState(false);
  const [accountTitle, setAccountTitle] = useState('');
  const [accountKind, setAccountKind] =
    useState<FinanceSettlementAccountKind>('BANK');
  const [accountBankId, setAccountBankId] = useState('');
  const [accountMaskedId, setAccountMaskedId] = useState('');
  const inboxQuery = useMemo<FinanceInboxQueryV1>(
    () => ({
      fiscalBucket,
      approvalGroup,
      search,
      source: source === 'ALL' ? undefined : source,
      category: category === 'ALL' ? undefined : category,
      status: status === 'ALL' ? undefined : status,
      fromDate,
      toDate,
      currencyCode,
      minAmount,
      maxAmount,
      sortBy,
      sortDirection,
      page,
      pageSize: 25,
    }),
    [
      fiscalBucket,
      approvalGroup,
      search,
      source,
      category,
      status,
      fromDate,
      toDate,
      currencyCode,
      minAmount,
      maxAmount,
      sortBy,
      sortDirection,
      page,
    ],
  );

  const queryKey = JSON.stringify(inboxQuery);
  const loading = state?.revision !== revision || state.queryKey !== queryKey;
  const data = loading ? null : state.data;
  const error = loading ? '' : state.error;
  const needsReceiptEvidence =
    actionKind === 'APPROVE' &&
    actionItem?.kind === 'RECEIPT_VERIFICATION' &&
    (['REMITTANCE', 'BANK_TRANSFER', 'POS'].includes(
      actionItem.operationSubtype ?? '',
    ) ||
      (actionItem.operationSubtype === 'CHECK' && checkAction === 'CLEAR'));
  const paymentCurrency = actionItem?.ticketPurchase
    ? actionItem.amount?.currencyCode
    : actionItem?.amount?.currencyCode;
  const supplierPayment =
    actionKind === 'PAYMENT' && paymentSourceKind === 'EXCHANGE';
  const paymentAccount = supplierPayment
    ? undefined
    : accounts.find((account) => account.id === accountId);
  const actualRialWithdrawal =
    paymentAccount?.currencyCode === 'IRR' &&
    paymentCurrency &&
    paymentCurrency !== 'IRR'
      ? purchasePaymentActualIrr(paidAmount, exchangeRate)
      : null;

  useEffect(() => {
    if (!supplierPayment) return;
    let active = true;
    const timer = setTimeout(() => {
      setSupplierBusy(true);
      setSupplierError('');
      void exchangeOfficesApi
        .list({
          search: supplierSearch,
          page: String(supplierPage),
          status: 'active',
          currencyCode: paymentCurrency ?? '',
        })
        .then((result) => {
          if (!active) return;
          setSuppliers(
            result.items.map((row) => ({ id: row.id, name: row.title })),
          );
          setSupplierMore(result.hasMore);
        })
        .catch((error: unknown) => {
          if (active) {
            setSuppliers([]);
            setSupplierError(
              error instanceof Error
                ? error.message
                : 'فهرست صرافی‌ها در دسترس نیست.',
            );
          }
        })
        .finally(() => {
          if (active) setSupplierBusy(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [supplierPayment, supplierSearch, supplierPage, paymentCurrency]);

  useEffect(() => {
    let active = true;
    void financeInboxApi
      .page(inboxQuery)
      .then((value) => {
        if (active) setState({ revision, queryKey, data: value, error: '' });
      })
      .catch((reason: unknown) => {
        if (active)
          setState({
            revision,
            queryKey,
            data: null,
            error:
              reason instanceof FinanceInboxApiError
                ? reason.message
                : 'دریافت کارتابل مالی ناموفق بود.',
          });
      });
    return () => {
      active = false;
    };
  }, [revision, inboxQuery, queryKey]);
  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      financeInboxApi.accounts(),
      financeInboxApi.methods(),
      financeInboxApi.banks(),
    ]).then(([accountResult, methodResult, bankResult]) => {
      if (!active) return;
      setAccountState(accountResult.status === 'fulfilled' ? 'ready' : 'error');
      setAccounts(
        accountResult.status === 'fulfilled' ? accountResult.value : [],
      );
      if (methodResult.status === 'fulfilled') {
        setMethods(methodResult.value);
        setMethodsError(
          methodResult.value.length
            ? ''
            : 'روش پرداخت خروجی فعالی تعریف نشده است؛ در اطلاعات پایه روش پرداخت را فعال کنید.',
        );
      } else {
        setMethods([]);
        setMethodsError(
          methodResult.reason instanceof FinanceInboxApiError
            ? methodResult.reason.message
            : 'دریافت روش‌های پرداخت ناموفق بود.',
        );
      }
      if (bankResult.status === 'fulfilled') setBanks(bankResult.value);
    });
    return () => {
      active = false;
    };
  }, [revision]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const dashboard = useMemo(() => {
    const openItems = items.filter((item) => !isClosed(item));
    const receiptItems = openItems.filter(
      (item) =>
        item.kind === 'RECEIPT_VERIFICATION' || item.direction === 'RECEIPT',
    );
    const paymentItems = openItems.filter(isActionablePayment);
    const dueItems = [...openItems]
      .filter((item) => item.dueAt)
      .sort((left, right) =>
        (left.dueAt ?? '').localeCompare(right.dueAt ?? ''),
      )
      .slice(0, 3);
    return {
      receiptCount: data?.summary.receiptCount ?? receiptItems.length,
      paymentCount: data?.summary.paymentCount ?? paymentItems.length,
      dueItems,
      activeAccountCount: accounts.filter((account) => account.isActive).length,
    };
  }, [accounts, items, data]);
  const selected = items.find(({ id }) => id === selectedId) ?? null;
  const overdueCount =
    data?.summary.overdueCount ??
    items.filter(
      (item) =>
        !isClosed(item) &&
        item.dueAt !== null &&
        (data?.generatedAt ?? '') > item.dueAt,
    ).length;
  const availableSources = (data?.sources ?? []).filter(
    ({ connection }) => connection !== 'NOT_CONNECTED',
  );
  const kpis = [
    {
      label: 'دریافت‌های در انتظار',
      helper: 'نیازمند تعیین حساب مقصد',
      value: dashboard.receiptCount,
      icon: ArrowDownLeft,
      tone: 'from-emerald-500 to-teal-600',
    },
    {
      label: 'پرداخت‌های قابل اقدام',
      helper: 'کارگزار، خرید و رزرواسیون',
      value: dashboard.paymentCount,
      icon: ArrowUpRight,
      tone: 'from-blue-600 to-indigo-700',
    },
    {
      label: 'ریسک سررسید',
      helper: 'درخواست‌های گذشته از موعد',
      value: overdueCount,
      icon: CircleAlert,
      tone: 'from-rose-500 to-pink-600',
    },
    {
      label: 'حساب‌های فعال',
      helper: 'حساب مبدأ و مقصد قابل انتخاب',
      value: dashboard.activeAccountCount,
      icon: Landmark,
      tone: 'from-violet-600 to-purple-700',
    },
  ];

  const invoiceDecisionKey = useRef<{ signature: string; id: string } | null>(
    null,
  );
  function openReceiptAction(
    item: FinanceInboxItemV1,
    kind: 'APPROVE' | 'CORRECTION_REQUIRED',
  ) {
    setActionItem(item);
    setActionKind(kind);
    setReceiptEvidence(null);
    setCheckAction(
      item.checkCustody === 'COLLECTION'
        ? 'CLEAR'
        : (item.checkCustody ?? 'COLLECTION'),
    );
    setAccountId(
      kind === 'APPROVE' ? initialReceiptAccount(item, accounts) : '',
    );
    setReason('');
    setIssueDocumentDelivery(false);
    setActionError('');
  }

  function openSupplierPayment(item: FinanceInboxItemV1) {
    supplierPaymentKey.current = crypto.randomUUID();
    uploadedTransferProof.current = null;
    ticketCommand.current = null;
    setPaymentUncertain(false);
    const eligibleAccounts = accounts.filter(
      (account) =>
        account.branchId === item.branchReference &&
        (account.currencyCode === 'IRR' ||
          account.currencyCode ===
            (item.amount?.currencyCode ??
              (item.ticketPurchase ? 'IRR' : undefined))),
    );
    setActionItem(item);
    setActionKind('PAYMENT');
    setAccountId(eligibleAccounts[0]?.id ?? '');
    setPaymentSourceKind(eligibleAccounts.length ? 'ACCOUNT' : 'EXCHANGE');
    setExchangeOfficeId('');
    setSupplierSearch('');
    setSupplierPage(1);
    setPaymentMethodId(methods[0]?.id ?? '');
    setPaidAmount(
      item.settlement?.remainingAmount ?? item.amount?.amount ?? '',
    );
    setExchangeRate((item.amount?.currencyCode ?? 'IRR') === 'IRR' ? '1' : '');
    setPaidAt(new Date().toISOString());
    setBankSelection(emptyBankSelection);
    setPaymentReference('');
    setTicketReceiptFile(null);
    setReason('');
    setActionError('');
  }

  function openHrResponse(
    item: FinanceInboxItemV1,
    kind: 'HR_REVIEW' | 'HR_ANSWER' | 'HR_REJECT',
  ) {
    setActionItem(item);
    setActionKind(kind);
    setReason('');
    setActionError('');
    hrResponseKey.current = crypto.randomUUID();
  }

  async function uploadTicketPaymentReceipt(
    file: File,
    paymentId: string,
    item: FinanceInboxItemV1,
    brokerTransfer = false,
  ) {
    const options = (await documentsApi.options()).data;
    const documentType = options.documentTypes.find(
      (type) =>
        type.domain === 'FINANCE' &&
        !type.requiresExpiry &&
        documentMimeTypes(type.allowedMimeTypes).includes(
          attachmentMimeType(file.name, file.type),
        ),
    );
    const category = options.categories[0];
    const owner =
      options.owners.find(
        (candidate) => candidate.id === options.currentUserId,
      ) ?? options.owners[0];
    if (!documentType || !category || !owner)
      throw new Error('تنظیمات اسناد مالی برای بارگذاری رسید کامل نیست.');
    const form = new FormData();
    form.set('file', file);
    form.set('title', `رسید پرداخت ${item.title} · ${file.name}`.slice(0, 240));
    form.set('description', 'رسید پرداخت ثبت‌شده در کارتابل مالی');
    form.set('documentTypeId', documentType.id);
    form.set('categoryId', category.id);
    form.set('branchId', item.branchReference);
    form.set('ownerUserId', owner.id);
    form.set('sourceModule', 'FINANCE');
    form.set(
      'sourceEntityType',
      brokerTransfer
        ? 'FinanceBrokerTransfer'
        : item.ticketPurchase
          ? 'FinanceTicketPurchasePayment'
          : item.source === 'RESERVATIONS'
            ? 'FinanceSupplierPayment'
            : 'FinanceProcurementInvoicePayment',
    );
    form.set('sourceEntityId', paymentId);
    form.set('sourceDisplayLabel', `${item.title} · رسید پرداخت`);
    form.set('confidentiality', documentType.defaultConfidentiality);
    form.set('versionNote', 'بارگذاری از پرداخت مالی');
    return (await documentsApi.upload(form)).data.id;
  }

  async function attachPaymentReceipt(
    paymentId: string,
    item: FinanceInboxItemV1,
  ) {
    if (!ticketReceiptFile) return;
    try {
      await uploadTicketPaymentReceipt(ticketReceiptFile, paymentId, item);
    } catch {
      setReceiptRetries((current) => [
        ...current,
        { id: paymentId, item, file: ticketReceiptFile },
      ]);
    }
  }
  async function submitAction() {
    if (!actionItem || !actionKind || submitting.current) return;
    submitting.current = true;
    setActionBusy(true);
    setActionError('');
    try {
      const directTransfer =
        actionKind === 'PAYMENT' &&
        !supplierPayment &&
        methods.find((m) => m.id === paymentMethodId)?.channel ===
          'BANK_TRANSFER';
      const evidence: {
        transferProofId?: string;
        brokerTransferId?: string;
        brokerReceiptId?: string;
        beneficiaryId?: string;
      } = {};
      if (directTransfer) {
        if (!ticketReceiptFile || !supplierPaymentKey.current)
          throw new Error('رسید بانکی همین پرداخت را انتخاب کنید.');
        const id = supplierPaymentKey.current;
        if (
          uploadedTransferProof.current?.paymentId !== id ||
          uploadedTransferProof.current.file !== ticketReceiptFile
        ) {
          const documentId = await uploadTicketPaymentReceipt(
            ticketReceiptFile,
            id,
            actionItem,
          );
          uploadedTransferProof.current = {
            paymentId: id,
            file: ticketReceiptFile,
            id: documentId,
          };
        }
        evidence.transferProofId = uploadedTransferProof.current.id;
      }
      if (actionKind === 'PAYMENT' && supplierPayment) {
        if (!bankSelection.brokerTransferId)
          throw new Error(
            'ابتدا حواله صرافی به کارگزار را ثبت یا انتخاب کنید.',
          );
        evidence.brokerTransferId = bankSelection.brokerTransferId;
        if (bankSelection.brokerReceiptId)
          evidence.brokerReceiptId = bankSelection.brokerReceiptId;
        if (!evidence.brokerReceiptId && ticketReceiptFile) {
          evidence.brokerReceiptId = await uploadTicketPaymentReceipt(
            ticketReceiptFile,
            bankSelection.brokerTransferId,
            actionItem,
            true,
          );
          setBankSelection({
            ...bankSelection,
            brokerReceiptId: evidence.brokerReceiptId,
          });
        }
        if (!evidence.brokerReceiptId)
          throw new Error('برای تسویه، رسید کارگزار را بارگذاری کنید.');
      } else if (bankSelection.beneficiaryId)
        evidence.beneficiaryId = bankSelection.beneficiaryId;
      if (
        actionKind === 'HR_REVIEW' ||
        actionKind === 'HR_ANSWER' ||
        actionKind === 'HR_REJECT'
      ) {
        await financeInboxApi.respondHr(
          actionItem.sourceContextReference,
          {
            version: actionItem.sourceVersion,
            status:
              actionKind === 'HR_REVIEW'
                ? 'IN_REVIEW'
                : actionKind === 'HR_ANSWER'
                  ? 'ANSWERED'
                  : 'REJECTED',
            note: reason,
          },
          hrResponseKey.current,
        );
      } else if (actionKind === 'PAYMENT' && actionItem.ticketPurchase) {
        const prepared = actionItem;
        if (!prepared.amount)
          throw new Error('قیمت خرید ابتدا باید در خرید و تأمین ثبت شود.');
        ticketCommand.current ??= {
          version: 1,
          operationId: supplierPaymentKey.current ?? crypto.randomUUID(),
          expectedPaymentVersion: actionItem.ticketPurchase.paymentCount,
          costRevisionId: prepared.sourceContextReference,
          ...evidence,
          accountId: supplierPayment ? null : accountId,
          exchangeOfficeId: supplierPayment ? exchangeOfficeId : null,
          paymentMethodId,
          paidAmount,
          exchangeRateToIrr: exchangeRate,
          transferAt: new Date(
            /[zZ]$|[+-]\d{2}:\d{2}$/.test(paidAt) ? paidAt : `${paidAt}+03:30`,
          ).toISOString(),
          paymentReference: paymentReference.trim() || null,
        };
        const command = ticketCommand.current;
        setPaymentUncertain(true);
        const result = await paymentWithReceipt(
          () => financeInboxApi.payTicket(actionItem.sourceReference, command),
          ticketReceiptFile && !supplierPayment && !directTransfer
            ? (payment) =>
                uploadTicketPaymentReceipt(
                  ticketReceiptFile,
                  payment.id,
                  actionItem,
                )
            : undefined,
        );
        if (result.receiptFailed && ticketReceiptFile) {
          setReceiptRetries((current) => [
            ...current,
            {
              id: result.payment.id,
              item: actionItem,
              file: ticketReceiptFile,
            },
          ]);
        }
        ticketCommand.current = null;
        setPaymentUncertain(false);
      } else if (
        actionItem.source === 'PURCHASES' &&
        actionItem.kind === 'RETURN_CORRECTION'
      ) {
        await financeInboxApi.decideCorrection(actionItem.sourceReference, {
          version: 1,
          expectedVersion: actionItem.sourceVersion,
          action: actionKind as 'APPROVE' | 'CORRECTION_REQUIRED',
          reason,
        });
      } else if (
        actionItem.source === 'PURCHASES' &&
        !actionItem.ticketPurchase
      ) {
        if (actionKind === 'PAYMENT') {
          const result = await financeInboxApi.payInvoice(
            actionItem.sourceReference,
            {
              version: 1,
              ...(supplierPaymentKey.current
                ? { operationId: supplierPaymentKey.current }
                : {}),
              expectedVersion: actionItem.financeVersion ?? 0,
              expectedSourceVersion: actionItem.sourceVersion,
              ...evidence,
              accountId: supplierPayment ? null : accountId,
              exchangeOfficeId: supplierPayment ? exchangeOfficeId : null,
              paymentMethodId,
              paidAmount,
              exchangeRateToIrr: exchangeRate,
              transferAt: new Date(
                /[zZ]$|[+-]\d{2}:\d{2}$/.test(paidAt)
                  ? paidAt
                  : `${paidAt}+03:30`,
              ).toISOString(),
              paymentReference: paymentReference.trim() || null,
              reason,
            },
          );
          if (!supplierPayment && !directTransfer)
            await attachPaymentReceipt(result.data.id, actionItem);
        } else {
          const signature = JSON.stringify([
            actionItem.sourceReference,
            actionItem.sourceVersion,
            actionItem.financeVersion,
            actionKind,
            reason.trim(),
          ]);
          if (invoiceDecisionKey.current?.signature !== signature)
            invoiceDecisionKey.current = { signature, id: crypto.randomUUID() };
          await financeInboxApi.decideInvoice(actionItem.sourceReference, {
            operationId: invoiceDecisionKey.current.id,
            version: 1,
            expectedVersion: actionItem.financeVersion ?? 0,
            expectedSourceVersion: actionItem.sourceVersion,
            action: actionKind as 'APPROVE' | 'CORRECTION_REQUIRED',
            reason,
          });
        }
      } else if (actionKind === 'PAYMENT') {
        const result = await financeInboxApi.paySupplier(
          actionItem.sourceContextReference,
          actionItem.sourceReference,
          {
            ...(supplierPaymentKey.current
              ? { operationId: supplierPaymentKey.current }
              : {}),
            expectedVersion: actionItem.sourceVersion,
            status: 'PAID',
            ...evidence,
            accountId: supplierPayment ? null : accountId,
            exchangeOfficeId: supplierPayment ? exchangeOfficeId : null,
            paymentMethodId,
            paidAmount,
            exchangeRateToIrr: exchangeRate,
            transferAt: new Date(
              /[zZ]$|[+-]\d{2}:\d{2}$/.test(paidAt)
                ? paidAt
                : `${paidAt}+03:30`,
            ).toISOString(),
            paymentReference: paymentReference.trim() || null,
            reason,
          },
        );
        if (!supplierPayment && !directTransfer)
          await attachPaymentReceipt(result.data.id, actionItem);
      } else {
        await financeInboxApi.decideReceipt(actionItem.sourceReference, {
          version: 1,
          contractId: actionItem.sourceContextReference,
          ...(needsReceiptEvidence && receiptEvidence
            ? { evidence: receiptEvidence }
            : {}),
          ...(actionKind === 'APPROVE' &&
          actionItem.operationSubtype === 'CHECK'
            ? { checkAction }
            : {}),
          action: actionKind,
          accountId: actionKind === 'APPROVE' && accountId ? accountId : null,
          reason: (reason ?? '').trim() || null,
          ...(actionKind === 'APPROVE' && issueDocumentDelivery
            ? {
                documentDelivery: {
                  approved: true,
                  basis: 'AFTER_RECEIPT',
                  reason: 'تأیید دریافت مشتری و صدور مجوز تحویل مدارک',
                },
              }
            : {}),
        });
      }
      window.dispatchEvent(new Event('finance-transactions-changed'));
      setActionItem(null);
      setActionKind(null);
      setRevision((value) => value + 1);
    } catch (cause) {
      if (
        cause instanceof FinanceInboxApiError &&
        cause.status >= 400 &&
        cause.status < 500
      ) {
        ticketCommand.current = null;
        setPaymentUncertain(false);
      }
      setActionError(
        cause instanceof Error ? cause.message : 'ثبت عملیات مالی ناموفق بود.',
      );
    } finally {
      submitting.current = false;
      setActionBusy(false);
    }
  }

  async function createAccount() {
    if (!actionItem) return;
    setActionBusy(true);
    setActionError('');
    try {
      const created = await financeInboxApi.createAccount({
        version: 1,
        branchId: actionItem.branchReference,
        title: accountTitle,
        kind: accountKind,
        currencyCode: paymentCurrency ?? 'IRR',
        bankId: accountKind === 'BANK' ? accountBankId : null,
        maskedIdentifier: accountMaskedId.trim() || null,
      });
      setAccounts((current) => [...current, created]);
      setAccountId(created.id);
      setAccountDialog(false);
      setAccountTitle('');
      setAccountBankId('');
      setAccountMaskedId('');
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : 'تعریف حساب مالی ناموفق بود.',
      );
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <section
      className={`${styles.workspace} space-y-4`}
      aria-label="کارتابل یکپارچه مالی"
    >
      <BrokerLedger />
      <Dialog
        open={Boolean(generalItem)}
        onOpenChange={(open) => {
          if (!open) setGeneralItem(null);
        }}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[90dvh] max-w-5xl overflow-y-auto"
        >
          <DialogTitle>مشخصات کلی</DialogTitle>
          {generalItem && <InboxJournals item={generalItem} />}
          {generalItem?.references?.contracts.length ? (
            generalItem.references.contracts.map((contract) => (
              <FinanceContractReadView key={contract.id} id={contract.id} />
            ))
          ) : (
            <p>ارتباط قابل مشاهده با قرارداد ثبت نشده است.</p>
          )}
        </DialogContent>
      </Dialog>
      {voidItem && (
        <ReceiptVoidDialog
          item={voidItem}
          onClose={() => setVoidItem(null)}
          onVoided={() => {
            setVoidItem(null);
            setRevision((value) => value + 1);
          }}
        />
      )}
      {receiptRetries.map((retry) => (
        <Card key={retry.id} className="space-y-3 p-4">
          <p>
            پرداخت «{retry.item.title}» ثبت شده است؛ فقط بارگذاری رسید ناموفق
            بود. پرداخت را دوباره ثبت نکنید.
          </p>
          <Button
            disabled={receiptBusy}
            onClick={async () => {
              setReceiptBusy(true);
              setReceiptError('');
              try {
                await uploadTicketPaymentReceipt(
                  retry.file,
                  retry.id,
                  retry.item,
                );
                setReceiptRetries((current) =>
                  current.filter((entry) => entry.id !== retry.id),
                );
              } catch {
                setReceiptError(
                  'بارگذاری رسید ناموفق بود؛ پرداخت قبلی محفوظ است.',
                );
              } finally {
                setReceiptBusy(false);
              }
            }}
          >
            تلاش مجدد بارگذاری رسید
          </Button>
          {receiptError ? <p role="alert">{receiptError}</p> : null}
        </Card>
      ))}
      {permissions?.includes('finance.read') &&
        fiscalScope?.period &&
        fiscalScope.data?.bookId &&
        !fiscalScope.data.isAggregate && (
          <InboxPaymentPanels
            scope={settlementScope}
            guestBookId={
              fiscalScope.data.companySelection === 'NIYAYESH_SEIR_SAHAR'
                ? fiscalScope.data.bookId
                : null
            }
            accounts={accounts}
            accountState={accountState}
            canManage={permissions.includes('finance.receipt.approve')}
          />
        )}
      <div className={styles.summary}>
        <div className="space-y-4 p-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {kpis.map(({ label, helper, value, icon: Icon, tone }) => (
              <Card className="group overflow-hidden p-0" key={label}>
                <div className={`h-1 bg-gradient-to-l ${tone}`} />
                <div className="flex items-start justify-between gap-3 p-4">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">
                      {label}
                    </p>
                    <p className="mt-2 text-3xl font-black">{String(value)}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {helper}
                    </p>
                  </div>
                  <span
                    className={`rounded-2xl bg-gradient-to-br p-3 text-white shadow-lg ${tone}`}
                  >
                    <Icon className="size-5" />
                  </span>
                </div>
              </Card>
            ))}
          </div>

          <div className="grid gap-4">
            <Card className="p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-black">اولویت‌های نزدیک</p>
                </div>
                <Clock3 className="size-5 text-rose-500" />
              </div>
              <div className="mt-4 space-y-2">
                {dashboard.dueItems.length ? (
                  dashboard.dueItems.map((item) => (
                    <button
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border p-3 text-start transition hover:border-primary/40 hover:bg-muted/40"
                      key={item.id}
                      onClick={() => setSelectedId(item.id)}
                      type="button"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold">
                          {item.title}
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {item.source === 'PURCHASES'
                            ? item.ticketPurchase
                              ? 'خرید و تأمین'
                              : 'تنخواه'
                            : sourceLabels[item.source]}{' '}
                          · {faDate(item.dueAt)}
                        </span>
                      </span>
                      <ChevronLeft className="size-4 shrink-0 text-primary" />
                    </button>
                  ))
                ) : (
                  <p className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
                    هیچ سررسید بازی در فیلتر فعلی وجود ندارد.
                  </p>
                )}
              </div>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-[0.85fr_1.15fr]">
            <Card className="p-5">
              <div className="flex items-center gap-3">
                <span className="rounded-2xl bg-violet-100 p-3 text-violet-700 dark:bg-violet-950/40 dark:text-violet-200">
                  <Building2 className="size-5" />
                </span>
                <div>
                  <p className="text-sm font-black">حساب‌های قابل استفاده</p>
                </div>
              </div>
              <div className="mt-4 space-y-2">
                {accounts
                  .filter((account) => account.isActive)
                  .slice(0, 3)
                  .map((account) => (
                    <div
                      className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2.5"
                      key={account.id}
                    >
                      <span className="truncate text-sm font-semibold">
                        {account.title}
                      </span>
                      <Badge>
                        {currencySymbol(account.currencyCode ?? '')}
                      </Badge>
                    </div>
                  ))}
                {!accounts.filter((account) => account.isActive).length ? (
                  <p className="text-sm text-muted-foreground">
                    {accountState === 'error'
                      ? 'دریافت حساب‌ها ناموفق بود. به‌روزرسانی را بزنید.'
                      : accountState === 'loading'
                        ? 'در حال دریافت حساب‌ها…'
                        : 'حساب فعالی برای شعبه انتخاب‌شده دریافت نشد.'}
                  </p>
                ) : null}
              </div>
            </Card>

            <Card className="flex flex-col justify-between gap-4 bg-gradient-to-l from-primary/10 via-surface to-cyan-500/10 p-5">
              <div className="flex items-start gap-3">
                <span className="rounded-2xl bg-primary p-3 text-primary-foreground">
                  <ShieldCheck className="size-5" />
                </span>
                <div>
                  <p className="font-black">راهنمای اقدام مالی</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    setSource('SALES');
                    setStatus('ALL');
                    setCategory('ALL');
                  }}
                  size="sm"
                >
                  <ArrowDownLeft className="size-4" />
                  دریافت‌های فروش
                </Button>
                <Button
                  onClick={() => {
                    setSource('RESERVATIONS');
                    setStatus('ALL');
                    setCategory('ALL');
                  }}
                  size="sm"
                  variant="outline"
                >
                  <ArrowUpRight className="size-4" />
                  پرداخت کارگزار
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </div>

      <Card className={`${styles.filters} p-5`}>
        <PartyReceipts onChanged={() => setRevision((value) => value + 1)} />
        <div className={styles.filterGrid}>
          <label className="grid gap-1 text-xs text-muted-foreground">
            مرتب‌سازی بر اساس
            <Select
              value={sortBy}
              onValueChange={(value) => setSortBy(value as typeof sortBy)}
            >
              <SelectTrigger aria-label="مرتب‌سازی کارتابل مالی">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="createdAt">تاریخ ورود به مالی</SelectItem>
                <SelectItem value="dueAt">تاریخ سررسید</SelectItem>
                <SelectItem value="amount">مبلغ درخواست</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            ترتیب نمایش
            <Select
              value={sortDirection}
              onValueChange={(value) =>
                setSortDirection(value as typeof sortDirection)
              }
            >
              <SelectTrigger aria-label="جهت مرتب‌سازی کارتابل">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="asc">
                  صعودی (کمترین / قدیمی‌ترین اول)
                </SelectItem>
                <SelectItem value="desc">
                  نزولی (بیشترین / جدیدترین اول)
                </SelectItem>
              </SelectContent>
            </Select>
          </label>
          {sortBy === 'amount' ? (
            <p className="text-xs text-muted-foreground">
              مبلغ درخواست‌ها در هر ارز جداگانه مرتب می‌شود.
            </p>
          ) : null}
          <div className={styles.searchField}>
            <label htmlFor="finance-inbox-search" className="sr-only">
              جست‌وجوی درخواست
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute end-3 top-3 size-4 text-muted-foreground" />
              <Input
                id="finance-inbox-search"
                className="pe-10"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="جست‌وجوی قرارداد، مرجع پرداخت، طرف‌حساب، شرح یا شماره درخواست"
                aria-label="جست‌وجوی درخواست‌های مالی"
                value={search}
              />
            </div>
          </div>
          <label className="grid gap-1 text-xs text-muted-foreground">
            فیلتر نوع درخواست
            <Select
              value={category}
              onValueChange={(value) => {
                setCategory(value as typeof category);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="فیلتر نوع درخواست">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">همه درخواست‌ها</SelectItem>
                <SelectItem value="SALE">فروش</SelectItem>
                <SelectItem value="PURCHASE">خرید</SelectItem>
                <SelectItem value="PAYMENT">پرداخت</SelectItem>
                <SelectItem value="TREASURY">خزانه و چک</SelectItem>
                <SelectItem value="PETTY_CASH">تنخواه</SelectItem>
                <SelectItem value="CORRECTION">اصلاح</SelectItem>
                <SelectItem value="OTHER">سایر درخواست‌ها</SelectItem>
                <SelectItem value="RECEIPT">تأیید دریافت</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            فیلتر واحد ارسال‌کننده
            <Select
              onValueChange={(value) => setSource(value as typeof source)}
              value={source}
            >
              <SelectTrigger aria-label="فیلتر واحد ارسال‌کننده">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">همه واحدها</SelectItem>
                {availableSources.map(({ source: value }) => (
                  <SelectItem key={value} value={value}>
                    {sourceLabels[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            فیلتر وضعیت درخواست
            <Select
              onValueChange={(value) => setStatus(value as typeof status)}
              value={status}
            >
              <SelectTrigger aria-label="فیلتر وضعیت درخواست">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="OPEN">درخواست‌های باز</SelectItem>
                <SelectItem value="CLOSED">موارد بسته موجود در صف</SelectItem>
                <SelectItem value="ALL">همه وضعیت‌ها</SelectItem>
                {Object.entries(statusLabels).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            از تاریخ ثبت درخواست
            <DatePicker onChange={setFromDate} value={fromDate} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            تا تاریخ ثبت درخواست
            <DatePicker onChange={setToDate} value={toDate} />
          </label>
          <Button
            onClick={() => {
              setSearch('');
              setSource('ALL');
              setStatus('ALL');
              setCategory('ALL');
              setFromDate('');
              setToDate('');
              setCurrencyCode('');
              setMinAmount('');
              setMaxAmount('');
              setSortBy('createdAt');
              setSortDirection('desc');
              setPage(1);
            }}
            variant="outline"
          >
            پاک‌کردن فیلترها
          </Button>
          <Button
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
            variant="outline"
          >
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
            به‌روزرسانی
          </Button>
        </div>
        <div className="my-4 grid items-end gap-4 sm:grid-cols-3">
          <label className="grid gap-1 text-xs text-muted-foreground">
            فیلتر ارز
            <Input
              aria-label="فیلتر ارز"
              placeholder="ارز، مثل IRR"
              value={currencyCode}
              onChange={(event) =>
                setCurrencyCode(event.target.value.toUpperCase())
              }
              maxLength={3}
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            حداقل مبلغ
            <MoneyInput
              aria-label="حداقل مبلغ"
              placeholder="حداقل مبلغ"
              value={minAmount}
              onValueChange={setMinAmount}
            />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            حداکثر مبلغ
            <MoneyInput
              aria-label="حداکثر مبلغ"
              placeholder="حداکثر مبلغ"
              value={maxAmount}
              onValueChange={setMaxAmount}
            />
          </label>
        </div>
      </Card>

      {error ? (
        <Alert tone="warning" title="کارتابل دریافت نشد" description={error} />
      ) : null}
      {loading ? (
        <div className="flex flex-col gap-3">
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, index) => (
              <Card className="h-36 animate-pulse bg-muted/60" key={index} />
            ))}
          </div>
          <Card className="h-96 animate-pulse bg-muted/60" />
        </div>
      ) : null}
      {!loading && !error && !items.length ? (
        <EmptyState
          title="درخواستی با این فیلتر پیدا نشد"
          description="فیلترها را تغییر دهید یا کارتابل را به‌روزرسانی کنید."
        />
      ) : null}
      <div className="flex flex-col gap-4">
        <div className="min-w-0 overflow-hidden rounded-2xl border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-4">
            <div>
              <h3 className="font-bold">فهرست درخواست‌ها</h3>
              {permissions?.includes('finance.journal.read') && (
                <Link
                  className="text-primary underline"
                  href="/finance/accounting/receipts-payments/reports?daily=errors#daily-posting"
                >
                  خطاهای ثبت حسابداری
                </Link>
              )}
              <div
                className="mt-3 flex gap-2"
                role="group"
                aria-label="سال مبدأ درخواست"
              >
                {(
                  [
                    ['CURRENT', 'سال مالی فعال'],
                    ['CARRY_FORWARD', 'بدهی و طلب سنوات قبل'],
                  ] as const
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    size="sm"
                    variant={fiscalBucket === value ? 'primary' : 'outline'}
                    aria-pressed={fiscalBucket === value}
                    onClick={() => {
                      setFiscalBucket(value);
                      setSelectedId(null);
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <div
                className="mt-3 flex flex-wrap gap-2"
                role="group"
                aria-label="وضعیت تأیید مالی"
              >
                {(
                  [
                    ['PENDING', 'درخواست‌های در انتظار'],
                    ['APPROVED', 'درخواست‌های تأییدشده'],
                    ['ARCHIVED', 'برگشتی، ردشده و بسته‌شده'],
                  ] as const
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    size="sm"
                    variant={approvalGroup === value ? 'primary' : 'outline'}
                    aria-pressed={approvalGroup === value}
                    onClick={() => {
                      setApprovalGroup(value);
                      setSelectedId(null);
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Badge className="px-3 py-1">
                {data?.total.toLocaleString('fa-IR') ?? '—'} درخواست
              </Badge>
              <FinanceExportActions
                showPdf={false}
                disabled={loading || !!error}
                query={{ ...inboxQuery, scope: 'INBOX' }}
              />
            </div>
          </div>
          {items.map((item) => {
            const active = selected?.id === item.id;
            const overdue = Boolean(
              data &&
              item.dueAt &&
              !isClosed(item) &&
              data.generatedAt > item.dueAt,
            );
            return (
              <div
                key={item.id}
                data-active={active}
                className={`${styles.requestRow} relative border border-s-4 p-3 text-start ${active ? 'border-s-primary' : 'border-s-transparent'}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={sourceTone(item.source)}>
                        {item.source === 'PURCHASES'
                          ? item.ticketPurchase
                            ? 'خرید و تأمین'
                            : 'تنخواه'
                          : sourceLabels[item.source]}
                      </Badge>
                      <Badge>{statusLabels[item.status] ?? item.status}</Badge>
                      {item.receiptContext?.contractCancelled &&
                        item.status !== 'CANCELLED' && (
                          <Badge className="bg-amber-100 text-amber-950">
                            قرارداد لغوشده
                          </Badge>
                        )}
                      {overdue ? (
                        <Badge className="bg-rose-100 text-rose-700">
                          سررسید گذشته
                        </Badge>
                      ) : null}
                    </div>
                    <h3 className="mt-2 break-words text-sm font-bold leading-6">
                      {item.title}
                    </h3>
                  </div>
                  <div className="ms-auto flex flex-wrap items-center gap-2">
                    {(item.source === 'RESERVATIONS' ||
                      item.source === 'SALES') &&
                      item.contractReference && (
                        <Button
                          className="relative z-10"
                          variant="outline"
                          size="sm"
                          onClick={() => setGeneralItem(item)}
                        >
                          مشخصات کلی
                        </Button>
                      )}
                    {item.source === 'SALES' &&
                      item.status === 'RECEIPT_CONFIRMED' &&
                      permissions?.includes('finance.receipt.approve') && (
                        <Button
                          className="relative z-10"
                          variant="outline"
                          size="sm"
                          onClick={() => setVoidItem(item)}
                        >
                          ابطال دریافت
                        </Button>
                      )}
                    <p className={styles.requestAmount} dir="ltr">
                      {money(item)}
                    </p>
                  </div>
                </div>
                {item.purchaseFx?.length ? (
                  <div className={styles.rowFx}>
                    <PurchaseFxSummary entries={item.purchaseFx} />
                  </div>
                ) : null}
                {item.ticketPurchase ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    تعداد صندلی:{' '}
                    {item.ticketPurchase.seatCount?.toLocaleString('fa-IR') ??
                      '—'}{' '}
                    · قیمت تکی:{' '}
                    {item.ticketPurchase.unitCost
                      ? item.ticketPurchase.unitCost +
                        ' ' +
                        (item.amount?.currencyCode ?? '')
                      : 'ثبت نشده'}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                  <FinanceSourceReferenceLinks references={item.references} />
                  {!item.references?.contracts.length &&
                  item.contractReference ? (
                    <bdi className="break-all">
                      {['SALES', 'RESERVATIONS'].includes(item.source)
                        ? `قرارداد ${item.contractReference}`
                        : item.contractReference}
                    </bdi>
                  ) : null}
                  <span>
                    {item.partyDisplaySnapshot ?? 'طرف‌حساب درج نشده'}
                  </span>
                  {item.requesterDisplaySnapshot ? (
                    <span>درخواست‌کننده: {item.requesterDisplaySnapshot}</span>
                  ) : null}
                  <span>سررسید: {faDate(item.dueAt)}</span>
                  <button
                    type="button"
                    aria-pressed={active}
                    aria-controls="finance-request-details"
                    onClick={() => setSelectedId(item.id)}
                    className="ms-auto inline-flex items-center gap-1 font-semibold text-primary after:absolute after:inset-0 after:rounded-[18px] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary"
                  >
                    {active ? 'در حال مشاهده' : 'بررسی درخواست'}
                    <ChevronLeft aria-hidden="true" className="size-4" />
                  </button>
                </div>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border px-4 py-4">
            <Button
              size="sm"
              variant="outline"
              disabled={page === 1 || loading}
              onClick={() => setPage((value) => value - 1)}
            >
              صفحه قبل
            </Button>
            <span className="text-sm">
              صفحه {page.toLocaleString('fa-IR')} ·{' '}
              {data?.total.toLocaleString('fa-IR') ?? '—'} نتیجه
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={loading || !data || page * 25 >= data.total}
              onClick={() => setPage((value) => value + 1)}
            >
              صفحه بعد
            </Button>
            {page > 1 ? (
              <Button size="sm" variant="ghost" onClick={() => setPage(1)}>
                بازگشت به صفحه اول
              </Button>
            ) : null}
          </div>
        </div>
        {selected ? (
          <Dialog
            open={actionItem === null && !accountDialog}
            onOpenChange={(open) => {
              if (!open) setSelectedId(null);
            }}
          >
            <DialogContent dir="rtl" className={styles.requestDialog}>
              <DialogTitle className="pe-10">فرم درخواست مالی</DialogTitle>
              <DialogDescription className="sr-only">
                {selected.title}
              </DialogDescription>
              <Card
                id="finance-request-details"
                className="scroll-mt-24 overflow-hidden p-0"
                aria-label="جزئیات درخواست انتخاب‌شده"
              >
                <div className={styles.detailHeader}>
                  <p className="mb-3 text-xs font-bold text-primary">
                    جزئیات درخواست انتخاب‌شده
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Badge className={sourceTone(selected.source)}>
                      {selected.source === 'PURCHASES'
                        ? 'خرید و تأمین'
                        : sourceLabels[selected.source]}
                    </Badge>
                    <span className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="size-4" />
                      {selected.origin === 'PERSISTED_SOURCE'
                        ? 'منبع ثبت‌شده'
                        : 'منبع نامشخص'}
                    </span>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                    <h3 className="text-lg font-black">{selected.title}</h3>
                    <strong dir="ltr" className={styles.requestAmount}>
                      {money(selected)}
                    </strong>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {selected.description}
                  </p>
                </div>
                <div className="space-y-4 p-5">
                  {selected.carryForward ? (
                    <section
                      className="rounded-md border border-border p-3"
                      aria-label="مانده منتقل‌شده از سنوات قبل"
                    >
                      <strong>بدهی و طلب سنوات قبل</strong>
                      <p>
                        سال مبدأ:{' '}
                        {selected.carryForward.originalYearTitle ??
                          'فاقد تخصیص سال مالی'}{' '}
                        — تاریخ مبدأ:{' '}
                        {faDate(selected.carryForward.originalDate)}
                      </p>
                      <table className="mt-2 w-full text-sm">
                        <thead>
                          <tr>
                            <th>ارز</th>
                            <th>مبلغ اولیه</th>
                            <th>مانده قابل تسویه</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selected.carryForward.balances.map(
                            (balance, index) => (
                              <tr key={index}>
                                <td>{currencySymbol(balance.currencyCode)}</td>
                                <td dir="ltr">
                                  {formatSalesMoney(balance.originalAmount)}
                                </td>
                                <td dir="ltr">
                                  {formatSalesMoney(balance.remainingAmount)}
                                </td>
                              </tr>
                            ),
                          )}
                        </tbody>
                      </table>
                      <p className="mt-2 text-xs text-muted-foreground">
                        تسویه در سال مالی فعال ثبت و به همین درخواست متصل
                        می‌شود.
                      </p>
                    </section>
                  ) : null}
                  {selected.purchaseFx?.length ? (
                    <div className={styles.detailFx}>
                      <PurchaseFxSummary entries={selected.purchaseFx} />
                    </div>
                  ) : null}

                  {selected.reservationPurchase ? (
                    <div className="space-y-3 rounded-xl border border-border p-3">
                      <strong className="text-sm">خریدهای این درخواست</strong>
                      {selected.reservationPurchase.lines.map((line) => (
                        <div
                          key={line.purchaseId}
                          className={styles.purchaseLine}
                        >
                          <span>
                            {line.serviceTitle} · {line.supplierName}
                            <small className="block text-muted-foreground">
                              شناسه خرید {line.purchaseId}
                              {line.sourceVersion
                                ? ' · نسخه ' + line.sourceVersion
                                : ''}
                            </small>
                          </span>
                          <span dir="ltr">
                            مبلغ خرید {line.amount}{' '}
                            {currencySymbol(line.currencyCode)} · پرداخت‌شده{' '}
                            {line.paidAmount} · مانده {line.remainingAmount}
                          </span>
                          {line.hotelSavings ? (
                            <HotelPurchaseSavings value={line.hotelSavings} />
                          ) : null}
                          {line.status !== 'PAID' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                openSupplierPayment({
                                  ...selected,
                                  sourceReference: line.purchaseId,
                                  title: line.serviceTitle,
                                  amount: {
                                    amount: line.amount,
                                    currencyCode: line.currencyCode,
                                  },
                                  settlement: {
                                    paidAmount: line.paidAmount,
                                    remainingAmount: line.remainingAmount,
                                  },
                                  sourceVersion: line.financeVersion,
                                })
                              }
                            >
                              ثبت پرداخت این خرید
                            </Button>
                          ) : (
                            <span>پرداخت‌شده</span>
                          )}
                        </div>
                      ))}
                      {selected.reservationPurchase.totals.map((total) => (
                        <p
                          key={total.currencyCode}
                          className="text-sm font-bold"
                        >
                          جمع درخواست: {total.amount}{' '}
                          {currencySymbol(total.currencyCode ?? '')}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {(selected.saleReview || selected.purchaseReview) && (
                    <FinanceSaleReview
                      key={
                        selected.id +
                        selected.sourceVersion +
                        selected.financeVersion
                      }
                      item={selected}
                      onChanged={() => setRevision((v) => v + 1)}
                    />
                  )}
                  {selected.receiptContext?.contractCancelled && (
                    <section
                      role="status"
                      className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm leading-7 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
                    >
                      <strong>قرارداد لغوشده</strong>
                      <p>{receiptReviewMessage(selected)}</p>
                      {selected.status === 'RECEIPT_CONFIRMED' &&
                        permissions?.includes('finance.receipt.approve') && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSelectedId(null);
                              setVoidItem(selected);
                            }}
                          >
                            پیش‌نمایش ابطال دریافت
                          </Button>
                        )}
                    </section>
                  )}
                  <InboxJournals item={selected} />
                  {selected.source === 'SALES' && (
                    <ContractFinancialSummary
                      key={`balance:${selected.sourceContextReference}:${selected.sourceVersion}:${selected.financeVersion}`}
                      id={selected.sourceContextReference}
                    />
                  )}
                  <FinanceSourceReferenceLinks
                    references={selected.references}
                  />
                  <dl className={styles.detailFacts}>
                    {[
                      [
                        'قرارداد',
                        selected.references?.contracts
                          .map((c) => c.number)
                          .join('، ') ||
                          (['SALES', 'RESERVATIONS'].includes(selected.source)
                            ? selected.contractReference
                            : null) ||
                          '—',
                      ],
                      [
                        selected.receiptContext
                          ? 'مرجع پرداخت'
                          : 'مرجع ثبت‌شده',
                        selected.receiptContext
                          ? (selected.receiptContext.paymentReference ?? '—')
                          : ['SALES', 'RESERVATIONS'].includes(selected.source)
                            ? '—'
                            : (selected.contractReference ?? '—'),
                      ],
                      [
                        selected.receiptContext
                          ? 'مشتری قرارداد'
                          : 'طرف‌حساب / کارمند',
                        selected.partyDisplaySnapshot ?? '—',
                      ],
                      ...(selected.receiptContext?.customerDetails
                        ? [
                            [
                              'تفصیلی فعال مشتری در این دفتر',
                              selected.receiptContext.customerDetails
                                .map(
                                  (detail) =>
                                    detail.code + ' · ' + detail.title,
                                )
                                .join('، ') || 'تفصیلی متصل نیست',
                            ],
                          ]
                        : []),
                      ['مبلغ', money(selected)],
                      ...(selected.checkCustody
                        ? [
                            [
                              'نوع چک',
                              selected.checkCustody === 'GUARANTEE'
                                ? 'چک ضمانت'
                                : 'چک عادی دریافتی',
                            ],
                          ]
                        : []),
                      ...(selected.source === 'SALES' &&
                      selected.destinationAccountId
                        ? [
                            [
                              'حساب مقصد',
                              declaredReceiptAccountLabel(selected, accounts),
                            ],
                          ]
                        : []),
                      ...(selected.ticketPurchase
                        ? [
                            [
                              'تعداد صندلی',
                              selected.ticketPurchase.seatCount?.toLocaleString(
                                'fa-IR',
                              ) ?? 'در انتظار تعیین مالی',
                            ],
                            [
                              'قیمت خرید هر صندلی',
                              selected.ticketPurchase.unitCost
                                ? selected.ticketPurchase.unitCost +
                                  ' ' +
                                  (selected.amount?.currencyCode ?? '')
                                : 'ثبت نشده',
                            ],
                            [
                              'پرداخت‌های ثبت‌شده',
                              selected.ticketPurchase.paymentCount.toLocaleString(
                                'fa-IR',
                              ),
                            ],
                          ]
                        : []),
                      ...(selected.settlement
                        ? [
                            [
                              'پرداخت‌شده',
                              `${formatSalesMoney(selected.settlement.paidAmount)} ${selected.amount?.currencyCode ?? ''}`,
                            ],
                            [
                              'مانده',
                              `${formatSalesMoney(selected.settlement.remainingAmount)} ${selected.amount?.currencyCode ?? ''}`,
                            ],
                          ]
                        : []),
                      [
                        'درخواست‌کننده',
                        selected.requesterDisplaySnapshot ?? '—',
                      ],
                      ...(selected.receiptContext
                        ? [
                            [
                              'وضعیت دریافت',
                              statusLabels[selected.status] ?? selected.status,
                            ],
                            ...(selected.reviewedAt
                              ? [
                                  [
                                    'تاریخ تأیید دریافت',
                                    faDate(selected.reviewedAt),
                                  ],
                                ]
                              : []),
                          ]
                        : []),
                      ['تاریخ ایجاد', faDate(selected.createdAt)],
                      ['تاریخ سررسید', faDate(selected.dueAt)],
                    ].map(([label, value]) => (
                      <div className={styles.detailFact} key={label}>
                        <dt className="text-xs text-muted-foreground">
                          {label}
                        </dt>
                        <dd className="break-words text-sm font-semibold leading-6 [overflow-wrap:anywhere]">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {selected.source === 'SALES' &&
                    selected.kind === 'RECEIPT_VERIFICATION' && (
                      <FinanceRequestReceipts
                        key={`receipts:${selected.id}`}
                        contractId={selected.sourceContextReference}
                        paymentId={selected.sourceReference}
                      />
                    )}
                  {selected.source === 'SALES' &&
                    selected.kind === 'RECEIPT_VERIFICATION' && (
                      <ContractProfit
                        key={`profit:${selected.sourceContextReference}`}
                        id={selected.sourceContextReference}
                      />
                    )}
                  {selected.hrReferral?.mission &&
                    selected.hrReferral.sourceId && (
                      <details className="rounded-xl border p-4">
                        <summary className="cursor-pointer font-semibold">
                          مشخصات کلی
                        </summary>
                        <MissionDetails
                          mission={selected.hrReferral.mission}
                          id={selected.hrReferral.sourceId}
                        />
                      </details>
                    )}
                  {selected.hrReferral ? (
                    <div className="space-y-2">
                      {selected.hrReferral.response ? (
                        <p>پاسخ مالی: {selected.hrReferral.response}</p>
                      ) : null}
                      {selected.hrReferral.canRespond ? (
                        <div className="flex flex-wrap gap-2">
                          {selected.status === 'NEW' ? (
                            <Button
                              onClick={() =>
                                openHrResponse(selected, 'HR_REVIEW')
                              }
                            >
                              شروع بررسی ارجاع
                            </Button>
                          ) : null}
                          {selected.status === 'UNDER_REVIEW' ? (
                            <Button
                              onClick={() =>
                                openHrResponse(selected, 'HR_ANSWER')
                              }
                            >
                              تأیید ارجاع
                            </Button>
                          ) : null}
                          <Button
                            variant="outline"
                            onClick={() =>
                              openHrResponse(selected, 'HR_REJECT')
                            }
                          >
                            رد ارجاع با علت
                          </Button>
                        </div>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        این مورد ارجاع منابع انسانی است؛ ثبت پاسخ به معنی ثبت
                        پرداخت حقوق نیست.
                      </p>
                    </div>
                  ) : null}
                  {selected.source === 'PURCHASES' &&
                  !selected.purchaseReview &&
                  !selected.ticketPurchase ? (
                    <div className="space-y-2">
                      {selected.status === 'UNDER_REVIEW' ? (
                        <div className="flex gap-2">
                          <Button
                            disabled={
                              !permissions?.includes('finance.purchase.approve')
                            }
                            onClick={() =>
                              openReceiptAction(selected, 'APPROVE')
                            }
                          >
                            تأیید درخواست خرید
                          </Button>
                          <Button
                            disabled={
                              !permissions?.includes('finance.review.return')
                            }
                            variant="outline"
                            onClick={() =>
                              openReceiptAction(selected, 'CORRECTION_REQUIRED')
                            }
                          >
                            برگشت برای اصلاح
                          </Button>
                        </div>
                      ) : null}
                      {isActionablePayment(selected) ? (
                        <Button onClick={() => openSupplierPayment(selected)}>
                          ثبت پرداخت فاکتور خرید
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                  {['PAYROLL_REQUEST', 'OPERATIONAL_REQUEST'].includes(
                    selected.kind,
                  ) ? (
                    <FinancePayrollActions
                      key={`payroll:${selected.id}`}
                      item={selected}
                      accounts={accounts}
                      methods={methods}
                      onChanged={() => setRevision((value) => value + 1)}
                    />
                  ) : null}
                  {selected.kind === 'RECEIPT_VERIFICATION' &&
                  selected.status === 'NEW' &&
                  selected.checkCustody !== 'GUARANTEE' &&
                  permissions?.some(
                    (p) =>
                      p === 'finance.receipt.approve' ||
                      p === 'finance.review.return',
                  ) ? (
                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <Button
                        disabled={
                          !permissions?.includes('finance.receipt.approve')
                        }
                        onClick={() => openReceiptAction(selected, 'APPROVE')}
                      >
                        <CheckCircle2 className="size-4" />
                        {selected.operationSubtype === 'CHECK'
                          ? selected.checkCustody === 'COLLECTION'
                            ? 'ثبت وصول چک'
                            : 'ثبت دریافت چک'
                          : 'تأیید دریافت'}
                      </Button>
                      <Button
                        variant="outline"
                        disabled={
                          !permissions?.includes('finance.review.return')
                        }
                        onClick={() =>
                          openReceiptAction(selected, 'CORRECTION_REQUIRED')
                        }
                      >
                        <RotateCcw className="size-4" />
                        درخواست اصلاح
                      </Button>
                    </div>
                  ) : null}
                  {selected.kind === 'PAYMENT_REQUEST' &&
                  selected.source === 'RESERVATIONS' &&
                  !selected.reservationPurchase ? (
                    <div className="space-y-2 rounded-2xl border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-900 dark:bg-blue-950/20">
                      <p className="text-xs leading-5 text-muted-foreground">
                        پرداخت به کارگزار با انتخاب حساب مبدأ و روش پرداخت ثبت
                        می‌شود. پرداخت جزئی نیز مجاز است.
                      </p>
                      <Button
                        className="w-full"
                        onClick={() => openSupplierPayment(selected)}
                      >
                        <WalletCards className="size-4" />
                        ثبت پرداخت کارگزار
                      </Button>
                    </div>
                  ) : null}
                  {selected.kind === 'PAYMENT_REQUEST' &&
                  selected.source === 'PURCHASES' &&
                  selected.ticketPurchase ? (
                    <div className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900 dark:bg-emerald-950/20">
                      <Button
                        className="w-full"
                        onClick={() => openSupplierPayment(selected)}
                      >
                        <WalletCards className="size-4" /> ثبت پرداخت خرید بلیت
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Card>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>

      <Dialog
        open={actionItem !== null && actionKind !== null}
        onOpenChange={(open) => {
          if (!open && !actionBusy && !ticketCommand.current) {
            setActionItem(null);
            setActionKind(null);
          }
        }}
      >
        <DialogContent dir="rtl" className={styles.actionDialog}>
          <DialogTitle>
            {actionItem?.kind === 'HR_REFERRAL'
              ? 'رسیدگی به ارجاع منابع انسانی'
              : actionKind === 'APPROVE'
                ? 'تأیید دریافت مسافر'
                : actionKind === 'CORRECTION_REQUIRED'
                  ? 'ارسال برای اصلاح'
                  : actionItem?.ticketPurchase
                    ? 'ثبت پرداخت خرید بلیت'
                    : 'ثبت پرداخت کارگزار'}
          </DialogTitle>
          <DialogDescription>
            {actionItem?.title} · {actionItem && money(actionItem)}
          </DialogDescription>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submitAction();
            }}
          >
            <fieldset
              className="grid gap-3"
              disabled={actionBusy || paymentUncertain}
            >
              {actionKind === 'PAYMENT' &&
                actionItem?.reservationPurchase?.lines
                  .filter(
                    (line) =>
                      line.purchaseId === actionItem.sourceReference &&
                      line.hotelSavings,
                  )
                  .map((line) => (
                    <HotelPurchaseSavings
                      key={line.purchaseId}
                      value={line.hotelSavings}
                    />
                  ))}
              {actionKind === 'PAYMENT' && actionItem?.ticketPurchase ? (
                <div className="rounded-xl border bg-muted/40 p-3 text-sm">
                  قیمت خرید ثبت‌شده در خرید و تأمین:{' '}
                  <bdi>
                    {actionItem.ticketPurchase.seatCount ?? '—'} صندلی · هر
                    صندلی {actionItem.ticketPurchase.unitCost ?? '—'}{' '}
                    {currencySymbol(actionItem.amount?.currencyCode ?? '')} ·
                    جمع {actionItem.amount?.amount}
                  </bdi>
                </div>
              ) : null}
              {actionKind === 'PAYMENT' ? (
                <>
                  <label className="grid gap-2">
                    منبع پرداخت
                    <NativeSearchSelect
                      aria-label="منبع پرداخت"
                      value={paymentSourceKind}
                      onChange={(event) => {
                        setPaymentSourceKind(
                          event.target.value as 'ACCOUNT' | 'EXCHANGE',
                        );
                        setAccountId('');
                        setBankSelection(emptyBankSelection);
                        setExchangeOfficeId('');
                      }}
                    >
                      <option value="ACCOUNT">حساب پرداخت‌کننده</option>
                      <option value="EXCHANGE">صرافی</option>
                    </NativeSearchSelect>
                  </label>
                  <label className="grid gap-2">
                    {supplierPayment ? (
                      <>
                        <span>صرافی</span>
                        <Input
                          aria-label="جست‌وجوی صرافی"
                          value={supplierSearch}
                          onChange={(event) => {
                            setSupplierSearch(event.target.value);
                            setSupplierPage(1);
                            setExchangeOfficeId('');
                          }}
                        />
                        <NativeSearchSelect
                          required
                          aria-label="صرافی"
                          value={exchangeOfficeId}
                          onChange={(event) =>
                            setExchangeOfficeId(event.target.value)
                          }
                          disabled={supplierBusy}
                        >
                          <option value="">انتخاب تأمین‌کننده</option>
                          {suppliers.map((supplier) => (
                            <option key={supplier.id} value={supplier.id}>
                              {supplier.name}
                            </option>
                          ))}
                        </NativeSearchSelect>
                        {supplierError ? (
                          <span role="alert">{supplierError}</span>
                        ) : null}
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={supplierBusy || supplierPage === 1}
                            onClick={() => {
                              setSupplierPage(supplierPage - 1);
                              setExchangeOfficeId('');
                            }}
                          >
                            صفحه قبلی
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={supplierBusy || !supplierMore}
                            onClick={() => {
                              setSupplierPage(supplierPage + 1);
                              setExchangeOfficeId('');
                            }}
                          >
                            صفحه بعدی
                          </Button>
                        </div>
                      </>
                    ) : (
                      <>
                        <span>حساب پرداخت‌کننده</span>
                        <Select value={accountId} onValueChange={setAccountId}>
                          <SelectTrigger>
                            <SelectValue placeholder="انتخاب حساب مبدأ" />
                          </SelectTrigger>
                          <SelectContent>
                            {accounts
                              .filter(
                                (account) =>
                                  account.branchId ===
                                    actionItem?.branchReference &&
                                  (account.currencyCode === paymentCurrency ||
                                    account.currencyCode === 'IRR'),
                              )
                              .map((account) => (
                                <SelectItem key={account.id} value={account.id}>
                                  {receiptAccountLabel(account)} ·{' '}
                                  {currencySymbol(account.currencyCode ?? '')}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setAccountDialog(true);
                            setActionError('');
                          }}
                        >
                          <PlusCircle className="size-4" />
                          تعریف حساب جدید
                        </Button>
                      </>
                    )}
                  </label>
                  <label className="grid gap-2">
                    <span>روش پرداخت</span>
                    <NativeSearchSelect
                      aria-label="روش پرداخت"
                      required
                      className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                      value={paymentMethodId}
                      onChange={(event) =>
                        setPaymentMethodId(event.target.value)
                      }
                    >
                      <option value="" disabled>
                        انتخاب روش پرداخت
                      </option>
                      {methods.map((method) => (
                        <option key={method.id} value={method.id}>
                          {method.name}
                        </option>
                      ))}
                    </NativeSearchSelect>
                    {methodsError ? (
                      <span role="alert" className="text-sm text-destructive">
                        {methodsError}
                      </span>
                    ) : null}
                    {methodsError ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setRevision((value) => value + 1)}
                      >
                        دریافت مجدد روش‌های پرداخت
                      </Button>
                    ) : null}
                  </label>
                  <label className="grid gap-2">
                    <span>مبلغ این پرداخت</span>
                    <MoneyInput
                      required
                      value={paidAmount}
                      onValueChange={setPaidAmount}
                    />
                    <small className="text-muted-foreground">
                      مانده فعلی:{' '}
                      {actionItem?.settlement?.remainingAmount ??
                        actionItem?.amount?.amount ??
                        '—'}{' '}
                      {paymentCurrency}
                    </small>
                  </label>

                  {paymentCurrency !== 'IRR' ? (
                    <label className="grid gap-2">
                      <span>نرخ روز ارز به ریال</span>
                      <MoneyInput
                        required
                        value={exchangeRate}
                        onValueChange={setExchangeRate}
                      />
                    </label>
                  ) : null}
                  {actionItem && (
                    <BrokerPaymentControls
                      key={actionItem.id}
                      item={actionItem}
                      exchange={!!supplierPayment}
                      direct={
                        methods.find((m) => m.id === paymentMethodId)
                          ?.channel === 'BANK_TRANSFER'
                      }
                      office={exchangeOfficeId}
                      amount={paidAmount}
                      rate={exchangeRate}
                      date={paidAt}
                      selection={bankSelection}
                      change={setBankSelection}
                      selectTransfer={(r) => {
                        setExchangeOfficeId(r.officeId);
                        setPaidAmount(r.amount);
                        setExchangeRate(r.rate);
                        setPaidAt(new Date().toISOString());
                        setTicketReceiptFile(null);
                        ticketCommand.current = null;
                      }}
                    />
                  )}
                  <PurchaseFxPaymentPreview
                    amount={paidAmount}
                    actualRate={exchangeRate}
                    baselineRate={
                      actionItem?.purchaseFx?.find(
                        (entry) =>
                          entry.referenceId === actionItem.sourceReference ||
                          entry.referenceId ===
                            actionItem.sourceContextReference,
                      )?.rateToIrr ?? null
                    }
                  />
                  {actualRialWithdrawal !== null && (
                    <p className="rounded-lg border bg-primary/5 p-3 text-sm">
                      برداشت از حساب ریالی:{' '}
                      <b>{formatSalesMoney(actualRialWithdrawal)} ریال</b>
                    </p>
                  )}
                  <label className="grid gap-2">
                    <span>تاریخ و ساعت پرداخت</span>
                    <DatePicker
                      includeTime
                      value={paidAt}
                      onChange={setPaidAt}
                    />
                  </label>
                  <label className="grid gap-2">
                    <span>شماره پیگیری (اختیاری)</span>
                    <Input
                      dir="ltr"
                      maxLength={160}
                      value={paymentReference}
                      onChange={(event) =>
                        setPaymentReference(event.target.value)
                      }
                    />
                  </label>
                  {
                    <label className="grid gap-2 rounded-2xl border border-dashed border-primary/30 bg-primary/5 p-3">
                      <span className="flex items-center gap-2 font-semibold">
                        <FileUp className="size-4 text-primary" />
                        {supplierPayment
                          ? 'رسید دریافتی کارگزار'
                          : methods.find((m) => m.id === paymentMethodId)
                                ?.channel === 'BANK_TRANSFER'
                            ? 'رسید بانکی این واریز (الزامی)'
                            : 'رسید پرداخت (اختیاری)'}
                      </span>
                      <Input
                        type="file"
                        accept={`image/*,${RECEIPT_FILE_ACCEPT}`}
                        onChange={(event) =>
                          setTicketReceiptFile(event.target.files?.[0] ?? null)
                        }
                      />
                    </label>
                  }
                </>
              ) : null}
              {needsReceiptEvidence && actionItem && (
                <FinanceRequestReceipts
                  contractId={actionItem.sourceContextReference}
                  paymentId={actionItem.sourceReference}
                  selection={receiptEvidence}
                  onSelect={setReceiptEvidence}
                />
              )}
              {actionKind === 'APPROVE' &&
                actionItem?.operationSubtype === 'CHECK' && (
                  <label className="grid gap-2">
                    عملیات چک
                    <select
                      className="rounded-md border p-2"
                      value={checkAction}
                      onChange={(e) =>
                        setCheckAction(e.target.value as typeof checkAction)
                      }
                    >
                      {!actionItem.checkCustody && (
                        <option value="COLLECTION">دریافت چک عادی</option>
                      )}
                      {actionItem.checkCustody !== 'COLLECTION' && (
                        <option value="GUARANTEE">دریافت چک ضمانت</option>
                      )}
                      {actionItem.checkCustody === 'COLLECTION' && (
                        <option value="CLEAR">
                          ثبت وصول وجه با مدرک بانکی
                        </option>
                      )}
                    </select>
                  </label>
                )}
              {actionKind === 'APPROVE' &&
              actionItem?.source === 'SALES' &&
              (actionItem.operationSubtype !== 'CHECK' ||
                checkAction === 'CLEAR') ? (
                actionItem.destinationAccountId ? (
                  <div className="grid gap-2 rounded-xl border bg-muted/30 p-3">
                    <span>واریز به حساب</span>
                    <p className="font-semibold" dir="auto">
                      {declaredReceiptAccountLabel(actionItem, accounts)}
                    </p>
                    <small className="text-muted-foreground">
                      حساب مقصد قبلاً در پرداخت ثبت شده است.
                    </small>
                  </div>
                ) : (
                  <label className="grid gap-2">
                    <span>
                      {actionItem.operationSubtype === 'CHECK' &&
                      checkAction === 'CLEAR'
                        ? 'واریز به حساب'
                        : 'واریز به حساب (اختیاری)'}
                    </span>
                    <Select
                      value={accountId || 'none'}
                      onValueChange={(value) =>
                        setAccountId(value === 'none' ? '' : value)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="انتخاب حساب مقصد" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">بدون انتخاب حساب</SelectItem>
                        {accounts
                          .filter(
                            (account) =>
                              account.branchId ===
                                actionItem?.branchReference &&
                              account.currencyCode === paymentCurrency,
                          )
                          .map((account) => (
                            <SelectItem key={account.id} value={account.id}>
                              {receiptAccountLabel(account)} ·{' '}
                              {currencySymbol(account.currencyCode ?? '')}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAccountDialog(true);
                        setActionError('');
                      }}
                    >
                      <PlusCircle className="size-4" />
                      تعریف حساب جدید
                    </Button>
                  </label>
                )
              ) : null}
              {actionKind === 'APPROVE' &&
              actionItem?.source === 'SALES' &&
              (actionItem.operationSubtype !== 'CHECK' ||
                checkAction === 'CLEAR') ? (
                <div className="grid gap-3 rounded-2xl border border-blue-200 bg-blue-50/60 p-3 dark:border-blue-900 dark:bg-blue-950/20">
                  <label className="flex cursor-pointer items-start gap-3 text-sm font-bold">
                    <input
                      className="mt-1 size-4 accent-primary"
                      type="checkbox"
                      checked={issueDocumentDelivery}
                      onChange={(event) =>
                        setIssueDocumentDelivery(event.target.checked)
                      }
                    />
                    <span>
                      هم‌زمان مجوز تحویل مدارک به مشتری صادر شود
                      <small className="mt-1 block font-normal leading-5 text-muted-foreground">
                        این مجوز مستقل از خرید کارگزار و رزرواسیون است.
                      </small>
                    </span>
                  </label>
                </div>
              ) : null}
              {!(actionKind === 'PAYMENT' && actionItem?.ticketPurchase) ? (
                <label className="grid gap-2">
                  <span>
                    {actionKind === 'CORRECTION_REQUIRED'
                      ? 'دلیل اصلاح (الزامی)'
                      : 'توضیح مالی (اختیاری)'}
                  </span>
                  <Textarea
                    maxLength={500}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
              ) : null}
            </fieldset>
            {paymentUncertain ? (
              <p role="status">
                نتیجه پرداخت هنوز قطعی دریافت نشده؛ فقط همان عملیات را دوباره
                ارسال کنید. اطلاعات این تلاش ثابت می‌ماند.
              </p>
            ) : null}
            {actionError ? (
              <p className="text-sm text-destructive" role="alert">
                {actionError}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={
                  actionBusy ||
                  (needsReceiptEvidence && !receiptEvidence) ||
                  (actionKind === 'CORRECTION_REQUIRED' && !reason.trim()) ||
                  (actionKind === 'APPROVE' &&
                    actionItem?.source === 'SALES' &&
                    (actionItem.operationSubtype !== 'CHECK' ||
                      checkAction === 'CLEAR') &&
                    (!!actionItem.destinationAccountId ||
                      (actionItem.operationSubtype === 'CHECK' &&
                        checkAction === 'CLEAR')) &&
                    !accountId) ||
                  (actionKind === 'PAYMENT' &&
                    ((supplierPayment &&
                      (!bankSelection.brokerTransferId ||
                        !(
                          bankSelection.brokerReceiptId || ticketReceiptFile
                        ))) ||
                      !(supplierPayment ? exchangeOfficeId : accountId) ||
                      !paymentMethodId ||
                      !paidAmount))
                }
              >
                {actionBusy
                  ? 'در حال ثبت…'
                  : actionKind === 'PAYMENT' && supplierPayment
                    ? 'تأیید رسید و تسویه مبلغ حواله'
                    : 'ثبت عملیات'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={actionBusy || paymentUncertain}
                onClick={() => {
                  setActionItem(null);
                  setActionKind(null);
                }}
              >
                انصراف
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={accountDialog} onOpenChange={setAccountDialog}>
        <DialogContent dir="rtl" className={styles.actionDialog}>
          <DialogTitle>
            {actionKind === 'APPROVE'
              ? 'تعریف حساب دریافت'
              : 'تعریف حساب پرداخت'}
          </DialogTitle>
          <DialogDescription>
            این حساب فقط برای شعبه و ارز همین درخواست قابل انتخاب است.
          </DialogDescription>
          <form
            className="mt-4 grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void createAccount();
            }}
          >
            <label className="grid gap-2">
              <span>عنوان حساب</span>
              <Input
                required
                maxLength={160}
                placeholder="مثلاً حساب جاری شرکت"
                value={accountTitle}
                onChange={(event) => setAccountTitle(event.target.value)}
              />
            </label>
            <label className="grid gap-2">
              <span>نوع حساب</span>
              <Select
                value={accountKind}
                onValueChange={(value) =>
                  setAccountKind(value as FinanceSettlementAccountKind)
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="BANK">حساب بانکی</SelectItem>
                  <SelectItem value="CASH">صندوق نقدی</SelectItem>
                  <SelectItem value="POS">دستگاه پوز</SelectItem>
                  <SelectItem value="GATEWAY">درگاه پرداخت</SelectItem>
                </SelectContent>
              </Select>
            </label>
            {accountKind === 'BANK' ? (
              <label className="grid gap-2">
                <span>بانک</span>
                <Select value={accountBankId} onValueChange={setAccountBankId}>
                  <SelectTrigger>
                    <SelectValue placeholder="انتخاب بانک" />
                  </SelectTrigger>
                  <SelectContent>
                    {banks.map((bank) => (
                      <SelectItem key={bank.id} value={bank.id}>
                        {bank.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            ) : null}
            <label className="grid gap-2">
              <span>شناسه پوشیده حساب (اختیاری)</span>
              <Input
                dir="ltr"
                maxLength={80}
                placeholder="IR••••1234"
                value={accountMaskedId}
                onChange={(event) => setAccountMaskedId(event.target.value)}
              />
            </label>
            {actionError ? (
              <p className="text-sm text-destructive" role="alert">
                {actionError}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={
                  actionBusy ||
                  !accountTitle.trim() ||
                  (accountKind === 'BANK' && !accountBankId)
                }
              >
                ذخیره حساب
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={actionBusy}
                onClick={() => setAccountDialog(false)}
              >
                انصراف
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
