export const FINANCE_AUTHORIZATION_TYPES = [
  'RESERVATION_START',
  'RESERVATION_WITHOUT_DEPOSIT',
  'INSTALLMENTS_WITHOUT_DEPOSIT',
  'DOCUMENT_ISSUE',
  'DOCUMENT_RELEASE',
  'CHECK_DEADLINE_EXTENSION',
  'TRAVEL_WITHOUT_ORIGINAL',
  'CANCELLATION',
  'REACTIVATION',
] as const;
export type FinanceAuthorizationType =
  (typeof FINANCE_AUTHORIZATION_TYPES)[number];
export interface FinanceAuthorizationCommand {
  operationId: string;
  contractVersion: number;
  expectedVersion: number;
  type: FinanceAuthorizationType;
  action: 'GRANT' | 'REVOKE';
  reason: string;
  expiresAt?: string | null;
}
export interface FinanceWorkflowCheckInput {
  bankId: string;
  bankBranchId?: string | null;
  number: string;
  secureIdentifier?: string | null;
  issuer: string;
  beneficiary: string;
  amount: string;
  currencyCode: string;
  issueDate: string;
  dueDate: string;
  location: string;
  description: string;
}
export type TreasuryCheckType = 'RECEIVABLE' | 'PAYABLE';
export interface TreasuryCheckRegistration {
  operationId: string;
  contractVersion: number;
  type: TreasuryCheckType;
  sourceId: string;
  check: FinanceWorkflowCheckInput;
}
export const BANK_CHECK_ACTIONS = [
  'ISSUED',
  'HANDED_OVER',
  'DEPOSITED',
  'PARTIALLY_CLEARED',
  'CLEARED',
  'BANK_DEBIT',
  'BOUNCED',
] as const;
export interface FinanceCheckCommand {
  operationId: string;
  expectedVersion: number;
  action:
    | 'IMAGE_APPROVED'
    | 'IMAGE_REJECTED'
    | 'ORIGINAL_RECEIVED'
    | 'ORIGINAL_APPROVED'
    | 'ORIGINAL_REJECTED'
    | (typeof BANK_CHECK_ACTIONS)[number]
    | 'RETURNED'
    | 'CANCELLED';
  reason: string;
  occurredAt?: string;
  amount?: string;
  bankAccountId?: string;
  supplierPaymentId?: string;
  documentId?: string;
  documentVersionId?: string;
}
export interface FinanceContractWorkflowView {
  version: 2;
  contractId: string;
  branchId: string;
  contractVersion: number;
  fingerprint: string;
  bookId: string | null;
  reservationAllowed: boolean;
  issueAllowed: boolean;
  releaseAllowed: boolean;
  cancellationAuthorized: boolean;
  canRegisterGuarantees: boolean;
  guaranteeStatus:
    | 'NOT_REQUIRED'
    | 'IMAGES_PENDING'
    | 'ORIGINALS_PENDING'
    | 'FINANCE_REVIEW_PENDING'
    | 'CORRECTION_REQUIRED'
    | 'COMPLETE'
    | 'OVERDUE';
  deadlineAt: string | null;
  originalsReceivedOnTime: boolean;
  balances: {
    currencyCode: string;
    amount: string;
    confirmedPaid: string;
    outstanding: string;
  }[];
  blockers: string[];
  authorizations: {
    id: string;
    type: FinanceAuthorizationType;
    action: 'GRANT' | 'REVOKE';
    version: number;
    reason: string;
    expiresAt: string | null;
    createdAt: string;
  }[];
  checkSources: {
    id: string;
    type: TreasuryCheckType;
    label: string;
    amount: string;
    currencyCode: string;
  }[];
  collectionAccounts: { id: string; title: string; currencyCode: string }[];
  checks: {
    settlesByMovement: boolean;
    supplierPayments: {
      id: string;
      accountId: string;
      reference: string;
      amount: string;
      transferAt: string;
    }[];
    type: string;
    description: string;
    location: string;
    dueDate: string;
    history: {
      version: number;
      action: string;
      reason: string;
      occurredAt: string;
      amount: string | null;
      statementSequence: number | null;
    }[];
    id: string;
    number: string;
    amount: string;
    currencyCode: string;
    required: boolean;
    version: number;
    imageStatus: string;
    originalStatus: string;
    originalReceivedAt: string | null;
    originalApprovedAt: string | null;
    status: string;
    replacementOfId: string | null;
  }[];
}
