import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { Prisma } from '@nora/database';
import {
  HR_POLICY_FROM,
  officeHours,
  type HrLeaveAllocation,
  type HrPolicySettings,
  type HrWorkflowData,
  type WorkbenchLeaveInputV1,
  type WorkbenchMissionV1,
} from '@nora/contracts';
import { pendingWorkbenchCommitments } from '../customer-affairs/workbench-leave-usage.public';
import { recordLeave } from './hr-leave-policy';
import { dayCredit } from './hr-office-day';
import {
  OFFICE_DEFAULTS,
  daysBetween,
  hrManager,
  localDay,
  minute,
  restDay,
} from './hr-office-policy';
import { APPROVED, isoDate } from './hr.validation';
import type { YearData, Opening } from './hr-earned-bank';

export type PolicyTx = Prisma.TransactionClient;
export type Person = Prisma.HrEmployeeGetPayload<null>;
export type PolicyRow = Prisma.HrRecordGetPayload<null>;
export type DateRequest = {
  leave?: WorkbenchLeaveInputV1 | undefined;
  mission?: WorkbenchMissionV1 | undefined;
};
export type Period = { date: string; start: number; end: number };
export function requestPeriods(
  request: DateRequest,
  holidays: ReadonlySet<string>,
): Period[] {
  const item = request.leave ?? request.mission;
  if (!item) return [];
  const mission = request.mission;
  const daily = mission
    ? mission.daily || mission.from !== mission.to
    : request.leave?.mode === 'روزانه';
  return daysBetween(item.from, item.to, 31).flatMap((date) => {
    if (request.leave && restDay(date, holidays)) return [];
    const h = officeHours(date);
    return [
      {
        date,
        start: daily ? minute(h.start) : minute(item.startTime!),
        end: daily ? minute(h.end) : minute(item.endTime!),
      },
    ];
  });
}
export function overlaps(a: Period[], b: Period[]) {
  return a.some((x) =>
    b.some((y) => x.date === y.date && x.end > y.start && y.end > x.start),
  );
}
export async function lockBalance(tx: PolicyTx, id: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id + ':minute-leave'},0))::text`;
}
export async function assertPolicyManager(
  tx: PolicyTx,
  branchId: string,
  userId: string,
) {
  const employee = await tx.hrEmployee.findFirst({
    where: { userId, branchId, deletedAt: null, status: 'فعال' },
  });
  if (!employee || !hrManager(employee))
    throw new ForbiddenException('این عملیات ویژه مدیر منابع انسانی شعبه است.');
  return employee;
}
export async function readSettings(tx: PolicyTx, branchId: string) {
  const rows = await tx.hrRecord.findMany({
    where: {
      branchId,
      section: 'workPolicy',
      tab: 'rates',
      status: 'فعال',
      deletedAt: null,
    },
    orderBy: [{ effectiveAt: 'desc' }, { updatedAt: 'desc' }],
  });
  return [
    ...rows.map(
      (r) => (r.data as unknown as { policy: HrPolicySettings }).policy,
    ),
    OFFICE_DEFAULTS,
  ];
}
export function policyAt(rates: HrPolicySettings[], date: string) {
  return rates.find((s) => s.effectiveFrom <= date) ?? OFFICE_DEFAULTS;
}

export async function policyBalances(
  tx: PolicyTx,
  branchId: string,
  employees: Person[],
  excludeId?: string,
) {
  const people = employees.map((e) => e.id);
  const records = await tx.hrRecord.findMany({
    where: {
      branchId,
      deletedAt: null,
      OR: [
        { section: 'time', tab: 'holidays', status: 'فعال' },
        {
          section: 'workPolicy',
          tab: 'opening',
          employeeId: { in: people },
          status: 'فعال',
        },
        {
          section: { in: ['requests', 'time', 'expenses'] },
          tab: { in: ['radanLeave', 'leave', 'mission', 'radanMission'] },
          employeeId: { in: people },
          status: { notIn: ['ردشده', 'لغوشده', 'پیش‌نویس', 'غیرفعال'] },
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      ],
    },
    orderBy: { createdAt: 'asc' },
  });
  const pending = await pendingWorkbenchCommitments(
    tx,
    employees.flatMap((e) => (e.userId ? [e.userId] : [])),
    branchId,
    excludeId,
  );
  const holidays = new Set(
    records.flatMap((r) =>
      r.tab === 'holidays' ? [(r.values as string[])[1]!] : [],
    ),
  );
  const today = localDay();
  return new Map(
    employees.map((person) => {
      const rows = records.filter((r) => r.employeeId === person.id);
      const open = pending.filter((p) => p.userId === person.userId);
      const openings = rows
        .filter((r) => r.tab === 'opening')
        .map((r) => (r.data as { opening: Opening }).opening);
      const year: YearData = {
        startDate: person.startedAt.toISOString().slice(0, 10),
        asOf: today,
        holidays,
        openings,
        charges: [
          ...rows
            .filter((r) => r.tab === 'radanLeave' || r.tab === 'leave')
            .map((r) => ({
              leave: {
                ...recordLeave(r.values as string[], r.data as HrWorkflowData),
                ...((r.data as { half?: 'first' | 'second' })?.half
                  ? { half: (r.data as { half: 'first' | 'second' }).half }
                  : {}),
              },
              allocations: (r.data as { allocations?: HrLeaveAllocation[] })
                .allocations,
              pending: !APPROVED.has(r.status),
            })),
          ...open.flatMap((p) =>
            p.leave
              ? [{ pending: true, leave: p.leave, allocations: p.allocations }]
              : [],
          ),
        ],
      };
      const conflicts = (periods: Period[], onlyApproved = false) =>
        periods.some((p) =>
          rows.some(
            (r) =>
              (!onlyApproved || APPROVED.has(r.status)) &&
              dayCredit(r, p.date).some(
                (c) => c.start < p.end && p.start < c.end,
              ),
          ),
        ) ||
        (!onlyApproved &&
          open.some((item) =>
            overlaps(periods, requestPeriods(item, holidays)),
          ));
      return [person.id, { year, conflicts }] as const;
    }),
  );
}
export function policyDate(date: string) {
  isoDate(date);
  if (date < HR_POLICY_FROM)
    throw new BadRequestException(
      'تاریخ درخواست باید از اول دی ۱۴۰۵ به بعد باشد.',
    );
}
export function conflictMessage(): never {
  throw new ConflictException(
    'این زمان با مرخصی یا مأموریت دیگری تداخل دارد. ابتدا درخواست قبلی را اصلاح یا لغو کنید.',
  );
}
