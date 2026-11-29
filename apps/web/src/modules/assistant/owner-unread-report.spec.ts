import { expect, it, vi } from 'vitest';
import { ownerRecordRequest } from './owner-record-intent';
import { runOwnerRecordReport } from './owner-record-report';

const west = '11111111-1111-4111-8111-111111111111';
const item = '22222222-2222-4222-8222-222222222222';
const all = {
  permissions: [
    'legal-entity.aggregate.read',
    'ui.profile',
    'ui.screen.workbench.home',
    'ui.screen.workbench.tab.requests',
    'ui.screen.workbench.tab.messages',
    'ui.screen.workbench.tab.today',
  ],
  branchIds: [west],
};
const scope = { selection: 'ALL' };

it('attributes unlinked notifications to the recipient and includes every unassigned record', async () => {
  const q =
    'تعداد اعلان‌های خوانده‌نشده من رو به تفکیک شعبه و در کل بده؛ موارد بدون شعبه چندتا هستن؟';
  const read = vi.fn().mockResolvedValue({
    total: 1,
    firstIds: [item],
    unassigned: 1,
    branches: [],
  });
  const answer = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    all,
    scope,
    read,
  );
  expect(read).toHaveBeenCalledExactlyOnceWith('/notifications/unread-report');
  expect(answer.status).toBe('answer');
  expect(answer.text).toContain('بدون شعبه — ۱');
});
it('lists only ordered message IDs and rejects records from an unexpected branch', async () => {
  const q = 'فهرست پیام‌های خوانده‌نشده من رو بده';
  const read = vi.fn().mockResolvedValue({
    total: 1,
    firstIds: [item],
    unassigned: 0,
    branches: [{ id: west, count: 1 }],
  });
  const answer = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    all,
    scope,
    read,
  );
  expect(answer.text).toContain(item);
  read.mockResolvedValue({
    total: 1,
    firstIds: [item],
    unassigned: 0,
    branches: [{ id: item, count: 1 }],
  });
  await expect(
    runOwnerRecordReport(q, ownerRecordRequest(q)!, all, scope, read),
  ).rejects.toThrow('INVALID_UNREAD_REPORT');
});
it('keeps the native inbox scope and rejects a truncated source list', async () => {
  const q = 'الان تعداد درخواست‌های کارتابل من چنده؟';
  const read = vi.fn().mockResolvedValue({
    data: [{ id: item, branchId: west, trackingNumber: 'REQ-1' }],
  });
  const answer = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    all,
    scope,
    read,
  );
  expect(answer.text).toContain('۱');
  expect(read).toHaveBeenCalledExactlyOnceWith(
    '/customer-affairs/workbench/requests',
  );
  read.mockResolvedValue({
    data: Array.from({ length: 100 }, (_, i) => ({
      id: String(i),
      branchId: west,
      trackingNumber: String(i),
    })),
  });
  await expect(
    runOwnerRecordReport(q, ownerRecordRequest(q)!, all, scope, read),
  ).rejects.toThrow('WORKBENCH_LIST_LIMIT');
});
it('requires a native screen grant before reading a private inbox', async () => {
  const q = 'الان تعداد پیام‌های خوانده‌نشده من چنده؟';
  const read = vi.fn();
  const result = await runOwnerRecordReport(
    q,
    ownerRecordRequest(q)!,
    { permissions: [], branchIds: [] },
    scope,
    read,
  );
  expect(result.status).toBe('denied');
  expect(read).not.toHaveBeenCalled();
});
