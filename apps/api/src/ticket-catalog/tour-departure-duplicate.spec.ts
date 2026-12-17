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
    tourDeparture: { findUnique: vi.fn(async () => null), findFirst: vi.fn() },
    $transaction: async (run: (t: typeof tx) => unknown) => run(tx),
  };
  const purchases = { ensureOfferPurchaseRequest: vi.fn(async () => {}) };
  const service = new TourPublicService(
    { client } as never,
    {} as never,
    undefined,
    purchases as never,
  );
  return { service, departure, calls, tx, pack, offer, purchases, client };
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

it('checks the entire price group before purchases and keeps each pair and capacity separate', async () => {
  const f = fixture(false);
  const secondOut = '10000000-0000-4000-8000-000000000005';
  const secondBack = '10000000-0000-4000-8000-000000000006';
  const first = { ...input, returnOfferId: destination };
  const second = {
    ...input,
    startsOn: '2099-12-01',
    endsOn: '2099-12-08',
    outboundOfferId: secondOut,
    returnOfferId: secondBack,
  };
  const offer = (
    id: string,
    date: string,
    back: boolean,
    totalCapacity: number,
  ) => ({
    ...f.offer,
    id,
    originId: back ? destination : origin,
    destinationId: back ? origin : destination,
    departureAt: new Date(date + 'T10:00:00Z'),
    arrivalAt: new Date(date + 'T12:00:00Z'),
    totalCapacity,
  });
  const flights = [
    offer(offerId, first.startsOn, false, 8),
    offer(destination, first.endsOn, true, 4),
    offer(secondOut, second.startsOn, false, 3),
    offer(secondBack, second.endsOn, true, 6),
  ];
  const find = (id: string) => flights.find((item) => item.id === id)!;
  f.tx.ticketPublishedOffer.findFirst.mockImplementation(
    async (args?: unknown) =>
      find((args as { where: { id: string } }).where.id),
  );
  f.departure.upsert.mockImplementation(async (args?: unknown) => {
    const { create } = args as {
      create: { id: string; outboundOfferId: string; returnOfferId: string };
    };
    return {
      ...create,
      id: create.id ?? secondOut,
      package: f.pack,
      version: 1,
      outboundOffer: find(create.outboundOfferId),
      returnOffer: find(create.returnOfferId),
    } as never;
  });
  const rejectRates = vi.fn(async () => {
    throw new Error('incompatible');
  });
  await expect(
    f.service.createDeparture(
      [first, second],
      actor as never,
      id,
      'bad',
      rejectRates,
    ),
  ).rejects.toThrow('incompatible');
  expect(f.purchases.ensureOfferPurchaseRequest).not.toHaveBeenCalled();
  const verify = vi.fn(async () => {});
  const result = await f.service.createDeparture(
    [second, first],
    actor as never,
    id,
    'good',
    verify,
  );
  expect(verify).toHaveBeenCalledWith([
    expect.objectContaining({
      priceGroupId: result.data.id,
      returnOfferId: destination,
      remainingCapacity: 4,
    }),
    expect.objectContaining({
      priceGroupId: result.data.id,
      returnOfferId: secondBack,
      remainingCapacity: 3,
    }),
  ]);
  expect(f.purchases.ensureOfferPurchaseRequest).toHaveBeenCalledTimes(4);
  f.client.tourDeparture.findFirst.mockResolvedValue(
    await f.departure.upsert.mock.results.at(-1)!.value,
  );
  const contract = (out: string) =>
    ({
      originId: origin,
      destinationId: destination,
      services: [
        {
          kind: 'FLIGHT',
          metadata: { tourDepartureId: secondOut, tourDepartureVersion: 1 },
        },
      ],
      ticketSelections: [{ offerId: out }, { offerId: secondBack }],
      hotelSelection: { hotelId: 'hotel' },
    }) as never;
  await expect(
    f.service.assertSalesSelection(contract(secondOut), id, 'hotel'),
  ).resolves.toBeUndefined();
  await expect(
    f.service.assertSalesSelection(contract(offerId), id, 'hotel'),
  ).rejects.toThrow();
  await expect(
    f.service.assertSalesSelection(contract(secondOut), id),
  ).rejects.toThrow();
});
