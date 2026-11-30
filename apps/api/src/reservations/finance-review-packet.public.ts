import type { Prisma } from '@nora/database';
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
