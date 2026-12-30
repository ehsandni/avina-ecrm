import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { cancelPolicy, canWithdrawRequest } from './workbench-policy.domain';

type Row = Parameters<typeof cancelPolicy>[2];
const sender = '00000000-0000-4000-8000-000000000001';
function fixture(status = 'IN_PROGRESS', event?: string) {
  const row = {
    id: '00000000-0000-4000-8000-000000000002',
    branchId: '00000000-0000-4000-8000-000000000003',
    createdByUserId: sender,
    executionOwnerUserId: '00000000-0000-4000-8000-000000000004',
    subject: 'Test request',
    status,
    category: 'WORKBENCH_INTERNAL',
    resolutionOutcome: null,
    version: 1,
    timeline: event ? [{ type: event }] : [],
  } as unknown as Row;
  const tx = {
    customerAffairsTicket: { update: vi.fn().mockResolvedValue({}) },
    customerAffairsTimeline: { create: vi.fn().mockResolvedValue({}) },
    customerAffairsAuditEvent: { create: vi.fn().mockResolvedValue({}) },
  };
  const deps = {
    hr: { cancelWorkPolicy: vi.fn(), requirePolicyManager: vi.fn() },
    notifications: { createWithinTransaction: vi.fn().mockResolvedValue({}) },
  };
  const actor = { userId: sender } as Parameters<typeof cancelPolicy>[3];
  const execute = (user = actor, version = 1) =>
    cancelPolicy(
      deps as unknown as Parameters<typeof cancelPolicy>[0],
      tx as unknown as Parameters<typeof cancelPolicy>[1],
      row,
      user,
      version,
      'Schedule changed',
    );
  return { row, tx, deps, actor, execute };
}

describe('owner cancellation during request review', () => {
  it.each(['NEW', 'IN_PROGRESS'])(
    'cancels %s with an audit trail without reversing unapplied HR work',
    async (status) => {
      const { row, tx, deps, execute } = fixture(status);
      expect(canWithdrawRequest(row, sender)).toBe(true);
      await expect(execute()).resolves.toMatchObject({
        data: { id: row.id, status: 'CANCELLED' },
      });
      expect(tx.customerAffairsTicket.update).toHaveBeenCalledWith({
        where: { id: row.id },
        data: expect.objectContaining({
          status: 'CANCELLED',
          version: { increment: 1 },
          updatedByUserId: sender,
        }),
      });
      expect(tx.customerAffairsTimeline.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: 'WORKBENCH_CANCEL' }),
      });
      expect(tx.customerAffairsAuditEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'WORKBENCH_CANCEL',
          beforeSnapshot: { status },
        }),
      });
      expect(deps.hr.cancelWorkPolicy).not.toHaveBeenCalled();
      expect(deps.notifications.createWithinTransaction).toHaveBeenCalledOnce();
    },
  );

  it('does not let another user withdraw a request', async () => {
    const { row, tx, actor, execute } = fixture();
    const other = { ...actor, userId: '00000000-0000-4000-8000-000000000009' };
    expect(canWithdrawRequest(row, other.userId)).toBe(false);
    await expect(execute(other)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
  });

  it('rejects a stale cancellation without modifying the request', async () => {
    const { tx, actor, execute } = fixture();
    await expect(execute(actor, 0)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
  });

  it.each([
    'WORKBENCH_APPLIED',
    'WORKBENCH_ADVANCE_FINANCE',
    'MISSION_FINANCE_SUBMITTED',
    'WORKBENCH_CANCEL',
  ])('preserves the %s withdrawal guard', async (event) => {
    const { row, tx, execute } = fixture('IN_PROGRESS', event);
    expect(canWithdrawRequest(row, sender)).toBe(false);
    await expect(execute()).rejects.toBeInstanceOf(ConflictException);
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
  });
});
