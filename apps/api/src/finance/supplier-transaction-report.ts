import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import type { DatabaseService } from '../database/database.service';
import type { ReservationsPublicService } from '../reservations/reservations-public.service';
import type { ContractCompanyScope } from '../sales/contract-company-scope.public';

type PaidRow = {
  id: string;
  branchId: string;
  brokerTransferId: string | null;
  source: string;
};

export function distinctSupplierTransfers(rows: readonly PaidRow[]) {
  const records = new Map<
    string,
    { id: string; branchId: string; transactionKey: string }
  >();
  for (const row of rows) {
    const key = row.brokerTransferId
      ? 'transfer:' + row.brokerTransferId
      : row.source + ':' + row.id;
    const previous = records.get(key);
    if (previous && previous.branchId !== row.branchId)
      throw new ConflictException('SUPPLIER_TRANSFER_BRANCH_MISMATCH');
    if (!previous)
      records.set(key, {
        id: row.brokerTransferId ?? row.id,
        branchId: row.branchId,
        transactionKey: key,
      });
  }
  return [...records.values()].sort(
    (a, b) =>
      a.id.localeCompare(b.id) ||
      a.transactionKey.localeCompare(b.transactionKey),
  );
}

export async function supplierTransactionReport(
  db: DatabaseService,
  reservations: ReservationsPublicService,
  scope: ContractCompanyScope | undefined,
  actor: AuthenticatedActor,
) {
  if (
    !actor.permissions.includes('finance.read') ||
    !actor.permissions.includes('legal-entity.aggregate.read') ||
    !scope ||
    (await scope.selected(actor)) !== null
  )
    throw new ForbiddenException();
  const observedAt = new Date();
  const purchases = await reservations.financeHistoryPurchases(
    actor.branchIds,
    undefined,
    actor,
    true,
  );
  const branches = new Map(purchases.map((p) => [p.id, p.intake.branchId]));
  const paid = {
    status: { in: ['PARTIALLY_PAID', 'PAID'] as ('PAID' | 'PARTIALLY_PAID')[] },
    paidAmount: { gt: 0 },
    transferAt: { lte: observedAt },
    createdAt: { lte: observedAt },
    OR: [
      { brokerTransferId: null },
      {
        brokerTransfer: {
          receiptId: { not: null },
          receivedAt: { lte: observedAt },
        },
      },
    ],
  };
  const projection = { id: true, brokerTransferId: true } as const;
  const allowed = { in: [...actor.branchIds] };
  const limit = 10001;
  const [tickets, invoices, service] = await db.client.$transaction(
    [
      db.client.financeTicketPurchasePaymentRevision.findMany({
        where: { ...paid, cost: { branchId: allowed } },
        select: { ...projection, cost: { select: { branchId: true } } },
        take: limit,
      }),
      db.client.financeProcurementInvoiceRevision.findMany({
        where: { ...paid, branchId: allowed },
        select: { ...projection, branchId: true },
        take: limit,
      }),
      db.client.financeSupplierPaymentRevision.findMany({
        where: { ...paid, purchaseId: { in: [...branches.keys()] } },
        select: { ...projection, purchaseId: true },
        take: limit,
      }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  if ([tickets, invoices, service].some((items) => items.length === limit))
    throw new ConflictException('SUPPLIER_TRANSACTION_REPORT_LIMIT');
  const rows = distinctSupplierTransfers([
    ...tickets.map((t) => ({
      ...t,
      source: 'TICKET',
      branchId: t.cost.branchId,
    })),
    ...invoices.map((i) => ({ ...i, source: 'INVOICE' })),
    ...service.map((s) => {
      const branchId = branches.get(s.purchaseId);
      if (!branchId || !actor.branchIds.includes(branchId))
        throw new ForbiddenException();
      return { ...s, source: 'RESERVATIONS', branchId };
    }),
  ]);
  if ((await scope.selected(actor)) !== null) throw new ForbiddenException();
  return { data: rows, observedAt: observedAt.toISOString() };
}
