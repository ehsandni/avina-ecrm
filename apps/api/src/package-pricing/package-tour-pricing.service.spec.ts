import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service';
import type { PackagePricingService } from './package-pricing.service';
import { PackageTourPricingService } from './package-tour-pricing.service';
import { Prisma } from '@nora/database';
import { tourPriceFields } from '@nora/contracts';

const actor = { userId: 'sales-user', branchIds: ['branch-a'] } as never;
const grid = {
  version: 1,
  nights: 5,
  missingFlightOfferIds: ['offer-1'],
  tour: {
    id: 'tour-1',
    branchId: 'branch-a',
    startsOn: '2026-10-01',
    endsOn: '2026-10-06',
    remainingCapacity: 10,
    package: { hotelIds: ['hotel-1'] },
  },
  purchaseBatches: [
    {
      id: 'batch-1',
      currencyCode: 'EUR',
      rows: [{ id: 'rate-1', hotelId: 'hotel-1' }],
    },
  ],
};

describe('PackageTourPricingService', () => {
  it('uses six travel nights within a month-long independent hotel rate window', async () => {
    const draft = {
      id: 'draft-1',
      version: 1,
      tourDepartureId: 'tour-1',
      batchId: 'batch-1',
      updatedByUserId: 'sales-user',
      currencyCode: 'EUR',
      adultFlightSale: new Prisma.Decimal('10000000'),
      adultFlightSaleCurrencyCode: 'IRR',
      childFlightSale: new Prisma.Decimal('5000000'),
      childFlightSaleCurrencyCode: 'IRR',
      businessUplift: new Prisma.Decimal('0'),
      businessUpliftCurrencyCode: 'IRR',
      commissionPercent: new Prisma.Decimal('5'),
      familyAdults: 2,
      familyChildren: 1,
      adjustments: [
        {
          hotelRateId: 'rate-1',
          direction: 'increase',
          mode: 'percent',
          value: new Prisma.Decimal('10'),
        },
      ],
    };
    const priceFields = [
      ...tourPriceFields({
        adultFlightSale: '10000000',
        childFlightSale: '5000000',
        commissionPercent: '5',
      }),
      {
        id: 'visa',
        title: 'Visa',
        kind: 'custom' as const,
        amount: '12.50',
        currencyCode: 'GBP',
        mode: 'fixed' as const,
      },
    ];
    Object.assign(draft, { priceFields });
    const fullGrid = {
      ...grid,
      nights: 6,
      missingFlightOfferIds: [],
      tour: {
        ...grid.tour,
        version: 1,
        startsOn: '2026-10-02',
        endsOn: '2026-10-08',
        outboundOfferId: 'out',
        returnOfferId: 'back',
        outbound: { cabinClassCode: 'ECONOMY' },
        returning: { cabinClassCode: 'ECONOMY' },
      },
      purchaseBatches: [
        {
          id: 'batch-1',
          currencyCode: 'EUR',
          checkIn: '2026-10-01',
          checkOut: '2026-11-01',
          method: 'STAY',
          rows: [
            {
              id: 'rate-1',
              hotelId: 'hotel-1',
              basePerNight: '100',
              currencyCode: 'EUR',
              factors: { double: '1' },
              roomRates: [
                {
                  roomTypeId: 'double',
                  roomTypeName: 'دوتخته',
                  factor: '1',
                  maxAdults: 2,
                  maxChildren: 0,
                },
              ],
            },
          ],
        },
      ],
      flightPurchaseCosts: ['out', 'back'].map((offerId) => ({
        offerId,
        costRevisionId: offerId + '-cost',
        adultUnitCost: '4000000',
        childUnitCost: '2000000',
        currencyCode: 'IRR',
      })),
    };
    const create = vi.fn(async ({ data }) => ({
      ...data,
      roomPrices: data.roomPrices.create,
      publishedAt: new Date('2026-09-16T00:00:00Z'),
    }));
    const tx = {
      $queryRaw: vi.fn(),
      tourDeparture: {
        findMany: async () => [{ id: 'tour-1' }, { id: 'tour-2' }],
      },
      packagePricingTourDraft: { findUnique: vi.fn().mockResolvedValue(draft) },
      packagePricingTourPublishedVersion: {
        findFirst: vi.fn().mockResolvedValue(null),
        create,
      },
    };
    const database = {
      client: {
        packagePricingTourDraft: {
          findFirst: vi.fn().mockResolvedValue(draft),
        },
        $transaction: vi.fn(async (run) => run(tx)),
      },
    } as unknown as DatabaseService;
    const pricing = {
      tourCostGrid: vi.fn().mockResolvedValue(fullGrid),
    } as unknown as PackagePricingService;
    const result = await new PackageTourPricingService(
      database,
      pricing,
    ).publish(
      'draft-1',
      { version: 1, expectedDraftVersion: 1, reason: 'review' },
      actor,
    );
    expect(create.mock.calls[0]?.[0].data.publishedByUserId).toBe('sales-user');
    const double = result.roomPrices.find((row) => row.roomCode === 'double')!;
    expect(result.roomPrices).toHaveLength(1);
    expect(double.hotelPurchase).toBe('600');
    expect(double.packageSale).toBeNull();
    expect(double.currencyAmounts).toEqual([
      {
        currencyCode: 'EUR',
        purchase: '600.00',
        sale: '660.00',
        commission: '33.00',
        profit: '27.00',
      },
      {
        currencyCode: 'GBP',
        purchase: '0.00',
        sale: '12.50',
        commission: '0.63',
        profit: '11.87',
      },
      {
        currencyCode: 'IRR',
        purchase: '16000000',
        sale: '20000000',
        commission: '1000000',
        profit: '3000000',
      },
    ]);
    expect(result.roomPrices).toHaveLength(1);
    expect(result.familyChildren).toBe(1);
    expect(result.priceFields).toEqual(priceFields);
    // A group publishes with each date's own cost revision, without a partial write on a stale sibling.
    const groupDraft = { ...draft, priceSetKey: 'set' };
    const other = { ...groupDraft, id: 'draft-2', tourDepartureId: 'tour-2' };
    const peer = {
      ...fullGrid,
      tour: {
        ...fullGrid.tour,
        id: 'tour-2',
        startsOn: '2026-10-12',
        endsOn: '2026-10-18',
        outboundOfferId: 'second-out',
        returnOfferId: 'second-back',
      },
      flightPurchaseCosts: fullGrid.flightPurchaseCosts.map((cost) => ({
        ...cost,
        offerId: 'second-' + cost.offerId,
        costRevisionId: 'second-' + cost.costRevisionId,
      })),
    };
    const groupedPricing = {
      tourCostGrid: vi.fn(async (_id, _actor, peers) => {
        peers.push(peer);
        return {
          ...fullGrid,
          tour: { ...fullGrid.tour, priceGroupId: 'tour-1' },
        };
      }),
    } as unknown as PackagePricingService;
    const find = vi
      .fn()
      .mockResolvedValueOnce(groupDraft)
      .mockResolvedValueOnce(other)
      .mockResolvedValueOnce(groupDraft)
      .mockResolvedValueOnce({ ...other, priceSetKey: 'stale' });
    const grouped = new PackageTourPricingService(
      {
        client: {
          $transaction: database.client.$transaction,
          packagePricingTourDraft: { findFirst: find },
        },
      } as unknown as DatabaseService,
      groupedPricing,
    );
    const command = {
      version: 1 as const,
      expectedDraftVersion: 1,
      reason: 'group test',
    };
    await grouped.publish('draft-1', command, actor);
    expect(
      create.mock.calls
        .slice(-2)
        .map(([{ data }]) => [data.draftId, data.outboundCostRevisionId]),
    ).toEqual([
      ['draft-1', 'out-cost'],
      ['draft-2', 'second-out-cost'],
    ]);
    await expect(grouped.publish('draft-1', command, actor)).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(3);
    find.mockResolvedValueOnce({ ...groupDraft, priceSetKey: null });
    await grouped.publish('draft-1', command, actor);
    expect(create).toHaveBeenCalledTimes(4);
    expect(create.mock.calls.at(-1)?.[0].data.draftId).toBe('draft-1');
    Object.assign(draft, {
      rialConversion: { IRR: '1', EUR: '100', GBP: '200' },
    });
    const rial = await new PackageTourPricingService(database, pricing).publish(
      'draft-1',
      { version: 1, expectedDraftVersion: 1, reason: 'rial conversion' },
      actor,
    );
    expect(rial.currencyCode).toBe('IRR');
    expect(rial.roomPrices[0]?.currencyCode).toBe('IRR');
    expect(rial.roomPrices[0]?.currencyAmounts).toEqual([
      {
        currencyCode: 'IRR',
        sale: '20068500',
        purchase: '16060000',
        commission: '1003426',
        profit: '3005074',
      },
    ]);
    expect(rial.priceFields?.find((f) => f.id === 'visa')).toMatchObject({
      currencyCode: 'IRR',
      amount: '2500',
    });
  });
  it('validates the current source for the last draft editor too', async () => {
    const database = {
      client: {
        packagePricingTourDraft: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'draft-1',
            version: 1,
            updatedByUserId: 'sales-user',
            adjustments: [],
          }),
        },
      },
    } as unknown as DatabaseService;
    const pricing = {
      tourCostGrid: vi
        .fn()
        .mockRejectedValue(new BadRequestException('invalid current source')),
    } as unknown as PackagePricingService;
    const service = new PackageTourPricingService(database, pricing);
    await expect(
      service.publish(
        'draft-1',
        {
          version: 1,
          expectedDraftVersion: 1,
          reason: 'review',
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(pricing.tourCostGrid).toHaveBeenCalled();
  });

  it('rejects edits to a hotel rate outside the selected purchase batch', async () => {
    const pricing = {
      tourCostGrid: vi.fn().mockResolvedValue(grid),
    } as unknown as PackagePricingService;
    const service = new PackageTourPricingService(
      {} as DatabaseService,
      pricing,
    );
    await expect(
      service.save(
        {
          version: 1,
          expectedVersion: 0,
          tourDepartureId: 'tour-1',
          batchId: 'batch-1',
          currencyCode: 'EUR',
          adultFlightSale: '250',
          childFlightSale: '150',
          businessUplift: '40',
          commissionPercent: '10',
          adjustments: [
            {
              hotelRateId: 'outside-rate',
              direction: 'increase',
              mode: 'percent',
              value: '12',
            },
          ],
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

const saveInput = {
  version: 1 as const,
  expectedVersion: 0,
  tourDepartureId: 'tour-1',
  batchId: 'batch-1',
  currencyCode: 'EUR',
  adultFlightSale: '250',
  childFlightSale: '150',
  businessUplift: '40',
  commissionPercent: '10',
  adjustments: [],
};
it('persists dynamic fields, canonicalizes deleted defaults, and reads them back without resurrection', async () => {
  let stored: Record<string, unknown> | null = null;
  const create = vi.fn(async ({ data }) => {
    stored = { ...data, version: 1, adjustments: [], updatedAt: new Date() };
    return stored;
  });
  const update = vi.fn(async ({ data }) => {
    stored = { ...stored, ...data, version: Number(stored?.version ?? 0) + 1 };
    return stored;
  });
  const tx = {
    $queryRaw: vi.fn(),
    packagePricingTourDraft: {
      findUnique: vi.fn(async () => stored),
      create,
      update,
      findUniqueOrThrow: vi.fn(async () => stored),
    },
    packagePricingTourAdjustment: { deleteMany: vi.fn() },
  };
  const database = {
    client: {
      $transaction: vi.fn(async (run) => run(tx)),
      packagePricingTourDraft: { findFirst: vi.fn(async () => stored) },
    },
  } as unknown as DatabaseService;
  const pricing = {
    tourCostGrid: vi.fn().mockResolvedValue(grid),
  } as unknown as PackagePricingService;
  const service = new PackageTourPricingService(database, pricing);
  const priceFields = [
    {
      id: 'custom',
      title: 'Visa',
      kind: 'custom' as const,
      amount: '12.50',
      currencyCode: 'GBP',
      mode: 'fixed' as const,
    },
  ];
  const saved = await service.save(
    {
      ...saveInput,
      priceFields,
      hotelEvent: { kind: 'HALLOWEEN', hotelRateIds: ['rate-1'] },
      selectedHotelRateIds: ['rate-1'],
      roomSaleOverrides: [
        {
          hotelRateId: 'rate-1',
          roomCode: 'double',
          currencyCode: 'EUR',
          amount: '235.20',
        },
      ],
    },
    actor,
  );
  expect(saved.roomSaleOverrides?.[0]?.amount).toBe('235.20');
  expect(saved.priceFields).toEqual(priceFields);
  expect(saved.selectedHotelRateIds).toEqual(['rate-1']);
  expect(saved.adultFlightSale).toBe('0');
  expect(saved.commissionPercent).toBe('0');
  expect((await service.get('tour-1', 'batch-1', actor))?.priceFields).toEqual(
    priceFields,
  );
  const legacySave = await service.save(
    { ...saveInput, expectedVersion: 1 },
    actor,
  );
  expect(legacySave.roomSaleOverrides).toEqual(saved.roomSaleOverrides);
  expect(legacySave.hotelEvent).toEqual({
    kind: 'HALLOWEEN',
    hotelRateIds: ['rate-1'],
  });
  await expect(
    service.save(
      {
        ...saveInput,
        expectedVersion: 2,
        selectedHotelRateIds: ['rate-1'],
        hotelEvent: { kind: 'CHRISTMAS', hotelRateIds: ['other'] },
      },
      actor,
    ),
  ).rejects.toThrow();
  expect(legacySave.priceFields).toEqual(priceFields);
  expect(legacySave.selectedHotelRateIds).toEqual(['rate-1']);
  expect(legacySave.adultFlightSale).toBe('0');
  const empty = await service.save(
    {
      ...saveInput,
      expectedVersion: 2,
      priceFields: [],
      selectedHotelRateIds: [],
    },
    actor,
  );
  expect(empty.priceFields).toEqual([]);
  expect(empty.hotelEvent?.hotelRateIds).toEqual([]);
  expect(empty.selectedHotelRateIds).toEqual([]);
  expect(tourPriceFields(empty)).toEqual([]);
  const quotes = vi
    .spyOn(service, 'buyRates')
    .mockResolvedValue({ IRR: '1', EUR: '600000', GBP: '700000' });
  const converted = await service.save(
    {
      ...saveInput,
      expectedVersion: 3,
      convertToRial: true,
      selectedHotelRateIds: ['rate-1'],
      priceFields,
    },
    actor,
  );
  expect(converted.convertToRial).toBe(true);
  expect(converted.rialConversion).toEqual({
    IRR: '1',
    EUR: '600000',
    GBP: '700000',
  });
  quotes.mockResolvedValue({ IRR: '1', EUR: '900000' });
  expect(
    (await service.get('tour-1', 'batch-1', actor))?.rialConversion?.EUR,
  ).toBe('600000');
  quotes.mockResolvedValue({ IRR: '1' });
  await expect(
    service.save(
      {
        ...saveInput,
        expectedVersion: 4,
        convertToRial: true,
        selectedHotelRateIds: ['rate-1'],
      },
      actor,
    ),
  ).rejects.toThrow('EUR');
});
it('uses only the latest active approved BUY rates directed to IRR', async () => {
  const findMany = vi.fn().mockResolvedValue([
    { fromCurrency: { code: 'EUR' }, rate: new Prisma.Decimal('600000') },
    { fromCurrency: { code: 'EUR' }, rate: new Prisma.Decimal('500000') },
  ]);
  const service = new PackageTourPricingService(
    {
      client: { masterDraftExchangeRate: { findMany } },
    } as unknown as DatabaseService,
    {} as PackagePricingService,
  );
  expect(await service.buyRates()).toEqual({ IRR: '1', EUR: '600000' });
  expect(findMany.mock.calls[0]?.[0].where).toMatchObject({
    rateType: 'BUY',
    status: 'APPROVED',
    isActive: true,
    toCurrency: { code: 'IRR', isActive: true },
    validFrom: { lte: expect.any(Date) },
  });
});
it('rejects malformed dynamic fields before source or persistence access', async () => {
  const pricing = { tourCostGrid: vi.fn() } as unknown as PackagePricingService;
  const service = new PackageTourPricingService({} as DatabaseService, pricing);
  await expect(
    service.save(
      {
        ...saveInput,
        priceFields: [
          {
            id: 'bad',
            kind: 'custom',
            title: 'Visa',
            amount: '-5',
            currencyCode: 'GBP',
            mode: 'fixed',
          },
        ],
      },
      actor,
    ),
  ).rejects.toBeInstanceOf(BadRequestException);
  expect(pricing.tourCostGrid).not.toHaveBeenCalled();
});

it.each([['outside-rate'], ['rate-1', 'rate-1']])(
  'rejects invalid hotel selection %s',
  async (...ids) => {
    const service = new PackageTourPricingService(
      {} as DatabaseService,
      {
        tourCostGrid: vi.fn().mockResolvedValue(grid),
      } as unknown as PackagePricingService,
    );
    await expect(
      service.save({ ...saveInput, selectedHotelRateIds: ids }, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
  },
);
it.each([
  [true, false],
  [false, false],
  [true, true],
  [false, true],
])(
  'publishes selected compositions independently of flight payment, paid=%s footerOnly=%s',
  async (paid, footerOnly) => {
    const draft = {
      id: 'draft',
      version: 1,
      tourDepartureId: 'tour-1',
      batchId: 'batch-1',
      updatedByUserId: 'other',
      currencyCode: 'EUR',
      selectedHotelRateIds: ['rate-1'],
      hotelEvent: { kind: 'CHRISTMAS', hotelRateIds: ['rate-1'] },
      ...(footerOnly
        ? {
            selectedRoomKeys: ['single', 'double', 'doubleChild'].map((code) =>
              JSON.stringify(['rate-1', code]),
            ),
          }
        : {}),
      roomSaleOverrides: [
        {
          hotelRateId: 'rate-1',
          roomCode: 'double',
          currencyCode: 'EUR',
          amount: '650',
        },
      ],
      adultFlightSale: new Prisma.Decimal(100),
      childFlightSale: new Prisma.Decimal(50),
      businessUplift: new Prisma.Decimal(0),
      commissionPercent: new Prisma.Decimal(0),
      adultFlightSaleCurrencyCode: 'EUR',
      childFlightSaleCurrencyCode: 'EUR',
      businessUpliftCurrencyCode: 'EUR',
      adjustments: [],
    };
    const fullGrid = {
      ...grid,
      missingFlightOfferIds: paid ? [] : ['out'],
      tour: {
        ...grid.tour,
        version: 1,
        outboundOfferId: 'out',
        outbound: { cabinClassCode: 'ECONOMY' },
      },
      purchaseBatches: [
        {
          id: 'batch-1',
          currencyCode: 'EUR',
          checkIn: '2026-10-01',
          checkOut: '2026-11-01',
          method: 'STAY',
          rows: ['rate-1', 'unchecked'].map((id) => ({
            id,
            basePerNight: '100',
            currencyCode: 'EUR',
            factors: { single: '1', double: '2', doubleChild: '2.5' },
            roomRates: [],
          })),
        },
      ],
      flightPurchaseCosts: paid
        ? [
            {
              offerId: 'out',
              costRevisionId: 'cost',
              adultUnitCost: '60',
              childUnitCost: '30',
              currencyCode: 'EUR',
            },
          ]
        : [],
    };
    const create = vi.fn(async ({ data }) => ({
      ...data,
      publishedAt: new Date(),
      roomPrices: data.roomPrices.create,
    }));
    const tx = {
      $queryRaw: vi.fn(),
      packagePricingTourDraft: { findUnique: vi.fn().mockResolvedValue(draft) },
      packagePricingTourPublishedVersion: {
        findFirst: vi.fn().mockResolvedValue(null),
        create,
      },
    };
    const service = new PackageTourPricingService(
      {
        client: {
          packagePricingTourDraft: {
            findFirst: vi.fn().mockResolvedValue(draft),
          },
          $transaction: vi.fn(async (run) => run(tx)),
        },
      } as unknown as DatabaseService,
      {
        tourCostGrid: vi.fn().mockResolvedValue(fullGrid),
      } as unknown as PackagePricingService,
    );
    const result = await service.publish(
      'draft',
      { version: 1, expectedDraftVersion: 1, reason: 'review' },
      actor,
    );
    expect(result.outboundCostRevisionId).toBe(paid ? 'cost' : null);
    if (!paid && !footerOnly)
      expect(
        result.roomPrices.every((p) =>
          p.currencyAmounts?.every(
            (c) => c.purchase === null && c.profit === null,
          ),
        ),
      ).toBe(true);
    expect(result.hotelEvent).toEqual(draft.hotelEvent);
    expect(result.selectedHotelRateIds).toEqual(['rate-1']);
    expect(result.roomPrices).toHaveLength(3);
    expect(
      result.roomPrices.every((price) => price.hotelRateId === 'rate-1'),
    ).toBe(true);
    expect(
      result.roomPrices.find((price) => price.roomCode === 'double'),
    ).toMatchObject({
      hotelPurchase: '500',
      packageSale: '650.00',
      roomTypeName: 'double',
    });
    expect(
      result.roomPrices.find((price) => price.roomCode === 'doubleChild'),
    ).toMatchObject({
      hotelPurchase: '250',
      packageSale: footerOnly ? '250.00' : '300.00',
    });
    if (footerOnly) {
      expect(
        result.roomPrices.every((p) =>
          p.currencyAmounts?.every((c) => c.commission === '0.00'),
        ),
      ).toBe(true);
      expect(result.adultFlightSale).toBe('100');
      expect(result.childFlightSale).toBe('50');
    }
    Object.assign(draft, { rialConversion: { IRR: '1', EUR: '100' } });
    const rial = await service.publish(
      'draft',
      { version: 1, expectedDraftVersion: 1, reason: 'rial' },
      actor,
    );
    expect(
      rial.roomPrices.every(
        (p) =>
          p.currencyCode === 'IRR' &&
          p.currencyAmounts?.every((c) => c.currencyCode === 'IRR'),
      ),
    ).toBe(true);
    expect(
      rial.roomPrices.find((p) => p.roomCode === 'double')?.packageSale,
    ).toBe('65000');
    expect(rial.adultFlightSaleCurrencyCode).toBe('IRR');
    expect(rial.adultFlightSale).toBe('10000');
    Object.assign(draft, { selectedHotelRateIds: [] });
    await expect(
      service.publish(
        'draft',
        { version: 1, expectedDraftVersion: 1, reason: 'review' },
        actor,
      ),
    ).rejects.toThrow('هتل‌های منتخب');
    expect(create).toHaveBeenCalledTimes(2);
  },
);

it('lists current charter Excel prices alongside native website publication candidates', async () => {
  const departure = (id: string, tourVersion: number, definition = {}) => ({
    id,
    version: 3,
    package: { definition },
    excelPriceVersions: [{ tourVersion }],
  });
  const findMany = vi
    .fn()
    .mockResolvedValue([
      departure('charter', 3),
      departure('shared', 3),
      departure('stale', 2),
      departure('draft', 3, { publicationStatus: 'DRAFT' }),
      departure('floating', 3, { details: { isFloating: true } }),
    ]);
  const database = {
    client: {
      tourDeparture: { findMany },
      packagePricingTourDraft: {
        findMany: vi.fn().mockResolvedValue([
          {
            tourDepartureId: 'native',
            tour: { version: 2 },
            publications: [{ tourVersion: 2 }],
          },
          {
            tourDepartureId: 'shared',
            tour: { version: 3 },
            publications: [{ tourVersion: 3 }],
          },
        ]),
      },
    },
  };
  const service = new PackageTourPricingService(database as never, {} as never);
  const publisher = {
    branchIds: ['branch-a'],
    permissions: ['ticket_catalog.manage'],
  } as never;
  expect(await service.websitePublicationCandidates(publisher)).toEqual({
    data: ['native', 'shared', 'charter'],
  });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        branchId: { in: ['branch-a'] },
        isActive: true,
        isDeleted: false,
        outboundOffer: { supplyType: 'COMPANY' },
      }),
      select: expect.objectContaining({
        excelPriceVersions: {
          orderBy: { version: 'desc' },
          take: 1,
          select: { tourVersion: true },
        },
      }),
    }),
  );
});

it('saves one flight rate and the same room sale for different source IDs in one transaction', async () => {
  const peer = {
    ...grid,
    tour: { ...grid.tour, id: 'tour-2', priceGroupId: 'tour-1' },
    purchaseBatches: [
      {
        ...grid.purchaseBatches[0],
        id: 'batch-2',
        rows: [{ id: 'rate-2', hotelId: 'hotel-1' }],
      },
    ],
  };
  const pricing = {
    tourCostGrid: vi.fn(async (_id, _actor, peers) => {
      peers.push(peer);
      return {
        ...grid,
        tour: {
          ...grid.tour,
          priceGroupId: 'tour-1',
          pricePeriods: [{ id: 'tour-1' }, { id: 'tour-2' }],
        },
      };
    }),
  } as unknown as PackagePricingService;
  let saved: unknown;
  const create = vi.fn(
    async ({ data }) =>
      (saved = { ...data, version: 1, adjustments: [], updatedAt: new Date() }),
  );
  const tx = {
    $queryRaw: vi.fn(),
    tourDeparture: {
      findMany: async () => [{ id: 'tour-1' }, { id: 'tour-2' }],
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    packagePricingTourDraft: {
      findUnique: vi.fn().mockResolvedValue(null),
      create,
      findUniqueOrThrow: vi.fn(async () => saved),
    },
    packagePricingTourAdjustment: { deleteMany: vi.fn() },
  };
  const transaction = vi.fn(async (run) => run(tx));
  const service = new PackageTourPricingService(
    { client: { $transaction: transaction } } as unknown as DatabaseService,
    pricing,
  );
  await service.save(
    {
      ...saveInput,
      roomSaleOverrides: [
        {
          hotelRateId: 'rate-1',
          roomCode: 'double',
          currencyCode: 'EUR',
          amount: '420',
        },
      ],
    },
    actor,
  );
  expect(transaction).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledTimes(2);
  const [one, two] = create.mock.calls.map(([{ data }]) => data);
  expect(one.priceSetKey).toBeTruthy();
  expect(two).toMatchObject({
    priceSetKey: one.priceSetKey,
    tourDepartureId: 'tour-2',
    batchId: 'batch-2',
    roomSaleOverrides: [{ hotelRateId: 'rate-2', amount: '420.00' }],
  });
  expect(two.adultFlightSale.toString()).toBe('250');
  expect(tx.tourDeparture.updateMany).not.toHaveBeenCalled();
  await expect(
    service.save({ ...saveInput, singlePeriodGroupId: 'stale' }, actor),
  ).rejects.toThrow();
  await service.save(
    {
      ...saveInput,
      adultFlightSale: '310',
      singlePeriodGroupId: 'tour-1',
      expectedPeriodIds: ['tour-1', 'tour-2'],
    },
    actor,
  );
  expect(create).toHaveBeenCalledTimes(3);
  const single = create.mock.calls[2]![0].data;
  expect(single.priceSetKey).toBeNull();
  expect(single.adultFlightSale.toString()).toBe('310');
  expect(tx.tourDeparture.updateMany).not.toHaveBeenCalled();
});

it('lists only departures with a published hotel price available for contract sales', async () => {
  const departure = (
    id: string,
    branchId = 'branch-a',
    publicationStatus = 'PUBLISHED',
  ) => ({
    ...grid.tour,
    id,
    branchId,
    outbound: { status: 'ACTIVE' },
    package: { ...grid.tour.package, publicationStatus, hotelIds: [] },
  });
  const rows = [
    departure('no-publication'),
    departure('empty-catalog'),
    departure('no-hotel'),
    departure('no-price'),
    departure('priced-combined'),
    departure('priced-charter'),
    departure('draft', 'branch-a', 'DRAFT'),
    departure('outside-branch', 'branch-b'),
  ];
  const findMany = vi
    .fn()
    .mockResolvedValue(rows.slice(1, 6).map(({ id }) => ({ id })));
  const pricingTourDepartures = vi.fn().mockResolvedValue({ data: rows });
  const service = new PackageTourPricingService(
    { client: { tourDeparture: { findMany } } } as never,
    { pricingTourDepartures } as never,
  );
  const saleCatalog = vi
    .spyOn(service, 'saleCatalog')
    .mockImplementation(async (id) => ({
      data: (id === 'empty-catalog'
        ? []
        : [
            {
              hotelId: id === 'no-hotel' ? '' : 'hotel',
              prices:
                id === 'no-price'
                  ? []
                  : [{ currencyCode: 'USD', amount: '150' }],
            },
          ]) as never,
    }));
  const seller = {
    branchIds: ['branch-a'],
    permissions: ['sales.contracts.create'],
  } as never;
  expect(
    (await service.saleDepartures(seller)).data.map((tour) => tour.id),
  ).toEqual(['priced-combined', 'priced-charter']);
  expect(saleCatalog.mock.calls.map(([id]) => id)).toEqual([
    'empty-catalog',
    'no-hotel',
    'no-price',
    'priced-combined',
    'priced-charter',
  ]);
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        branchId: { in: ['branch-a'] },
        id: { in: rows.slice(0, 6).map(({ id }) => id) },
      }),
    }),
  );
  await expect(
    service.saleDepartures({
      branchIds: ['branch-a'],
      permissions: [],
    } as never),
  ).rejects.toThrow();
});

it('allows explicit separation without available purchase rates, checking branch and group membership', async () => {
  const tour = {
    id: 'a',
    priceGroupId: 'a',
    branchId: 'branch-a',
    packageId: 'p',
  };
  const findFirst = vi.fn().mockResolvedValue(tour);
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const tx = {
    $queryRaw: vi.fn(),
    tourDeparture: {
      findMany: async () => ['a', 'b', 'c'].map((id) => ({ id })),
      updateMany,
    },
  };
  const service = new PackageTourPricingService(
    {
      client: {
        tourDeparture: { findFirst },
        $transaction: async (write: (arg: typeof tx) => Promise<unknown>) =>
          write(tx),
      },
    } as never,
    {} as never,
  );
  const input = {
    groupId: 'a',
    periodIds: ['a', 'b', 'c'],
    selectedIds: ['b'],
  };
  await expect(
    service.detachPeriods('a', { ...input, periodIds: ['a', 'b'] }, actor),
  ).rejects.toThrow();
  await expect(
    service.detachPeriods('a', { ...input, selectedIds: ['d'] }, actor),
  ).rejects.toThrow();
  expect(updateMany).not.toHaveBeenCalled();
  await service.detachPeriods('a', input, actor);
  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        id: 'a',
        branchId: { in: ['branch-a'] },
        isDeleted: false,
        isActive: true,
      },
    }),
  );
  expect(updateMany).toHaveBeenCalledTimes(1);
  expect(updateMany.mock.calls[0]?.[0]).toMatchObject({
    where: { id: { in: ['b'] }, priceGroupId: 'a', branchId: 'branch-a' },
    data: { priceGroupId: null },
  });
});
