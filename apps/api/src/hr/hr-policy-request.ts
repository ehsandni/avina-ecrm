import { BadRequestException, ConflictException } from '@nestjs/common';
import type {
  HrWorkflowData,
  WorkbenchPolicyDraft,
  WorkbenchCorrectionV2,
  HrPolicySettings,
} from '@nora/contracts';
import {
  localClockParts,
  localClockToUtc,
  attendanceMinutes,
  text,
  isoDate,
} from './hr.validation';
import {
  daysBetween,
  minute,
  localDay,
  officeLeave,
  clockPattern,
} from './hr-office-policy';
import { policyDate, type PolicyTx, type Person } from './hr-policy-store';
import { assertLeaveDeadline } from './hr-leave-policy';
import { inactiveAttendance } from './hr-attendance-activation';

export function requestDates(draft: WorkbenchPolicyDraft) {
  const item = draft.leave ?? draft.mission;
  if (
    [draft.leave, draft.mission, draft.correction].filter(Boolean).length !== 1
  )
    throw new BadRequestException('فقط یک نوع درخواست را انتخاب کنید.');
  const from = item?.from ?? draft.correction!.date;
  policyDate(from);
  return daysBetween(from, item?.to ?? from, 31);
}
export function checkPolicyRequest(
  draft: WorkbenchPolicyDraft,
  settings: HrPolicySettings,
  manual = false,
  review = false,
) {
  const dates = requestDates(draft);
  const { leave, mission, correction } = draft;
  if (leave) {
    const l = officeLeave(leave);
    if (
      !['استحقاقی', 'استعلاجی'].includes(l.leaveType ?? 'استحقاقی') ||
      !['روزانه', 'ساعتی'].includes(l.mode)
    )
      throw new BadRequestException('نوع مرخصی معتبر نیست.');
    if (l.mode === 'ساعتی' && minute(l.endTime!) - minute(l.startTime!) > 240)
      throw new BadRequestException('حداکثر مدت مرخصی ساعتی ۴ ساعت است.');
    if (!manual && !review) assertLeaveDeadline(l, new Date());
    if (l.leaveType !== 'استعلاجی' && l.attachmentIds?.length)
      throw new BadRequestException('مدارک فقط برای مرخصی استعلاجی است.');
  }
  if (mission) {
    text(mission.destination, 'مقصد', 200);
    const start = localClockToUtc(mission.from, mission.startTime);
    const end = localClockToUtc(mission.to, mission.endTime);
    if (start >= end || mission.finance)
      throw new BadRequestException('بازه مأموریت معتبر نیست.');
    if (
      !manual &&
      !review &&
      Date.now() > end.getTime() + settings.missionHours * 3600000
    )
      throw new BadRequestException(
        'مهلت ثبت مأموریت پایان یافته است. با مدیر منابع انسانی تماس بگیرید.',
      );
    if (mission.workIntervals?.length) {
      if (
        mission.daily ||
        mission.from !== mission.to ||
        mission.workIntervals.length > 8
      )
        throw new BadRequestException(
          'ساعات کار واقعی فقط برای مأموریت ساعتی است.',
        );
      for (const row of mission.workIntervals) {
        const a = localClockToUtc(row.date, row.from),
          b = localClockToUtc(row.date, row.to);
        if (a >= b || a < start || b > end || b.getTime() > Date.now())
          throw new BadRequestException(
            'کار واقعی مأموریت باید انجام شده و داخل بازه مأموریت باشد.',
          );
      }
    }
  }
  if (correction) {
    if (!correction.arrival && !correction.departure)
      throw new BadRequestException('حداقل یک ساعت ورود یا خروج وارد کنید.');
    for (const time of [correction.arrival, correction.departure]) {
      if (
        time !== undefined &&
        (!clockPattern.test(time) ||
          localClockToUtc(correction.date, time).getTime() > Date.now())
      )
        throw new BadRequestException('زمان تردد نمی‌تواند در آینده باشد.');
    }
    if (
      !manual &&
      !review &&
      isoDate(localDay()).getTime() - isoDate(correction.date).getTime() >
        settings.correctionDays * 86400000
    )
      throw new BadRequestException(
        'مهلت ثبت اصلاح تردد پایان یافته است. با مدیر منابع انسانی تماس بگیرید.',
      );
  }
  return dates;
}

export type ActualPunch = { at: string; kind: string };
export function correctedPunches(
  previous: ActualPunch[],
  change: WorkbenchCorrectionV2,
) {
  const next = previous.map((p) => ({ ...p }));
  const stamp = (time: string) =>
    localClockToUtc(change.date, time).toISOString();
  if (change.arrival) {
    const first = { at: stamp(change.arrival), kind: 'ورود' };
    if (next[0]?.kind === 'ورود') next[0] = first;
    else next.unshift(first);
  }
  if (change.departure) {
    const last = { at: stamp(change.departure), kind: 'خروج' };
    if (next.at(-1)?.kind === 'خروج') next[next.length - 1] = last;
    else next.push(last);
  }
  if (
    next.some(
      (p, i) =>
        localClockParts(new Date(p.at)).date !== change.date ||
        (i > 0 && p.at <= next[i - 1]!.at),
    ) ||
    (next.length > 1 &&
      attendanceMinutes(next.map((p) => ({ ...p, at: new Date(p.at) })))
        .exceptions.length)
  )
    throw new BadRequestException(
      'ساعت اصلاحی با ترتیب ترددهای روز سازگار نیست. ورود باید پیش از خروج باشد.',
    );
  return next;
}
export async function readDay(tx: PolicyTx, person: Person, date: string) {
  policyDate(date);
  const rows = await tx.hrRecord.findMany({
    where: {
      branchId: person.branchId,
      employeeId: person.id,
      section: 'time',
      tab: 'attendance',
      deletedAt: null,
      values: { path: ['1'], equals: date },
    },
    take: 2,
  });
  const row = rows[0];
  if (rows.length > 1 || (row && inactiveAttendance(row)))
    throw new ConflictException('رکورد کارکرد یکتا و فعال نیست.');
  const d = (row?.data ?? {}) as HrWorkflowData;
  const previous: ActualPunch[] = d.attendancePunches?.length
    ? d.attendancePunches
    : [
        ...(d.firstIn ? [{ at: d.firstIn, kind: 'ورود' }] : []),
        ...(d.lastOut ? [{ at: d.lastOut, kind: 'خروج' }] : []),
      ];
  const clock = (p?: ActualPunch) =>
    p ? localClockParts(new Date(p.at)).time : null;
  return {
    row,
    previous,
    original: {
      arrival: clock(previous.find((p) => p.kind === 'ورود')),
      departure: clock([...previous].reverse().find((p) => p.kind === 'خروج')),
      attendanceVersion: row?.version ?? 0,
    },
  };
}
