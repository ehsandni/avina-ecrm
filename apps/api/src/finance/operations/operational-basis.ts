import type {
  FinanceInboxItemV1,
  FinanceHistoryItemV1,
  FinanceOperationBasisV1,
} from '@nora/contracts';
import { currentFinanceFiscalRequest } from '../fiscal-context/finance-fiscal-storage';

type Basis = FinanceOperationBasisV1;
type Effect = {
  id: string;
  kind: string;
  recordId: string;
  requestId: string;
  reference?: string | null;
  lastError: string | null;
  journalId: string | null;
  fiscalPeriod?: { bookId: string } | null;
};

export function inboxBasis(item: FinanceInboxItemV1): Basis | undefined {
  const invoice = item.purchaseApprovalId !== undefined;
  const type = item.saleReview
    ? 'SALE'
    : item.purchaseReview || invoice
      ? 'PURCHASE'
      : item.kind === 'RECEIPT_VERIFICATION'
        ? 'RECEIPT'
        : undefined;
  if (!type) return;
  const scope = currentFinanceFiscalRequest();
  const decision = (
    item.saleReview?.decisions ?? item.purchaseReview?.decisions
  )?.at(-1);
  const accepted =
    (item.status === 'CLOSED' && decision?.action === 'APPROVE') ||
    item.status === 'APPROVED' ||
    item.status === 'RECEIPT_CONFIRMED' ||
    (invoice &&
      !!item.purchaseApprovalId &&
      ['READY_FOR_PAYMENT', 'PAYING', 'PAID'].includes(item.status));
  const approvedAt = accepted
    ? (decision?.decidedAt ?? item.reviewedAt ?? null)
    : null;
  const bookId = item.purchaseReview?.bookId ?? item.saleReview?.bookId ?? null;
  return {
    type,
    id: item.sourceReference,
    owner: item.source,
    version: item.sourceVersion,
    group: type === 'RECEIPT' ? 'RECEIPTS_PAYMENTS' : 'SALES_PURCHASES',
    companyId: scope?.company?.id ?? null,
    bookId,
    branchId: item.branchReference,
    occurredAt: type === 'RECEIPT' || invoice ? null : item.createdAt,
    approvedAt,
    amounts: item.saleReview?.totals ?? (item.amount ? [item.amount] : []),
    party: item.partyDisplaySnapshot,
    state:
      item.status === 'CLOSED' ||
      item.status === 'RECEIPT_VOIDED' ||
      (item.receiptContext && item.status === 'CANCELLED')
        ? 'ARCHIVED'
        : item.receiptContext?.contractCancelled
          ? 'CORRECTION'
          : ['REJECTED', 'CORRECTION_REQUIRED', 'CANCELLED'].includes(
                item.status,
              )
            ? 'CORRECTION'
            : !accepted
              ? 'UNREVIEWED'
              : !bookId
                ? 'NEEDS_CONFIGURATION'
                : 'REVIEW_POSTING',
    effects: [],
  };
}

export function historyBasis(item: FinanceHistoryItemV1): Basis {
  return {
    type: item.direction,
    group: 'RECEIPTS_PAYMENTS',
    id: item.id,
    owner: item.source,
    version: item.sourceVersion ?? null,
    companyId: currentFinanceFiscalRequest()?.company?.id ?? null,
    bookId: null,
    branchId: item.branchId ?? null,
    occurredAt: item.occurredAt,
    approvedAt: item.approvedAt ?? null,
    amounts: [{ amount: item.amount, currencyCode: item.currencyCode }],
    party: item.party ?? null,
    state: 'NEEDS_CONFIGURATION',
    effects: [],
  };
}

/** Attach only the effects of this operation. Related contract journals remain available as navigation links. */
export function accountingBasis(
  basis: Basis,
  rows: Effect[],
  journals: {
    id: string;
    status: string;
    bookId: string;
    sourceKey: string | null;
  }[],
  canRead: boolean,
  invoiceApprovalId?: string | null,
): Basis {
  if (!canRead) return { ...basis, state: 'RESTRICTED' };
  const book = currentFinanceFiscalRequest()?.bookId;
  const exact = rows.filter((e) => {
    if (!e.id || (book && e.fiscalPeriod?.bookId !== book)) return false;
    if (basis.type === 'SALE')
      return (
        e.kind === 'SALES_CONTRACT_CONFIRMED' &&
        e.requestId === basis.id &&
        e.reference?.startsWith('SC:' + basis.version + ':')
      );
    if (basis.type === 'PURCHASE')
      return invoiceApprovalId
        ? e.kind === 'SUPPLIER_INVOICE_APPROVED' &&
            e.recordId === invoiceApprovalId
        : ['TICKET_PAYABLE', 'RESERVATION_PAYABLE'].includes(e.kind) &&
            e.recordId === basis.id;
    return e.recordId === basis.id && e.kind !== 'SALES_CONTRACT_CONFIRMED';
  });
  const native = journals.filter(
    (j) =>
      exact.some((e) => e.journalId === j.id) ||
      j.sourceKey === basis.owner + ':' + basis.id,
  );
  const states = new Set<Basis['state']>();
  for (const e of exact)
    if (!e.journalId) {
      // A stale dispatch error must not reopen an archived receipt or override review.
      if (
        basis.type === 'RECEIPT' &&
        (basis.state === 'ARCHIVED' || basis.state === 'CORRECTION')
      )
        continue;
      states.add(e.lastError ? 'ERROR' : 'PENDING');
    }
  for (const j of native)
    states.add(
      j.status === 'POSTED'
        ? 'POSTED'
        : ['CANCELLED', 'VOID'].includes(j.status)
          ? 'CORRECTION'
          : 'DRAFT',
    );
  const books = new Set([
    ...native.map((j) => j.bookId),
    ...exact.flatMap((e) => (e.fiscalPeriod ? [e.fiscalPeriod.bookId] : [])),
  ]);
  const effects = exact.map((e) => ({
    id: e.id,
    journalId: native.find((j) => j.id === e.journalId)?.id ?? null,
  }));
  return {
    ...basis,
    bookId: basis.bookId ?? (books.size === 1 ? [...books][0]! : null),
    effects,
    state: states.has('ERROR')
      ? 'ERROR'
      : states.size > 1
        ? 'MULTIPLE'
        : ([...states][0] ?? basis.state),
  };
}
