import { describe, it, expect, vi } from 'vitest';
import {
  cityStayOptions,
  initialCityPricing,
  resolveCityPricing,
  hotelStayPriceChildAges,
  hotelStayPriceAdults,
  packageRoomIdentity,
  type HotelStayPriceKind,
  type PackageTourCostGridV1,
} from '@nora/contracts';
import {
  cityMenu,
  saleCombinations,
  selectionFromCode,
} from './city-stay-publication';
import { publishedHotelCosts } from './contract-hotel-cost';
import { PackageTourPricingService } from './package-tour-pricing.service';
import type { DatabaseService } from '../database/database.service';
import type { PackagePricingService } from './package-pricing.service';

const date = (day: number) => '2027-01-' + String(day).padStart(2, '0');
const destinations = [
  {
    cityId: 'KUL',
    name: 'کوالالامپور',
    nights: 4,
    checkIn: date(13),
    checkOut: date(17),
  },
  {
    cityId: 'SIN',
    name: 'سنگاپور',
    nights: 3,
    checkIn: date(17),
    checkOut: date(20),
  },
];
function example() {
  const grid = {
    version: 1,
    nights: 7,
    tour: {
      id: 'tour',
      version: 1,
      remainingCapacity: 6,
      startsOn: date(13),
      endsOn: date(20),
      branchId: 'branch',
      outboundOfferId: 'go',
      outbound: { destinationId: 'KUL', cabinClassCode: 'ECONOMY' },
      package: { hotelIds: [], details: { isCombined: true, destinations } },
    },
    destinationStays: destinations,
    missingHotelIds: [],
    missingFlightOfferIds: ['go'],
    flightPurchaseCosts: [],
    purchaseBatches: destinations.map(
      ({ cityId, checkIn, checkOut, nights }, i) => ({
        id: cityId,
        branchId: 'branch',
        cityId,
        checkIn: date(i ? 4 : 1),
        checkOut: date(i ? 29 : 30),
        flexibleNights: nights,
        currencyCode: 'EUR',
        method: 'STAY',
        rows: [0, 1].map((j) => ({
          id: cityId + j,
          batchId: cityId,
          hotelId: cityId + j,
          hotelName: cityId + j,
          brokerName: 'broker',
          roomRates: [
            {
              roomTypeId: cityId + 'room' + j,
              roomTypeName: j ? 'Deluxe' : 'Standard',
              occupancyRates: (
                [
                  'DBL',
                  'SNG',
                  'EXT ADL',
                  'CHD WB',
                  'CHD NB',
                ] as HotelStayPriceKind[]
              ).map((kind, k) => ({
                amountBasis: 'PERSON_STAY',
                exactStay: true,
                startsOn: checkIn,
                endsOnExclusive: checkOut,
                board: 'BB',
                currencyCode: 'EUR',
                composition: kind,
                adults: hotelStayPriceAdults[kind],
                childAges: hotelStayPriceChildAges(kind),
                amount: String(100 + 50 * i + 10 * j + k),
              })),
            },
          ],
        })),
      }),
    ),
  } as unknown as PackageTourCostGridV1;
  const options = cityStayOptions(grid);
  const plan = initialCityPricing(options);
  plan.pairs = [[options[0]!.key, options[2]!.key]];
  plan.rooms[0]!.sales.DBL = '110';
  plan.rooms[3]!.sales.DBL = '190';
  const saved = {
    version: 1,
    ...resolveCityPricing(options, 2, plan),
    rialRates: null,
  };
  return { grid, plan, options, saved };
}
describe('city total pricing', () => {
  it('matches each stay, not the seven nights, checks date bounds, branch and exact duration', () => {
    const { grid, options } = example();
    expect(options).toHaveLength(4);
    expect(options.map((o) => [o.checkIn, o.checkOut])).toEqual([
      [date(13), date(17)],
      [date(13), date(17)],
      [date(17), date(20)],
      [date(17), date(20)],
    ]);
    const second = grid.purchaseBatches[1]!;
    second.checkOut = date(20);
    expect(cityStayOptions(grid)).toHaveLength(4);
    second.checkOut = date(19);
    expect(cityStayOptions(grid)).toHaveLength(2);
    second.checkOut = date(29);
    second.flexibleNights = 4;
    expect(cityStayOptions(grid)).toHaveLength(2);
    second.flexibleNights = 3;
    second.branchId = 'other';
    expect(cityStayOptions(grid)).toHaveLength(2);
  });
  it('permits internal changes from the frozen version only, keeps the public pair and purchase separate', () => {
    const { saved } = example();
    const catalog = saleCombinations(saved, 'pub');
    expect(catalog).toHaveLength(5);
    expect(catalog[0]!.personSale).toEqual([
      { currencyCode: 'EUR', amount: '260.00' },
    ]);
    expect(catalog[0]!.prices[0]!.amount).toBe('520.00');
    const mixed = saleCombinations(saved, 'pub', [
      { publicationId: 'pub', indexes: [0, 3] },
    ]);
    expect(mixed).toHaveLength(10);
    const dbl = mixed[5]!;
    expect(dbl.prices[0]!.amount).toBe('600.00');
    expect(dbl.purchase[0]!.amount).toBe('520.00');
    expect(dbl.stays.map((s) => s.roomTypeName)).toEqual([
      'Standard',
      'Deluxe',
    ]);
    expect(mixed[7]!.prices[0]!.amount).toBe('864.00');
    expect(
      saleCombinations(
        saved,
        'pub',
        selectionFromCode({ publicationId: 'pub', roomCode: dbl.roomCode }),
      ),
    ).toEqual(mixed);
    expect(
      saleCombinations(saved, 'pub', [
        { publicationId: 'other', indexes: [0, 3] },
        { publicationId: 'pub', indexes: [3, 0] },
      ]),
    ).toEqual(catalog);
    expect(JSON.stringify(cityMenu('pub', saved.rooms))).not.toContain(
      'purchase',
    );
    expect(
      publishedHotelCosts(
        {
          tourDepartureId: 'tour',
          hotelIds: ['KUL0', 'SIN1'],
          items: [{ roomCode: dbl.roomCode, publicationId: 'pub' }],
        },
        new Map([
          [
            'pub',
            {
              draft: { tourDepartureId: 'tour' },
              hotelCombinations: saved,
              roomPrices: [],
            },
          ],
        ]),
      ),
    ).toEqual(dbl.purchase);
  });
  it('rejects stale, repeated, incomplete and wrong-city references and never invents missing prices', () => {
    const { options, plan } = example();
    expect(() => resolveCityPricing(options.slice(1), 2, plan)).toThrow();
    expect(() =>
      resolveCityPricing(options, 2, {
        ...plan,
        pairs: [...plan.pairs, ...plan.pairs],
      }),
    ).toThrow();
    expect(() =>
      resolveCityPricing(options, 2, {
        ...plan,
        pairs: [[options[2]!.key, options[0]!.key]],
      }),
    ).toThrow();
    delete options[2]!.purchase['CHD WB'];
    expect(() => resolveCityPricing(options, 2, plan)).toThrow();
    delete plan.rooms[2]!.sales['CHD WB'];
    expect(
      resolveCityPricing(options, 2, plan).quotes.map((q) => q.kind),
    ).not.toContain('CHD WB');
  });
  it('keeps unlike currencies separate and retains a free child and decimal accuracy', () => {
    const { options, plan } = example();
    options[2]!.currencyCode = 'USD';
    plan.rooms[0]!.sales.DBL = '120.01';
    plan.rooms[2]!.sales.DBL = '90.03';
    plan.rooms[0]!.sales['CHD WB'] = '0';
    plan.rooms[2]!.sales['CHD WB'] = '0';
    const { quotes } = resolveCityPricing(options, 2, plan);
    expect(quotes[0]!.prices).toEqual([
      { currencyCode: 'EUR', amount: '240.02' },
      { currencyCode: 'USD', amount: '180.06' },
    ]);
    expect(quotes[3]!.personSale?.map((p) => p.amount)).toEqual([
      '0.00',
      '0.00',
    ]);
  });
  it('saves and publishes one pair, quotes a different ERP choice with airfare once, and revalidates the contract', async () => {
    const { grid, plan } = example();
    let draft: Record<string, unknown> | null = null;
    let publication: Record<string, unknown> | null = null;
    const sources = vi.fn();
    const tx = {
      $queryRaw: vi.fn(),
      packagePricingTourDraft: {
        findUnique: vi.fn(async () => draft),
        create: vi.fn(
          async ({ data }) =>
            (draft = {
              ...data,
              rialConversion: null,
              hotelEvent: null,
              id: 'draft',
              version: 1,
              adjustments: [],
              updatedAt: new Date(),
            }),
        ),
        findUniqueOrThrow: vi.fn(async () => draft),
      },
      packagePricingTourCombinationSource: {
        deleteMany: vi.fn(),
        createMany: sources,
      },
      packagePricingTourPublishedVersion: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(
          async ({ data }) =>
            (publication = {
              ...data,
              publishedAt: new Date(),
              roomPrices: data.roomPrices.create,
            }),
        ),
      },
    };
    const database = {
      client: {
        $transaction: vi.fn(async (run) => run(tx)),
        packagePricingTourDraft: {
          findFirst: vi.fn(async () => draft),
          findMany: vi.fn(async () => [
            {
              ...draft,
              publications: [
                {
                  ...publication,
                  id: 'old-city-publication',
                  publishedAt: new Date(0),
                },
              ],
            },
            { ...draft, publications: [publication] },
          ]),
        },
      },
    } as unknown as DatabaseService;
    const service = new PackageTourPricingService(database, {
      tourCostGrid: vi.fn(async () => grid),
    } as unknown as PackagePricingService);
    const actor = {
      branchIds: ['branch'],
      userId: 'sales',
      permissions: ['sales.contracts.create'],
    } as never;
    const saved = await service.save(
      {
        version: 1,
        expectedVersion: 0,
        batchId: 'KUL',
        tourDepartureId: 'tour',
        cityPricing: plan,
        currencyCode: 'EUR',
        adultFlightSale: '40',
        adultFlightSaleCurrencyCode: 'EUR',
        childFlightSale: '10',
        businessUplift: '0',
        commissionPercent: '0',
        adjustments: [],
      },
      actor,
    );
    expect(saved.cityPricing).toEqual(plan);
    expect(sources.mock.calls[0]![0].data).toHaveLength(4);
    const output = await service.publish(
      'draft',
      { version: 1, expectedDraftVersion: 1, reason: 'approved' },
      actor,
    );
    expect(output.hotelCombinations).toHaveLength(5);
    const web = await service.saleCatalog('tour', actor, 'branch', true);
    expect(web.cityMenus).toBeUndefined();
    expect(web.data.length).toBeGreaterThan(0);
    expect(web.data.every((s) => s.publicationId === output.id)).toBe(true);
    expect(web.data.every((s) => s.stays?.[1]?.hotelId === 'SIN0')).toBe(true);
    const erp = await service.saleCatalog('tour', actor, 'branch', false, [
      { publicationId: output.id, indexes: [0, 3] },
    ]);
    expect(erp.cityMenus).toHaveLength(1);
    expect(erp.cityMenus?.[0]?.destinations[1]?.options).toHaveLength(2);
    const mixed = erp.data.find(
      (p) =>
        p.stays?.[1]?.hotelId === 'SIN1' &&
        packageRoomIdentity(p.roomCode)?.adults === 2 &&
        !packageRoomIdentity(p.roomCode)?.childAges.length,
    )!;
    expect(mixed.prices).toEqual([{ currencyCode: 'EUR', amount: '680.00' }]);
    expect(web.data.some((q) => q.roomCode === mixed.roomCode)).toBe(false);
    const ref = { publicationId: output.id, roomCode: mixed.roomCode };
    const serviceData = {
      metadata: {
        tourDepartureId: 'tour',
        packagePublishedSale: JSON.stringify({
          tourDepartureId: 'tour',
          items: [ref],
          prices: mixed.prices,
        }),
      },
    };
    const stays = mixed.stays!.map((s) => ({
      hotelId: s.hotelId,
      checkInDate: s.checkIn,
      checkOutDate: s.checkOut,
      rooms: [{ roomTypeId: s.roomTypeId, adults: 2, childAges: [] }],
    }));
    const input = {
      services: [serviceData],
      hotelSelection: { ...stays[0], additionalStays: stays.slice(1) },
    };
    await expect(
      service.validateContractSale(input as never, actor, 'branch', web.data),
    ).rejects.toThrow();
    await expect(
      service.validateContractSale(input as never, actor, 'branch'),
    ).rejects.toThrow();
    const internal = () =>
      service.assertContractSale(
        input as never,
        actor,
        'branch',
        undefined,
        undefined,
        'ERP',
      );
    await expect(internal()).resolves.toBeDefined();
    stays[1]!.hotelId = 'SIN0';
    await expect(internal()).rejects.toThrow();
  });
});
