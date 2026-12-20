import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';

/** The accounting company form reads national, economic and registration
 * identifiers from this same Master Organization. Never copy identity fields. */
export async function agencyCustomer(
  tx: Prisma.TransactionClient,
  org: { id: string; legalName: string },
  branchId: string,
  actor: string,
) {
  const customers = await tx.customer.findMany({
    where: { organizationId: org.id, kind: 'ORGANIZATION', mergedIntoId: null },
    select: { id: true, isActive: true, isCustomer: true },
    take: 2,
  });
  const current = customers[0];
  if (current) {
    if (customers.length > 1 || !current.isActive || !current.isCustomer)
      throw new ConflictException(
        'پرونده مشتری حقوقی این آژانس نیازمند بررسی است.',
      );
    return current.id;
  }
  return (
    await tx.customer.create({
      data: {
        organizationId: org.id,
        kind: 'ORGANIZATION',
        ownerBranchId: branchId,
        displayName: org.legalName,
        isCustomer: true,
        isPassenger: false,
        createdByUserId: actor,
        updatedByUserId: actor,
      },
      select: { id: true },
    })
  ).id;
}
