import type { Prisma } from '@nora/database';
/** Finance settles the verified gateway receipt without adding another customer receipt. */
export async function gatewaySettlementSource(
  tx: Prisma.TransactionClient,
  id: string,
  branches: readonly string[],
  issuers: string[],
) {
  return tx.salesContractPaymentEntry.findFirst({
    where: {
      id,
      method: 'ONLINE_GATEWAY',
      status: 'FINANCE_CONFIRMED',
      contract: {
        branchId: { in: [...branches] },
        legalEntityId: { in: issuers },
        websiteOrder: { isNot: null },
      },
    },
    select: {
      id: true,
      amount: true,
      currencyCode: true,
      financeReceiptAccountId: true,
      financePaymentReference: true,
      contractId: true,
    },
  });
}

export async function gatewayReceiptChoices(
  tx: Prisma.TransactionClient,
  branchId: string,
  issuers: string[],
  accountId: string,
  search: string,
) {
  return tx.salesContractPaymentEntry.findMany({
    where: {
      method: 'ONLINE_GATEWAY',
      status: 'FINANCE_CONFIRMED',
      financeReceiptAccountId: accountId,
      contract: {
        branchId,
        legalEntityId: { in: issuers },
        websiteOrder: { isNot: null },
      },
      OR: [
        { contract: { contractNumber: { contains: search } } },
        { paymentReference: { contains: search } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 80,
    select: {
      id: true,
      amount: true,
      currencyCode: true,
      paymentReference: true,
      contract: { select: { contractNumber: true } },
    },
  });
}
