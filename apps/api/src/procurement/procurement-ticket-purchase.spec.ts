import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { Prisma } from '@nora/database';
import { describe, expect, it, vi } from 'vitest';

import { ProcurementPublicService } from './procurement-public.service';

const actor = {
  userId: '00000000-0000-4000-8000-000000000001',
  branchIds: ['00000000-0000-4000-8000-000000000002'],
  permissions: ['ticket_catalog.manage'],
} as unknown as AuthenticatedActor;

const input = {
  version: 1 as const,
  catalogProductReference: 'ticket-local-1',
  title: 'پرواز تهران به آنتالیا',
  serviceDate: '2026-09-22',
  supplierDisplaySnapshot: 'ایران ایرتور',
  amount: '420000000',
  currencyCode: 'IRR',
};

function row(status = 'PENDING') {
  return {
    id: '00000000-0000-4000-8000-000000000003',
    version: 1,
    branchId: actor.branchIds[0]!,
    catalogProductReference: input.catalogProductReference,
    title: input.title,
    serviceDate: new Date('2026-09-22T00:00:00.000Z'),
    supplierDisplaySnapshot: input.supplierDisplaySnapshot,
    amount: new Prisma.Decimal(input.amount),
    currencyCode: input.currencyCode,
    status,
    createdByUserId: actor.userId,
    createKey: 'request-key',
    fingerprint: 'different',
    createdAt: new Date('2026-09-14T10:00:00.000Z'),
    updatedAt: new Date('2026-09-14T10:00:00.000Z'),
  };
}

describe('Procurement ticket purchase requests', () => {
  it('reuses the original purchase request when the same offer is revised', async () => {
    const offer = {
      id: '00000000-0000-4000-8000-000000000004',
      version: 2,
      branchId: actor.branchIds[0]!,
      departureAt: new Date('2026-09-22T10:00:00Z'),
      carrierName: 'Airline',
      serviceNumber: '9702',
      totalCapacity: 10,
      createdByUserId: actor.userId,
    };
    const upsert = vi.fn().mockResolvedValue({
      ...row('PAID'),
      offerId: offer.id,
      offerVersion: 1,
      seatCount: 6,
    });
    const service = new ProcurementPublicService({
      client: { procurementTicketPurchaseRequest: { upsert } },
    } as never);
    await expect(
      service.ensureOfferPurchaseRequest(offer),
    ).resolves.toMatchObject({
      offerId: offer.id,
      offerVersion: 1,
      seatCount: 6,
      status: 'PAID',
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { offerId: offer.id }, update: {} }),
    );
    upsert.mockResolvedValueOnce({
      ...row(),
      branchId: 'other',
      offerVersion: 1,
    });
    await expect(
      service.ensureOfferPurchaseRequest(offer),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('persists the ticket purchase amount for Finance', async () => {
    const created = row();
    const transaction = {
      procurementTicketPurchaseRequest: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(created),
      },
    };
    const service = new ProcurementPublicService({
      client: {
        $transaction: (work: (tx: typeof transaction) => unknown) =>
          work(transaction),
      },
    } as never);
    await expect(
      service.registerTicketPurchase(
        input,
        actor,
        actor.branchIds[0],
        'request-key',
      ),
    ).resolves.toMatchObject({
      amount: '420000000',
      currencyCode: 'IRR',
      serviceDate: '2026-09-22',
      status: 'PENDING',
    });
    expect(
      transaction.procurementTicketPurchaseRequest.create,
    ).toHaveBeenCalled();
  });

  it('keeps the purchase locked after Finance has handled it', async () => {
    const transaction = {
      procurementTicketPurchaseRequest: {
        findUnique: vi.fn().mockResolvedValue(row('PAID')),
      },
    };
    const service = new ProcurementPublicService({
      client: {
        $transaction: (work: (tx: typeof transaction) => unknown) =>
          work(transaction),
      },
    } as never);
    await expect(
      service.registerTicketPurchase(
        input,
        actor,
        actor.branchIds[0],
        'new-request-key',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('Ticket purchase inbox scope', () => {
  it('enforces branch and own-request visibility without Finance payment privileges', async () => {
    const findMany = vi.fn().mockResolvedValue([row()]);
    const service = new ProcurementPublicService({
      client: { procurementTicketPurchaseRequest: { findMany } },
    } as never);
    await expect(
      service.listTicketPurchaseInbox({
        ...actor,
        permissions: ['finance.payment.create'],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
    await service.listTicketPurchaseInbox({
      ...actor,
      permissions: ['procurement.read.own'],
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          branchId: { in: actor.branchIds },
          createdByUserId: actor.userId,
          status: { in: ['PENDING', 'PAID'] },
        }),
      }),
    );
    await service.listTicketPurchaseInbox({
      ...actor,
      permissions: ['procurement.quote.manage'],
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({
          createdByUserId: expect.anything(),
        }),
      }),
    );
  });
});
