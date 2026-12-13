import { expect, it } from 'vitest';
import {
  antalyaGeneratorData,
  antalyaFlightSchedule,
} from './antalya-generator-data';
import type {
  PackageTourCostGridV1,
  PackageTourHotelPurchaseBatchV1,
  PackageTourPublicationV1,
} from '@nora/contracts';
const grid = {
  destinationName: 'آنتالیا',
  nights: 9,
  tour: {
    startsOn: '2040-01-01',
    endsOn: '2040-01-10',
    outbound: { cabinClassCode: 'ECONOMY' },
    package: { name: 'Antalya' },
  },
} as PackageTourCostGridV1;
const batch = {
  rows: [
    {
      id: 'hotel',
      hotelName: 'Hotel',
      sourceDestination: 'آنتالیا',
      hotelAddress: 'Kemer, Antalya',
      roomRates: [],
    },
  ],
} as unknown as PackageTourHotelPurchaseBatchV1;
it('uses the final child fare and half the double hotel sale while counting flights once', () => {
  const publication = {
    id: 'published',
    currencyCode: 'EUR',
    selectedHotelRateIds: ['hotel'],
    priceFields: [
      {
        id: 'adult',
        kind: 'adultFlight',
        title: 'Flight',
        mode: 'fixed',
        amount: '500000000',
        currencyCode: 'IRR',
      },
      {
        id: 'child',
        kind: 'childFlight',
        title: 'Child flight',
        mode: 'fixed',
        amount: '450000000',
        currencyCode: 'IRR',
      },
    ],
    roomPrices: [
      [2, '2160.00'],
      [1, '1620.00'],
      [0, '463.60'],
    ].map(([adults, sale]) => ({
      hotelRateId: 'hotel',
      roomTypeName: 'Standard',
      currencyCode: 'EUR',
      roomCode: JSON.stringify([
        2,
        'room',
        adults,
        adults === 0 ? [[6, 12]] : [],
        adults === 0 ? 'BB · کودک با تخت' : 'BB',
      ]),
      currencyAmounts: [
        {
          sale,
          currencyCode: 'EUR',
          priceBasis: 'HOTEL_ONLY',
          ...(adults === 0 ? { childFare: 'WITH_BED' } : {}),
        },
      ],
    })),
  } as unknown as PackageTourPublicationV1;
  const result = antalyaGeneratorData(grid, batch, publication);
  expect(result.template).toBe('antalya-niyayesh');
  expect(result.groups).toHaveLength(1);
  expect(result.groups[0]!.hotels[0]!.city).toBe('Kemer');
  expect(result.groups[0]!.prices.double!.parts).toEqual(
    expect.arrayContaining([
      { currencyCode: 'EUR', amount: '1080.00' },
      { currencyCode: 'IRR', amount: '500000000' },
    ]),
  );
  expect(result.groups[0]!.prices.child!.parts).toEqual(
    expect.arrayContaining([
      { currencyCode: 'EUR', amount: '463.60' },
      { currencyCode: 'IRR', amount: '450000000' },
    ]),
  );
  expect(result.priceFields).toEqual([]);
});

it('uses the Tehran departure day and clock for each flight on the poster', () => {
  expect(
    antalyaFlightSchedule(
      { departureAt: '2026-12-10T20:35:00Z' },
      { departureAt: '2026-12-16T00:50:00Z' },
    ),
  ).toBe('2026-12-11 00:05\n2026-12-16 04:20');
});
