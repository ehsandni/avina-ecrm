import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  calculatePayroll,
  type PayrollRow,
  type PayrollAttendance,
  type PayrollSnapshot,
  type HrPolicySettings,
} from '@nora/contracts';
import { inactiveAttendance } from './hr-attendance-activation';
import { monthStart, persianPeriod } from './hr-office-policy';
import {
  readSettings,
  policyAt,
  type PolicyRow,
  type PolicyTx,
} from './hr-policy-store';

export const POLICY_PERIOD = '1405-10';
export function payrollPeriod(date: string) {
  const p = persianPeriod(date);
  return p.year + '-' + String(p.month).padStart(2, '0');
}
function clock(minutes: number) {
  return Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0');
}
type AttendanceDay = Pick<
  PolicyRow,
  'id' | 'status' | 'values' | 'data' | 'updatedAt'
>;
export function monthPay(rows: AttendanceDay[], rates: HrPolicySettings[]) {
  let ot = 0,
    short = 0,
    absentDays = 0,
    pendingDays = 0,
    bonus = 0n,
    fine = 0n;
  const byDay = new Map<string, AttendanceDay>();
  const dayAmounts = new Map<
    string,
    { dailyPenaltyToman: string | null; overtimeAmountToman: string | null }
  >();
  for (const row of rows) {
    const date = (row.values as string[])[1]!;
    if (!byDay.has(date) || byDay.get(date)!.updatedAt < row.updatedAt)
      byDay.set(date, row);
  }
  for (const date of [...byDay.keys()].sort()) {
    const row = byDay.get(date)!;
    if (inactiveAttendance(row)) continue;
    const d = row.data as {
      officePolicy?: boolean;
      exempt?: boolean;
      fullAbsence?: boolean;
      deficitMinutes?: number | null;
      overtimeMinutes?: number | null;
      noOvertime?: boolean;
      attendanceStatusOverride?: string;
    };
    const rate = policyAt(rates, date);
    const exempt = d.exempt === true;
    const absence =
      !exempt &&
      row.status === 'غایب' &&
      (d.fullAbsence || d.attendanceStatusOverride === 'غایب');
    const ignore =
      exempt ||
      row.status === 'مرخصی' ||
      (d.attendanceStatusOverride?.startsWith('حاضر') && d.fullAbsence);
    // Incomplete devices are review items. Never charge an unpaired punch as absence.
    const pending =
      !d.officePolicy ||
      (!exempt &&
        !absence &&
        (d.deficitMinutes == null || d.overtimeMinutes == null));
    if (pending) pendingDays++;
    const shortage = ignore || absence || pending ? 0 : (d.deficitMinutes ?? 0);
    const extra =
      pending || d.noOvertime || exempt || (absence && !d.fullAbsence)
        ? 0
        : (d.overtimeMinutes ?? 0);
    const paidHours = Math.floor((ot + extra) / 60) - Math.floor(ot / 60);
    const amount = BigInt(rate.hourlyBonusToman) * BigInt(paidHours);
    const penalty = BigInt(rate.missingMinuteToman) * BigInt(shortage);
    ot += extra;
    short += shortage;
    fine += penalty * 10n;
    bonus += amount * 10n;
    if (absence && !pending) absentDays++;
    dayAmounts.set(row.id, {
      dailyPenaltyToman: pending || absence ? null : penalty.toString(),
      overtimeAmountToman: pending ? null : amount.toString(),
    });
  }
  const attendance: PayrollAttendance = {
    bonusRial: bonus.toString(),
    minuteFineRial: fine.toString(),
    absentDays,
    pendingDays,
    adjustmentRial: '0',
  };
  return { ot: clock(ot), short: clock(short), attendance, dayAmounts };
}

export function adjustment(
  stored: PayrollRow,
  calculated: PayrollRow,
  snapshot: PayrollSnapshot,
) {
  // Compare only HR adjustments. A later closed sheet already includes its own correction.
  const before = calculatePayroll(stored, snapshot.rates),
    after = calculatePayroll(calculated, snapshot.rates);
  return BigInt(after.remaining) - BigInt(before.remaining);
}

type ReadSnapshot = (row: PolicyRow, tx: PolicyTx) => Promise<PayrollSnapshot>;
export async function projectWork(
  tx: PolicyTx,
  sheet: PolicyRow,
  snapshot: PayrollSnapshot,
  read: ReadSnapshot,
) {
  const period = (sheet.values as string[])[0]!;
  if (period < POLICY_PERIOD || !snapshot.rows.length) return snapshot;
  const { branchId } = sheet;
  const ids = snapshot.rows.flatMap((r) =>
    r.employeeId ? [r.employeeId] : [],
  );
  if (!ids.length) return snapshot;
  const employees = await tx.hrEmployee.findMany({
    where: { branchId, deletedAt: null, id: { in: ids } },
    select: { id: true, name: true },
  });
  if (employees.length !== ids.length)
    throw new BadRequestException(
      'کارمند حقوق تکراری است یا به این شعبه تعلق ندارد.',
    );
  const current = new Map(employees.map((e) => [e.id, e.name]));
  const prior = await tx.hrRecord.findMany({
    where: {
      branchId,
      section: 'payrollWorksheets',
      tab: 'sheet',
      deletedAt: null,
      status: { in: ['APPROVED', 'PENDING_FINANCE'] },
      AND: [
        { values: { path: ['0'], gte: POLICY_PERIOD } },
        { values: { path: ['0'], lt: period } },
      ],
    },
  });
  prior.sort((a, b) =>
    (a.values as string[])[0]!.localeCompare((b.values as string[])[0]!),
  );
  const first = (prior[0]?.values as string[] | undefined)?.[0] ?? period;
  const [year, m] = period.split('-').map(Number);
  const from = monthStart(Number(first.slice(0, 4)), Number(first.slice(5))),
    to = monthStart(m === 12 ? year! + 1 : year!, m === 12 ? 1 : m! + 1);
  const rates = await readSettings(tx, branchId);
  const records = await tx.hrRecord.findMany({
    where: {
      branchId,
      employeeId: { in: ids },
      deletedAt: null,
      section: 'time',
      tab: 'attendance',
      AND: [
        { values: { path: ['1'], gte: from } },
        { values: { path: ['1'], lt: to } },
      ],
    },
    select: {
      id: true,
      employeeId: true,
      values: true,
      data: true,
      status: true,
      updatedAt: true,
    },
  });
  const groups = new Map<string, AttendanceDay[]>();
  for (const row of records) {
    const key = row.employeeId! + payrollPeriod((row.values as string[])[1]!);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  const projected = (r: PayrollRow, month: string): PayrollRow => {
    const { attendance, ot, short } = monthPay(
      groups.get(r.employeeId! + month) ?? [],
      rates,
    );
    return { ...r, name: current.get(r.employeeId!)!, attendance, ot, short };
  };
  const deltas = new Map<string, bigint>();
  for (const historic of prior) {
    const previous = await read(historic, tx);
    for (const entry of previous.rows) {
      if (
        !entry.employeeId ||
        !entry.attendance ||
        !current.has(entry.employeeId)
      )
        continue;
      const next = projected(entry, (historic.values as string[])[0]!);
      if (next.attendance!.pendingDays)
        throw new ConflictException('کارکرد دوره قبل به بررسی تردد نیاز دارد.');
      const diff = adjustment(entry, next, previous);
      deltas.set(entry.employeeId, (deltas.get(entry.employeeId) ?? 0n) + diff);
    }
  }
  return {
    ...snapshot,
    rows: snapshot.rows.map((r) => {
      if (!r.employeeId) return r;
      const live = projected(r, period);
      live.attendance!.adjustmentRial = (
        deltas.get(r.employeeId) ?? 0n
      ).toString();
      return live;
    }),
  };
}
