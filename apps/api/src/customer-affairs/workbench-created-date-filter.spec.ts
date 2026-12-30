import { describe, expect, it, vi } from 'vitest';
import { createdDateFilter } from './customer-affairs-date-filter';
import { CustomerAffairsRepository } from './customer-affairs.repository';
import { CustomerAffairsService } from './customer-affairs.service';
import { CustomerAffairsController } from './customer-affairs.controller';

const from = '2026-12-29T20:30:00.000Z';
const before = '2026-12-30T20:30:00.000Z';
const range = createdDateFilter({ createdFrom: from, createdBefore: before });

describe('Workbench registration date filtering', () => {
  it('applies registration dates to both finance-priority and ordinary queries before limits', async () => {
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([{ id: 'priority' }])
      .mockResolvedValue([]);
    const repo = new CustomerAffairsRepository({
      client: { customerAffairsTicket: { findMany } },
    } as never);
    await repo.workbenchRequests(
      'viewer',
      ['allowed'],
      undefined,
      range.createdAt,
    );
    expect(findMany).toHaveBeenCalledTimes(3);
    for (const [query] of findMany.mock.calls) {
      expect(query).toMatchObject({
        where: { branchId: { in: ['allowed'] }, ...range },
        take: 100,
      });
    }
    expect(findMany.mock.calls[0]?.[0].orderBy[0]).toEqual({
      createdAt: 'asc',
    });
    expect(findMany.mock.calls[1]?.[0].orderBy[0]).toEqual({
      createdAt: 'desc',
    });
  });

  it('keeps archive ownership and removal restrictions when filtering dates', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repo = new CustomerAffairsRepository({
      client: { customerAffairsTicket: { findMany } },
    } as never);
    await repo.workbenchRequests(
      'viewer',
      ['allowed'],
      { removed: true },
      range.createdAt,
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          createdByUserId: 'viewer',
          branchId: { in: ['allowed'] },
          ...range,
          timeline: {
            some: { type: 'WORKBENCH_REMOVED', actorUserId: 'viewer' },
          },
        }),
        take: 101,
      }),
    );
  });

  it('filters merged legacy sources by registration time, including the complete end day', async () => {
    const list = vi.fn().mockResolvedValue([]);
    const legacy = [
      { id: 'start', createdAt: from },
      { id: 'end-day', createdAt: '2026-12-30T20:29:59.999Z' },
      { id: 'next-day', createdAt: before },
      {
        id: 'old-recently-updated',
        createdAt: '2026-12-28T20:30:00Z',
        updatedAt: from,
      },
      { id: 'unknown-date' },
    ];
    const service = {
      repository: { workbenchRequests: list },
      hr: { leaveSubstituteRequests: vi.fn().mockResolvedValue(legacy) },
    };
    const actor = { userId: 'viewer', branchIds: ['allowed'], permissions: [] };
    const result =
      await CustomerAffairsService.prototype.workbenchRequests.call(
        service as never,
        actor as never,
        undefined,
        { createdFrom: from, createdBefore: before },
      );
    expect(result.data.map((r) => r.id)).toEqual(['start', 'end-day']);
    expect(list).toHaveBeenCalledWith(
      'viewer',
      ['allowed'],
      undefined,
      range.createdAt,
    );
  });

  it('retains the old unfiltered service call and undated legacy rows', async () => {
    const list = vi.fn().mockResolvedValue([]);
    const service = {
      repository: { workbenchRequests: list },
      hr: {
        leaveSubstituteRequests: vi.fn().mockResolvedValue([{ id: 'legacy' }]),
      },
    };
    const result =
      await CustomerAffairsService.prototype.workbenchRequests.call(
        service as never,
        { userId: 'viewer', branchIds: ['allowed'], permissions: [] } as never,
      );
    expect(result.data.map((r) => r.id)).toEqual(['legacy']);
    expect(list).toHaveBeenCalledWith('viewer', ['allowed']);
  });

  it('passes additive bounds and archive selection without changing old controller calls', () => {
    const list = vi.fn();
    const controller = new CustomerAffairsController({
      workbenchRequests: list,
    } as never);
    const req = { actor: { userId: 'viewer' } };
    controller.workbenchRequests(req as never);
    expect(list).toHaveBeenLastCalledWith(req.actor);
    controller.workbenchRequests(req as never, 'mine', from, before);
    expect(list).toHaveBeenLastCalledWith(
      req.actor,
      { removed: true },
      { createdFrom: from, createdBefore: before },
    );
  });
});
