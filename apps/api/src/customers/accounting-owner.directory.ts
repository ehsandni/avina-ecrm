import type { Prisma } from '@nora/database';

/** Project only customer IDs taken from contracts already authorized by Sales. */
export function receiptMatchCustomers(
  tx: Prisma.TransactionClient,
  ids: string[],
  branchId: string,
) {
  return tx.customer.findMany({
    where: {
      id: { in: ids },
      ownerBranchId: branchId,
      isActive: true,
      isCustomer: true,
      mergedIntoId: null,
    },
    select: { id: true, displayName: true },
  });
}

/** Public Customers projection for an accounting command in the same transaction. */
export function accountingOwner(
  tx: Prisma.TransactionClient,
  id: string,
  branchId: string,
  company: boolean,
  customerOnly = false,
) {
  return tx.customer.findFirst({
    where: {
      id,
      ownerBranchId: branchId,
      mergedIntoId: null,
      isActive: true,
      ...(customerOnly ? { isCustomer: true } : {}),
      kind: company ? 'ORGANIZATION' : 'PERSON',
    },
    select: { id: true, displayName: true },
  });
}
