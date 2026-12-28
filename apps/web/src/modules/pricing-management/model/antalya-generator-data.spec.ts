import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import {
  antalyaGeneratorData,
  antalyaArea,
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
      hotelName: 'Crystal De Luxe Comfort Collection',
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
    hotelEvent: { kind: 'CHRISTMAS', hotelRateIds: ['hotel'] },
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
  expect(result.groups[0]!.hotels[0]!.eventKind).toBe('CHRISTMAS');
  expect(result.groups[0]!.hotels[0]!.city).toBe('Kemer');
  expect(result.groups[0]!.prices.double!.parts).toEqual(
    expect.arrayContaining([
      { currencyCode: 'EUR', amount: '1080' },
      { currencyCode: 'IRR', amount: '500000000' },
    ]),
  );
  expect(result.groups[0]!.prices.child!.parts).toEqual(
    expect.arrayContaining([
      { currencyCode: 'EUR', amount: '464' },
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

it.each(['WITHOUT_BED', 'WITHOUT_BED_FLIGHT_INCLUDED'] as const)(
  'separates child airfare once and preserves bundled amounts for %s',
  (childFare) => {
    const childFlight = '1600000';
    const publication = {
      id: 'published',
      currencyCode: 'EUR',
      selectedHotelRateIds: ['hotel'],
      priceFields: [
        {
          id: 'child',
          kind: 'childFlight',
          title: 'Child flight',
          mode: 'fixed',
          amount: childFlight,
          currencyCode: 'IRR',
        },
      ],
      roomPrices: [
        {
          hotelRateId: 'hotel',
          roomTypeName: 'Standard',
          currencyCode: 'EUR',
          roomCode: JSON.stringify([
            2,
            'room',
            0,
            [[2, 6]],
            'BB · کودک بدون تخت',
          ]),
          currencyAmounts: [
            {
              sale: '10.00',
              currencyCode: 'EUR',
              priceBasis: 'HOTEL_ONLY',
              childFare,
            },
            ...(childFare === 'WITHOUT_BED_FLIGHT_INCLUDED'
              ? [
                  {
                    sale: childFlight,
                    currencyCode: 'IRR',
                    priceBasis: 'HOTEL_ONLY',
                    childFare,
                  },
                ]
              : []),
          ],
        },
      ],
    } as unknown as PackageTourPublicationV1;
    const context: {
      window?: unknown;
      PackagePricingBridge?: {
        normalize: (data: unknown) => {
          cards: Record<string, { value: string }>;
          groups: {
            hotels: { hotel: string }[];
            prices: { small: { parts: unknown[] } };
          }[];
        };
      };
    } = {};
    context.window = context;
    for (const script of ['charter-input.js', 'pricing-bridge.js'])
      runInNewContext(
        readFileSync('public/package-generator/' + script, 'utf8'),
        context,
      );
    const poster = context.PackagePricingBridge!.normalize(
      antalyaGeneratorData(grid, batch, publication),
    );
    expect(poster.groups[0]!.hotels[0]!.hotel).toBe(
      'CRYSTAL DELUXE COMFORT COLLECTION',
    );
    expect(poster.groups[0]!.prices.small.parts).toEqual([
      { currencyCode: 'EUR', amount: '10' },
      ...(childFare === 'WITHOUT_BED_FLIGHT_INCLUDED'
        ? [{ currencyCode: 'IRR', amount: childFlight }]
        : []),
    ]);
    if (childFare === 'WITHOUT_BED')
      expect(poster.cards.childFlight).toMatchObject({
        label: 'هزینه پرواز کودک',
        value: childFlight,
      });
    else expect(poster.cards.childFlight).toBeUndefined();
  },
);

it('keeps Antalya hotel regions and stars for every workbook bridge version', () => {
  for (const version of [1, 2, 3]) {
    const context = {
      window: {} as {
        PackagePricingBridge: {
          normalize: (data: unknown) => {
            groups: { hotels: { city: string; stars: string }[] }[];
          };
        };
      },
    };
    runInNewContext(
      readFileSync('public/package-generator/pricing-bridge.js', 'utf8'),
      context,
    );
    const data = context.window.PackagePricingBridge.normalize({
      version,
      sourceId: 'area',
      title: 'Antalya',
      date: '',
      duration: '6',
      priceKeys: ['double'],
      groups: [
        {
          hotels: [
            {
              hotel: 'Hotel',
              room: 'Standard',
              service: 'UALL',
              city: 'Lara',
              stars: '5*',
            },
          ],
          prices: Object.fromEntries(
            ['double', 'single', 'child'].map((key) => [
              key,
              { parts: [{ currencyCode: 'EUR', amount: '100' }] },
            ]),
          ),
        },
      ],
    });
    expect(data.groups[0]!.hotels[0]).toMatchObject({
      city: 'Lara',
      stars: '5*',
    });
  }
  expect(
    antalyaArea({
      hotelName: 'Hotel',
      sourceDestination: 'Antalya',
      hotelAddress: 'Kundu, Lara',
    }),
  ).toBe('Lara');
});
