export interface WorkbenchMissionV1 {
  destination: string;
  purpose: string;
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
