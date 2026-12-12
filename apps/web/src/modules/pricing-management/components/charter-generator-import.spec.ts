import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
const context: {
  CharterPackageInput?: {
    money: (cell: unknown) => unknown;
    separate: (data: unknown) => {
      cards: Record<string, { value: string; unit: string }>;
    };
    read: (...args: unknown[]) => {
      priceKeys: string[];
      cards: Record<string, { value: string; unit: string }>;
      groups: { prices: Record<string, { parts: unknown[] }> }[];
    };
  };
} = {};
runInNewContext(
  readFileSync(resolve('public/package-generator/charter-input.js'), 'utf8'),
  context,
);
const parser = context.CharterPackageInput!;
const names = [
  'hotel_name',
  'loc',
  'room',
  'service',
  'DBL',
  'SGL',
  'CHD W BED',
  'child no bed',
  'infant',
  'flight per person',
  'flight child w bed',
  'EXTRA',
  'commission',
];
const headers = names.map((label, i) => ({
  label,
  col: String.fromCharCode(65 + i),
}));
it('reads the unchanged charter column contract and prices zero/absent child rates correctly', () => {
  const values = [
    'Hotel',
    'Antalya',
    'Standard',
    'BB',
    '185 EUR',
    '301 EUR',
    '0 EUR',
    '52900000',
    'null',
    '45900000',
    '40000000',
    '',
    '8000000',
  ];
  const cells = new Map(
    values.map((value, i) => [String.fromCharCode(65 + i) + '2', { value }]),
  );
  const result = parser.read(cells, headers, [1, 2], 1, []);
  expect(result.priceKeys).toEqual(['double', 'single', 'child']);
  expect(result.cards.adult).toMatchObject({ value: '459000000', unit: '﷼' });
  expect(result.cards.childFlight).toMatchObject({
    value: '400000000',
    unit: '﷼',
  });
  expect(result.cards.small).toMatchObject({ value: '529000000', unit: '﷼' });
  expect(result.groups[0]!.prices.double!.parts).toEqual([
    { currencyCode: 'EUR', amount: '185' },
  ]);
  expect(result.groups[0]!.prices.child!.parts).toEqual([
    { currencyCode: 'EUR', amount: '0' },
  ]);
  expect(result.groups[0]!.prices.small!.parts).toEqual([]);
});
it('keeps huge amounts exact and refuses an unsaved formula result', () => {
  expect(parser.money({ value: '9007199254740993 IRR + 12.3456 EUR' })).toEqual(
    [
      { currencyCode: 'IRR', amount: '9007199254740993' },
      { currencyCode: 'EUR', amount: '12.3456' },
    ],
  );
  expect(() => parser.money({ value: '', missing: true })).toThrow();
  expect(parser.money({ value: 'NULL' })).toEqual([]);
});

it.each([
  ['0', 'IRR', '﷼'],
  ['70', 'EUR', '€'],
])(
  'uses an identical infant tariff of %s %s in the footer',
  (amount, currencyCode, unit) => {
    const prices = {
      double: { parts: [{ currencyCode: 'EUR', amount: '155' }] },
      infant: { parts: [{ currencyCode, amount }] },
    };
    const result = parser.separate({
      priceKeys: ['double', 'infant'],
      groups: [{ prices }, { prices }],
      cards: {},
    });
    expect(result.cards.infant).toMatchObject({ value: amount, unit });
  },
);

it('refuses to put different hotel flight prices into one common footer', () => {
  const values = [
    'Hotel',
    'Antalya',
    'Standard',
    'BB',
    '185 EUR',
    '301 EUR',
    '100 EUR',
    '52900000',
    '',
    '45900000',
    '45900000',
    '',
    '8000000',
  ];
  const cells = new Map<string, { value: string }>();
  for (const n of [2, 3])
    values.forEach((value, i) =>
      cells.set(String.fromCharCode(65 + i) + n, {
        value: i === 9 && n === 3 ? '50000000' : value,
      }),
    );
  expect(() => parser.read(cells, headers, [1, 2, 3], 1, [])).toThrow();
});

it('reads Excel locale currency tags without treating the format marker as a dollar', () => {
  expect(parser.money({ value: 155, format: '[$€-2]\\ #,##0' })).toEqual([
    { currencyCode: 'EUR', amount: '155' },
  ]);
  expect(parser.money({ value: 155, format: '[$$-409]#,##0' })).toEqual([
    { currencyCode: 'USD', amount: '155' },
  ]);
  expect(parser.money({ value: 50000000, format: '#,##0' })).toEqual([
    { currencyCode: 'IRR', amount: '500000000' },
  ]);
  expect(parser.money({ value: 155, format: '[$-409]#,##0' })).toEqual([
    { currencyCode: 'IRR', amount: '1550' },
  ]);
});

it('keeps the explicit published no-bed fare in the original child footer card', () => {
  const result = parser.separate({
    priceKeys: ['double'],
    groups: [
      {
        hotels: [{ hotel: 'Hotel' }],
        prices: {
          double: {
            parts: [
              { currencyCode: 'EUR', amount: '155' },
              { currencyCode: 'IRR', amount: '509000000' },
            ],
          },
        },
      },
    ],
    cards: {
      childNoBed: {
        label: 'Child without bed',
        value: '529000000',
        unit: 'ریال',
      },
    },
  });
  expect(result.cards.small).toMatchObject({ value: '529000000', unit: '﷼' });
  expect(result.cards.childNoBed).toBeUndefined();
});
