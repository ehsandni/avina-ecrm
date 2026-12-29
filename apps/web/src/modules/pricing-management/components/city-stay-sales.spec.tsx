import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  type CityStayOption,
  type PackageTourCostGridV1,
  type PackageTourPublicationV1,
  initialCityPricing,
  resolveCityPricing,
} from '@nora/contracts';
import { CityStaySales, adjustCitySales } from './city-stay-sales';
import { kualaPairGeneratorData } from '../model/kuala-singapore-generator-data';
import { bannerRows } from '../model/package-generator-data';
import { tourDraftChanged } from '../model/tour-publication';

const stays = [
  {
    cityId: 'KUL',
    name: 'کوالالامپور',
    nights: 4,
    checkIn: '2027-01-13',
    checkOut: '2027-01-17',
  },
  {
    cityId: 'SIN',
    name: 'سنگاپور',
    nights: 3,
    checkIn: '2027-01-17',
    checkOut: '2027-01-20',
  },
];
const options: CityStayOption[] = stays.flatMap((stay, ordinal) =>
  ['Standard', 'Deluxe'].map((roomTypeName, j) => ({
    ...stay,
    key: stay.cityId + j,
    rateId: stay.cityId,
    batchId: stay.cityId,
    ordinal,
    brokerName: '',
    board: 'BB',
    currencyCode: 'EUR',
    cityName: stay.name,
    hotelName: 'Hotel ' + stay.cityId,
    hotelId: stay.cityId,
    roomTypeId: 'room' + j,
    roomTypeName,
    purchase: { DBL: String((ordinal + 1) * 100 + j * 10), SNG: '330' },
  })),
);
const initial = initialCityPricing(options);
initial.pairs = [
  ['KUL0', 'SIN0'],
  ['KUL1', 'SIN0'],
];
const rule = {
  city: '',
  kind: 'DBL',
  mode: 'PERCENT',
  direction: 'increase',
  amount: '10',
  currency: 'EUR',
} as const;
it('changes all doubles once or one city only and preserves independent purchase amounts', () => {
  const { value, count } = adjustCitySales(initial, options, rule);
  expect(count).toBe(4);
  expect(value.rooms.map((r) => r.sales.DBL)).toEqual([
    '110.00',
    '121.00',
    '220.00',
    '231.00',
  ]);
  expect(value.rooms[0]?.sales.SNG).toBe('330');
  const next = adjustCitySales(value, options, {
    ...rule,
    city: '1',
    mode: 'AMOUNT',
    direction: 'decrease',
  });
  expect(next.count).toBe(2);
  expect(next.value.rooms[2]?.sales.DBL).toBe('210.00');
  expect(options[2]?.purchase.DBL).toBe('200');
  expect(() =>
    adjustCitySales(value, options, {
      ...rule,
      city: '1',
      mode: 'AMOUNT',
      direction: 'decrease',
      amount: '999',
    }),
  ).toThrow();
  expect(
    tourDraftChanged({ cityPricing: initial, adjustments: [] } as never, {
      cityPricing: value,
      adjustments: [],
    }),
  ).toBe(true);
});
it('shows both dated stays, price controls and the sum of each curated pair', () => {
  const html = renderToStaticMarkup(
    <CityStaySales
      value={initial}
      options={options}
      stays={stays}
      disabled={false}
      onChange={() => {}}
    />,
  );
  expect(html).toContain('2027-01-17');
  expect(html).toContain('ترکیب‌های پیشنهادی برای بنر و سایت');
  expect(html).toContain('300 EUR');
  expect(html).toContain('310 EUR');
});
it('renders two selected room variants at the same hotels on the banner and excludes the internal-only room', () => {
  const { value } = adjustCitySales(initial, options, rule);
  const { quotes } = resolveCityPricing(options, 2, value);
  const grid = {
    destinationStays: stays,
    purchaseBatches: [],
    tour: {
      startsOn: '2027-01-13',
      endsOn: '2027-01-20',
      outbound: { carrierName: 'Test', departureAt: '2027-01-13T04:00:00Z' },
      returning: { departureAt: '2027-01-20T05:00:00Z' },
      package: { name: 'Kuala Lumpur / Singapore' },
    },
  } as unknown as PackageTourCostGridV1;
  const result = kualaPairGeneratorData(grid, {
    hotelCombinations: quotes,
    priceFields: [],
  } as unknown as PackageTourPublicationV1)!;
  expect(bannerRows(result.groups, {})).toHaveLength(2);
  expect(result.groups.map((g) => g.prices.double?.parts[0]?.amount)).toEqual([
    '330',
    '341',
  ]);
  expect(result.groups.map((g) => g.hotels[1]?.room)).toEqual([
    'STANDARD',
    'STANDARD',
  ]);
});
