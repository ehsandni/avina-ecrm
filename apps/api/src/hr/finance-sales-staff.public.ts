import type { Prisma } from '@nora/database';

export function financeSalesStaff(
  db: Prisma.TransactionClient,
  users: string[],
  branches: string[],
) {
  return db.hrEmployee.findMany({
    where: { userId: { in: users }, branchId: { in: branches } },
    select: {
      id: true,
      userId: true,
      branchId: true,
      personnelCode: true,
      name: true,
    },
  });
}
