import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service';
import { HotelPurchaseRatesPublicService } from './hotel-purchase-rates.public';

describe('Reservations hotel purchase public projection', () => {
  it('uses the exact departure even when its hotel choices were entered in the rate pack', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new HotelPurchaseRatesPublicService({
      client: { reservationHotelRateBatch: { findMany } },
    } as unknown as DatabaseService);
    await service.forTour(
      'branch-1',
      [],
      '2026-10-01',
      '2026-10-06',
      'departure-1',
    );
    const query = findMany.mock.calls[0]![0];
    expect(query.where).toEqual({
      branchId: 'branch-1',
      tourDepartureId: 'departure-1',
      AND: [{ OR: [{ packId: null }, { pack: { archivedAt: null } }] }],
    });
    expect(query.include.rows.where).toBeUndefined();
  });
  it('limits rates to the requested branch, tour hotels and stay window', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 'batch-1',
        version: 1,
        pack: null,
        branchId: 'branch-1',
        checkIn: new Date('2026-10-01T00:00:00.000Z'),
        checkOut: new Date('2026-10-06T00:00:00.000Z'),
        method: 'STAY',
        currency: 'EUR',
        createdAt: new Date('2026-09-15T00:00:00.000Z'),
        rows: [
          {
            id: 'rate-1',
            batchId: 'batch-1',
            hotelId: 'hotel-1',
            hotelName: 'Hotel 1',
            hotel: { name: 'Updated', englishName: 'New Hotel' },
            brokerId: 'broker-1',
            brokerName: 'Broker 1',
            base: { toString: () => '125.5' },
            factors: { double: '1', single: '1.5' },
          },
        ],
      },
    ]);
    const database = {
      client: { reservationHotelRateBatch: { findMany } },
    } as unknown as DatabaseService;
    const service = new HotelPurchaseRatesPublicService(database);
    const rows = await service.forTour(
      'branch-1',
      ['hotel-1'],
      '2026-10-01',
      '2026-10-06',
    );
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          branchId: 'branch-1',
          rows: { some: { hotelId: { in: ['hotel-1'] } } },
        }),
      }),
    );
    expect(rows).toEqual([
      expect.objectContaining({
        id: 'batch-1',
        currencyCode: 'EUR',
        rows: [
          expect.objectContaining({
            id: 'rate-1',
            hotelName: 'New Hotel',
            basePerNight: '125.5',
            hotelId: 'hotel-1',
          }),
        ],
      }),
    ]);
  });

  it('does not query rates for a tour without hotels', async () => {
    const findMany = vi.fn();
    const database = {
      client: { reservationHotelRateBatch: { findMany } },
    } as unknown as DatabaseService;
    const service = new HotelPurchaseRatesPublicService(database);
    expect(
      await service.forTour('branch-1', [], '2026-10-01', '2026-10-06'),
    ).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('treats an unloaded rate-row relation as an empty public projection', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 'batch-without-rows',
        version: 1,
        pack: null,
        branchId: 'branch-1',
        checkIn: new Date('2026-10-01T00:00:00.000Z'),
        checkOut: new Date('2026-10-06T00:00:00.000Z'),
        method: 'STAY',
        currency: 'EUR',
        createdAt: new Date('2026-09-15T00:00:00.000Z'),
      },
    ]);
    const service = new HotelPurchaseRatesPublicService({
      client: { reservationHotelRateBatch: { findMany } },
    } as unknown as DatabaseService);

    await expect(
      service.forTour('branch-1', ['hotel-1'], '2026-10-01', '2026-10-06'),
    ).resolves.toEqual([
      expect.objectContaining({ id: 'batch-without-rows', rows: [] }),
    ]);
  });

  it('exposes only the current version of an edited rate pack', async () => {
    const common = {
      branchId: 'branch-1',
      checkIn: new Date('2026-10-01T00:00:00.000Z'),
      checkOut: new Date('2026-10-06T00:00:00.000Z'),
      method: 'STAY',
      currency: 'EUR',
      createdAt: new Date('2026-09-15T00:00:00.000Z'),
      rows: [],
      pack: { currentVersion: 2 },
    };
    const findMany = vi.fn().mockResolvedValue([
      { ...common, id: 'new-batch', version: 2 },
      { ...common, id: 'old-batch', version: 1 },
    ]);
    const service = new HotelPurchaseRatesPublicService({
      client: { reservationHotelRateBatch: { findMany } },
    } as unknown as DatabaseService);
    const result = await service.forTour(
      'branch-1',
      ['hotel-1'],
      '2026-10-01',
      '2026-10-06',
    );
    expect(result.map((item) => item.id)).toEqual(['new-batch']);
  });
});

it('finds independent city rates for a departure without restricting to its id', async () => {
  const findMany = vi.fn().mockResolvedValue([]);
  const service = new HotelPurchaseRatesPublicService({
    client: { reservationHotelRateBatch: { findMany } },
  } as unknown as DatabaseService);
  await service.forTour(
    'branch-1',
    [],
    '2026-10-01',
    '2026-10-06',
    'departure-1',
    'city-1',
  );
  const query = findMany.mock.calls[0]![0];
  expect(query.where.cityId).toBe('city-1');
  expect(query.where.branchId).toBe('branch-1');
  expect(query.where.tourDepartureId).toBeUndefined();
  expect(query.where.OR).toEqual([
    {
      method: 'CHECK_IN',
      checkIn: { lte: new Date('2026-10-01T00:00:00Z') },
      checkOut: { gt: new Date('2026-10-01T00:00:00Z') },
    },
    {
      method: 'STAY',
      checkIn: { lte: new Date('2026-10-01T00:00:00Z') },
      checkOut: { gte: new Date('2026-10-06T00:00:00Z') },
    },
  ]);
});

it('exposes all rated rooms and recorded capacity alternatives without changing the chosen pricing source', async () => {
  const service = new HotelPurchaseRatesPublicService({} as never);
  const rate = (adults: number, min: number) => ({
    adults,
    childAges: [{ min, maxExclusive: 12 }],
    startsOn: '2026-10-01',
    endsOnExclusive: '2026-10-08',
    amount: '100',
  });
  const selected = {
    roomTypeId: 'suite',
    roomTypeName: 'Suite',
    occupancyRates: [rate(2, 6)],
  };
  const forTour = vi.spyOn(service, 'forTour').mockResolvedValue([
    { rows: [{ hotelId: 'hotel', roomRates: [selected] }] },
    {
      rows: [
        {
          hotelId: 'hotel',
          roomRates: [
            {
              ...selected,
              occupancyRates: [
                rate(3, 2),
                {
                  ...rate(8, 0),
                  startsOn: '2027-01-01',
                  endsOnExclusive: '2027-01-08',
                },
              ],
            },
            {
              roomTypeId: 'double',
              roomTypeName: 'Double',
              maxAdults: 2,
              maxChildren: 0,
            },
          ],
        },
      ],
    },
  ] as never);
  const rooms = await service.availableRoomRates({
    branchId: 'branch',
    hotelId: 'hotel',
    checkIn: '2026-10-02',
    checkOut: '2026-10-05',
  });
  expect(rooms.map((r) => r.roomTypeId)).toEqual(['suite', 'double']);
  expect(rooms[0]!.occupancyRates).toEqual(selected.occupancyRates);
  expect(rooms[0]!.capacityCombinations).toEqual([
    { adults: 2, childAges: [{ min: 6, maxExclusive: 12 }] },
    { adults: 3, childAges: [{ min: 2, maxExclusive: 12 }] },
  ]);
  expect(forTour).toHaveBeenCalledWith(
    'branch',
    ['hotel'],
    '2026-10-02',
    '2026-10-05',
    undefined,
    undefined,
    true,
    true,
  );
});

it('excludes exact-stay purchases from a shorter tour while keeping nightly and exact matching rows', async () => {
  const rate = {
    adults: 2,
    childAges: [],
    amount: '100',
    currencyCode: 'EUR',
    startsOn: '2026-12-23',
    endsOnExclusive: '2026-12-29',
    exactStay: true,
  };
  const batch = {
    id: 'batch',
    branchId: 'branch',
    pack: null,
    checkIn: new Date('2026-12-23'),
    checkOut: new Date('2026-12-29'),
    method: 'STAY',
    currency: 'EUR',
    createdAt: new Date(),
    rows: [
      {
        id: 'row',
        batchId: 'batch',
        hotelName: 'Hotel',
        base: 0,
        factors: {},
        roomRates: [{ roomTypeId: 'room', factor: 1, occupancyRates: [rate] }],
      },
    ],
  };
  const findMany = vi.fn().mockResolvedValue([batch]);
  const service = new HotelPurchaseRatesPublicService({
    client: { reservationHotelRateBatch: { findMany } },
  } as unknown as DatabaseService);
  const read = (start: string) =>
    service.forTour('branch', [], start, '2026-12-29', 'tour', 'city', true);
  expect(await read('2026-12-24')).toEqual([]);
  expect((await read('2026-12-23'))[0]?.rows).toHaveLength(1);
  const coveringTour = await service.forTour(
    'branch',
    [],
    '2026-12-22',
    '2026-12-29',
    'tour',
    'city',
    true,
    true,
    true,
  );
  expect(coveringTour[0]?.rows).toHaveLength(1);
  batch.rows[0]!.roomRates[0]!.occupancyRates = [{ ...rate, exactStay: false }];
  expect((await read('2026-12-24'))[0]?.rows).toHaveLength(1);
});

it('omits a superseded package even when pricing requested a hotel it used to contain', async () => {
  const common = {
    branchId: 'branch-1',
    checkIn: new Date('2026-10-01'),
    checkOut: new Date('2026-10-06'),
    method: 'STAY',
    currency: 'EUR',
    createdAt: new Date('2026-09-15'),
    rows: [],
  };
  const findMany = vi.fn().mockResolvedValue([
    {
      ...common,
      id: 'old',
      packId: 'historical',
      version: 1,
      pack: { currentVersion: 1 },
    },
    {
      ...common,
      id: 'new',
      packId: 'active',
      version: 2,
      pack: { currentVersion: 2 },
    },
  ]);
  const service = new HotelPurchaseRatesPublicService({
    client: {
      reservationHotelRateBatch: { findMany },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'active' }]),
    },
  } as unknown as DatabaseService);
  const rates = await service.forTour(
    'branch-1',
    ['hotel-1'],
    '2026-10-01',
    '2026-10-06',
  );
  expect(rates.map(({ id }) => id)).toEqual(['new']);
});

it('compares only the preceding revision for the same hotel and broker in pricing', async () => {
  const batch = {
    packId: 'pack',
    pack: { currentVersion: 3 },
    branchId: 'branch',
    method: 'STAY',
    checkIn: new Date('2026-10-01'),
    checkOut: new Date('2026-10-06'),
    createdAt: new Date(),
    currency: 'EUR',
  };
  const row = {
    hotelId: 'hotel',
    brokerId: 'broker',
    base: 120,
    currency: 'EUR',
    factors: {},
    roomRates: [],
  };
  const unchanged = { ...row, hotelId: 'unchanged' };
  const coefficient = { ...row, hotelId: 'factor', factors: { single: '1.5' } };
  const findMany = vi.fn().mockResolvedValue([
    {
      ...batch,
      id: 'active',
      version: 3,
      rows: [
        row,
        { ...row, brokerId: 'another' },
        { ...row, hotelId: 'new' },
        unchanged,
        coefficient,
      ],
    },
    {
      ...batch,
      id: 'previous',
      version: 2,
      rows: [
        { ...row, base: 100 },
        { ...row, hotelId: 'removed', hotelName: 'Old Hotel' },
        unchanged,
        { ...coefficient, factors: { single: '1.2' } },
      ],
    },
    { ...batch, id: 'older', version: 1, rows: [{ ...row, base: 50 }] },
    {
      ...batch,
      id: 'other',
      packId: 'different',
      version: 2,
      rows: [{ ...row, base: 70 }],
    },
  ]);
  const service = new HotelPurchaseRatesPublicService({
    client: {
      reservationHotelRateBatch: { findMany },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'pack' }]),
    },
  } as unknown as DatabaseService);
  const args = [
    'branch',
    [],
    '2026-10-01',
    '2026-10-06',
    undefined,
    'city',
    true,
    true,
    true,
  ] as const;
  expect((await service.forTour(...args))[0]?.rows[0]).not.toHaveProperty(
    'previousPurchase',
  );
  const [active] = await service.forTour(...args, true);
  expect(active?.rows.map((r) => r.previousPurchase?.basePerNight)).toEqual([
    '100',
    undefined,
    undefined,
    undefined,
    '120',
  ]);
  expect(active?.rows[4]?.previousPurchase?.factors.single).toBe('1.2');
  expect(active?.hotelChanges).toEqual([
    { hotelId: 'new', hotelName: undefined, kind: 'ADDED' },
    { hotelId: 'removed', hotelName: 'Old Hotel', kind: 'REMOVED' },
  ]);
});
