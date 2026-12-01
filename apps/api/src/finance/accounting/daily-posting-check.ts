import type { Prisma } from '@nora/database';
import { currentFinanceFiscalRequest } from '../fiscal-context/finance-fiscal-storage';
import { capturePostingEffect } from './daily-posting-source';

/** A clearing already has its own receipt/payment. Only attach its proof to that cash effect. */
export async function recordPostingCheck(
  tx: Prisma.TransactionClient,
  args: Prisma.FinanceCheckEventCreateArgs,
) {
  const event = await tx.financeCheckEvent.create(args);
  const scope = currentFinanceFiscalRequest();
  if (!scope?.bookId || !scope.period || scope.isAggregate) return event;
  if (event.receiptId || event.supplierPaymentId) {
    const recordId = (event.receiptId ?? event.supplierPaymentId)!;
    const effect = await tx.accountingPostingEffect.findFirst({
      where: { bookId: scope.bookId, event: { recordId } },
    });
    if (effect)
      await tx.accountingPostingEffect.update({
        where: { id: effect.id },
        data: { checkEventId: event.id },
      });
    return event;
  }
  const check = await tx.financeCheck.findUniqueOrThrow({
    where: { id: event.checkId },
  });
  if (
    ![
      'REGISTERED',
      'ISSUED',
      'HANDED_OVER',
      'DEPOSITED',
      'BOUNCED',
      'RETURNED',
      'CANCELLED',
      'REPLACED',
      'ORIGINAL_APPROVED',
    ].includes(event.action)
  )
    return event;
  let amount = check.amount;
  if (
    ['BOUNCED', 'RETURNED', 'CANCELLED', 'REPLACED', 'DEPOSITED'].includes(
      event.action,
    )
  ) {
    const cleared = await tx.financeCheckEvent.findMany({
      where: {
        checkId: check.id,
        version: { lt: event.version },
        action: { in: ['CLEARED', 'PARTIALLY_CLEARED', 'BANK_DEBIT'] },
      },
      select: { snapshot: true },
    });
    for (const entry of cleared)
      amount = amount.minus(
        String((entry.snapshot as { amount: string }).amount),
      );
    if (amount.lte(0)) return event;
  }
  await capturePostingEffect(tx, {
    identity: 'CHECK:' + event.id,
    kind: check.type + '_' + event.action,
    periodId: scope.period.id,
    bookId: check.bookId,
    branchId: check.branchId,
    contractId: check.contractId,
    checkEventId: event.id,
    sourceVersion: String(event.version),
    currency: check.currencyCode,
    amount,
    occurredAt: event.occurredAt,
    facts: {
      checkId: check.id,
      trackingNumber: check.number,
      party: check.beneficiary,
      reference: check.number,
      amount: event.bankAmount?.abs().toString() ?? null,
    },
  });
  return event;
}
