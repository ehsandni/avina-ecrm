import { BadRequestException } from '@nestjs/common';
import {
  HR_POLICY_FROM,
  halfDayHours,
  officeHours,
  type HrPolicySettings,
  type WorkbenchLeaveInputV1,
} from '@nora/contracts';
import { isoDate, localClockParts } from './hr.validation';

export const OFFICE_DEFAULTS: HrPolicySettings = {
  effectiveFrom: HR_POLICY_FROM,
  missionHours: 24,
  correctionDays: 7,
  hourlyBonusToman: 200000,
  missingMinuteToman: 50000,
};
export const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/;
export function minute(time: string) {
  if (!clockPattern.test(time))
    throw new BadRequestException('ساعت نامعتبر است.');
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}
export function localDay() {
  return localClockParts(new Date()).date;
}
export function weekday(date: string) {
  return new Date(date + 'T12:00Z').getUTCDay();
}
export function restDay(date: string, holidays: ReadonlySet<string>) {
  return weekday(date) === 5 || holidays.has(date);
}
export function daysBetween(from: string, to: string, max = 366) {
  const start = isoDate(from).getTime(),
    end = isoDate(to).getTime();
  const length = (end - start) / 86400000 + 1;
  if (length < 1 || length > max)
    throw new BadRequestException('بازه تاریخ معتبر نیست.');
  return Array.from({ length }, (_, i) =>
    new Date(start + i * 86400000).toISOString().slice(0, 10),
  );
}
const persian = new Intl.DateTimeFormat('en-u-ca-persian', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'UTC',
});
export function persianPeriod(date: string) {
  const p = persian.formatToParts(isoDate(date));
  const n = (type: string) => Number(p.find((x) => x.type === type)?.value);
  return { year: n('year'), month: n('month'), day: n('day') };
}
export function monthStart(year: number, month: number) {
  if (
    !Number.isInteger(year) ||
    year < 1300 ||
    year > 1600 ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  )
    throw new BadRequestException('ماه یا سال شمسی معتبر نیست.');
  // Locate Nowruz with the same Persian calendar used for civil-date conversions.
  const day = Date.UTC(year + 621, 2, 22);
  const first =
    day -
    (persianPeriod(new Date(day).toISOString().slice(0, 10)).day - 1) *
      86400000;
  return new Date(
    first + ((month - 1) * 30 + Math.min(month - 1, 6)) * 86400000,
  )
    .toISOString()
    .slice(0, 10);
}
export function officeLeave(leave: WorkbenchLeaveInputV1) {
  if (leave.half !== undefined) {
    if (!['first', 'second'].includes(leave.half) || leave.from !== leave.to)
      throw new BadRequestException('نیمه و تاریخ مرخصی را مشخص کنید.');
    return {
      ...leave,
      mode: 'ساعتی' as const,
      ...halfDayHours(leave.from, leave.half),
    };
  }
  return leave;
}
export function leaveMinutes(
  leave: WorkbenchLeaveInputV1,
  holidays: ReadonlySet<string>,
  strict = true,
) {
  const item = officeLeave(leave);
  const totals = new Map<string, number>();
  for (const date of daysBetween(item.from, item.to)) {
    if (restDay(date, holidays)) continue;
    const h = officeHours(date);
    const hourly = item.mode === 'ساعتی';
    const start = minute(hourly ? item.startTime! : h.start);
    const end = minute(hourly ? item.endTime! : h.end);
    if (
      strict &&
      hourly &&
      (item.from !== item.to ||
        start < minute(h.start) ||
        end > minute(h.end) ||
        end <= start)
    )
      throw new BadRequestException(
        'مرخصی ساعتی باید داخل شیفت همان روز باشد.',
      );
    totals.set(
      date,
      Math.max(
        0,
        Math.min(end, minute(h.end)) - Math.max(start, minute(h.start)),
      ),
    );
  }
  if (strict && !totals.size)
    throw new BadRequestException('این بازه روز کاری ندارد.');
  return totals;
}
export function managerGrade(grade: string) {
  return ['مدیر', 'مدیر ارشد'].includes(grade.trim());
}
export function hrManager(person: { unit: string; grade: string }) {
  return (
    managerGrade(person.grade) && /منابع انسانی|سرمایه انسانی/.test(person.unit)
  );
}
export function salesUnit(name: string) {
  return /^(?:(?:واحد|بخش|دپارتمان) )?فروش(?:$| )/.test(
    name.replace(/[\u200c\s]+/gu, ' ').trim(),
  );
}
