import { expect, it, vi } from 'vitest';
import { TourPublicService } from './tour-public.service';
const id = '10000000-0000-4000-8000-000000000001';
const origin = '10000000-0000-4000-8000-000000000002';
const destination = '10000000-0000-4000-8000-000000000003';
const offerId = '10000000-0000-4000-8000-000000000004';
const actor = {
  userId: id,
  branchIds: [id],
  permissions: ['ticket_catalog.tours.manage'],
};
const input = {
  packageId: id,
  packageVersion: 1,
  startsOn: '2099-10-01',
  endsOn: '2099-10-08',
  outboundOfferId: offerId,
};
function fixture(duplicate: boolean, supplyType?: 'API' | 'FLOATING') {
  const pack = {
    id,
    branchId: id,
    version: 1,
    createdAt: new Date(),
    definition: {
      name: 'Tour',
      originId: origin,
      destinationId: destination,
      hotelIds: [],
      transferOutbound: false,
      transferReturn: false,
      visa: false,
    },
  };
  const offer = {
    id: offerId,
    originId: origin,
    destinationId: destination,
    branchId: id,
    version: 1,
    departureAt: new Date('2099-10-01T10:00:00Z'),
    arrivalAt: new Date('2099-10-01T12:00:00Z'),
    carrierName: 'Airline',
    serviceNumber: '100',
    cabinClassCode: 'ECONOMY',
    status: 'ACTIVE',
    supplyType,
    totalCapacity: 4,
    capacityAllocations: [],
  };
  const calls: string[] = [];
  const departure = {
    findFirst: vi.fn(async () => (duplicate ? { id } : null)),
    upsert: vi.fn(async () => ({
      ...input,
      id,
      branchId: id,
      version: 1,
      startsOn: new Date(input.startsOn),
      endsOn: new Date(input.endsOn),
      package: pack,
      outboundOffer: offer,
      returnOffer: null,
      fingerprint: '',
    })),
  };
  // Capture the exact hash without duplicating production hashing logic.
  departure.upsert.mockImplementation(async (args?: unknown) => {
    const create = (args as { create: { fingerprint: string } }).create;
    return {
      ...input,
      id,
      branchId: id,
      version: 1,
      startsOn: new Date(input.startsOn),
      endsOn: new Date(input.endsOn),
      package: pack,
      outboundOffer: offer,
      returnOffer: null,
      fingerprint: create.fingerprint,
    };
  });
  const tx = {
    $queryRaw: vi.fn(),
    tourPackage: {
      updateMany: vi.fn(async () => {
        calls.push('lock');
        return { count: 1 };
      }),
      findFirst: vi.fn(async () => pack),
    },
    ticketPublishedOffer: { findFirst: vi.fn(async () => offer) },
    tourDeparture: departure,
  };
  departure.findFirst.mockImplementation(async () => {
    calls.push('duplicate');
    return duplicate ? { id } : null;
  });
  const client = {
    tourDeparture: { findUnique: vi.fn(async () => null) },
    $transaction: async (run: (t: typeof tx) => unknown) => run(tx),
  };
  const purchases = { ensureOfferPurchaseRequest: vi.fn(async () => {}) };
  const service = new TourPublicService(
    { client } as never,
    {} as never,
    undefined,
    purchases as never,
  );
  return { service, departure, calls };
}
it('checks business identity under the package lock and rejects another request key', async () => {
  const f = fixture(true);
  await expect(
    f.service.createDeparture(input, actor as never, id, 'another-key'),
  ).rejects.toThrow('قبلاً ثبت شده');
  expect(f.calls).toEqual(['lock', 'duplicate']);
  expect(f.departure.upsert).not.toHaveBeenCalled();
  expect(f.departure.findFirst).toHaveBeenCalledWith({
    where: {
      branchId: id,
      packageId: id,
      startsOn: new Date(input.startsOn),
      endsOn: new Date(input.endsOn),
      outboundOfferId: offerId,
      returnOfferId: null,
      isDeleted: false,
      OR: [
        { createdByUserId: { not: id } },
        { createKey: { not: 'another-key' } },
      ],
    },
    select: { id: true },
  });
});
it('allows a new period and retains existing request-key idempotency', async () => {
  const f = fixture(false);
  expect(
    (await f.service.createDeparture(input, actor as never, id, 'new-key')).data
      .id,
  ).toBe(id);
  expect(f.departure.upsert).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        createdByUserId_createKey: {
          createdByUserId: id,
          createKey: 'new-key',
        },
      },
      update: {},
    }),
  );
});

it.each(['API', 'FLOATING'] as const)(
  'rejects %s tickets for package departures',
  async (supplyType) => {
    const f = fixture(false, supplyType);
    await expect(
      f.service.createDeparture(input, actor as never, id, 'non-charter'),
    ).rejects.toThrow('بلیت چارتر انتخاب کنید');
    expect(f.departure.upsert).not.toHaveBeenCalled();
  },
);

it('lets a package viewer register a departure in their branch only', async () => {
  const f = fixture(false);
  const viewer = { ...actor, permissions: ['package_pricing.read'] };
  await expect(
    f.service.createDeparture(input, viewer as never, origin, 'out-of-branch'),
  ).rejects.toThrow('مجوز دسترسی');
  expect(f.departure.upsert).not.toHaveBeenCalled();
  await expect(
    f.service.createDeparture(input, viewer as never, id, 'within-branch'),
  ).resolves.toMatchObject({ data: { id } });
});
