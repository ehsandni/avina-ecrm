import { subscribeToToasts } from '@/components/ui/toast';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type * as React from 'react';
import { SalesPersonSearch } from './sales-person-search';

const fixture = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  list: vi.fn(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useEffect: (effect: () => void | (() => void)) => {
    fixture.effects.push(effect);
  },
}));
vi.mock('@/modules/customers/api/client', () => ({
  salesPeopleApi: { list: fixture.list },
}));
beforeEach(() => {
  vi.useFakeTimers();
  fixture.effects = [];
  fixture.list.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});
function mount(onEmpty = vi.fn()) {
  renderToStaticMarkup(
    <SalesPersonSearch
      purpose="customer"
      query="Synthetic Missing"
      onEmpty={onEmpty}
      selectedIds={[]}
      onSelect={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  const cleanups = fixture.effects.map((effect) => effect());
  const cleanup = () => {
    for (const dispose of cleanups) dispose?.();
  };
  return { onEmpty, cleanup };
}
it('notifies only after an authorized empty result and preserves the customer query scope', async () => {
  fixture.list.mockResolvedValue({ data: [], meta: { total: 0 } });
  const { onEmpty, cleanup } = mount();
  expect(onEmpty).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(250);
  expect(fixture.list).toHaveBeenCalledWith(
    expect.objectContaining({
      search: 'Synthetic Missing',
      role: 'customer',
      kind: 'person',
      status: 'active',
    }),
  );
  expect(onEmpty).toHaveBeenCalledOnce();
  cleanup();
});
it('does not turn denied or failed searches into a customer-not-found notification', async () => {
  const receive = vi.fn();
  const unsubscribe = subscribeToToasts(receive);
  fixture.list.mockRejectedValue(new Error('private service response'));
  const { onEmpty, cleanup } = mount();
  try {
    await vi.advanceTimersByTimeAsync(250);
    expect(onEmpty).not.toHaveBeenCalled();
    expect(receive).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        tone: 'error',
        key: 'sales.customer.search',
        title: 'جست‌وجوی مشتری انجام نشد',
      }),
    );
    expect(JSON.stringify(receive.mock.calls)).not.toContain('private');
  } finally {
    cleanup();
    unsubscribe();
  }
});
it('ignores a stale empty response after the search closes or the query changes', async () => {
  let resolve!: (value: unknown) => void;
  fixture.list.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const { onEmpty, cleanup } = mount();
  await vi.advanceTimersByTimeAsync(250);
  cleanup();
  resolve({ data: [], meta: { total: 0 } });
  await vi.advanceTimersByTimeAsync(0);
  expect(onEmpty).not.toHaveBeenCalled();
});

it('keeps stale failures silent when the user has left the search', async () => {
  const receive = vi.fn();
  const unsubscribe = subscribeToToasts(receive);
  let reject!: (reason: Error) => void;
  fixture.list.mockReturnValue(
    new Promise((_, fail) => {
      reject = fail;
    }),
  );
  const { onEmpty, cleanup } = mount();
  try {
    await vi.advanceTimersByTimeAsync(250);
    expect(fixture.list).toHaveBeenCalledOnce();
    cleanup();
    reject(new Error('private service response'));
    await vi.advanceTimersByTimeAsync(0);
    expect(onEmpty).not.toHaveBeenCalled();
    expect(receive).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});
