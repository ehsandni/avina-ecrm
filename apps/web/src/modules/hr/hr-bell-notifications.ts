import type { HrNotificationDto } from '@nora/contracts';

/** Pending HR notices share the global bell; read history remains in HR's audit. */
export function pendingHrBellNotifications(
  items: readonly HrNotificationDto[],
) {
  return hrBellNotifications(items.filter((item) => !item.readAt));
}
export function hrBellNotifications(items: readonly HrNotificationDto[]) {
  return items.map((item) => ({
    key: `hr:${item.id}`,
    id: item.id,
    source: 'hr' as const,
    title: item.title,
    description: 'منابع انسانی',
    href: item.recordId
      ? `/hr?record=${encodeURIComponent(item.recordId)}`
      : item.employeeId
        ? `/hr?section=employee&employee=${encodeURIComponent(item.employeeId)}`
        : '/hr',
    occurredAt: item.createdAt,
    isRead: Boolean(item.readAt),
  }));
}
