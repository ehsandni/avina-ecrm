export * from './contract-workflow';
import type { WorkbenchMissionV1 } from '../workbench/requests';
import type { FinanceSourceReferencesV1 } from './source-references';
export * from './accounting-events';
import type { HotelPurchaseSavingsV1 } from '../travel/hotel-savings';
export const FINANCE_CONTRACT_VERSION = 'finance.v1-proposal' as const;
export const FINANCE_API_PREFIX = '/api/v1/finance' as const;
export const FINANCE_FOUNDATION_NOTICE =
  'Decision-gated proposal; no persistence, no posting, no authoritative FX, no approval workflow, and no financial release execution is active.' as const;

export const financeCurrencyCodes = [
  'IRR',
  'USD',
  'EUR',
  'TRY',
  'AED',
] as const;
export type FinanceCurrencyCode = (typeof financeCurrencyCodes)[number];

export interface MoneyContract {
  /** Canonical decimal string; consumers must not parse this as a floating number. */
  amount: string;
  currencyCode: FinanceCurrencyCode;
}

export interface FinancePublicReference {
  module:
    'CUSTOMERS' | 'SALES' | 'RESERVATIONS' | 'PURCHASES' | 'HR' | 'MASTER_DATA';
  type: string;
  id: string;
  version?: number;
  displaySnapshot?: string;
}

export interface ExchangeRateContract {
  id: string;
  baseCurrencyCode: FinanceCurrencyCode;
  quoteCurrencyCode: FinanceCurrencyCode;
  rate: string;
  sourceReference: string;
  validAt: string;
  status: 'DRAFT' | 'APPROVED';
  approvedByReference: string | null;
  approvedAt: string | null;
}

export type FinanceDocumentStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'POSTED'
  | 'REVERSED'
  | 'CANCELLED';

export type FinancialReleaseStatus = 'BLOCKED' | 'CONDITIONAL' | 'APPROVED';
export type FinancialReleaseBasis =
  | 'FULL_SETTLEMENT'
  | 'APPROVED_CREDIT'
  | 'APPROVED_PAYMENT_PLAN'
  | 'VALID_CHECK'
  | 'MANAGER_EXCEPTION';

export type CheckDirection = 'RECEIVABLE' | 'PAYABLE';
export type CheckStatus =
  | 'RECEIVED'
  | 'DEPOSITED'
  | 'CLEARED'
  | 'BOUNCED'
  | 'RETURNED'
  | 'ENDORSED'
  | 'ISSUED'
  | 'DELIVERED'
  | 'DUE'
  | 'PAID'
  | 'CANCELLED';

export interface FinanceActorContract {
  actorReference: string;
  branchReference: string;
  legalEntityReference: string;
  permissions: readonly string[];
}

export interface FinanceListQuery {
  search: string;
  branchReference: string | null;
  fiscalPeriodReference: string | null;
  currencyCode: FinanceCurrencyCode | 'ALL';
  status: string;
  partyReference: string | null;
  sortBy: 'createdAt' | 'updatedAt' | 'dueAt' | 'amount';
  sortDirection: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface FinancePage<T> {
  data: readonly T[];
  meta: { page: number; pageSize: number; total: number };
}

export interface JournalLineContract {
  accountReference: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: MoneyContract;
  baseAmount: MoneyContract;
  partyReference?: FinancePublicReference;
  costCenterReference?: string;
  projectReference?: string;
  contractReference?: FinancePublicReference;
}

export interface JournalDraftContract {
  legalEntityReference: string;
  fiscalPeriodReference: string;
  documentDate: string;
  description: string;
  sourceReference: FinancePublicReference | null;
  lines: readonly JournalLineContract[];
  idempotencyKey: string;
  expectedVersion: number;
}

export interface FinancialReleaseEvaluationContract {
  contractReference: FinancePublicReference;
  documentReferences: readonly FinancePublicReference[];
  requestedStatus: FinancialReleaseStatus;
  basis: FinancialReleaseBasis;
  reason: string;
  exceptionExpiresAt: string | null;
  secondApproverReference: string | null;
  expectedVersion: number;
  idempotencyKey: string;
}

export interface ApprovalRequestContract {
  operationType:
    'PURCHASE' | 'PAYMENT' | 'REFUND' | 'MANUAL_JOURNAL' | 'RELEASE_EXCEPTION';
  amount: MoneyContract;
  branchReference: string;
  makerReference: string;
  checkerReference: string | null;
  reason: string;
}

export interface FinanceEventEnvelope<TType extends string, TPayload> {
  eventId: string;
  eventType: TType;
  version: 1;
  occurredAt: string;
  traceId: string;
  actorReference: string | null;
  aggregateId: string;
  payload: TPayload;
}

export type SalesContractActivatedV1 = FinanceEventEnvelope<
  'sales.contract.activated',
  {
    contractReference: FinancePublicReference;
    payerReference: FinancePublicReference;
    passengerReferences: readonly FinancePublicReference[];
    serviceReferences: readonly FinancePublicReference[];
    saleTotal: MoneyContract;
    paymentTermsReference: string;
  }
>;

export type SalesContractAmendedV1 = FinanceEventEnvelope<
  'sales.contract.amended',
  {
    contractReference: FinancePublicReference;
    previousVersion: number;
    currentVersion: number;
    saleTotal: MoneyContract;
  }
>;

export type ReservationDocumentIssuedV1 = FinanceEventEnvelope<
  'reservation.travel_document.issued',
  {
    contractReference: FinancePublicReference;
    serviceReference: FinancePublicReference;
    documentReference: FinancePublicReference;
    passengerReferences: readonly FinancePublicReference[];
  }
>;

export type PurchaseInvoiceApprovedV1 = FinanceEventEnvelope<
  'purchase.invoice_approved',
  {
    purchaseInvoiceReference: FinancePublicReference;
    supplierReference: FinancePublicReference;
    contractReference: FinancePublicReference | null;
    serviceReference: FinancePublicReference | null;
    grossPurchase: MoneyContract;
    supplierDiscount: MoneyContract;
    feesAndCosts: MoneyContract;
    netPurchase: MoneyContract;
  }
>;

export type CustomerReferenceResolvedV1 = FinanceEventEnvelope<
  'customer.reference.resolved',
  {
    customerReference: FinancePublicReference;
    displaySnapshot: string;
    status: 'ACTIVE' | 'INACTIVE';
  }
>;

export type HrPayrollInputApprovedV1 = FinanceEventEnvelope<
  'employee.payroll_input_approved',
  {
    payrollBatchReference: FinancePublicReference;
    payableTotal: MoneyContract;
    itemCount: number;
  }
>;

export type FinanceInboundEventV1 =
  | SalesContractActivatedV1
  | SalesContractAmendedV1
  | ReservationDocumentIssuedV1
  | PurchaseInvoiceApprovedV1
  | CustomerReferenceResolvedV1
  | HrPayrollInputApprovedV1;

export type PaymentConfirmedV1 = FinanceEventEnvelope<
  'finance.payment.confirmed',
  {
    paymentReference: string;
    contractReference: FinancePublicReference | null;
    amount: MoneyContract;
  }
>;

export type FinancialReleaseChangedV1 = FinanceEventEnvelope<
  'finance.financial_release.changed',
  {
    contractReference: FinancePublicReference;
    documentReferences: readonly FinancePublicReference[];
    status: FinancialReleaseStatus;
    basis: FinancialReleaseBasis;
    expiresAt: string | null;
  }
>;

export type CheckDueSoonV1 = FinanceEventEnvelope<
  'finance.check.due_soon',
  {
    checkReference: string;
    direction: CheckDirection;
    dueAt: string;
    amount: MoneyContract;
    partyReference: FinancePublicReference;
  }
>;

export type FinanceOutboundEventV1 =
  PaymentConfirmedV1 | FinancialReleaseChangedV1 | CheckDueSoonV1;

export type FinanceAction =
  | 'workspace.read'
  | 'journal.read'
  | 'journal.create'
  | 'journal.approve'
  | 'receipt.create'
  | 'payment.create'
  | 'payment.approve'
  | 'refund.create'
  | 'refund.approve'
  | 'check.manage'
  | 'settlement.manage'
  | 'exchange_rate.read'
  | 'exchange_rate.approve'
  | 'financial_release.read'
  | 'financial_release.approve'
  | 'financial_release.override'
  | 'export.request';

export const financePermissionMatrix: Readonly<Record<FinanceAction, string>> =
  {
    'workspace.read': 'finance.read',
    'journal.read': 'finance.journal.read',
    'journal.create': 'finance.journal.create',
    'journal.approve': 'finance.journal.approve',
    'receipt.create': 'finance.receipt.create',
    'payment.create': 'finance.payment.create',
    'payment.approve': 'finance.payment.approve',
    'refund.create': 'finance.refund.create',
    'refund.approve': 'finance.refund.approve',
    'check.manage': 'finance.check.manage',
    'settlement.manage': 'finance.settlement.manage',
    'exchange_rate.read': 'finance.exchange_rate.read',
    'exchange_rate.approve': 'finance.exchange_rate.approve',
    'financial_release.read': 'finance.financial_release.read',
    'financial_release.approve': 'finance.financial_release.approve',
    'financial_release.override': 'finance.financial_release.override',
    'export.request': 'finance.export',
  };

export function hasFinancePermission(
  grantedPermissions: readonly string[],
  action: FinanceAction,
): boolean {
  return grantedPermissions.includes(financePermissionMatrix[action]);
}

export const financeEndpointProposals = {
  dashboard: `${FINANCE_API_PREFIX}/dashboard`,
  inbox: `${FINANCE_API_PREFIX}/inbox`,
  journals: `${FINANCE_API_PREFIX}/journals`,
  receipts: `${FINANCE_API_PREFIX}/receipts`,
  payments: `${FINANCE_API_PREFIX}/payments`,
  transfers: `${FINANCE_API_PREFIX}/transfers`,
  checks: `${FINANCE_API_PREFIX}/checks`,
  invoices: `${FINANCE_API_PREFIX}/invoices`,
  settlements: `${FINANCE_API_PREFIX}/settlements`,
  exchangeRates: `${FINANCE_API_PREFIX}/exchange-rates`,
  releases: `${FINANCE_API_PREFIX}/financial-releases`,
  exportRequests: `${FINANCE_API_PREFIX}/export-requests`,
} as const;

export const financeConsumerCompatibility = {
  sales:
    'Consumes sales.contract.activated/amended v1 by stable reference; no Sales table access.',
  reservations:
    'Consumes reservation.travel_document.issued v1 and publishes release changes; no Reservation table access.',
  purchases:
    'Consumes purchase.invoice_approved v1 including immutable price components; no Procurement table access.',
  customers:
    'Consumes public customer reference/display snapshots only; no customer PII or table access.',
  hr: 'Consumes only approved aggregate payroll input; no attendance, contract, or evaluation access.',
} as const;

export const financeWorkflowContracts = {
  receiptVerificationRequest: 'finance.receipt-verification-request.v1',
  receiptConfirmed: 'finance.receipt-confirmed.v1',
  receiptRejected: 'finance.receipt-rejected.v1',
  paymentRequest: 'finance.payment-request.v1',
  paymentApproved: 'finance.payment-approved.v1',
  paymentCompleted: 'finance.payment-completed.v1',
  paymentRejected: 'finance.payment-rejected.v1',
  correctionRequested: 'finance.correction-requested.v1',
  financialReleaseChanged: 'finance.financial-release-changed.v1',
  accountingSource: 'finance.accounting-source.v1',
} as const;

export type FinanceRequestStatus =
  | 'CLOSED'
  | 'NEW'
  | 'UNDER_REVIEW'
  | 'CORRECTION_REQUIRED'
  | 'APPROVED'
  | 'READY_FOR_PAYMENT'
  | 'PAYING'
  | 'PAID'
  | 'RECEIPT_CONFIRMED'
  | 'RECEIPT_VOIDED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'RETURNED'
  | 'REQUIRES_MANUAL_REVIEW';

export type FinanceRequestSourceModule =
  'SALES' | 'RESERVATIONS' | 'PROCUREMENT' | 'HR' | 'OTHER';

export type FinanceInboxSource =
  'SALES' | 'HR' | 'RESERVATIONS' | 'PURCHASES' | 'FINANCE';
export type FinanceInboxSourceConnection =
  'CONNECTED' | 'NOT_CONNECTED' | 'UNAVAILABLE';

export interface FinanceInboxSourceStateV1 {
  source: FinanceInboxSource;
  connection: FinanceInboxSourceConnection;
  itemCount: number;
  message: string;
}

export type FinanceReviewDecision =
  'APPROVE' | 'REJECT' | 'CORRECTION_REQUIRED';
export interface FinanceReviewCommandV1 {
  operationId: string;
  sourceVersion: number;
  expectedFinanceVersion: number;
  action: FinanceReviewDecision;
  reason?: string;
}
export interface FinanceSourceDecisionV1 {
  id: string;
  sourceVersion: number;
  financeVersion: number;
  actorId: string;
  decidedAt: string;
  action: FinanceReviewDecision;
  reason: string | null;
}
export type FinanceInboxCategory =
  | 'SALE'
  | 'PURCHASE'
  | 'RECEIPT'
  | 'PAYMENT'
  | 'PETTY_CASH'
  | 'TREASURY'
  | 'CORRECTION'
  | 'OTHER';
export interface FinanceInboxItemV1 {
  /** Sales declaration and current contract lifecycle. Receipt status is independent. */
  receiptContext?: {
    customerId: string;
    customerDetails?: readonly { code: string; title: string }[];
    contractCancelled: boolean;
    paymentReference: string | null;
  };
  reviewedAt?: string | null;
  purchaseApprovalId?: string | null;
  operationSubtype?: string;
  checkCustody?: 'COLLECTION' | 'GUARANTEE';
  purchaseReview?: {
    sourceType: 'SERVICE' | 'TICKET';
    bookId: string;
    decisions: readonly FinanceSourceDecisionV1[];
  };
  saleReview?: {
    workflowVersion?: 2;
    issuerId: string | null;
    issuerName: string | null;
    financialCompany: string | null;
    bookId: string | null;
    site: string | null;
    customerId: string;
    payerId: string;
    salespersonId: string | null;
    staff?: { id: string; personnelCode: string; name: string };
    customerDetails?: readonly { id: string; code: string; title: string }[];
    sourceStatus: string;
    settlementStatus: string;
    totals: readonly { amount: string; currencyCode: string }[];
    decisions: readonly FinanceSourceDecisionV1[];
  };
  references?: FinanceSourceReferencesV1;
  fiscalBucket?: 'CURRENT' | 'CARRY_FORWARD';
  carryForward?: {
    originalDate: string;
    originalPeriodId: string | null;
    originalYearTitle: string | null;
    balances: readonly {
      currencyCode: string;
      originalAmount: string;
      remainingAmount: string;
    }[];
  };
  /** Existing Sales declaration; optional for historical payments. */
  destinationAccountTitle?: string | null;
  /** Sales-declared destination; Finance must independently approve the receipt. */
  destinationAccountId?: string | null;
  /** Absent in older producers. Internal expense clearance is not a second cash payment. */
  direction?: 'RECEIPT' | 'PAYMENT' | 'NON_CASH';
  purchaseFx?: readonly FinancePurchaseFxV1[];
  version: 1;
  id: string;
  source: FinanceInboxSource;
  kind:
    | 'SALE_REVIEW'
    | 'PURCHASE_REVIEW'
    | 'RECEIPT_VERIFICATION'
    | 'PAYMENT_REQUEST'
    | 'HR_REFERRAL'
    | 'PAYROLL_REQUEST'
    | 'OPERATIONAL_REQUEST'
    | 'RETURN_CORRECTION';
  sourceReference: string;
  /** Stable reference needed by the owning module to apply an inbox action. */
  sourceContextReference: string;
  contractReference: string | null;
  title: string;
  partyDisplaySnapshot: string | null;
  description: string;
  /** The producer's exact decimal string and registered currency code. */
  amount: { amount: string; currencyCode: string } | null;
  settlement: {
    paidAmount: string;
    remainingAmount: string;
  } | null;
  status: FinanceRequestStatus;
  dueAt: string | null;
  createdAt: string;
  requesterDisplaySnapshot: string | null;
  branchReference: string;
  sourceVersion: number;
  /** Latest Finance revision, distinct from the producer's source version. */
  financeVersion?: number;
  origin: 'PERSISTED_SOURCE';
  /** Public HR referral projection, not a payroll/payment instruction. */
  hrReferral?: {
    canRespond: boolean;
    response: string | null;
    sourceId?: string | undefined;
    mission?: WorkbenchMissionV1 | undefined;
  };
  /** Atomic Reservations submission; absent on legacy single-service purchases. */
  reservationPurchase?: {
    lines: readonly {
      hotelSavings?: HotelPurchaseSavingsV1;
      purchaseId: string;
      createdAt?: string;
      sourceVersion?: number;
      serviceTitle: string;
      supplierName: string;
      amount: string;
      currencyCode: string;
      paidAmount: string;
      remainingAmount: string;
      financeVersion: number;
      status: 'PENDING' | 'PARTIALLY_PAID' | 'PAID' | 'REJECTED';
    }[];
    totals: readonly { amount: string; currencyCode: string }[];
  };
  /** Present only for the Ticket Catalog purchase envelope. */
  ticketPurchase?: {
    costVersion?: number;
    costCreatedAt?: string;
    seatCount: number | null;
    unitCost: string | null;
    paymentCount: number;
  } | null;
}

/** Fixed child refund in invoice currency. Compare before rounding the seat average. */
export function validTicketChildRebate(
  value: unknown,
  total: string,
  seats: number | null,
) {
  if (
    typeof value !== 'string' ||
    !/^(?:0|[1-9]\d{0,17})(?:\.\d{1,4})?$/.test(value)
  )
    return false;
  const units = (amount: string) => {
    const [whole, fraction = ''] = amount.split('.');
    return BigInt(whole + fraction.padEnd(4, '0'));
  };
  if (units(value) === 0n) return true;
  return (
    !!seats &&
    Number.isSafeInteger(seats) &&
    seats > 0 &&
    /^\d+(?:\.\d{1,4})?$/.test(total) &&
    units(value) * BigInt(seats) <= units(total)
  );
}

/** Finance owns these confirmed purchase figures; a catalog estimate is never a cost. */
export interface FinanceTicketCostCommandV1 {
  purchaseRateToIrr?: string;
  version: 1;
  operationId?: string;
  expectedCostVersion?: number;
  /** New ticket purchase flow: the server calculates the invoice from these values. */
  seatCount?: number;
  childRebate?: string;
  unitCost?: string;
  /** Exact total for all purchased seats; mutually exclusive with unitCost. */
  totalCost?: string;
  /** Legacy values remain accepted only for existing callers. */
  adultUnitCost?: string;
  childUnitCost?: string;
  invoiceAmount?: string;
  currencyCode: string;
}

export interface FinanceTicketPaymentCommandV1 {
  transferProofId?: string | null;
  beneficiaryId?: string | null;
  brokerTransferId?: string | null;
  brokerReceiptId?: string | null;
  version: 1;
  /** Reuse this UUID for retries of the same payment, never for another payment. */
  operationId?: string;
  expectedPaymentVersion?: number;
  costRevisionId: string;
  accountId?: string | null;
  payingSupplierId?: string | null;
  exchangeOfficeId?: string | null;
  paymentMethodId: string;
  paidAmount: string;
  exchangeRateToIrr: string;
  transferAt: string;
  paymentReference?: string | null;
}

export interface FinancePaidTicketCostV1 {
  version: 1;
  requestId: string;
  offerId: string;
  offerVersion: number;
  costRevisionId: string;
  adultUnitCost: string;
  childUnitCost: string;
  childRebate?: string;
  seatCount?: number | null;
  unitCost?: string | null;
  invoiceAmount: string;
  currencyCode: string;
  paidAt: string;
}

export * from './bank-accounts';

export type FinanceSettlementAccountKind = 'BANK' | 'CASH' | 'POS' | 'GATEWAY';

export interface FinanceSettlementAccountV1 {
  version: number;
  id: string;
  branchId: string;
  title: string;
  kind: FinanceSettlementAccountKind;
  currencyCode: string;
  bankId: string | null;
  bankName: string | null;
  maskedIdentifier: string | null;
  isActive: boolean;
}

export interface FinanceSettlementAccountCreateV1 {
  version: 1;
  branchId: string;
  title: string;
  kind: FinanceSettlementAccountKind;
  currencyCode: string;
  bankId?: string | null;
  maskedIdentifier?: string | null;
}

export interface FinancePaymentMethodOptionV1 {
  id: string;
  name: string;
  channel:
    | 'CASH'
    | 'POS'
    | 'BANK_TRANSFER'
    | 'ONLINE_GATEWAY'
    | 'CREDIT'
    | 'WALLET'
    | 'OTHER';
}

export interface FinanceBankOptionV1 {
  id: string;
  name: string;
}

export type FinanceCustomerDocumentDeliveryBasisV1 =
  | 'AFTER_RECEIPT'
  | 'FULL_SETTLEMENT'
  | 'MANAGER_EXCEPTION'
  | 'RESERVATION_PERMISSION';

export interface FinanceCustomerDocumentDeliveryAuthorizationV1 {
  version: number;
  approved: boolean;
  basis: FinanceCustomerDocumentDeliveryBasisV1 | null;
  reason: string;
  exceptionExpiresAt: string | null;
  updatedAt: string | null;
  updatedByUserId: string | null;
}

export interface FinanceCustomerDocumentDeliveryCandidateV1 {
  canApproveReservationDelivery?: boolean;
  contractId: string;
  contractNumber: string;
  branchId: string;
  customerNameSnapshot: string;
  settlementStatus: 'UNPAID' | 'PARTIALLY_SETTLED' | 'SETTLED' | 'OVERPAID';
  hasConfirmedPayment: boolean;
  delivery: FinanceCustomerDocumentDeliveryAuthorizationV1;
}

export interface FinanceCustomerDocumentDeliveryCommandV1 {
  expectedVersion: number;
  approved: boolean;
  basis: FinanceCustomerDocumentDeliveryBasisV1;
  reason: string;
  secondApproverReference?: string | null;
  exceptionExpiresAt?: string | null;
}

export interface FinanceReceiptDecisionCommandV1 {
  evidence?: { documentId: string; versionId: string };
  checkAction?: 'COLLECTION' | 'GUARANTEE' | 'CLEAR';
  version: 1;
  accountId?: string | null;
  contractId: string;
  action: 'APPROVE' | 'CORRECTION_REQUIRED';
  reason?: string | null;
  documentDelivery?: Omit<
    FinanceCustomerDocumentDeliveryCommandV1,
    'expectedVersion'
  > & {
    expectedVersion?: number;
  };
}

export interface FinanceProcurementInvoiceDecisionCommandV1 {
  operationId?: string;
  version: 1;
  expectedVersion: number;
  expectedSourceVersion?: number;
  action: 'APPROVE' | 'CORRECTION_REQUIRED';
  reason?: string | null;
}

export interface FinanceProcurementInvoicePaymentCommandV1 {
  transferProofId?: string | null;
  operationId?: string;
  beneficiaryId?: string | null;
  brokerTransferId?: string | null;
  brokerReceiptId?: string | null;
  version: 1;
  expectedVersion: number;
  expectedSourceVersion?: number;
  accountId?: string | null;
  payingSupplierId?: string | null;
  exchangeOfficeId?: string | null;
  paymentMethodId: string;
  paidAmount: string;
  exchangeRateToIrr?: string | null;
  transferAt: string;
  paymentReference?: string | null;
  reason?: string | null;
}

export interface FinanceProcurementCorrectionDecisionCommandV1 {
  version: 1;
  expectedVersion: number;
  action: 'APPROVE' | 'CORRECTION_REQUIRED';
  reason?: string | null;
}

export interface FinanceInboxV1 {
  version: 1;
  generatedAt: string;
  items: readonly FinanceInboxItemV1[];
  sources: readonly FinanceInboxSourceStateV1[];
}

export interface FinanceRequestBaseV1 {
  requestReference: string;
  sourceModule: FinanceRequestSourceModule;
  sourceReference: FinancePublicReference;
  contractReference: FinancePublicReference | null;
  partyReference: FinancePublicReference;
  partyDisplaySnapshot: string;
  description: string;
  amount: MoneyContract;
  rialEquivalent: MoneyContract | null;
  exchangeRateReference: string | null;
  createdAt: string;
  dueAt: string | null;
  requestedByReference: string;
  documentReferences: readonly FinancePublicReference[];
  branchReference: string;
  legalEntityReference: string;
  version: number;
  idempotencyKey: string;
}

export type FinanceReceiptVerificationRequestV1 = FinanceEventEnvelope<
  'finance.receipt-verification-request.v1',
  FinanceRequestBaseV1 & {
    declaredPaymentMethod: string;
    declaredPaidAt: string;
    declaredTrackingReference: string | null;
    contractAmount: MoneyContract;
    previouslyConfirmedAmount: MoneyContract;
  }
>;

export type FinancePaymentRequestV1 = FinanceEventEnvelope<
  'finance.payment-request.v1',
  FinanceRequestBaseV1 & {
    serviceReference: FinancePublicReference | null;
    supplierReference: FinancePublicReference;
    grossPurchase: MoneyContract;
    supplierDiscount: MoneyContract;
    netPurchase: MoneyContract;
    invoiceReference: string | null;
    maskedDestinationAccount: string | null;
  }
>;

export interface FinanceWorkflowResultV1 {
  requestReference: string;
  sourceReference: FinancePublicReference;
  status: FinanceRequestStatus;
  financeNote: string;
  receiptOrPaymentReference: string | null;
  journalReference: string | null;
  trackingReference: string | null;
  occurredAt: string;
  version: number;
}

export function normalizeFinanceListQuery(
  input: Partial<FinanceListQuery>,
): FinanceListQuery {
  const page = Number.isFinite(input.page)
    ? Math.max(1, Math.trunc(input.page!))
    : 1;
  const pageSize = Number.isFinite(input.pageSize)
    ? Math.min(100, Math.max(1, Math.trunc(input.pageSize!)))
    : 25;
  return {
    search: input.search?.trim().slice(0, 100) ?? '',
    branchReference: input.branchReference?.trim() || null,
    fiscalPeriodReference: input.fiscalPeriodReference?.trim() || null,
    currencyCode: input.currencyCode ?? 'ALL',
    status: input.status?.trim() || 'ALL',
    partyReference: input.partyReference?.trim() || null,
    sortBy: input.sortBy ?? 'updatedAt',
    sortDirection: input.sortDirection === 'asc' ? 'asc' : 'desc',
    page,
    pageSize,
  };
}

/** Append-only operational evidence, independent of the pending inbox. */
export type FinanceHistorySourceV1 =
  'SALES' | 'TICKET' | 'RESERVATIONS' | 'INVOICE' | 'OPERATIONAL';
export interface FinanceHistoryQueryV1 {
  /** Inclusive ISO date range in UTC; applied before pagination. */
  from?: string;
  to?: string;
  cursor?: string;
  /** Exact persisted transaction ID; never a pending request ID. */
  recordId?: string | undefined;
  direction?: 'RECEIPT' | 'PAYMENT';
  source?: FinanceHistorySourceV1;
  requestId?: string;
}
export interface FinanceHistoryItemV1 {
  approvedAt?: string | null;
  branchId?: string;
  party?: string | null;
  sourceVersion?: number | null;
  references?: FinanceSourceReferencesV1;
  id: string;
  source: FinanceHistorySourceV1;
  requestId: string;
  direction: 'RECEIPT' | 'PAYMENT';
  title: string;
  occurredAt: string;
  amount: string;
  currencyCode: string;
  accountId: string | null;
  accountTitle: string | null;
  method: string | null;
  reference: string | null;
  installment: number | null;
  cumulativePaid: string | null;
  remainingAmount: string | null;
}
export interface FinanceHistoryV1 {
  version: 1;
  items: readonly FinanceHistoryItemV1[];
  nextCursor: string | null;
}

export interface FinanceInboxQueryV1 {
  fiscalBucket?: 'CURRENT' | 'CARRY_FORWARD' | undefined;
  /** Finance review grouping, applied before pagination and export. */
  approvalGroup?: 'PENDING' | 'APPROVED' | 'ARCHIVED' | undefined;
  category?: FinanceInboxCategory | undefined;
  sortBy?: 'createdAt' | 'dueAt' | 'amount';
  sortDirection?: 'asc' | 'desc';
  search?: string;
  source?: FinanceInboxSource | undefined;
  status?: FinanceRequestStatus | 'OPEN' | 'CLOSED' | undefined;
  branchId?: string;
  person?: string;
  currencyCode?: string;
  minAmount?: string;
  maxAmount?: string;
  fromDate?: string;
  toDate?: string;
  dueFrom?: string;
  dueTo?: string;
  page?: number;
  pageSize?: number;
}
export interface FinanceInboxPageV1 extends FinanceInboxV1 {
  total: number;
  page: number;
  pageSize: number;
  summary: {
    openCount: number;
    overdueCount: number;
    receiptCount: number;
    paymentCount: number;
  };
}
export interface FinanceExportQueryV1 extends FinanceInboxQueryV1 {
  scope?: 'INBOX' | 'HISTORY' | 'RECEIPT';
  historySource?: FinanceHistorySourceV1 | undefined;
  direction?: 'RECEIPT' | 'PAYMENT' | undefined;
  requestId?: string | undefined;
  recordId?: string | undefined;
}
export interface FinanceExportSnapshotV1 {
  version: 1;
  scope: 'INBOX' | 'HISTORY' | 'RECEIPT';
  title: string;
  generatedAt: string;
  preparedBy: string;
  filterSnapshot: FinanceExportQueryV1 & {
    company?: string;
    fiscalYear?: string;
    fiscalPeriodId?: string;
  };
  columns: readonly { label: string; type: 'TEXT' | 'DECIMAL' | 'DATE' }[];
  rows: readonly (readonly (string | null)[])[];
  /** Currency totals are never combined or implicitly converted. */
  totals: readonly { currencyCode: string; amount: string }[];
  warnings: readonly string[];
}

export interface FinancePurchaseFxV1 {
  referenceId: string;
  currencyCode: string;
  foreignAmount: string;
  rateToIrr: string | null;
  source: string | null;
  baselineAt: string;
  baselineEquivalent: string | null;
  paidForeignAmount: string;
  paidBaselineEquivalent: string | null;
  actualPaidEquivalent: string | null;
  realizedGainLoss: string | null;
  averagePaidRateToIrr?: string | null;
  gainLossPerUnit?: string | null;
}

export * from './receipt-allocation';
export * from './fiscal-context';
