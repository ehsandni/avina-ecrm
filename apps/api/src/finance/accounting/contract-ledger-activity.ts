import { financeFiscalUtcRange } from '../fiscal-context/finance-fiscal-storage';
import { contractReceiptActivity } from '../../sales/sales-receipt-allocation.public';
import { Prisma } from '@nora/database';
import { contractPurchaseActivity } from '../../reservations/finance-review-packet.public';

// The caller authorizes the commercial issuer, branch, ledger and fiscal period.
export async function contractLedgerActivity(
  tx: Prisma.TransactionClient,
  book: { id: string; branchId: string },
  contractId: string,
  period: { id: string; startDate: string; endDate: string },
  page = 1,
  pageSize = 50,
) {
  const pagination = { skip: (page - 1) * pageSize, take: pageSize + 1 };
  const range = financeFiscalUtcRange(period.startDate, period.endDate);
  const effectScope = { bookId: book.id, contractId, periodId: period.id };
  const operationTotals = await tx.accountingPostingEffect.groupBy({
    by: ['state', 'kind', 'currency'],
    where: effectScope,
    orderBy: [{ state: 'asc' }, { kind: 'asc' }, { currency: 'asc' }],
    _count: { _all: true },
    _sum: { amount: true },
  });
  const effects = await tx.accountingPostingEffect.findMany({
    ...pagination,
    where: effectScope,
    orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      kind: true,
      state: true,
      amount: true,
      currency: true,
      occurredAt: true,
      originalId: true,
      error: true,
      lines: {
        select: {
          line: {
            select: {
              id: true,
              journalId: true,
              position: true,
              debit: true,
              credit: true,
            },
          },
        },
        orderBy: { position: 'asc' },
      },
    },
  });
  const checks = await tx.financeCheck.findMany({
    ...pagination,
    where: {
      bookId: book.id,
      contractId,
      OR: [
        {
          issueDate: {
            gte: new Date(period.startDate),
            lte: new Date(period.endDate),
          },
        },
        { events: { some: { occurredAt: range } } },
      ],
    },
    orderBy: [{ issueDate: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      bank: { select: { name: true } },
      replacementOf: { select: { number: true } },
      replacement: { select: { number: true } },
      number: true,
      type: true,
      amount: true,
      currencyCode: true,
      issueDate: true,
      dueDate: true,
      status: true,
      imageStatus: true,
      originalStatus: true,
      events: {
        where: { occurredAt: { lt: range.lt } },
        orderBy: { version: 'asc' },
        select: {
          action: true,
          occurredAt: true,
          bankAmount: true,
          postingEffects: {
            where: { bookId: book.id },
            select: { id: true, state: true },
          },
        },
      },
    },
  });
  const settlements = await tx.financeGatewaySettlementAllocation.findMany({
    ...pagination,
    where: {
      payment: { contractId },
      settlement: { bookId: book.id, status: 'APPROVED', occurredAt: range },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      amount: true,
      settlement: {
        select: {
          reference: true,
          occurredAt: true,
          currencyCode: true,
          account: { select: { title: true } },
          fee: true,
        },
      },
      payment: {
        select: {
          paymentReference: true,
          amount: true,
          currencyCode: true,
          status: true,
          createdAt: true,
        },
      },
    },
  });
  const { allocations, balances, refunds } = await contractReceiptActivity(
    tx,
    book.id,
    book.branchId,
    contractId,
    range,
    pagination,
  );
  const purchases = await contractPurchaseActivity(
    tx,
    contractId,
    book.branchId,
    book.id,
    range,
    pagination,
  );
  const total = (rows: { amount: Prisma.Decimal }[]) =>
    rows.reduce((s, r) => s.plus(r.amount), new Prisma.Decimal(0));
  const requests = await tx.financeOperationalRequest.findMany({
    ...pagination,
    where: {
      branchId: book.branchId,
      contractId,
      fiscalPeriodId: period.id,
      fiscalPeriod: { bookId: book.id },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      kind: true,
      title: true,
      status: true,
      amount: true,
      currencyCode: true,
      sourceVersion: true,
      createdAt: true,
    },
  });
  const workflows = await tx.accountingWorkflow.findMany({
    ...pagination,
    where: {
      bookId: book.id,
      branchId: book.branchId,
      contractId,
      journal: { periodId: period.id, bookId: book.id },
    },
    orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      reference: true,
      journal: { select: { id: true, number: true, status: true } },
    },
  });
  // Attribute only persisted journal lines, in the chosen period and book currency.
  const postedAccounts = await tx.$queryRaw<
    {
      code: string;
      title: string;
      currency: string;
      debit: string;
      credit: string;
      balance: string;
    }[]
  >(Prisma.sql`SELECT a.code, a.title, b."baseCurrency" AS currency,
       trim_scale(sum(l.debit))::text AS debit, trim_scale(sum(l.credit))::text AS credit,
       trim_scale(sum(l.debit-l.credit))::text AS balance
    FROM accounting_journal_lines l JOIN accounting_journals j ON j.id=l."journalId"
    JOIN accounting_books b ON b.id=j."bookId"
    JOIN accounting_accounts a ON a.id=l."accountId" AND a."bookId"=b.id
    WHERE b.id=${book.id}::uuid AND j."periodId"=${period.id}::uuid AND j.status='POSTED'
      AND (EXISTS (SELECT 1 FROM accounting_posting_lines t JOIN accounting_posting_effects e ON e.id=t."effectId"
          WHERE t."lineId"=l.id AND e."bookId"=b.id AND e."contractId"=${contractId}::uuid)
        OR (NOT EXISTS (SELECT 1 FROM accounting_posting_slots slot WHERE slot."journalId"=j.id)
            AND EXISTS (SELECT 1 FROM finance_accounting_workflows w
                WHERE w."journalId"=j.id AND w."bookId"=b.id AND w."contractId"=${contractId}::uuid)))
    GROUP BY a.id, a.code, a.title, b."baseCurrency" ORDER BY a.code, a.id`);
  return {
    postedAccounts,
    contractId,
    periodId: period.id,
    operationTotals: operationTotals.map((row) => ({
      state: row.state,
      kind: row.kind,
      currency: row.currency,
      count: row._count._all,
      amount: row._sum.amount?.toString() ?? '0',
    })),
    page,
    hasNext: [
      effects,
      refunds,
      requests,
      checks,
      settlements,
      purchases,
      allocations,
      workflows,
    ].some((rows) => rows.length > pageSize),
    workflows: workflows.slice(0, pageSize),
    requests: requests.slice(0, pageSize),
    effects: effects.slice(0, pageSize),
    balances,
    refunds: refunds.slice(0, pageSize),
    checks: checks.slice(0, pageSize).map((check) => {
      let cleared = new Prisma.Decimal(0);
      const events = check.events.map((event) => {
        if (
          event.bankAmount &&
          ['CLEARED', 'PARTIALLY_CLEARED', 'BANK_DEBIT'].includes(event.action)
        )
          cleared = cleared.plus(event.bankAmount.abs());
        return {
          ...event,
          bounced:
            event.action === 'BOUNCED'
              ? check.amount.minus(cleared).toString()
              : null,
        };
      });
      return {
        ...check,
        events,
        cleared: cleared.toString(),
        uncleared: check.amount.minus(cleared).toString(),
      };
    }),
    settlements: settlements.slice(0, pageSize),
    purchases: purchases.slice(0, pageSize),
    allocations: allocations.slice(0, pageSize).flatMap((a) =>
      a.websiteReceipt
        ? [
            {
              id: a.id,
              amount: a.amount.toString(),
              currency: a.currencyCode,
              reason: a.reason,
              reviewer: a.actor.displayName,
              at: a.createdAt,
              number:
                'NSS-P-' +
                String(a.websiteReceipt.receiptNumber).padStart(8, '0'),
              reference: a.websiteReceipt.bankReference,
              declared: a.websiteReceipt.contractNumber,
              tracking: a.websiteReceipt.trackingNumber,
              verifiedAt: a.websiteReceipt.verifiedAt,
              receipt: a.websiteReceipt.amountRial.toString(),
              free: a.websiteReceipt.amountRial
                .minus(total(a.websiteReceipt.contractAllocations))
                .toString(),
              settled: total(a.websiteReceipt.gatewayAllocations).toString(),
            },
          ]
        : [],
    ),
  };
}
