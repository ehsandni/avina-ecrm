import type { Prisma } from '@nora/database';
export async function standaloneGatewayReceipt(
  tx: Prisma.TransactionClient,
  id: string,
  branchId: string,
) {
  return tx.websiteContractPayment.findFirst({
    where: { id, branchId },
    select: {
      id: true,
      amountRial: true,
      terminalId: true,
      bankReference: true,
      destinationAccountId: true,
    },
  });
}

export async function standaloneReceiptChoices(
  tx: Prisma.TransactionClient,
  branchId: string,
  search: string,
  accountId: string,
  includeUnassigned = true,
) {
  return tx.websiteContractPayment.findMany({
    where: {
      branchId,
      AND: [
        {
          OR: [
            ...(includeUnassigned ? [{ destinationAccountId: null }] : []),
            { destinationAccountId: accountId },
          ],
        },
      ],
      OR: [
        { contractNumber: { contains: search } },
        { bankReference: { contains: search } },
      ],
    },
    orderBy: { verifiedAt: 'desc' },
    take: 80,
    select: {
      id: true,
      amountRial: true,
      bankReference: true,
      contractNumber: true,
    },
  });
}
export async function standaloneReceiptsForBankIdentity(
  tx: Prisma.TransactionClient,
  identity: string,
) {
  return tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM website_contract_payments WHERE 'SEP-' || substr(encode(sha256(convert_to("terminalId" || ':' || "bankReference",'UTF8')),'hex'),1,40)=${identity}`;
}
