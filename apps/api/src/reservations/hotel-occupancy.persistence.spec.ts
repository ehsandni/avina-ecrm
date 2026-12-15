import { describe, it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedActor } from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';
import type { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { HotelRatePacksService } from './hotel-rate-packs.service';
import { HotelPurchaseRatesPublicService } from './hotel-purchase-rates.public';
import {
  quoteHotelOccupancy,
  packageTourSelectionBatch,
  type PackageTourCostGridV1,
} from '@nora/contracts';
const tariff = {
  adults: 2,
  childAges: [{ min: 3, maxExclusive: 7 }],
  startsOn: '2026-10-01',
  endsOnExclusive: '2026-11-01',
  amount: '123.4567',
  currencyCode: 'EUR',
  board: 'BB',
  composition: '2 AD + 1 CHD',
};
const manualTariff = {
  ...tariff,
  amount: '200.00',
  saleAmount: '220.00',
  amountBasis: 'PERSON_NIGHT' as const,
  manualPricing: {
    baseAmount: '100',
    coefficient: '2',
    adjustment: { kind: 'PERCENT', value: '10' },
  },
};
const setup = (selectedTariff = tariff) => {
  const branchId = randomUUID(),
    hotelId = randomUUID(),
    roomTypeId = randomUUID();
  const raw = {
    branchId,
    cityId: randomUUID(),
    checkIn: tariff.startsOn,
    checkOut: tariff.endsOnExclusive,
    currency: 'EUR',
    method: 'STAY',
    rows: [
      {
        hotelId,
        brokerId: randomUUID(),
        base: '1',
        roomRates: [
          {
            roomTypeId,
            factor: '1',
            maxAdults: 2,
            maxChildren: 1,
            occupancyRates: [selectedTariff],
          },
        ],
      },
    ],
  };
  const actor = {
    userId: randomUUID(),
    branchIds: [branchId],
    permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
  } as unknown as AuthenticatedActor;
  const directory = {
    cityReference: vi.fn(),
    hotelRatePackReference: vi.fn().mockResolvedValue({
      hotelName: 'Synthetic Hotel',
      brokerName: 'Synthetic Broker',
      roomTypes: [{ id: roomTypeId, name: 'Standard' }],
    }),
  };
  return { raw, actor, directory, roomTypeId };
};
describe('versioned occupancy persistence and consumer compatibility', () => {
  it.each([
    manualTariff,
    { ...tariff, exactStay: true, amountBasis: 'PERSON_STAY' },
  ])(
    'creates several stays atomically with unchanged prices and new dates',
    async (rate) => {
      const { raw, actor, directory } = setup(rate);
      const findUnique = vi.fn().mockResolvedValue(null);
      const batch = vi
        .fn()
        .mockResolvedValueOnce({ id: randomUUID() })
        .mockResolvedValueOnce({ id: randomUUID() });
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        reservationHotelRatePack: { create: vi.fn() },
        reservationHotelRateBatch: { create: batch },
        auditEvent: { create: vi.fn() },
      };
      const transaction = vi.fn(async (run) => run(tx));
      const service = new HotelRatePacksService(
        {
          client: {
            reservationHotelRateBatch: { findUnique },
            $transaction: transaction,
          },
        } as unknown as DatabaseService,
        directory as unknown as MasterTravelDirectory,
      );
      const key = randomUUID();
      const second = { checkIn: '2026-12-01', checkOut: '2026-12-06' };
      const body = { pack: raw, additionalRanges: [second] };
      await expect(
        service.createRanges(
          {
            pack: raw,
            additionalRanges: [
              { checkIn: raw.checkIn, checkOut: raw.checkOut },
            ],
          },
          key,
          actor,
        ),
      ).rejects.toThrow('غیرتکراری');
      expect(transaction).not.toHaveBeenCalled();
      const result = await service.createRanges(body, key, actor);
      const [first, next] = batch.mock.calls.map(([args]) => args.data);
      expect(next.requestKey).not.toBe(first.requestKey);
      expect(next.rows.create[0].roomRates.create[0].occupancyRates).toEqual([
        { ...rate, startsOn: second.checkIn, endsOnExclusive: second.checkOut },
      ]);
      expect(tx.auditEvent.create).toHaveBeenCalledTimes(2);
      findUnique.mockResolvedValue({
        id: result.batchId,
        packId: result.id,
        version: 1,
        fingerprint: first.fingerprint,
      });
      expect(
        (await service.createRanges(body, key, actor)).idempotentReplay,
      ).toBe(true);
      expect(transaction).toHaveBeenCalledTimes(1);
    },
  );
  it.each([tariff, manualTariff])(
    'persists exact tariffs and manual metadata in audited atomic create and replay',
    async (selectedTariff) => {
      const { raw, actor, directory } = setup(selectedTariff);
      const findUnique = vi.fn().mockResolvedValue(null),
        batch = vi.fn().mockResolvedValue({ id: randomUUID() });
      const tx = {
        $queryRaw: vi.fn().mockResolvedValue([]),
        reservationHotelRatePack: { create: vi.fn() },
        reservationHotelRateBatch: { create: batch },
        auditEvent: { create: vi.fn() },
      };
      const transaction = vi.fn(async (f) => f(tx));
      const service = new HotelRatePacksService(
        {
          client: {
            reservationHotelRateBatch: { findUnique },
            $transaction: transaction,
          },
        } as unknown as DatabaseService,
        directory as unknown as MasterTravelDirectory,
      );
      const key = randomUUID(),
        result = await service.create(raw, key, actor);
      const data = batch.mock.calls[0]![0].data;
      expect(data.rows.create[0].roomRates.create[0].occupancyRates).toEqual([
        selectedTariff,
      ]);
      findUnique.mockResolvedValue({
        ...result,
        packId: result.id,
        fingerprint: data.fingerprint,
        id: result.batchId,
      });
      expect((await service.create(raw, key, actor)).idempotentReplay).toBe(
        true,
      );
      expect(transaction).toHaveBeenCalledTimes(1);
    },
  );
  it('rejects an old editor dropping existing tariffs before any database write', async () => {
    const { raw, actor, directory, roomTypeId } = setup();
    const id = randomUUID();
    const transaction = vi.fn();
    const pack = {
      id,
      branchId: raw.branchId,
      currentVersion: 1,
      versions: [
        {
          rows: [
            {
              hotelId: raw.rows[0]!.hotelId,
              roomRates: [{ roomTypeId, occupancyRates: [tariff] }],
            },
          ],
        },
      ],
    };
    const db = {
      client: {
        reservationHotelRateBatch: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
        reservationHotelRatePack: {
          findFirst: vi.fn().mockResolvedValue(pack),
        },
        $transaction: transaction,
      },
    };
    const service = new HotelRatePacksService(
      db as unknown as DatabaseService,
      directory as unknown as MasterTravelDirectory,
    );
    const old = {
      ...raw,
      expectedVersion: 1,
      rows: raw.rows.map((r) => ({
        ...r,
        roomRates: r.roomRates.map(({ occupancyRates, ...room }) => {
          void occupancyRates;
          return room;
        }),
      })),
    };
    await expect(service.update(id, old, randomUUID(), actor)).rejects.toThrow(
      'حفظ',
    );
    expect(transaction).not.toHaveBeenCalled();
    const legacy = {
      ...raw,
      expectedVersion: 1,
      rows: raw.rows.map(({ roomRates, ...r }) => {
        void roomRates;
        return { ...r, factors: { double: '1' } };
      }),
    };
    await expect(
      service.update(id, legacy, randomUUID(), actor),
    ).rejects.toThrow('قدیمی');
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each([tariff, manualTariff])(
    'projects full occupancy and manual metadata to Sales but excludes nominal factors from tour pricing',
    async (selectedTariff) => {
      const room = {
        roomTypeId: 'standard',
        roomTypeName: 'Standard',
        factor: 1,
        maxAdults: 2,
        maxChildren: 1,
        maxChildren2To6: 1,
        maxChildren6To12: 0,
        maxInfants: 0,
        occupancyRates: [selectedTariff],
      };
      const fixture = {
        id: 'batch',
        branchId: 'branch',
        version: 1,
        pack: null,
        checkIn: new Date(tariff.startsOn),
        checkOut: new Date(tariff.endsOnExclusive),
        currency: 'EUR',
        method: 'STAY',
        createdAt: new Date(),
        rows: [
          {
            id: 'row',
            batchId: 'batch',
            hotelId: 'hotel',
            hotelName: 'Synthetic',
            brokerId: 'broker',
            brokerName: 'Synthetic',
            base: 1,
            currency: 'EUR',
            factors: { double: '1' },
            roomRates: [room],
          },
        ],
      };
      const service = new HotelPurchaseRatesPublicService({
        client: {
          reservationHotelRateBatch: {
            findMany: vi.fn().mockResolvedValue([fixture]),
          },
        },
      } as unknown as DatabaseService);
      expect(
        (
          await service.forTour(
            'branch',
            ['hotel'],
            tariff.startsOn,
            tariff.endsOnExclusive,
          )
        )[0]?.rows,
      ).toEqual([]);
      expect(
        (
          await service.availableRoomRates({
            branchId: 'branch',
            hotelId: 'hotel',
            checkIn: tariff.startsOn,
            checkOut: tariff.endsOnExclusive,
          })
        )[0]?.occupancyRates,
      ).toEqual([selectedTariff]);
    },
  );
});

it('reuses an eight-night total, binds the tariff to the trip and keeps overlapping offers separate', async () => {
  const startsOn = '2030-01-01',
    endsOnExclusive = '2030-12-25';
  const rate = {
    ...tariff,
    childAges: [],
    composition: 'DBL',
    exactStay: true,
    amountBasis: 'PERSON_STAY',
    amount: '400',
    startsOn,
    endsOnExclusive,
  };
  const { raw, actor, directory } = setup(rate);
  const pack = {
    ...raw,
    checkIn: startsOn,
    checkOut: endsOnExclusive,
    flexibleNights: 8,
  };
  const batch = vi.fn().mockResolvedValue({ id: randomUUID() });
  const create = vi.fn();
  const tx = {
    reservationHotelRatePack: { create },
    reservationHotelRateBatch: { create: batch },
    auditEvent: { create: vi.fn() },
  };
  const findMany = vi.fn();
  const db = {
    client: {
      reservationHotelRateBatch: { findUnique: vi.fn(), findMany },
      $queryRaw: vi.fn(async () =>
        create.mock.calls.map(([args]) => ({ id: args.data.id })),
      ),
      $transaction: vi.fn(async (run) => run(tx)),
    },
  } as unknown as DatabaseService;
  const writer = new HotelRatePacksService(
    db,
    directory as unknown as MasterTravelDirectory,
  );
  const submit = (checkOut: string) =>
    writer.createRanges(
      {
        pack,
        additionalRanges: [{ checkIn: '2030-01-02', checkOut }],
      },
      randomUUID(),
      actor,
    );
  await expect(submit('2030-01-09')).rejects.toMatchObject({ status: 400 });
  await expect(
    writer.create({ ...setup().raw, flexibleNights: 8 }, randomUUID(), actor),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    writer.create({ ...pack, flexibleNights: 0 }, randomUUID(), actor),
  ).rejects.toMatchObject({ status: 400 });
  expect(batch).not.toHaveBeenCalled();
  await submit('2030-02-01');
  expect(batch).toHaveBeenCalledTimes(2);
  const records = batch.mock.calls.map(([{ data }], index) => {
    expect(data.flexibleNights).toBe(8);
    expect(create.mock.calls[index]![0].data.flexibleNights).toBe(8);
    const row = data.rows.create[0];
    return {
      ...data,
      id: 'batch' + index,
      createdAt: new Date(),
      pack: { currentVersion: 1 },
      rows: [
        {
          ...row,
          id: 'rate' + index,
          batchId: 'batch' + index,
          roomRates: row.roomRates.create,
        },
      ],
    };
  });
  findMany.mockResolvedValue(records);
  const reader = new HotelPurchaseRatesPublicService(db);
  const read = (from: string, to: string) =>
    reader.forTour(
      pack.branchId,
      [],
      from,
      to,
      'trip',
      pack.cityId,
      true,
      true,
      true,
    );
  expect(await read('2030-01-01', '2030-01-09')).toHaveLength(1);
  const purchaseBatches = await read('2030-01-04', '2030-01-12');
  expect(purchaseBatches).toHaveLength(2);
  const grid = { purchaseBatches } as PackageTourCostGridV1;
  for (const source of purchaseBatches) {
    const rows = packageTourSelectionBatch(grid, source.id)!.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.batchId).toBe(source.id);
    const rates = rows[0]!.roomRates[0]!.occupancyRates!;
    expect(rates[0]).toMatchObject({
      startsOn: '2030-01-04',
      endsOnExclusive: '2030-01-12',
      amount: '400',
      board: 'BB',
    });
    expect(
      quoteHotelOccupancy(rates, {
        adults: 2,
        childAges: [],
        rooms: 1,
        checkIn: '2030-01-04',
        checkOut: '2030-01-12',
      }),
    ).toEqual({ amount: '800', currencyCode: 'EUR' });
  }
  expect(await read('2030-12-17', '2030-12-25')).toHaveLength(1);
  for (const [from, to] of [
    ['2030-01-01', '2030-01-08'],
    ['2030-01-01', '2030-01-10'],
    ['2030-12-18', '2030-12-26'],
    ['2029-12-31', '2030-01-08'],
  ] as const)
    expect(await read(from, to)).toEqual([]);
  expect(records[0].rows[0].roomRates[0].occupancyRates[0]).toEqual(rate);
});
