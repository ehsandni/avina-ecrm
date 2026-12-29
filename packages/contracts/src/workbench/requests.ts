export interface WorkbenchMissionV1 {
  destination: string;
  /** Legacy records retain their original purpose. New forms use the description. */
  purpose?: string;
  daily?: boolean;
  workIntervals?: Array<{ date: string; from: string; to: string }>;
  from: string;
  to: string;
  startTime: string;
  endTime: string;
  finance?: {
    amount: string;
    referToPetty: boolean;
    title: string;
    costCenter: string;
    fee: string;
    description: string;
    attachmentIds: string[];
  };
}
export interface WorkbenchLeaveInputV1 {
  from: string;
  to: string;
  mode: 'روزانه' | 'ساعتی';
  startTime?: string | undefined;
  endTime?: string | undefined;
  reason: string;
  half?: 'first' | 'second' | undefined;
  confirmedBorrow?: string | undefined;
  substitute?: string | undefined;
  substituteUserId?: string | undefined;
  leaveType?: 'استحقاقی' | 'استعلاجی' | undefined;
  attachmentIds?: string[] | undefined;
}

/** Exclusive Tehran midnight. Hourly leave can be filed through the next day. */
export function leaveSubmissionCutoff(
  leave: Pick<WorkbenchLeaveInputV1, 'mode' | 'from'>,
): number {
  return (
    Date.parse(leave.from + 'T00:00:00+03:30') +
    (leave.mode === 'ساعتی' ? 2 * 86400000 : 0)
  );
}
export function leaveSubmissionError(
  leave: WorkbenchLeaveInputV1,
  now: number,
) {
  if (leave.from && now >= leaveSubmissionCutoff(leave))
    return 'مهلت ثبت این مرخصی پایان یافته است.';
  if (leave.mode === 'ساعتی' && leave.startTime && leave.endTime) {
    const duration =
      Date.parse('2000-01-01T' + leave.endTime + ':00Z') -
      Date.parse('2000-01-01T' + leave.startTime + ':00Z');
    if (!(duration > 0 && duration <= 4 * 3600000))
      return 'ساعت پایان باید بعد از شروع و مدت مرخصی حداکثر ۴ ساعت باشد.';
  }
  return '';
}
export interface WorkbenchRequestInputV1 {
  correction?: WorkbenchCorrectionV2 | undefined;
  requestKind?: 'advance' | 'correction' | 'other';
  advanceAmountRial?: string;
  mission?: WorkbenchMissionV1 | undefined;
  subject: string;
  description: string;
  priority: 'NORMAL' | 'HIGH' | 'URGENT';
  organizationUnitId: string;
  executionOwnerUserId: string;
  reference?: string | undefined;
  leave?: WorkbenchLeaveInputV1 | undefined;
}

export interface WorkbenchRequestOptionsV1 {
  requestBranchId?: string;
  missionRoute?: { unitId: string; recipientId: string };
  policyRoute?: {
    unitId: string;
    recipientId: string;
    stage?: WorkbenchReviewStage;
  };
  leaveRoute?: { unitId: string; recipientId: string };
  substituteUsers?:
    Array<{ id: string; displayName: string; username: string }> | undefined;
  units: Array<{
    id: string;
    name: string;
    users: Array<{
      id: string;
      displayName: string;
      username: string;
      jobTitle?: string;
    }>;
  }>;
}

export interface WorkbenchRequestItemV1 {
  revisionNote?: string;
  policy?: WorkbenchPolicyView | undefined;
  canWithdraw?: boolean;
  createdAt?: string;
  financeAwaitingPayment?: boolean;
  financePaid?: boolean;
  financeForwarded?: boolean;
  advanceAmountRial?: string;
  branchId?: string;
  mission?: WorkbenchMissionV1 | undefined;
  progress?: {
    managerApproved: boolean;
    hrApproved: boolean;
    completed: boolean;
  };
  id: string;
  trackingNumber: string;
  subject: string;
  description: string;
  destinationUnit: string | null;
  status: string;
  priority: string;
  nextActionAt: string;
  updatedAt: string;
  direction: 'incoming' | 'outgoing' | 'self';
  senderName: string;
  recipientName: string | null;
  senderJobTitle?: string;
  recipientJobTitle?: string;
  version?: number | undefined;
  substituteStatus?: 'PENDING' | 'APPROVED' | 'REJECTED' | undefined;
  substituteReview?: boolean | undefined;
  recipientReview?: boolean | undefined;
  leave?: WorkbenchLeaveInputV1 | undefined;
  source?: 'workbench' | 'hr' | undefined;
}

/** 1 Dey 1405, as an ISO civil date in Tehran. */
export const HR_POLICY_FROM = '2026-12-22';
export const HR_MONTHLY_MINUTES = 20 * 60;
export const HR_CARRY_LIMIT = 9 * 8 * 60;

// Use personnel grades for eligibility. Job titles and login roles do not imply cover.
export function isWorkbenchSubstituteGrade(grade: string) {
  return /^کارشناس(?: ارشد| خبره)?$/.test(
    grade
      .replace(/ك/g, 'ک')
      .replace(/[\u200c\s]+/gu, ' ')
      .trim(),
  );
}

export function officeHours(date: string) {
  const thursday = new Date(date + 'T12:00Z').getUTCDay() === 4;
  return {
    start: '09:00',
    middle: thursday ? '11:30' : '13:00',
    end: thursday ? '14:00' : '17:00',
    overtime: thursday ? '14:30' : '17:30',
  };
}

export function halfDayHours(date: string, half: 'first' | 'second') {
  const hours = officeHours(date);
  return {
    startTime: half === 'first' ? hours.start : hours.middle,
    endTime: half === 'first' ? hours.middle : hours.end,
  };
}

export interface WorkbenchCorrectionV2 {
  date: string;
  arrival?: string | undefined;
  departure?: string | undefined;
  /** Version of the day the employee saw. */
  attendanceVersion?: number | undefined;
}

export type HrLeaveAllocation = {
  month: number;
  source: number;
  minutes: number;
};
export interface HrLeaveBank {
  confirmedAvailable?: number;
  hourly?: {
    limit: number;
    maxMinutes: number;
    used: number;
    reserved: number;
    remaining: number;
  };
  year: number;
  month: number;
  annual: number;
  carried: number;
  carryRemaining: number;
  used: number;
  reserved: number;
  frozen: number;
  future: number;
  available: number;
  yearEndCarry: number;
  months: Array<{
    month: number;
    quota: number;
    used: number;
    reserved: number;
    remaining: number;
    taken: number;
  }>;
}

export interface WorkbenchPolicyDraft {
  leave?: WorkbenchLeaveInputV1 | undefined;
  mission?: WorkbenchMissionV1 | undefined;
  correction?: WorkbenchCorrectionV2 | undefined;
}
export interface WorkbenchPolicyPreview {
  bank?: HrLeaveBank;
  choices?: Array<{ id: string; displayName: string }>;
  warning?: string;
  settings?: HrPolicySettings;
  minutes?: number;
  allocations?: HrLeaveAllocation[];
  borrowKey?: string;
  original?: {
    arrival: string | null;
    departure: string | null;
    attendanceVersion: number;
  };
}

export type WorkbenchReviewStage =
  'substitute' | 'manager' | 'hr' | 'executive';
export interface WorkbenchPolicyView {
  kind: 'leave' | 'mission' | 'correction';
  correction?: WorkbenchCorrectionV2;
  stages: Array<{
    stage: WorkbenchReviewStage;
    reviewer: string;
    status:
      | 'WAITING'
      | 'CURRENT'
      | 'APPROVED'
      | 'REJECTED'
      | 'NEEDS_REVISION'
      | 'CANCELLED';
    at?: string;
    reason?: string;
  }>;
  createdAt: string;
  applied?: string;
  expenseDecision?: {
    at: string;
    status: 'APPROVED' | 'REJECTED' | 'NEEDS_REVISION';
    reason: string;
  };
  cancellation?: string;
  cancelledAt?: string;
  allocations?: HrLeaveAllocation[];
}

export interface HrPolicySettings {
  correctionDays: number;
  missionHours: number;
  hourlyBonusToman: number;
  missingMinuteToman: number;
  effectiveFrom: string;
}
export interface HrBankItem {
  employeeId: string;
  name: string;
  unit: string;
  code: string;
  bank: HrLeaveBank;
}

export interface HrPolicyPanel {
  employees: HrBankItem[];
  settings: HrPolicySettings[];
  history: Array<{
    id: string;
    version: number;
    employeeId: string | null;
    title: string;
    reason: string;
    status: string;
    date: string;
    actor: string;
    at: string;
    manualId?: string;
  }>;
}
