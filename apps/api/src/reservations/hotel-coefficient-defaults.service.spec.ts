import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import {
  HotelCoefficientDefaultsService,
  validateCoefficientCombinations,
} from './hotel-coefficient-defaults.service';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';

const branchId = randomUUID(),
  hotelId = randomUUID(),
  roomTypeId = randomUUID();
const actor = {
  userId: randomUUID(),
  branchIds: [branchId],
  permissions: ['reservations.read', 'reservations.hotel_purchase.write'],
} as AuthenticatedActor;
const combinations = [
  {
    label: 'دو تخته',
    adults: 2,
    childAges: [],
    coefficient: '1',
    amountBasis: 'PERSON_NIGHT' as const,
  },
  {
    label: 'کودک با تخت',
    adults: 0,
    childAges: [{ min: 6, maxExclusive: 12 }],
    coefficient: '0',
    amountBasis: 'PERSON_NIGHT' as const,
  },
  { label: 'تخت اضافه', adults: 3, childAges: [], coefficient: '' },
];
const input = {
  branchId,
  hotelId,
  roomTypeId,
  expectedVersion: 0,
  combinations,
};
function fixture() {
  const records: Record<string, unknown>[] = [];
  const store = {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      records.push({ ...data, version: 1 });
    }),
    findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
      records.filter((row) =>
        Object.entries(where).every(([key, value]) => row[key] === value),
      ),
    ),
    updateMany: vi.fn(
      async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const row = records.find((r) =>
          Object.entries(where).every(([key, value]) => r[key] === value),
        );
        if (!row) return { count: 0 };
        Object.assign(row, data, { version: Number(row.version) + 1 });
        return { count: 1 };
      },
    ),
  };
  const db = {
    client: {
      reservationHotelCoefficientDefault: store,
      $transaction: async (fn: (tx: unknown) => unknown) =>
        fn({ reservationHotelCoefficientDefault: store }),
    },
  };
  const directory = {
    hotelCoefficientReference: vi.fn().mockResolvedValue(undefined),
  };
  const service = new HotelCoefficientDefaultsService(
    db as never,
    directory as never,
  );
  return { service, db, directory, store, records };
}
describe('copied hotel coefficient defaults', () => {
  it('persists zero and blank separately, reloads across service instances and never saves package prices', async () => {
    const f = fixture();
    expect(await f.service.save(actor, input)).toMatchObject({
      roomTypeId,
      version: 1,
      combinations,
    });
    const reopened = new HotelCoefficientDefaultsService(
      f.db as never,
      f.directory as never,
    );
    expect(await reopened.list(actor, { branchId, hotelId })).toEqual({
      data: [{ roomTypeId, version: 1, combinations }],
    });
    expect(f.records[0]).not.toHaveProperty('base');
    expect(f.records[0]).not.toHaveProperty('checkIn');
    expect(
      await reopened.list(actor, { branchId, hotelId: randomUUID() }),
    ).toEqual({ data: [] });
    expect(f.directory.hotelCoefficientReference).toHaveBeenCalledWith(
      hotelId,
      roomTypeId,
    );
  });
  it('updates explicitly with optimistic concurrency and rejects stale copies', async () => {
    const f = fixture();
    await f.service.save(actor, input);
    expect(
      await f.service.save(actor, {
        ...input,
        expectedVersion: 1,
        combinations: combinations.map((row) => ({
          ...row,
          coefficient: row.adults === 2 ? '1.2' : row.coefficient,
        })),
      }),
    ).toMatchObject({ version: 2 });
    await expect(
      f.service.save(actor, { ...input, expectedVersion: 1 }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it('checks read/write and branch scope before accessing storage or references', async () => {
    const f = fixture();
    await expect(
      f.service.list({ ...actor, branchIds: [] }, { branchId, hotelId }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      f.service.save({ ...actor, permissions: ['reservations.read'] }, input),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(f.store.findMany).not.toHaveBeenCalled();
    expect(f.directory.hotelCoefficientReference).not.toHaveBeenCalled();
  });
  it('rejects invalid hotel/room references without changing defaults', async () => {
    const f = fixture();
    f.directory.hotelCoefficientReference.mockRejectedValue(
      new BadRequestException(),
    );
    await expect(f.service.save(actor, input)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(f.records).toEqual([]);
  });
  it.each(
    [
      [{ ...combinations[0], coefficient: '-1' }],
      [{ ...combinations[0], base: '200' }],
      [{ ...combinations[0], coefficient: '1.2', perPersonDouble: true }],
      [{ ...combinations[1], childAges: [{ min: 12, maxExclusive: 6 }] }],
      [combinations[0], combinations[0]],
      [],
    ].map((rows) => ({ rows })),
  )('rejects malformed, duplicate or price-bearing rows %#', ({ rows }) => {
    expect(() => validateCoefficientCombinations(rows)).toThrow(
      BadRequestException,
    );
  });
  it('validates room assignment through Master Data, including inactive references', async () => {
    const detail = vi.fn().mockResolvedValue({
      data: {
        status: 'active',
        attributes: {
          isSaleableReference: true,
          roomTypeIds: roomTypeId,
          roomTypeNames: 'Sea',
        },
      },
    });
    const directory = new MasterTravelDirectory({ detail } as never);
    await expect(
      directory.hotelCoefficientReference(hotelId, roomTypeId),
    ).resolves.toBeUndefined();
    await expect(
      directory.hotelCoefficientReference(hotelId, randomUUID()),
    ).rejects.toThrow();
    detail.mockResolvedValue({ data: { status: 'inactive', attributes: {} } });
    await expect(
      directory.hotelCoefficientReference(hotelId, roomTypeId),
    ).rejects.toThrow();
  });
});
