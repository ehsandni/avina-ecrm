import { beforeEach, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HotelPriceDifference } from './hotel-price-difference';
import type * as ReactModule from 'react';
import {
  hotelStayPriceKinds,
  type CombinedHotelPackageV1,
  type PackageTourHotelPurchaseBatchV1,
} from '@nora/contracts';
import { canonicalTestTree } from '@/i18n/test-tree';
import { salesHotelGrid } from '../model/tour-publication';
import {
  RegisteredCombinedHotelPrices,
  PriceTable,
} from './registered-combined-hotel-prices';
import { MatchingHotelPurchases } from './matching-hotel-purchases';
import type { PackageTourCostGridV1 } from '@nora/contracts';

const hooks = vi.hoisted(() => ({ states: [] as unknown[], index: 0 }));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState: (initial: unknown) => {
    const index = hooks.index++;
    if (!(index in hooks.states)) hooks.states[index] = initial;
    return [
      hooks.states[index],
      (next: unknown) => {
        hooks.states[index] = next;
      },
    ];
  },
}));

const batch: PackageTourHotelPurchaseBatchV1 = {
  id: 'pack',
  branchId: 'branch',
  version: 1,
  method: 'CHECK_IN',
  checkIn: '2030-01-01',
  checkOut: '2030-01-07',
  observedAt: '2030-01-01',
  rows: [],
  currencyCode: 'EUR',
  registeredHotelRates: {
    version: 1,
    rates: ['first', 'second'].flatMap((hotelGroupId) =>
      hotelStayPriceKinds
        .slice(0, hotelGroupId === 'first' ? 5 : 2)
        .map((kind) => ({
          id: hotelGroupId + kind,
          hotelGroupId,
          kind,
          currencyCode: 'EUR',
          total: '40.00',
          stays: ['A', 'B'].map((suffix) => ({
            cityId: suffix,
            hotelId: hotelGroupId + suffix,
            hotelName: hotelGroupId + ' hotel ' + suffix,
            roomTypeId: 'standard',
            roomTypeName: 'Standard',
            roomCode: kind,
            checkIn: '2030-01-01',
            checkOut: '2030-01-04',
          })),
        })),
    ),
  },
};

let value: CombinedHotelPackageV1[];
beforeEach(() => {
  hooks.states = [];
  value = [];
});

function nodes(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  tree = canonicalTestTree(tree);
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const node = tree as ReactElement<Record<string, unknown>>;
  return [node, ...nodes(node.props.children as ReactNode)];
}

function render(source = batch, buyRates: Record<string, string> = {}) {
  hooks.index = 0;
  return nodes(
    (source.registeredHotelRates?.independent
      ? RegisteredCombinedHotelPrices
      : PriceTable)({
      batch: source,
      buyRates,
      value,
      disabled: false,
      onChange: (next) => {
        value = next;
      },
    }),
  );
}

function change(label: string, value: string) {
  const target = render().find((node) => node.props['aria-label'] === label)!;
  (target.props.onChange as (event: unknown) => void)({ target: { value } });
}

function money(label: string, value: string) {
  const target = render().find((node) => node.props['aria-label'] === label)!;
  (target.props.onValueChange as (value: string) => void)(value);
}

function click(label: string) {
  const target = render().find((node) => node.props.children === label)!;
  expect(target.props.disabled).not.toBe(true);
  (target.props.onClick as () => void)();
}

it('shows each hotel pair once with its own bookable fare rows', () => {
  const tree = render();
  const tables = tree.filter((node) => node.type === 'table');
  expect(
    tables.map(
      (table) =>
        nodes(table).filter((node) => node.props.type === 'checkbox').length,
    ),
  ).toEqual([5, 2]);
  expect(
    tree
      .filter((node) => node.type === 'bdi')
      .map((node) => node.props.children),
  ).toContain('first hotel A + first hotel B');
  expect(
    tree
      .filter((node) => node.type === 'bdi')
      .map((node) => node.props.children),
  ).toContain('second hotel A + second hotel B');
});

it('applies pricing to the selected kind and retains edits across deselection', () => {
  const differences = () =>
    render()
      .filter((node) => node.type === HotelPriceDifference)
      .flatMap((node) =>
        [...renderToStaticMarkup(node).matchAll(/title="([^"]+)"/g)].map(
          (match) => match[1],
        ),
      );
  expect(differences()).toEqual(Array(7).fill('بدون تغییر'));
  change('انتخاب بر اساس ترکیب', 'CHD WB');
  expect(value.map((item) => item.id)).toEqual(['firstDBL', 'firstCHD WB']);
  money('مقدار تغییر قیمت', '10');
  click('اعمال روی ترکیب‌های منتخب');
  expect(value.map((item) => item.sales?.[0]?.amount)).toEqual([
    undefined,
    '44.00',
  ]);
  expect(differences()).toContain('+4 € (10%)');
  change('نوع تغییر قیمت', 'AMOUNT');
  change('جهت تغییر قیمت', 'decrease');
  money('مقدار تغییر قیمت', '5');
  click('اعمال روی ترکیب‌های منتخب');
  expect(value[1]?.sales?.[0]?.amount).toBe('39.00');
  expect(differences()).toContain('−1 € (2.5%)');
  change('نوع تغییر قیمت', 'SET');
  money('مقدار تغییر قیمت', '35');
  click('اعمال روی ترکیب‌های منتخب');
  expect(value[1]?.sales?.[0]?.amount).toBe('35.00');
  expect(differences()).toContain('−5 € (12.5%)');
  const childSale = 'فروش first hotel A + first hotel B · کودک با تخت';
  money(childSale, '');
  expect(differences()).toHaveLength(6);
  money(childSale, '35');
  click('لغو انتخاب‌ها');
  expect(value).toEqual([]);
  change('انتخاب بر اساس ترکیب', 'CHD WB');
  expect(value[1]?.sales?.[0]?.amount).toBe('35');
  expect(differences()).toContain('−5 € (12.5%)');
});

it('offers each matching window for explicit selection and keeps the selected source distinct', () => {
  const purchaseBatches = ['first', 'second'].map((id) => ({
    ...batch,
    id,
    flexibleNights: 8,
    checkOut: '2030-12-25',
  }));
  const grid = {
    tour: { startsOn: '2030-01-04', endsOn: '2030-01-12' },
    nights: 8,
    purchaseBatches,
  } as unknown as PackageTourCostGridV1;
  const onSelect = vi.fn();
  const buttons = (selectedId: string) =>
    nodes(
      MatchingHotelPurchases({ grid, selectedId, onSelect, disabled: false }),
    ).filter((node) => typeof node.props.onClick === 'function');
  const choices = buttons('');
  expect(choices.map((button) => button.props.children)).toEqual([
    'استفاده از نرخ این بسته',
    'استفاده از نرخ این بسته',
  ]);
  expect(onSelect).not.toHaveBeenCalled();
  (choices[1]!.props.onClick as () => void)();
  expect(onSelect).toHaveBeenCalledWith('second');
  expect(buttons('second').map((button) => button.props.disabled)).toEqual([
    false,
    true,
  ]);
});

it('selects and deselects entire hotel groups while retaining adjusted fares', () => {
  click('انتخاب همه');
  const group = (name: string) =>
    render().find((node) => node.props['aria-label'] === name)!;
  const first = 'first hotel A + first hotel B';
  const second = 'second hotel A + second hotel B';
  const toggle = (name: string, checked: boolean) => {
    (group(name).props.onChange as (event: unknown) => void)({
      target: { checked },
    });
  };
  expect(group(first).props.checked).toBe(true);
  expect(group(second).props.checked).toBe(true);
  money('فروش first hotel A + first hotel B · دو تخته', '55');
  toggle(first, false);
  expect(value.map((item) => item.id)).toEqual(['secondDBL', 'secondSNG']);
  expect(group(first).props.checked).toBe(false);
  expect(group(second).props.checked).toBe(true);
  toggle(first, true);
  expect(value).toHaveLength(7);
  expect(value.find((item) => item.id === 'firstDBL')?.sales?.[0]?.amount).toBe(
    '55',
  );
  const single = render().find(
    (node) => node.props['aria-label'] === first + ' · یک تخته',
  )!;
  (single.props.onChange as (event: unknown) => void)({
    target: { checked: false },
  });
  expect(group(first).props['aria-checked']).toBe('mixed');
  toggle(first, false);
  expect(value.map((item) => item.id)).toEqual(['secondDBL', 'secondSNG']);
});

it('orders hotel groups by DBL purchase converted to a common currency', () => {
  const source = structuredClone(batch);
  const rates = source.registeredHotelRates!.rates;
  for (const rate of rates) {
    rate.total =
      rate.kind === 'DBL'
        ? rate.hotelGroupId === 'first'
          ? '200'
          : '100'
        : '1';
    rate.currencyCode = rate.hotelGroupId === 'first' ? 'USD' : 'EUR';
  }
  const names = render(source, { USD: '100', EUR: '140' })
    .filter((node) => node.type === 'h3')
    .flatMap((node) =>
      nodes(node)
        .filter((child) => child.type === 'bdi')
        .map((child) => child.props.children),
    );
  expect(names).toEqual([
    'second hotel A + second hotel B',
    'first hotel A + first hotel B',
  ]);
  const groupLabels = render(source, { USD: '100', EUR: '140' })
    .filter(
      (node) =>
        node.props.type === 'checkbox' &&
        [
          'first hotel A + first hotel B',
          'second hotel A + second hotel B',
        ].includes(String(node.props['aria-label'])),
    )
    .map((node) => node.props['aria-label']);
  expect(groupLabels).toEqual(names);
});

it('calculates a child share of the matching per-person double sale before adjustments', () => {
  click('انتخاب همه');
  money('فروش first hotel A + first hotel B · دو تخته', '120');
  change('انتخاب بر اساس ترکیب', 'CHD WB');
  change('درصد سهم کودک با تخت', '۳۰');
  click('اعمال روی ترکیب‌های منتخب');
  expect(value.map((item) => item.sales?.[0]?.amount)).toEqual([
    '120',
    '36.00',
  ]);
  money('مقدار تغییر قیمت', '10');
  click('اعمال روی ترکیب‌های منتخب');
  expect(value[1]?.sales?.[0]?.amount).toBe('39.60');
  change('نوع تغییر قیمت', 'AMOUNT');
  change('جهت تغییر قیمت', 'decrease');
  money('مقدار تغییر قیمت', '5');
  click('اعمال روی ترکیب‌های منتخب');
  expect(value[1]?.sales?.[0]?.amount).toBe('31.00');
  change('درصد سهم کودک با تخت', '101');
  click('اعمال روی ترکیب‌های منتخب');
  expect(value[1]?.sales?.[0]?.amount).toBe('31.00');
  expect(render().some((node) => node.props.role === 'alert')).toBe(true);
});

it('keeps both independent lists through the sales filter and sums the selected overnight pair', () => {
  const option = (
    cityId: string,
    checkIn: string,
    checkOut: string,
    DBL: string,
  ) => ({
    cityId,
    cityName: cityId,
    key: cityId.repeat(10),
    hotelId: cityId,
    hotelName: cityId,
    rowId: cityId,
    roomTypeId: 'std',
    roomTypeName: 'Standard',
    currencyCode: 'USD',
    prices: { DBL },
    checkIn,
    checkOut,
  });
  const kl = option('kl', '2027-01-03', '2027-01-07', '132');
  const sg = option('sg', '2027-01-07', '2027-01-10', '425');
  const grid = salesHotelGrid({
    tour: { package: { details: { isCombined: true } } },
    purchaseBatches: [
      {
        ...batch,
        registeredHotelRates: {
          version: 1,
          rates: [],
          independent: [[kl], [sg]],
        },
      },
      {
        ...batch,
        registeredHotelRates: {
          version: 1,
          rates: [],
          independent: [[kl], []],
        },
      },
    ],
  } as unknown as PackageTourCostGridV1);
  expect(grid.purchaseBatches).toHaveLength(1);
  const source = grid.purchaseBatches[0]!;
  const selectors = render(source).filter(
    (n) => n.type !== PriceTable && typeof n.props.onChange === 'function',
  );
  expect(selectors).toHaveLength(2);
  [kl, sg].forEach((o, i) =>
    (selectors[i]!.props.onChange as (e: unknown) => void)({
      target: { value: o.key },
    }),
  );
  const tree = render(source);
  expect(
    tree.some(
      (n) =>
        Array.isArray(n.props.children) &&
        n.props.children.includes('557.00') &&
        n.props.children.includes('$'),
    ),
  ).toBe(true);
  const add = tree.find((n) => n.props.children === 'افزودن ترکیب هتل‌ها')!;
  expect(add.props.disabled).toBe(false);
  (add.props.onClick as () => void)();
  expect(value).toHaveLength(1);

  const editors = render(source).filter(
    (n) => n.type === PriceTable && n.props.stay,
  );
  expect(editors).toHaveLength(2);
  const edit = (index: number, key: string, amount: string) => {
    const node = render(source).filter(
      (n) => n.type === PriceTable && n.props.stay,
    )[index]!;
    const props = node.props as Parameters<typeof PriceTable>[0];
    const rate = props.batch.registeredHotelRates!.rates[0]!;
    expect(rate.hotelGroupId).toBe(key);
    props.stay!.change({ [rate.id]: amount });
  };
  edit(0, kl.key, '160.50');
  edit(1, sg.key, '450');
  expect(value[0]?.sales?.[0]?.amount).toBe('610.50');
  expect(kl.prices.DBL).toBe('132');
  expect(sg.prices.DBL).toBe('425');
  hooks.states = [];
  expect(
    render(source)
      .filter((n) => n.type === PriceTable && n.props.stay)
      .map((n) => (n.props as Parameters<typeof PriceTable>[0]).stay!.sales),
  ).toEqual([value[0]?.staySales, value[0]?.staySales]);
});

it('adjusts just the searched hotel and selected kind without publishing any pair', () => {
  const change = vi.fn();
  const renderStay = () => {
    hooks.index = 0;
    return nodes(
      PriceTable({
        batch,
        value: [],
        disabled: false,
        onChange: () => {
          throw Error('unexpected selection');
        },
        stay: { sales: {}, change },
      }),
    );
  };
  const field = (label: string) =>
    renderStay().find((n) => n.props['aria-label'] === label)!.props;
  for (const [label, text] of [
    ['جست‌وجوی هتل یا اتاق', 'first'],
    ['انتخاب بر اساس ترکیب', 'DBL'],
  ] as const) {
    (field(label).onChange as (e: unknown) => void)({
      target: { value: text },
    });
  }
  (field('مقدار تغییر قیمت').onValueChange as (v: string) => void)('10');
  (
    renderStay().find((n) => n.props.children === 'اعمال روی ترکیب‌های منتخب')!
      .props.onClick as () => void
  )();
  expect(change).toHaveBeenCalledWith({ firstDBL: '44.00' });
});

it('keeps one row per room with five aligned prices and marks missing rates separately from zero', () => {
  const change = vi.fn();
  const source = {
    ...batch,
    registeredHotelRates: {
      ...batch.registeredHotelRates!,
      rates: batch.registeredHotelRates!.rates.map((r, i) =>
        i === 0 ? { ...r, total: '0' } : r,
      ),
    },
  };
  const tree = nodes(
    PriceTable({
      batch: source,
      value: [],
      disabled: false,
      onChange: vi.fn(),
      stay: { sales: { firstSNG: '55' }, change },
    }),
  );
  const rows = nodes(tree.find((n) => n.type === 'tbody')!).filter(
    (n) => n.type === 'tr',
  );
  expect(rows).toHaveLength(2);
  for (const row of rows)
    expect(nodes(row).filter((n) => n.type === 'td')).toHaveLength(5);
  const fields = nodes(rows[0]!).filter((n) => n.props.maxWholeDigits === 15);
  expect(
    fields.every((n) =>
      String(n.props.className).includes('[min-inline-size:0]!'),
    ),
  ).toBe(true);
  expect(fields.map((n) => n.props.value)).toEqual([
    '0',
    '55',
    '40.00',
    '40.00',
    '40.00',
  ]);
  expect(
    nodes(rows[1]!).filter((n) => n.props.children === 'بدون نرخ'),
  ).toHaveLength(3);
  (fields[0]!.props.onValueChange as (v: string) => void)('60.50');
  expect(change).toHaveBeenCalledWith({ firstDBL: '60.50' });
});
