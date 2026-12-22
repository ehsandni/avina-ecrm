import type { Prisma } from '@nora/database';
import type { WorkbenchLeaveInputV1 } from '@nora/contracts';

// Approved tickets have a matching HR record. Only open tickets reserve additional capacity.
export async function pendingWorkbenchLeaves(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const rows = await tx.customerAffairsTicket.findMany({
    where: {
      createdByUserId: userId,
      category: { startsWith: 'WORKBENCH_' },
      status: { notIn: ['RESOLVED', 'CANCELLED', 'CLOSED'] },
      timeline: { some: { type: 'WORKBENCH_LEAVE' } },
    },
    select: {
      timeline: {
        where: { type: 'WORKBENCH_LEAVE' },
        select: { summary: true },
        take: 1,
      },
    },
  });
  return rows.map(
    (row) => JSON.parse(row.timeline[0]!.summary) as WorkbenchLeaveInputV1,
  );
}
