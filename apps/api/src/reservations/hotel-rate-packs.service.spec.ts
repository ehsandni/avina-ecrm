import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedActor } from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';
import type { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { roomKinds } from './hotel-rates.validation';
import { HotelRatePacksService } from './hotel-rate-packs.service';
import type { TourPublicService } from '../ticket-catalog/tour-public.service';

const input = () => ({
  branchId: randomUUID(),
  cityId: randomUUID(),
  checkIn: '2026-10-01',
  checkOut: '2026-10-06',
  currency: 'EUR',
  method: 'STAY',
  rows: [
    {
      hotelId: randomUUID(),
      brokerId: randomUUID(),
      base: '125.00',
      currency: 'EUR',
      factors: Object.fromEntries(roomKinds.map((kind) => [kind, '1'])),
    },
  ],
});
const actor = (branchId: string) =>
  ({
    permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
    branchIds: [branchId],
    userId: randomUUID(),
  }) as unknown as AuthenticatedActor;

it('resolves renamed hotels by id for existing rate packs', async () => {
  const data = input();
  const row = {
    ...data.rows[0]!,
    hotelName: 'Old',
    brokerName: 'Broker',
    roomRates: [],
  };
  const findFirst = vi.fn().mockResolvedValue({
    ...data,
    city: { name: 'City' },
    currentVersion: 1,
    versions: [
      {
        ...data,
        version: 1,
        checkIn: new Date(data.checkIn),
        checkOut: new Date(data.checkOut),
        rows: [
          { ...row, hotel: { name: 'New', englishName: ' Updated Hotel ' } },
          {
            ...row,
            hotelId: randomUUID(),
            hotel: { name: 'Local', englishName: '' },
          },
        ],
      },
    ],
  });
  const service = new HotelRatePacksService(
    {
      client: { reservationHotelRatePack: { findFirst } },
    } as unknown as DatabaseService,
    {} as MasterTravelDirectory,
  );
  const result = await service.detail(randomUUID(), actor(data.branchId));
  expect(result.rows.map((r) => r.hotelName)).toEqual([
    'Updated Hotel',
    'Local',
  ]);
  expect(
    findFirst.mock.calls[0]![0].include.versions.include.rows.include.hotel
      .select,
  ).toMatchObject({ name: true, englishName: true });
});

describe('versioned Reservations hotel rate packs', () => {
  it('rejects a hotel stay outside its selected departure before writing rates', async () => {
    const data = { ...input(), tourDepartureId: randomUUID() };
    const tour = {
      branchId: data.branchId,
      package: { destinationId: data.cityId },
      startsOn: '2026-10-02',
      endsOn: '2026-10-06',
    };
    const tours = { pricingDeparture: vi.fn().mockResolvedValue(tour) };
    const transaction = vi.fn();
    const service = new HotelRatePacksService(
      {
        client: {
          reservationHotelRateBatch: {
            findUnique: vi.fn().mockResolvedValue(null),
          },
          $transaction: transaction,
        },
      } as unknown as DatabaseService,
      {} as MasterTravelDirectory,
      tours as unknown as TourPublicService,
    );
    await expect(
      service.create(data, randomUUID(), actor(data.branchId)),
    ).rejects.toThrow('شهر و بازه');
    expect(tours.pricingDeparture).toHaveBeenCalledWith(data.tourDepartureId, [
      data.branchId,
    ]);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('persists the departure on the pack and immutable batch with independent row currencies', async () => {
    const data = { ...input(), tourDepartureId: randomUUID() };
    const createPack = vi.fn().mockResolvedValue({});
    const createBatch = vi.fn().mockResolvedValue({
      id: randomUUID(),
      city: { name: 'آنتالیا' },
    });
    const tx = {
      reservationHotelRatePack: { create: createPack },
      reservationHotelRateBatch: { create: createBatch },
      auditEvent: { create: vi.fn() },
    };
    const recipients = vi.fn().mockResolvedValue(['pricing-user']);
    const notify = vi.fn();
    const service = new HotelRatePacksService(
      {
        client: {
          reservationHotelRateBatch: {
            findUnique: vi.fn().mockResolvedValue(null),
          },
          $transaction: vi.fn(async (run) => run(tx)),
        },
      } as unknown as DatabaseService,
      {
        cityReference: vi.fn(),
        hotelRatePackReference: vi.fn().mockResolvedValue({
          hotelName: 'Antalya hotel',
          brokerName: 'Broker',
          brokerSource: 'BROKER',
        }),
      } as unknown as MasterTravelDirectory,
      {
        pricingDeparture: vi.fn().mockResolvedValue({
          package: { destinationId: data.cityId },
          startsOn: data.checkIn,
          endsOn: data.checkOut,
        }),
      } as unknown as TourPublicService,
      { recipients } as never,
      { createWithinTransaction: notify } as never,
    );
    await service.create(data, randomUUID(), actor(data.branchId));
    expect(recipients).toHaveBeenCalledWith(
      data.branchId,
      tx,
      '/sales/pricing/management',
    );
    expect(notify).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        recipientUserIds: ['pricing-user'],
        eventType: 'reservations.hotel-rates.updated',
        title: 'نرخ خرید هتل به‌روز شد — آنتالیا',
        entityId: createBatch.mock.results[0]!.value
          ? (await createBatch.mock.results[0]!.value).id
          : '',
      }),
    );
    expect(createPack.mock.calls[0]![0].data.tourDepartureId).toBe(
      data.tourDepartureId,
    );
    expect(createBatch.mock.calls[0]![0].data.rows.create[0]).toMatchObject({
      brokerId: null,
      registeredBrokerId: data.rows[0]!.brokerId,
    });
    expect(createBatch.mock.calls[0]![0].data.tourDepartureId).toBe(
      data.tourDepartureId,
    );
    expect(createBatch.mock.calls[0]![0].data.rows.create[0].currency).toBe(
      'EUR',
    );
  });
  it('rejects an unauthorized branch before Master Data lookup or database access', async () => {
    const directory = {
      cityReference: vi.fn(),
      hotelRatePackReference: vi.fn(),
    };
    const findUnique = vi.fn();
    const service = new HotelRatePacksService(
      {
        client: { reservationHotelRateBatch: { findUnique } },
      } as unknown as DatabaseService,
      directory as unknown as MasterTravelDirectory,
    );
    await expect(
      service.create(input(), randomUUID(), actor(randomUUID())),
    ).rejects.toThrow();
    expect(directory.cityReference).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects stale edit versions without creating a new batch', async () => {
    const data = input();
    const packId = randomUUID();
    const directory = {
      cityReference: vi.fn(),
      hotelRatePackReference: vi.fn(),
    };
    const findUnique = vi.fn().mockResolvedValue(null);
    const findFirst = vi.fn().mockResolvedValue({
      id: packId,
      branchId: data.branchId,
      currentVersion: 2,
    });
    const transaction = vi.fn();
    const service = new HotelRatePacksService(
      {
        client: {
          reservationHotelRateBatch: { findUnique },
          reservationHotelRatePack: { findFirst },
          $transaction: transaction,
        },
      } as unknown as DatabaseService,
      directory as unknown as MasterTravelDirectory,
    );
    await expect(
      service.update(
        packId,
        { ...data, expectedVersion: 1 },
        randomUUID(),
        actor(data.branchId),
      ),
    ).rejects.toThrow();
    expect(directory.cityReference).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('does not expose a pack from a branch outside the actor scope', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const service = new HotelRatePacksService(
      {
        client: {
          reservationHotelRatePack: { findFirst },
        },
      } as unknown as DatabaseService,
      {} as MasterTravelDirectory,
    );
    await expect(
      service.detail(randomUUID(), actor(randomUUID())),
    ).rejects.toThrow();
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchId: expect.any(Object) }),
      }),
    );
  });
});

it('saves brokerless packs with real null references and keeps optional input validation', async () => {
  const data = input();
  const { brokerId: previous, ...row } = data.rows[0]!;
  expect(previous).toBeTruthy();
  const createBatch = vi.fn().mockResolvedValue({ id: randomUUID() });
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    reservationHotelRatePack: { create: vi.fn() },
    reservationHotelRateBatch: { create: createBatch },
    auditEvent: { create: vi.fn() },
  };
  const directory = {
    cityReference: vi.fn(),
    hotelRatePackReference: vi
      .fn()
      .mockResolvedValue({ hotelName: 'Hotel', brokerName: '' }),
  };
  const service = new HotelRatePacksService(
    {
      client: {
        reservationHotelRateBatch: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
        $transaction: vi.fn(async (run) => run(tx)),
      },
    } as unknown as DatabaseService,
    directory as unknown as MasterTravelDirectory,
  );
  await service.create(
    { ...data, rows: [row] },
    randomUUID(),
    actor(data.branchId),
  );
  expect(directory.hotelRatePackReference).toHaveBeenCalledWith(
    data.cityId,
    row.hotelId,
    null,
    [],
  );
  expect(createBatch.mock.calls[0]![0].data.rows.create[0]).toMatchObject({
    brokerId: null,
    registeredBrokerId: null,
    brokerName: '',
  });
});

it('advances the selected period for manual and Excel saves without removing other hotels', async () => {
  const data = { ...input(), checkIn: '2099-10-01', checkOut: '2099-10-06' };
  const hotel = data.rows[0]!;
  const otherHotel = {
    ...hotel,
    hotelId: randomUUID(),
    id: 'historical-rate',
    batchId: 'first-batch',
    brokerName: 'Another broker',
    hotelName: 'Other hotel',
    registeredBrokerId: null,
    roomRates: [],
  };
  const id = randomUUID();
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([{ id }]),
    reservationHotelRatePack: {
      create: vi.fn(),
      findFirst: vi.fn().mockResolvedValue({
        id,
        currentVersion: 4,
        versions: [{ version: 4, rows: [hotel, otherHotel] }],
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    reservationHotelRateBatch: {
      create: vi.fn().mockResolvedValue({ id: 'new-batch' }),
    },
    auditEvent: { create: vi.fn() },
  };
  const service = new HotelRatePacksService(
    {
      client: {
        reservationHotelRateBatch: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
        $transaction: vi.fn(async (run) => run(tx)),
      },
    } as unknown as DatabaseService,
    {
      cityReference: vi.fn(),
      hotelRatePackReference: vi.fn().mockResolvedValue({
        hotelName: 'Updated hotel',
        brokerName: 'Broker',
        brokerSource: 'BROKER',
      }),
    } as unknown as MasterTravelDirectory,
  );
  const revised = { ...data, rows: [{ ...hotel, base: '333.00' }] };
  await expect(
    service.create(
      { ...revised, checkIn: '2000-10-01', checkOut: '2000-10-06' },
      randomUUID(),
      actor(data.branchId),
    ),
  ).rejects.toThrow('ورود');
  expect(tx.reservationHotelRatePack.updateMany).not.toHaveBeenCalled();
  expect(
    await service.create(revised, randomUUID(), actor(data.branchId)),
  ).toMatchObject({
    id,
    version: 5,
    batchId: 'new-batch',
  });
  expect(tx.reservationHotelRatePack.create).not.toHaveBeenCalled();
  expect(tx.reservationHotelRatePack.updateMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id, currentVersion: 4, archivedAt: null },
      data: expect.objectContaining({ currentVersion: 5 }),
    }),
  );
  expect(tx.reservationHotelRateBatch.create).toHaveBeenCalledWith({
    select: { id: true, city: { select: { name: true } } },
    data: expect.objectContaining({
      version: 5,
      rows: {
        create: [
          expect.objectContaining({
            hotelId: otherHotel.hotelId,
            base: '125.00',
          }),
          expect.objectContaining({ hotelId: hotel.hotelId, base: '333.00' }),
        ],
      },
    }),
  });
});
