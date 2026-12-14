import type { SalesContractDetail } from '../sales';

export interface FinanceOperationBasisV1 {
  type: 'SALE' | 'PURCHASE' | 'RECEIPT' | 'PAYMENT';
  group: 'SALES_PURCHASES' | 'RECEIPTS_PAYMENTS';
  id: string;
  owner: string;
  version: number | null;
  companyId: string | null;
  bookId: string | null;
  branchId: string | null;
  occurredAt: string | null;
  approvedAt: string | null;
  party: string | null;
  amounts: readonly { amount: string; currencyCode: string }[];
  state:
    | 'UNREVIEWED'
    | 'NEEDS_CONFIGURATION'
    | 'REVIEW_POSTING'
    | 'NO_ENTRY'
    | 'PENDING'
    | 'DRAFT'
    | 'POSTED'
    | 'ERROR'
    | 'ARCHIVED'
    | 'CORRECTION'
    | 'RESTRICTED'
    | 'MULTIPLE';
  effects: readonly { id: string; journalId: string | null }[];
}

/** Exact persisted relationships. Display numbers must never be used as lookup IDs. */
export interface FinanceSourceReferencesV1 {
  operation?: FinanceOperationBasisV1;
  pendingAccountingEvents?: { id: string; state: 'PENDING' | 'ERROR' }[];
  contracts: { id: string; number: string }[];
  journals: {
    id: string;
    bookId: string;
    periodId: string | null;
    number: number | null;
    auxiliaryNumber?: string | null;
    documentDate: string | null;
    status: string;
  }[];
}

export interface FinanceContractReadV1 {
  contract: SalesContractDetail;
  financialCompanyName?: string;
  academySale?: boolean;
  /** Current approved identity selected by Finance, independent of a historical posting. */
  salesOriginDetail?: { id: string; code: string; title: string } | null;
}

export interface FinanceJournalReadV1 {
  id: string;
  bookId: string;
  bookTitle: string;
  periodTitle: string | null;
  number: number | null;
  auxiliaryNumber: string | null;
  baseCurrency: string;
  debit: string;
  credit: string;
  documentDate: string | null;
  description: string;
  reference: string | null;
  status: string;
  lines: {
    id?: string;
    postingEffectId?: string;
    general?: { code: string; title: string } | null;
    group?: { code: string; title: string } | null;
    position: number;
    account: { code: string; title: string } | null;
    details: { level: number; code: string; title: string }[];
    description: string;
    debit: string;
    credit: string;
    currency: string | null;
    foreignAmount: string | null;
    rate: string | null;
    reportingFxSnapshotId?: string | null;
    reportingCurrency?: string | null;
    reportingRate?: string | null;
    reportingAmount?: string | null;
  }[];
}
