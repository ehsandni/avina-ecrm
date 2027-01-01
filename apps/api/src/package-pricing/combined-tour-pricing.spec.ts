import { expect, it, vi } from 'vitest';
import { PackageTourPricingService } from './package-tour-pricing.service';
import {
  packageRoomCode,
  packageRoomIdentity,
  hotelChildBed,
  changePackageSale,
  registeredCombinedHotelDefinitions,
  tourPriceFields,
  type PackageTourCostGridV1,
  type AuthenticatedActor,
  type SalesContractCreateRequest,
} from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';
import { PackagePricingService } from './package-pricing.service';
import { commonPriceGrids } from './multi-period-pricing';
import { registeredCombinedHotelBatch } from './registered-combined-hotel-rates';

const actor = {
  userId: 'user',
  branchIds: ['branch'],
  permissions: ['sales.contracts.create'],
} as AuthenticatedActor;

it('uses a saved three-city rate for a flight to the third city and sells the adjusted totals in their own currencies', async () => {
  const { service, grid, input, tx } = setup();
  const destinations = [1, 2, 1].map((nights, index) => ({
    cityId: 'city-' + index,
    name: 'City ' + index,
    nights,
  }));
  grid.tour.package.details!.destinations = destinations.map(({ cityId }) => ({
    cityId,
  }));
  grid.tour.outbound.destinationId = 'city-2';
  grid.tour.outbound.departureAt = '2026-11-01T10:00:00Z';
  const pack = {
    id: 'pack',
    branchId: 'branch',
    version: 3,
    title: '',
    firstCityId: 'city-0',
    secondCityId: 'city-1',
    firstCityName: 'City 0',
    secondCityName: 'City 1',
    checkIn: '2026-10-29',
    checkOut: '2026-11-02',
    currencyCode: 'EUR',
    itinerary: {
      destinations,
      rates: ['EUR', 'USD'].map((currencyCode, index) => ({
        hotelIds: destinations.map((_, city) => `hotel-${index}-${city}`),
        currencyCode,
        total: '600.00',
        hotels: destinations.map((_, city) => ({
          name: 'Hotel ' + city,
          roomTypeId: 'room-' + city,
          roomTypeName: 'Standard',
        })),
      })),
    },
  };
  expect(
    registeredCombinedHotelBatch(grid.tour, { ...pack, branchId: 'other' }),
  ).toBeUndefined();
  expect(
    registeredCombinedHotelBatch(grid.tour, {
      ...pack,
      checkOut: '2026-10-31',
    }),
  ).toBeUndefined();
  expect(
    registeredCombinedHotelBatch(grid.tour, {
      ...pack,
      checkOut: '2026-11-01',
    }),
  ).toBeDefined();
  const batch = registeredCombinedHotelBatch(grid.tour, pack)!;
  expect(
    batch.registeredHotelRates!.rates[0]!.stays.map((stay) => [
      stay.cityId,
      stay.checkIn,
      stay.checkOut,
    ]),
  ).toEqual([
    ['city-2', '2026-11-01', '2026-11-02'],
    ['city-0', '2026-11-02', '2026-11-03'],
    ['city-1', '2026-11-03', '2026-11-05'],
  ]);
  grid.purchaseBatches = [batch];
  const hotelCombinations = registeredCombinedHotelDefinitions(batch).map(
    (definition, index) => {
      const rate = batch.registeredHotelRates!.rates[index]!;
      return {
        ...definition,
        sales: [
          {
            currencyCode: rate.currencyCode,
            amount: changePackageSale(
              rate.total,
              rate.currencyCode,
              'PERCENT',
              '10',
              'increase',
            ),
          },
        ],
      };
    },
  );
  const saved = await service.save(
    { ...input, batchId: pack.id, hotelCombinations },
    actor,
  );
  expect(
    tx.packagePricingTourDraft.create.mock.calls[0]?.[0].data,
  ).toMatchObject({ combinedPackId: pack.id });
  expect(
    tx.packagePricingTourCombinationSource.createMany,
  ).not.toHaveBeenCalled();
  const pub = await service.publish(
    saved.id,
    { version: 1, expectedDraftVersion: 1, reason: '' },
    actor,
  );
  expect(pub.hotelCombinations?.map((q) => q.prices[0])).toEqual([
    { currencyCode: 'EUR', amount: '660.00' },
    { currencyCode: 'USD', amount: '660.00' },
  ]);
  grid.purchaseBatches = [];
  const catalog = await service.saleCatalog('tour', actor);
  expect(catalog.data).toHaveLength(2);
  expect(catalog.data[0]?.prices).toEqual([
    { currencyCode: 'EUR', amount: '680.00' },
  ]);
  expect(catalog.data[0]?.stays?.map((stay) => stay.hotelId)).toEqual([
    'hotel-0-2',
    'hotel-0-0',
    'hotel-0-1',
  ]);
});
it('binds a flexible 5+3 itinerary to the tickets and publishes a single per-person total', async () => {
  const { service, grid, input } = setup();
  const destinations = [5, 3].map((nights, i) => ({
    cityId: 'city-' + i,
    name: 'City ' + i,
    nights,
  }));
  grid.tour.package.details!.destinations = destinations.map(({ cityId }) => ({
    cityId,
  }));
  grid.tour.outbound.destinationId = 'city-0';
  const pack = {
    id: 'season',
    branchId: 'branch',
    version: 1,
    title: 'Season',
    firstCityId: 'city-0',
    secondCityId: 'city-1',
    firstCityName: 'City 0',
    secondCityName: 'City 1',
    checkIn: '2030-01-01',
    checkOut: '2030-12-25',
    currencyCode: 'EUR',
    flexibleNights: 8,
    itinerary: {
      destinations,
      rates: [
        {
          hotelIds: ['hotel-0', 'hotel-1'],
          currencyCode: 'EUR',
          personPrices: { DBL: '400', SNG: '600', 'CHD WB': '200' },
          hotels: destinations.map((_, i) => ({
            name: 'Hotel ' + i,
            roomTypeId: 'room-' + i,
            roomTypeName: 'Suite',
          })),
        },
      ],
    },
  };
  const trip = (startsOn: string, endsOn: string) => {
    Object.assign(grid.tour, { startsOn, endsOn });
    grid.tour.outbound.departureAt = startsOn + 'T10:00:00Z';
    return registeredCombinedHotelBatch(grid.tour, pack);
  };
  expect(trip('2030-01-01', '2030-01-09')).toBeDefined();
  expect(trip('2030-12-17', '2030-12-25')).toBeDefined();
  expect(trip('2030-12-18', '2030-12-26')).toBeUndefined();
  expect(trip('2030-01-01', '2030-01-08')).toBeUndefined();
  expect(trip('2030-01-01', '2030-01-10')).toBeUndefined();
  const match = trip('2030-01-04', '2030-01-12')!;
  expect(
    match.registeredHotelRates!.rates[0]!.stays.map((s) => [
      s.checkIn,
      s.checkOut,
    ]),
  ).toEqual([
    ['2030-01-04', '2030-01-09'],
    ['2030-01-09', '2030-01-12'],
  ]);
  grid.nights = 8;
  grid.purchaseBatches = [match, { ...match, id: 'another' }];
  const saved = await service.save(
    {
      ...input,
      batchId: pack.id,
      hotelCombinations: registeredCombinedHotelDefinitions(match),
    },
    actor,
  );
  const pub = await service.publish(
    saved.id,
    { version: 1, expectedDraftVersion: 1, reason: '' },
    actor,
  );
  expect(
    pub.hotelCombinations?.map((item) => Number(item.purchase[0]!.amount)),
  ).toEqual([800, 600, 200]);
});

it('prices a registered five-night stay within a six-night ticket range using the purchased dates', async () => {
  const { service, grid, input } = setup();
  const destinations = [
    { cityId: 'city-0', name: 'City 0', nights: 3 },
    { cityId: 'city-1', name: 'City 1', nights: 2 },
  ];
  grid.tour.outbound.destinationId = 'city-0';
  grid.tour.outbound.departureAt = '2029-12-31T22:30:00Z';
  grid.tour.startsOn = '2030-01-01';
  grid.tour.endsOn = '2030-01-07';
  grid.tour.package.details!.destinations = destinations.map(({ cityId }) => ({
    cityId,
  }));
  grid.nights = 6;
  const pack = {
    id: 'pack',
    branchId: 'branch',
    version: 1,
    title: '',
    firstCityId: 'city-0',
    secondCityId: 'city-1',
    firstCityName: 'City 0',
    secondCityName: 'City 1',
    checkIn: '2030-01-01',
    checkOut: '2030-01-06',
    currencyCode: 'EUR',
    itinerary: {
      destinations,
      rates: [
        {
          hotelIds: ['hotel-0', 'hotel-1'],
          currencyCode: 'EUR',
          personPrices: {
            DBL: '100',
            SNG: '130',
            'EXT ADL': '55',
            'CHD WB': '40',
            'CHD NB': '0',
          },
          hotels: destinations.map((_, index) => ({
            name: 'Hotel ' + index,
            roomTypeId: 'room-' + index,
            roomTypeName: 'Standard',
          })),
        },
      ],
    },
  };
  const pending = {
    hotelIds: ['hotel-2', 'hotel-3'],
    currencyCode: 'EUR',
    personPrices: { DBL: '20', SNG: '30', 'CHD WB': '14' },
    hotels: [
      { name: 'Hotel 2', roomTypeId: 'room-2', roomTypeName: 'Standard' },
      { name: 'Hotel 3' },
    ],
  };
  expect(
    registeredCombinedHotelBatch(grid.tour, {
      ...pack,
      itinerary: { destinations, rates: [pending] },
    }),
  ).toBeUndefined();
  const overlong = {
    ...pack,
    id: 'overlong',
    itinerary: {
      ...pack.itinerary,
      destinations: [destinations[0]!, { ...destinations[1]!, nights: 4 }],
    },
  };
  const forPricing = vi.fn(async () => [
    {
      ...pack,
      itinerary: { destinations, rates: [...pack.itinerary.rates, pending] },
    },
    overlong,
  ]);
  const pricing = new PackagePricingService(
    {} as never,
    {} as never,
    {} as never,
    { pricingDeparture: vi.fn(async () => grid.tour) } as never,
    { forTour: vi.fn(async () => []) } as never,
    { paidCostsForOffers: vi.fn(async () => []) } as never,
    undefined,
    { forPricing } as never,
  );
  const loaded = await pricing.tourCostGrid(grid.tour.id, actor);
  expect(forPricing).toHaveBeenCalledWith('branch', '2030-01-01');
  expect(loaded.purchaseBatches.map(({ id }) => id)).toEqual([pack.id]);
  grid.purchaseBatches = loaded.purchaseBatches;
  const batch = grid.purchaseBatches[0]!;
  expect(batch.registeredHotelRates?.rates).toHaveLength(5);
  expect(
    batch.registeredHotelRates!.rates[0]!.stays.map(({ checkIn, checkOut }) => [
      checkIn,
      checkOut,
    ]),
  ).toEqual([
    ['2030-01-01', '2030-01-04'],
    ['2030-01-04', '2030-01-06'],
  ]);
  const hotelCombinations = registeredCombinedHotelDefinitions(batch).map(
    (definition, index) => ({
      ...definition,
      sales: [
        {
          currencyCode: 'EUR',
          amount: changePackageSale(
            batch.registeredHotelRates!.rates[index]!.total,
            'EUR',
            'AMOUNT',
            '10',
            'increase',
          ),
        },
      ],
    }),
  );
  const saved = await service.save(
    {
      ...input,
      batchId: batch.id,
      hotelCombinations,
      priceFields: input.priceFields.map((field) =>
        field.kind === 'infantFlight'
          ? { ...field, amount: '7' }
          : field.kind === 'childNoBed'
            ? { ...field, amount: '999' }
            : field,
      ),
    },
    actor,
  );
  const pub = await service.publish(
    saved.id,
    { version: 1, expectedDraftVersion: 1, reason: '' },
    actor,
  );
  expect(
    pub.hotelCombinations?.map((q) => [
      q.kind,
      q.purchase[0]?.amount,
      q.personSale?.[0]?.amount,
      q.prices[0]?.amount,
    ]),
  ).toEqual([
    ['DBL', '200.00', '110.00', '220.00'],
    ['SNG', '130', '140.00', '140.00'],
    ['EXT ADL', '255.00', '65.00', '285.00'],
    ['CHD WB', '40', '50.00', '50.00'],
    ['CHD NB', '0', '10.00', '10.00'],
  ]);
  grid.purchaseBatches = [];
  const { data } = await service.saleCatalog('tour', actor);
  expect(
    data.slice(0, 5).map((row) => {
      const identity = packageRoomIdentity(row.roomCode)!;
      return [
        identity.adults,
        hotelChildBed(identity.board),
        row.prices[0]?.amount,
      ];
    }),
  ).toEqual([
    [2, undefined, '240.00'],
    [1, undefined, '150.00'],
    [3, undefined, '315.00'],
    [2, 'WITH_BED', '295.00'],
    [2, 'WITHOUT_BED', '255.00'],
  ]);
  expect(new Set(data.map((row) => row.roomCode)).size).toBe(data.length);
  const mixed = data.find((row) => {
    const room = packageRoomIdentity(row.roomCode)!;
    return (
      room.adults === 2 &&
      room.childAges.length === 2 &&
      room.childAges.every((age) => age.min >= 2)
    );
  })!;
  expect(mixed.prices).toEqual([{ currencyCode: 'EUR', amount: '310.00' }]);
  const all = data.find((row) => {
    const room = packageRoomIdentity(row.roomCode)!;
    return room.adults === 2 && room.childAges.length === 3;
  })!;
  expect(all.prices).toEqual([{ currencyCode: 'EUR', amount: '317.00' }]);
  expect(all.stays?.map((stay) => packageRoomIdentity(stay.roomCode))).toEqual(
    [0, 1].map((i) => ({
      ...packageRoomIdentity(all.roomCode)!,
      roomTypeId: 'room-' + i,
    })),
  );
  expect((await service.saleCatalog('tour', actor)).data).toEqual(data);
  const selectedRoom = packageRoomIdentity(all.roomCode)!;
  const room = (stay: NonNullable<typeof all.stays>[number]) => ({
    roomTypeId: stay.roomTypeId,
    adults: selectedRoom.adults,
    childAges: selectedRoom.childAges.map((band) => band.min),
  });
  const quote = {
    tourDepartureId: 'tour',
    items: [{ publicationId: all.publicationId, roomCode: all.roomCode }],
    prices: all.prices,
  };
  const request = {
    passengers: [],
    services: [
      {
        metadata: {
          tourDepartureId: 'tour',
          packagePublishedSale: JSON.stringify(quote),
        },
      },
    ],
    hotelSelection: {
      hotelId: all.hotelId,
      checkInDate: all.checkIn,
      checkOutDate: all.checkOut,
      rooms: [room(all.stays![0]!)],
      additionalStays: all.stays!.slice(1).map((stay) => ({
        hotelId: stay.hotelId,
        checkInDate: stay.checkIn,
        checkOutDate: stay.checkOut,
        rooms: [room(stay)],
      })),
    },
    priceComponents: all.prices.map((price) => ({ ...price, type: 'BASE' })),
  } as unknown as SalesContractCreateRequest;
  await expect(service.validateContractSale(request, actor)).resolves.toBe(
    all.hotelId,
  );
  const tampered = {
    ...request,
    services: request.services.map((service) => ({
      ...service,
      metadata: {
        ...service.metadata,
        packagePublishedSale: JSON.stringify({
          ...quote,
          prices: [{ currencyCode: 'EUR', amount: '1' }],
        }),
      },
    })),
  };
  await expect(service.validateContractSale(tampered, actor)).rejects.toThrow(
    'قیمت فروش معتبر نیست.',
  );
  expect(data[0]?.stays?.at(-1)?.checkOut).toBe('2030-01-06');
  for (const row of data.slice(3, 5))
    expect(
      row.stays?.map((stay) => packageRoomIdentity(stay.roomCode)?.adults),
    ).toEqual([2, 2]);
});

function setup() {
  const rooms = [0, 1].map((i) => ({
    rateId: `rate-${i}`,
    roomCode: packageRoomCode({
      roomTypeId: `room-${i}`,
      adults: 2,
      childAges: [],
      board: 'BB',
    }),
  }));
  const grid = {
    version: 1,
    nights: 4,
    tour: {
      id: 'tour',
      version: 1,
      branchId: 'branch',
      startsOn: '2026-11-01',
      endsOn: '2026-11-05',
      remainingCapacity: 10,
      outboundOfferId: 'out',
      outbound: { cabinClassCode: 'ECONOMY' },
      package: {
        hotelIds: [],
        destinationId: 'city-0',
        details: {
          version: 1,
          isCombined: true,
          destinations: [
            { cityId: 'city-0', nights: 2 },
            { cityId: 'city-1', nights: 2 },
          ],
        },
      },
    },
    missingFlightOfferIds: ['out'],
    flightPurchaseCosts: [],
    purchaseBatches: [0, 1].map((i) => ({
      id: `batch-${i}`,
      branchId: 'branch',
      cityId: `city-${i}`,
      currencyCode: 'EUR',
      method: 'STAY',
      checkIn: i ? '2026-11-03' : '2026-11-01',
      checkOut: i ? '2026-11-05' : '2026-11-03',
      rows: [
        {
          id: `rate-${i}`,
          batchId: `batch-${i}`,
          hotelId: `hotel-${i}`,
          hotelName: `Hotel ${i}`,
          basePerNight: '0',
          factors: {},
          roomRates: [
            {
              roomTypeId: `room-${i}`,
              roomTypeName: `Room ${i}`,
              factor: '1',
              maxAdults: 2,
              maxChildren: 0,
              occupancyRates: [
                {
                  startsOn: '2026-11-01',
                  endsOnExclusive: '2026-11-05',
                  adults: 2,
                  childAges: [],
                  amount: String((i + 1) * 100),
                  currencyCode: 'EUR',
                  board: 'BB',
                },
              ],
            },
          ],
        },
      ],
    })),
  } as unknown as PackageTourCostGridV1;
  let draft: Record<string, unknown> | null = null;
  const publications: Record<string, unknown>[] = [];
  const create = vi.fn(async ({ data }) => {
    const p = {
      ...data,
      roomPrices: data.roomPrices.create,
      publishedAt: new Date(),
    };
    publications.push(p);
    return p;
  });
  const tx = {
    $queryRaw: vi.fn(),
    packagePricingTourCombinationSource: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    packagePricingTourDraft: {
      findUnique: vi.fn(async () => draft),
      create: vi.fn(
        async ({ data }) =>
          (draft = {
            ...data,
            rialConversion: null,
            version: 1,
            adjustments: [],
          }),
      ),
      findUniqueOrThrow: vi.fn(async () => draft),
    },
    packagePricingTourPublishedVersion: {
      findFirst: vi.fn(async () => null),
      create,
    },
  };
  const db = {
    client: {
      packagePricingTourDraft: {
        findFirst: vi.fn(async () => draft),
        findMany: vi.fn(async () =>
          draft ? [{ ...draft, publications }] : [],
        ),
      },
      $transaction: vi.fn(async (f) => f(tx)),
    },
  } as unknown as DatabaseService;
  const service = new PackageTourPricingService(db, {
    tourCostGrid: vi.fn(async () => grid),
  } as unknown as PackagePricingService);
  const input = {
    version: 1 as const,
    expectedVersion: 0,
    tourDepartureId: 'tour',
    batchId: 'batch-0',
    currencyCode: 'EUR',
    adultFlightSale: '10',
    childFlightSale: '5',
    businessUplift: '0',
    commissionPercent: '0',
    priceFields: tourPriceFields({
      currencyCode: 'EUR',
      adultFlightSale: '10',
      childFlightSale: '5',
    }),
    adjustments: [],
    hotelCombinations: [
      { id: 'combo', rooms, sales: [{ currencyCode: 'EUR', amount: '750' }] },
    ],
  };
  return { service, input, create, grid, tx };
}
it('saves independent sources, freezes one shared sale and adds airfare once across two hotels', async () => {
  const { service, input, create, grid } = setup();
  const saved = await service.save(input, actor);
  expect(saved.hotelCombinations).toEqual(input.hotelCombinations);
  const pub = await service.publish(
    saved.id,
    { version: 1, expectedDraftVersion: 1, reason: '' },
    actor,
  );
  expect(pub.roomPrices).toEqual([]);
  expect(pub.hotelCombinations?.[0]?.purchase).toEqual([
    { currencyCode: 'EUR', amount: '600.00' },
  ]);
  expect(pub.hotelCombinations?.[0]?.prices).toEqual([
    { currencyCode: 'EUR', amount: '750.00' },
  ]);
  grid.purchaseBatches = [];
  const catalog = await service.saleCatalog('tour', actor);
  expect(catalog.data).toHaveLength(1);
  const p = catalog.data[0]!;
  expect(p.prices).toEqual([{ currencyCode: 'EUR', amount: '770.00' }]);
  expect(p.stays?.map((s) => s.hotelId)).toEqual(['hotel-0', 'hotel-1']);
  expect(JSON.stringify(p)).not.toContain('600.00');
  const quote = {
    tourDepartureId: 'tour',
    items: [{ publicationId: pub.id, roomCode: p.roomCode }],
    prices: p.prices,
  };
  const request = {
    services: [
      {
        metadata: {
          tourDepartureId: 'tour',
          packagePublishedSale: JSON.stringify(quote),
        },
      },
    ],
    hotelSelection: {
      hotelId: 'hotel-0',
      checkInDate: '2026-11-01',
      checkOutDate: '2026-11-03',
      rooms: [{ roomTypeId: 'room-0', adults: 2, childAges: [] }],
      additionalStays: [
        {
          hotelId: 'hotel-1',
          checkInDate: '2026-11-03',
          checkOutDate: '2026-11-05',
          rooms: [{ roomTypeId: 'room-1', adults: 2, childAges: [] }],
        },
      ],
    },
    priceComponents: [{ type: 'BASE', currencyCode: 'EUR', amount: '770' }],
  } as unknown as SalesContractCreateRequest;
  await expect(
    service.validateContractSale(request, actor, 'branch'),
  ).resolves.toBe('hotel-0');
  const singleHotelQuote = { ...p };
  delete singleHotelQuote.stays;
  await expect(
    service.validateContractSale(request, actor, 'branch', [singleHotelQuote]),
  ).rejects.toThrow('اقامت اضافه');
  request.hotelSelection!.additionalStays![0]!.hotelId = 'forged';
  await expect(
    service.validateContractSale(request, actor, 'branch'),
  ).rejects.toThrow('مطابقت ندارد');
  expect(create).toHaveBeenCalledTimes(1);
  expect(
    create.mock.calls[0]?.[0].data.combinationSources.create.map(
      (s: { hotelRateId: string }) => s.hotelRateId,
    ),
  ).toEqual(['rate-0', 'rate-1']);
});

it('reads each city rate at its own consecutive period, including different countries', async () => {
  const { grid } = setup();
  const forTour = vi.fn(async (_branch, _hotels, _from, _to, _tour, city) =>
    grid.purchaseBatches.filter((b) => b.cityId === city),
  );
  const directory = {
    hotelRatePeriodCityNames: vi.fn(async (ids: string[]) =>
      ids.map((id) => ({
        id,
        name: id === 'city-0' ? 'Antalya' : 'Other country city',
      })),
    ),
  };
  const pricing = new PackagePricingService(
    {} as never,
    {} as never,
    {} as never,
    { pricingDeparture: vi.fn(async () => grid.tour) } as never,
    { forTour } as never,
    { paidCostsForOffers: vi.fn(async () => []) } as never,
    directory as never,
  );
  const result = await pricing.tourCostGrid('tour', actor);
  expect(forTour.mock.calls.map((c) => [c[2], c[3], c[5]])).toEqual([
    ['2026-11-01', '2026-11-03', 'city-0'],
    ['2026-11-03', '2026-11-05', 'city-1'],
  ]);
  expect(result.purchaseBatches).toHaveLength(2);
  expect(result.destinationStays?.[1]?.name).toBe('Other country city');
});
it('rejects a hotel from another destination before saving and a changed draft version before publishing', async () => {
  const { service, input, grid, tx } = setup();
  grid.purchaseBatches[1]!.cityId = 'other';
  await expect(service.save(input, actor)).rejects.toThrow();
  expect(tx.packagePricingTourDraft.create).not.toHaveBeenCalled();
  const valid = setup();
  const saved = await valid.service.save(valid.input, actor);
  await expect(
    valid.service.publish(
      saved.id,
      { version: 1, expectedDraftVersion: 2, reason: '' },
      actor,
    ),
  ).rejects.toThrow('تغییر کرده');
});

it('publishes the chosen hotel pairs independently with multiple fares under one pair', async () => {
  const { service, input, grid } = setup();
  for (const batch of grid.purchaseBatches) {
    const room = batch.rows[0]!.roomRates![0]!;
    const rates = room.occupancyRates!;
    room.occupancyRates = [
      ...rates,
      { ...rates[0]!, adults: 1, amount: '220' },
    ];
  }
  const second = grid.purchaseBatches[1]!;
  second.rows = [
    ...second.rows,
    {
      ...second.rows[0]!,
      id: 'alternate-rate',
      hotelId: 'alternate-hotel',
      hotelName: 'Alternate Hotel',
    },
  ];
  const double = input.hotelCombinations[0]!;
  const singleRooms = double.rooms.map((room, i) => ({
    ...room,
    roomCode: packageRoomCode({
      roomTypeId: `room-${i}`,
      adults: 1,
      childAges: [],
      board: 'BB',
    }),
  }));
  const groupedDouble = { ...double, hotelGroupId: 'pair-one' };
  const alternate = {
    ...double,
    id: 'alternate',
    hotelGroupId: 'pair-two',
    rooms: [
      double.rooms[0]!,
      { ...double.rooms[1]!, rateId: 'alternate-rate' },
    ],
    sales: [{ currencyCode: 'EUR', amount: '820' }],
  };
  await expect(
    service.save(
      {
        ...input,
        hotelCombinations: [
          groupedDouble,
          { ...alternate, hotelGroupId: 'pair-one' },
        ],
      },
      actor,
    ),
  ).rejects.toThrow('هتل‌های همهٔ تعرفه‌های یک ترکیب باید یکسان باشند.');
  await expect(
    service.save(
      {
        ...input,
        hotelCombinations: [
          groupedDouble,
          { ...groupedDouble, id: 'duplicate' },
        ],
      },
      actor,
    ),
  ).rejects.toThrow('تکراری است');
  const combinations = [
    groupedDouble,
    {
      id: 'single',
      hotelGroupId: 'pair-one',
      rooms: singleRooms,
      sales: [{ currencyCode: 'EUR', amount: '900' }],
    },
    alternate,
  ];
  const saved = await service.save(
    { ...input, hotelCombinations: combinations },
    actor,
  );
  expect(saved.hotelCombinations).toEqual(combinations);
  await service.publish(
    saved.id,
    { version: 1, expectedDraftVersion: 1, reason: '' },
    actor,
  );
  const catalog = await service.saleCatalog('tour', actor);
  expect(
    catalog.data.map((sale) => [
      sale.stays?.map((stay) => stay.hotelId),
      sale.prices[0]?.amount,
    ]),
  ).toEqual([
    [['hotel-0', 'hotel-1'], '770.00'],
    [['hotel-0', 'hotel-1'], '910.00'],
    [['hotel-0', 'alternate-hotel'], '840.00'],
  ]);
});

it('sells the second grouped departure with its own publication and stays without legacy price inputs', async () => {
  const { grid, input } = setup();
  const destinations = [4, 3].map((nights, i) => ({
    cityId: 'city-' + i,
    name: 'City ' + i,
    nights,
  }));
  const grids = ['2030-01-02', '2030-02-19'].map((startsOn, i) => {
    const next = structuredClone(grid);
    next.nights = 7;
    const endsOn = ['2030-01-09', '2030-02-26'][i]!;
    Object.assign(next.tour, {
      id: 'tour-' + i,
      priceGroupId: 'tour-0',
      startsOn,
      endsOn,
      outboundOfferId: 'out-' + i,
      returnOfferId: 'back-' + i,
      returning: { serviceNumber: 'B' + i, cabinClassCode: 'ECONOMY' },
    });
    Object.assign(next.tour.outbound, {
      destinationId: 'city-0',
      departureAt: startsOn + 'T10:00:00Z',
      serviceNumber: 'A' + i,
    });
    next.tour.package.details!.destinations = destinations;
    const source = registeredCombinedHotelBatch(next.tour, {
      id: 'pack-' + i,
      version: i + 1,
      branchId: 'branch',
      title: 'Tariff',
      currencyCode: 'EUR',
      firstCityId: 'city-0',
      secondCityId: 'city-1',
      firstCityName: 'City 0',
      secondCityName: 'City 1',
      checkIn: startsOn,
      checkOut: endsOn,
      flexibleNights: 7,
      itinerary: {
        destinations,
        rates: [
          {
            hotelIds: ['hotel-0', 'hotel-1'],
            currencyCode: 'EUR',
            personPrices: { DBL: '400' },
            hotels: destinations.map((_, j) => ({
              name: 'Hotel ' + j,
              roomTypeId: 'room-' + j,
              roomTypeName: 'Suite',
            })),
          },
        ],
      },
    })!;
    next.purchaseBatches = [source];
    return next;
  });
  const drafts = new Map<string, Record<string, unknown>>();
  const publications = new Map<string, Record<string, unknown>>();
  const tx = {
    $queryRaw: vi.fn(),
    tourDeparture: {
      findMany: async () => grids.map((g) => ({ id: g.tour.id })),
    },
    packagePricingTourDraft: {
      findUnique: vi.fn(async ({ where }) => drafts.get(where.id) ?? null),
      create: vi.fn(async ({ data }) => {
        const row = {
          ...data,
          rialConversion: null,
          adjustments: [],
          version: 1,
        };
        drafts.set(row.id, row);
        return row;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }) => drafts.get(where.id)),
    },
    packagePricingTourPublishedVersion: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(async ({ data }) => {
        const row = {
          ...data,
          roomPrices: data.roomPrices.create,
          publishedAt: new Date(),
        };
        publications.set(data.draftId, row);
        return row;
      }),
    },
  };
  const byDeparture = (tourId: string) =>
    [...drafts.values()].find((d) => d.tourDepartureId === tourId)!;
  const db = {
    client: {
      $transaction: vi.fn(async (run) => run(tx)),
      packagePricingTourDraft: {
        findFirst: vi.fn(async ({ where }) =>
          where.id ? drafts.get(where.id) : byDeparture(where.tourDepartureId),
        ),
        findMany: vi.fn(async ({ where }) => {
          const draft = byDeparture(where.tourDepartureId);
          return [
            { ...draft, publications: [publications.get(draft.id as string)] },
          ];
        }),
      },
    },
  };
  const service = new PackageTourPricingService(
    db as unknown as DatabaseService,
    {
      tourCostGrid: vi.fn(async (id, _actor, peers, saleOnly) => {
        const options = saleOnly ? grids : commonPriceGrids(grids);
        peers?.push(...options.filter((g) => g.tour.id !== id));
        return options.find((g) => g.tour.id === id);
      }),
    } as unknown as PackagePricingService,
  );
  const saved = await service.save(
    {
      ...input,
      tourDepartureId: 'tour-0',
      batchId: 'pack-0',
      hotelCombinations: registeredCombinedHotelDefinitions(
        grids[0]!.purchaseBatches[0]!,
      ).map((d) => ({ ...d, sales: [{ amount: '420', currencyCode: 'EUR' }] })),
    },
    actor,
  );
  const first = await service.publish(
    saved.id,
    { version: 1, expectedDraftVersion: 1, reason: 'multi-date sale' },
    actor,
  );
  expect(publications.size).toBe(2);
  const second = (await service.saleCatalog('tour-1', actor, 'branch'))
    .data[0]!;
  expect(second.publicationId).not.toBe(first.id);
  expect(second.prices).toEqual([{ currencyCode: 'EUR', amount: '860.00' }]);
  expect(second.stays?.map((stay) => [stay.checkIn, stay.checkOut])).toEqual([
    ['2030-02-19', '2030-02-23'],
    ['2030-02-23', '2030-02-26'],
  ]);
  const contract = (publicationId: string) =>
    ({
      services: [
        {
          kind: 'FLIGHT',
          metadata: {
            tourDepartureId: 'tour-1',
            packagePublishedSale: JSON.stringify({
              tourDepartureId: 'tour-1',
              items: [{ publicationId, roomCode: second.roomCode }],
              prices: second.prices,
            }),
          },
        },
      ],
      hotelSelection: {
        hotelId: 'hotel-0',
        checkInDate: '2030-02-19',
        checkOutDate: '2030-02-23',
        rooms: [{ roomTypeId: 'room-0', adults: 2, childAges: [] }],
        additionalStays: [
          {
            hotelId: 'hotel-1',
            checkInDate: '2030-02-23',
            checkOutDate: '2030-02-26',
            rooms: [{ roomTypeId: 'room-1', adults: 2, childAges: [] }],
          },
        ],
      },
      priceComponents: [
        { type: 'BASE', currencyCode: 'EUR', amount: '860' },
        { type: 'DISCOUNT', currencyCode: 'EUR', amount: '10' },
        { type: 'DISCOUNT', currencyCode: 'EUR', amount: '5' },
      ],
    }) as unknown as SalesContractCreateRequest;
  await expect(
    service.assertContractSale(contract(second.publicationId), actor, 'branch'),
  ).resolves.toBe('hotel-0');
  await expect(
    service.assertContractSale(contract(first.id), actor, 'branch'),
  ).rejects.toThrow();
});

it('retains individual sales in the draft and only publishes the chosen pair totals', async () => {
  const { service, grid, input } = setup();
  const batch = grid.purchaseBatches[0]!;
  const [first, second] = grid.purchaseBatches.map((b, i) => ({
    key: (i ? 'b' : 'a').repeat(20),
    rowId: b.rows[0]!.id,
    hotelId: b.rows[0]!.hotelId,
    hotelName: 'Hotel ' + i,
    cityId: 'city-' + i,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    roomTypeId: 'room-' + i,
    roomTypeName: 'Room',
    currencyCode: 'EUR',
    prices: { DBL: i ? '425' : '132' },
  }));
  batch.registeredHotelRates = {
    version: 1,
    rates: [],
    independent: [[first!], [second!]],
  };
  const id = first!.key + second!.key + '0';
  const staySales = {
    [first!.key + '0']: '160.50',
    [second!.key + '0']: '450',
  };
  const saved = await service.save(
    {
      ...input,
      hotelCombinations: [
        {
          id,
          rooms: [],
          registeredRate: { packId: batch.id, version: 1, rateId: id },
          staySales,
          sales: [{ amount: '610.50', currencyCode: 'EUR' }],
        },
      ],
    },
    actor,
  );
  expect(saved.hotelCombinations?.[0]?.staySales).toEqual(staySales);
  const pub = await service.publish(
    saved.id,
    { version: 1, expectedDraftVersion: 1, reason: '' },
    actor,
  );
  expect(pub.hotelCombinations).toHaveLength(1);
  expect(pub.hotelCombinations?.[0]?.definition).not.toHaveProperty(
    'staySales',
  );
  expect(pub.hotelCombinations?.[0]?.personSale?.[0]?.amount).toBe('610.50');
  expect(pub.hotelCombinations?.[0]?.purchase[0]?.amount).toBe('1114.00');
});

it('scopes copy sources to the branch and sends room identities without prices', async () => {
  const code = packageRoomCode({
    roomTypeId: 'std',
    adults: 2,
    childAges: [],
    board: '',
  });
  const findMany = vi.fn(async () => [
    {
      id: 'source',
      tourDepartureId: 'tour',
      version: 2,
      tour: {
        package: { name: 'Example' },
        startsOn: new Date('2027-01-02'),
        endsOn: new Date('2027-01-10'),
      },
      publications: [
        {
          version: 1,
          draftVersion: 1,
          hotelCombinations: [
            {
              kind: 'DBL',
              stays: ['a', 'b'].map((hotelId) => ({
                hotelId,
                roomTypeId: 'std',
              })),
            },
          ],
        },
      ],
      combinationSources: ['a', 'b'].map((hotelId) => ({
        hotelRateId: hotelId,
        hotelRate: { hotelId },
      })),
      hotelCombinations: [0, 1].map((i) => ({
        id: 'c'.repeat(40) + i,
        registeredRate: { packId: 'source' },
        sales: [{ amount: '900' }],
        rooms: ['a', 'b'].map((rateId) => ({ rateId, roomCode: code })),
      })),
    },
  ]);
  const service = new PackageTourPricingService(
    {
      client: { packagePricingTourDraft: { findMany } },
    } as unknown as DatabaseService,
    {} as PackagePricingService,
  );
  await expect(service.hotelPairSources('other', actor)).rejects.toThrow();
  expect(findMany).not.toHaveBeenCalled();
  const sources = await service.hotelPairSources('branch', actor);
  expect(sources.map((s) => s.pairs[0]?.kinds)).toEqual([
    ['DBL', 'SNG'],
    ['DBL'],
  ]);
  expect(JSON.stringify(sources)).not.toContain('900');
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({ branchId: 'branch' }),
    }),
  );
});
