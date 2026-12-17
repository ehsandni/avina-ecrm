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

/** Authorize the owner and branch for each archived purchase in one query. */
export async function visiblePurchaseContracts(
  tx: Prisma.TransactionClient,
  ids: string[],
  branches: readonly string[],
  issuers: string[],
) {
  if (!ids.length) return new Map<string, string>();
  const contracts = await tx.salesContract.findMany({
    where: {
      id: { in: [...new Set(ids)] },
      branchId: { in: [...branches] },
      legalEntityId: { in: issuers },
      financeHiddenAt: null,
    },
    select: { id: true, branchId: true },
  });
  return new Map(contracts.map((c) => [c.id, c.branchId]));
}
/** Ledger facts from the confirmed Sales receipt, including its commercial origin. */
export function salesReceiptPostingOwner(
  tx: Prisma.TransactionClient,
  recordId: string,
  branchId: string,
) {
  return tx.salesContractPaymentEntry.findFirst({
    where: { id: recordId, contract: { branchId } },
    select: {
      contractId: true,
      method: true,
      status: true,
      amount: true,
      currencyCode: true,
      financeReceiptAccountId: true,
      financeConfirmedAt: true,
      contract: {
        select: {
          customerId: true,
          legalEntityId: true,
          legalEntity: { select: { code: true, isActive: true } },
          websiteOrder: { select: { siteCode: true } },
        },
      },
    },
  });
}
