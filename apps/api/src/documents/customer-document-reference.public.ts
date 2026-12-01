import type { Prisma } from '@nora/database';

export function findCustomerDocumentReference(
  tx: Prisma.TransactionClient,
  customerId: string,
) {
  const source = {
    sourceModule: 'customers',
    sourceEntityType: 'Customer',
    sourceEntityId: customerId,
  };
  return tx.document.findFirst({
    where: { OR: [source, { relations: { some: source } }] },
    select: { id: true },
  });
}
