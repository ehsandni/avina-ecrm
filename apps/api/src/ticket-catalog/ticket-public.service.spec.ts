import { ConflictException } from '@nestjs/common';
import { Prisma } from '@nora/database';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../database/database.service';
import type { ProcurementPublicService } from '../procurement/procurement-public.service';
import { TicketPublicService } from './ticket-public.service';

const input = {
  originId: '10000000-0000-4000-8000-000000000001',
  destinationId: '10000000-0000-4000-8000-000000000002',
  departureAt: '2026-11-01T04:30:00.000Z',
  arrivalAt: '2026-11-01T07:30:00.000Z',
  carrierName: 'Synthetic carrier',
  serviceNumber: 'TEST-100',
  cabinClassCode: 'ECONOMY' as const,
  totalCapacity: 2,
};
const actor = {
  userId: 'user-1',
  branchIds: ['branch-1'],
  permissions: ['ticket_catalog.manage'],
} as never;
const row = {
  id: 'offer-1',
  version: 1,
  branchId: 'branch-1',
  ...input,
  departureAt: new Date(input.departureAt),
  arrivalAt: new Date(input.arrivalAt),
  fingerprint: 'legacy-json-order-hash',
};

function expiryTransaction(
  expired: readonly { id: string; version: number }[] = [],
) {
  const findMany = vi.fn().mockResolvedValue(expired);
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const create = vi.fn().mockResolvedValue(undefined);
  const transaction = vi.fn(async (operation) =>
    operation({
      ticketPublishedOffer: { findMany, updateMany },
      ticketOfferAudit: { create },
    }),
  );
  return { transaction, findMany, updateMany, create };
}

describe('sale price destinations', () => {
  it('rejects equivalent active names under a branch lock before creating a target', async () => {
    const branchId = '10000000-0000-4000-8000-800000000003';
    const create = vi.fn();
    const tx = {
      $queryRaw: vi.fn(),
      ticketSalePriceTarget: {
        findMany: vi.fn().mockResolvedValue([{ name: 'نیایش‌ سیر' }]),
        create,
      },
    };
    const service = new TicketPublicService(
      {
        client: {
          $transaction: (fn: (transaction: unknown) => unknown) => fn(tx),
        },
      } as never,
      {} as never,
    );
    await expect(
      service.createSalePriceTarget(
        { version: 1, branchId, name: 'نيايش سير' },
        { ...(actor as object), branchIds: [branchId] } as never,
        branchId,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.$queryRaw).toHaveBeenCalledOnce();
    expect(tx.ticketSalePriceTarget.findMany).toHaveBeenCalledWith({
      where: { branchId, isActive: true },
      select: { name: true },
    });
    expect(create).not.toHaveBeenCalled();
  });
});

describe('TicketPublicService offer retry', () => {
  it('rejects a different request key for existing inventory before creating another purchase', async () => {
    const upsert = vi.fn();
    const ensureOfferPurchaseRequest = vi.fn();
    const tx = {
      $queryRaw: vi.fn(),
      ticketPublishedOffer: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([{ ...row, supplyType: null }]),
        upsert,
      },
    };
    const service = new TicketPublicService(
      {
        client: {
          $transaction: (fn: (transaction: unknown) => unknown) => fn(tx),
        },
      } as never,
      { ensureOfferPurchaseRequest } as never,
    );
    await expect(
      service.publish(
        { ...input, totalCapacity: 50 },
        actor,
        'branch-1',
        'new-key',
      ),
    ).rejects.toThrow('قبلاً ثبت');
    expect(upsert).not.toHaveBeenCalled();
    expect(ensureOfferPurchaseRequest).not.toHaveBeenCalled();
  });
  it('pages management offers with a lookahead and rejects invalid pages', async () => {
    const findMany = vi.fn().mockResolvedValue(
      Array.from({ length: 501 }, (_, index) => ({
        ...row,
        id: `offer-${index}`,
        standaloneSalePrices: [],
        capacityAllocations: [],
        capacityHolds: [],
      })),
    );
    const expiry = expiryTransaction();
    const publications = vi.fn().mockResolvedValue([
      { branchId: row.branchId, resourceId: 'offer-1' },
      { branchId: row.branchId, resourceId: 'offer-1' },
      { branchId: 'other-branch', resourceId: 'offer-0' },
    ]);
    const service = new TicketPublicService(
      {
        client: {
          $transaction: expiry.transaction,
          websitePublication: { findMany: publications },
          ticketPublishedOffer: { findMany },
        },
      } as unknown as DatabaseService,
      {} as ProcurementPublicService,
    );
    const result = await service.managed(actor, 2);
    expect(result.data).toHaveLength(500);
    expect(result.data[0]?.webPublished).toBe(false);
    expect(result.data[1]?.webPublished).toBe(true);
    expect(publications).toHaveBeenCalledTimes(1);
    expect(publications).toHaveBeenCalledWith({
      where: {
        kind: 'ticket',
        enabled: true,
        branchId: { in: [row.branchId] },
        resourceId: { in: result.data.map((offer) => offer.id) },
      },
      select: { branchId: true, resourceId: true },
    });
    expect(result.hasMore).toBe(true);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 500, take: 501 }),
    );
    await expect(service.managed(actor, 0)).rejects.toThrow(
      'Invalid management page',
    );
    expect(findMany).toHaveBeenCalledTimes(1);
  });
  it('persists activation of a future paused offer with a versioned audit', async () => {
    const offerId = '10000000-0000-4000-8000-000000000010';
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      ticketPublishedOffer: {
        findFirst: vi.fn().mockResolvedValue({
          id: offerId,
          version: 3,
          status: 'PAUSED',
          departureAt: new Date('2099-11-01T04:30:00.000Z'),
        }),
        update: vi.fn().mockResolvedValue({ version: 4, status: 'ACTIVE' }),
      },
      ticketOfferAudit: { create: vi.fn().mockResolvedValue(undefined) },
    };
    const service = new TicketPublicService(
      {
        client: { $transaction: vi.fn((operation) => operation(tx)) },
      } as unknown as DatabaseService,
      {} as ProcurementPublicService,
    );

    await expect(
      service.updateStatus(
        offerId,
        { expectedVersion: 3, status: 'ACTIVE' },
        actor,
      ),
    ).resolves.toEqual({
      data: { id: offerId, version: 4, status: 'ACTIVE' },
    });
    expect(tx.ticketPublishedOffer.update).toHaveBeenCalledWith({
      where: { id: offerId },
      data: { status: 'ACTIVE', version: { increment: 1 } },
      select: { version: true, status: true },
    });
    expect(tx.ticketOfferAudit.create).toHaveBeenCalledWith({
      data: {
        offerId,
        actorUserId: 'user-1',
        action: 'ticket.offer.activated',
        version: 4,
      },
    });
  });

  it('allows explicitly reactivating a departed offer', async () => {
    const offerId = '10000000-0000-4000-8000-000000000011';
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      ticketPublishedOffer: {
        findFirst: vi.fn().mockResolvedValue({
          id: offerId,
          version: 2,
          status: 'PAUSED',
          departureAt: new Date('2020-01-01T04:30:00.000Z'),
        }),
        update: vi.fn().mockResolvedValue({ version: 3, status: 'ACTIVE' }),
      },
      ticketOfferAudit: { create: vi.fn() },
    };
    const service = new TicketPublicService(
      {
        client: { $transaction: vi.fn((operation) => operation(tx)) },
      } as unknown as DatabaseService,
      {} as ProcurementPublicService,
    );

    await expect(
      service.updateStatus(
        offerId,
        { expectedVersion: 2, status: 'ACTIVE' },
        actor,
      ),
    ).resolves.toEqual({ data: { id: offerId, version: 3, status: 'ACTIVE' } });
    expect(tx.ticketPublishedOffer.update).toHaveBeenCalled();
  });

  it('accepts the same persisted offer despite a legacy order-dependent fingerprint', async () => {
    const upsert = vi.fn().mockResolvedValue(row);
    const ensureOfferPurchaseRequest = vi.fn();
    const service = new TicketPublicService(
      {
        client: {
          $transaction: (fn: (tx: unknown) => unknown) =>
            fn({
              $queryRaw: vi.fn(),
              ticketPublishedOffer: {
                upsert,
                findUnique: vi.fn().mockResolvedValue(row),
                findMany: vi.fn().mockResolvedValue([]),
              },
            }),
        },
      } as unknown as DatabaseService,
      { ensureOfferPurchaseRequest } as unknown as ProcurementPublicService,
    );
    await expect(
      service.publish(input, actor, 'branch-1', 'same-key'),
    ).resolves.toEqual({ data: { id: 'offer-1', version: 1 } });
    expect(ensureOfferPurchaseRequest).toHaveBeenCalledWith(row);
  });

  it('lists the same active offer rows used by Sales for ticket management', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        ...row,
        status: 'ACTIVE',
        capacityAllocations: [{ quantity: 1 }],
        capacityHolds: [{ quantity: 1 }],
        standaloneSalePrices: [
          {
            revision: 2,
            amount: new Prisma.Decimal('3500000'),
            currencyCode: 'IRR',
          },
        ],
      },
    ]);
    const expiry = expiryTransaction();
    const service = new TicketPublicService(
      {
        client: {
          $transaction: expiry.transaction,
          websitePublication: { findMany: vi.fn().mockResolvedValue([]) },
          ticketPublishedOffer: { findMany },
        },
      } as unknown as DatabaseService,
      {} as ProcurementPublicService,
    );
    await expect(service.managed(actor)).resolves.toEqual({
      version: 1,
      hasMore: false,
      data: [
        expect.objectContaining({
          webPublished: false,
          id: row.id,
          remainingCapacity: 0,
          totalCapacity: 2,
          standaloneSalePrice: {
            revision: 2,
            amount: '3500000',
            currencyCode: 'IRR',
          },
        }),
      ],
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          branchId: { in: ['branch-1'] },
          audit: { none: { action: 'ticket.offer.archived' } },
          departureAt: { gt: expect.any(Date) },
        },
      }),
    );
  });

  it('projects only latest fares and initializes missing site rates only on publication', async () => {
    const price = {
      amount: new Prisma.Decimal(100),
      revision: 1,
      currencyCode: 'IRR',
      salePriceTargetId: null,
    };
    const pair = { ...price, returnOfferId: 'back' };
    const row = {
      ...input,
      id: 'out',
      departureAt: new Date(),
      arrivalAt: new Date(),
      capacityAllocations: [],
      capacityHolds: [],
      standaloneSalePrices: [price],
      outboundRoundTripSalePrices: [
        pair,
        { ...pair, returnOfferId: 'paused' },
        { ...pair, returnOfferId: 'gone', isCleared: true, revision: 2 },
        { ...pair, returnOfferId: 'gone' },
      ],
      saleCommissions: [
        {
          salePriceTargetId: 'site',
          returnOfferId: null,
          revision: 1,
          percent: new Prisma.Decimal(100),
        },
      ],
    };
    const create = vi.fn(({ data }) => Promise.resolve(data));
    const client = {
      ticketSaleCommissionRevision: {
        create,
        findMany: vi.fn().mockResolvedValue([]),
      },
      ticketSalePriceTarget: {
        findFirst: vi.fn().mockResolvedValue({ id: 'site' }),
      },
      ticketPublishedOffer: { findFirst: vi.fn().mockResolvedValue(row) },
    };
    const service = new TicketPublicService(
      { client } as unknown as DatabaseService,
      {} as ProcurementPublicService,
    );
    await expect(
      service.websiteOffer('out', ['branch-1'], 'site'),
    ).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
    const result = await service.websiteOffer(
      'out',
      ['branch-1'],
      'site',
      client as unknown as Prisma.TransactionClient,
      'user-1',
      new Set(['paused']),
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(result.standaloneSalePrice).toBeNull();
    expect(result.roundTripSalePrices).toEqual([
      expect.objectContaining({ amount: '100', returnOfferId: 'back' }),
    ]);
    client.ticketPublishedOffer.findFirst.mockResolvedValue({
      ...row,
      standaloneSalePrices: [{ ...price, isCleared: true, revision: 2 }, price],
    });
    expect(
      (await service.websiteOffer('out', ['branch-1'])).standaloneSalePrice,
    ).toBeNull();
  });
  it('adds an independent versioned fare for one offer and replays the same command', async () => {
    const offerId = '10000000-0000-4000-8000-000000000010';
    const saved = new Map<string, Record<string, unknown>>();
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      ticketPublishedOffer: {
        findFirst: vi.fn().mockResolvedValue({ id: offerId }),
      },
      ticketOfferStandaloneSalePrice: {
        findUnique: vi.fn(({ where }) =>
          Promise.resolve(saved.get(where.offerId_commandKey.commandKey)),
        ),
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn(({ data }) => {
          const value = {
            ...data,
            amount: new Prisma.Decimal(data.amount),
          };
          saved.set(data.commandKey, value);
          return Promise.resolve(value);
        }),
      },
    };
    const service = new TicketPublicService(
      {
        client: {
          $transaction: vi.fn((operation) => operation(tx)),
        },
      } as unknown as DatabaseService,
      {} as ProcurementPublicService,
    );
    const price = {
      expectedRevision: 0,
      amount: '2500000',
      currencyCode: 'IRR',
    };
    await expect(
      service.updateStandaloneSalePrice(offerId, price, actor, 'price-key'),
    ).resolves.toEqual({
      data: { revision: 1, amount: '2500000', currencyCode: 'IRR' },
    });
    await expect(
      service.updateStandaloneSalePrice(offerId, price, actor, 'price-key'),
    ).resolves.toEqual({
      data: { revision: 1, amount: '2500000', currencyCode: 'IRR' },
    });
    expect(tx.ticketOfferStandaloneSalePrice.create).toHaveBeenCalledTimes(1);
    const repo = tx.ticketOfferStandaloneSalePrice;
    repo.findFirst.mockResolvedValue(saved.get('price-key'));
    const clear = { ...price, expectedRevision: 1, amount: '' };
    for (let i = 0; i < 2; i++)
      await expect(
        service.updateStandaloneSalePrice(offerId, clear, actor, 'clear'),
      ).resolves.toMatchObject({ data: { amount: '', revision: 2 } });
    expect(saved.get('clear')).toMatchObject({ isCleared: true });
    repo.findFirst.mockResolvedValue(saved.get('clear'));
    await expect(
      service.updateStandaloneSalePrice(offerId, clear, actor, 'stale'),
    ).rejects.toThrow();
    await expect(
      service.updateStandaloneSalePrice(offerId, price, actor, 'restore'),
    ).resolves.toMatchObject({ data: { revision: 3 } });
  });

  it('stores a versioned combined fare only for a valid reverse pair', async () => {
    const outboundOfferId = '10000000-0000-4000-8000-000000000020';
    const returnOfferId = '10000000-0000-4000-8000-000000000021';
    const create = vi.fn(({ data }) =>
      Promise.resolve({ ...data, amount: new Prisma.Decimal(data.amount) }),
    );
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      ticketPublishedOffer: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: outboundOfferId,
            branchId: 'branch-1',
            originId: input.originId,
            destinationId: input.destinationId,
            departureAt: new Date('2026-11-01T04:30:00.000Z'),
            totalCapacity: 50,
          },
          {
            id: returnOfferId,
            branchId: 'branch-1',
            originId: input.destinationId,
            destinationId: input.originId,
            departureAt: new Date('2026-11-08T04:30:00.000Z'),
            totalCapacity: 40,
          },
        ]),
      },
      ticketOfferRoundTripSalePrice: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        create,
      },
    };
    const service = new TicketPublicService(
      {
        client: { $transaction: vi.fn((operation) => operation(tx)) },
      } as unknown as DatabaseService,
      {} as ProcurementPublicService,
    );

    await expect(
      service.updateRoundTripSalePrice(
        outboundOfferId,
        returnOfferId,
        {
          expectedRevision: 0,
          amount: '4500000',
          currencyCode: 'IRR',
          tiers: [{ seatCount: 40, amount: '4500000' }],
        },
        actor,
        'pair-price-key',
      ),
    ).resolves.toEqual({
      data: { revision: 1, amount: '4500000', currencyCode: 'IRR' },
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        outboundOfferId,
        returnOfferId,
        revision: 1,
        actorUserId: 'user-1',
      }),
    });
    await expect(
      service.updateRoundTripSalePrice(
        outboundOfferId,
        returnOfferId,
        {
          expectedRevision: 0,
          amount: '4500000',
          currencyCode: 'IRR',
          tiers: [{ seatCount: 50, amount: '4500000' }],
        },
        actor,
        'pair-price-too-many-seats',
      ),
    ).rejects.toThrow('پله‌های قیمت');
    expect(create).toHaveBeenCalledTimes(1);
    tx.ticketOfferRoundTripSalePrice.findFirst.mockResolvedValue({
      revision: 1,
      amount: new Prisma.Decimal(4500000),
    });
    await expect(
      service.updateRoundTripSalePrice(
        outboundOfferId,
        returnOfferId,
        { amount: '', currencyCode: 'IRR', expectedRevision: 1 },
        actor,
        'clear-pair',
      ),
    ).resolves.toMatchObject({ data: { amount: '', revision: 2 } });
    expect(create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ isCleared: true, returnOfferId }),
    });
  });

  it('does not silently pause departed offers during inventory reads', async () => {
    const expiry = expiryTransaction([{ id: 'expired-offer', version: 4 }]);
    const list = vi.fn().mockResolvedValue([]);
    const service = new TicketPublicService(
      {
        client: {
          $transaction: expiry.transaction,
          ticketPublishedOffer: { findMany: list },
        },
      } as unknown as DatabaseService,
      {} as ProcurementPublicService,
    );

    await service.managed(actor);

    expect(expiry.transaction).not.toHaveBeenCalled();
  });

  it('still rejects a changed offer under the same key', async () => {
    const ensureOfferPurchaseRequest = vi.fn();
    const service = new TicketPublicService(
      {
        client: {
          $transaction: (fn: (tx: unknown) => unknown) =>
            fn({
              $queryRaw: vi.fn(),
              ticketPublishedOffer: {
                findUnique: vi
                  .fn()
                  .mockResolvedValue({ ...row, carrierName: 'Other carrier' }),
              },
            }),
        },
      } as unknown as DatabaseService,
      { ensureOfferPurchaseRequest } as unknown as ProcurementPublicService,
    );
    await expect(
      service.publish(input, actor, 'branch-1', 'same-key'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(ensureOfferPurchaseRequest).not.toHaveBeenCalled();
  });
});

it('projects branch-scoped manifest inventory from active allocations and unexpired holds', async () => {
  const findMany = vi.fn().mockResolvedValue([
    {
      id: 'offer',
      totalCapacity: 50,
      capacityAllocations: [{ quantity: 12 }],
      capacityHolds: [{ quantity: 3 }],
    },
  ]);
  const service = new TicketPublicService(
    {
      client: { ticketPublishedOffer: { findMany } },
    } as unknown as DatabaseService,
    {} as ProcurementPublicService,
  );
  await expect(
    service.manifestInventory(['offer'], ['branch']),
  ).resolves.toEqual([
    {
      offerId: 'offer',
      totalCapacity: 50,
      allocatedCapacity: 12,
      reservedCapacity: 3,
      remainingCapacity: 35,
    },
  ]);
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { id: { in: ['offer'] }, branchId: { in: ['branch'] } },
      select: expect.objectContaining({
        capacityAllocations: {
          where: { status: 'ACTIVE' },
          select: { quantity: true },
        },
        capacityHolds: {
          where: {
            status: 'ACTIVE',
            OR: [
              { expiresAt: { gt: expect.any(Date) } },
              {
                checkoutSessionId: { not: null },
                paymentPendingAt: { not: null },
              },
            ],
          },
          select: { quantity: true },
        },
      }),
    }),
  );
});

describe('charter route history', () => {
  it('reads only branch-authorized company/legacy routes, keeps archived history and deduplicates aliases', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        originId: 'a',
        destinationId: 'b',
        saleRoutes: [{ originId: 'a', destinationId: 'alias' }],
      },
      { originId: 'a', destinationId: 'b', saleRoutes: [] },
    ]);
    const service = new TicketPublicService(
      { client: { ticketPublishedOffer: { findMany } } } as never,
      {} as never,
    );
    expect(await service.charterRoutes(actor)).toEqual({
      version: 1,
      data: [
        { originId: 'a', destinationId: 'b' },
        { originId: 'a', destinationId: 'alias' },
      ],
    });
    const query = findMany.mock.calls[0]![0];
    expect(query.where).toEqual({
      branchId: { in: ['branch-1'] },
      OR: [{ supplyType: 'COMPANY' }, { supplyType: null }],
    });
    expect(query.select).toEqual({
      originId: true,
      destinationId: true,
      saleRoutes: { select: { originId: true, destinationId: true } },
    });
    findMany.mockClear();
    await expect(
      service.charterRoutes({
        branchIds: ['branch-2'],
        permissions: [],
      } as never),
    ).rejects.toThrow();
    expect(findMany).not.toHaveBeenCalled();
  });
});
