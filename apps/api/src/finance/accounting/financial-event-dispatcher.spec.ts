import { expect, it, vi } from 'vitest';
import { FinancialEventDispatcher } from './financial-event-dispatcher';

const night = new Date('2026-12-17T20:00:00Z');
const day = 86_400_000;

function harness() {
  const worker = new FinancialEventDispatcher(
    {} as never,
    {} as never,
    {} as never,
  );
  const clock = vi
    .spyOn(worker, 'postingWindow')
    .mockImplementation(async () => {
      const through = new Date(
        +night + Math.floor((Date.now() - +night) / day) * day,
      );
      return { through, remainingMs: +through + day - Date.now() };
    });
  const daily = vi.spyOn(worker, 'tickDaily').mockResolvedValue(undefined);
  const legacy = vi.spyOn(worker, 'tick').mockResolvedValue(undefined);
  return { worker, clock, daily, legacy };
}

it('recovers once and sleeps until 23:30 Tehran every night with no interval', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(+night - 90_000);
  const { worker, clock, daily, legacy } = harness();
  try {
    worker.onModuleInit();
    worker.onModuleInit();
    await vi.advanceTimersByTimeAsync(89_999);
    expect(clock).toHaveBeenCalledTimes(1);
    expect(daily).toHaveBeenCalledExactlyOnceWith(
      undefined,
      new Date(+night - day),
    );
    expect(legacy).toHaveBeenCalledExactlyOnceWith({
      through: new Date(+night - day),
    });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(daily).toHaveBeenLastCalledWith(undefined, night);
    expect(legacy).toHaveBeenLastCalledWith({ through: night });
    await vi.advanceTimersByTimeAsync(day);
    expect(daily).toHaveBeenCalledTimes(3);
    expect(legacy).toHaveBeenCalledTimes(3);
    worker.onModuleDestroy();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(day);
    expect(clock).toHaveBeenCalledTimes(3);
  } finally {
    worker.onModuleDestroy();
    vi.useRealTimers();
  }
});

it('serializes a slow startup that overlaps the next cutoff and never rearms after shutdown', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(+night - 1000);
  const { worker, daily, legacy } = harness();
  try {
    daily.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(resolve, 2000)),
    );
    worker.onModuleInit();
    await vi.advanceTimersByTimeAsync(1500);
    expect(daily).toHaveBeenCalledTimes(1);
    expect(legacy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(501);
    expect(daily).toHaveBeenCalledTimes(2);
    expect(daily).toHaveBeenLastCalledWith(undefined, night);
    expect(legacy).toHaveBeenCalledTimes(2);
    daily.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(resolve, 2000)),
    );
    await vi.advanceTimersByTimeAsync(day);
    worker.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(day);
    expect(vi.getTimerCount()).toBe(0);
    expect(daily).toHaveBeenCalledTimes(3);
    expect(legacy).toHaveBeenCalledTimes(2);
  } finally {
    worker.onModuleDestroy();
    vi.useRealTimers();
  }
});

it('backs off after database failure and returns to a single nightly wakeup on recovery', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(night);
  const { worker, clock, daily, legacy } = harness();
  try {
    clock.mockRejectedValueOnce(new Error('offline'));
    daily.mockRejectedValueOnce(new Error('queue unavailable'));
    worker.onModuleInit();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(daily).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(daily).toHaveBeenCalledTimes(1);
    expect(legacy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(daily).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(day - 180_001);
    expect(clock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(daily).toHaveBeenCalledTimes(3);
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
