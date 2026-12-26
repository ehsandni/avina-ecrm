import { canonicalTestTree } from '@/i18n/test-tree';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import type * as ReactModule from 'react';
import { DatePicker } from '@/components/ui/date-picker';
import { SearchCombobox } from '@/components/ui/search-combobox';
import {
  ExistingPacksBrowser,
  SavedPackHotelPrices,
} from './existing-packs-browser';
import { CombinedHotelRateEditor } from './combined-hotel-rate-editor';
import { savedPack } from './existing-packs.fixture';

const harness = vi.hoisted(() => ({
  states: [] as unknown[],
  refs: [] as { current: unknown }[],
  dependencies: [] as (readonly unknown[] | undefined)[],
  cleanups: [] as (() => void)[],
  queued: [] as (() => void)[],
  stateIndex: 0,
  refIndex: 0,
  effectIndex: 0,
  request: vi.fn(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useId: () => 'existing-packs-test',
  useCallback: (callback: unknown) => callback,
  useState: (initial: unknown) => {
    const index = harness.stateIndex++;
    if (!(index in harness.states))
      harness.states[index] =
        typeof initial === 'function' ? initial() : initial;
    return [
      harness.states[index],
      (value: unknown) => {
        harness.states[index] =
          typeof value === 'function' ? value(harness.states[index]) : value;
      },
    ];
  },
  useRef: (initial: unknown) => {
    const index = harness.refIndex++;
    return harness.refs[index] ?? (harness.refs[index] = { current: initial });
  },
  useEffect: (callback: () => unknown, dependencies: readonly unknown[]) => {
    const index = harness.effectIndex++;
    const previous = harness.dependencies[index];
    if (
      previous &&
      previous.length === dependencies.length &&
      previous.every((value, i) => Object.is(value, dependencies[i]))
    )
      return;
    harness.dependencies[index] = dependencies;
    harness.queued.push(() => {
      harness.cleanups[index]?.();
      const cleanup = callback();
      harness.cleanups[index] =
        typeof cleanup === 'function' ? (cleanup as () => void) : () => {};
    });
  },
}));
vi.mock('./controls', () => ({ rateRequest: harness.request }));

let includeCombined = false;
const callbacks = { onSaved: vi.fn(), onLockChange: vi.fn() };
function render() {
  harness.stateIndex = 0;
  harness.refIndex = 0;
  harness.effectIndex = 0;
  const tree = ExistingPacksBrowser({
    branchId: 'branch-1',
    revision: 0,
    includeCombined,
    canWrite: true,
    ...callbacks,
  });
  harness.queued.splice(0).forEach((effect) => effect());
  return tree;
}
function nodes(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  tree = canonicalTestTree(tree);
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const node = tree as ReactElement<Record<string, unknown>>;
  return [node, ...nodes(node.props.children as ReactNode)];
}
function choose(label: string, value: string) {
  const node = nodes(render()).find(
    (item) => item.type === SearchCombobox && item.props.label === label,
  )!;
  (node.props.onValueChange as (id: string) => void)(value);
  render();
}
function prices() {
  return nodes(render()).find((item) => item.type === SavedPackHotelPrices);
}
function button(label: string) {
  return nodes(render()).find(
    (item) => item.type === 'button' && item.props.children === label,
  )!;
}
async function open() {
  render();
  await vi.waitFor(() =>
    expect(harness.request).toHaveBeenCalledWith(
      expect.stringContaining('/packs?'),
    ),
  );
  await vi.waitFor(() => expect(harness.states[5]).toBe(false));
  choose('شهر پکیج‌های موجود', 'city-1');
  choose('تاریخ پکیج‌های شهر', 'pack-1');
  await vi.waitFor(() =>
    expect(prices()?.props.pack).toMatchObject({ id: 'pack-1' }),
  );
}
afterEach(() => vi.useRealTimers());
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-01T12:00:00Z'));
  includeCombined = false;
  harness.cleanups.forEach((cleanup) => cleanup());
  harness.states = [];
  harness.refs = [];
  harness.dependencies = [];
  harness.cleanups = [];
  harness.queued = [];
  harness.request.mockReset();
  callbacks.onSaved.mockClear();
  callbacks.onLockChange.mockClear();
  harness.request.mockImplementation(async (path: string) =>
    path.startsWith('/packs?')
      ? {
          data: [
            { ...savedPack(), hotelCount: 2 },
            { ...savedPack(), id: 'pack-2', hotelCount: 2 },
          ],
          total: 2,
        }
      : savedPack(),
  );
});

it('finds a combined package by its second destination and archives it from the shared selector', async () => {
  includeCombined = true;
  const regular = { ...savedPack(), hotelCount: 2 };
  const combined = {
    id: 'combined-1',
    branchId: 'branch-1',
    firstCityId: 'city-1',
    firstCityName: 'First',
    secondCityId: 'city-2',
    secondCityName: 'Second',
    checkIn: regular.checkIn,
    checkOut: regular.checkOut,
    currencyCode: 'EUR',
    version: 3,
  };
  harness.request.mockImplementation(async (path: string) => {
    if (path.startsWith('/packs?')) return { data: [regular], total: 1 };
    if (path.startsWith('/combined-packs?'))
      return { data: [combined], hasMore: false };
    if (path === '/combined-packs/combined-1/archive')
      return { id: combined.id };
    throw new Error(path);
  });
  render();
  await vi.waitFor(() => {
    const city = nodes(render()).find(
      (item) =>
        item.type === SearchCombobox &&
        item.props.label === 'شهر پکیج‌های موجود',
    );
    expect(city?.props.options).toContainEqual({
      value: 'city-2',
      label: 'Second',
    });
  });
  choose('شهر پکیج‌های موجود', 'city-2');
  const selector = nodes(render()).find(
    (item) =>
      item.type === SearchCombobox && item.props.label === 'تاریخ پکیج‌های شهر',
  );
  expect(selector?.props.options).toEqual([
    { value: combined.id, label: expect.stringContaining('ترکیبی') },
  ]);
  choose('تاریخ پکیج‌های شهر', combined.id);
  expect(
    nodes(render()).find((item) => item.type === CombinedHotelRateEditor)?.props
      .existingPackId,
  ).toBe(combined.id);
  const trash = nodes(render()).find(
    (item) => item.props['aria-label'] === 'حذف پکیج',
  );
  expect(trash?.props.disabled).toBe(false);
  (trash?.props.onClick as () => void)();
  (button('حذف پکیج').props.onClick as () => void)();
  await vi.waitFor(() => expect(callbacks.onSaved).toHaveBeenCalledOnce());
  expect(harness.request).toHaveBeenCalledWith(
    '/combined-packs/combined-1/archive',
    {
      method: 'POST',
      body: JSON.stringify({ expectedVersion: 3 }),
    },
  );
  expect(
    nodes(render()).some((item) => item.type === CombinedHotelRateEditor),
  ).toBe(false);
});

it('guards unsaved city/date navigation, preserves the draft and supports explicit discard', async () => {
  await open();
  const pack = savedPack();
  pack.rows[1]!.base = '99.99';
  (prices()!.props.onChange as (value: typeof pack) => void)(pack);
  expect(callbacks.onLockChange).toHaveBeenLastCalledWith(true);
  choose('تاریخ پکیج‌های شهر', 'pack-2');
  expect(prices()?.props.pack).toMatchObject({
    id: 'pack-1',
    rows: [{}, { base: '99.99' }],
  });
  (button('کنارگذاشتن تغییرات ذخیره‌نشده').props.onClick as () => void)();
  expect(prices()?.props.pack).toMatchObject({
    rows: [{}, { base: '20.1234' }],
  });
  expect(callbacks.onLockChange).toHaveBeenLastCalledWith(false);
});

it('ignores an old detail response after selecting a different date pack', async () => {
  let resolveOld!: (value: ReturnType<typeof savedPack>) => void;
  let resolveNew!: (value: ReturnType<typeof savedPack>) => void;
  harness.request.mockImplementation((path: string) => {
    if (path.startsWith('/packs?'))
      return Promise.resolve({
        data: [
          { ...savedPack(), hotelCount: 2 },
          { ...savedPack(), id: 'pack-2', hotelCount: 2 },
        ],
        total: 2,
      });
    return new Promise((resolve) => {
      if (path.endsWith('pack-1')) resolveOld = resolve;
      else resolveNew = resolve;
    });
  });
  render();
  await vi.waitFor(() => expect(harness.states[5]).toBe(false));
  choose('شهر پکیج‌های موجود', 'city-1');
  choose('تاریخ پکیج‌های شهر', 'pack-1');
  await vi.waitFor(() => expect(resolveOld).toBeTypeOf('function'));
  choose('تاریخ پکیج‌های شهر', 'pack-2');
  await vi.waitFor(() => expect(resolveNew).toBeTypeOf('function'));
  resolveNew({ ...savedPack(), id: 'pack-2' });
  await vi.waitFor(() =>
    expect(prices()?.props.pack).toMatchObject({ id: 'pack-2' }),
  );
  resolveOld(savedPack());
  await Promise.resolve();
  await Promise.resolve();
  expect(prices()?.props.pack).toMatchObject({ id: 'pack-2' });
});

it('retains an offline draft and retries the same whole-pack operation key before accepting a new version', async () => {
  await open();
  const pack = savedPack();
  pack.rows[1]!.base = '55.55';
  (prices()!.props.onChange as (value: typeof pack) => void)(pack);
  harness.request.mockRejectedValueOnce(new Error('offline'));
  (button('ثبت تغییرات قیمت · نسخهٔ جدید').props.onClick as () => void)();
  await vi.waitFor(() =>
    expect(button('ثبت تغییرات قیمت · نسخهٔ جدید').props.disabled).toBe(false),
  );
  expect(prices()?.props.pack).toMatchObject({ version: 3 });
  expect(callbacks.onSaved).not.toHaveBeenCalled();
  const first = harness.request.mock.calls.at(-1)?.[1];
  harness.request.mockResolvedValueOnce({ id: 'pack-1', version: 4 });
  (button('ثبت تغییرات قیمت · نسخهٔ جدید').props.onClick as () => void)();
  await vi.waitFor(() => expect(callbacks.onSaved).toHaveBeenCalledTimes(1));
  expect(harness.request.mock.calls.at(-1)?.[1]).toEqual(first);
  expect(JSON.parse(first.body).rows).toHaveLength(2);
  expect(prices()?.props.pack).toMatchObject({
    version: 4,
    rows: [{}, { base: '55.55' }],
  });
  expect(callbacks.onLockChange).toHaveBeenLastCalledWith(false);
});

it('deletes the opened package only after confirmation using its version', async () => {
  await open();
  const expectedVersion = (prices()!.props.pack as { version: number }).version;
  const trash = nodes(render()).find(
    (n) => n.props['aria-label'] === 'حذف پکیج',
  )!;
  expect(trash.props.disabled).toBe(false);
  (trash.props.onClick as () => void)();
  expect(harness.request).not.toHaveBeenCalledWith(
    expect.stringContaining('/archive'),
    expect.anything(),
  );
  await (button('حذف پکیج').props.onClick as () => Promise<void>)();
  await vi.waitFor(() =>
    expect(harness.request).toHaveBeenCalledWith('/packs/pack-1/archive', {
      method: 'POST',
      body: JSON.stringify({ expectedVersion }),
    }),
  );
  await vi.waitFor(() => expect(prices()).toBeUndefined());
});

it('keeps archive dates ordered in the shared calendar and clears both on return', async () => {
  await open();
  const pickers = () =>
    nodes(render()).filter((item) => item.type === DatePicker);
  const change = (index: number, date: string) =>
    (pickers()[index]!.props.onChange as (value: string) => void)(date);
  expect(pickers()).toHaveLength(0);
  (button('بایگانی بسته‌ها').props.onClick as () => void)();
  expect(pickers()).toHaveLength(2);
  change(0, '2026-07-12');
  expect(pickers()[1]?.props.minimumDate).toBe('2026-07-12');
  change(1, '2026-07-20');
  change(0, '2026-07-15');
  expect(pickers()[1]?.props.value).toBe('2026-07-20');
  change(0, '2026-07-25');
  expect(pickers()[1]?.props.value).toBe('');
  change(1, '2026-07-28');
  (button('پکیج‌های موجود').props.onClick as () => void)();
  expect(pickers()).toHaveLength(0);
  (button('بایگانی بسته‌ها').props.onClick as () => void)();
  expect(pickers().map((item) => item.props.value)).toEqual(['', '']);
  expect(callbacks.onSaved).not.toHaveBeenCalled();
});
