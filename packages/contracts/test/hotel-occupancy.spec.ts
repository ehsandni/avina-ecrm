import {
  hotelLargestCombinations,
  hotelRoomCapacityCombinations,
} from '../src/package-pricing/hotel-occupancy';
import { describe, expect, it } from 'vitest';
import {
  hotelAgeOn,
  hotelChildrenFit,
  hotelMaximumCombinations,
  quoteHotelOccupancy,
} from '../src/package-pricing/hotel-occupancy';
import type { HotelOccupancyRateV1 } from '../src/package-pricing';
const tariff = (
  adults = 2,
  children = 0,
  amount = '123.4567',
): HotelOccupancyRateV1 => ({
  adults,
  childAges: Array.from({ length: children }, () => ({
    min: 3,
    maxExclusive: 7,
  })),
  amount,
  startsOn: '2026-10-01',
  endsOnExclusive: '2026-11-01',
  currencyCode: 'EUR',
  board: 'BB',
  composition: 'ROOM',
});
const stay = {
  adults: 2,
  childAges: [],
  rooms: 1,
  checkIn: '2026-10-05',
  checkOut: '2026-10-07',
};
it('charges exact per-person stay totals once for each passenger across five nights', () => {
  const fullStay = { ...stay, checkOut: '2026-10-10' };
  const rate = (
    adults: number,
    amount: string,
    childAges: { min: number; maxExclusive: number }[] = [],
  ) => ({
    ...tariff(adults, 0, amount),
    childAges,
    startsOn: fullStay.checkIn,
    endsOnExclusive: fullStay.checkOut,
    exactStay: true as const,
    amountBasis: 'PERSON_STAY' as const,
  });
  const rates = [
    rate(2, '100'),
    rate(1, '165'),
    rate(3, '75'),
    rate(0, '40', [{ min: 6, maxExclusive: 12 }]),
    rate(0, '15', [{ min: 2, maxExclusive: 6 }]),
  ];
  const quote = (adults: number, childAges: number[] = [], rooms = 1) =>
    quoteHotelOccupancy(rates, { ...fullStay, adults, childAges, rooms })
      ?.amount;
  expect(quote(1)).toBe('165');
  expect(quote(2)).toBe('200');
  expect(quote(3)).toBe('275');
  expect(quote(2, [8])).toBe('240');
  expect(quote(2, [4])).toBe('215');
  expect(quote(4, [], 2)).toBe('400');
  expect(quoteHotelOccupancy(rates, stay)).toBeNull();
});
describe('exact hotel occupancy and room nightly rates', () => {
  it('preserves high precision source tariffs and rounds only the final total', () =>
    expect(
      quoteHotelOccupancy([tariff(2, 0, '2432.99998')], {
        ...stay,
        checkOut: '2026-10-08',
      }),
    ).toEqual({ amount: '7298.9999', currencyCode: 'EUR' }));
  it('retains every Pareto maximum without inventing their cross-product', () => {
    expect(
      hotelMaximumCombinations([
        tariff(3, 1),
        tariff(2, 2),
        tariff(2, 0),
        tariff(3, 1),
      ]),
    ).toBe('3 AD + 1 CHD / 2 AD + 2 CHD');
    expect(
      quoteHotelOccupancy([tariff(3, 1), tariff(2, 2)], {
        ...stay,
        adults: 3,
        childAges: [4, 5],
      }),
    ).toBeNull();
  });
  it('prices the whole room, all nights, with exact four-decimal amounts', () =>
    expect(quoteHotelOccupancy([tariff()], stay)).toEqual({
      amount: '246.9134',
      currencyCode: 'EUR',
    }));
  it('matches each child age slot independent of order and excludes the seventh birthday', () => {
    expect(
      hotelChildrenFit(
        [6, 1],
        [
          { min: 0, maxExclusive: 2 },
          { min: 3, maxExclusive: 7 },
        ],
      ),
    ).toBe(true);
    expect(hotelChildrenFit([7], [{ min: 3, maxExclusive: 7 }])).toBe(false);
    expect(hotelChildrenFit([NaN], [{ min: 0, maxExclusive: 7 }])).toBe(false);
  });
  it('requires rates for every stay night and allows adjacent seasonal periods', () => {
    const first = { ...tariff(), endsOnExclusive: '2026-10-06' },
      second = { ...tariff(2, 0, '200'), startsOn: '2026-10-06' };
    expect(quoteHotelOccupancy([first], stay)).toBeNull();
    expect(quoteHotelOccupancy([first, second], stay)?.amount).toBe('323.4567');
  });
  it('allocates multiple rooms to actual legal combinations', () =>
    expect(
      quoteHotelOccupancy([tariff(3, 1, '100'), tariff(2, 2, '200')], {
        ...stay,
        adults: 5,
        rooms: 2,
        childAges: [3, 4, 5],
      }),
    ).toEqual({ amount: '600', currencyCode: 'EUR' }));
  it('does not mix boards, currencies or conflicting overlapping rates', () => {
    expect(
      quoteHotelOccupancy([tariff(), { ...tariff(), board: 'HB' }], stay),
    ).toBeNull();
    expect(
      quoteHotelOccupancy(
        [tariff(), { ...tariff(), currencyCode: 'USD' }],
        stay,
      ),
    ).toBeNull();
    expect(
      quoteHotelOccupancy([tariff(), tariff(2, 0, '120')], stay),
    ).toBeNull();
    expect(quoteHotelOccupancy([tariff(), tariff()], stay)?.amount).toBe(
      '246.9134',
    );
  });
  it('rejects normalized nonexistent dates and validates ages at hotel check-in', () => {
    expect(
      quoteHotelOccupancy([tariff()], { ...stay, checkIn: '2026-02-30' }),
    ).toBeNull();
    expect(hotelAgeOn('2020-10-06', '2026-10-05')).toBe(5);
    expect(hotelAgeOn('2020-10-06', '2026-10-06')).toBe(6);
    expect(hotelAgeOn('2020-02-30', '2026-10-06')).toBeNull();
  });
});

it('reports largest real combinations, preserving tied age ranges instead of adding independent maxima', () => {
  const result = hotelLargestCombinations([
    { adults: 4, childAges: [] },
    {
      adults: 3,
      childAges: [
        { min: 2, maxExclusive: 6 },
        { min: 6, maxExclusive: 12 },
      ],
    },
    {
      adults: 3,
      childAges: [
        { min: 6, maxExclusive: 12 },
        { min: 2, maxExclusive: 6 },
      ],
    },
    {
      adults: 3,
      childAges: [
        { min: 0, maxExclusive: 2 },
        { min: 6, maxExclusive: 12 },
      ],
    },
  ]);
  expect(result.total).toBe(5);
  expect(result.combinations).toHaveLength(2);
  expect(result.combinations.every((c) => c.adults === 3)).toBe(true);
  expect(result.combinations.some((c) => c.childAges[0]!.min === 0)).toBe(true);
  expect(hotelLargestCombinations([])).toEqual({ total: 0, combinations: [] });
});
it('preserves legacy per-room capacity and exact child age bands', () => {
  const combinations = hotelRoomCapacityCombinations({
    maxAdults: 2,
    maxChildren: 1,
    maxChildren6To12: 1,
    maxInfants: 1,
  } as never);
  expect(combinations).toEqual([
    {
      adults: 2,
      childAges: [
        { min: 2, maxExclusive: 6 },
        { min: 6, maxExclusive: 12 },
        { min: 0, maxExclusive: 2 },
      ],
    },
  ]);
});

it('multiplies per-person nightly purchase and sale by occupants and each night exactly once', () => {
  const rate = {
    ...tariff(2, 0, '100'),
    saleAmount: '110',
    amountBasis: 'PERSON_NIGHT' as const,
  };
  const fiveNights = { ...stay, checkOut: '2026-10-10' };
  expect(quoteHotelOccupancy([rate], fiveNights)?.amount).toBe('1000');
  expect(
    quoteHotelOccupancy([rate], { ...fiveNights, priceBasis: 'SALE' })?.amount,
  ).toBe('1100');
  const { amountBasis, ...legacy } = rate;
  void amountBasis;
  expect(quoteHotelOccupancy([legacy], fiveNights)?.amount).toBe('500');
  expect(
    quoteHotelOccupancy([rate], { ...fiveNights, adults: 4, rooms: 2 })?.amount,
  ).toBe('2000');
});
it('normalizes each nightly basis independently and adds a standalone child once', () => {
  const first = {
    ...tariff(2, 0, '100'),
    amountBasis: 'PERSON_NIGHT' as const,
    endsOnExclusive: '2026-10-06',
  };
  const last = { ...tariff(2, 0, '300'), startsOn: '2026-10-06' };
  const child = { ...tariff(0, 1, '50'), amountBasis: 'PERSON_NIGHT' as const };
  expect(quoteHotelOccupancy([first, last], stay)?.amount).toBe('500');
  expect(
    quoteHotelOccupancy([first, last, child], { ...stay, childAges: [5] })
      ?.amount,
  ).toBe('600');
});

it('adds a per-person extra-bed tariff to the double instead of multiplying the supplement by three', () => {
  const double = {
    ...tariff(2, 0, '100'),
    amountBasis: 'PERSON_NIGHT' as const,
  };
  const extra = { ...tariff(3, 0, '75'), amountBasis: 'PERSON_NIGHT' as const };
  const input = { ...stay, adults: 3, checkOut: '2026-10-10' };
  expect(quoteHotelOccupancy([double, extra], input)?.amount).toBe('1375');
  expect(quoteHotelOccupancy([extra], input)).toBeNull();
  expect(
    quoteHotelOccupancy([double, extra, { ...double, amount: '120' }], input),
  ).toBeNull();
});
