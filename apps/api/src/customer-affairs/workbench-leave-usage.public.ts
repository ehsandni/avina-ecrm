import type { Prisma } from '@nora/database';
import type {
  HrLeaveAllocation,
  WorkbenchLeaveInputV1,
  WorkbenchMissionV1,
} from '@nora/contracts';

// The customer-affairs boundary exposes open commitments, never ticket text or reviewer details.
export async function pendingWorkbenchCommitments(
  tx: Prisma.TransactionClient,
  userIds: string[],
  branchId?: string,
  excludeId?: string,
) {
  if (!userIds.length) return [];
  const rows = await tx.customerAffairsTicket.findMany({
    where: {
      ...(branchId ? { branchId } : {}),
      ...(excludeId ? { id: { not: excludeId } } : {}),
      createdByUserId: { in: userIds },
      category: { startsWith: 'WORKBENCH_' },
      status: { notIn: ['RESOLVED', 'CANCELLED', 'CLOSED'] },
      timeline: {
        some: { type: { in: ['WORKBENCH_LEAVE', 'WORKBENCH_MISSION'] } },
        none: {
          OR: [
            { type: { in: ['WORKBENCH_APPLIED', 'WORKBENCH_CANCEL'] } },
            {
              type: {
                in: [
                  'WORKBENCH_SUBSTITUTE',
                  'WORKBENCH_SUBSTITUTE_REVIEW',
                  'WORKBENCH_DECISION',
                  'WORKBENCH_HR_REVIEW',
                ],
              },
              outcome: { in: ['REJECTED', 'NEEDS_REVISION'] },
            },
          ],
        },
      },
    },
    select: {
      createdByUserId: true,
      timeline: {
        where: {
          type: {
            in: ['WORKBENCH_LEAVE', 'WORKBENCH_MISSION', 'WORKBENCH_POLICY'],
          },
        },
        select: { summary: true, type: true },
      },
    },
  });
  return rows.map((row) => {
    const read = <T>(type: string): T | undefined => {
      const event = row.timeline.find((e) => e.type === type);
      return event ? (JSON.parse(event.summary) as T) : undefined;
    };
    return {
      userId: row.createdByUserId,
      leave: read<WorkbenchLeaveInputV1>('WORKBENCH_LEAVE'),
      mission: read<WorkbenchMissionV1>('WORKBENCH_MISSION'),
      allocations: read<{ allocations?: HrLeaveAllocation[] }>(
        'WORKBENCH_POLICY',
      )?.allocations,
    };
  });
}
export async function pendingWorkbenchLeaves(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  return (await pendingWorkbenchCommitments(tx, [userId])).flatMap((item) =>
    item.leave ? [item.leave] : [],
  );
}
