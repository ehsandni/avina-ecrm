import { FinanceFiscalStorage } from './fiscal-context/finance-fiscal-storage';
import { ForbiddenException } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { describe, expect, it, vi } from 'vitest';

import type { HrConnectionsService } from '../hr/hr-connections.service';
import type { ReservationsPublicService } from '../reservations/reservations-public.service';
import type { SalesService } from '../sales/sales.service';
import { FinanceInboxService } from './finance-inbox.service';

const actor = {
  userId: 'finance-user',
  branchIds: ['branch-a'],
  permissions: [
    'finance.read',
    'finance.receipt.approve',
    'finance.purchase.approve',
    'finance.review.return',
    'hr.connections.finance.receive',
  ],
} as unknown as AuthenticatedActor;

const emptyTicketPurchases = () => ({
  listFinanceTicketPurchases: vi.fn().mockResolvedValue([]),
  listFinanceInvoiceSources: vi.fn().mockResolvedValue([]),
  listFinanceCorrections: vi.fn().mockResolvedValue([]),
});
const emptyTicketCosts = () => ({
  queueStates: vi.fn().mockResolvedValue(new Map()),
});

const emptyOperationalDatabase = () => ({
  client: {
    financeOperationalRequest: { findMany: vi.fn().mockResolvedValue([]) },
  },
});

describe('FinanceInboxService', () => {
  it('resolves receipt details by customer ID within the current ledger and only for authorized readers', async () => {
    const findMany = vi
      .fn()
      .mockResolvedValue([
        {
          id: 'detail',
          code: '001',
          title: 'Ledger customer',
          customerId: 'buyer',
        },
      ]);
    const payment = {
      contractId: 'contract',
      contractNumber: 'C1',
      customerNameSnapshot: 'Customer snapshot',
      customerId: 'buyer',
      createdAt: '2026-07-01T10:00:00Z',
      dueAt: '2026-06-01T10:00:00Z',
      currencyCode: 'IRR',
      amount: '1',
      contractCancelled: true,
    };
    const financeInbox = vi.fn().mockResolvedValue([
      { ...payment, paymentId: 'active', financeConfirmed: true },
      { ...payment, paymentId: 'open', customerId: 'unlinked' },
      { ...payment, paymentId: 'void', financeVoided: true },
    ]);
    const database = emptyOperationalDatabase();
    const svc = new FinanceInboxService(
      { financeInbox } as never,
      { readFinanceInbox: vi.fn().mockResolvedValue([]) } as never,
      { listForFinance: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      {
        client: { ...database.client, accountingDetail: { findMany } },
      } as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    const run = (reader: AuthenticatedActor) =>
      new FinanceFiscalStorage().run(
        {
          bookId: 'ledger',
          period: { startDate: '2026-01-01', endDate: '2026-12-31' },
        } as never,
        () => svc.list(reader, true),
      );
    const restricted = await run(actor);
    expect(findMany).not.toHaveBeenCalled();
    expect(
      restricted.items[0]?.receiptContext?.customerDetails,
    ).toBeUndefined();
    const rows = (
      await run({
        ...actor,
        permissions: [...actor.permissions, 'finance.journal.read'],
      })
    ).items;
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: {
          bookId: 'ledger',
          active: true,
          customerId: { in: ['buyer', 'unlinked'] },
        },
      }),
    );
    expect(rows.find((row) => row.sourceReference === 'active')).toMatchObject({
      status: 'RECEIPT_CONFIRMED',
      partyDisplaySnapshot: 'Customer snapshot',
      receiptContext: {
        customerDetails: [{ code: '001', title: 'Ledger customer' }],
      },
    });
    expect(rows.find((row) => row.sourceReference === 'open')).toMatchObject({
      status: 'CANCELLED',
      receiptContext: { customerDetails: [] },
    });
    expect(rows.find((row) => row.sourceReference === 'void')?.status).toBe(
      'RECEIPT_VOIDED',
    );
  });
  it('places a submitted worksheet in the scoped HR payroll inbox with its frozen payable total', async () => {
    const database = emptyOperationalDatabase();
    database.client.financeOperationalRequest.findMany.mockResolvedValue([
      {
        id: 'worksheet-request',
        hrRecordId: 'worksheet-source',
        branchId: 'branch-a',
        requesterId: 'hr-reviewer',
        kind: 'PAYROLL_WORKSHEET',
        title: 'حقوق 1405-09',
        party: 'کارکنان شعبه',
        description: 'جدول حقوق',
        reference: '1405-09',
        amount: { toString: () => '950' },
        currencyCode: 'IRR',
        status: 'NEW',
        sourceVersion: 3,
        version: 1,
        createdAt: new Date('2026-10-27T10:00:00Z'),
        dueAt: new Date('2026-10-27T10:00:00Z'),
        revisions: [
          {
            cumulativePaid: { toString: () => '0' },
            remainingAmount: { toString: () => '950' },
          },
        ],
      },
    ]);
    const result = await new FinanceInboxService(
      { financeInbox: vi.fn().mockResolvedValue([]) } as never,
      { readFinanceInbox: vi.fn().mockResolvedValue([]) } as never,
      { list: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      database as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    ).list(actor);
    expect(result.items).toContainEqual(
      expect.objectContaining({
        source: 'HR',
        kind: 'PAYROLL_REQUEST',
        sourceReference: 'worksheet-request',
        sourceContextReference: 'worksheet-source',
        status: 'NEW',
        amount: { amount: '950', currencyCode: 'IRR' },
      }),
    );
    expect(
      result.sources.find((source) => source.source === 'HR')?.itemCount,
    ).toBe(1);
    expect(
      result.sources.find((source) => source.source === 'FINANCE')?.itemCount,
    ).toBe(0);
    expect(
      database.client.financeOperationalRequest.findMany,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          kind: { not: 'PURCHASE_REVIEW' },
          branchId: { in: actor.branchIds },
          AND: [{}],
        },
      }),
    );
  });
  it('loads more than 25 HR referrals through one scoped projection', async () => {
    const records = Array.from({ length: 26 }, (_, index) => ({
      id: `hr-${index}`,
      code: `HR-${index}`,
      branchId: 'branch-a',
      title: 'ارجاع',
      message: 'بررسی',
      employeeLabel: 'کارمند',
      status: 'SUBMITTED',
      dueAt: null,
      createdAt: '2026-10-04T10:00:00.000Z',
      version: 1,
    }));
    const readFinanceInbox = vi.fn().mockResolvedValue(records);
    const service = new FinanceInboxService(
      { financeInbox: vi.fn().mockResolvedValue([]) } as never,
      { readFinanceInbox } as never,
      { list: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      emptyOperationalDatabase() as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    const result = await service.list(actor);
    expect(result.items).toHaveLength(26);
    expect(readFinanceInbox).toHaveBeenCalledExactlyOnceWith(actor);
    expect(
      result.sources.find((source) => source.source === 'HR'),
    ).toMatchObject({ connection: 'CONNECTED', itemCount: 26 });
  });
  it('keeps the HR source unavailable if its complete projection cannot be read', async () => {
    const result = await new FinanceInboxService(
      { financeInbox: vi.fn().mockResolvedValue([]) } as never,
      {
        readFinanceInbox: vi.fn().mockRejectedValue(new Error('unavailable')),
      } as never,
      { list: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      emptyOperationalDatabase() as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    ).list(actor);
    expect(result.items).toEqual([]);
    expect(
      result.sources.find((source) => source.source === 'HR'),
    ).toMatchObject({ connection: 'UNAVAILABLE' });
  });
  it('isolates Finance cost lookup failures instead of breaking every source', async () => {
    const result = await new FinanceInboxService(
      { financeInbox: vi.fn().mockResolvedValue([]) } as never,
      { readFinanceInbox: vi.fn().mockResolvedValue([]) } as never,
      { list: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      emptyOperationalDatabase() as never,
      emptyTicketPurchases() as never,
      { queueStates: vi.fn().mockRejectedValue(new Error('offline')) } as never,
    ).list(actor);
    expect(
      result.sources.find((source) => source.source === 'PURCHASES'),
    ).toMatchObject({ connection: 'UNAVAILABLE' });
    expect(
      result.sources.find((source) => source.source === 'SALES'),
    ).toMatchObject({ connection: 'CONNECTED' });
  });
  it('shows hotel and transfer as one contract request with the summed amount', async () => {
    const purchase = (id: string, title: string, amount: string) => ({
      id,
      batchId: 'batch-1',
      serviceTitle: title,
      supplierName: 'کارگزار',
      amount,
      currencyCode: 'IRR',
      createdAt: '2026-10-01T10:00:00.000Z',
      finance: {
        version: 0,
        status: 'PENDING',
        paidAmount: '0',
        remainingAmount: amount,
      },
    });
    const result = await new FinanceInboxService(
      { financeInbox: vi.fn().mockResolvedValue([]) } as never,
      { readFinanceInbox: vi.fn().mockResolvedValue([]) } as never,
      {
        list: vi.fn().mockResolvedValue([
          {
            id: 'intake-1',
            branchId: 'branch-a',
            snapshot: { contractNumber: 'CNT-100' },
            servicePurchases: [
              purchase('hotel', 'هتل رویال', '450'),
              purchase('transfer', 'ترانسفر رفت‌وبرگشت', '80'),
            ],
          },
        ]),
      } as never,
      {} as never,
      emptyOperationalDatabase() as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    ).list(actor);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: 'درخواست خرید قرارداد CNT-100',
      amount: { amount: '530', currencyCode: 'IRR' },
      reservationPurchase: {
        lines: [{ purchaseId: 'hotel' }, { purchaseId: 'transfer' }],
        totals: [{ amount: '530', currencyCode: 'IRR' }],
      },
    });
  });

  it('retains confirmed Sales receipts and fully paid reservation groups in the two-tab view', async () => {
    const financeInbox = vi.fn().mockResolvedValue([
      {
        paymentId: 'receipt',
        contractId: 'contract',
        contractNumber: 'SYNTHETIC',
        amount: '10',
        currencyCode: 'IRR',
        financeConfirmed: true,
        contractCancelled: true,
        paymentReference: ' TRACK-1 ',
        dueAt: '2026-11-01T00:00:00Z',
        createdAt: '2026-11-01T00:00:00Z',
      },
    ]);
    const service = new FinanceInboxService(
      { financeInbox } as never,
      { readFinanceInbox: vi.fn().mockResolvedValue([]) } as never,
      {
        listForFinance: vi.fn().mockResolvedValue([
          {
            id: 'intake',
            snapshot: { contractNumber: 'SYNTHETIC' },
            servicePurchases: [
              {
                id: 'purchase',
                amount: '10',
                currencyCode: 'IRR',
                createdAt: '2026-11-01T00:00:00Z',
                finance: {
                  status: 'PAID',
                  paidAmount: '10',
                  remainingAmount: '0',
                  version: 1,
                },
              },
            ],
          },
        ]),
      } as never,
      {} as never,
      emptyOperationalDatabase() as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    const result = await service.list(actor, true);
    expect(financeInbox).toHaveBeenCalledWith(actor, true);
    expect(result.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'sales:receipt',
          receiptContext: {
            contractCancelled: true,
            paymentReference: 'TRACK-1',
          },
          status: 'RECEIPT_CONFIRMED',
        }),
        expect.objectContaining({
          id: 'reservations:purchase',
          status: 'PAID',
        }),
      ]),
    );
  });

  it('combines persisted Sales, HR, Procurement and Reservations sources', async () => {
    const sales = {
      financeInbox: vi.fn().mockResolvedValue([
        {
          version: 1,
          paymentId: 'payment-1',
          contractId: 'contract-1',
          contractNumber: 'CNT-100',
          customerId: 'customer-1',
          customerNameSnapshot: 'مشتری واقعی',
          branchId: 'branch-a',
          amount: '125000000',
          currencyCode: 'IRR',
          method: 'BANK_TRANSFER',
          description: 'واریز قرارداد',
          paymentReference: 'TRACK-1',
          destinationAccountId: 'destination-account',
          destinationAccountTitle: 'Declared title',
          dueAt: '2026-09-13T08:00:00.000Z',
          createdAt: '2026-09-12T08:00:00.000Z',
          createdByUserId: 'sales-user',
          createdByName: 'کارشناس فروش',
          contractVersion: 3,
        },
      ]),
    } as unknown as SalesService;
    const hr = {
      readFinanceInbox: vi.fn().mockResolvedValue([
        {
          id: 'hr-1',
          code: 'HR-CON-1',
          branchId: 'branch-a',
          title: 'درخواست پرداخت مساعده',
          message: 'بررسی مبلغ مساعده کارمند',
          employeeLabel: 'کارمند نمونه',
          status: 'SUBMITTED',
          dueAt: '2026-09-14T08:00:00.000Z',
          createdAt: '2026-09-12T09:00:00.000Z',
          version: 2,
        },
      ]),
    } as unknown as HrConnectionsService;
    const reservations = {
      list: vi.fn().mockResolvedValue([
        {
          id: 'intake-1',
          branchId: 'branch-a',
          snapshot: { contractNumber: 'CNT-100' },
          servicePurchases: [
            {
              id: 'purchase-1',
              actorUserId: 'purchase-author',
              version: 3,
              serviceTitle: 'بلیط رفت',
              supplierName: 'کارگزار واقعی',
              amount: '85000000',
              currencyCode: 'IRR',
              createdAt: '2026-09-12T10:00:00.000Z',
              finance: {
                version: 0,
                status: 'PENDING',
                paidAmount: '0',
                remainingAmount: '85000000',
              },
            },
          ],
        },
      ]),
    } as unknown as ReservationsPublicService;
    const procurement = {
      listFinanceTicketPurchases: vi.fn().mockResolvedValue([
        {
          id: 'ticket-purchase-1',
          branchId: 'branch-a',
          catalogProductReference: 'ticket-product-1',
          title: 'پرواز تهران به آنتالیا',
          serviceDate: '2026-09-15',
          supplierDisplaySnapshot: 'ایران ایرتور',
          amount: '420000000',
          currencyCode: 'IRR',
          requestVersion: 1,
          createdAt: '2026-09-12T11:00:00.000Z',
        },
      ]),
      listFinanceInvoiceSources: vi.fn().mockResolvedValue([
        {
          contract: 'procurement.finance-source.v1',
          sourceId: 'invoice-1',
          sourceVersion: 2,
          orderId: 'order-1',
          orderVersion: 3,
          supplier: {
            id: 'supplier-1',
            version: 1,
            label: 'تأمین‌کننده آزمایشی',
          },
          amount: '35000000',
          currencyCode: 'IRR',
          branchId: 'branch-a',
          dueAt: '2026-09-16T00:00:00.000Z',
          handoffCreatedAt: '2026-09-12T12:00:00.000Z',
        },
      ]),
      listFinanceCorrections: vi.fn().mockResolvedValue([]),
    };
    const displayNames = vi
      .fn()
      .mockResolvedValue([
        { id: 'purchase-author', displayName: 'Synthetic requester' },
      ]);
    const result = await new FinanceInboxService(
      sales,
      hr,
      reservations,
      {} as never,
      {
        client: {
          financeOperationalRequest: {
            findMany: vi.fn().mockResolvedValue([]),
          },
          $queryRaw: vi.fn().mockResolvedValue([
            {
              sourceId: 'invoice-1',
              sourceVersion: 1,
              version: 4,
              status: 'PAID',
              cumulativePaid: '35000000',
              remainingAmount: '0',
            },
          ]),
        },
      } as never,
      procurement as never,
      emptyTicketCosts() as never,
      { displayNames } as never,
    ).list(actor);
    expect(
      result.items.find((item) => item.source === 'RESERVATIONS')
        ?.requesterDisplaySnapshot,
    ).toBe('Synthetic requester');
    expect(displayNames).toHaveBeenCalledWith(
      ['purchase-author'],
      ['branch-a'],
    );
    expect(result.items.map(({ source }) => source)).toEqual([
      'SALES',
      'HR',
      'PURCHASES',
      'RESERVATIONS',
    ]);
    expect(
      result.items.find((item) => item.source === 'SALES')
        ?.destinationAccountId,
    ).toBe('destination-account');
    expect(
      result.items.find((item) => item.source === 'SALES')
        ?.destinationAccountTitle,
    ).toBe('Declared title');
    expect(
      result.items.every(({ origin }) => origin === 'PERSISTED_SOURCE'),
    ).toBe(true);
    expect(result.sources).toMatchObject([
      { source: 'SALES', connection: 'CONNECTED', itemCount: 1 },
      { source: 'HR', connection: 'CONNECTED', itemCount: 1 },
      { source: 'RESERVATIONS', connection: 'CONNECTED', itemCount: 1 },
      { source: 'PURCHASES', connection: 'CONNECTED', itemCount: 1 },
      { source: 'FINANCE', connection: 'CONNECTED', itemCount: 0 },
    ]);
    expect(
      result.items.some((item) => item.sourceReference === 'ticket-purchase-1'),
    ).toBe(false);
    expect(hr.readFinanceInbox).toHaveBeenCalledExactlyOnceWith(actor);
    expect(reservations.list).toHaveBeenCalledWith(['branch-a'], { actor });
    expect(procurement.listFinanceTicketPurchases).toHaveBeenCalledWith([
      'branch-a',
    ]);
    expect(procurement.listFinanceInvoiceSources).toHaveBeenCalledWith([
      'branch-a',
    ]);
    expect(
      result.items.find(
        ({ sourceReference }) => sourceReference === 'invoice-1',
      ),
    ).toMatchObject({
      source: 'PURCHASES',
      status: 'UNDER_REVIEW',
      settlement: null,
      financeVersion: 4,
      origin: 'PERSISTED_SOURCE',
      amount: { amount: '35000000', currencyCode: 'IRR' },
      branchReference: 'branch-a',
    });
    expect(result.items[0]).toMatchObject({
      sourceContextReference: 'contract-1',
      settlement: null,
    });
    expect(
      result.items.find(({ source }) => source === 'RESERVATIONS'),
    ).toMatchObject({
      sourceContextReference: 'intake-1',
      sourceVersion: 0,
      settlement: { paidAmount: '0', remainingAmount: '85000000' },
    });
  });

  it('isolates a failed producer and never substitutes preview rows', async () => {
    const result = await new FinanceInboxService(
      {
        financeInbox: vi.fn().mockRejectedValue(new Error('offline')),
      } as never,
      { readFinanceInbox: vi.fn().mockResolvedValue([]) } as never,
      { list: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      emptyOperationalDatabase() as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    ).list(actor);
    expect(result.items).toEqual([]);
    expect(result.sources[0]).toMatchObject({
      source: 'SALES',
      connection: 'UNAVAILABLE',
    });
  });

  it('requires Finance read permission before querying producers', async () => {
    const sales = { financeInbox: vi.fn() };
    const service = new FinanceInboxService(
      sales as never,
      {} as never,
      {} as never,
      {} as never,
      emptyOperationalDatabase() as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    await expect(
      service.list({ ...actor, permissions: [] }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(sales.financeInbox).not.toHaveBeenCalled();
  });

  it('requires source-specific proof for a bank transfer and a reason for returning it', async () => {
    const sales = {
      financeReceipt: vi.fn(async () => ({
        method: 'BANK_TRANSFER',
        status: 'PENDING_FINANCE_CONFIRMATION',
        contract: { branchId: 'branch-a' },
      })),
      applyFinancePaymentConfirmed: vi.fn(),
    };
    const service = new FinanceInboxService(
      sales as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const base = {
      version: 1 as const,
      contractId: 'contract',
      accountId: 'bank',
    };
    await expect(
      service.decideReceipt('payment', { ...base, action: 'APPROVE' }, actor),
    ).rejects.toThrow('مدرک بانکی');
    await expect(
      service.decideReceipt(
        'payment',
        { ...base, action: 'CORRECTION_REQUIRED', reason: '  ' },
        actor,
      ),
    ).rejects.toThrow();
    expect(sales.applyFinancePaymentConfirmed).not.toHaveBeenCalled();
  });
  it('approves a persisted legacy Sales receipt through the Sales public service', async () => {
    const sales = {
      financeReceipt: vi.fn().mockResolvedValue({
        id: 'payment-1',
        contractId: 'contract-1',
        status: 'PENDING_FINANCE_CONFIRMATION',
        currencyCode: 'IRR',
        financeReceiptAccountId: null,
        contract: { branchId: 'branch-a' },
      }),
      financeInbox: vi.fn().mockResolvedValue([
        {
          paymentId: 'payment-1',
          contractId: 'contract-1',
          branchId: 'branch-a',
          currencyCode: 'IRR',
        },
      ]),
      applyFinancePaymentConfirmed: vi.fn().mockResolvedValue('confirmed'),
    };
    const accountLookup = vi.fn().mockResolvedValue({ id: 'account-1' });
    const service = new FinanceInboxService(
      sales as never,
      {} as never,
      {} as never,
      {} as never,
      {
        client: {
          financeSettlementAccount: { findFirst: accountLookup },
        },
      } as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    await expect(
      service.decideReceipt(
        'payment-1',
        {
          version: 1,
          contractId: 'contract-1',
          action: 'APPROVE',
          accountId: 'account-1',
        },
        actor,
      ),
    ).resolves.toEqual({ status: 'RECEIPT_CONFIRMED' });
    expect(accountLookup).toHaveBeenCalledWith({
      where: {
        id: 'account-1',
        branchId: 'branch-a',
        currencyCode: 'IRR',
        isActive: true,
      },
      select: { id: true },
    });
    expect(sales.applyFinancePaymentConfirmed).toHaveBeenCalledWith(
      expect.objectContaining({
        contractId: 'contract-1',
        paymentId: 'payment-1',
        receiptAccountId: 'account-1',
        reviewedByUserId: 'finance-user',
      }),
      actor,
    );
  });

  it('issues customer document delivery after a confirmed receipt without checking supplier purchases', async () => {
    const sales = {
      financeReceipt: vi.fn().mockResolvedValue({
        id: 'payment-1',
        contractId: 'contract-1',
        status: 'PENDING_FINANCE_CONFIRMATION',
        currencyCode: 'IRR',
        financeReceiptAccountId: null,
        contract: { branchId: 'branch-a' },
      }),
      financeInbox: vi.fn().mockResolvedValue([
        {
          paymentId: 'payment-1',
          contractId: 'contract-1',
          branchId: 'branch-a',
          currencyCode: 'IRR',
        },
      ]),
      applyFinancePaymentConfirmed: vi.fn().mockResolvedValue('confirmed'),
      financeCustomerDocumentDeliveryFacts: vi.fn().mockResolvedValue({
        contractId: 'contract-1',
        branchId: 'branch-a',
        salesOwnerUserId: 'sales-owner',
        hasConfirmedPayment: true,
        fullySettled: false,
      }),
    };
    const updateCustomerContract = vi.fn().mockResolvedValue({
      version: 1,
      approved: true,
      basis: 'AFTER_RECEIPT',
      reason: 'تأیید دریافت مشتری',
      exceptionExpiresAt: null,
      updatedAt: '2026-09-20T00:00:00.000Z',
      updatedByUserId: 'finance-user',
    });
    const service = new FinanceInboxService(
      sales as never,
      {} as never,
      {} as never,
      {
        readCustomerContract: vi.fn().mockResolvedValue({ version: 0 }),
        updateCustomerContract,
      } as never,
      {
        client: {
          financeSettlementAccount: {
            findFirst: vi.fn().mockResolvedValue({ id: 'account-1' }),
          },
        },
      } as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );

    await expect(
      service.decideReceipt(
        'payment-1',
        {
          version: 1,
          contractId: 'contract-1',
          action: 'APPROVE',
          accountId: 'account-1',
          documentDelivery: {
            approved: true,
            basis: 'AFTER_RECEIPT',
            reason: 'تأیید دریافت مشتری',
          },
        },
        actor,
      ),
    ).resolves.toMatchObject({
      status: 'RECEIPT_CONFIRMED',
      documentDelivery: { approved: true, basis: 'AFTER_RECEIPT' },
    });
    expect(updateCustomerContract).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 0, basis: 'AFTER_RECEIPT' }),
      expect.objectContaining({
        contractId: 'contract-1',
        hasConfirmedPayment: true,
      }),
      actor,
      expect.any(Function),
    );
  });
  it('rejects a Sales receipt approval with an unavailable explicit destination', async () => {
    const sales = {
      financeReceipt: vi.fn().mockResolvedValue({
        id: 'payment-1',
        contractId: 'contract-1',
        status: 'PENDING_FINANCE_CONFIRMATION',
        currencyCode: 'IRR',
        financeReceiptAccountId: null,
        contract: { branchId: 'branch-a' },
      }),
      financeInbox: vi.fn().mockResolvedValue([
        {
          paymentId: 'payment-1',
          contractId: 'contract-1',
          branchId: 'branch-a',
          currencyCode: 'IRR',
        },
      ]),
      applyFinancePaymentConfirmed: vi.fn(),
    };
    const service = new FinanceInboxService(
      sales as never,
      {} as never,
      {} as never,
      {} as never,
      {
        client: {
          financeSettlementAccount: {
            findFirst: vi.fn().mockResolvedValue(null),
          },
        },
      } as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    await expect(
      service.decideReceipt(
        'payment-1',
        {
          version: 1,
          contractId: 'contract-1',
          action: 'APPROVE',
          accountId: 'unavailable',
        },
        actor,
      ),
    ).rejects.toThrow('حساب مقصد فعال و هم‌ارز با پرداخت نیست.');
    expect(sales.applyFinancePaymentConfirmed).not.toHaveBeenCalled();
  });

  it('sends a Sales receipt back for correction with the required reason', async () => {
    const sales = {
      financeReceipt: vi.fn().mockResolvedValue({
        id: 'payment-1',
        contractId: 'contract-1',
        status: 'PENDING_FINANCE_CONFIRMATION',
        currencyCode: 'IRR',
        financeReceiptAccountId: null,
        contract: { branchId: 'branch-a' },
      }),
      financeInbox: vi.fn().mockResolvedValue([
        {
          paymentId: 'payment-1',
          contractId: 'contract-1',
          branchId: 'branch-a',
        },
      ]),
      applyFinancePaymentCorrection: vi.fn().mockResolvedValue('corrected'),
    };
    const service = new FinanceInboxService(
      sales as never,
      {} as never,
      {} as never,
      {} as never,
      emptyOperationalDatabase() as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    await expect(
      service.decideReceipt(
        'payment-1',
        {
          version: 1,
          contractId: 'contract-1',
          action: 'CORRECTION_REQUIRED',
          reason: 'شماره پیگیری اصلاح شود',
        },
        actor,
      ),
    ).resolves.toEqual({ status: 'CORRECTION_REQUIRED' });
    expect(sales.applyFinancePaymentCorrection).toHaveBeenCalledWith(
      {
        contractId: 'contract-1',
        paymentId: 'payment-1',
        reason: 'شماره پیگیری اصلاح شود',
        reviewedByUserId: 'finance-user',
        branchId: 'branch-a',
      },
      actor,
    );
  });

  it('forwards supplier payment to the Reservations-owned purchase', async () => {
    const delivery = { updateSupplierPayment: vi.fn().mockResolvedValue({}) };
    const service = new FinanceInboxService(
      {} as never,
      {} as never,
      {} as never,
      delivery as never,
      {} as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    const input = {
      expectedVersion: 0,
      status: 'PAID' as const,
      accountId: 'account-1',
      paymentMethodId: 'method-1',
      paidAmount: '50',
      exchangeRateToIrr: '1',
      transferAt: '2026-09-13T12:00:00.000Z',
      reason: '',
    };
    await service.supplierPayment('intake-1', 'purchase-1', input, actor);
    expect(delivery.updateSupplierPayment).toHaveBeenCalledWith(
      'intake-1',
      'purchase-1',
      input,
      'finance-user',
      ['branch-a'],
    );
  });

  it('projects accepted Procurement returns and sends the Finance decision back through the public contract', async () => {
    const procurement = {
      listFinanceTicketPurchases: vi.fn().mockResolvedValue([]),
      listFinanceInvoiceSources: vi.fn().mockResolvedValue([]),
      listFinanceCorrections: vi.fn().mockResolvedValue([
        {
          contract: 'procurement.finance-correction.v1',
          eventId: '3d91b012-767b-4f75-99e1-a302993a4fe1',
          sourceVersion: 1,
          returnId: '9be58f20-83b4-466d-816b-a665bfbfa580',
          requestId: '825120cd-4850-44b8-af2a-8a19d872807b',
          orderId: '42ae689c-0f6b-49bd-b48d-7aeab48219d0',
          receiptItemId: '6f9dfc35-419f-43e9-9788-20643fbf7fc5',
          branchId: 'branch-a',
          quantity: '2',
          reason: 'کالای پذیرفته‌شده مرجوع شد',
          returnedAt: '2026-09-16T08:00:00.000Z',
        },
      ]),
      applyFinanceCorrectionResult: vi.fn().mockResolvedValue('applied'),
    };
    const service = new FinanceInboxService(
      { financeInbox: vi.fn().mockResolvedValue([]) } as never,
      { readFinanceInbox: vi.fn().mockResolvedValue([]) } as never,
      { list: vi.fn().mockResolvedValue([]) } as never,
      {} as never,
      emptyOperationalDatabase() as never,
      procurement as never,
      emptyTicketCosts() as never,
    );

    const inbox = await service.list(actor);
    expect(inbox.items).toEqual([
      expect.objectContaining({
        source: 'PURCHASES',
        kind: 'RETURN_CORRECTION',
        sourceReference: '3d91b012-767b-4f75-99e1-a302993a4fe1',
        status: 'UNDER_REVIEW',
      }),
    ]);

    await expect(
      service.decideProcurementCorrection(
        '3d91b012-767b-4f75-99e1-a302993a4fe1',
        { version: 1, expectedVersion: 1, action: 'APPROVE' },
        actor,
      ),
    ).resolves.toEqual({ status: 'APPROVED' });
    expect(procurement.applyFinanceCorrectionResult).toHaveBeenCalledWith(
      expect.objectContaining({
        contract: 'finance.procurement-correction-result.v1',
        status: 'APPROVED',
        actorUserId: 'finance-user',
      }),
      ['branch-a'],
    );
  });
});

describe('declared and legacy receipt accounts', () => {
  const setup = (destinationAccountId: string | null) => {
    const sales = {
      financeReceipt: vi.fn().mockResolvedValue({
        status: 'PENDING_FINANCE_CONFIRMATION',
        currencyCode: 'IRR',
        destinationAccountId,
        contract: { branchId: 'branch-a' },
      }),
      applyFinancePaymentConfirmed: vi.fn().mockResolvedValue('confirmed'),
    };
    const findFirst = vi.fn().mockResolvedValue({ id: 'declared' });
    const service = new FinanceInboxService(
      sales as never,
      {} as never,
      {} as never,
      {} as never,
      { client: { financeSettlementAccount: { findFirst } } } as never,
      emptyTicketPurchases() as never,
      emptyTicketCosts() as never,
    );
    return { service, sales, findFirst };
  };
  const command = {
    version: 1,
    contractId: 'contract',
    action: 'APPROVE',
  } as const;
  it('uses the saved destination when the client omits account selection', async () => {
    const { service, sales, findFirst } = setup('declared');
    await service.decideReceipt('payment', command, actor);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 'declared',
        branchId: 'branch-a',
        currencyCode: 'IRR',
        isActive: true,
      },
      select: { id: true },
    });
    expect(sales.applyFinancePaymentConfirmed).toHaveBeenCalledWith(
      expect.objectContaining({ receiptAccountId: 'declared' }),
      actor,
    );
  });
  it('rejects replacement of a declared destination before confirmation', async () => {
    const { service, sales, findFirst } = setup('declared');
    await expect(
      service.decideReceipt(
        'payment',
        { ...command, accountId: 'changed' },
        actor,
      ),
    ).rejects.toThrow('حساب مقصد ثبت‌شده در پرداخت قابل تغییر نیست.');
    expect(findFirst).not.toHaveBeenCalled();
    expect(sales.applyFinancePaymentConfirmed).not.toHaveBeenCalled();
  });
  it.each([undefined, null])(
    'confirms an unassigned receipt when accountId is %s',
    async (accountId) => {
      const { service, sales, findFirst } = setup(null);
      await expect(
        service.decideReceipt(
          'payment',
          accountId === undefined ? command : { ...command, accountId },
          actor,
        ),
      ).resolves.toMatchObject({ status: 'RECEIPT_CONFIRMED' });
      expect(findFirst).not.toHaveBeenCalled();
      expect(sales.applyFinancePaymentConfirmed).toHaveBeenCalledWith(
        expect.objectContaining({ receiptAccountId: null }),
        actor,
      );
    },
  );
  it('rejects stale approvals when the contract was cancelled since opening the dialog', async () => {
    const { service, sales } = setup(null);
    sales.financeReceipt.mockResolvedValueOnce({
      status: 'PENDING_FINANCE_CONFIRMATION',
      contract: { status: 'CANCELLED', branchId: 'branch-a' },
    });
    await expect(
      service.decideReceipt('payment', command, actor),
    ).rejects.toThrow('قرارداد لغوشده');
    expect(sales.applyFinancePaymentConfirmed).not.toHaveBeenCalled();
  });
  it('replays an accountless confirmation without recording a second payment', async () => {
    const { service, sales } = setup(null);
    sales.financeReceipt.mockResolvedValueOnce({
      status: 'FINANCE_CONFIRMED',
      destinationAccountId: null,
      financeReceiptAccountId: null,
    });
    await expect(
      service.decideReceipt('payment', command, actor),
    ).resolves.toMatchObject({ status: 'RECEIPT_CONFIRMED' });
    expect(sales.applyFinancePaymentConfirmed).not.toHaveBeenCalled();
  });
  it('rejects an unavailable saved account without falling back', async () => {
    const { service, sales, findFirst } = setup('declared');
    findFirst.mockResolvedValueOnce(null as never);
    await expect(
      service.decideReceipt('payment', command, actor),
    ).rejects.toThrow('حساب مقصد فعال و هم‌ارز با پرداخت نیست.');
    expect(sales.applyFinancePaymentConfirmed).not.toHaveBeenCalled();
  });
});
