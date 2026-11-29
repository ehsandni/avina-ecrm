import { Prisma } from '@nora/database';
export function purchaseBankInvoice(
  tx: Prisma.TransactionClient,
  id: string,
  branchId: string,
  issuers?: string[] | null,
) {
  return tx.procurementInvoice.findFirst({
    where: {
      id,
      ...(issuers ? { issuerLegalEntityId: { in: issuers } } : {}),
      procurementInvoiceRequestid: { branchId },
    },
    select: { totalAmount: true, currencyCode: true },
  });
}

export const brokerInvoicesSql = () =>
  Prisma.sql`SELECT id,"totalAmount" AS amount,"currencyCode" AS currency FROM procurement_invoice`;
