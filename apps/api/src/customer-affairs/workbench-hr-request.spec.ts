import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import {
  validateWorkbenchLeave,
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
    approveWorkbenchCorrection: vi.fn(),
    reconcileWorkbenchLeave: vi.fn(),
  };
  const notifications = { createWithinTransaction: vi.fn() };
  const directory = {
    advanceFinanceRecipient: vi
      .fn()
      .mockResolvedValue({ recipient: { id: 'finance' } }),
    workPolicyChain: vi.fn().mockResolvedValue([
      { userId: 'manager', unitId: 'sales', stage: 'manager' },
      { userId: 'reviewer', unitId: 'hr', stage: 'hr' },
    ]),
    missionRecipient: vi
      .fn()
      .mockResolvedValue({ unitId: 'hr', recipientId: 'reviewer' }),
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
      validateWorkbenchLeave({ ...leave, reason: '' }),
    ).not.toThrow();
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
    { reason: 'ر'.repeat(501) },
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

describe('open-ended review', () => {
  it.each(['فروش', 'منابع انسانی'])(
    'allows late decisions in %s',
    async (unit) => {
      const { row, service, tx } = setup();
      row.executionUnit = unit;
      row.timeline[0]!.summary = JSON.stringify({
        ...leave,
        from: '2001-01-01',
        to: '2001-01-01',
      });
      await service.reviewHrWorkbenchRequest(
        row.id,
        { status: 'APPROVED', version: 1 },
        actor,
      );
      expect(tx.customerAffairsTicket.update).toHaveBeenCalledOnce();
    },
  );
  it('keeps already expired requests terminal', async () => {
    const { row, service, tx } = setup('CANCELLED');
    Object.assign(row, { resolutionOutcome: 'WORKBENCH_HR:EXPIRED' });
    expect(workbenchReviewStatus(row)).toBe('EXPIRED');
    await expect(
      service.reviewHrWorkbenchRequest(
        row.id,
        { status: 'APPROVED', version: 1 },
        actor,
      ),
    ).rejects.toThrow();
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
  });
});
describe('automatic HR review', () => {
  it.each(['advance', 'correction'] as const)(
    'forces %s to its assigned first reviewer',
    async (requestKind) => {
      const { service, directory } = setup();
      const correction = {
        date: '2026-12-26',
        departure: '17:00',
        attendanceVersion: 1,
      };
      const create = vi
        .spyOn(service, 'createTicket')
        .mockResolvedValue({} as never);
      await service.createWorkbenchRequest(
        {
          requestKind,
          ...(requestKind === 'advance'
            ? { advanceAmountRial: '45000000' }
            : { correction }),
          subject: 'درخواست',
          description: 'توضیحات',
          priority: 'NORMAL',
          organizationUnitId: 'other',
          executionOwnerUserId: 'another',
        },
        { ...actor, userId: 'sender' },
        'branch',
        'key',
      );
      if (requestKind === 'advance') {
        expect(create.mock.calls[0]?.[6]).toMatchObject({
          recipientId: 'reviewer',
          unitId: 'hr',
        });
        expect(directory.workPolicyChain).not.toHaveBeenCalled();
      } else {
        expect(create.mock.calls[0]?.[6]).toMatchObject({
          recipientId: 'manager',
          unitId: 'sales',
          draft: { correction },
        });
        expect(directory.missionRecipient).not.toHaveBeenCalled();
      }
    },
  );
  it('requires structured times for new corrections and retains the original reviewer for existing tickets', async () => {
    const { service, row, tx, hr, directory } = setup();
    const description = 'دلیل اصلاح زمان خروج';
    const create = vi
      .spyOn(service, 'createTicket')
      .mockResolvedValue({} as never);
    await expect(
      service.createWorkbenchRequest(
        {
          requestKind: 'correction',
          subject: 'درخواست اصلاح تردد',
          description,
          priority: 'NORMAL',
          organizationUnitId: 'hr',
          executionOwnerUserId: 'reviewer',
        },
        { ...actor, userId: 'sender' },
        'branch',
        'key',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(create).not.toHaveBeenCalled();
    Object.assign(row, {
      category: 'WORKBENCH_CORRECTION',
      timeline: [],
      description,
    });
    await service.reviewHrWorkbenchRequest(
      row.id,
      { status: 'APPROVED', version: row.version },
      actor,
    );
    expect(hr.approveWorkbenchCorrection).toHaveBeenCalledWith(
      tx,
      'branch',
      'sender',
      row.id,
      description,
      actor,
    );
    expect(directory.workPolicyChain).not.toHaveBeenCalled();
  });
  it.each(['', ' ', 'x'])(
    'accepts an optional advance description %j',
    async (description) => {
      const { service, directory } = setup();
      const create = vi
        .spyOn(service, 'createTicket')
        .mockResolvedValue({} as never);
      await service.createWorkbenchRequest(
        {
          requestKind: 'advance',
          advanceAmountRial: '45000000',
          subject: 'درخواست مساعده',
          description,
          priority: 'NORMAL',
          organizationUnitId: 'other',
          executionOwnerUserId: 'another',
        },
        { ...actor, userId: 'sender' },
        'branch',
        'key',
      );
      const [ticket, , , , , , assignment] = create.mock.calls[0]!;
      expect(ticket.description).toBe('درخواست مساعده\n' + description.trim());
      expect(assignment).toMatchObject({
        advanceAmountRial: '45000000',
        unitId: 'hr',
        recipientId: 'reviewer',
      });
      expect(directory.workPolicyChain).not.toHaveBeenCalled();
    },
  );
  it.each(['0', '-1', '1.2', '450,000', '1234567890123456789'])(
    'rejects invalid raw amount %s',
    async (amount) => {
      const { service } = setup();
      await expect(
        service.createWorkbenchRequest(
          {
            requestKind: 'advance',
            advanceAmountRial: amount,
            organizationUnitId: 'hr',
            executionOwnerUserId: 'reviewer',
            subject: 'درخواست',
            description: 'توضیحات',
            priority: 'NORMAL',
          },
          actor,
          'branch',
          'key',
        ),
      ).rejects.toThrow('ریال');
    },
  );
  it.each(['APPROVED', 'REJECTED', 'NEEDS_REVISION'])(
    'forwards only approved advances (%s)',
    async (status) => {
      const { service, row, tx, notifications, directory } = setup();
      Object.assign(row, { category: 'WORKBENCH_ADVANCE', timeline: [] });
      await service.reviewHrWorkbenchRequest(
        row.id,
        { version: 1, status },
        actor,
      );
      expect(directory.advanceFinanceRecipient).toHaveBeenCalledTimes(
        status === 'APPROVED' ? 1 : 0,
      );
      if (status === 'APPROVED') {
        expect(tx.customerAffairsTimeline.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            type: 'WORKBENCH_ADVANCE_FINANCE',
            summary: 'finance',
          }),
        });
        expect(notifications.createWithinTransaction).toHaveBeenCalledWith(
          tx,
          expect.objectContaining({ recipientUserIds: ['finance'] }),
        );
        Object.assign(row, {
          status: 'RESOLVED',
          resolutionOutcome: 'WORKBENCH_HR:APPROVED',
        });
        await service.reviewHrWorkbenchRequest(
          row.id,
          { version: 1, status },
          actor,
        );
        expect(directory.advanceFinanceRecipient).toHaveBeenCalledOnce();
      }
    },
  );
  it('blocks non-assignee and missing finance recipient before any write', async () => {
    const { service, row, tx, directory } = setup();
    Object.assign(row, { category: 'WORKBENCH_ADVANCE', timeline: [] });
    const decision = { version: 1, status: 'APPROVED' };
    await expect(
      service.reviewHrWorkbenchRequest(row.id, decision, {
        ...actor,
        userId: 'other',
      }),
    ).rejects.toThrow(ForbiddenException);
    directory.advanceFinanceRecipient.mockRejectedValue(new Error('missing'));
    await expect(
      service.reviewHrWorkbenchRequest(row.id, decision, actor),
    ).rejects.toThrow('missing');
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
  });
});

describe('Assigned recipient reviews manual workbench requests', () => {
  it.each(['APPROVED', 'REJECTED', 'NEEDS_REVISION'])(
    'records %s without requiring HR privileges',
    async (status) => {
      const { service, row, tx, notifications, directory } = setup();
      Object.assign(row, {
        category: 'WORKBENCH_INTERNAL',
        executionUnit: 'فروش',
        timeline: [],
      });
      await service.reviewHrWorkbenchRequest(
        'request',
        { version: 1, status },
        { ...actor, permissions: [] },
      );
      expect(tx.customerAffairsTicket.update).toHaveBeenCalledWith({
        where: { id: 'request' },
        data: expect.objectContaining({
          resolutionOutcome: 'WORKBENCH_HR:' + status,
          version: { increment: 1 },
          updatedByUserId: 'reviewer',
        }),
      });
      expect(directory.hrLeaveRecipient).not.toHaveBeenCalled();
      expect(notifications.createWithinTransaction).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ recipientUserIds: ['sender'] }),
      );
    },
  );
  it.each(['sender', 'unassigned'])(
    'rejects a decision from %s',
    async (userId) => {
      const { service, row, tx } = setup();
      Object.assign(row, {
        category: 'WORKBENCH_INTERNAL',
        executionUnit: 'فروش',
        timeline: [],
      });
      await expect(
        service.reviewHrWorkbenchRequest(
          'request',
          { version: 1, status: 'APPROVED' },
          { ...actor, userId },
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
    },
  );
  it('rejects stale decisions', async () => {
    const { service, row, tx } = setup();
    Object.assign(row, {
      category: 'WORKBENCH_INTERNAL',
      executionUnit: 'فروش',
      timeline: [],
    });
    await expect(
      service.reviewHrWorkbenchRequest(
        'request',
        { version: 0, status: 'APPROVED' },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.customerAffairsTicket.update).not.toHaveBeenCalled();
  });
});
