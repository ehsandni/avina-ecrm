import { expect, it } from 'vitest';
import type { FloatingTourSaleRow, TourDepartureV1 } from '@nora/contracts';
import { charterExcelSales } from './charter-excel-pricing';
import { charterPassengerRates } from './charter-passenger-rates';

const tour = {
  startsOn: '2030-01-05',
  endsOn: '2030-01-11',
} as TourDepartureV1;
const hotels = [
  {
    id: 'hotel',
    name: 'Hotel',
    englishName: 'Hotel',
    cityId: 'city',
    roomTypes: [{ id: 'room', name: 'STANDARD ROOM LAND VIEW', code: 'STD' }],
  },
];
const row: FloatingTourSaleRow = {
  sourceRows: [2],
  startsOn: tour.startsOn,
  endsOn: tour.endsOn,
  nights: 6,
  stays: [
    {
      hotelId: 'hotel',
      hotelName: 'Hotel',
      cityId: 'city',
      room: 'STD',
      service: 'UALL',
      location: 'Lara',
      nights: 6,
    },
  ],
  prices: Object.fromEntries(
    Object.entries({
      double: 155,
      single: 255,
      extra: 120,
      childBed: 100,
      childNoBed: 0,
      infant: 0,
    }).map(([kind, amount]) => [
      kind,
      [
        { currency: 'EUR', amount: String(amount) },
        {
          currency: 'IRR',
          amount: kind === 'infant' ? '59900000' : '509000000',
        },
      ],
    ]),
  ),
  commission: [],
};

it('preserves every per-person Excel amount while keeping Sales whole-room totals unchanged', () => {
  const sales = charterExcelSales([row], tour, hotels).map((sale) => ({
    ...sale,
    publicationId: 'pub',
  }));
  const original = JSON.stringify(sales);
  const projected = charterPassengerRates(sales);
  expect(projected).toHaveLength(6);
  for (const [source, kind] of Object.entries({
    double: 'double',
    single: 'single',
    extra: 'extra',
    childBed: 'childWithBed',
    childNoBed: 'childWithoutBed',
    infant: 'infant',
  })) {
    const price = projected.find((rate) => rate.kind === kind)!;
    expect(price.roomTypeName).toBe('STANDARD ROOM LAND VIEW');
    expect(price.hotel).toEqual([]);
    expect(price.flight).toEqual([]);
    for (const amount of row.prices[source as keyof typeof row.prices]!)
      expect(
        price.total.find((part) => part.currencyCode === amount.currency)
          ?.amount,
      ).toBe(amount.amount);
  }
  expect(
    sales.find((sale) => JSON.parse(sale.roomCode)[2] === 2)!.prices,
  ).toEqual([
    { currencyCode: 'EUR', amount: '310.00' },
    { currencyCode: 'IRR', amount: '1018000000' },
  ]);
  expect(JSON.stringify(sales)).toBe(original);
});

it('does not borrow a double quote from another publication or board', () => {
  const sales = charterExcelSales([row], tour, hotels).map((sale) => ({
    ...sale,
    publicationId: 'pub',
  }));
  const child = sales.find((sale) =>
    sale.roomTypeName?.endsWith('کودک با تخت'),
  )!;
  expect(
    charterPassengerRates([
      { ...child, publicationId: 'other' },
      sales[1]!,
    ]).some((rate) => rate.kind === 'childWithBed'),
  ).toBe(false);
  const code = JSON.parse(sales[1]!.roomCode);
  code[4] = 'BB';
  expect(
    charterPassengerRates([
      child,
      { ...sales[1]!, roomCode: JSON.stringify(code) },
    ]).some((rate) => rate.kind === 'childWithBed'),
  ).toBe(false);
});
