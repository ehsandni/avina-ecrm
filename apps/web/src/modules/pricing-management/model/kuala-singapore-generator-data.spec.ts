import { expect, it } from 'vitest';
import {
  packageRoomCode,
  type PackageTourCostGridV1,
  type PackageTourPublicationV1,
} from '@nora/contracts';
import { kualaPairGeneratorData } from './kuala-singapore-generator-data';
import { sortPosterHotels } from './package-generator-data';

it.each([
  ['Singapore', 'سنگاپور', 'kuala-singapore-niyayesh'],
  ['Langkawi', 'لنکاوی', 'kuala-langkawi-niyayesh'],
  ['لنگکاوی', 'لنکاوی', 'kuala-langkawi-niyayesh'],
  ['Penang', 'پنانگ', 'kuala-penang-niyayesh'],
])('formats saved Kuala Lumpur hotel pairs with %s', (city, name, template) => {
  const grid = {
    destinationStays: [
      { name: city, nights: 3 },
      { name: 'Kuala Lumpur', nights: 4 },
    ],
    tour: {
      startsOn: '2027-01-02',
      endsOn: '2027-01-09',
      outbound: {
        carrierName: 'ایران ایرتور',
        departureAt: '2027-01-02T03:45:00Z',
      },
      returning: { departureAt: '2027-01-09T14:30:00Z' },
      package: {
        name: 'Custom package',
        details: { services: 'ترانسفر فرودگاهی' },
      },
    },
    purchaseBatches: [
      {
        rows: [
          { id: 'kl', starRating: 5 },
          { id: 'sg1', starRating: 4 },
          { id: 'sg2', starRating: 3 },
        ],
      },
    ],
  } as unknown as PackageTourCostGridV1;
  const quote = (sg: string, adults: number, board: string, amount: string) => {
    const childAges = board.includes('تخت')
      ? [{ min: 6, maxExclusive: 12 }]
      : [];
    const roomCode = packageRoomCode({
      roomTypeId: 'room',
      adults,
      childAges,
      board,
    });
    return {
      definition: {
        id: sg + board + adults,
        hotelGroupId: sg,
        rooms: [
          { rateId: sg, roomCode },
          { rateId: 'kl', roomCode },
        ],
      },
      roomCode,
      stays: [
        {
          hotelId: sg,
          hotelName: `SG ${sg}`,
          roomTypeId: 'room',
          roomTypeName: 'Standard',
          roomCode,
        },
        {
          hotelId: 'kl',
          hotelName: 'KL Hotel',
          roomTypeId: 'room',
          roomTypeName: 'Standard',
          roomCode,
        },
      ],
      prices: [{ amount, currencyCode: 'USD' }],
    };
  };
  const publication = {
    id: 'published',
    priceFields: [],
    hotelCombinations: [
      quote('sg1', 2, 'BB', '1520'),
      quote('sg1', 1, 'BB', '1000'),
      quote('sg1', 2, 'BB · کودک با تخت', '2290'),
      quote('sg1', 2, 'BB · کودک بدون تخت', '2060'),
      quote('sg2', 2, 'BB', '1800'),
    ],
  } as unknown as PackageTourPublicationV1;
  const result = kualaPairGeneratorData(grid, publication)!;
  expect(result.duration).toBe(`4 شب کوالالامپور + 3 شب ${name}`);
  expect(result.template).toBe(template);
  expect(result.adjustments).toBe('2027-01-02 07:15\n2027-01-09 18:00');
  expect(result.services).toBe('ترانسفر فرودگاهی');
  expect(result.groups[0]?.hotels[0]?.room).toBe('STANDARD');
  expect(result.airline).toBe('ایران ایرتور');
  expect(
    result.groups.map((group) =>
      group.hotels.map((hotel) => [hotel.hotel, hotel.stars]),
    ),
  ).toEqual([
    [
      ['KL Hotel', '5*'],
      ['SG sg1', '4*'],
    ],
    [
      ['KL Hotel', '5*'],
      ['SG sg2', '3*'],
    ],
  ]);
  expect(
    Object.fromEntries(
      Object.entries(result.groups[0]!.prices).map(([key, value]) => [
        key,
        value.parts[0]!.amount,
      ]),
    ),
  ).toEqual({
    double: '760.00',
    single: '1000.00',
    child: '770.00',
    small: '540.00',
  });
  const registered = {
    ...publication.hotelCombinations![0]!,
    definition: {
      id: 'registered',
      rooms: [],
      registeredRate: { packId: 'pack', rateId: 'registered', version: 1 },
    },
    stays: publication.hotelCombinations![0]!.stays.map((stay, index) => ({
      ...stay,
      cityName: index === 0 ? city : 'Kuala Lumpur',
      checkIn: index === 0 ? '2027-01-02' : '2027-01-05',
      checkOut: index === 0 ? '2027-01-05' : '2027-01-09',
    })),
  };
  const poster = kualaPairGeneratorData(grid, {
    ...publication,
    hotelCombinations: [
      {
        ...registered,
        kind: 'DBL',
        personSale: [{ amount: '760.00', currencyCode: 'USD' }],
      },
      {
        ...registered,
        kind: 'CHD WB',
        personSale: [{ amount: '770.00', currencyCode: 'USD' }],
      },
      {
        ...registered,
        kind: 'CHD NB',
        personSale: [{ amount: '0', currencyCode: 'USD' }],
      },
    ],
  });
  expect(poster?.groups[0]?.prices.child?.parts[0]?.amount).toBe('770.00');
  expect(poster?.groups[0]?.prices.small?.parts[0]?.amount).toBe('0');
  expect(poster?.duration).toBe(result.duration);
  expect(poster?.groups[0]?.prices.double?.parts[0]?.amount).toBe('760.00');
  const pricedPairs = [
    {
      ...registered,
      kind: 'DBL' as const,
      purchase: [{ amount: '600', currencyCode: 'USD' }],
      personSale: [{ amount: '400', currencyCode: 'USD' }],
    },
    {
      ...registered,
      definition: {
        ...registered.definition,
        id: 'cheap',
        registeredRate: {
          ...registered.definition.registeredRate,
          rateId: 'cheap',
        },
      },
      kind: 'DBL' as const,
      stays: registered.stays.map((stay, index) =>
        index === 0
          ? { ...stay, hotelId: 'cheap', hotelName: 'Cheap purchase' }
          : stay,
      ),
      purchase: [{ amount: '200', currencyCode: 'EUR' }],
      personSale: [{ amount: '900', currencyCode: 'EUR' }],
    },
  ];
  const resultWithPurchases = kualaPairGeneratorData(grid, {
    ...publication,
    hotelCombinations: pricedPairs,
  })!;
  const sorted = sortPosterHotels(resultWithPurchases.groups, {
    USD: '100',
    EUR: '140',
  });
  expect(sorted[0]?.hotels[1]?.hotel).toBe('Cheap purchase');
  expect(sorted.map((group) => group.prices.double?.parts[0]?.amount)).toEqual([
    '900',
    '400',
  ]);
});
