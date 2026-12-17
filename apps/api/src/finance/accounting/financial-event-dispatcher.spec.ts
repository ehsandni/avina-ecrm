import { expect, it, vi } from 'vitest';
import { FinancialEventDispatcher } from './financial-event-dispatcher';

it('resumes due work once on startup, polls every 30 seconds and stops on shutdown', async () => {
  vi.useFakeTimers();
  const worker = new FinancialEventDispatcher(
    {} as never,
    {} as never,
    {} as never,
  );
  const daily = vi.spyOn(worker, 'tickDaily').mockResolvedValue(undefined);
  const legacy = vi.spyOn(worker, 'tick').mockResolvedValue(undefined);
  try {
    worker.onModuleInit();
    worker.onModuleInit();
    expect(daily).toHaveBeenCalledTimes(1);
    expect(legacy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30000);
    expect(daily).toHaveBeenCalledTimes(2);
    expect(legacy).toHaveBeenCalledTimes(1);
    worker.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(30000);
    expect(daily).toHaveBeenCalledTimes(2);
    expect(legacy).toHaveBeenCalledTimes(1);
  } finally {
    worker.onModuleDestroy();
    vi.useRealTimers();
  }
});

it('limits a revoked operator failure to due effects of the same active policy version', async () => {
  const updateMany = vi.fn();
  const slot = {
    bookId: 'book',
    branchId: 'branch',
    actorId: 'owner',
    policyVersion: 3,
    category: 'FUNDS',
    date: '2026-12-17',
  };
  const client = {
    $queryRaw: vi.fn().mockResolvedValue([slot]),
    accountingPostingEffect: { updateMany },
  };
  const command = vi.fn();
  const worker = new FinancialEventDispatcher(
    { client } as never,
    { command } as never,
    { reminderPrincipal: async () => null } as never,
  );
  await worker.tickDaily();
  expect(command).not.toHaveBeenCalled();
  expect(updateMany).toHaveBeenCalledExactlyOnceWith({
    where: {
      bookId: slot.bookId,
      state: 'READY',
      category: slot.category,
      OR: [
        { nextDate: slot.date, nextDueAt: { lte: expect.any(Date) } },
        {
          nextDate: null,
          targetDate: slot.date,
          dueAt: { lte: expect.any(Date) },
        },
      ],
      book: {
        postingPolicy: { actorId: slot.actorId, enabled: true, version: 3 },
      },
    },
    data: expect.objectContaining({ state: 'BLOCKED' }),
  });
});
