import type { Prisma } from '@nora/database';

export function findCustomerQuoteReference(
  tx: Prisma.TransactionClient,
  customerId: string,
) {
  return tx.packagePricingQuote.findFirst({
    where: { customerReference: customerId },
    select: { id: true },
  });
}
