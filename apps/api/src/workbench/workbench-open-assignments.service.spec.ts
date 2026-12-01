import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { describe, expect, it, vi } from 'vitest';
import { WorkbenchOpenAssignmentsService } from './workbench-open-assignments.service';
import { AutomationTasksService } from '../tasks/automation-tasks.service';

const actor = {
  userId: 'me',
  branchIds: ['west'],
  permissions: [
    'ui.profile',
    'ui.screen.workbench.home',
    'ui.screen.workbench.tab.today',
    'ui.screen.procurement.home',
    'procurement.read.all',
    'customer_affairs.call_center.read',
    'ui.screen.customer-affairs.home',
  ],
} as unknown as AuthenticatedActor;
function setup() {
  const tasks = {
    assignedProcurementTaskFacts: vi.fn().mockResolvedValue([
      {
        id: 'follow',
        branchId: 'west',
        kind: 'PROCUREMENT_FOLLOW_UP',
        sourceReference: 'one',
      },
      {
        id: 'allowed',
        branchId: 'west',
        kind: 'PROCUREMENT_APPROVAL',
        sourceReference: 'two',
      },
      {
        id: 'hidden',
        branchId: 'west',
        kind: 'PROCUREMENT_APPROVAL',
        sourceReference: 'three',
      },
    ]),
    assignedCallCenterBranches: vi.fn().mockResolvedValue(['west']),
    assignedCallCenterTaskFacts: vi
      .fn()
      .mockResolvedValue([{ id: 'call', branchId: 'west' }]),
  };
  const procurement = {
    visibleWorkbenchApprovals: vi
      .fn()
      .mockResolvedValue([{ id: 'two', branchId: 'west' }]),
  };
  const callAccess = {
    users: vi.fn().mockResolvedValue(['me']),
    requestWhere: vi
      .fn()
      .mockResolvedValue({ branchId: 'west', executionOwnerUserId: 'me' }),
  };
  return {
    tasks,
    procurement,
    callAccess,
    service: new WorkbenchOpenAssignmentsService(
      tasks as never,
      procurement as never,
      callAccess as never,
      { callCenterActor: vi.fn().mockResolvedValue(actor) } as never,
    ),
  };
}
describe('personal task report scope', () => {
  it('constrains each task read by open state, assigned user, native branches and readable parent request', async () => {
    const automationTask = {
      findMany: vi.fn().mockResolvedValue([]),
      groupBy: vi.fn().mockResolvedValue([{ branchId: 'west' }]),
    };
    const service = new AutomationTasksService({
      client: { automationTask },
    } as never);
    await service.assignedProcurementTaskFacts(actor);
    expect(await service.assignedCallCenterBranches(actor)).toEqual(['west']);
    const requestPredicate = { createdByUserId: 'owner' };
    await service.assignedCallCenterTaskFacts(actor, 'west', requestPredicate);
    const scope = {
      status: 'OPEN',
      assigneeUserId: 'me',
      branchId: { in: ['west'] },
    };
    expect(automationTask.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({
          ...scope,
          sourceModule: 'PROCUREMENT',
        }),
      }),
    );
    expect(automationTask.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          ...scope,
          sourceModule: 'CALL_CENTER',
        }),
      }),
    );
    expect(automationTask.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          assigneeUserId: 'me',
          status: 'OPEN',
          branchId: 'west',
          sourceModule: 'CALL_CENTER',
          callCenterTicket: {
            AND: [
              requestPredicate,
              {
                branchId: 'west',
                category: 'CALL_CENTER_REQUEST',
                callCenterContactId: { not: null },
              },
            ],
          },
        }),
        select: { id: true, branchId: true },
      }),
    );
  });
  it('keeps task IDs and branch only for assigned, source-visible records', async () => {
    const { service, tasks, callAccess, procurement } = setup();
    expect(await service.read(actor)).toEqual({
      data: [
        { id: 'follow', branchId: 'west' },
        { id: 'allowed', branchId: 'west' },
        { id: 'call', branchId: 'west' },
      ],
    });
    expect(procurement.visibleWorkbenchApprovals).toHaveBeenCalledWith(actor, [
      'two',
      'three',
    ]);
    expect(callAccess.users).toHaveBeenCalledWith(actor, 'west', 'workflow');
    expect(tasks.assignedCallCenterTaskFacts).toHaveBeenCalledWith(
      actor,
      'west',
      { branchId: 'west', executionOwnerUserId: 'me' },
    );
  });
  it('fails closed on a denied home tab and omits inaccessible native purchase and call scopes', async () => {
    const { service, tasks, callAccess, procurement } = setup();
    await expect(
      service.read({ ...actor, permissions: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tasks.assignedProcurementTaskFacts).not.toHaveBeenCalled();
    procurement.visibleWorkbenchApprovals.mockRejectedValue(
      new ForbiddenException(),
    );
    callAccess.users.mockResolvedValue(['colleague']);
    expect(await service.read(actor)).toEqual({
      data: [{ id: 'follow', branchId: 'west' }],
    });
    expect(tasks.assignedCallCenterTaskFacts).not.toHaveBeenCalled();
  });
  it('propagates outages or truncated task sources', async () => {
    const { service, tasks, procurement } = setup();
    procurement.visibleWorkbenchApprovals.mockRejectedValue(
      new Error('offline'),
    );
    await expect(service.read(actor)).rejects.toThrow('offline');
    tasks.assignedProcurementTaskFacts.mockResolvedValue(
      Array.from({ length: 10001 }, () => ({})),
    );
    await expect(service.read(actor)).rejects.toThrow('تعداد رکوردهای منبع');
  });
});
