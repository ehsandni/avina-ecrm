import { ConflictException } from '@nestjs/common';
import type { AgencyCommissionSnapshot } from '@nora/contracts';
import type { Prisma } from '@nora/database';
import {
  recordFinancialEvent,
  financialDate,
} from '../finance/accounting/financial-event.public';
import type { GatewaySettlement } from '../finance/payments/verified-gateway-receipt.public';
import { gatewayBankIdentity } from '../site-commerce/guest-receipt-source.public';
import { recalculateSalesSettlement } from './sales-financial-settlement';
import type { SalesContractRow } from './sales.repository';

/** Caller verifies and exclusively claims the gateway receipt or spends the wallet
 * inside this transaction. Spending credit is never a second bank receipt. */
export async function registerAgencyPayment(
  tx: Prisma.TransactionClient,
  created: SalesContractRow,
  input: {
    orderId: string;
    actorId: string;
    commission: AgencyCommissionSnapshot;
    amount: string;
    companyId: string;
    gateway?: GatewaySettlement | undefined;
    fingerprint: string;
  },
) {
  if (created.legalEntityId !== input.companyId || created.status !== 'DRAFT')
    throw new ConflictException('شرکت یا وضعیت قرارداد با پرداخت تطابق ندارد.');
  const bank = input.gateway;
  const at = bank ? new Date(bank.verifiedAt) : new Date();
  const reason = bank
    ? 'خرید مستقیم آژانس با تأیید بانکی'
    : 'پرداخت از کیف پول آژانس';
  const reference = bank
    ? gatewayBankIdentity(bank.terminalId, bank.bankReference)
    : 'B2B:' + input.orderId;
  await tx.salesContract.update({
    where: { id: created.id },
    data: {
      agencyCommission: input.commission as unknown as Prisma.InputJsonValue,
    },
  });
  const receipt = await tx.salesContractPaymentEntry.create({
    data: {
      contractId: created.id,
      amount: input.amount,
      currencyCode: 'IRR',
      dueAt: at,
      status: 'FINANCE_CONFIRMED',
      method: bank ? 'ONLINE_GATEWAY' : 'CUSTOMER_CREDIT',
      paymentReference: bank?.reference ?? reference,
      financePaymentReference: reference,
      financeConfirmedByRef: input.orderId,
      financeConfirmedAt: at,
      financeDecisionReason: reason,
      financeReviewedByUserId: input.actorId,
      financeReviewedAt: at,
      description: reason,
      destinationAccountId: bank?.accountId ?? null,
      financeReceiptAccountId: bank?.accountId ?? null,
      idempotencyKey: 'agency:' + input.orderId,
      requestFingerprint: input.fingerprint,
      createdByUserId: input.actorId,
    },
  });
  const result = await recalculateSalesSettlement(
    tx,
    created.id,
    input.actorId,
    false,
  );
  if (!result.fullySettled)
    throw new ConflictException(
      'مبلغ پرداختی با مبلغ نهایی قرارداد تطابق ندارد.',
    );
  if (bank)
    await recordFinancialEvent(
      tx,
      {
        source: 'SALES',
        recordId: receipt.id,
        requestId: created.id,
        trackingNumber: created.id,
        trackingDate: financialDate(created.createdAt),
        kind: 'CUSTOMER_RECEIPT',
        branchId: created.branchId,
        actorId: input.actorId,
        occurredAt: at,
        amount: input.amount,
        currency: 'IRR',
        settlementAccountId: bank.accountId,
        partyId: created.customerId,
        reference: bank.reference,
      },
      true,
    );
  await tx.salesContractAuditEvent.create({
    data: {
      contractId: created.id,
      actorUserId: input.actorId,
      actorBranchId: created.branchId,
      action: 'sales.payment.finance_confirmed',
      outcome: 'SUCCESS',
      reason,
      afterSnapshot: {
        paymentId: receipt.id,
        financePaymentReference: reference,
        receiptAccountId: bank?.accountId ?? null,
        orderId: input.orderId,
      },
    },
  });
}

/** Voiding the linked credit receipt prevents a second cash refund for a refunded wallet order. */
export async function reverseAgencyWalletPayment(
  tx: Prisma.TransactionClient,
  contractId: string,
  orderId: string,
  actorId: string,
) {
  const row = await tx.salesContractPaymentEntry.findUnique({
    where: {
      contractId_idempotencyKey: {
        contractId,
        idempotencyKey: 'agency:' + orderId,
      },
    },
    include: { allocations: true, refunds: true },
  });
  if (
    !row ||
    row.status !== 'FINANCE_CONFIRMED' ||
    row.method !== 'CUSTOMER_CREDIT' ||
    row.allocations.length ||
    row.refunds.length
  )
    throw new ConflictException(
      'رسید اعتباری قبلاً تسویه یا اصلاح شده است. وضعیت مالی را بررسی کنید.',
    );
  await tx.salesContractPaymentEntry.update({
    where: { id: row.id },
    data: {
      status: 'FINANCE_VOIDED',
      financeDecisionReason: 'ابطال قرارداد و بازگشت وجه به کیف پول آژانس',
    },
  });
  await recalculateSalesSettlement(tx, contractId, actorId, false);
}
