import type { Prisma } from '@nora/database';

/** Reference-only owner port; callers must resolve contract visibility through Sales. */
export async function financeReservationContractReferences(
  db: Prisma.TransactionClient,
  branchIds: readonly string[],
  intakeIds: string[],
  purchaseIds: string[],
) {
  const rows = await db.reservationIntake.findMany({
    where: {
      branchId: { in: [...branchIds] },
      OR: [
        { id: { in: intakeIds } },
        { servicePurchases: { some: { id: { in: purchaseIds } } } },
      ],
    },
    select: {
      id: true,
      contractId: true,
      servicePurchases: {
        where: { id: { in: purchaseIds } },
        select: { id: true },
      },
    },
  });
  return rows;
}

/** Reference-only lookup after Sales has authorized the contract. */
export async function contractServicePurchaseIds(
  tx: Prisma.TransactionClient,
  contractId: string,
  branches: string[],
) {
  const rows = await tx.reservationServicePurchase.findMany({
    where: { intake: { contractId, branchId: { in: branches } } },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}
