import { describe, expect, it, vi } from 'vitest';
import {
  distinctSupplierTransfers,
  supplierTransactionReport,
} from './supplier-transaction-report';
describe('supplier payment transaction identity', () => {
  it('counts each installment but collapses repeated records and a documented cross-source transfer', () => {
    const t = {
      id: 'a',
      branchId: 'west',
      brokerTransferId: null,
      source: 'TICKET',
    };
    const broker = { ...t, id: 'b', brokerTransferId: 'bank-transfer' };
    expect(
      distinctSupplierTransfers([
        t,
        t,
        { ...t, id: 'another-installment' },
        broker,
        { ...broker, id: 'c', source: 'INVOICE' },
      ]).map((r) => r.id),
    ).toEqual(['a', 'another-installment', 'bank-transfer']);
    expect(() =>
      distinctSupplierTransfers([broker, { ...broker, branchId: 'east' }]),
    ).toThrow('SUPPLIER_TRANSFER_BRANCH_MISMATCH');
  });
  it('distinguishes direct payments from different ledgers even if their local references match', () => {
    const direct = {
      id: 'same-local-id',
      branchId: 'west',
      brokerTransferId: null,
      source: 'TICKET',
    };
    const matchingReference = { ...direct, source: 'INVOICE' };
    const broker = { ...direct, brokerTransferId: direct.id };
    const result = distinctSupplierTransfers([
      direct,
      matchingReference,
      matchingReference,
      broker,
      { ...broker, source: 'RESERVATIONS' },
    ]);
    expect(result).toHaveLength(3);
    expect(result.every((row) => row.id === direct.id)).toBe(true);
    expect(new Set(result.map((row) => row.transactionKey))).toEqual(
      new Set([
        'INVOICE:same-local-id',
        'TICKET:same-local-id',
        'transfer:same-local-id',
      ]),
    );
  });
  it('rejects a single company or missing finance permission before reading transfers', async () => {
    const reservations = { financeHistoryPurchases: vi.fn() };
    for (const [permissions, company] of [
      [['legal-entity.aggregate.read'], null],
      [['finance.read', 'legal-entity.aggregate.read'], 'company'],
    ] as const) {
      await expect(
        supplierTransactionReport(
          {} as never,
          reservations as never,
          { selected: async () => company } as never,
          { permissions } as never,
        ),
      ).rejects.toThrow();
    }
    expect(reservations.financeHistoryPurchases).not.toHaveBeenCalled();
  });
});

it('applies successful-transfer and authorized-branch predicates to each source and returns only identifiers', async () => {
  const supplier = vi
    .fn()
    .mockResolvedValue([
      { id: 'r1', brokerTransferId: 'same-transfer', purchaseId: 'purchase' },
    ]);
  const ticket = vi.fn().mockResolvedValue([
    { id: 't1', brokerTransferId: 'same-transfer', cost: { branchId: 'west' } },
    { id: 't2', brokerTransferId: null, cost: { branchId: 'west' } },
  ]);
  const invoice = vi.fn().mockResolvedValue([]);
  const client = {
    financeTicketPurchasePaymentRevision: { findMany: ticket },
    financeProcurementInvoiceRevision: { findMany: invoice },
    financeSupplierPaymentRevision: { findMany: supplier },
    $transaction: (requests: Promise<unknown>[]) => Promise.all(requests),
  };
  const financeHistoryPurchases = vi
    .fn()
    .mockResolvedValue([{ id: 'purchase', intake: { branchId: 'west' } }]);
  const actor = {
    permissions: ['finance.read', 'legal-entity.aggregate.read'],
    branchIds: ['west'],
  };
  const result = await supplierTransactionReport(
    { client } as never,
    { financeHistoryPurchases } as never,
    { selected: vi.fn().mockResolvedValue(null) } as never,
    actor as never,
  );
  expect(financeHistoryPurchases).toHaveBeenCalledWith(
    ['west'],
    undefined,
    actor,
    true,
  );
  expect(result.data).toEqual([
    {
      id: 'same-transfer',
      branchId: 'west',
      transactionKey: 'transfer:same-transfer',
    },
    { id: 't2', branchId: 'west', transactionKey: 'TICKET:t2' },
  ]);
  for (const fn of [supplier, ticket, invoice]) {
    expect(fn.mock.calls[0]?.[0].where).toMatchObject({
      status: { in: ['PARTIALLY_PAID', 'PAID'] },
      paidAmount: { gt: 0 },
      transferAt: { lte: new Date(result.observedAt) },
      OR: [
        { brokerTransferId: null },
        {
          brokerTransfer: {
            receiptId: { not: null },
            receivedAt: { lte: new Date(result.observedAt) },
          },
        },
      ],
    });
  }
  expect(supplier.mock.calls[0]?.[0].where.purchaseId.in).toEqual(['purchase']);
  expect(ticket.mock.calls[0]?.[0].where.cost.branchId.in).toEqual(['west']);
  expect(invoice.mock.calls[0]?.[0].where.branchId.in).toEqual(['west']);
});
