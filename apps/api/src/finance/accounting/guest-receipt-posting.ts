import type { Prisma } from '@nora/database';
import { unpostedGuestAllocations } from '../../sales/sales-receipt-allocation.public';
import { capturePostingEffect } from './daily-posting-source';
import {
  financeFiscalDay,
  settlementAccountBookWhere,
} from '../fiscal-context/finance-fiscal-storage';
import { nativeGatewayOwnsReceipt } from '../../sales/gateway-settlement-source.public';
import {
  gatewayBankIdentity,
  lockGatewayIdentity,
  verifiedGuestReceipt,
} from '../../site-commerce/guest-receipt-source.public';

type Tx = Prisma.TransactionClient;
export const guestCompany = 'NIYAYESH_SEIR_SAHAR';
export const guestRecognition = 'GUEST_GATEWAY_RECEIPT';
export const guestReclassification = 'GUEST_RECEIPT_ALLOCATION';

export async function guestDestinationMatches(
  tx: Tx,
  bookId: string,
  receipt: { branchId: string; destinationAccountId: string | null },
) {
  // Older receipts carry the verified bank reference, but not a stored destination account.
  return (
    !receipt.destinationAccountId ||
    !!(await tx.financeSettlementAccount.findFirst({
      where: {
        id: receipt.destinationAccountId,
        branchId: receipt.branchId,
        currencyCode: 'IRR',
        ...settlementAccountBookWhere(bookId),
      },
      select: { id: true },
    }))
  );
}

// Reusable by the signed callback and by a finance reviewer after book setup. Never scans past receipts.
export async function captureGuestPosting(tx: Tx, receiptId: string) {
  const receipt = await verifiedGuestReceipt(tx, receiptId);
  const policy = await tx.accountingPostingPolicy.findFirst({
    where: {
      enabled: true,
      kinds: { hasSome: [guestRecognition, guestReclassification] },
      book: {
        branchId: receipt.branchId,
        active: true,
        legalEntity: { code: guestCompany, isActive: true },
      },
    },
  });
  if (!policy) return;
  const identity = gatewayBankIdentity(
    receipt.terminalId,
    receipt.bankReference,
  );
  await lockGatewayIdentity(tx, identity);
  if (
    (await nativeGatewayOwnsReceipt(tx, identity)) ||
    !(await guestDestinationMatches(tx, policy.bookId, receipt))
  )
    return;
  const facts = {
    site: 'nss',
    source: 'WEBSITE_GUEST',
    method: 'ONLINE_GATEWAY',
    reference: receipt.bankReference,
    trackingNumber: receipt.trackingNumber,
    accountId: receipt.destinationAccountId,
  };
  async function periodFor(date: Date) {
    const day = financeFiscalDay(date);
    if (!day) return null;
    const periods = await tx.accountingPeriod.findMany({
      where: {
        bookId: policy!.bookId,
        startDate: { lte: day },
        endDate: { gte: day },
        status: 'OPEN',
        fiscalYear: { active: true },
      },
      take: 2,
    });
    return periods.length === 1 ? periods[0]!.id : null;
  }
  const common = {
    bookId: policy.bookId,
    branchId: receipt.branchId,
    currency: 'IRR',
  };
  const recognitionPeriod = await periodFor(receipt.verifiedAt);
  if (recognitionPeriod && policy.kinds.includes(guestRecognition))
    await capturePostingEffect(tx, {
      ...common,
      periodId: recognitionPeriod,
      facts,
      kind: guestRecognition,
      identity: guestRecognition + ':' + receipt.id,
      sourceVersion: receipt.attempt,
      occurredAt: receipt.verifiedAt,
      amount: receipt.amountRial,
      guestReceiptId: receipt.id,
    });
  if (!policy.kinds.includes(guestReclassification)) return;
  const allocations = await unpostedGuestAllocations(
    tx,
    receipt.id,
    policy.bookId,
  );
  for (const row of allocations) {
    const periodId = await periodFor(row.createdAt);
    if (periodId)
      await capturePostingEffect(tx, {
        ...common,
        periodId,
        kind: guestReclassification,
        identity: guestReclassification + ':' + row.id,
        sourceVersion: row.fingerprint,
        occurredAt: row.createdAt,
        amount: row.amount,
        contractId: row.targetContractId,
        guestAllocationId: row.id,
        facts: {
          ...facts,
          customerId: row.matchedCustomerId,
          receiptId: receipt.id,
        },
      });
  }
}
