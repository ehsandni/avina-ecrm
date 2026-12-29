import { reverseAgencyWalletPayment } from './agency-receipt.public';
import {
  cancelAgencyOrder,
  assertAgencyReactivation,
} from '../b2b/agency-wallet.public';
import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';
/** Finance authorizes the change. Sales persists its own contract and immutable status/audit history. */
export async function applyFinanceContractLifecycle(
  tx: Prisma.TransactionClient,
  input: {
    id: string;
    version: number;
    actorId: string;
    branchId: string;
    reason: string;
    operationId: string;
    action: 'CANCEL' | 'REACTIVATE';
  },
) {
  const previous = await tx.salesContract.findUniqueOrThrow({
    where: { id: input.id },
    select: { status: true },
  });
  if (input.action === 'REACTIVATE' && previous.status !== 'CANCELLED')
    throw new ConflictException('قرارداد برای فعال‌سازی مجدد لغو نشده است.');
  const status = input.action === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED';
  const changed = await tx.salesContract.updateMany({
    where: { id: input.id, version: input.version, branchId: input.branchId },
    data: {
      status,
      version: { increment: 1 },
      ...(status === 'CANCELLED'
        ? { cancelledAt: new Date() }
        : { cancelledAt: null }),
    },
  });
  if (changed.count !== 1)
    throw new ConflictException('قرارداد هم‌زمان تغییر کرده است.');
  if (status === 'CANCELLED') {
    const refunded = await cancelAgencyOrder(tx, input.id, input.actorId);
    if (refunded)
      await reverseAgencyWalletPayment(tx, input.id, refunded, input.actorId);
  } else await assertAgencyReactivation(tx, input.id);
  await tx.salesContractStatusHistory.create({
    data: {
      contractId: input.id,
      fromStatus: previous.status,
      toStatus: status,
      reason: input.reason.slice(0, 500),
      changedByUserId: input.actorId,
    },
  });
  await tx.salesContractAuditEvent.create({
    data: {
      id: input.operationId,
      contractId: input.id,
      actorUserId: input.actorId,
      actorBranchId: input.branchId,
      action:
        input.action === 'CANCEL'
          ? 'finance.contract.cancelled'
          : 'finance.contract.reactivated',
      outcome: 'SUCCESS',
      reason: input.reason,
      beforeSnapshot: { status: previous.status, version: input.version },
      afterSnapshot: { status, version: input.version + 1 },
    },
  });
}
