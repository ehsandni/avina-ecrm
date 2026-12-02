import { previousCoverageForPurchases } from './bank-obligation.public';
import { Prisma } from '@nora/database';
/** Reservations owns the issued documents, supplier responses and actual purchase revisions. */
export async function reservationFinancePacket(
  tx: Prisma.TransactionClient,
  contractId: string,
) {
  return tx.reservationIntake.findMany({
    where: { contractId },
    orderBy: [{ contractVersion: 'desc' }, { id: 'asc' }],
    select: {
      id: true,
      contractVersion: true,
      purchaseVersion: true,
      hotelPurchases: { orderBy: { version: 'desc' } },
      workflowRevisions: {
        orderBy: { version: 'desc' },
        take: 1,
        select: { version: true, state: true, createdAt: true },
      },
      servicePurchases: {
        orderBy: { version: 'asc' },
        include: {
          financeRevisions: { orderBy: { version: 'desc' }, take: 1 },
          purchaseReview: {
            select: { id: true, status: true, sourceVersion: true },
          },
        },
      },
      ticketDocuments: {
        orderBy: { id: 'asc' },
        select: { id: true, number: true, issuedAt: true, customerId: true },
      },
    },
  });
}

export async function contractChequePurchases(
  tx: Prisma.TransactionClient,
  contractId: string,
) {
  const purchases = await tx.reservationServicePurchase.findMany({
    where: { intake: { contractId } },
    distinct: ['intakeId', 'serviceClientKey'],
    orderBy: [
      { intakeId: 'asc' },
      { serviceClientKey: 'asc' },
      { version: 'desc' },
    ],
    select: {
      id: true,
      amount: true,
      currencyCode: true,
      serviceTitleSnapshot: true,
      supplierNameSnapshot: true,
    },
  });
  return purchases;
}

export function cancellationPurchases(
  packet: Awaited<ReturnType<typeof reservationFinancePacket>>,
) {
  const results: { id: string; label: string; currencyCode: string }[] = [];
  for (const row of packet) {
    const seen = new Set<string>();
    for (const p of [...row.servicePurchases].reverse()) {
      if (seen.has(p.serviceClientKey)) continue;
      seen.add(p.serviceClientKey);
      results.push({
        id: p.id,
        label: p.serviceTitleSnapshot + ' · ' + p.supplierNameSnapshot,
        currencyCode: p.currencyCode,
      });
    }
    const hotel = row.hotelPurchases[0];
    if (hotel)
      results.push({
        id: hotel.id,
        label: 'خرید هتل',
        currencyCode: hotel.currencyCode,
      });
    for (const t of row.ticketDocuments)
      results.push({ id: t.id, label: 'بلیت ' + t.number, currencyCode: '' });
  }
  return results;
}

export function purchaseSupplierMatches(id: string, sourceId: Prisma.Sql) {
  return Prisma.sql`EXISTS (SELECT 1 FROM "ReservationServicePurchase" p WHERE p.id::text=${sourceId}
    AND ${id}::uuid IN (p."supplierBrokerId",p."supplierOrganizationId"))`;
}

export async function contractPurchaseActivity(
  tx: Prisma.TransactionClient,
  contractId: string,
  branchId: string,
  bookId: string,
  range: { gte: Date; lt: Date },
  pagination: { skip: number; take: number },
) {
  const select = {
    id: true,
    version: true,
    createdAt: true,
    serviceTitleSnapshot: true,
    supplierNameSnapshot: true,
    amount: true,
    currencyCode: true,
    purchaseReview: { select: { status: true } },
    financeRevisions: {
      where: { createdAt: { lt: range.lt } },
      orderBy: { version: 'desc' },
      take: 1,
      select: {
        status: true,
        cumulativePaid: true,
        transferAt: true,
        paymentReference: true,
        rialEquivalent: true,
        exchangeRateToIrr: true,
      },
    },
  } as const;
  const scope = {
    intake: { contractId, branchId },
    purchaseReview: { branchId, fiscalPeriod: { bookId } },
    createdAt: { lt: range.lt },
  };
  const visible = await tx.reservationServicePurchase.findMany({
    ...pagination,
    where: {
      ...scope,
      OR: [
        { createdAt: range },
        {
          financeRevisions: {
            some: { createdAt: { lt: range.lt }, transferAt: range },
          },
        },
      ],
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select,
  });
  const history = await previousCoverageForPurchases(
    tx,
    visible.map((p) => p.id),
  );
  const previousIds = [...new Set(history.map((entry) => entry.id))];
  const previous = previousIds.length
    ? await tx.reservationServicePurchase.findMany({
        where: { ...scope, id: { in: previousIds } },
        select,
      })
    : [];
  const sources = new Map(previous.map((row) => [row.id, row]));
  const prior = new Map<string, typeof history>();
  for (const entry of history) {
    const group = prior.get(entry.currentId) ?? [];
    group.push(entry);
    prior.set(entry.currentId, group);
  }
  return visible.map((p) => {
    const predecessors = prior.get(p.id) ?? [];
    const ambiguous = predecessors.some(
      (r) => !r.exact || sources.get(r.id)?.currencyCode !== p.currencyCode,
    );
    const revisions = [
      ...predecessors
        .map((r) => sources.get(r.id))
        .filter((v): v is typeof p => !!v),
      p,
    ];
    const paid = ambiguous
      ? null
      : revisions.reduce((sum, r) => {
          const state = r.financeRevisions[0];
          return sum.plus(
            state?.cumulativePaid ?? (state?.status === 'PAID' ? r.amount : 0),
          );
        }, new Prisma.Decimal(0));
    const last = p.financeRevisions[0];
    return {
      id: p.id,
      version: p.version,
      label: p.serviceTitleSnapshot,
      supplier: p.supplierNameSnapshot,
      amount: p.amount.toString(),
      currency: p.currencyCode,
      paid: paid?.toString() ?? null,
      remaining: paid ? p.amount.minus(paid).toString() : null,
      status: p.purchaseReview?.status ?? null,
      reference: last?.paymentReference ?? null,
      rate: last?.exchangeRateToIrr?.toString() ?? null,
      rial: last?.rialEquivalent?.toString() ?? null,
      ambiguous,
    };
  });
}
