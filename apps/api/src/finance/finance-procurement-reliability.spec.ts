import { financialEventStore } from '../../test/financial-event-store';
import { Prisma } from '@nora/database';
import type { AuthenticatedActor } from '@nora/contracts';
import { describe, expect, it, vi } from 'vitest';
import { FinanceInboxService } from './finance-inbox.service';

const actor = {
  userId: 'finance-user',
  branchIds: ['branch-a'],
  permissions: [
    'finance.read',
    'finance.payment.create',
    'finance.receipt.approve',
    'finance.purchase.approve',
  ],
} as unknown as AuthenticatedActor;
function fixture(
  status = 'CORRECTION_REQUIRED',
  paid = '0',
  currencyCode = 'IRR',
) {
  const create = vi.fn(async ({ data }) => ({
    ...data,
    id: 'finance-revision',
    remainingAmount: new Prisma.Decimal(data.remainingAmount),
    createdAt: new Date('2026-10-04T10:00:00Z'),
  }));
  const source = {
    sourceId: 'invoice-1',
    sourceVersion: 2,
    branchId: 'branch-a',
    amount: '150',
    supplier: { id: 'supplier-1' },
    handoffCreatedAt: '2026-10-04T10:00:00Z',
    currencyCode,
  };
  const tx = {
    financeBrokerTransfer: {
      aggregate: vi.fn().mockResolvedValue({ _sum: { amount: null } }),
    },
    financeExchangeOffice: {
      findFirst: vi.fn().mockResolvedValue({
        id: '50000000-0000-4000-8000-000000000002',
        title: 'Exchange',
        balances: [{ id: 'balance' }],
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    financeExchangeBalance: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi
        .fn()
        .mockResolvedValue({ id: 'balance', amount: new Prisma.Decimal('60') }),
    },
    financeExchangeMovement: { create: vi.fn().mockResolvedValue({}) },
    financeSettlementAccount: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ id: 'account', currencyCode: 'IRR' }),
    },
    masterPaymentMethod: {
      findFirst: vi.fn().mockResolvedValue({ id: 'method' }),
    },
    $queryRaw: vi
      .fn()
      .mockResolvedValue([{ at: new Date('2026-10-18T00:00:00Z') }]),
    financeAccountingEvent: financialEventStore(),
    financeProcurementInvoiceRevision: {
      findFirst: vi.fn().mockResolvedValue({
        version: 1,
        sourceVersion: 1,
        status,
        cumulativePaid: new Prisma.Decimal(paid),
      }),
      create,
    },
  };
  const procurement = {
    financeInvoiceSource: vi.fn().mockResolvedValue(source),
    applyFinanceResult: vi.fn().mockResolvedValue('applied'),
  };
  const service = new FinanceInboxService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {
      client: {
        $transaction: (work: (transaction: typeof tx) => unknown) => work(tx),
      },
    } as never,
    procurement as never,
    {} as never,
  );
  return { service, create, procurement, tx };
}
describe('Procurement source version integrity', () => {
  it('settles the original foreign invoice units while recording the actual IRR bank movement', async () => {
    const f = fixture('APPROVED', '0', 'EUR');
    f.tx.financeProcurementInvoiceRevision.findFirst.mockResolvedValue({
      version: 1,
      sourceVersion: 2,
      status: 'APPROVED',
      cumulativePaid: new Prisma.Decimal(0),
      remainingAmount: new Prisma.Decimal(150),
    } as never);
    const result = await f.service.payProcurementInvoice(
      'invoice-1',
      {
        version: 1,
        expectedVersion: 1,
        expectedSourceVersion: 2,
        accountId: 'account',
        paymentMethodId: 'method',
        paidAmount: '60',
        exchangeRateToIrr: '800000',
        transferAt: '2026-10-04T10:00:00Z',
      },
      actor,
    );
    expect(result).toMatchObject({ paidAmount: '60', remainingAmount: '90' });
    expect(f.create.mock.calls[0]![0].data).toMatchObject({
      paidAmount: '60',
      paymentCurrencyCode: 'EUR',
      rialEquivalent: '48000000',
    });
    expect(f.tx.financeAccountingEvent.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            kind: 'SUPPLIER_PAYMENT',
            amount: '48000000.0000',
            currency: 'IRR',
            settlementAccountId: 'account',
          }),
        ],
      }),
    );
  });
  it('rejects approval of a producer version newer than the amount the user reviewed', async () => {
    const f = fixture();
    await expect(
      f.service.decideProcurementInvoice(
        'invoice-1',
        {
          version: 1,
          expectedVersion: 1,
          expectedSourceVersion: 1,
          action: 'APPROVE',
        },
        actor,
      ),
    ).rejects.toThrow('نسخه فاکتور');
    expect(f.create).not.toHaveBeenCalled();
  });
  it('allows a corrected, unpaid new source version to be reviewed with the next Finance revision', async () => {
    const f = fixture();
    expect(
      await f.service.decideProcurementInvoice(
        'invoice-1',
        { version: 1, expectedVersion: 1, action: 'APPROVE' },
        actor,
      ),
    ).toMatchObject({ status: 'APPROVED', version: 2 });
    expect(f.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sourceVersion: 2,
        version: 2,
        remainingAmount: '150',
      }),
    });
  });
  it('does not reset a paid source or silently reuse approval from an older source', async () => {
    const f = fixture('APPROVED', '10');
    await expect(
      f.service.decideProcurementInvoice(
        'invoice-1',
        { version: 1, expectedVersion: 1, action: 'APPROVE' },
        actor,
      ),
    ).rejects.toThrow('قبلاً');
    await expect(
      f.service.payProcurementInvoice(
        'invoice-1',
        {
          version: 1,
          expectedVersion: 1,
          accountId: 'account',
          paymentMethodId: 'method',
          paidAmount: '10',
          transferAt: '2026-10-04T10:00:00Z',
        },
        actor,
      ),
    ).rejects.toThrow('هم‌زمان');
    expect(f.create).not.toHaveBeenCalled();
    expect(f.procurement.applyFinanceResult).not.toHaveBeenCalled();
  });
});

it('does not settle an exchange payment without the broker receipt', async () => {
  const f = fixture('APPROVED', '0', 'EUR');
  f.tx.financeProcurementInvoiceRevision.findFirst.mockResolvedValue({
    version: 1,
    sourceVersion: 2,
    status: 'APPROVED',
    cumulativePaid: new Prisma.Decimal(0),
    remainingAmount: new Prisma.Decimal(150),
  } as never);
  await expect(
    f.service.payProcurementInvoice(
      'invoice-1',
      {
        version: 1,
        expectedVersion: 1,
        expectedSourceVersion: 2,
        exchangeOfficeId: '50000000-0000-4000-8000-000000000002',
        paymentMethodId: 'method',
        paidAmount: '60',
        exchangeRateToIrr: '800000',
        transferAt: '2026-10-04T10:00:00Z',
      },
      actor,
    ),
  ).rejects.toThrow('رسید کارگزار');
  expect(f.tx.financeExchangeMovement.create).not.toHaveBeenCalled();
});
