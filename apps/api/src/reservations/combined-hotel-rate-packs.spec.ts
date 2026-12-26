import { expect, it, vi } from 'vitest';
import type { AuthenticatedActor } from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';
import type { MasterTravelDirectory } from '../master-data/master-travel-directory';
import {
  CombinedHotelRatePacksService,
  validateCombinedHotelRatePack,
} from './combined-hotel-rate-packs';

const id = (suffix: number) =>
  `10000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const input = {
  id: id(1),
  branchId: id(2),
  expectedVersion: 0,
  firstCityId: id(3),
  secondCityId: id(4),
  title: 'Two cities',
  checkIn: '2030-01-03',
  checkOut: '2030-01-10',
  currencyCode: 'USD',
  pairs: [
    { firstHotelId: id(5), secondHotelId: id(6), total: '780.25' },
    { firstHotelId: id(5), secondHotelId: id(7), total: '865.00' },
  ],
};
const actor = {
  userId: id(10),
  branchIds: [input.branchId],
  permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
} as AuthenticatedActor;

it('archives only the matching version, preserves the row and makes repeat requests safe', async () => {
  const row = {
    branchId: input.branchId,
    archivedAt: null as Date | null,
    checkIn: new Date('2099-01-01'),
    version: 3,
  };
  const table = {
    findFirst: vi.fn(async () => ({ ...row })),
    findMany: vi.fn<(query: unknown) => Promise<never[]>>(async () => []),
    updateMany: vi.fn(async ({ where, data }) => {
      if (row.archivedAt || where.version !== row.version) return { count: 0 };
      row.archivedAt = data.archivedAt;
      row.version += data.version.increment;
      return { count: 1 };
    }),
  };
  const tx = {
    reservationCombinedHotelRatePack: table,
    auditEvent: { create: vi.fn() },
  };
  const db = {
    client: {
      ...tx,
      $transaction: async (run: (transaction: typeof tx) => unknown) => run(tx),
    },
  } as unknown as DatabaseService;
  const service = new CombinedHotelRatePacksService(
    db,
    {} as MasterTravelDirectory,
  );
  const readonlyActor = {
    ...actor,
    permissions: ['reservations.read'],
  } as AuthenticatedActor;
  await expect(
    service.archive(readonlyActor, input.id, { expectedVersion: 3 }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    service.archive(actor, input.id, { expectedVersion: 2 }),
  ).rejects.toMatchObject({ status: 409 });
  await expect(
    service.archive(actor, input.id, { expectedVersion: 3 }),
  ).resolves.toEqual({ id: input.id });
  await expect(
    service.archive(actor, input.id, { expectedVersion: 3 }),
  ).resolves.toEqual({ id: input.id });
  expect(row.archivedAt).toBeInstanceOf(Date);
  expect(row.version).toBe(4);
  expect(tx.auditEvent.create).toHaveBeenCalledOnce();
  await service.list(actor, input.branchId, 1);
  await service.forPricing(input.branchId, input.checkIn);
  expect(table.findMany).toHaveBeenCalledTimes(2);
  for (const [query] of table.findMany.mock.calls)
    expect(query).toMatchObject({
      where: { archivedAt: null, branchId: input.branchId },
    });
});

it('allows reusing a hotel in distinct pairs and rejects duplicate pairs, invalid dates and money', () => {
  expect(validateCombinedHotelRatePack(input)).toEqual(input);
  for (const invalid of [
    { ...input, pairs: [input.pairs[0], input.pairs[0]] },
    { ...input, pairs: [{ ...input.pairs[0], total: '780.251' }] },
    { ...input, checkIn: '2030-02-31', checkOut: '2030-03-04' },
    { ...input, secondCityId: input.firstCityId },
  ])
    expect(() => validateCombinedHotelRatePack(invalid)).toThrow();
});

it('stores the total per pair, validates hotels against the correct city and replays saves', async () => {
  let saved: unknown;
  let pendingRoom = false;
  const table = {
    findFirst: vi.fn(async () => saved),
    findMany: vi.fn(async () => (saved ? [saved] : [])),
    create: vi.fn(async ({ data }) => {
      saved = {
        ...data,
        firstCity: { name: 'Kuala Lumpur' },
        secondCity: { name: 'Singapore' },
      };
    }),
  };
  const transaction = {
    reservationCombinedHotelRatePack: table,
    auditEvent: { create: vi.fn() },
  };
  const db = {
    client: {
      ...transaction,
      $transaction: vi.fn(async (work) => work(transaction)),
    },
  } as unknown as DatabaseService;
  const directory = {
    cityReference: vi.fn(async (id) => ({ name: id })),
    currencyReference: vi.fn(),
    hotelRatePackReference: vi.fn(async (_city, hotelId) => ({
      hotelName: hotelId,
      availableRoomTypes:
        pendingRoom && hotelId === id(7)
          ? []
          : [
              { id: id(51), name: 'Standard' },
              ...(hotelId === id(5) ? [{ id: id(52), name: 'Suite' }] : []),
            ],
    })),
  };
  const service = new CombinedHotelRatePacksService(
    db,
    directory as unknown as MasterTravelDirectory,
  );
  await expect(
    service.save({ ...actor, branchIds: [id(11)] }, input),
  ).rejects.toMatchObject({ status: 403 });
  expect(table.findFirst).not.toHaveBeenCalled();

  const pack = await service.save(actor, input);
  expect(pack.pairs.map((pair) => pair.total)).toEqual(['780.25', '865.00']);
  expect(directory.hotelRatePackReference.mock.calls).toEqual([
    [input.firstCityId, id(5), null],
    [input.secondCityId, id(6), null],
    [input.secondCityId, id(7), null],
  ]);
  expect(await service.save(actor, input)).toEqual(pack);
  expect(transaction.auditEvent.create).toHaveBeenCalledTimes(1);
  await expect(
    service.save(actor, {
      ...input,
      expectedVersion: 0,
      title: 'Another name',
    }),
  ).rejects.toMatchObject({ status: 409 });

  directory.hotelRatePackReference.mockRejectedValueOnce(
    new Error('wrong city'),
  );
  await expect(
    service.save(actor, { ...input, expectedVersion: 1 }),
  ).rejects.toThrow('wrong city');
  expect(transaction.auditEvent.create).toHaveBeenCalledTimes(1);

  pendingRoom = true;
  const modern = {
    id: id(20),
    branchId: input.branchId,
    expectedVersion: 0,
    checkIn: '2032-02-27',
    currencyCode: 'EUR',
    destinations: [3, 4, 8].map((city, i) => ({
      cityId: id(city),
      nights: i + 1,
    })),
    rates: [
      {
        hotelIds: [id(5), id(6), id(9)],
        roomTypeIdsByHotel: { [id(5)]: id(52) },
        currencyCode: 'USD',
        total: '780.25',
      },
      {
        hotelIds: [id(5), id(7), id(9)],
        currencyCode: 'EUR',
        personPrices: {
          DBL: '100',
          SNG: '130',
          'EXT ADL': '55',
          'CHD WB': '40',
          'CHD NB': '0',
        },
      },
    ],
  };
  await expect(
    service.save(actor, {
      ...modern,
      rates: [modern.rates[0], modern.rates[0]],
    }),
  ).rejects.toMatchObject({ status: 400 });
  saved = undefined;
  await expect(
    service.save(actor, {
      ...modern,
      rates: [{ ...modern.rates[0], roomTypeIdsByHotel: { [id(6)]: id(52) } }],
    }),
  ).rejects.toMatchObject({ status: 400 });
  const updated = await service.save(actor, modern);
  expect(
    updated.itinerary?.rates[0]?.hotels.map((hotel) => hotel.roomTypeId),
  ).toEqual([id(52), id(51), id(51)]);
  expect(updated.itinerary?.rates[1]?.hotels[1]).toEqual({ name: id(7) });
  expect(await service.save(actor, modern)).toEqual(updated);
  expect(
    (await service.forPricing(input.branchId, modern.checkIn))[0]?.itinerary
      .rates[1]?.hotels[1],
  ).toEqual({ name: id(7) });
  pendingRoom = false;
  expect(
    (await service.forPricing(input.branchId, modern.checkIn))[0]?.itinerary
      .rates[1]?.hotels[1],
  ).toEqual({ name: id(7), roomTypeId: id(51), roomTypeName: 'Standard' });
  expect(
    (await service.detail(actor, modern.id)).itinerary?.rates[1]?.hotels[1],
  ).toEqual({ name: id(7) });

  expect(updated.itinerary?.rates[1]?.personPrices).toEqual(
    modern.rates[1]?.personPrices,
  );
  expect(updated.checkOut).toBe('2032-03-04');
  expect(updated.itinerary?.destinations.map(({ nights }) => nights)).toEqual([
    1, 2, 3,
  ]);
  expect(
    updated.itinerary?.rates.map(({ currencyCode }) => currencyCode),
  ).toEqual(['USD', 'EUR']);
});

it('creates separate, atomic combined rate periods with the same prices and replays the batch', async () => {
  const request = {
    id: input.id,
    expectedVersion: 0,
    branchId: input.branchId,
    checkIn: input.checkIn,
    currencyCode: input.currencyCode,
    destinations: [
      { cityId: input.firstCityId, nights: 3 },
      { cityId: input.secondCityId, nights: 2 },
    ],
    rates: [
      {
        hotelIds: [id(5), id(6)],
        roomTypeIdsByHotel: { [id(5)]: id(52) },
        currencyCode: 'USD',
        personPrices: { DBL: '300' },
      },
    ],
    additionalStays: [{ id: id(12), checkIn: '2030-01-20' }],
  };
  const makeRecord = (data: { id: string }) => ({
    ...data,
    firstCity: { name: 'Kuala Lumpur' },
    secondCity: { name: 'Singapore' },
  });
  const persisted = new Map<string, ReturnType<typeof makeRecord>>();
  const create = vi.fn();
  const audit = vi.fn();
  const table = {
    findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
      persisted.get(where.id),
    ),
  };
  const transaction = vi.fn(async (work) => {
    const staged: ReturnType<typeof makeRecord>[] = [];
    await work({
      reservationCombinedHotelRatePack: {
        create: async ({ data }: { data: { id: string } }) => {
          await create(data);
          staged.push(makeRecord(data));
        },
      },
      auditEvent: { create: audit },
    });
    for (const record of staged) persisted.set(record.id, record);
  });
  const service = new CombinedHotelRatePacksService(
    {
      client: {
        reservationCombinedHotelRatePack: table,
        $transaction: transaction,
      },
    } as unknown as DatabaseService,
    {
      cityReference: vi.fn(async (cityId) => ({ name: cityId })),
      currencyReference: vi.fn(),
      hotelRatePackReference: vi.fn(async (_city, hotelId) => ({
        hotelName: hotelId,
        availableRoomTypes: [
          { id: id(51), name: 'Standard' },
          { id: id(52), name: 'Suite' },
        ],
      })),
    } as unknown as MasterTravelDirectory,
  );
  for (const invalid of [
    { ...request, expectedVersion: 1 },
    { ...request, additionalStays: [{ id: id(12), checkIn: '2030-02-31' }] },
    { ...request, additionalStays: [{ id: id(12), checkIn: request.checkIn }] },
    {
      ...request,
      additionalStays: [{ id: request.id, checkIn: '2030-01-20' }],
    },
  ])
    await expect(service.save(actor, invalid)).rejects.toMatchObject({
      status: 400,
    });
  expect(transaction).not.toHaveBeenCalled();

  create
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('write failed'));
  await expect(service.save(actor, request)).rejects.toThrow('write failed');
  expect(persisted.size).toBe(0);
  expect(audit).not.toHaveBeenCalled();
  create.mockClear();

  const first = await service.save(actor, request);
  const second = await service.detail(actor, id(12));
  expect(first).toMatchObject({
    checkIn: '2030-01-03',
    checkOut: '2030-01-08',
  });
  expect(second).toMatchObject({
    checkIn: '2030-01-20',
    checkOut: '2030-01-25',
  });
  expect(second.itinerary).toEqual(first.itinerary);
  expect(second.itinerary?.rates[0]?.personPrices).toEqual({ DBL: '300' });
  expect(
    second.itinerary?.rates[0]?.hotels.map((hotel) => hotel.roomTypeId),
  ).toEqual([id(52), id(51)]);
  expect(create).toHaveBeenCalledTimes(2);
  expect(audit).toHaveBeenCalledTimes(2);

  expect(await service.save(actor, request)).toEqual(first);
  expect(create).toHaveBeenCalledTimes(2);
  expect(audit).toHaveBeenCalledTimes(2);

  const seasonal = {
    ...request,
    id: id(22),
    validUntil: '2030-12-25',
    additionalStays: [
      { id: id(23), checkIn: '2031-02-01', validUntil: '2031-05-01' },
    ],
  };
  for (const invalid of [
    { ...seasonal, validUntil: '2030-01-07' },
    { ...seasonal, validUntil: '2030-02-29' },
    { ...seasonal, additionalStays: request.additionalStays },
    {
      ...seasonal,
      additionalStays: [
        { ...seasonal.additionalStays[0], validUntil: '2031-02-05' },
      ],
    },
  ])
    await expect(service.save(actor, invalid)).rejects.toMatchObject({
      status: 400,
    });
  expect(create).toHaveBeenCalledTimes(2);
  const window = await service.save(actor, seasonal);
  expect(window).toMatchObject({ flexibleNights: 5, checkOut: '2030-12-25' });
  expect(await service.detail(actor, id(23))).toMatchObject({
    flexibleNights: 5,
    checkIn: '2031-02-01',
    checkOut: '2031-05-01',
    itinerary: window.itinerary,
  });
  expect(await service.save(actor, seasonal)).toEqual(window);
  expect(create).toHaveBeenCalledTimes(4);
});
