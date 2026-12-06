import { createHash } from 'node:crypto';
import type { Prisma } from '@nora/database';
import type { SalesAgreedPaymentTerms } from '@nora/contracts';
import { salesSettlementBalances } from './sales-financial-settlement';
export async function salesDocumentContract(
  tx: Prisma.TransactionClient,
  type: string,
  id: string,
) {
  if (['SalesContract', 'sales_contract'].includes(type)) return id;
  if (type === 'SalesContractPassenger')
    return (
      await tx.salesContractPassenger.findUnique({
        where: { id },
        select: { contractId: true },
      })
    )?.contractId;
  return undefined;
}

/** Sales owns agreement scope and net confirmed receipts, including existing allocations/refunds. */
export async function financialWorkflowFacts(
  tx: Prisma.TransactionClient,
  id: string,
) {
  const row = await tx.salesContract.findUnique({
    where: { id },
    select: {
      id: true,
      branchId: true,
      legalEntityId: true,
      ownerUserId: true,
      assignedUserId: true,
      customerId: true,
      customerNameSnapshot: true,
      auditEvents: {
        where: {
          action: {
            in: ['finance.contract.cancelled', 'finance.contract.reactivated'],
          },
        },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { id: true, occurredAt: true },
      },
      payerCustomerId: true,
      contractNumber: true,
      version: true,
      status: true,
      departureDate: true,
      returnNotBefore: true,
      originId: true,
      destinationId: true,
      paymentTerms: true,
      websiteOrder: { select: { siteCode: true } },
      priceComponents: {
        orderBy: { id: 'asc' },
        select: { type: true, amount: true, currencyCode: true, title: true },
      },
      services: {
        orderBy: { id: 'asc' },
        select: { id: true, kind: true, metadata: true },
      },
      passengers: { orderBy: { id: 'asc' }, select: { customerId: true } },
    },
  });
  const terms = row?.paymentTerms as unknown as SalesAgreedPaymentTerms | null;
  if (!row || terms?.version !== 2) return null;
  const lastRequest = await tx.salesContractAuditEvent.findFirst({
    where: { contractId: id, action: 'sales.cancellation.requested' },
    orderBy: { occurredAt: 'desc' },
    select: { occurredAt: true, reason: true },
  });
  const cancellationRequested =
    !!lastRequest &&
    (!row.auditEvents[0] ||
      lastRequest.occurredAt > row.auditEvents[0].occurredAt);
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        id: row.id,
        company: row.legalEntityId,
        lifecycle: row.auditEvents[0]?.id ?? null,
        branch: row.branchId,
        customer: row.customerId,
        payer: row.payerCustomerId,
        departure: row.departureDate,
        return: row.returnNotBefore,
        origin: row.originId,
        destination: row.destinationId,
        terms,
        components: row.priceComponents,
        services: row.services,
        passengers: row.passengers,
      }),
    )
    .digest('hex');
  return {
    ...row,
    terms,
    fingerprint,
    cancellationRequested,
    cancellationReason: cancellationRequested ? lastRequest?.reason : null,
    balances: await salesSettlementBalances(tx, id),
  };
}

export async function contractChequeReceipts(
  tx: Prisma.TransactionClient,
  contractId: string,
) {
  const guarantees = await tx.salesContractAuditEvent.findMany({
    where: { contractId, action: 'finance.check.guarantee' },
    select: { traceId: true },
  });
  return tx.salesContractPaymentEntry.findMany({
    where: {
      contractId,
      id: { notIn: guarantees.flatMap((r) => (r.traceId ? [r.traceId] : [])) },
      method: 'CHECK',
      status: { in: ['SCHEDULED', 'PENDING_FINANCE_CONFIRMATION'] },
      financeCheck: null,
    },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      amount: true,
      currencyCode: true,
      paymentReference: true,
      checkSecureIdentifier: true,
      bankId: true,
      checkDueDate: true,
    },
  });
}
