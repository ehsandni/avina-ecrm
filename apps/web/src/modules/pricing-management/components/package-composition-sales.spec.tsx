import { it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode, ReactElement } from 'react';
import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { canonicalTestTree } from '@/i18n/test-tree';
import type { PackageSaleRow } from './package-room-sales';
import {
  PackageCompositionSales,
  compositionSelectionKey,
} from './package-composition-sales';
import type { PackageRoomSaleOverrideV1 } from '@nora/contracts';
const hooks = vi.hoisted(() => ({ states: [] as unknown[], index: 0 }));
vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState: (initial: unknown) => {
    const i = hooks.index++;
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
}));
let hotelEvent: Parameters<typeof PackageCompositionSales>[0]['hotelEvent'];
let overrides: PackageRoomSaleOverrideV1[] = [];
let selectedRoomKeys: string[] = [];
const rows: PackageSaleRow[] = ['a', 'b'].map((id) => ({
  id,
  hotelName: id,
  brokerName: 'Broker',
  prices: [
    {
      hotelRateId: id,
      roomCode: 'double',
      roomTypeName: 'Standard',
      board: 'BB',
      currencyCode: 'EUR',
      hotelPurchase: '100',
      hotelSale: '200',
      currencyAmounts: [
        {
          currencyCode: 'EUR',
          purchase: '100',
          sale: '200',
          commission: '0',
          profit: '100',
        },
      ],
    },
  ],
}));
it('orders cards by double purchase rather than sale price and keeps single-only cards last', () => {
  const hotel = rows[0]!;
  const price = hotel.prices[0]!;
  hooks.index = 0;
  const html = renderToStaticMarkup(
    <PackageCompositionSales
      rows={[
        {
          ...hotel,
          id: 'single',
          hotelName: 'Single only',
          prices: [{ ...price, roomCode: 'single' }],
        },
        {
          ...hotel,
          id: 'higher',
          hotelName: 'Higher purchase',
          prices: [{ ...price, hotelPurchase: '95.5' }],
        },
        {
          ...hotel,
          id: 'lower',
          hotelName: 'Lower purchase',
          prices: [{ ...price, hotelPurchase: '12.25', hotelSale: '999' }],
        },
      ]}
      selectedRoomKeys={[]}
      overrides={[]}
      onSelect={vi.fn()}
      onChange={vi.fn()}
    />,
  );
  expect(html).toMatch(
    /Lower purchase[\s\S]*Higher purchase[\s\S]*Single only/,
  );
});

it('shows hotel purchase even when flight purchase is unavailable', () => {
  const price = rows[0]!.prices[0]!;
  const previous = price.currencyAmounts[0]!.purchase;
  price.currencyAmounts[0]!.purchase = null;
  try {
    const cells = render().filter((node) => node.type === 'span');
    expect(
      cells.some(
        (node) =>
          Array.isArray(node.props.children) &&
          node.props.children.includes(price.hotelPurchase),
      ),
    ).toBe(true);
  } finally {
    price.currencyAmounts[0]!.purchase = previous;
  }
});
function nodes(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  tree = canonicalTestTree(tree);
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object' || !('props' in tree)) return [];
  const n = tree as ReactElement<Record<string, unknown>>;
  return [n, ...nodes(n.props.children as ReactNode)];
}
function render() {
  hooks.index = 0;
  return nodes(
    PackageCompositionSales({
      hotelEvent: hotelEvent ?? null,
      onEventChange: (value) => {
        hotelEvent = value;
      },
      selectedRoomKeys,
      onSelect: (value) => {
        selectedRoomKeys = value;
      },
      rows,
      overrides,
      onChange: (value) => {
        overrides = value;
      },
    }),
  );
}

it('shows the registered hotel purchase when full flight purchase and profit are still unknown', () => {
  const tree = nodes(
    PackageCompositionSales({
      rows: rows.map((row) => ({
        ...row,
        prices: row.prices.map((p) => ({
          ...p,
          currencyAmounts: p.currencyAmounts.map((c) => ({
            ...c,
            purchase: null,
            profit: null,
          })),
        })),
      })),
      overrides: [],
      onChange: vi.fn(),
      selectedRoomKeys: [],
      onSelect: vi.fn(),
    }),
  );
  expect(
    tree.some(
      (n) =>
        n.type === 'span' &&
        Array.isArray(n.props.children) &&
        n.props.children.includes('100'),
    ),
  ).toBe(true);
});
function click(text: string) {
  const node = render().find(
    (n) => n.props.children === text && typeof n.props.onClick === 'function',
  )!;
  (node.props.onClick as () => void)();
}
function input(label: string, value: string) {
  const node = render().find((n) => n.props['aria-label'] === label)!;
  if (typeof node.props.onValueChange === 'function') {
    node.props.onValueChange(value);
    return;
  }
  (node.props.onChange as (e: unknown) => void)({ target: { value } });
}
beforeEach(() => {
  hotelEvent = null;
  hooks.states = [];
  overrides = [];
  selectedRoomKeys = rows.flatMap((r) =>
    r.prices.map((p) => compositionSelectionKey(r.id, p.roomCode)),
  );
});
it('shows the signed per-person difference using the current sale in the purchase currency', () => {
  const hotel = rows[0]!;
  const price = hotel.prices[0]!;
  const roomCode = JSON.stringify([2, 'standard', 2, [], 'BB']);
  const html = renderToStaticMarkup(
    <PackageCompositionSales
      rows={[
        {
          ...hotel,
          prices: [
            {
              ...price,
              roomCode,
              hotelPurchase: '920',
              currencyCode: 'USD',
              currencyAmounts: [
                {
                  ...price.currencyAmounts[0]!,
                  currencyCode: 'IRR',
                  sale: '1000000',
                },
                {
                  ...price.currencyAmounts[0]!,
                  currencyCode: 'USD',
                  sale: '920',
                },
              ],
            },
          ],
        },
      ]}
      selectedRoomKeys={[]}
      overrides={[
        {
          hotelRateId: hotel.id,
          roomCode,
          currencyCode: 'USD',
          amount: '994.98',
        },
      ]}
      onChange={vi.fn()}
      onSelect={vi.fn()}
    />,
  );
  expect(html).toContain('title="+37.49 $ (8.15%)"');
  expect(html.match(/<bdi[^>]* title=/g)).toHaveLength(1);
});

it('selects priced cells by default, applies changes repeatedly and restricts explicit selection', () => {
  input('مقدار تغییر قیمت فروش', '10');
  click('اعمال روی ترکیب‌های منتخب');
  expect(overrides.map((item) => item.amount)).toEqual(['220.00', '220.00']);
  click('اعمال روی ترکیب‌های منتخب');
  expect(overrides.map((item) => item.amount)).toEqual(['242.00', '242.00']);
  click('لغو انتخاب‌ها');
  const box = render().find((n) => n.props.type === 'checkbox')!;
  (box.props.onChange as (e: unknown) => void)({ target: { checked: true } });
  click('اعمال روی ترکیب‌های منتخب');
  expect(overrides.map((item) => item.amount)).toEqual(['266.20', '242.00']);
  expect(rows[0]?.prices[0]?.hotelPurchase).toBe('100');
});
it('retains raw manual text and rejects an invalid bulk update atomically', () => {
  input('قیمت فروش a Standard دو تخته EUR', '235.');
  expect(overrides[0]?.amount).toBe('235.');
  input('مقدار تغییر قیمت فروش', '10');
  click('اعمال روی ترکیب‌های منتخب');
  expect(overrides).toHaveLength(1);
  expect(render().some((n) => n.props.role === 'alert')).toBe(true);
  input('قیمت فروش a Standard دو تخته EUR', '235.20');
  click('اعمال روی ترکیب‌های منتخب');
  expect(overrides.map((item) => item.amount)).toEqual(['258.72', '220.00']);
});

it('groups fixed adjustments and hotel prices while applying the exact amounts', () => {
  const adjustment = 'مقدار تغییر قیمت فروش';
  const sale = 'قیمت فروش a Standard دو تخته EUR';
  const price = rows[0]!.prices[0]!;
  const purchase = price.hotelPurchase;
  price.hotelPurchase = '2160.00';
  try {
    input('نوع تغییر قیمت فروش', 'AMOUNT');
    input(adjustment, '5000000');
    input(sale, '2160.25');
    const tree = render();
    expect(
      renderToStaticMarkup(
        tree.find((node) => node.props['aria-label'] === adjustment)!,
      ),
    ).toContain('value="5,000,000"');
    expect(
      renderToStaticMarkup(
        tree.find((node) => node.props['aria-label'] === sale)!,
      ),
    ).toContain('value="2,161"');
    expect(
      tree.some(
        (node) =>
          node.type === 'span' &&
          Array.isArray(node.props.children) &&
          node.props.children.includes('2,160'),
      ),
    ).toBe(true);
    click('اعمال روی ترکیب‌های منتخب');
    expect(overrides.map((item) => item.amount)).toEqual([
      '5002160.25',
      '5000200.00',
    ]);
  } finally {
    price.hotelPurchase = purchase;
  }
});

it('shows double, single and child with bed before other occupancies', () => {
  const row = rows[0]!;
  const price = row.prices[0]!;
  const tree = nodes(
    PackageCompositionSales({
      rows: [
        {
          ...row,
          prices: [
            {
              ...price,
              roomCode: JSON.stringify([2, 'room', 0, [[6, 12]], 'BB']),
              currencyAmounts: [
                { ...price.currencyAmounts[0]!, childFare: 'WITH_BED' },
              ],
            },
            ...[3, 1, 2].map((adults) => ({
              ...price,
              roomCode: JSON.stringify([2, 'room', adults, [], 'BB']),
            })),
          ],
        },
      ],
      overrides: [],
      onChange: vi.fn(),
      selectedRoomKeys: [],
      onSelect: vi.fn(),
    }),
  );
  expect(
    tree
      .filter((node) => typeof node.props.onValueChange === 'function')
      .map((node) => node.props['aria-label']),
  ).toEqual([
    'قیمت فروش a Standard دو تخته EUR',
    'قیمت فروش a Standard یک تخته EUR',
    'قیمت فروش a Standard کودک 6 تا کمتر از 12 EUR',
    'قیمت فروش a Standard تخت اضافه EUR',
  ]);
  expect(
    tree.some((node) => node.props.children === 'سهم یک نفر در تخت اضافه'),
  ).toBe(true);
});

it('selects only the requested child bed type across hotels', () => {
  const onSelect = vi.fn();
  const testRows = rows.map((row) => ({
    ...row,
    prices: (['WITH_BED', 'WITHOUT_BED'] as const).map((childFare) => ({
      ...row.prices[0]!,
      roomCode: JSON.stringify([2, 'room', 0, [[6, 12]], childFare]),
      currencyAmounts: [{ ...row.prices[0]!.currencyAmounts[0]!, childFare }],
    })),
  }));
  const tree = nodes(
    PackageCompositionSales({
      rows: testRows,
      overrides: [],
      onChange: vi.fn(),
      selectedRoomKeys: [],
      onSelect,
    }),
  );
  const select = tree.find(
    (node) => node.props['aria-label'] === 'انتخاب بر اساس ترکیب',
  )!;
  (select.props.onChange as (event: unknown) => void)({
    target: { value: 'کودک با تخت' },
  });
  expect(onSelect).toHaveBeenCalledWith(
    testRows.map((row) =>
      compositionSelectionKey(row.id, row.prices[0]!.roomCode),
    ),
  );
});

it('offers one toolbar percentage for child-with-bed rows and applies every selected hotel currency', () => {
  const originals = [...rows];
  const roomCode = (adults: number, board = 'BB') =>
    JSON.stringify([2, 'room', adults, adults === 0 ? [[6, 12]] : [], board]);
  const testRows = originals.map((row, i) => ({
    ...row,
    prices: [
      {
        ...row.prices[0]!,
        roomCode: roomCode(2),
        hotelPurchase: '1100',
        currencyAmounts: [
          { ...row.prices[0]!.currencyAmounts[0]!, sale: i ? '2200' : '1100' },
          {
            currencyCode: 'IRR',
            purchase: '1000000',
            sale: i ? '4000000' : '2000000',
            commission: '0',
            profit: '0',
          },
        ],
      },
      ...(['WITH_BED', 'WITHOUT_BED'] as const).map((childFare) => ({
        ...row.prices[0]!,
        roomCode: roomCode(
          0,
          childFare === 'WITH_BED' ? 'BB · کودک با تخت' : 'BB · کودک بدون تخت',
        ),
        hotelPurchase: '330',
        currencyAmounts: [
          { ...row.prices[0]!.currencyAmounts[0]!, sale: '330', childFare },
          {
            currencyCode: 'IRR',
            purchase: '300000',
            sale: '300000',
            commission: '0',
            profit: '0',
            childFare,
          },
        ],
      })),
    ],
  }));
  rows.splice(0, rows.length, ...testRows);
  try {
    selectedRoomKeys = [];
    input('انتخاب بر اساس ترکیب', 'کودک با تخت');
    const tree = render();
    expect(
      tree.some((node) => node.props['aria-label'] === 'درصد سهم کودک با تخت'),
    ).toBe(true);
    expect(
      tree.some((node) => node.props['aria-label'] === 'نوع تغییر قیمت فروش'),
    ).toBe(true);
    expect(tree.some((node) => node.type === 'details')).toBe(false);
    input('درصد سهم کودک با تخت', '۳۰');
    click('اعمال روی ترکیب‌های منتخب');
    expect(overrides.map((item) => item.amount)).toEqual([
      '165.00',
      '300000',
      '330.00',
      '600000',
    ]);
    expect(
      overrides.every(
        (item) => item.roomCode === roomCode(0, 'BB · کودک با تخت'),
      ),
    ).toBe(true);
    click('اعمال روی ترکیب‌های منتخب');
    expect(overrides.map((item) => item.amount)).toEqual([
      '165.00',
      '300000',
      '330.00',
      '600000',
    ]);
    input('نوع تغییر قیمت فروش', 'AMOUNT');
    input('مقدار تغییر قیمت فروش', '5');
    click('اعمال روی ترکیب‌های منتخب');
    expect(overrides.map((item) => item.amount)).toEqual([
      '170.00',
      '300005',
      '335.00',
      '600005',
    ]);
    const previous = overrides;
    input('افزایش یا کاهش', 'decrease');
    input('مقدار تغییر قیمت فروش', '200');
    click('اعمال روی ترکیب‌های منتخب');
    expect(render().some((node) => node.props.role === 'alert')).toBe(true);
    expect(overrides).toBe(previous);
    input('نوع تغییر قیمت فروش', 'PERCENT');
    input('افزایش یا کاهش', 'decrease');
    input('مقدار تغییر قیمت فروش', '۱۰');
    click('اعمال روی ترکیب‌های منتخب');
    expect(overrides.map((item) => item.amount)).toEqual([
      '148.50',
      '270000',
      '297.00',
      '540000',
    ]);
    input('درصد سهم کودک با تخت', '');
    click('اعمال روی ترکیب‌های منتخب');
    expect(overrides.map((item) => item.amount)).toEqual([
      '133.65',
      '243000',
      '267.30',
      '486000',
    ]);
    input('نوع تغییر قیمت فروش', 'SET');
    input('مقدار تغییر قیمت فروش', '25');
    click('اعمال روی ترکیب‌های منتخب');
    expect(overrides.map((item) => item.amount)).toEqual([
      '25.00',
      '25',
      '25.00',
      '25',
    ]);
    input('نوع تغییر قیمت فروش', 'AMOUNT');
    input('افزایش یا کاهش', 'decrease');
    input('مقدار تغییر قیمت فروش', '5');
    click('اعمال روی ترکیب‌های منتخب');
    expect(overrides.map((item) => item.amount)).toEqual([
      '20.00',
      '20',
      '20.00',
      '20',
    ]);

    input('انتخاب بر اساس ترکیب', 'دو تخته');
    expect(
      render().some(
        (node) => node.props['aria-label'] === 'درصد سهم کودک با تخت',
      ),
    ).toBe(false);
  } finally {
    rows.splice(0, rows.length, ...originals);
  }
});

it('labels a multi-child room total explicitly instead of presenting it as one passenger price', () => {
  const row = rows[0]!;
  const tree = nodes(
    PackageCompositionSales({
      rows: [
        {
          ...row,
          prices: [
            {
              ...row.prices[0]!,
              roomCode: JSON.stringify([
                2,
                'room',
                2,
                [
                  [2, 6],
                  [6, 12],
                ],
                'BB',
              ]),
            },
          ],
        },
      ],
      overrides: [],
      onChange: vi.fn(),
      selectedRoomKeys: [],
      onSelect: vi.fn(),
    }),
  );
  expect(
    tree.filter((node) => node.props.children === 'جمع این ترکیب'),
  ).toHaveLength(2);
});

it('adjusts only marked hotels and tracks removal in the event group', () => {
  hotelEvent = { kind: 'CHRISTMAS', hotelRateIds: [] };
  const toggle = (checked: boolean) => {
    const node = render().find((n) => n.props['aria-label'] === 'ایونتی a')!;
    (node.props.onChange as (e: unknown) => void)({ target: { checked } });
  };
  toggle(true);
  input('انتخاب بر اساس ترکیب', 'ایونتی‌ها');
  input('مقدار تغییر قیمت فروش', '10');
  click('اعمال روی ترکیب‌های منتخب');
  expect(overrides.map((r) => [r.hotelRateId, r.amount])).toEqual([
    ['a', '220.00'],
  ]);
  toggle(false);
  expect(selectedRoomKeys).toEqual([]);
});

it('shows only matched purchase changes before the cards, with direction and room', () => {
  const hotel = rows[0]!;
  const price = hotel.prices[0]!;
  const render = (previousPrices: PackageSaleRow['prices']) => {
    hooks.index = 0;
    return renderToStaticMarkup(
      <PackageCompositionSales
        rows={[
          {
            ...hotel,
            hotelName: 'Sun Hotel',
            prices: [
              price,
              { ...price, roomCode: 'single' },
              { ...price, roomCode: 'doubleChild' },
            ],
            previousPrices,
          },
        ]}
        selectedRoomKeys={[]}
        overrides={[]}
        onSelect={vi.fn()}
        onChange={vi.fn()}
      />,
    );
  };
  expect(render([])).not.toContain('تغییرات قیمت خرید');
  expect(render([price])).not.toContain('تغییرات قیمت خرید');
  const html = render([
    { ...price, hotelPurchase: '80' },
    { ...price, roomCode: 'single', hotelPurchase: '119.5' },
    { ...price, roomCode: 'doubleChild', board: 'ALL' },
  ]);
  const summary = html.split('</section>')[0]!;
  expect(summary).toContain('تغییرات قیمت خرید');
  expect(summary).toContain('Sun Hotel');
  expect(summary).toContain('Standard');
  expect(summary.match(/<li /g)).toHaveLength(2);
  expect(summary).toMatch(/20 €.*افزایش/);
  expect(summary).toMatch(/19.50 €.*کاهش/);
});

it('filters hotels without changing selection and limits bulk changes to matches', () => {
  input('جست‌وجوی هتل', ' A ');
  expect(
    render().some((n) =>
      String(n.props['aria-label']).startsWith('قیمت فروش b '),
    ),
  ).toBe(false);
  input('مقدار تغییر قیمت فروش', '10');
  click('اعمال روی ترکیب‌های منتخب');
  expect(overrides.map((item) => item.hotelRateId)).toEqual(['a']);
  input('جست‌وجوی هتل', 'zzz');
  expect(render().some((n) => n.props.children === 'نتیجه‌ای پیدا نشد')).toBe(
    true,
  );
  input('جست‌وجوی هتل', '');
  expect(
    render().some((n) =>
      String(n.props['aria-label']).startsWith('قیمت فروش b '),
    ),
  ).toBe(true);
  expect(selectedRoomKeys).toHaveLength(2);
});

it('shows added and removed hotels even when they have no selected sales card', () => {
  hooks.index = 0;
  const html = renderToStaticMarkup(
    <PackageCompositionSales
      rows={[]}
      hotelChanges={[
        { hotelId: 'new', hotelName: 'New Hotel', kind: 'ADDED' },
        { hotelId: 'old', hotelName: 'Old Hotel', kind: 'REMOVED' },
      ]}
      selectedRoomKeys={[]}
      overrides={[]}
      onSelect={vi.fn()}
      onChange={vi.fn()}
    />,
  );
  expect(html).toContain('New Hotel');
  expect(html).toContain('هتل اضافه شده');
  expect(html).toContain('Old Hotel');
  expect(html).toContain('هتل حذف شده');
});
