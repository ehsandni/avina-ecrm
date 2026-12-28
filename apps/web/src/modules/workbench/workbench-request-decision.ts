import type { WorkbenchRequestItemV1 } from '@nora/contracts';
import { showActionFailure, showActionResult } from '@/components/ui/toast';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';

const messages = {
  APPROVED: [
    'تأیید درخواست',
    'تأیید شما در این مرحله ثبت شد. روند درخواست را از کارتابل پیگیری کنید.',
  ],
  REJECTED: ['رد درخواست', 'نتیجهٔ رد درخواست برای فرستنده ثبت شد.'],
  NEEDS_REVISION: [
    'بازگشت برای اصلاح',
    'درخواست برای اصلاح به فرستنده بازگردانده شد.',
  ],
  DELETE: ['حذف درخواست', 'درخواست از کارتابل شما حذف شد.'],
} as const;

export type WorkbenchDecision = keyof typeof messages;
type RequestRow = Pick<
  WorkbenchRequestItemV1,
  'id' | 'recipientReview' | 'version' | 'status' | 'policy'
>;

export function canReview(
  row: RequestRow,
): row is RequestRow & { version: number } {
  return Boolean(
    row.recipientReview &&
    (!row.policy ||
      row.policy.stages.some((s) => s.status === 'CURRENT') ||
      (row.status === 'IN_PROGRESS' &&
        row.policy.kind === 'mission' &&
        !!row.policy.applied &&
        !row.policy.cancelledAt)) &&
    row.version !== undefined &&
    ![
      'APPROVED',
      'REJECTED',
      'EXPIRED',
      'DONE',
      'CLOSED',
      'CANCELLED',
    ].includes(row.status),
  );
}

// These decisions share a route. The form knows which outcome was confirmed.
export async function recordWorkbenchDecision(
  row: RequestRow,
  status: WorkbenchDecision,
  note?: string,
) {
  const [title, description] = messages[status];
  let submit: () => Promise<unknown>;
  if (status === 'DELETE') {
    submit = () => customerAffairsApi.removeWorkbenchRequest(row.id, 'defer');
  } else if (canReview(row)) {
    submit = () =>
      customerAffairsApi.reviewHrWorkbenchRequest(
        row.id,
        row.version,
        status,
        false,
        'defer',
        ...(note ? ([note] as const) : ([] as const)),
      );
  } else {
    const reason =
      'درخواست برای رسیدگی در دسترس نیست. فهرست را به‌روزرسانی کنید.';
    showActionResult(title, reason, 'warning');
    throw new Error(reason);
  }
  try {
    await submit();
  } catch (reason) {
    showActionFailure(title, reason);
    throw reason;
  }
  showActionResult(title, description);
}
