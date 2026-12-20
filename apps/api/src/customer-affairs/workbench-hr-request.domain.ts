import { BadRequestException } from '@nestjs/common';
import type { WorkbenchLeaveInputV1 } from '@nora/contracts';
export function isHrRequestUnit(name?: string | null) {
  return ['منابع انسانی', 'سرمایه انسانی', 'اداری'].some((term) =>
    name?.includes(term),
  );
}
export function validateWorkbenchLeave(leave: WorkbenchLeaveInputV1) {
  if (leave.leaveType && !['استحقاقی', 'استعلاجی'].includes(leave.leaveType))
    throw new BadRequestException('نوع مرخصی معتبر نیست.');
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if (
    !date.test(leave.from) ||
    !date.test(leave.to) ||
    !Number.isFinite(Date.parse(leave.from)) ||
    !Number.isFinite(Date.parse(leave.to)) ||
    new Date(leave.from).toISOString().slice(0, 10) !== leave.from ||
    new Date(leave.to).toISOString().slice(0, 10) !== leave.to ||
    leave.to < leave.from ||
    Date.parse(leave.to) - Date.parse(leave.from) > 30 * 86400000 ||
    !['روزانه', 'ساعتی'].includes(leave.mode) ||
    leave.reason.trim().length < 3
  )
    throw new BadRequestException(
      'بازه مرخصی (حداکثر ۳۱ روز) و دلیل را تکمیل کنید.',
    );
  if (
    leave.mode === 'ساعتی' &&
    (leave.from !== leave.to ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(leave.startTime ?? '') ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(leave.endTime ?? '') ||
      leave.endTime! <= leave.startTime!)
  )
    throw new BadRequestException('ساعت شروع و پایان مرخصی معتبر نیست.');
}

export function leaveApprovalCutoff(from: string): Date {
  return new Date(from + 'T00:00:00+03:30');
}
export function leaveApprovalDeadline(from: string): Date {
  return new Date(leaveApprovalCutoff(from).getTime() - 1);
}
type LeaveReviewRow = {
  status: string;
  resolutionOutcome?: string | null;
  timeline?: readonly { type: string; summary: string }[];
};
export function requestLeaveStart(row: LeaveReviewRow): string | undefined {
  const event = row.timeline?.find((item) => item.type === 'WORKBENCH_LEAVE');
  if (!event) return undefined;
  try {
    const from = (JSON.parse(event.summary) as WorkbenchLeaveInputV1).from;
    return /^\d{4}-\d{2}-\d{2}$/.test(from) &&
      Number.isFinite(+leaveApprovalCutoff(from))
      ? from
      : undefined;
  } catch {
    return undefined;
  }
}
export function workbenchActionDeadline(
  row: LeaveReviewRow & { nextActionAt: Date },
): Date {
  const from = requestLeaveStart(row);
  return from ? leaveApprovalDeadline(from) : row.nextActionAt;
}
export function leaveApprovalExpired(
  row: LeaveReviewRow,
  now = new Date(),
): boolean {
  if (row.resolutionOutcome === 'WORKBENCH_HR:EXPIRED') return true;
  if (
    ['RESOLVED', 'CANCELLED', 'CLOSED'].includes(row.status) ||
    ['WORKBENCH_HR:APPROVED', 'WORKBENCH_HR:REJECTED'].includes(
      row.resolutionOutcome ?? '',
    )
  )
    return false;
  const from = requestLeaveStart(row);
  return !!from && now >= leaveApprovalCutoff(from);
}
export function workbenchReviewStatus(row: LeaveReviewRow) {
  if (leaveApprovalExpired(row)) return 'EXPIRED';
  const outcome = row.resolutionOutcome?.replace(/^WORKBENCH_HR:/, '');
  return row.resolutionOutcome?.startsWith('WORKBENCH_HR:') &&
    outcome &&
    ['APPROVED', 'REJECTED', 'NEEDS_REVISION'].includes(outcome)
    ? outcome
    : row.status;
}
