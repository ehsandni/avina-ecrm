export function shouldShowWorkbenchRequestStatus(
  status: string | null | undefined,
  isLatest: boolean,
) {
  return status?.trim().toUpperCase() !== 'NEW' || isLatest;
}

const requestStatusLabels: Record<string, string> = {
  EXPIRED: 'باطل‌شده به علت پایان مهلت تأیید',
  NEW: 'در انتظار تأیید',
  CANCELLED: 'لغوشده',
  APPROVED: 'تأییدشده',
  NEEDS_REVISION: 'نیازمند اصلاح',
  IN_PROGRESS: 'در حال پیگیری',
  DONE: 'تکمیل‌شده',
  CLOSED: 'بسته‌شده',
  REJECTED: 'ردشده',
};

export function workbenchRequestStatusLabel(status: string | null | undefined) {
  if (!status) return 'تعیین نشده';
  return requestStatusLabels[status.trim().toUpperCase()] ?? 'تعیین نشده';
}

export function workbenchApprovalProgressLabel(done: boolean | undefined) {
  return done ? 'انجام‌شده' : 'در انتظار';
}
