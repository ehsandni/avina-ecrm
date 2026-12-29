import { agencyTopupOwnsReceipt } from '../b2b/agency-wallet.public';
import { Prisma } from '@nora/database';
export async function nativeGatewayOwnsReceipt(
  tx: Prisma.TransactionClient,
  identity: string,
) {
  return (
    (await agencyTopupOwnsReceipt(tx, identity)) ||
    !!(await tx.salesContractPaymentEntry.findFirst({
      where: { method: 'ONLINE_GATEWAY', financePaymentReference: identity },
      select: { id: true },
    }))
  );
}
export async function nativeGatewayIdentities(
  tx: Prisma.TransactionClient,
  identities: string[],
  bookId: string,
) {
  const rows = await tx.salesContractPaymentEntry.findMany({
    where: {
      method: 'ONLINE_GATEWAY',
      financePaymentReference: { in: identities },
    },
    select: {
      financePaymentReference: true,
      gatewayAllocations: {
        where: { settlement: { bookId, status: 'APPROVED' } },
        select: { amount: true },
      },
    },
  });
  const amounts = new Map<string, Prisma.Decimal>();
  for (const row of rows) {
    const ref = row.financePaymentReference!;
    amounts.set(
      ref,
      row.gatewayAllocations.reduce(
        (total, a) => total.plus(a.amount),
        amounts.get(ref) ?? new Prisma.Decimal(0),
      ),
    );
  }
  return amounts;
}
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
