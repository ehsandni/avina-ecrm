import { beforeEach, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import type * as ReactModule from 'react';
import { canonicalTestTree } from '@/i18n/test-tree';
import { Input } from '@/components/ui/form-controls';
import type { HotelCoefficientDefaultV1 } from '@nora/contracts';
import type { Combination } from './manual-coefficients';
import type * as Controls from './controls';
import { Choice, rateRequest } from './controls';
import {
  HotelCoefficients,
  savedCombinations,
  ScopedCoefficientEditor,
  ManualHotelSelector,
  ManualHotelPanel,
  type ManualHotelRow,
} from './manual-hotel-panel';

vi.mock('./controls', async (original) => ({
  ...(await original<typeof Controls>()),
  rateRequest: vi.fn(),
}));

const hooks = vi.hoisted(() => ({
  states: [] as unknown[],
  events: [] as (() => void)[],
  effects: [] as (readonly unknown[])[],
  queued: [] as (() => void)[],
  stateIndex: 0,
  eventIndex: 0,
  effectIndex: 0,
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState: (initial: unknown) => {
    const i = hooks.stateIndex++;
    if (!(i in hooks.states))
      hooks.states[i] = typeof initial === 'function' ? initial() : initial;
    return [
      hooks.states[i],
      (next: unknown) => {
        hooks.states[i] =
          typeof next === 'function' ? next(hooks.states[i]) : next;
      },
    ];
  },
  useEffectEvent: (callback: () => void) => {
    const i = hooks.eventIndex++;
    hooks.events[i] = callback;
    return () => hooks.events[i]!();
  },
  useEffect: (callback: () => void, deps: readonly unknown[]) => {
    const i = hooks.effectIndex++;
    if (hooks.effects[i]?.every((v, j) => Object.is(v, deps[j]))) return;
    hooks.effects[i] = deps;
    hooks.queued.push(callback);
  },
}));
let row: ManualHotelRow;
let packageTotalMode: boolean | null;
let checkIn: string, checkOut: string;
const valid = vi.fn();
let defaults: HotelCoefficientDefaultV1[] = [];
let onCopy:
  ((roomTypeId: string, rows: Combination[]) => Promise<void>) | undefined;
function render() {
  hooks.stateIndex = hooks.eventIndex = hooks.effectIndex = 0;
  const tree = HotelCoefficients({
    defaults,
    ...(onCopy ? { onCopy } : {}),
    row,
    totalMode: packageTotalMode,
    checkIn,
    checkOut,
    onValidityChange: valid,
    onChange: (patch) => {
      row = { ...row, ...patch };
    },
  });
  hooks.queued.splice(0).forEach((effect) => effect());
  return tree;
}
function nodes(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  tree = canonicalTestTree(tree);
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const node = tree as ReactElement<Record<string, unknown>>;
  return [node, ...nodes(node.props.children as ReactNode)];
}
function input(label: string, value: string, index = 0) {
  const node = nodes(render()).filter(
    (n) =>
      (n.type === 'input' || n.type === Input) &&
      n.props['aria-label'] === label,
  )[index]!;
  (node.props.onChange as (e: unknown) => void)({ target: { value } });
}
function choose(label: string, value: string, index = 0) {
  const node = nodes(render()).filter(
    (n) => n.type === Choice && n.props.label === label,
  )[index]!;
  (node.props.onChange as (v: string) => void)(value);
}

const prices = () =>
  row.roomRates.map((r) =>
    r.occupancyRates!.map((rate) => [rate.amount, rate.saleAmount]),
  );
function selectRoom(name: string, checked = true) {
  const node = nodes(render()).find(
    (n) =>
      n.type === 'input' && n.props['aria-label'] === `انتخاب نوع اتاق ${name}`,
  )!;
  (node.props.onChange as (event: unknown) => void)({ target: { checked } });
}
it('copies coefficients including zero, reloads in a new package and permits independent edits', async () => {
  const saved = vi.fn().mockResolvedValue(undefined);
  onCopy = saved;
  input('ضریب ترکیب اتاق', '1.2');
  const button = nodes(render()).find(
    (n) =>
      n.type === 'button' &&
      n.props.title === 'ذخیرهٔ ضرایب این هتل و نوع اتاق برای پکیج‌های بعدی',
  )!;
  (button.props.onClick as () => void)();
  await Promise.resolve();
  await Promise.resolve();
  expect(saved).toHaveBeenCalledOnce();
  const [roomTypeId, combinations] = saved.mock.calls[0]!;
  expect(roomTypeId).toBe('land');
  expect(combinations[0].coefficient).toBe('1.2');
  expect(
    combinations.find((c: { label: string }) => c.label === 'کودک با تخت')
      .coefficient,
  ).toBe('0');
  expect(combinations[0]).not.toHaveProperty('base');
  expect(nodes(render()).some((n) => n.props.role === 'status')).toBe(true);
  defaults = [{ roomTypeId, version: 1, combinations }];
  hooks.states = [];
  hooks.effects = [];
  row.roomRates = [];
  expect(
    nodes(render()).find(
      (n) => n.type === 'input' && n.props['aria-label'] === 'ضریب ترکیب اتاق',
    )?.props.value,
  ).toBe('1.2');
  input('ضریب ترکیب اتاق', '1.4');
  expect(defaults[0]!.combinations[0]!.coefficient).toBe('1.2');
  selectRoom('Sea');
  expect(
    nodes(render()).filter(
      (n) => n.type === 'input' && n.props['aria-label'] === 'ضریب ترکیب اتاق',
    )[3]?.props.value,
  ).toBe('2');
});

it('loads scoped defaults before editing and posts only coefficients with their current version', async () => {
  const saved = [
    {
      roomTypeId: 'land',
      version: 3,
      combinations: [
        { label: 'دو تخته', adults: 2, childAges: [], coefficient: '1.2' },
      ],
    },
  ];
  vi.mocked(rateRequest)
    .mockResolvedValueOnce({ data: saved })
    .mockResolvedValueOnce({ ...saved[0], version: 4 });
  function scoped() {
    hooks.stateIndex = hooks.eventIndex = hooks.effectIndex = 0;
    const tree = ScopedCoefficientEditor({
      branchId: 'branch',
      row,
      checkIn,
      checkOut,
      onChange: vi.fn(),
      onValidityChange: valid,
    });
    hooks.queued.splice(0).forEach((effect) => effect());
    return tree;
  }
  expect(nodes(scoped()).some((n) => n.props.role === 'status')).toBe(true);
  await Promise.resolve();
  await Promise.resolve();
  const editor = scoped();
  expect(editor.type).toBe(HotelCoefficients);
  expect(editor.props.defaults).toEqual(saved);
  await editor.props.onCopy!('land', [
    { ...saved[0]!.combinations[0]!, id: 'local' },
  ]);
  expect(rateRequest).toHaveBeenLastCalledWith(
    '/coefficient-defaults',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        branchId: 'branch',
        hotelId: 'hotel',
        roomTypeId: 'land',
        expectedVersion: 3,
        combinations: saved[0]!.combinations,
      }),
    }),
  );
  expect(scoped().props.defaults?.[0]?.version).toBe(4);
});

it('shows copy failure and permits a retry', async () => {
  const saved = vi
    .fn()
    .mockRejectedValueOnce(Error('ذخیره نشد'))
    .mockResolvedValue(undefined);
  onCopy = saved;
  const click = () =>
    (
      nodes(render()).find(
        (n) =>
          n.type === 'button' &&
          n.props.title ===
            'ذخیرهٔ ضرایب این هتل و نوع اتاق برای پکیج‌های بعدی',
      )!.props.onClick as () => void
    )();
  click();
  await Promise.resolve();
  await Promise.resolve();
  expect(
    nodes(render()).some(
      (n) => n.props.role === 'alert' && n.props.children === 'ذخیره نشد',
    ),
  ).toBe(true);
  click();
  await Promise.resolve();
  await Promise.resolve();
  expect(saved).toHaveBeenCalledTimes(2);
});

beforeEach(() => {
  defaults = [];
  onCopy = undefined;
  hooks.states = [];
  hooks.events = [];
  hooks.effects = [];
  hooks.queued = [];
  valid.mockClear();
  packageTotalMode = false;
  checkIn = '2026-10-01';
  checkOut = '2026-11-01';
  row = {
    hotel: {
      id: 'hotel',
      name: 'Synthetic',
      roomTypes: [
        { id: 'land', name: 'Land' },
        { id: 'sea', name: 'Sea' },
      ],
    },
    selected: true,
    broker: null,
    base: '1',
    currency: 'EUR',
    inCityList: true,
    roomRates: [],
  };
});
it('saves direct total prices per room and restores the total editor on reopening', () => {
  packageTotalMode = true;
  expect(nodes(render()).some((n) => n.props['aria-label'] === 'توتال')).toBe(
    false,
  );
  input('DBL Land', '100');
  input('SNG Land', '150');
  input('EXT ADL Land', '70');
  input('CHD WB Land', '50');
  input('CHD NB Land', '0');
  selectRoom('Sea');
  input('DBL Sea', '200');
  expect(
    row.roomRates.map((room) =>
      room.occupancyRates!.map((rate) => rate.amount),
    ),
  ).toEqual([['100', '150', '70', '50', '0'], ['200']]);
  expect(
    row.roomRates[0]!.occupancyRates!.every(
      (rate) =>
        rate.exactStay &&
        rate.amountBasis === 'PERSON_STAY' &&
        !rate.manualPricing,
    ),
  ).toBe(true);
  hooks.states = [];
  packageTotalMode = null;
  const reopened = nodes(render());
  expect(
    reopened.find((n) => n.props['aria-label'] === 'DBL Sea')?.props.value,
  ).toBe('200');
  expect(reopened.some((n) => n.props['aria-label'] === 'قیمت پایه Land')).toBe(
    false,
  );
});
it('selects only the first room by default even when lookup initializes all empty room rows', () => {
  row.roomRates = row.hotel.roomTypes!.map((room) => ({
    roomTypeId: room.id,
    roomTypeName: room.name,
    factor: '1',
    maxAdults: '2',
    maxChildren2To6: '0',
    maxChildren6To12: '0',
    maxInfants: '0',
  }));
  input('قیمت پایه Land', '100');
  expect(row.roomRates.map((room) => room.roomTypeId)).toEqual(['land']);
  selectRoom('Sea');
  expect(valid).toHaveBeenLastCalledWith(false);
  input('قیمت پایه Sea', '200');
  expect(valid).toHaveBeenLastCalledWith(true);
  selectRoom('Land', false);
  expect(row.roomRates.map((room) => room.roomTypeId)).toEqual(['sea']);
  selectRoom('Land');
  expect(prices()).toEqual([
    [
      ['200.00', '200.00'],
      ['150.00', '150.00'],
      ['0.00', '0.00'],
    ],
    [
      ['400.00', '400.00'],
      ['300.00', '300.00'],
      ['0.00', '0.00'],
    ],
  ]);
});
it('keeps saved room choices after reopening instead of reverting to the first room', () => {
  selectRoom('Sea');
  input('قیمت پایه Sea', '200');
  selectRoom('Land', false);
  hooks.states = [];
  hooks.effects = [];
  const tree = nodes(render());
  expect(
    tree.find((n) => n.props['aria-label'] === 'انتخاب نوع اتاق Sea')?.props
      .checked,
  ).toBe(true);
  expect(
    tree.find((n) => n.props['aria-label'] === 'انتخاب نوع اتاق Land')?.props
      .checked,
  ).toBe(false);
  expect(row.roomRates.map((room) => room.roomTypeId)).toEqual(['sea']);
});
it('searches hotels without losing selected rows and supports checkbox removal', () => {
  const choose = vi.fn();
  const remove = vi.fn();
  const rows = [
    row,
    {
      ...row,
      selected: false,
      hotel: { ...row.hotel, id: 'other', name: 'Other hotel' },
    },
  ];
  function selector() {
    hooks.stateIndex = 0;
    return nodes(
      ManualHotelSelector({
        rows,
        hotelId: '',
        onChoose: choose,
        onRemove: remove,
      }),
    );
  }
  let tree = selector();
  const checks = tree.filter(
    (n) => n.type === 'input' && n.props.type === 'checkbox',
  );
  (checks[1]!.props.onChange as (event: unknown) => void)({
    target: { checked: true },
  });
  expect(choose).toHaveBeenCalledWith('other');
  (checks[0]!.props.onChange as (event: unknown) => void)({
    target: { checked: false },
  });
  expect(remove).toHaveBeenCalledWith('hotel');
  (
    tree.find((n) => n.props['aria-label'] === 'جست‌وجوی هتل‌های شهر')!.props
      .onChange as (event: unknown) => void
  )({ target: { value: 'other' } });
  tree = selector();
  expect(
    tree.filter((n) => n.type === 'input' && n.props.type === 'checkbox'),
  ).toHaveLength(1);
  expect(
    tree.some((n) => n.type === 'bdi' && n.props.children === 'SYNTHETIC'),
  ).toBe(true);
});
it('marks duplicate composition or invalid child range unsavable instead of keeping stale prices', () => {
  input('قیمت پایه Land', '100');
  input('ضریب ترکیب اتاق', '1.5', 1);
  choose('تعداد بزرگسال ترکیب', '2', 1);
  expect(valid).toHaveBeenLastCalledWith(false);
  expect(row.roomRates).toHaveLength(0);
  choose('تعداد بزرگسال ترکیب', '1', 1);
  input('ضریب ترکیب اتاق', '2.5', 2);
  expect(valid).toHaveBeenLastCalledWith(true);
  choose('رده سنی کودک', '6-6');
  expect(valid).toHaveBeenLastCalledWith(false);
  expect(row.roomRates).toHaveLength(0);
});
it('retains local inputs and synchronizes new dates and currency with valid metadata', async () => {
  input('قیمت پایه Land', '100');
  checkIn = '2026-11-01';
  checkOut = '2026-12-01';
  render();
  await Promise.resolve();
  expect(row.roomRates[0]?.occupancyRates?.[0]?.startsOn).toBe(checkIn);
  choose('ارز نرخ هتل', 'IRR');
  render();
  await Promise.resolve();
  expect(row.roomRates[0]?.occupancyRates?.[0]).toMatchObject({
    amount: '200',
    saleAmount: '200',
    currencyCode: 'IRR',
  });
  input('قیمت پایه Land', '');
  expect(valid).toHaveBeenLastCalledWith(false);
  expect(row.roomRates).toHaveLength(0);
});
it('edits each room coefficient and child composition independently', () => {
  selectRoom('Sea');
  input('قیمت پایه Land', '100');
  input('قیمت پایه Sea', '200');
  input('ضریب ترکیب اتاق', '2.5', 2);
  choose('رده سنی کودک', '2-6');
  expect(prices()).toEqual([
    [
      ['200.00', '200.00'],
      ['150.00', '150.00'],
      ['250.00', '250.00'],
    ],
    [
      ['400.00', '400.00'],
      ['300.00', '300.00'],
      ['0.00', '0.00'],
    ],
  ]);
  expect(row.roomRates[0]!.occupancyRates![2]).toMatchObject({
    adults: 0,
    childAges: [{ min: 2, maxExclusive: 6 }],
  });
  expect(row.roomRates[1]!.occupancyRates).toHaveLength(3);
  input('ضریب ترکیب اتاق', '3', 3);
  expect(prices()[0]).toEqual([
    ['200.00', '200.00'],
    ['150.00', '150.00'],
    ['250.00', '250.00'],
  ]);
  expect(prices()[1]).toEqual([
    ['600.00', '600.00'],
    ['300.00', '300.00'],
    ['0.00', '0.00'],
  ]);
});

it('has no sale controls and preserves historical sale metadata when editing purchase bases', () => {
  input('قیمت پایه Land', '100');
  const rate = row.roomRates[0]!.occupancyRates![0]!;
  rate.manualPricing!.adjustment = { kind: 'SET', value: '235.20' };
  rate.saleAmount = '235.20';
  hooks.states = [];
  hooks.effects = [];
  render();
  input('قیمت پایه Land', '150');
  expect(prices()).toEqual([
    [
      ['300.00', '235.20'],
      ['225.00', '225.00'],
      ['0.00', '0.00'],
    ],
  ]);
  expect(
    nodes(render()).some((n) =>
      String(n.props['aria-label'] ?? '').includes('فروش'),
    ),
  ).toBe(false);
});

it('saves the optional extra bed as a priced three-adult occupancy and restores it', () => {
  input('قیمت پایه Land', '100');
  expect(row.roomRates[0]?.occupancyRates).toHaveLength(3);
  input('ضریب تخت اضافه', '2.5');
  expect(row.roomRates[0]).toMatchObject({
    maxAdults: '3',
    occupancyRates: expect.arrayContaining([
      expect.objectContaining({
        adults: 3,
        childAges: [],
        composition: 'تخت اضافه',
        amount: '250.00',
        manualPricing: expect.objectContaining({ coefficient: '2.5' }),
      }),
    ]),
  });
  hooks.states = [];
  hooks.effects = [];
  render();
  input('قیمت پایه Land', '200');
  expect(
    row.roomRates[0]?.occupancyRates?.find((rate) => rate.adults === 3)?.amount,
  ).toBe('500.00');
  input('ضریب تخت اضافه', '');
  expect(row.roomRates[0]?.occupancyRates).toHaveLength(3);
});

it('restores different coefficients per room and keeps both after save/reopen', () => {
  selectRoom('Sea');
  input('قیمت پایه Land', '100');
  input('قیمت پایه Sea', '200');
  input('ضریب ترکیب اتاق', '3', 3);
  const saved = structuredClone(row.roomRates);
  hooks.states = [];
  hooks.effects = [];
  render();
  input('قیمت پایه Land', '150');
  expect(prices()).toEqual([
    [
      ['300.00', '300.00'],
      ['225.00', '225.00'],
      ['0.00', '0.00'],
    ],
    [
      ['600.00', '600.00'],
      ['300.00', '300.00'],
      ['0.00', '0.00'],
    ],
  ]);
  expect(row.roomRates[1]!.occupancyRates).toEqual(saved[1]!.occupancyRates);
  expect(row.roomRates[1]!.occupancyRates![0]!.manualPricing!.coefficient).toBe(
    '3',
  );
});
it('adds and removes compositions only in the associated room, including newly linked room types', () => {
  selectRoom('Sea');
  input('قیمت پایه Land', '100');
  input('قیمت پایه Sea', '200');
  const click = (roomId: string, text: string) => {
    const section = nodes(render()).find(
      (n) => n.props['data-room-type'] === roomId,
    )!;
    const button = nodes(section).find(
      (n) => n.type === 'button' && n.props.children === text,
    )!;
    (button.props.onClick as () => void)();
  };
  click('land', 'افزودن ردیف');
  expect(
    nodes(render()).filter(
      (n) => n.type === 'input' && n.props['aria-label'] === 'ضریب ترکیب اتاق',
    ),
  ).toHaveLength(7);
  click('land', 'حذف ردیف');
  expect(prices()).toEqual([
    [
      ['150.00', '150.00'],
      ['0.00', '0.00'],
    ],
    [
      ['400.00', '400.00'],
      ['300.00', '300.00'],
      ['0.00', '0.00'],
    ],
  ]);
  expect(row.roomRates.map((r) => r.roomTypeId)).toEqual(['land', 'sea']);
  row = {
    ...row,
    hotel: {
      ...row.hotel,
      roomTypes: [...row.hotel.roomTypes!, { id: 'suite', name: 'Suite' }],
    },
  };
  selectRoom('Suite');
  input('قیمت پایه Suite', '300');
  expect(
    row.roomRates.find((r) => r.roomTypeId === 'suite')!.occupancyRates![0]!
      .amount,
  ).toBe('600.00');
  expect(
    row.roomRates.find((r) => r.roomTypeId === 'sea')!.occupancyRates![0]!
      .amount,
  ).toBe('400.00');
});

it('sends one package pricing mode to all selected hotels, including newly selected hotels', () => {
  const panel = ManualHotelPanel({
    rows: [
      row,
      { ...row, hotel: { ...row.hotel, id: 'second', name: 'Second' } },
    ],
    hotelId: row.hotel.id,
    totalMode: true,
    checkIn,
    checkOut,
    onChoose: vi.fn(),
    onChange: vi.fn(),
    onValidityChange: vi.fn(),
  });
  const editors = nodes(panel).filter((node) =>
    Object.is(node.type, HotelCoefficients),
  );
  expect(editors.map((editor) => editor.props.totalMode)).toEqual([true, true]);
});

it('uses copied room coefficients without per-person multiplication and keeps the saved template unchanged', () => {
  const defaults: HotelCoefficientDefaultV1[] = [
    {
      roomTypeId: 'land',
      version: 1,
      combinations: [
        {
          label: 'دو تخته',
          adults: 2,
          childAges: [],
          coefficient: '1',
          amountBasis: 'PERSON_NIGHT',
        },
        {
          label: 'تخت اضافه',
          adults: 3,
          childAges: [],
          coefficient: '2.7',
          amountBasis: 'PERSON_NIGHT',
        },
      ],
    },
  ];
  const restored = savedCombinations('land', defaults);
  expect(restored.map((r) => r.coefficient)).toEqual(['2', '2.7']);
  expect(restored.every((r) => !r.amountBasis && !r.perPersonDouble)).toBe(
    true,
  );
  expect(defaults[0]!.combinations[0]!.coefficient).toBe('1');
});
