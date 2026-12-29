import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  HR_CARRY_LIMIT,
  HR_MONTHLY_MINUTES,
  HR_POLICY_FROM,
  type HrLeaveAllocation,
  type HrLeaveBank,
  type WorkbenchLeaveInputV1,
} from '@nora/contracts';
import { leaveMinutes, persianPeriod } from './hr-office-policy';

import { MONTHLY_HOURLY_LEAVE_LIMIT } from './hr-leave-policy';

export type LeaveCharge = {
  leave: WorkbenchLeaveInputV1;
  pending: boolean;
  allocations?: HrLeaveAllocation[] | undefined;
};
export type Opening = { year: number; month: number; minutes: number };
export interface YearData {
  startDate: string;
  holidays: ReadonlySet<string>;
  charges: LeaveCharge[];
  openings: Opening[];
  asOf: string;
}
type Entry = {
  month: number;
  amount: number;
  pending: boolean;
  legacy: boolean;
  locked?: HrLeaveAllocation[];
};

function monthCharges(input: YearData, year: number) {
  const entries: Entry[] = [];
  for (const { leave, pending, allocations } of input.charges) {
    if ((leave.leaveType ?? 'استحقاقی') !== 'استحقاقی') continue;
    if (allocations?.length) {
      if (persianPeriod(leave.from).year === year) {
        for (const a of allocations)
          entries.push({
            month: a.month,
            amount: a.minutes,
            pending,
            legacy: false,
            locked: [a],
          });
      }
      continue;
    }
    const dates = leaveMinutes(leave, input.holidays, false);
    for (const [date, amount] of dates) {
      const p = persianPeriod(date);
      if (p.year === year)
        entries.push({
          month: p.month,
          amount,
          pending,
          legacy: date < HR_POLICY_FROM,
        });
    }
  }
  return entries.sort(
    (a, b) =>
      Number(!!b.locked) - Number(!!a.locked) ||
      a.month - b.month ||
      Number(a.pending) - Number(b.pending),
  );
}

/** Source zero is the previous year's carry. A posted split is immutable until reversal. */
export function earnedBank(
  input: YearData,
  year: number,
  month: number,
  request?: WorkbenchLeaveInputV1,
) {
  const asOf = persianPeriod(input.asOf);
  const started = persianPeriod(input.startDate);
  const cap = (y: number, m: number) =>
    input.openings.find((o) => o.year === y && o.month === m)?.minutes;
  const calculate = (y: number, m: number, carry: number) => {
    const months = Array.from({ length: 12 }, (_, i) => {
      const quota =
        cap(y, i + 1) ??
        (y < started.year || (y === started.year && i + 1 < started.month)
          ? 0
          : HR_MONTHLY_MINUTES);
      return {
        month: i + 1,
        quota,
        remaining: quota,
        used: 0,
        reserved: 0,
        taken: 0,
      };
    });
    let carryRemaining = carry,
      used = 0,
      reserved = 0,
      carryReserved = 0;
    function consume(entry: Entry, checking = false) {
      const { amount, month: period, pending } = entry;
      const allocations: HrLeaveAllocation[] = [];
      const order = entry.locked?.map((d) => d.source) ?? [
        period,
        ...(entry.legacy
          ? []
          : [0, ...months.slice(period).map((a) => a.month)]),
      ];
      let remaining = amount;
      for (const source of order) {
        const bucket = months[source - 1];
        const minutes = Math.min(
          remaining,
          bucket?.remaining ?? carryRemaining,
        );
        if (minutes <= 0) continue;
        if (bucket) {
          bucket.remaining -= minutes;
          if (pending) bucket.reserved += minutes;
          else bucket.used += minutes;
        } else {
          carryRemaining -= minutes;
          if (pending) carryReserved += minutes;
        }
        allocations.push({ source, month: period, minutes });
        remaining -= minutes;
        if (!remaining) break;
      }
      if (remaining > 0 && (checking || entry.locked))
        throw new ConflictException(
          reserved > 0
            ? 'بخشی از سهمیه در انتظار تأیید رزرو شده است. مدت را کاهش دهید یا درخواست‌های قبلی را در کارتابل بررسی و در صورت نیاز لغو کنید.'
            : 'مانده مرخصی تا پایان سال کافی نیست. مدت درخواست را کاهش دهید.',
        );
      if (pending) reserved += amount;
      else {
        used += amount;
        months[period - 1]!.taken += amount;
      }
      return allocations;
    }
    for (const entry of monthCharges(input, y)) consume(entry);
    const sum = (rows: typeof months) =>
      rows.reduce((n, r) => n + r.remaining, 0);
    const hourly = {
      limit: MONTHLY_HOURLY_LEAVE_LIMIT,
      maxMinutes: 240,
      used: 0,
      reserved: 0,
      remaining: 0,
    };
    for (const { leave, pending } of input.charges) {
      if (
        leave.mode !== 'ساعتی' ||
        leave.half ||
        leave.leaveType === 'استعلاجی'
      )
        continue;
      const p = persianPeriod(leave.from);
      if (p.year === y && p.month === m)
        hourly[pending ? 'reserved' : 'used']++;
    }
    hourly.remaining = Math.max(
      0,
      hourly.limit - hourly.used - hourly.reserved,
    );
    const bank: HrLeaveBank = {
      hourly,
      confirmedAvailable: months
        .slice(m - 1)
        .reduce(
          (n, r) => n + r.remaining + r.reserved,
          carryRemaining + carryReserved,
        ),
      year: y,
      month: m,
      months: months.map((r) => ({ ...r })),
      annual: months.reduce((n, r) => n + r.quota, 0),
      carried: carry,
      carryRemaining,
      used,
      reserved,
      frozen: sum(months.slice(0, m - 1)),
      future: sum(months.slice(m)),
      available: sum(months.slice(m - 1)) + carryRemaining,
      yearEndCarry: Math.min(HR_CARRY_LIMIT, sum(months)),
    };
    return { bank, consume };
  };
  // Only the unused twelve monthly grants roll forward. Carried hours never compound.
  let carry = cap(year, 0);
  if (
    carry === undefined &&
    year > 1405 &&
    year <= asOf.year &&
    year > started.year
  ) {
    // Historical years with no saved splits can use the prior carry too.
    let previous = 0;
    for (let y = Math.max(1405, started.year); y < year; y++) {
      previous = calculate(y, 12, cap(y, 0) ?? previous).bank.yearEndCarry;
    }
    carry = previous;
  }
  const { bank, consume } = calculate(year, month, carry ?? 0);
  const allocations: HrLeaveAllocation[] = [];
  let minutes = 0;
  if (request) {
    if (
      request.mode === 'ساعتی' &&
      !request.half &&
      request.leaveType !== 'استعلاجی' &&
      !bank.hourly!.remaining
    )
      throw new ConflictException(
        bank.hourly!.reserved
          ? 'چهار نوبت مرخصی ساعتی این ماه مصرف یا رزرو شده است. درخواست‌های در انتظار را بررسی کنید یا تاریخ دیگری در ماه بعد انتخاب کنید.'
          : 'چهار نوبت مرخصی ساعتی این ماه مصرف شده است. تاریخی در ماه بعد انتخاب کنید.',
      );
    if (request.from < input.startDate)
      throw new BadRequestException('تاریخ مرخصی پیش از شروع همکاری است.');
    if (persianPeriod(request.to).year !== year)
      throw new BadRequestException('مرخصی هر سال شمسی جدا ثبت شود.');
    const byMonth = new Map<number, number>();
    for (const [day, time] of leaveMinutes(request, input.holidays)) {
      const m = persianPeriod(day).month;
      byMonth.set(m, (byMonth.get(m) ?? 0) + time);
      minutes += time;
    }
    if ((request.leaveType ?? 'استحقاقی') === 'استحقاقی') {
      for (const [m, amount] of byMonth)
        allocations.push(
          ...consume({ month: m, amount, pending: true, legacy: false }, true),
        );
    }
  }
  const borrowed = allocations.filter((a) => a.source > a.month);
  return {
    bank,
    minutes,
    allocations,
    ...(borrowed.length
      ? {
          borrowKey: JSON.stringify([
            year,
            bank.future,
            allocations.map((a) => [a.month, a.source, a.minutes]),
          ]),
        }
      : {}),
  };
}
