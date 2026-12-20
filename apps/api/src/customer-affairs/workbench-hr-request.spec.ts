import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import {
  validateWorkbenchLeave,
  leaveApprovalDeadline,
  leaveApprovalExpired,
  workbenchReviewStatus,
} from './workbench-hr-request.domain';
import { CustomerAffairsService } from './customer-affairs.service';
const leave = {
  from: '2099-11-05',
  to: '2099-11-05',
  mode: 'روزانه' as const,
  reason: 'دلیل آزمایشی',
};
const actor = {
  userId: 'reviewer',
  branchIds: ['branch'],
  permissions: ['hr.manage', 'hr.approve'],
} as unknown as AuthenticatedActor;
function setup(status = 'NEW', overrideEligible = false) {
  const row = {
    id: 'request',
    version: 1,
    status,
    branchId: 'branch',
    createdByUserId: 'sender',
    executionUnit: 'منابع انسانی',
    executionOwnerUserId: 'reviewer',
    subject: 'مرخصی',
    timeline: [{ type: 'WORKBENCH_LEAVE', summary: JSON.stringify(leave) }],
  };
  const tx = {
    $queryRaw: vi.fn(),
    customerAffairsTicket: {
      findFirst: vi.fn().mockResolvedValue(row),
      update: vi.fn(),
    },
    customerAffairsTimeline: { create: vi.fn() },
    customerAffairsAuditEvent: { create: vi.fn() },
  };
  const repository = { transaction: vi.fn(async (fn) => fn(tx)) };
  const hr = {
    approveWorkbenchLeave: vi.fn(),
    reconcileWorkbenchLeave: vi.fn(),
  };
  const notifications = { createWithinTransaction: vi.fn() };
  const directory = {
    isFinalLeaveReviewer: vi.fn(
      async () => row.executionUnit === 'منابع انسانی',
    ),
    hrLeaveRecipient: vi
      .fn()
      .mockResolvedValue({ unitId: 'hr', recipientId: 'hr-reviewer' }),
  };
  const iam = { isNimaNaderi: vi.fn().mockResolvedValue(overrideEligible) };
  const service = new CustomerAffairsService(
    repository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    notifications as never,
    {} as never,
    undefined,
    directory as never,
    hr as never,
    undefined,
    iam as never,
  );
  return { service, tx, row, hr, notifications, directory, iam };
}
describe('HR Workbench review', () => {
  it('requires explicit confirmation before an eligible reviewer overrides missing substitute approval', async () => {
    const { service, row, hr, iam } = setup('NEW', true);
    row.timeline[0]!.summary = JSON.stringify({
      ...leave,
      substituteUserId: 'substitute',
    });
    await expect(
      service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toThrow('SUBSTITUTE_CONFIRM_REQUIRED');
    expect(iam.isNimaNaderi).toHaveBeenCalledWith(actor.userId);
    expect(hr.approveWorkbenchLeave).not.toHaveBeenCalled();
  });
  it('records a confirmed eligible override in the existing HR audit', async () => {
    const { service, row, tx, hr } = setup('NEW', true);
    row.timeline[0]!.summary = JSON.stringify({
      ...leave,
      substituteUserId: 'substitute',
    });
    await service.reviewHrWorkbenchRequest(
      'request',
      { version: 1, status: 'APPROVED', overrideSubstitute: true },
      actor,
    );
    expect(hr.approveWorkbenchLeave).toHaveBeenCalledOnce();
    expect(tx.customerAffairsAuditEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'HR_REVIEW',
        afterSnapshot: { status: 'APPROVED', overrideSubstitute: true },
      }),
    });
  });
  it('rejects an override flag from an ineligible reviewer', async () => {
    const { service, row, hr } = setup();
    row.timeline[0]!.summary = JSON.stringify({
      ...leave,
      substituteUserId: 'substitute',
    });
    await expect(
      service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status: 'APPROVED', overrideSubstitute: true },
        actor,
      ),
    ).rejects.toThrow('جانشین');
    expect(hr.approveWorkbenchLeave).not.toHaveBeenCalled();
  });

  it('does not let HR approve before the selected substitute consents', async () => {
    const { service, row, hr } = setup();
    row.timeline[0]!.summary = JSON.stringify({
      ...leave,
      substituteUserId: 'substitute',
    });
    for (const outcome of ['PENDING', 'REJECTED']) {
      row.timeline[1] = {
        type: 'WORKBENCH_SUBSTITUTE',
        summary: 'substitute',
        outcome,
      } as never;
      await expect(
        service.reviewHrWorkbenchRequest(
          'request',
          { version: 1, status: 'APPROVED' },
          actor,
        ),
      ).rejects.toThrow('جانشین');
    }
    expect(hr.approveWorkbenchLeave).not.toHaveBeenCalled();
    row.timeline[1] = {
      type: 'WORKBENCH_SUBSTITUTE',
      summary: 'substitute',
      outcome: 'APPROVED',
    } as never;
    await service.reviewHrWorkbenchRequest(
      'request',
      { version: 1, status: 'APPROVED' },
      actor,
    );
    expect(hr.approveWorkbenchLeave).toHaveBeenCalledOnce();
  });
  it('approves through the HR public port in the same transaction and refreshes attendance', async () => {
    const { service, tx, hr, notifications } = setup();
    await service.reviewHrWorkbenchRequest(
      'request',
      { version: 1, status: 'APPROVED' },
      actor,
    );
    expect(hr.approveWorkbenchLeave).toHaveBeenCalledWith(
      tx,
      'request',
      'branch',
      'sender',
      leave,
      actor,
    );
    expect(tx.customerAffairsTicket.update).toHaveBeenCalledWith({
      where: { id: 'request' },
      data: expect.objectContaining({
        status: 'RESOLVED',
        version: { increment: 1 },
      }),
    });
    expect(hr.reconcileWorkbenchLeave).toHaveBeenCalledWith(
      'branch',
      leave,
      actor,
      'sender',
    );
    expect(notifications.createWithinTransaction).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ recipientUserIds: ['sender'] }),
    );
  });
  it.each(['REJECTED', 'NEEDS_REVISION'])(
    'does not create leave for %s',
    async (status) => {
      const { service, hr } = setup();
      await service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status },
        actor,
      );
      expect(hr.approveWorkbenchLeave).not.toHaveBeenCalled();
      expect(hr.reconcileWorkbenchLeave).not.toHaveBeenCalled();
    },
  );
  it('does not approve or notify when the native leave rules fail', async () => {
    const { service, tx, hr, notifications } = setup();
    hr.approveWorkbenchLeave.mockRejectedValue(
      new ConflictException('balance'),
    );
    await expect(
      service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toThrow('balance');
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
    expect(notifications.createWithinTransaction).not.toHaveBeenCalled();
  });
  it('does not consume twice on replay and retries attendance reconciliation', async () => {
    const { service, hr, tx } = setup('APPROVED');
    await service.reviewHrWorkbenchRequest(
      'request',
      { version: 1, status: 'APPROVED' },
      actor,
    );
    expect(hr.approveWorkbenchLeave).not.toHaveBeenCalled();
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
    expect(hr.reconcileWorkbenchLeave).toHaveBeenCalled();
  });
  it('rejects stale review, self approval and missing privileges', async () => {
    const { service, row } = setup();
    await expect(
      service.reviewHrWorkbenchRequest(
        'request',
        { version: 2, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status: 'APPROVED' },
        { ...actor, permissions: [] },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    row.createdByUserId = actor.userId;
    await expect(
      service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('filters the lookup by authorized branch and Workbench category', async () => {
    const { service, tx } = setup();
    tx.customerAffairsTicket.findFirst.mockResolvedValue(null);
    await expect(
      service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toThrow();
    expect(tx.customerAffairsTicket.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'request',
          branchId: { in: ['branch'] },
          category: { startsWith: 'WORKBENCH_' },
        },
      }),
    );
  });
});
describe('structured leave validation', () => {
  it('accepts valid full-day and hourly leave', () => {
    expect(() => validateWorkbenchLeave(leave)).not.toThrow();
    expect(() =>
      validateWorkbenchLeave({
        ...leave,
        mode: 'ساعتی',
        startTime: '09:15',
        endTime: '11:15',
      }),
    ).not.toThrow();
  });
  it.each([
    { to: '2026-11-04' },
    { from: '2026-02-30' },
    { to: '2027-11-05' },
    { reason: '' },
    { mode: 'ساعتی' as const, startTime: '11:15', endTime: '09:15' },
  ])('rejects invalid data %j', (patch) => {
    expect(() => validateWorkbenchLeave({ ...leave, ...patch })).toThrow(
      BadRequestException,
    );
  });
});

describe('recipient approval before HR', () => {
  it('routes an approved leave to HR without consuming leave or attendance', async () => {
    const f = setup();
    f.row.executionUnit = 'فروش';
    await f.service.reviewHrWorkbenchRequest(
      'request',
      { version: 1, status: 'APPROVED' },
      { ...actor, permissions: [] },
    );
    expect(f.directory.hrLeaveRecipient).toHaveBeenCalledWith(
      { ...actor, permissions: [] },
      f.row.branchId,
    );
    expect(f.tx.customerAffairsTicket.update).toHaveBeenCalledWith({
      where: { id: 'request' },
      data: expect.objectContaining({
        executionUnit: 'منابع انسانی',
        executionOwnerUserId: 'hr-reviewer',
        version: { increment: 1 },
      }),
    });
    expect(f.hr.approveWorkbenchLeave).not.toHaveBeenCalled();
    expect(f.hr.reconcileWorkbenchLeave).not.toHaveBeenCalled();
    expect(f.notifications.createWithinTransaction).toHaveBeenCalledWith(
      f.tx,
      expect.objectContaining({ recipientUserIds: ['hr-reviewer'] }),
    );
  });
  it('rejects nonrecipients, stale versions, self approval and missing HR routes before writing', async () => {
    const f = setup();
    f.row.executionUnit = 'فروش';
    for (const [reviewer, version] of [
      [{ ...actor, userId: 'other' }, 1],
      [actor, 2],
      [{ ...actor, userId: 'sender' }, 1],
    ] as const)
      await expect(
        f.service.reviewHrWorkbenchRequest(
          'request',
          { version, status: 'APPROVED' },
          reviewer,
        ),
      ).rejects.toThrow();
    f.directory.hrLeaveRecipient.mockRejectedValue(
      new Error('No active HR recipient'),
    );
    await expect(
      f.service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toThrow();
    expect(f.tx.customerAffairsTicket.update).not.toHaveBeenCalled();
  });
});

describe('leave approval deadline', () => {
  const cutoff = new Date('2026-12-22T00:00:00+03:30');
  const pending = {
    status: 'NEW',
    timeline: [
      {
        type: 'WORKBENCH_LEAVE',
        summary: JSON.stringify({
          ...leave,
          from: '2026-12-22',
          to: '2026-12-22',
        }),
      },
    ],
  };
  it('uses the end of the preceding Tehran day, including the last minute', async () => {
    expect(leaveApprovalDeadline('2026-12-22').toISOString()).toBe(
      '2026-12-21T20:29:59.999Z',
    );
    expect(leaveApprovalExpired(pending, new Date(+cutoff - 1))).toBe(false);
    expect(leaveApprovalExpired(pending, cutoff)).toBe(true);
    expect(
      leaveApprovalExpired({ ...pending, status: 'WAITING_CUSTOMER' }, cutoff),
    ).toBe(true);
    expect(
      leaveApprovalExpired(
        {
          ...pending,
          status: 'NEW',
          timeline: [
            ...pending.timeline,
            { type: 'WORKBENCH_RECIPIENT_REVIEW', summary: 'APPROVED' },
          ],
        },
        cutoff,
      ),
    ).toBe(true);
    expect(
      leaveApprovalExpired(
        {
          ...pending,
          status: 'RESOLVED',
          resolutionOutcome: 'WORKBENCH_HR:APPROVED',
        },
        cutoff,
      ),
    ).toBe(false);
    expect(
      leaveApprovalExpired(
        {
          ...pending,
          status: 'CANCELLED',
          resolutionOutcome: 'WORKBENCH_HR:REJECTED',
        },
        cutoff,
      ),
    ).toBe(false);
    expect(
      workbenchReviewStatus({
        ...pending,
        status: 'CANCELLED',
        resolutionOutcome: 'WORKBENCH_HR:EXPIRED',
      }),
    ).toBe('EXPIRED');
    expect(leaveApprovalExpired({ status: 'NEW', timeline: [] }, cutoff)).toBe(
      false,
    );
  });
  it.each(['APPROVED', 'REJECTED', 'NEEDS_REVISION'])(
    'blocks late %s for both unit and final approvers',
    async (status) => {
      for (const unit of ['فروش', 'منابع انسانی']) {
        const { service, row, tx, hr } = setup();
        row.executionUnit = unit;
        row.timeline[0]!.summary = JSON.stringify({
          ...leave,
          from: '2000-01-02',
          to: '2000-01-02',
        });
        await expect(
          service.reviewHrWorkbenchRequest(
            'request',
            { version: 1, status },
            actor,
          ),
        ).rejects.toThrow('مهلت تأیید مرخصی پایان یافته است.');
        expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
        expect(hr.approveWorkbenchLeave).not.toHaveBeenCalled();
      }
    },
  );
  it('blocks late substitute approval', async () => {
    const { service, row, tx } = setup();
    row.timeline[0]!.summary = JSON.stringify({
      ...leave,
      from: '2000-01-02',
      to: '2000-01-02',
    });
    row.timeline.push({ type: 'WORKBENCH_SUBSTITUTE', summary: actor.userId });
    await expect(
      service.reviewLeaveSubstitute(
        'request',
        { version: 1, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toThrow('مهلت تأیید مرخصی پایان یافته است.');
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
  });
});
it('persists expiration for overdue requests, skips final approvals and never writes a leave record', async () => {
  const { service, tx, row, hr } = setup();
  const expired = {
    ...row,
    timeline: [
      {
        type: 'WORKBENCH_LEAVE',
        summary: JSON.stringify({
          ...leave,
          from: '2000-01-02',
          to: '2000-01-02',
        }),
      },
    ],
    nextActionAt: new Date(),
  };
  const approved = { ...expired, id: 'approved', status: 'RESOLVED' };
  Object.assign(tx.customerAffairsTicket, {
    findMany: vi
      .fn()
      .mockResolvedValue([{ id: expired.id }, { id: approved.id }]),
    findUnique: vi
      .fn()
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(approved),
  });
  await service.expireLeaveRequests(new Date('2026-12-20T00:00:00Z'));
  expect(tx.customerAffairsTicket.update).toHaveBeenCalledTimes(1);
  expect(tx.customerAffairsTicket.update).toHaveBeenCalledWith({
    where: { id: expired.id },
    data: expect.objectContaining({
      status: 'CANCELLED',
      resolutionOutcome: 'WORKBENCH_HR:EXPIRED',
      version: { increment: 1 },
    }),
  });
  expect(hr.approveWorkbenchLeave).not.toHaveBeenCalled();
});
it('sets the approval deadline when the leave request is created and rejects past dates', async () => {
  const { service, directory } = setup();
  Object.assign(directory, {
    leaveRoute: vi
      .fn()
      .mockResolvedValue({ unitId: 'hr', recipientId: 'reviewer' }),
  });
  const create = vi
    .spyOn(service, 'createTicket')
    .mockResolvedValue({} as never);
  const input = {
    subject: 'مرخصی آزمایشی',
    description: 'توضیحات آزمایشی',
    priority: 'NORMAL' as const,
    organizationUnitId: 'hr',
    executionOwnerUserId: 'reviewer',
    leave,
  };
  await service.createWorkbenchRequest(input, actor, 'branch', 'key');
  expect(create.mock.calls[0]?.[0].nextActionAt).toBe(
    '2099-11-04T20:29:59.999Z',
  );
  await expect(
    service.createWorkbenchRequest(
      { ...input, leave: { ...leave, from: '2000-01-02', to: '2000-01-02' } },
      actor,
      'branch',
      'key',
    ),
  ).rejects.toThrow('مهلت تأیید مرخصی پایان یافته است.');
  expect(create).toHaveBeenCalledTimes(1);
});
it('corrects the stored deadline for a still-pending legacy leave', async () => {
  const { service, tx, row } = setup();
  const ticket = { ...row, nextActionAt: new Date('2099-11-06T00:00:00Z') };
  Object.assign(tx.customerAffairsTicket, {
    findMany: vi.fn().mockResolvedValue([{ id: row.id }]),
    findUnique: vi.fn().mockResolvedValue(ticket),
  });
  await service.expireLeaveRequests(new Date('2099-11-04T20:29:00Z'));
  expect(tx.customerAffairsTicket.update).toHaveBeenCalledWith({
    where: { id: row.id },
    data: {
      nextActionAt: new Date('2099-11-04T20:29:59.999Z'),
      version: { increment: 1 },
    },
  });
});
