import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';
import {
  financialDate,
  recordFinancialEvent,
} from '../finance/accounting/financial-event.public';
import { captureSalesContractAccounting } from '../finance/accounting/sales-contract-accounting.public';
import { recalculateSalesSettlement } from './sales-financial-settlement';

/** Called under the Sales contract lock, in the same transaction as the bank observation. */
export async function collectChequeReceipt(
  tx: Prisma.TransactionClient,
  input: {
    contractId: string;
    sourceId: string;
    eventId: string;
    fingerprint: string;
    amount: Prisma.Decimal;
    accountId: string;
    actorId: string;
    at: Date;
    checkNumber: string;
    bankId: string;
    secureIdentifier: string | null;
    issuer: string;
    dueDate: Date;
    reason: string;
    documentVersionId: string;
  },
) {
  const source = await tx.salesContractPaymentEntry.findFirst({
    where: {
      id: input.sourceId,
      contractId: input.contractId,
      method: 'CHECK',
      status: {
        in: ['SCHEDULED', 'PENDING_FINANCE_CONFIRMATION', 'CHECK_INSTRUMENT'],
      },
    },
    include: {
      contract: {
        select: {
          branchId: true,
          customerId: true,
          contractNumber: true,
          createdAt: true,
        },
      },
    },
  });
  if (
    !source ||
    (source.destinationAccountId &&
      source.destinationAccountId !== input.accountId)
  )
    throw new ConflictException(
      'ردیف چک یا حساب مقصد آن با وصول مطابقت ندارد.',
    );
  if (source.status !== 'CHECK_INSTRUMENT') {
    await tx.salesContractPaymentEntry.update({
      where: { id: source.id },
      data: { status: 'CHECK_INSTRUMENT' },
    });
  }
  const receipt = await tx.salesContractPaymentEntry.create({
    data: {
      contractId: input.contractId,
      amount: input.amount,
      currencyCode: source.currencyCode,
      method: 'CHECK',
      status: 'FINANCE_CONFIRMED',
      dueAt: input.at,
      bankId: input.bankId,
      checkSecureIdentifier: input.secureIdentifier,
      checkOwnerName: input.issuer,
      checkDueDate: input.dueDate,
      description: 'وصول چک ' + input.checkNumber,
      paymentReference: input.checkNumber,
      idempotencyKey: 'check-event:' + input.eventId,
      requestFingerprint: input.fingerprint,
      createdByUserId: input.actorId,
      financeReviewedByUserId: input.actorId,
      financeReceiptAccountId: input.accountId,
      financePaymentReference: input.checkNumber,
      financeConfirmedByRef: input.eventId,
      financeConfirmedAt: input.at,
      financeReviewedAt: new Date(),
    },
  });
  await tx.salesContractAuditEvent.create({
    data: {
      contractId: input.contractId,
      actorUserId: input.actorId,
      actorBranchId: source.contract.branchId,
      action: 'sales.payment.finance_confirmed',
      outcome: 'SUCCESS',
      traceId: input.eventId,
      reason: input.reason.slice(0, 500),
      afterSnapshot: {
        paymentId: receipt.id,
        sourcePaymentId: source.id,
        amount: receipt.amount.toString(),
        documentVersionId: input.documentVersionId,
        receiptAccountId: input.accountId,
      },
    },
  });
  await recalculateSalesSettlement(tx, input.contractId, input.actorId);
  await recordFinancialEvent(tx, {
    source: 'SALES',
    kind: 'CUSTOMER_RECEIPT',
    recordId: receipt.id,
    requestId: input.contractId,
    trackingNumber: source.contract.contractNumber,
    trackingDate: financialDate(source.contract.createdAt),
    branchId: source.contract.branchId,
    occurredAt: input.at,
    actorId: input.actorId,
    amount: receipt.amount.toString(),
    currency: source.currencyCode,
    settlementAccountId: input.accountId,
    partyId: source.contract.customerId,
    reference: input.checkNumber,
  });
  await captureSalesContractAccounting(
    tx,
    input.contractId,
    input.actorId,
    true,
  );
  return receipt.id;
}
