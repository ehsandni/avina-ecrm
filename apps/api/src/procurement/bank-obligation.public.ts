import { financeIssuerIds } from '../finance/fiscal-context/finance-fiscal-storage';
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

export async function visibleBankInvoiceIds(
  tx: Prisma.TransactionClient,
  branches: readonly string[],
  invoiceId?: string,
) {
  const issuers = financeIssuerIds();
  if (!issuers) return null;
  const invoices = await tx.procurementInvoice.findMany({
    select: { id: true },
    where: {
      ...(invoiceId ? { id: invoiceId } : {}),
      issuerLegalEntityId: { in: issuers },
      procurementInvoiceRequestid: { branchId: { in: [...branches] } },
    },
  });
  return invoices.map((i) => i.id);
}
