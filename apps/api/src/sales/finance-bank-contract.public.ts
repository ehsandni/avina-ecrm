import type { Prisma } from '@nora/database';
/** Contract ownership is verified separately from Finance branch membership. */
export async function bankContractVisible(
  tx: Prisma.TransactionClient,
  id: string,
  branchId: string,
  issuerIds: string[],
) {
  return !!(await tx.salesContract.count({
    where: {
      id,
      branchId,
      legalEntityId: { in: issuerIds },
      financeHiddenAt: null,
    },
  }));
}
