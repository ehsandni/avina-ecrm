import { SalesFinanceContractRead } from '../src/sales/finance-contract-read.public';
import { contractLedgerActivity } from '../src/finance/accounting/contract-ledger-activity';
import { readAccountBrowser } from '../src/finance/accounting/accounting-account-browser';
import {
  decidePurchase,
  prepareApprovedPurchase,
  purchaseReviewRows,
} from '../src/finance/operations/purchase-review';
import { FinanceDeliveryService } from '../src/finance/document-delivery/finance-delivery.module';
import { calculateSalesBalances } from '../src/sales/sales.domain';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { ACCOUNTING_PERMISSIONS } from '@nora/contracts';
import { AccountingService } from '../src/finance/accounting/accounting.service';
import { recordFinancialEvent } from '../src/finance/accounting/financial-event.public';
import { createDatabaseClient, type DatabaseClient } from '@nora/database';
import type {
  AuthenticatedActor,
  FinanceFiscalRequestV1,
  FinanceReviewCommandV1,
} from '@nora/contracts';
import {
  accountingTestUrl,
  assertAccountingTestDatabase,
} from './accounting-test-database';
import { FinanceFiscalStorage } from '../src/finance/fiscal-context/finance-fiscal-storage';
import { ContractCompanyScope } from '../src/sales/contract-company-scope.public';
import { SalesFinanceReview } from '../src/sales/finance-sale-review.public';
import { FinanceTicketCostService } from '../src/finance/ticket-cost/finance-ticket-cost.service';
import { SalesRepository } from '../src/sales/sales.repository';
const url = accountingTestUrl('ACCOUNTING_TEST_DATABASE_URL');
describe.skipIf(!url)('operational reviews on isolated PostgreSQL', () => {
  let db: DatabaseClient,
    service: SalesFinanceReview,
    scope: FinanceFiscalRequestV1,
    repo: SalesRepository;
  const storage = new FinanceFiscalStorage(),
    branch = randomUUID(),
    user = randomUUID(),
    entity = randomUUID(),
    other = randomUUID(),
    bookId = randomUUID();
  const actor: AuthenticatedActor = {
    userId: user,
    branchIds: [branch],
    sessionId: randomUUID(),
    permissions: [
      'finance.read',
      'finance.sale.approve',
      'finance.sale.reject',
      'finance.purchase.approve',
      'finance.purchase.reject',
      'finance.review.return',
    ],
  };
  beforeAll(async () => {
    assertAccountingTestDatabase(url!, '55437', 'accounting_test');
    db = createDatabaseClient(url);
    await db.branch.create({
      data: { id: branch, code: branch, name: 'Review fixture' },
    });
    await db.user.create({
      data: {
        id: user,
        username: user,
        displayName: 'Review fixture',
        passwordHash: 'not-a-login',
      },
    });
    for (const id of [entity, other])
      await db.legalEntity.create({
        data: {
          id,
          code: 'T_' + id.slice(0, 8),
          persianName: 'Review fixture ' + id.slice(0, 5),
        },
      });
    await db.accountingBook.create({
      data: {
        id: bookId,
        branchId: branch,
        legalEntityId: entity,
        code: '001',
        title: 'Fixture',
        baseCurrency: 'IRR',
      },
    });
    const year = await db.accountingConfiguration.create({
      data: {
        bookId,
        kind: 'fiscal-years',
        code: '1405',
        title: '1405',
        attributes: {},
      },
    });
    const period = await db.accountingPeriod.create({
      data: {
        bookId,
        fiscalYearId: year.id,
        startDate: '2026-03-21',
        endDate: '2027-03-20',
        isDefault: true,
      },
    });
    if (period.status !== 'OPEN')
      throw new Error('Fixture period must be open');
    const selection = {
      ...period,
      status: 'OPEN' as const,
      yearActive: true,
      code: '1405',
      title: '1405',
    };
    scope = {
      actorId: user,
      period: selection,
      periods: [selection],
      bookId,
      bookVersion: 1,
      company: { id: entity, code: 'TEST', title: 'Fixture' },
      companySelection: 'TEST',
      isAggregate: false,
      issuerCompanyId: entity,
      issuerCompanyIds: [entity],
      defaultPeriodId: period.id,
      mode: 'default',
    };
    await db.accountingConfiguration.create({
      data: {
        bookId,
        kind: 'approval-policies',
        code: 'POL',
        title: 'Synthetic approval',
        attributes: {
          currency: 'IRR',
          minAmount: '0',
          maxAmount: '',
          permission: 'finance.journal.approve',
          allowSelfApproval: true,
        },
      },
    });
    service = new SalesFinanceReview(
      { client: db } as never,
      new ContractCompanyScope({ client: db } as never, {} as never),
    );
    repo = new SalesRepository({ client: db } as never);
  });
  afterAll(async () => {
    await db?.$disconnect();
  });
  const create = (issuer = entity) =>
    db.salesContract.create({
      data: {
        contractNumber: 'SRC-' + randomUUID().slice(0, 12),
        legalEntityId: issuer,
        ownerUserId: user,
        branchId: branch,
        customerId: user,
        payerCustomerId: user,
        customerNameSnapshot: 'Synthetic',
        tripType: 'ONE_WAY',
        originId: branch,
        destinationId: user,
        departureDate: new Date('2026-07-01'),
        status: 'CONFIRMED',
        confirmedAt: new Date('2026-06-01'),
        createIdempotencyKey: randomUUID(),
        createRequestFingerprint: 'a'.repeat(64),
        priceComponents: {
          create: [
            {
              type: 'BASE',
              title: 'Fare',
              currencyCode: 'EUR',
              amount: '20000.1001',
            },
            {
              type: 'DISCOUNT',
              title: 'Discount',
              currencyCode: 'EUR',
              amount: '0.1000',
            },
          ],
        },
      },
    });
  const review = (
    id: string,
    action: FinanceReviewCommandV1,
    principal = actor,
  ) =>
    storage.run({ ...scope, actorId: principal.userId }, () =>
      service.decide(id, action, principal),
    );
  it('binds website events once to the issuer default within Tehran year boundaries, even without posting rules', async () => {
    const sale = await create(),
      foreign = await create(other);
    await expect(
      db.$transaction(async (tx) => {
        const capture = async (
          instant: string,
          recordId = randomUUID(),
          requestId = sale.id,
        ) => {
          const id = await recordFinancialEvent(tx, {
            source: 'SALES',
            kind: 'SALES_CONTRACT_CONFIRMED',
            recordId,
            requestId,
            occurredAt: new Date(instant),
            currency: 'IRR',
            amount: '123',
            branchId: branch,
            actorId: user,
          });
          return tx.financeAccountingEvent.findUniqueOrThrow({ where: { id } });
        };
        const where = { id: scope.period!.id };
        const first = '2026-03-20T20:30:00Z',
          record = randomUUID();
        const saved = await capture(first, record);
        expect(saved).toMatchObject({
          fiscalPeriodId: where.id,
          lastError: null,
        });
        expect((await capture('2027-03-20T20:29:59.999Z')).fiscalPeriodId).toBe(
          where.id,
        );
        for (const date of ['2026-03-20T20:29:59.999Z', '2027-03-20T20:30:00Z'])
          expect(await capture(date)).toMatchObject({
            fiscalPeriodId: null,
            lastError: expect.stringContaining('بازه'),
          });
        expect(await capture(first, randomUUID(), foreign.id)).toMatchObject({
          fiscalPeriodId: null,
          lastError: expect.stringContaining('دفتر'),
        });
        await tx.accountingPeriod.update({ where, data: { isDefault: false } });
        expect(await capture(first, record)).toMatchObject({
          id: saved.id,
          fiscalPeriodId: where.id,
        });
        expect(await capture(first)).toMatchObject({
          fiscalPeriodId: null,
          lastError: expect.stringContaining('پیش‌فرض'),
        });
        await tx.accountingPeriod.update({
          where,
          data: { isDefault: true, status: 'CLOSED' },
        });
        expect(await capture(first)).toMatchObject({
          fiscalPeriodId: null,
          lastError: expect.stringContaining('بسته'),
        });
        throw new Error('rollback website events');
      }),
    ).rejects.toThrow('rollback website events');
  });
  it('reviews an unpaid sale once, protects its source and reopens changed prices', async () => {
    const sale = await create(),
      foreign = await create(other);
    const command: FinanceReviewCommandV1 = {
      operationId: randomUUID(),
      sourceVersion: 1,
      expectedFinanceVersion: 0,
      action: 'APPROVE',
    };
    const list = await storage.run(scope, () => service.list(actor));
    expect(list.find((i) => i.sourceReference === sale.id)).toMatchObject({
      status: 'NEW',
      settlement: null,
      amount: { currencyCode: 'EUR', amount: '20000.0001' },
    });
    expect(list.some((i) => i.sourceReference === foreign.id)).toBe(false);
    await expect(review(foreign.id, command)).rejects.toThrow();
    await expect(
      review(sale.id, command, { ...actor, permissions: ['finance.read'] }),
    ).rejects.toThrow();
    await expect(
      review(sale.id, { ...command, action: 'REJECT', reason: ' ' }),
    ).rejects.toThrow();
    const results = await Promise.allSettled([
      review(sale.id, command),
      review(
        sale.id,
        {
          ...command,
          operationId: randomUUID(),
          action: 'REJECT',
          reason: 'review evidence',
        },
        { ...actor, userId: randomUUID() },
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    if (results[0].status === 'fulfilled') {
      expect(await review(sale.id, command)).toEqual(results[0].value);
      await expect(
        review(sale.id, { ...command, reason: 'changed' }),
      ).rejects.toThrow();
    }
    expect(
      await db.salesContractAuditEvent.count({
        where: { contractId: sale.id, action: 'finance.sale.review' },
      }),
    ).toBe(1);
    expect(
      await db.salesContractPaymentEntry.count({
        where: { contractId: sale.id },
      }),
    ).toBe(0);
    expect(
      await db.financeAccountingEvent.count({ where: { requestId: sale.id } }),
    ).toBe(0);
    await db.salesContract.update({
      where: { id: sale.id },
      data: {
        version: { increment: 1 },
        priceComponents: {
          create: {
            type: 'BASE',
            title: 'Additional item',
            amount: '22',
            currencyCode: 'IRR',
          },
        },
      },
    });
    const item = (await storage.run(scope, () => service.list(actor))).find(
      (i) => i.sourceReference === sale.id,
    )!;
    expect(item).toMatchObject({
      financeVersion: 1,
      sourceVersion: 2,
      status: 'NEW',
      amount: null,
    });
    expect(item.saleReview?.totals).toHaveLength(2);
    expect(item.saleReview?.decisions).toHaveLength(1);
  });
  it('shows a priced ticket only in its designated book, even when branches are shared', async () => {
    const request = await db.procurementTicketPurchaseRequest.create({
      data: {
        branchId: branch,
        catalogProductReference: randomUUID(),
        title: 'Ticket fixture',
        createdByUserId: user,
        createKey: randomUUID(),
        fingerprint: 'c'.repeat(64),
      },
    });
    const cost = await db.financeTicketPurchaseCostRevision.create({
      data: {
        requestId: request.id,
        branchId: branch,
        actorUserId: user,
        version: 1,
        adultUnitCost: '100',
        childUnitCost: '50',
        invoiceAmount: '100',
        currencyCode: 'EUR',
      },
    });
    const queue = new FinanceTicketCostService(
      { client: db } as never,
      {} as never,
    );
    const read = (ctx: FinanceFiscalRequestV1) =>
      storage.run(ctx, () => queue.queueStates([request.id]));
    expect((await read(scope)).size).toBe(0);
    const type = await db.accountingConfiguration.create({
      data: {
        bookId,
        kind: 'DETAIL_TYPE',
        code: 'TEST',
        title: 'Fixture',
        attributes: {},
      },
    });
    const owner = await db.accountingDetail.create({
      data: {
        bookId,
        typeId: type.id,
        code: '40000001',
        title: 'Fixture',
        attributes: {},
      },
    });
    await db.financePayeeDesignation.create({
      data: { bookId, ownerId: owner.id, costId: cost.id, createdBy: user },
    });
    expect((await read(scope)).get(request.id)?.costRevisionId).toBe(cost.id);
    const foreign = {
      ...scope,
      bookId: randomUUID(),
      issuerCompanyIds: [other],
    };
    expect((await read(foreign)).size).toBe(0);
    const command: FinanceReviewCommandV1 = {
      action: 'APPROVE',
      operationId: randomUUID(),
      sourceVersion: 1,
      expectedFinanceVersion: 0,
    };
    await expect(
      storage.run(foreign, () =>
        decidePurchase(db, 'TICKET', cost.id, command, actor),
      ),
    ).rejects.toThrow();
    const decision = await storage.run(scope, () =>
      decidePurchase(db, 'TICKET', cost.id, command, actor),
    );
    expect(decision.status).toBe('APPROVED');
    expect(
      await db.financeTicketPurchasePaymentRevision.count({
        where: { costRevisionId: cost.id },
      }),
    ).toBe(0);
    expect(
      await storage.run(scope, () =>
        decidePurchase(db, 'TICKET', cost.id, command, actor),
      ),
    ).toEqual(decision);
  });
  it('issues a balanced posted ticket payable before any broker transfer, without an automatic rule', async () => {
    const shared = await db.branch.create({
      data: { code: randomUUID(), name: 'Shared branch' },
    });
    const request = await db.procurementTicketPurchaseRequest.create({
      data: {
        branchId: shared.id,
        catalogProductReference: randomUUID(),
        title: 'Credit ticket',
        createdByUserId: user,
        createKey: randomUUID(),
        fingerprint: 'd'.repeat(64),
      },
    });
    const cost = await db.financeTicketPurchaseCostRevision.create({
      data: {
        bookId,
        requestId: request.id,
        branchId: shared.id,
        actorUserId: user,
        version: 1,
        adultUnitCost: '1250000',
        childUnitCost: '0',
        invoiceAmount: '1250000',
        currencyCode: 'IRR',
      },
    });
    const maker = {
      ...actor,
      branchIds: [branch, shared.id],
      permissions: [
        ...actor.permissions,
        ...ACCOUNTING_PERMISSIONS,
        'finance.account.manage' as const,
      ],
    };
    const ledger = new AccountingService(
      { client: db } as never,
      {
        branches: async () => [{ id: branch }],
        displayNames: async () => [],
      } as never,
    );
    await expect(
      db.$transaction(async (tx) => {
        const id = await recordFinancialEvent(tx, {
          kind: 'TICKET_PAYABLE',
          source: 'TICKET',
          recordId: cost.id,
          requestId: request.id,
          branchId: shared.id,
          actorId: user,
          occurredAt: new Date('2026-07-01'),
          amount: '1250000',
          currency: 'IRR',
        });
        expect(
          await tx.financeAccountingEvent.findUniqueOrThrow({ where: { id } }),
        ).toMatchObject({ fiscalPeriodId: scope.period!.id });
        throw new Error('rollback synthetic purchase');
      }),
    ).rejects.toThrow('rollback synthetic purchase');
    const getEvents = () =>
      ledger.financialEvents(bookId, maker, {
        inboxSource: 'TICKET',
        inboxIds: cost.id,
      });
    const prepare = () =>
      storage.run(scope, () =>
        prepareApprovedPurchase(db, 'TICKET', cost.id, maker),
      );
    await expect(prepare()).rejects.toThrow();
    expect((await getEvents()).items).toHaveLength(0);
    const cmd: FinanceReviewCommandV1 = {
      action: 'APPROVE',
      operationId: randomUUID(),
      sourceVersion: 1,
      expectedFinanceVersion: 0,
    };
    const approve = () =>
      storage.run(scope, () =>
        decidePurchase(db, 'TICKET', cost.id, cmd, maker),
      );
    await Promise.all([approve(), approve()]);
    const events = await getEvents();
    expect(events.items).toMatchObject([
      {
        kind: 'TICKET_PAYABLE',
        journal: null,
        amount: '1250000',
        currency: 'IRR',
        dailyPosting: false,
        occurredAt: cost.createdAt.toISOString(),
      },
    ]);
    expect(
      (
        await ledger.financialEvents(
          bookId,
          { ...maker, branchIds: [branch] },
          { inboxSource: 'TICKET', inboxIds: cost.id },
        )
      ).items,
    ).toHaveLength(0);
    const eventId = events.items[0]!.id;
    expect(
      await db.financeAccountingEvent.findUniqueOrThrow({
        where: { id: eventId },
      }),
    ).toMatchObject({ fiscalPeriodId: scope.period!.id });
    expect((await prepare()).id).toBe(eventId);
    const run = async (
      action: string,
      payload: Record<string, unknown>,
      expectedVersion?: number,
      principal = maker,
    ) =>
      (await ledger.command(
        bookId,
        action,
        { key: randomUUID(), payload, expectedVersion },
        principal,
      )) as { id: string; status: string; version: number };
    const type = await run('save-configuration', {
      kind: 'voucher-types',
      code: '02',
      title: 'خرید',
    });
    const group = await run('save-account', {
      code: '2',
      title: 'Purchases',
      level: 'GROUP',
      nature: 'DEBIT',
    });
    const general = await run('save-account', {
      code: '21',
      title: 'Ledger',
      level: 'GENERAL',
      nature: 'DEBIT',
      parentId: group.id,
    });
    const debit = await run('save-account', {
      code: '2101',
      title: 'Ticket',
      level: 'SUBSIDIARY',
      nature: 'DEBIT',
      parentId: general.id,
    });
    const credit = await run('save-account', {
      code: '2102',
      title: 'Broker debt',
      level: 'SUBSIDIARY',
      nature: 'CREDIT',
      parentId: general.id,
    });
    const post = (periodId?: string) =>
      run('financial-event-journal', {
        ...(periodId ? { periodId } : {}),
        eventId,
        typeId: type.id,
        debitAccountId: debit.id,
        creditAccountId: credit.id,
      });
    await expect(post(randomUUID())).rejects.toThrow(
      'رویداد مالی به سال یا دفتر دیگری اختصاص دارد',
    );
    let journal = await post();
    expect(journal.status).toBe('DRAFT');
    expect((await post()).id).toBe(journal.id);
    const checker = await db.user.create({
      data: {
        username: randomUUID(),
        displayName: 'Independent',
        passwordHash: 'not-a-login',
      },
    });
    for (const action of ['submit', 'approve', 'post'])
      journal = await run(
        action,
        { id: journal.id },
        journal.version,
        action === 'approve' ? { ...maker, userId: checker.id } : maker,
      );
    expect((await getEvents()).items).toMatchObject([
      {
        journal: {
          id: journal.id,
          status: 'POSTED',
          number: expect.any(Number),
        },
      },
    ]);
    const saved = await db.accountingJournal.findUniqueOrThrow({
      where: { id: journal.id },
      include: { lines: { orderBy: { position: 'asc' } } },
    });
    expect(
      saved.lines.map((l) => [
        l.accountId,
        l.debit.toString(),
        l.credit.toString(),
      ]),
    ).toEqual([
      [debit.id, '1250000', '0'],
      [credit.id, '0', '1250000'],
    ]);
    expect(
      await db.financeTicketPurchasePaymentRevision.count({
        where: { costRevisionId: cost.id },
      }),
    ).toBe(0);
    expect(
      await db.financeAccountingEvent.count({
        where: { requestId: request.id },
      }),
    ).toBe(1);
  });
  it('approves a 45m toman hotel purchase, settles 20m once and tracks two receipts plus three separate purchases', async () => {
    await db.accountingPostingPolicy.create({
      data: {
        bookId,
        version: 1,
        enabled: true,
        automatic: false,
        timeZone: 'UTC',
        cutoff: '23:30',
        actorId: user,
        kinds: [
          'SALES_CONTRACT_CONFIRMED',
          'RESERVATION_PAYABLE',
          'RESERVATION_PAYMENT',
          'CUSTOMER_RECEIPT',
        ],
      },
    });
    const sale = await create();
    const amount = '450000000'; // Database currency is IRR. One toman equals ten rials.
    await db.salesContractPriceComponent.deleteMany({
      where: { contractId: sale.id },
    });
    await db.salesContractPriceComponent.create({
      data: {
        contractId: sale.id,
        type: 'BASE',
        title: 'Synthetic sale',
        amount: '1000000000',
        currencyCode: 'IRR',
      },
    });
    const approve: FinanceReviewCommandV1 = {
      action: 'APPROVE',
      operationId: randomUUID(),
      sourceVersion: 1,
      expectedFinanceVersion: 0,
    };
    expect((await review(sale.id, approve)).status).toBe('APPROVED');
    const saleEffect = await db.accountingPostingEffect.findFirstOrThrow({
      where: { saleDecisionId: approve.operationId, contractId: sale.id },
    });
    expect(saleEffect).toMatchObject({
      kind: 'SALES_CONTRACT_CONFIRMED',
      category: 'TRADE',
      bookId,
      state: 'READY',
    });
    expect(saleEffect.amount.toString()).toBe('1000000000');
    expect(
      await db.salesContractPaymentEntry.count({
        where: { contractId: sale.id },
      }),
    ).toBe(0);
    const account = await db.financeSettlementAccount.create({
      data: {
        branchId: branch,
        title: randomUUID(),
        kind: 'CASH',
        currencyCode: 'IRR',
        createdByUserId: user,
      },
    });
    const personType = await db.accountingConfiguration.create({
      data: {
        bookId,
        kind: 'detail-types',
        code: 'P',
        title: 'شخص',
        attributes: {},
      },
    });
    const cashier = await db.accountingDetail.create({
      data: {
        bookId,
        typeId: personType.id,
        code: '20000001',
        title: 'صندوقدار آزمایشی',
        attributes: {},
      },
    });
    await db.treasuryInstrument.create({
      data: { id: account.id, bookId, operatorId: cashier.id },
    });
    const supplier = await db.masterOrganization.create({
      data: {
        code: 'S' + randomUUID().slice(0, 8).toUpperCase(),
        legalName: 'Synthetic supplier',
        displayName: 'Synthetic supplier',
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    const method = await db.masterPaymentMethod.create({
      data: {
        code: 'PM' + randomUUID().slice(0, 10).toUpperCase(),
        name: 'Synthetic cash',
        channel: 'CASH',
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    const intake = await db.reservationIntake.create({
      data: {
        requestId: randomUUID(),
        contractId: sale.id,
        contractVersion: 1,
        branchId: branch,
        fingerprint: 'f'.repeat(64),
        snapshot: { contractNumber: sale.contractNumber },
      },
    });
    const purchase = (version: number, key: string, price = amount) =>
      db.reservationServicePurchase.create({
        data: {
          intakeId: intake.id,
          version,
          serviceClientKey: key,
          serviceKind: 'HOTEL',
          supplierOrganizationId: supplier.id,
          serviceTitleSnapshot: 'Synthetic hotel',
          supplierNameSnapshot: 'Synthetic supplier',
          amount: price,
          currencyCode: 'IRR',
          actorUserId: user,
          idempotencyKey: randomUUID(),
          fingerprint: 'f'.repeat(64),
        },
      });
    const [first, second, third] = await Promise.all([
      purchase(1, 'hotel-a'),
      purchase(2, 'hotel-b'),
      purchase(3, 'hotel-c'),
    ]);
    const decision = (
      id: string,
      cmd: FinanceReviewCommandV1,
      principal = actor,
    ) =>
      storage.run({ ...scope, actorId: principal.userId }, () =>
        decidePurchase(db, 'SERVICE', id, cmd, principal),
      );
    const command = { ...approve, operationId: randomUUID() };
    await expect(
      decision(first.id, command, { ...actor, branchIds: [] }),
    ).rejects.toThrow();
    const both = await Promise.all([
      decision(first.id, command),
      decision(first.id, command),
    ]);
    expect(both[0]).toEqual(both[1]);
    await expect(
      decision(first.id, { ...command, action: 'REJECT', reason: 'cost' }),
    ).rejects.toThrow();
    expect(
      await db.financeSupplierPaymentRevision.count({
        where: { purchaseId: first.id },
      }),
    ).toBe(0);
    expect(
      await db.financeAccountingEvent.findMany({
        where: { requestId: first.id },
      }),
    ).toMatchObject([
      {
        kind: 'RESERVATION_PAYABLE',
        settlementAccountId: null,
        journalId: null,
      },
    ]);
    const pay = {
      operationId: randomUUID(),
      reason: '',
      expectedVersion: 0,
      status: 'PAID' as const,
      accountId: account.id,
      paymentMethodId: method.id,
      paidAmount: '200000000',
      exchangeRateToIrr: '1',
      transferAt: new Date().toISOString(),
      paymentReference: 'fixture',
    };
    const delivery = new FinanceDeliveryService(
      { client: db } as never,
      {} as never,
    );
    const execute = () =>
      storage.run(scope, () =>
        delivery.updateSupplierPayment(intake.id, first.id, pay, user, [
          branch,
        ]),
      );
    await execute();
    await execute();
    expect(
      await db.financeAccountingEvent.count({
        where: { requestId: first.id, kind: 'RESERVATION_PAYABLE' },
      }),
    ).toBe(1);
    expect(
      await db.financeAccountingEvent.count({
        where: { requestId: first.id, kind: 'RESERVATION_PAYMENT' },
      }),
    ).toBe(1);
    const purchaseEffect = await db.accountingPostingEffect.findFirstOrThrow({
      where: {
        kind: 'RESERVATION_PAYABLE',
        decision: { request: { servicePurchaseId: first.id } },
      },
    });
    expect(purchaseEffect.contractId).toBe(sale.id);
    expect(purchaseEffect.amount.toString()).toBe('450000000');
    const paidEffect = await db.accountingPostingEffect.findFirstOrThrow({
      where: { contractId: sale.id, kind: 'RESERVATION_PAYMENT' },
    });
    expect(paidEffect.amount.toString()).toBe('200000000');
    expect(purchaseEffect.id).not.toBe(paidEffect.id);
    const payments = await db.financeSupplierPaymentRevision.findMany({
      where: { purchaseId: first.id },
    });
    expect(payments).toHaveLength(1);
    expect(payments[0]!.remainingAmount?.toString()).toBe('250000000');
    const reject = {
      ...command,
      action: 'CORRECTION_REQUIRED' as const,
      operationId: randomUUID(),
      sourceVersion: 2,
      reason: 'اصلاح هزینه',
    };
    await decision(second.id, reject);
    await expect(
      storage.run(scope, () =>
        delivery.updateSupplierPayment(
          intake.id,
          second.id,
          { ...pay, operationId: randomUUID() },
          user,
          [branch],
        ),
      ),
    ).rejects.toThrow(/اصلاح/);
    const archive = await storage.run(scope, () =>
      purchaseReviewRows(db, [], actor),
    );
    expect(archive.find((r) => r.sourceReference === first.id)).toMatchObject({
      sourceVersion: 1,
      amount: { amount: '450000000', currencyCode: 'IRR' },
      settlement: { paidAmount: '200000000', remainingAmount: '250000000' },
    });
    expect(
      archive.find((r) => r.sourceReference === second.id)?.purchaseReview
        ?.decisions[0]?.reason,
    ).toBe('اصلاح هزینه');
    const replacement = await purchase(4, 'hotel-b');
    expect(
      (
        await decision(replacement.id, {
          ...command,
          operationId: randomUUID(),
          sourceVersion: 4,
        })
      ).status,
    ).toBe('APPROVED');
    expect((await decision(second.id, reject)).status).toBe(
      'CORRECTION_REQUIRED',
    );
    await decision(third.id, {
      ...command,
      operationId: randomUUID(),
      sourceVersion: 3,
    });
    const receipt = (value: string) =>
      db.salesContractPaymentEntry.create({
        data: {
          contractId: sale.id,
          amount: value,
          currencyCode: 'IRR',
          method: 'CASH',
          dueAt: new Date(),
          createdByUserId: user,
          idempotencyKey: randomUUID(),
          requestFingerprint: 'b'.repeat(64),
        },
      });
    const [deposit, later] = await Promise.all([
      receipt('300000000'),
      receipt('100000000'),
    ]);
    expect(deposit.status).toBe('PENDING_FINANCE_CONFIRMATION');
    await storage.run(scope, () =>
      repo.applyFinanceConfirmation({
        contractId: sale.id,
        paymentId: deposit.id,
        receiptAccountId: account.id,
        financePaymentReference: 'fixture',
        financeConfirmationId: randomUUID(),
        confirmedAt: new Date().toISOString(),
        reviewedByUserId: user,
      }),
    );
    const stored = await db.salesContract.findUniqueOrThrow({
      where: { id: sale.id },
      include: { priceComponents: true, payments: true },
    });
    const balances = calculateSalesBalances(
      stored.priceComponents.map((p) => ({
        ...p,
        amount: p.amount.toString(),
      })),
      stored.payments.map((p) => ({ ...p, amount: p.amount.toString() })),
    );
    expect(balances[0]?.outstanding).toBe('700000000');
    expect(
      new Set([first.id, second.id, third.id, deposit.id, later.id]).size,
    ).toBe(5);
    const secondSale = await create();
    await db.salesContractPriceComponent.updateMany({
      where: { contractId: secondSale.id, type: 'BASE' },
      data: { currencyCode: 'IRR', amount: '20000' },
    });
    await db.salesContractPriceComponent.updateMany({
      where: { contractId: secondSale.id, type: 'DISCOUNT' },
      data: { currencyCode: 'IRR', amount: '100' },
    });
    await review(secondSale.id, { ...approve, operationId: randomUUID() });
    const thirdSale = await create();
    await db.salesContractPriceComponent.updateMany({
      where: { contractId: thirdSale.id, type: 'BASE' },
      data: { currencyCode: 'IRR', amount: '33000' },
    });
    await db.salesContractPriceComponent.updateMany({
      where: { contractId: thirdSale.id, type: 'DISCOUNT' },
      data: { currencyCode: 'IRR', amount: '300' },
    });
    await review(thirdSale.id, { ...approve, operationId: randomUUID() });
    const gatewayAccount = await db.financeSettlementAccount.create({
      data: {
        branchId: branch,
        title: randomUUID(),
        kind: 'BANK',
        currencyCode: 'IRR',
        createdByUserId: user,
      },
    });
    const online = await db.salesContractPaymentEntry.update({
      where: { id: (await receipt('1000')).id },
      data: {
        method: 'ONLINE_GATEWAY',
        financeConfirmedAt: new Date(),
        financeReceiptAccountId: gatewayAccount.id,
      },
    });
    const captureOnline = () =>
      db.$transaction((tx) =>
        recordFinancialEvent(
          tx,
          {
            source: 'SALES',
            kind: 'CUSTOMER_RECEIPT',
            recordId: online.id,
            settlementAccountId: gatewayAccount.id,
            requestId: sale.id,
            occurredAt: online.financeConfirmedAt!,
            currency: 'IRR',
            amount: '1000',
            branchId: branch,
            actorId: user,
          },
          true,
        ),
      );
    await expect(captureOnline()).rejects.toThrow('دریافت قطعی درگاه');
    expect(
      await db.financeAccountingEvent.count({ where: { recordId: online.id } }),
    ).toBe(0);
    await db.salesContractPaymentEntry.update({
      where: { id: online.id },
      data: {
        status: 'FINANCE_CONFIRMED',
        financeConfirmedByRef: randomUUID(),
      },
    });
    const event = await captureOnline();
    expect(
      await db.financeAccountingEvent.findUniqueOrThrow({
        where: { id: event },
      }),
    ).toMatchObject({ fiscalPeriodId: scope.period!.id });
    expect(
      await db.accountingPostingEffect.findUnique({
        where: { eventId: event },
      }),
    ).toMatchObject({
      bookId,
      periodId: scope.period!.id,
      contractId: sale.id,
      facts: expect.objectContaining({ method: 'ONLINE_GATEWAY' }),
    });
    const ledgerActor = {
      ...actor,
      permissions: [
        ...actor.permissions,
        ...ACCOUNTING_PERMISSIONS,
        'finance.account.manage' as const,
      ],
    };
    const ledger = new AccountingService(
      { client: db } as never,
      {
        branches: async () => [{ id: branch }],
        displayNames: async () => [],
      } as never,
      undefined,
      undefined,
      new ContractCompanyScope({ client: db } as never, {} as never),
    );
    const contractEvents = await storage.run(scope, () =>
      ledger.financialEvents(bookId, ledgerActor, {
        inboxSource: 'SALES',
        inboxIds: sale.id,
      }),
    );
    expect(contractEvents.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'RESERVATION_PAYABLE',
          requestId: first.id,
          dailyPosting: true,
        }),
        expect.objectContaining({
          kind: 'RESERVATION_PAYMENT',
          requestId: first.id,
          dailyPosting: true,
        }),
        expect.objectContaining({
          kind: 'CUSTOMER_RECEIPT',
          requestId: sale.id,
          dailyPosting: true,
        }),
      ]),
    );
    expect(
      contractEvents.items.some((row) => row.kind === 'TICKET_PAYABLE'),
    ).toBe(false);
    await expect(
      storage.run({ ...scope, issuerCompanyIds: [other] }, () =>
        ledger.financialEvents(bookId, ledgerActor, {
          inboxSource: 'SALES',
          inboxIds: sale.id,
        }),
      ),
    ).rejects.toThrow();
    const run = async (
      action: string,
      payload: Record<string, unknown>,
      expectedVersion?: number,
    ) =>
      (await ledger.command(
        bookId,
        action,
        { key: randomUUID(), payload, expectedVersion },
        ledgerActor,
      )) as Record<string, unknown>;
    const typeId = (
      await run('save-configuration', {
        kind: 'voucher-types',
        code: '01',
        title: 'Synthetic general voucher',
      })
    ).id;
    const group = await run('save-account', {
      code: '1',
      title: 'Synthetic assets',
      level: 'GROUP',
      nature: 'DEBIT',
    });
    const general = await run('save-account', {
      code: '11',
      title: 'Synthetic general',
      level: 'GENERAL',
      nature: 'DEBIT',
      parentId: group.id,
    });
    const debit = await run('save-account', {
      code: '1101',
      title: 'Synthetic debit',
      level: 'SUBSIDIARY',
      nature: 'DEBIT',
      parentId: general.id,
    });
    const credit = await run('save-account', {
      code: '1102',
      title: 'Synthetic credit',
      level: 'SUBSIDIARY',
      nature: 'CREDIT',
      parentId: general.id,
    });
    await expect(
      run(
        'daily-rule',
        {
          code: 'UNAPPROVED_SALE',
          kind: 'SALES_CONTRACT_CONFIRMED',
          currency: 'IRR',
          effectiveFrom: '2020-01-01',
          definition: {
            typeId,
            lines: [
              { accountId: debit.id, side: 'debit', component: 'amount' },
              { accountId: credit.id, side: 'credit', component: 'amount' },
            ],
          },
        },
        0,
      ),
    ).rejects.toThrow(/سیاست مصوب/);
    const cash = await run('save-account', {
      code: '1103',
      title: 'Synthetic funds',
      level: 'SUBSIDIARY',
      nature: 'DEBIT',
      parentId: general.id,
    });
    for (const kind of ['CUSTOMER_RECEIPT', 'RESERVATION_PAYMENT']) {
      const inflow = kind === 'CUSTOMER_RECEIPT';
      await run(
        'daily-rule',
        {
          code: kind,
          kind,
          currency: 'IRR',
          effectiveFrom: '2020-01-01',
          definition: {
            typeId,
            lines: [
              {
                accountId: inflow ? cash.id : credit.id,
                side: 'debit',
                component: 'amount',
              },
              {
                accountId: inflow ? debit.id : cash.id,
                side: 'credit',
                component: 'amount',
              },
            ],
          },
        },
        0,
      );
    }
    for (const kind of [
      'SALES_CONTRACT_CONFIRMED',
      'RESERVATION_PAYABLE',
      'TRADE_CORRECTION',
    ])
      await run(
        'daily-rule',
        {
          code: kind,
          kind,
          currency: 'IRR',
          effectiveFrom: '2020-01-01',
          definition: {
            typeId,
            salesTreatment:
              kind === 'SALES_CONTRACT_CONFIRMED' ? 'RECOGNIZED' : '',
            criteria:
              kind === 'TRADE_CORRECTION' ? { subtype: 'DECREASE' } : {},
            lines: [
              {
                accountId: kind === 'TRADE_CORRECTION' ? credit.id : debit.id,
                side: 'debit',
                component: 'amount',
              },
              {
                accountId: kind === 'TRADE_CORRECTION' ? debit.id : credit.id,
                side: 'credit',
                component: 'amount',
              },
            ],
          },
        },
        0,
      );
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(saleEffect.dueAt.getTime() + 1000));
    try {
      const payload = { date: saleEffect.targetDate, category: 'TRADE' };
      const draft = await run('daily-run', payload);
      expect(draft).toMatchObject({ state: 'PREPARED', failed: 0 });
      const posted = await run(
        'daily-finalize',
        payload,
        Number(draft.journalVersion),
      );
      expect(posted.state).toBe('POSTED');
      const members = await db.accountingPostingEffect.findMany({
        where: {
          slot: { journalId: String(posted.journalId) },
          state: 'POSTED',
        },
        include: { lines: true },
      });
      expect(new Set(members.map((e) => e.contractId))).toEqual(
        new Set([sale.id, secondSale.id, thirdSale.id]),
      );
      expect(members.every((e) => e.lines.length === 2)).toBe(true);
      const middleEffect = members.find(
        (effect) => effect.contractId === secondSale.id,
      )!;
      const middle = await db.$transaction((tx) =>
        readAccountBrowser(
          tx,
          bookId,
          scope.period!.id,
          scope.period!.startDate,
          scope.period!.endDate,
          {
            axis: 'SUBSIDIARY',
            selectedKey: String(debit.id),
            export: 'true',
            exportScope: 'all',
          },
          secondSale.id,
        ),
      );
      expect(middle.lines).toHaveLength(1);
      expect(middle.lines[0]).toMatchObject({
        debit: '19900',
        credit: '0',
        journalId: posted.journalId,
      });
      expect(middleEffect.lines.map((l) => l.lineId)).toContain(
        middle.lines[0]!.id,
      );
      const holder = { client: db } as never;
      const salesReader = new SalesFinanceContractRead(
        holder,
        new ContractCompanyScope(holder, {
          current: async () => ({
            data: {
              isAggregate: false,
              legalEntity: { id: scope.company!.id },
            },
          }),
        } as never),
        {} as never,
        {} as never,
      );
      const reports = new AccountingService(
        holder,
        {
          branches: async () => [{ id: branch }],
          displayNames: async () => [],
        } as never,
        undefined,
        undefined,
        undefined,
        undefined,
        storage,
        undefined,
        undefined,
        salesReader,
      );
      const target = String(posted.journalId);
      const document = await storage.run(scope, () =>
        reports.journals(bookId, { id: target }, ledgerActor),
      );
      expect(document.items[0]?.dailySlot?.category).toBe('TRADE');
      const sources = document.items[0]!.lines.flatMap((l) =>
        'postingSource' in l && l.postingSource
          ? [l.postingSource.contractNumber]
          : [],
      );
      expect(new Set(sources)).toEqual(
        new Set([
          sale.contractNumber,
          secondSale.contractNumber,
          thirdSale.contractNumber,
        ]),
      );
      await expect(
        storage.run(scope, () =>
          reports.contractActivity(bookId, sale.contractNumber, {
            ...ledgerActor,
            branchIds: [],
          }),
        ),
      ).rejects.toThrow();
      await expect(
        storage.run(scope, () =>
          reports.contractActivity(bookId, sale.contractNumber, {
            ...ledgerActor,
            permissions: [],
          }),
        ),
      ).rejects.toThrow();
      await expect(
        storage.run(scope, () =>
          reports.contractActivity(
            randomUUID(),
            sale.contractNumber,
            ledgerActor,
          ),
        ),
      ).rejects.toThrow();
      await expect(
        storage.run(scope, () =>
          reports.analyticalReport(
            bookId,
            'account-browser',
            { export: 'true' },
            {
              ...ledgerActor,
              permissions: ['finance.read', 'finance.journal.read'],
            },
          ),
        ),
      ).rejects.toThrow();

      const activity = (query: Record<string, string>) =>
        storage.run(scope, () =>
          reports.contractActivity(
            bookId,
            sale.contractNumber,
            ledgerActor,
            query,
          ),
        );
      await expect(activity({ page: '0' })).rejects.toThrow();
      await expect(activity({ periodId: randomUUID() })).rejects.toThrow();
      const firstPage = await activity({
        page: '1',
        periodId: scope.period!.id,
      });
      const lastPage = await activity({
        page: '2',
        periodId: scope.period!.id,
      });
      const exportActor = {
        ...ledgerActor,
        permissions: [...ledgerActor.permissions, 'finance.export' as const],
      };
      const middleActivity = await storage.run(scope, () =>
        reports.contractActivity(
          bookId,
          secondSale.contractNumber,
          exportActor,
          { export: 'true', periodId: scope.period!.id },
        ),
      );
      expect(middleActivity.postedAccounts).toEqual([
        {
          code: '1101',
          title: 'Synthetic debit',
          currency: 'IRR',
          debit: '19900',
          credit: '0',
          balance: '19900',
        },
        {
          code: '1102',
          title: 'Synthetic credit',
          currency: 'IRR',
          debit: '0',
          credit: '19900',
          balance: '-19900',
        },
      ]);
      const fullJournal = await storage.run(scope, () =>
        reports.journalForExport(bookId, target, scope.period!.id, exportActor),
      );
      expect(fullJournal.lines.map((l) => l.id).sort()).toEqual(
        members.flatMap((e) => e.lines.map((l) => l.lineId)).sort(),
      );
      const readOnly = {
        ...exportActor,
        permissions: exportActor.permissions.filter(
          (p) => p !== 'finance.export',
        ),
      };
      await expect(
        storage.run(scope, () =>
          reports.journalForExport(bookId, target, scope.period!.id, readOnly),
        ),
      ).rejects.toThrow();
      await expect(
        storage.run(scope, () =>
          reports.journalForExport(bookId, target, randomUUID(), exportActor),
        ),
      ).rejects.toThrow();
      await expect(
        storage.run(scope, () =>
          reports.contractActivity(bookId, sale.contractNumber, readOnly, {
            export: 'true',
          }),
        ),
      ).rejects.toThrow();
      expect(firstPage.effects.length).toBeGreaterThan(0);
      expect(lastPage.effects).toEqual([]);
      expect(lastPage.operationTotals).toEqual(firstPage.operationTotals);
      expect(lastPage.balances).toEqual(firstPage.balances);
      // A prepared settlement must not affect posted-only turnover.
      const trial = () =>
        ledger.report(
          bookId,
          { periodId: scope.period!.id, priorities: 'SUBSIDIARY' },
          ledgerActor,
        );
      const beforeFunds = await trial();
      const funds = { date: paidEffect.targetDate, category: 'FUNDS' };
      const prepared = await run('daily-run', funds);
      expect(prepared).toMatchObject({ state: 'PREPARED', failed: 0 });
      expect((await trial()).debit).toBe(beforeFunds.debit);
      const finalFunds = await run(
        'daily-finalize',
        funds,
        Number(prepared.journalVersion),
      );
      expect(finalFunds.state).toBe('POSTED');
      const afterFunds = await trial();
      expect(afterFunds.credit).toBe(afterFunds.debit);
      expect(BigInt(afterFunds.debit) - BigInt(beforeFunds.debit)).toBe(
        500001000n,
      );
      expect(
        afterFunds.rows.find((r) => r.accountId === cash.id),
      ).toMatchObject({
        debit: '300001000',
        credit: '200000000',
        balance: '100001000',
      });
      const revised = await purchase(5, 'hotel-a', '400000000');
      const correctionDecision = randomUUID();
      await decision(revised.id, {
        ...command,
        operationId: correctionDecision,
        sourceVersion: 5,
      });
      const adjustment = await db.accountingPostingEffect.findFirstOrThrow({
        where: { decisionId: correctionDecision },
      });
      expect(adjustment).toMatchObject({
        kind: 'TRADE_CORRECTION',
        originalId: purchaseEffect.id,
        contractId: sale.id,
        facts: expect.objectContaining({ subtype: 'DECREASE' }),
      });
      expect(adjustment.amount.toString()).toBe('50000000');
      const selectedPeriod = scope.period!;
      const view = await db.$transaction((tx) =>
        contractLedgerActivity(
          tx,
          { id: bookId, branchId: branch },
          sale.id,
          selectedPeriod,
        ),
      );
      expect(view.purchases.find((p) => p.id === first.id)).toMatchObject({
        amount: '450000000',
        paid: '200000000',
        remaining: '250000000',
      });
      expect(view.purchases.find((p) => p.id === revised.id)).toMatchObject({
        amount: '400000000',
        paid: '200000000',
        remaining: '200000000',
      });
      expect(view.effects.find((e) => e.id === adjustment.id)?.originalId).toBe(
        purchaseEffect.id,
      );
      const group = members
        .filter((e) => e.contractId === sale.id)
        .flatMap((e) => e.lines.map((l) => l.lineId));
      const postedAccounts = await db.accountingJournalLine.findMany({
        where: { id: { in: group } },
        select: { id: true, accountId: true },
      });
      const chosen = postedAccounts[0]!.accountId!;
      const drill = await db.$transaction((tx) =>
        readAccountBrowser(
          tx,
          bookId,
          selectedPeriod.id,
          selectedPeriod.startDate,
          selectedPeriod.endDate,
          { axis: 'SUBSIDIARY', selectedKey: chosen },
          sale.id,
        ),
      );
      expect(
        drill.lines
          .filter((l) => l.journalId === posted.journalId)
          .map((l) => l.id)
          .sort(),
      ).toEqual(
        postedAccounts
          .filter((l) => l.accountId === chosen)
          .map((l) => l.id)
          .sort(),
      );

      const issuer = await db.legalEntity.findUniqueOrThrow({
        where: { id: entity },
        select: { persianName: true },
      });
      const supplierLines = await db.$transaction((tx) =>
        readAccountBrowser(
          tx,
          bookId,
          selectedPeriod.id,
          selectedPeriod.startDate,
          selectedPeriod.endDate,
          {
            axis: 'SUBSIDIARY',
            selectedKey: chosen,
            issuerName: issuer.persianName,
            supplierId: supplier.id,
            supplierName: 'Synthetic supplier',
          },
          sale.id,
        ),
      );
      expect(supplierLines.lines.length).toBeGreaterThan(0);
      expect(
        supplierLines.lines.every(
          (line) =>
            line.kind === 'RESERVATION_PAYABLE' &&
            drill.lines.some((other) => other.id === line.id),
        ),
      ).toBe(true);
      expect((await run('daily-run', payload)).state).toBe('DEFERRED');
      const next = await db.accountingPostingEffect.findUniqueOrThrow({
        where: { id: adjustment.id },
      });
      vi.setSystemTime(new Date(next.nextDueAt!.getTime() + 1000));
      const nextPayload = { date: next.nextDate, category: 'TRADE' };
      const retry = await run('daily-run', nextPayload);
      expect(retry).toMatchObject({ state: 'PREPARED', prepared: 1 });
      expect(
        (await run('daily-finalize', nextPayload, Number(retry.journalVersion)))
          .state,
      ).toBe('POSTED');
      const same = await purchase(6, 'hotel-a', '400000000'),
        unchanged = randomUUID();
      await decision(same.id, {
        ...command,
        operationId: unchanged,
        sourceVersion: 6,
      });
      expect(
        await db.accountingPostingEffect.findFirst({
          where: { decisionId: unchanged },
        }),
      ).toMatchObject({ originalId: purchaseEffect.id, state: 'NO_ENTRY' });
    } finally {
      vi.useRealTimers();
    }
  }, 120000);
  it('keeps a guarantee in custody without moving cash or settling the contract', async () => {
    const sale = await create();
    const payment = await db.salesContractPaymentEntry.create({
      data: {
        contractId: sale.id,
        amount: '5000',
        currencyCode: 'EUR',
        method: 'CHECK',
        bankId: randomUUID(),
        checkSecureIdentifier: '1234567890123456',
        checkOwnerName: 'Synthetic',
        checkDueDate: new Date('2026-06-05'),
        dueAt: new Date('2026-06-05'),
        createdByUserId: user,
        idempotencyKey: randomUUID(),
        requestFingerprint: 'b'.repeat(64),
      },
    });
    const capture = () =>
      repo.recordCheckCustody(
        sale.id,
        payment.id,
        user,
        [branch],
        { legalEntityId: entity },
        'GUARANTEE',
      );
    expect(await capture()).toEqual(await capture());
    await expect(
      repo.recordCheckCustody(
        sale.id,
        payment.id,
        user,
        [branch],
        { legalEntityId: entity },
        'COLLECTION',
      ),
    ).rejects.toThrow();
    await expect(
      repo.applyFinanceConfirmation({
        contractId: sale.id,
        paymentId: payment.id,
        financePaymentReference: 'fixture',
        receiptAccountId: randomUUID(),
        financeConfirmationId: randomUUID(),
        confirmedAt: new Date().toISOString(),
        checkCleared: true,
        evidence: { documentId: randomUUID(), versionId: randomUUID() },
      }),
    ).rejects.toThrow('فقط چک عادی');
    expect((await repo.financeChecks([payment.id])).get(payment.id)).toBe(
      'GUARANTEE',
    );
    expect(
      (
        await db.salesContractPaymentEntry.findUniqueOrThrow({
          where: { id: payment.id },
        })
      ).status,
    ).toBe('PENDING_FINANCE_CONFIRMATION');
    expect(
      await db.financeAccountingEvent.count({
        where: { recordId: payment.id },
      }),
    ).toBe(0);
  });
});
