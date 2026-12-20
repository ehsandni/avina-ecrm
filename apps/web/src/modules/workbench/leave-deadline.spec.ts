import { describe, expect, it } from 'vitest';
import type { WorkbenchRequestItemV1 } from '@nora/contracts';
import { requestActionDeadline } from './leave-deadline';
import { requestStage } from './request-progress';
const row: WorkbenchRequestItemV1 = {
  id: 'test',
  trackingNumber: '',
  subject: '',
  description: '',
  destinationUnit: 'منابع انسانی',
  status: 'NEW',
  priority: 'NORMAL',
  nextActionAt: '2026-12-23T09:00:00Z',
  updatedAt: '2026-12-20T09:00:00Z',
  direction: 'outgoing',
  senderName: 'sender',
  recipientName: 'recipient',
  leave: {
    mode: 'روزانه',
    from: '2026-12-22',
    to: '2026-12-24',
    reason: 'test',
  },
  recipientReview: true,
  substituteReview: true,
};
describe('leave deadline', () => {
  it('displays the exact previous-day deadline even when a legacy response has a stale action date', () => {
    expect(requestActionDeadline(row)).toBe('2026-12-21T20:29:59.999Z');
  });
  it('keeps the normal action date for non-leave requests', () => {
    const otherRequest = { ...row, leave: undefined };
    expect(requestActionDeadline(otherRequest)).toBe(row.nextActionAt);
  });
  it('renders the server-reported terminal expiration state', () => {
    expect(requestStage({ ...row, status: 'EXPIRED' }).tone).toBe('stop');
  });
});
