import { FinancialEventDispatcher } from '../src/finance/accounting/financial-event-dispatcher';
import { voidSalesReceipt } from '../src/finance/operations/void-sales-receipt';
import { FinanceInboxService } from '../src/finance/finance-inbox.service';
import { SalesService } from '../src/sales/sales.service';
import { decidePurchase } from '../src/finance/operations/purchase-review';
import { MasterProcurementDirectory } from '../src/master-data/master-procurement-directory';
import { referMissionExpense } from '../src/finance/operations/mission-petty-referral.public';
import { recordFinancialEvent } from '../src/finance/accounting/financial-event.public';
import { FinancePayrollService } from '../src/finance/operations/finance-payroll.service';
import { SalesRepository } from '../src/sales/sales.repository';
import { queueContractAmendment } from '../src/finance/operations/contract-amendment.public';
import type { FinanceCheckCommand } from '@nora/contracts';
import { GatewayBankSettlementService } from '../src/finance/operations/gateway-bank-settlement.service';
import { FinanceContractCases } from '../src/finance/operations/contract-cases.service';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ACCOUNTING_PERMISSIONS } from '@nora/contracts';
import { AccountingService } from '../src/finance/accounting/accounting.service';
import { contractLedgerActivity } from '../src/finance/accounting/contract-ledger-activity';
import { SalesFinanceReview } from '../src/sales/finance-sale-review.public';
import { ContractCompanyScope } from '../src/sales/contract-company-scope.public';
import { createDatabaseClient, type DatabaseClient } from '@nora/database';
import type {
  AuthenticatedActor,
  FinanceFiscalRequestV1,
  FinanceAuthorizationType,
  SalesAgreedPaymentTerms,
} from '@nora/contracts';
import {
  accountingTestUrl,
  assertAccountingTestDatabase,
} from './accounting-test-database';
import { FinanceFiscalStorage } from '../src/finance/fiscal-context/finance-fiscal-storage';
import { FinanceContractWorkflow } from '../src/finance/operations/contract-workflow.service';
import { FinanceDeliveryService } from '../src/finance/document-delivery/finance-delivery.module';
import {
  bankCommand,
  bankReport,
} from '../src/finance/accounting/bank-reconciliation';
import { financeFiscalDay } from '../src/finance/fiscal-context/finance-fiscal-storage';
const url = accountingTestUrl('ACCOUNTING_TEST_DATABASE_URL');
describe.skipIf(!url)('Phase 03 on disposable PostgreSQL', () => {
  let db: DatabaseClient,
    service: FinanceContractWorkflow,
    scope: FinanceFiscalRequestV1,
    bankId: string,
    accountId: string,
    dailyVoucherType: string;
  const user = randomUUID(),
    branch = randomUUID(),
    entity = randomUUID(),
    book = randomUUID(),
    storage = new FinanceFiscalStorage();
  const actor: AuthenticatedActor = {
    userId: user,
    sessionId: randomUUID(),
    branchIds: [branch],
    permissions: [
      'finance.read',
      'finance.request.manage',
      'finance.receipt.approve',
      'finance.financial_release.approve',
    ],
  };
  const run = <T>(work: () => T) => storage.run(scope, work);
  beforeAll(async () => {
    assertAccountingTestDatabase(url!, '55437', 'accounting_test');
    db = createDatabaseClient(url);
    await db.user.create({
      data: {
        id: user,
        username: user,
        displayName: 'Synthetic Phase 03',
        passwordHash: 'synthetic-not-a-login',
      },
    });
    await db.branch.create({
      data: { id: branch, code: branch, name: 'Synthetic Phase 03' },
    });
    await db.legalEntity.create({
      data: {
        id: entity,
        code: 'P03_' + entity.slice(0, 8),
        persianName: 'Synthetic Phase 03',
      },
    });
    await db.accountingBook.create({
      data: {
        id: book,
        branchId: branch,
        legalEntityId: entity,
        code: '03',
        title: 'Synthetic Phase 03',
        baseCurrency: 'IRR',
      },
    });
    await db.accountingPostingPolicy.create({
      data: {
        bookId: book,
        version: 1,
        enabled: true,
        automatic: false,
        timeZone: 'UTC',
        cutoff: '23:30',
        actorId: user,
        kinds: [
          'CUSTOMER_RECEIPT',
          'RESERVATION_PAYMENT',
          'RECEIVABLE_DEPOSITED',
          'RECEIVABLE_BOUNCED',
          'PAYABLE_ISSUED',
          'PAYABLE_HANDED_OVER',
          'GUARANTEE_ORIGINAL_APPROVED',
          'GATEWAY_SETTLEMENT',
          'PETTY_CASH_EXPENSE_POSTED',
          'PETTY_CASH_ADVANCE_PAYMENT',
          'PETTY_CASH_TOPUP_PAYMENT',
        ],
      },
    });
    const year = await db.accountingConfiguration.create({
      data: {
        bookId: book,
        kind: 'fiscal-years',
        code: '1405',
        title: '1405',
        attributes: {},
      },
    });
    const period = await db.accountingPeriod.create({
      data: {
        bookId: book,
        fiscalYearId: year.id,
        startDate: '2026-03-21',
        endDate: '2027-03-20',
        isDefault: true,
      },
    });
    const current = {
      ...period,
      status: 'OPEN' as const,
      code: '1405',
      title: '1405',
      yearActive: true,
    };
    scope = {
      actorId: user,
      isAggregate: false,
      mode: 'default',
      companySelection: 'NIYAYESH_SEIR_SAHAR',
      issuerCompanyId: entity,
      issuerCompanyIds: [entity],
      company: { id: entity, code: 'NIYAYESH_SEIR_SAHAR', title: 'Synthetic' },
      bookId: book,
      bookVersion: 1,
      defaultPeriodId: period.id,
      period: current,
      periods: [current],
    };
    const country = await db.masterCountry.upsert({
      where: { code: 'QZ' },
      update: {},
      create: {
        code: 'QZ',
        name: 'Synthetic',
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    const bank = await db.masterBank.create({
      data: {
        countryId: country.id,
        code: randomUUID().slice(0, 20),
        name: 'Synthetic bank',
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    bankId = bank.id;
    accountId = (
      await db.financeSettlementAccount.create({
        data: {
          branchId: branch,
          kind: 'BANK',
          title: 'Synthetic bank',
          bankId,
          currencyCode: 'IRR',
          createdByUserId: user,
        },
      })
    ).id;
    await db.masterCurrency.upsert({
      where: { code: 'IRR' },
      update: {},
      create: {
        code: 'IRR',
        name: 'ریال',
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    service = new FinanceContractWorkflow(
      { client: db } as never,
      {
        current: async () => ({
          data: {
            isAggregate: false,
            legalEntity: { id: entity, code: 'P03_' + entity.slice(0, 8) },
          },
        }),
      } as never,
      new MasterProcurementDirectory({ client: db } as never),
    );
    const { command } = postingCommands();
    const voucher = await command('save-configuration', {
      kind: 'voucher-types',
      code: '05',
      title: 'Synthetic daily financial journal',
    });
    dailyVoucherType = String(voucher.id);
    await command('save-configuration', {
      kind: 'approval-policies',
      code: 'CHK',
      title: 'Synthetic approval',
      attributes: {
        currency: 'IRR',
        minAmount: '0',
        maxAmount: '',
        permission: 'finance.journal.approve',
        allowSelfApproval: true,
      },
    });
  }, 30000);
  afterAll(async () => {
    await db?.$disconnect();
  });
  async function contract(terms?: SalesAgreedPaymentTerms) {
    return db.salesContract.create({
      data: {
        contractNumber: 'P03-' + randomUUID().slice(0, 12),
        legalEntityId: entity,
        ownerUserId: user,
        assignedUserId: user,
        branchId: branch,
        customerId: user,
        payerCustomerId: user,
        customerNameSnapshot: 'Synthetic',
        tripType: 'ONE_WAY',
        originId: branch,
        destinationId: user,
        departureDate: new Date('2027-03-01'),
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        createIdempotencyKey: randomUUID(),
        createRequestFingerprint: 'a'.repeat(64),
        ...(terms ? { paymentTerms: JSON.parse(JSON.stringify(terms)) } : {}),
        priceComponents: {
          create: {
            type: 'BASE',
            title: 'Synthetic',
            amount: '1000000000',
            currencyCode: 'IRR',
          },
        },
      },
    });
  }
  const deposit: SalesAgreedPaymentTerms = {
    version: 2,
    mode: 'DEPOSIT',
    channel: 'PHONE',
    plans: [
      {
        currencyCode: 'IRR',
        downPayment: '300000000',
        balanceDueAt: '2027-02-01',
        installments: [],
      },
    ],
  };
  async function receipt(contractId: string, amount: string) {
    return db.salesContractPaymentEntry.create({
      data: {
        contractId,
        amount,
        currencyCode: 'IRR',
        method: 'CASH',
        status: 'FINANCE_CONFIRMED',
        dueAt: new Date(),
        financeConfirmedAt: new Date(),
        financeReceiptAccountId: accountId,
        createdByUserId: user,
        idempotencyKey: randomUUID(),
        requestFingerprint: 'b'.repeat(64),
      },
    });
  }
  function cashReceipts(contractId: string) {
    const delivery = new FinanceDeliveryService(
      { client: db } as never,
      {} as never,
      undefined,
      service,
    );
    const sales = new SalesService(
      new SalesRepository({ client: db } as never),
      {} as never,
      {} as never,
    );
    const inbox = new FinanceInboxService(
      sales,
      {} as never,
      {} as never,
      delivery,
      { client: db } as never,
      {} as never,
      {} as never,
    );
    const pending = (amount: string) =>
      db.salesContractPaymentEntry.create({
        data: {
          contractId,
          amount,
          currencyCode: 'IRR',
          method: 'CASH',
          status: 'PENDING_FINANCE_CONFIRMATION',
          dueAt: new Date(),
          createdByUserId: user,
          idempotencyKey: randomUUID(),
          requestFingerprint: 'b'.repeat(64),
        },
      });
    const confirm = (id: string) =>
      run(() =>
        inbox.decideReceipt(
          id,
          {
            version: 1,
            contractId,
            action: 'APPROVE',
            accountId,
          },
          actor,
        ),
      );
    return { pending, confirm, delivery };
  }
  async function proof(sourceId: string, typeName = 'finance_check') {
    const type = await db.documentType.create({
      data: {
        code: randomUUID(),
        name: 'Synthetic proof',
        domain: 'FINANCE',
        allowedMimeTypes: ['application/pdf'],
      },
    });
    const doc = await db.document.create({
      data: {
        title: 'Synthetic proof',
        documentTypeId: type.id,
        branchId: branch,
        ownerUserId: user,
        sourceModule: 'FINANCE',
        sourceEntityType: typeName,
        sourceEntityId: sourceId,
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    const version = await db.documentVersion.create({
      data: {
        documentId: doc.id,
        versionNumber: 1,
        storageObjectKey: randomUUID(),
        originalFileName: 'synthetic.pdf',
        safeDownloadName: 'synthetic.pdf',
        detectedMimeType: 'application/pdf',
        extension: 'pdf',
        sizeBytes: 1n,
        sha256: 'c'.repeat(64),
        scanStatus: 'CLEAN',
        versionNote: 'Synthetic',
        createdByUserId: user,
      },
    });
    await db.document.update({
      where: { id: doc.id },
      data: { currentVersionId: version.id, currentVersionNumber: 1 },
    });
    return { documentId: doc.id, documentVersionId: version.id };
  }
  const checkInput = () => ({
    bankId,
    number: randomUUID(),
    issuer: 'Synthetic issuer',
    beneficiary: 'Synthetic company',
    amount: '700000000',
    currencyCode: 'IRR',
    issueDate: '2026-01-01',
    dueDate: '2027-02-01',
    location: 'Synthetic safe',
    description: 'Agreed guarantee',
  });
  function postingCommands() {
    const accounting = new AccountingService(
      { client: db } as never,
      {
        branches: async () => [{ id: branch }],
        displayNames: async () => [],
      } as never,
    );
    const ledgerActor = {
      ...actor,
      permissions: [
        ...actor.permissions,
        ...ACCOUNTING_PERMISSIONS,
        'finance.account.manage' as const,
      ],
    };
    const command = async (
      action: string,
      payload: Record<string, unknown>,
      expectedVersion?: number,
    ) =>
      (await accounting.command(
        book,
        action,
        { key: randomUUID(), payload, expectedVersion },
        ledgerActor,
      )) as Record<string, unknown>;
    const account = async (code: string, level: string, parentId?: unknown) =>
      (
        await command('save-account', {
          code,
          title: 'Synthetic ' + code,
          level,
          parentId,
          nature: 'DEBIT',
        })
      ).id;
    return { command, account };
  }
  async function hotelPurchase(contractId: string, amount: string) {
    const intake = await db.reservationIntake.create({
      data: {
        requestId: randomUUID(),
        contractId,
        contractVersion: 1,
        branchId: branch,
        fingerprint: 'a'.repeat(64),
        snapshot: {},
      },
    });
    const supplier = await db.masterOrganization.create({
      data: {
        code: 'X' + randomUUID().slice(0, 8),
        legalName: 'Synthetic',
        displayName: 'Synthetic',
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    return db.reservationServicePurchase.create({
      data: {
        intakeId: intake.id,
        supplierOrganizationId: supplier.id,
        serviceClientKey: 'hotel',
        serviceKind: 'HOTEL',
        serviceTitleSnapshot: 'Room',
        supplierNameSnapshot: 'Synthetic supplier',
        version: 1,
        amount,
        currencyCode: 'IRR',
        actorUserId: user,
        idempotencyKey: randomUUID(),
        fingerprint: 'b'.repeat(64),
      },
    });
  }
  it('reconciles a 120m toman claim, a 20m receipt and two 50m cheques through posted articles', async () => {
    const sale = await contract(deposit);
    const price = await db.salesContractPriceComponent.findFirstOrThrow({
      where: { contractId: sale.id },
    });
    await db.salesContractPriceComponent.update({
      where: { id: price.id },
      data: { amount: '1200000000' },
    });
    await db.accountingPostingPolicy.update({
      where: { bookId: book },
      data: {
        kinds: { push: ['SALES_CONTRACT_CONFIRMED', 'RESERVATION_PAYABLE'] },
      },
    });
    const owner = { client: db } as never;
    const review = new SalesFinanceReview(
      owner,
      new ContractCompanyScope(owner, {} as never),
    );
    const approveSale = (id: string, version: number) =>
      run(() =>
        review.decide(
          id,
          {
            operationId: randomUUID(),
            action: 'APPROVE',
            expectedFinanceVersion: 0,
            sourceVersion: version,
          },
          {
            ...actor,
            permissions: [...actor.permissions, 'finance.sale.approve'],
          },
        ),
      );
    await approveSale(sale.id, sale.version);
    const cash = await receipt(sale.id, '200000000');
    await run(() =>
      db.$transaction((tx) =>
        recordFinancialEvent(tx, {
          source: 'SALES',
          recordId: cash.id,
          requestId: sale.id,
          kind: 'CUSTOMER_RECEIPT',
          branchId: branch,
          actorId: user,
          occurredAt: cash.financeConfirmedAt!,
          currency: 'IRR',
          amount: cash.amount.toString(),
          settlementAccountId: accountId,
        }),
      ),
    );
    for (const final of ['CLEARED', 'BOUNCED'] as const) {
      const instrument = {
        ...checkInput(),
        amount: '500000000',
        secureIdentifier: randomUUID().replaceAll('-', '').slice(0, 16),
      };
      const intent = await db.salesContractPaymentEntry.create({
        data: {
          contractId: sale.id,
          amount: instrument.amount,
          currencyCode: 'IRR',
          method: 'CHECK',
          bankId,
          checkSecureIdentifier: instrument.secureIdentifier,
          checkOwnerName: instrument.issuer,
          checkDueDate: new Date(instrument.dueDate),
          status: 'PENDING_FINANCE_CONFIRMATION',
          dueAt: new Date(),
          createdByUserId: user,
          idempotencyKey: randomUUID(),
          requestFingerprint: 'e'.repeat(64),
        },
      });
      const view = await run(async () =>
        service.registerInstrument(
          sale.id,
          {
            operationId: randomUUID(),
            contractVersion: (await service.view(db, sale.id))!.contractVersion,
            type: 'RECEIVABLE',
            sourceId: intent.id,
            check: instrument,
          },
          actor,
        ),
      );
      const check = view!.checks.find((c) => c.number === instrument.number)!;
      let version = 1;
      for (const action of [
        'IMAGE_APPROVED',
        'ORIGINAL_RECEIVED',
        'ORIGINAL_APPROVED',
        'DEPOSITED',
        final,
      ] as const) {
        const input = {
          operationId: randomUUID(),
          expectedVersion: version++,
          reason: 'Synthetic collection evidence',
          occurredAt: new Date().toISOString(),
          action,
          ...(action === 'CLEARED'
            ? { amount: instrument.amount, bankAccountId: accountId }
            : {}),
          ...(await proof(check.id)),
        };
        await run(() => service.decideCheck(check.id, input, actor));
        await run(() => service.decideCheck(check.id, input, actor));
      }
    }
    const activity = await db.$transaction((tx) =>
      contractLedgerActivity(
        tx,
        { id: book, branchId: branch },
        sale.id,
        scope.period!,
      ),
    );
    expect(activity.balances[0]).toMatchObject({
      confirmedPaid: '700000000',
      outstanding: '500000000',
    });
    expect(
      activity.checks.map((c) => [c.status, c.cleared, c.uncleared]).sort(),
    ).toEqual([
      ['BOUNCED', '0', '500000000'],
      ['CLEARED', '500000000', '0'],
    ]);
    // The cash order and the check order share this day's journals.
    const cashOrder = await contract({
      ...deposit,
      mode: 'FULL_PAYMENT',
      plans: [
        { ...deposit.plans[0]!, downPayment: '1000000000', balanceDueAt: null },
      ],
    });
    await approveSale(cashOrder.id, cashOrder.version);
    const cashFlow = cashReceipts(cashOrder.id);
    const payment = await cashFlow.pending('1000000000');
    await expect(
      service.assertOperation(db, cashOrder.id, 'ISSUE', actor),
    ).rejects.toThrow();
    await cashFlow.confirm(payment.id);
    await service.assertOperation(db, cashOrder.id, 'RESERVATION', actor);
    const hotel = await hotelPurchase(cashOrder.id, '650000000');
    await run(() =>
      decidePurchase(
        db,
        'SERVICE',
        hotel.id,
        {
          action: 'APPROVE',
          operationId: randomUUID(),
          expectedFinanceVersion: 0,
          sourceVersion: hotel.version,
        },
        {
          ...actor,
          permissions: [...actor.permissions, 'finance.purchase.approve'],
        },
      ),
    );
    await service.assertOperation(db, cashOrder.id, 'ISSUE', actor);
    expect(
      await cashFlow.delivery.readCustomerContract(cashOrder.id),
    ).toMatchObject({ approved: true });
    const readCashOrder = () =>
      db.$transaction((tx) =>
        contractLedgerActivity(
          tx,
          { id: book, branchId: branch },
          cashOrder.id,
          scope.period!,
        ),
      );
    const unposted = await readCashOrder();
    expect(unposted.balances).toMatchObject([
      { outstanding: '0', confirmedPaid: '1000000000' },
    ]);
    expect(unposted.postedAccounts).toHaveLength(0);
    expect(unposted.effects).toHaveLength(3);
    const { command, account } = postingCommands();
    const typeId = dailyVoucherType;
    const group = await account('9', 'GROUP'),
      general = await account('99', 'GENERAL', group);
    const customer = await account('9901', 'SUBSIDIARY', general),
      notes = await account('9902', 'SUBSIDIARY', general),
      bank = await account('9903', 'SUBSIDIARY', general),
      revenue = await account('9904', 'SUBSIDIARY', general),
      hotelCost = await account('9905', 'SUBSIDIARY', general),
      hotelPayable = await account('9906', 'SUBSIDIARY', general);
    const received = await db.accountingPostingEffect.findMany({
      where: { bookId: book, contractId: sale.id, kind: 'CUSTOMER_RECEIPT' },
    });
    expect(received).toHaveLength(2);
    const rules = [
      {
        kind: 'SALES_CONTRACT_CONFIRMED',
        dr: customer,
        cr: revenue,
        criteria: {},
      },
      {
        kind: 'RESERVATION_PAYABLE',
        dr: hotelCost,
        cr: hotelPayable,
        criteria: {},
      },
      { kind: 'RECEIVABLE_DEPOSITED', dr: notes, cr: customer, criteria: {} },
      { kind: 'RECEIVABLE_BOUNCED', dr: customer, cr: notes, criteria: {} },
      ...received.map((e) => ({
        kind: e.kind,
        dr: bank,
        cr: e.checkEventId ? notes : customer,
        criteria: { method: (e.facts as { method: string }).method },
      })),
    ];
    expect(
      new Set(received.map((e) => (e.facts as { method: string }).method)).size,
    ).toBe(2);
    for (const [i, r] of rules.entries())
      await command(
        'daily-rule',
        {
          code: 'TEST_CHECK_' + i,
          kind: r.kind,
          currency: 'IRR',
          effectiveFrom: '2020-01-01',
          definition: {
            typeId,
            criteria: r.criteria,
            ...(i === 0 ? { salesTreatment: 'RECOGNIZED' } : {}),
            lines: [
              { side: 'debit', accountId: r.dr, component: 'amount' },
              { side: 'credit', accountId: r.cr, component: 'amount' },
            ],
          },
        },
        0,
      );
    const first = await db.accountingPostingEffect.findFirstOrThrow({
      where: { bookId: book, contractId: sale.id },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(first.dueAt.getTime() + 1000));
      for (const category of ['TRADE', 'FUNDS']) {
        const payload = { date: first.targetDate, category };
        const prepared = await command('daily-run', payload);
        expect(prepared).toMatchObject({ state: 'PREPARED', failed: 0 });
        await command(
          'daily-finalize',
          payload,
          Number(prepared.journalVersion),
        );
      }
    } finally {
      vi.useRealTimers();
    }
    const posted = await db.$transaction((tx) =>
      contractLedgerActivity(
        tx,
        { id: book, branchId: branch },
        sale.id,
        scope.period!,
      ),
    );
    expect(
      posted.effects.every((e) => e.state === 'POSTED' && e.lines.length === 2),
    ).toBe(true);
    const totals = await db.accountingJournalLine.groupBy({
      by: ['accountId'],
      where: { journal: { bookId: book, status: 'POSTED' } },
      _sum: { debit: true, credit: true },
    });
    const balance = (id: unknown) => {
      const entry = totals.find((r) => r.accountId === id)!;
      return entry._sum.debit!.minus(entry._sum.credit!).toString();
    };
    expect(posted.operationTotals).toContainEqual({
      state: 'POSTED',
      kind: 'CUSTOMER_RECEIPT',
      currency: 'IRR',
      count: 2,
      amount: '700000000',
    });
    const cashPosted = await readCashOrder();
    expect(cashPosted.purchases).toMatchObject([
      { paid: '0', remaining: '650000000' },
    ]);
    const journalFor = (kind: string) => {
      const effect = cashPosted.effects.find((e) => e.kind === kind)!;
      expect(effect.state).toBe('POSTED');
      expect(effect.lines).toHaveLength(2);
      return effect.lines[0]!.line.journalId;
    };
    const tradeJournal = journalFor('SALES_CONTRACT_CONFIRMED');
    expect(journalFor('RESERVATION_PAYABLE')).toBe(tradeJournal);
    expect(journalFor('CUSTOMER_RECEIPT')).not.toBe(tradeJournal);
    expect(cashPosted.postedAccounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: '9901',
          debit: '1000000000',
          credit: '1000000000',
          balance: '0',
        }),
        expect.objectContaining({ code: '9903', balance: '1000000000' }),
        expect.objectContaining({ code: '9905', balance: '650000000' }),
        expect.objectContaining({ code: '9906', balance: '-650000000' }),
      ]),
    );
    expect(posted.postedAccounts).toContainEqual(
      expect.objectContaining({ code: '9903', balance: '700000000' }),
    );
    expect(balance(bank)).toBe('1700000000');
    expect(balance(customer)).toBe('500000000');
    expect(balance(notes)).toBe('0');
  }, 120000);
  it('holds a cancelled contract receipt for review without losing the payment or retrying automatic posting', async () => {
    const sale = await contract();
    const cash = await receipt(sale.id, '1');
    // Reproduce an event owned by the legacy dispatcher, not a daily reservation.
    const eventId = await run(() =>
      db.$transaction(async (tx) => {
        await tx.accountingPostingPolicy.update({
          where: { bookId: book },
          data: { enabled: false },
        });
        const id = await recordFinancialEvent(tx, {
          source: 'SALES',
          recordId: cash.id,
          requestId: sale.id,
          kind: 'CUSTOMER_RECEIPT',
          branchId: branch,
          actorId: user,
          occurredAt: cash.financeConfirmedAt!,
          currency: 'IRR',
          amount: '1',
          settlementAccountId: accountId,
        });
        await tx.accountingPostingPolicy.update({
          where: { bookId: book },
          data: { enabled: true },
        });
        return id;
      }),
    );
    const database = { client: db } as never;
    const repo = new SalesRepository(database);
    const worker = new FinancialEventDispatcher(
      database,
      {} as never,
      {} as never,
    );
    const selected = vi
      .spyOn(
        worker as unknown as {
          dispatchEvents: (events: { id: string }[]) => Promise<void>;
        },
        'dispatchEvents',
      )
      .mockResolvedValue(undefined);
    await worker.tick({ requestId: sale.id });
    expect(selected).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: eventId }),
    ]);
    await db.salesContract.update({
      where: { id: sale.id },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    await worker.tick({ requestId: sale.id });
    expect(selected).toHaveBeenLastCalledWith([]);
    const sales = new SalesService(repo, {} as never, {} as never);
    expect(
      (await sales.financeInbox(actor, true)).find(
        (row) => row.paymentId === cash.id,
      ),
    ).toMatchObject({
      contractCancelled: true,
      financeConfirmed: true,
      financeVoided: false,
    });
    const extra = await db.salesContractPaymentEntry.create({
      data: {
        contractId: sale.id,
        amount: '1',
        currencyCode: 'IRR',
        method: 'CASH',
        status: 'PENDING_FINANCE_CONFIRMATION',
        dueAt: new Date(),
        createdByUserId: user,
        idempotencyKey: randomUUID(),
        requestFingerprint: 'c'.repeat(64),
      },
    });
    await expect(
      repo.applyFinanceConfirmation({
        paymentId: extra.id,
        contractId: sale.id,
        financePaymentReference: 'SYNTHETIC',
        financeConfirmationId: randomUUID(),
        receiptAccountId: accountId,
        confirmedAt: new Date().toISOString(),
      }),
    ).rejects.toThrow('قرارداد لغوشده');
    const preview = await voidSalesReceipt(
      database,
      actor,
      {},
      sale.id,
      cash.id,
    );
    if (!('version' in preview)) throw new Error('Expected receipt preview');
    expect(preview.blocker).toBeNull();
    await voidSalesReceipt(database, actor, {}, sale.id, cash.id, {
      version: preview.version,
      reason: 'Synthetic receipt without funds',
    });
    expect(
      (await sales.financeInbox(actor, true)).find(
        (row) => row.paymentId === cash.id,
      ),
    ).toMatchObject({
      contractCancelled: true,
      financeConfirmed: false,
      financeVoided: true,
    });
    expect(
      await db.financeAccountingEvent.findUnique({ where: { id: eventId } }),
    ).toMatchObject({ journalId: null });
  });
  it('reports the contract balance separately for each original currency', async () => {
    const sale = await contract();
    await db.salesContractPriceComponent.create({
      data: {
        contractId: sale.id,
        type: 'BASE',
        title: 'Synthetic euro sale',
        amount: '125.50',
        currencyCode: 'EUR',
      },
    });
    await receipt(sale.id, '300000000');
    const euroAccount = await db.financeSettlementAccount.create({
      data: {
        branchId: branch,
        kind: 'BANK',
        bankId,
        title: 'Synthetic EUR settlement',
        currencyCode: 'EUR',
        createdByUserId: user,
      },
    });
    await db.salesContractPaymentEntry.create({
      data: {
        contractId: sale.id,
        amount: '25.25',
        currencyCode: 'EUR',
        method: 'CASH',
        status: 'FINANCE_CONFIRMED',
        financeReceiptAccountId: euroAccount.id,
        dueAt: new Date(),
        financeConfirmedAt: new Date(),
        createdByUserId: user,
        idempotencyKey: randomUUID(),
        requestFingerprint: 'e'.repeat(64),
      },
    });
    const result = await db.$transaction((tx) =>
      contractLedgerActivity(
        tx,
        { id: book, branchId: branch },
        sale.id,
        scope.period!,
      ),
    );
    expect(result.balances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          currencyCode: 'EUR',
          confirmedPaid: '25.25',
          outstanding: '100.25',
        }),
        expect.objectContaining({
          currencyCode: 'IRR',
          confirmedPaid: '300000000',
          outstanding: '700000000',
        }),
      ]),
    );
    expect(result.balances).toHaveLength(2);
    expect(result.effects).toHaveLength(0);
  });
  it('settles a 100m toman cash sale independently of its 65m unpaid hotel purchase', async () => {
    const sale = await contract({
      ...deposit,
      mode: 'FULL_PAYMENT',
      plans: [
        { ...deposit.plans[0]!, downPayment: '1000000000', balanceDueAt: null },
      ],
    });
    const purchase = await hotelPurchase(sale.id, '650000000');
    expect(await service.view(db, sale.id)).toMatchObject({
      reservationAllowed: false,
      releaseAllowed: false,
    });
    await receipt(sale.id, '1000000000');
    expect(await service.view(db, sale.id)).toMatchObject({
      reservationAllowed: true,
      releaseAllowed: true,
      balances: [{ currencyCode: 'IRR', outstanding: '0' }],
    });
    const payments = await db.financeSupplierPaymentRevision.aggregate({
      where: { purchaseId: purchase.id },
      _sum: { paidAmount: true },
    });
    expect(
      purchase.amount.minus(payments._sum.paidAmount ?? 0).toString(),
    ).toBe('650000000');
  });
  it('sends an HR claim once and records the real petty payment with receipt evidence', async () => {
    const employee = await db.hrEmployee.create({
      data: {
        branchId: branch,
        personnelCode: randomUUID(),
        name: 'Synthetic staff',
        kind: 'EMPLOYEE',
        unit: 'Finance',
        position: 'Analyst',
        grade: '1',
        startedAt: new Date('2026-03-21'),
      },
    });
    const expense = {
      amount: '100',
      fee: '0',
      title: 'Synthetic mission',
      description: 'Verified claim',
      costCenter: 'Synthetic',
      referToPetty: false,
    };
    const record = await db.hrRecord.create({
      data: {
        branchId: branch,
        employeeId: employee.id,
        code: randomUUID(),
        status: 'تأییدشده',
        section: 'expenses',
        tab: 'claims',
        values: [],
        data: { currency: 'IRR', missionExpense: expense },
      },
    });
    const reviewer = await db.user.create({
      data: {
        username: randomUUID(),
        displayName: 'Synthetic finance reviewer',
        passwordHash: 'test-not-a-login',
      },
    });
    const method = await db.masterPaymentMethod.create({
      data: {
        code: 'PM' + randomUUID().slice(0, 8).toUpperCase(),
        name: 'Synthetic cash',
        channel: 'CASH',
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    const financialActor = {
      ...actor,
      userId: reviewer.id,
      permissions: [...actor.permissions, 'finance.payment.create' as const],
    };
    const ownScope = { ...scope, actorId: reviewer.id };
    const queue = () =>
      db.$transaction((tx) =>
        referMissionExpense(tx, record.id, 1, user, [branch]),
      );
    const [first, repeated] = await Promise.all([queue(), queue()]);
    expect(first.id).toBe(repeated.id);
    const request = await db.financeOperationalRequest.findUniqueOrThrow({
      where: { id: first.id },
    });
    expect(request).toMatchObject({
      hrRecordId: record.id,
      reference: record.code,
      kind: 'PETTY_CASH_ADVANCE',
    });
    const operations = new FinancePayrollService(
      { client: db } as never,
      {} as never,
      undefined,
      undefined,
      { activeOutgoingPaymentMethod: async () => method } as never,
    );
    const act = (command: Record<string, unknown>) =>
      storage.run(ownScope, () =>
        operations.action(request.id, command, financialActor),
      );
    await act({
      operationId: randomUUID(),
      expectedVersion: 1,
      action: 'REVIEW',
    });
    await act({
      operationId: randomUUID(),
      expectedVersion: 2,
      action: 'APPROVE',
    });
    const pay = {
      operationId: randomUUID(),
      expectedVersion: 3,
      action: 'PAY',
      paidAmount: '100',
      accountId,
      methodId: method.id,
      transferAt: new Date().toISOString(),
      paymentReference: 'Synthetic-001',
    };
    await expect(act(pay)).rejects.toThrow();
    const paymentProof = await proof(request.id, 'finance_mission_payment');
    await act({ ...pay, paymentProof });
    await act({ ...pay, paymentProof });
    const expenses = await db.accountingPostingEffect.findMany({
      where: {
        kind: 'PETTY_CASH_ADVANCE_PAYMENT',
        event: { requestId: request.id },
      },
    });
    expect(expenses).toHaveLength(1);
    expect(expenses[0]).toMatchObject({
      contractId: null,
      category: 'FUNDS',
      state: 'READY',
    });
    expect(expenses[0]!.amount.toString()).toBe('100');
    expect(
      await db.financeOperationalRevision.count({
        where: { requestId: request.id, action: 'PAY' },
      }),
    ).toBe(1);
    expect(
      await db.financeOperationalRequest.findUnique({
        where: { id: request.id },
      }),
    ).toMatchObject({ status: 'PAID' });
    expect(
      await db.procurementPettyEntry.count({
        where: { requestKey: record.id },
      }),
    ).toBe(0);
  }, 30000);
  it('keeps an 80m toman purchase open until the bank debits its 50m cheque exactly once', async () => {
    const sale = await contract(deposit);
    const purchase = await hotelPurchase(sale.id, '800000000');
    await run(() =>
      decidePurchase(
        db,
        'SERVICE',
        purchase.id,
        {
          action: 'APPROVE',
          operationId: randomUUID(),
          expectedFinanceVersion: 0,
          sourceVersion: 1,
        },
        {
          ...actor,
          permissions: [...actor.permissions, 'finance.purchase.approve'],
        },
      ),
    );
    const current = await service.view(db, sale.id);
    const instrument = await run(() =>
      service.registerInstrument(
        sale.id,
        {
          type: 'PAYABLE',
          sourceId: purchase.id,
          operationId: randomUUID(),
          contractVersion: current!.contractVersion,
          check: { ...checkInput(), amount: '500000000' },
        },
        actor,
      ),
    );
    const check = instrument!.checks.find((c) => c.type === 'PAYABLE')!;
    let version = 1;
    const act = async (
      action: FinanceCheckCommand['action'],
      movement: Partial<FinanceCheckCommand> = {},
    ) => {
      const command = {
        action,
        operationId: randomUUID(),
        expectedVersion: version,
        occurredAt: new Date().toISOString(),
        reason: 'Synthetic cheque proof',
        ...(await proof(check.id)),
        ...movement,
      };
      await run(() => service.decideCheck(check.id, command, actor));
      await run(() => service.decideCheck(check.id, command, actor));
      version++;
    };
    for (const action of [
      'IMAGE_APPROVED',
      'ORIGINAL_RECEIVED',
      'ORIGINAL_APPROVED',
      'ISSUED',
      'HANDED_OVER',
    ] as const) {
      await act(action);
    }
    const activity = () =>
      db.$transaction((tx) =>
        contractLedgerActivity(
          tx,
          { id: book, branchId: branch },
          sale.id,
          scope.period!,
        ),
      );
    expect((await activity()).purchases[0]).toMatchObject({
      paid: '0',
      remaining: '800000000',
    });
    expect(
      await db.financeCheckEvent.count({
        where: { checkId: check.id, bankAmount: { lt: 0 } },
      }),
    ).toBe(0);
    const paid = await db.financeSupplierPaymentRevision.create({
      data: {
        purchaseId: purchase.id,
        version: 1,
        status: 'PARTIALLY_PAID',
        paidAmount: '500000000',
        cumulativePaid: '500000000',
        remainingAmount: '300000000',
        accountId,
        bankId,
        transferAt: new Date(),
        actorUserId: user,
        reason: 'Synthetic bank debit',
        paymentReference: check.number,
      },
    });
    await run(() =>
      db.$transaction((tx) =>
        recordFinancialEvent(tx, {
          source: 'RESERVATIONS',
          recordId: paid.id,
          requestId: purchase.id,
          kind: 'RESERVATION_PAYMENT',
          branchId: branch,
          actorId: user,
          occurredAt: paid.transferAt!,
          currency: 'IRR',
          amount: '500000000',
          settlementAccountId: accountId,
        }),
      ),
    );
    await act('BANK_DEBIT', {
      amount: '500000000',
      supplierPaymentId: paid.id,
    });
    const after = await activity();
    expect(after.purchases[0]).toMatchObject({
      paid: '500000000',
      remaining: '300000000',
    });
    const movements = await db.financeCheckEvent.findMany({
      where: { checkId: check.id, bankAmount: { lt: 0 } },
    });
    expect(movements.map((event) => event.bankAmount!.toString())).toEqual([
      '-500000000',
    ]);
    expect(
      after.effects.filter((effect) => effect.kind === 'RESERVATION_PAYMENT'),
    ).toHaveLength(1);
  }, 60000);
  it('records actual partial cheque collection and disbursement once against a real source', async () => {
    const c = await contract(deposit),
      data = {
        ...checkInput(),
        amount: '100',
        secureIdentifier: randomUUID().replaceAll('-', '').slice(0, 16),
      };
    const pay = await db.salesContractPaymentEntry.create({
      data: {
        contractId: c.id,
        amount: '100',
        currencyCode: 'IRR',
        method: 'CHECK',
        bankId,
        checkSecureIdentifier: data.secureIdentifier,
        checkOwnerName: data.issuer,
        checkDueDate: new Date(data.dueDate),
        status: 'PENDING_FINANCE_CONFIRMATION',
        dueAt: new Date(),
        createdByUserId: user,
        idempotencyKey: randomUUID(),
        requestFingerprint: 'e'.repeat(64),
      },
    });
    const purchase = await hotelPurchase(c.id, '100');
    const native = new SalesRepository({ client: db } as never);
    const receiptProof = await proof(pay.id, 'SalesContractPaymentEntry');
    const cashConfirmation = {
      paymentId: pay.id,
      contractId: c.id,
      receiptAccountId: accountId,
      financePaymentReference: randomUUID(),
      financeConfirmationId: randomUUID(),
      confirmedAt: new Date().toISOString(),
      checkCleared: true,
      evidence: {
        documentId: receiptProof.documentId,
        versionId: receiptProof.documentVersionId,
      },
    };
    for (const type of ['RECEIVABLE', 'PAYABLE'] as const) {
      const reg = {
        operationId: randomUUID(),
        contractVersion: (await service.view(db, c.id))!.contractVersion,
        type,
        sourceId: type === 'PAYABLE' ? purchase.id : pay.id,
        check: { ...data, number: randomUUID() },
      };
      const view = await run(() =>
        service.registerInstrument(c.id, reg, actor),
      );
      await run(() => service.registerInstrument(c.id, reg, actor));
      const first = view!.checks.find((x) => x.type === type)!;
      const issuedPayments = new Map<string, string>();
      if (type === 'PAYABLE') {
        for (const [i, amount] of ['40', '60'].entries()) {
          const paid = await db.financeSupplierPaymentRevision.create({
            data: {
              purchaseId: purchase.id,
              version: i + 1,
              status: i ? 'PAID' : 'PARTIALLY_PAID',
              paidAmount: amount,
              cumulativePaid: i ? '100' : '40',
              remainingAmount: i ? '0' : '60',
              accountId,
              bankId,
              transferAt: new Date(),
              actorUserId: user,
              reason: 'Synthetic purchase payment',
              paymentReference: first.number,
            },
          });
          issuedPayments.set(amount, paid.id);
          await run(() =>
            db.$transaction((tx) =>
              recordFinancialEvent(tx, {
                source: 'RESERVATIONS',
                recordId: paid.id,
                requestId: purchase.id,
                kind: 'RESERVATION_PAYMENT',
                branchId: branch,
                actorId: user,
                occurredAt: paid.transferAt!,
                amount,
                currency: 'IRR',
                settlementAccountId: accountId,
              }),
            ),
          );
        }
      }
      let version = 1;
      const decide = async (
        action: FinanceCheckCommand['action'],
        amount?: string,
      ) => {
        const command = {
          operationId: randomUUID(),
          expectedVersion: version,
          reason: 'Synthetic supported action',
          occurredAt: new Date().toISOString(),
          action,
          ...(amount
            ? {
                amount,
                ...(type === 'RECEIVABLE'
                  ? { bankAccountId: accountId }
                  : { supplierPaymentId: issuedPayments.get(amount)! }),
              }
            : {}),
          ...(await proof(first.id)),
        };
        const state = await run(() =>
          service.decideCheck(first.id, command, actor),
        );
        await run(() => service.decideCheck(first.id, command, actor));
        version++;
        return state!.checks.find((x) => x.id === first.id)!;
      };
      await decide('IMAGE_APPROVED');
      await decide('ORIGINAL_RECEIVED');
      await decide('ORIGINAL_APPROVED');
      if (type === 'PAYABLE') {
        await decide('ISSUED');
        await decide('HANDED_OVER');
      } else await decide('DEPOSITED');
      const partial = await decide(
        type === 'PAYABLE' ? 'BANK_DEBIT' : 'PARTIALLY_CLEARED',
        '40',
      );
      expect(partial.status).toBe('PARTIALLY_CLEARED');
      if (type === 'RECEIVABLE') {
        expect((await service.view(db, c.id))?.balances[0]?.outstanding).toBe(
          '999999960',
        );
        await expect(
          native.applyFinanceConfirmation(cashConfirmation),
        ).rejects.toThrow(/خزانه/);
      }
      await expect(
        decide(type === 'PAYABLE' ? 'BANK_DEBIT' : 'CLEARED', '70'),
      ).rejects.toThrow();
      if (type === 'RECEIVABLE') {
        expect((await decide('BOUNCED')).status).toBe('BOUNCED');
        const bounce = await db.accountingPostingEffect.findFirstOrThrow({
          where: { bookId: book, contractId: c.id, kind: 'RECEIVABLE_BOUNCED' },
        });
        expect(bounce.amount.toString()).toBe('60');
        expect(bounce.eventId).toBeNull();
        expect((await service.view(db, c.id))?.balances[0]?.outstanding).toBe(
          '999999960',
        );
        await decide('DEPOSITED');
      }
      expect(
        (await decide(type === 'PAYABLE' ? 'BANK_DEBIT' : 'CLEARED', '60'))
          .status,
      ).toBe('CLEARED');
    }
    expect(
      await db.salesContractPaymentEntry.count({ where: { contractId: c.id } }),
    ).toBe(3);
    expect(
      await db.financeSupplierPaymentRevision.count({
        where: { purchaseId: purchase.id },
      }),
    ).toBe(2);
    await expect(
      native.applyFinanceConfirmation(cashConfirmation),
    ).rejects.toThrow(/خزانه/);
    expect(
      await db.financeAccountingEvent.count({
        where: { requestId: c.id, kind: 'CUSTOMER_RECEIPT' },
      }),
    ).toBe(2);
    const effects = await db.accountingPostingEffect.findMany({
      where: {
        bookId: book,
        contractId: c.id,
        kind: { in: ['CUSTOMER_RECEIPT', 'RESERVATION_PAYMENT'] },
      },
    });
    expect(effects).toHaveLength(4);
    for (const kind of ['CUSTOMER_RECEIPT', 'RESERVATION_PAYMENT']) {
      const byKind = effects.filter((e) => e.kind === kind);
      expect(byKind.map((e) => e.amount.toString()).sort()).toEqual([
        '40',
        '60',
      ]);
      expect(byKind.every((e) => e.eventId && e.checkEventId)).toBe(true);
    }
    expect(
      await db.salesContractPaymentEntry.findUnique({ where: { id: pay.id } }),
    ).toMatchObject({ status: 'CHECK_INSTRUMENT' });
    expect((await service.view(db, c.id))?.balances[0]?.outstanding).toBe(
      '999999900',
    );
    const ledgerAccount = await db.accountingAccount.create({
      data: {
        bookId: book,
        code: 'check-test',
        title: 'Synthetic',
        level: 'SUBSIDIARY',
        nature: 'DEBIT',
        attributes: {},
      },
    });
    const day = financeFiscalDay(new Date())!;
    const bankBook = { id: book, branchId: branch, baseCurrency: 'IRR' },
      period = scope.period!;
    const statement = await db.$transaction((tx) =>
      bankCommand(tx, bankBook, period, 'bank-statement-import', {
        from: day,
        to: day,
        opening: '0',
        closing: '0',
        bankId: accountId,
        accountId: ledgerAccount.id,
        rows: [
          { date: day, amount: '40', reference: 'in' },
          { date: day, amount: '-40', reference: 'out' },
        ],
      }),
    );
    const rows = await db.financeBankStatementRow.findMany({
      where: { statementId: statement.id },
      orderBy: { seq: 'asc' },
    });
    const choices = async (rowId: string) => {
      const result = await db.$transaction((tx) =>
        bankReport(tx, bankBook, period, { id: statement.id, rowId }),
      );
      if (!('events' in result) || !result.events)
        throw new Error('Missing candidates');
      return result.events;
    };
    const [credit] = await choices(rows[0]!.id),
      [debit] = await choices(rows[1]!.id);
    expect(credit?.id).toBeTruthy();
    expect(debit?.id).toBeTruthy();
    expect(credit!.id).not.toBe(debit!.id);
    const link = (rowId: string, eventId: string) =>
      db.$transaction((tx) =>
        bankCommand(tx, bankBook, period, 'bank-statement-match-check', {
          id: statement.id,
          rowId,
          eventId,
        }),
      );
    await expect(link(rows[0]!.id, debit!.id)).rejects.toThrow();
    await link(rows[0]!.id, credit!.id);
    await link(rows[1]!.id, debit!.id);
    await expect(link(rows[0]!.id, credit!.id)).rejects.toThrow();
    const unlink = (eventId: string) =>
      db.$transaction((tx) =>
        bankCommand(tx, bankBook, period, 'bank-statement-unmatch-check', {
          id: statement.id,
          rowId: rows[0]!.id,
          eventId,
        }),
      );
    await expect(unlink(debit!.id)).rejects.toThrow();
    expect(await unlink(credit!.id)).toMatchObject({
      eventId: credit!.id,
      rowId: rows[0]!.id,
    });
    expect(await link(rows[0]!.id, credit!.id)).toMatchObject({
      eventId: credit!.id,
      rowId: rows[0]!.id,
    });
    expect(
      (await service.view(db, c.id))!.checks.every((c) =>
        c.history.some((h) => h.statementSequence !== null),
      ),
    ).toBe(true);
    expect((await service.view(db, c.id))?.balances[0]?.outstanding).toBe(
      '999999900',
    );
  }, 30000);
  it.each(['INSTALLMENTS', 'DEPOSIT'] as const)(
    'routes %s cancellation through reservations and finance then reopens the same contract',
    async (mode) => {
      const policy = {
        reference: 'b'.repeat(64),
        version: 4,
        text: 'Synthetic accepted cancellation terms',
      };
      const c = await contract(
        mode === 'DEPOSIT'
          ? { ...deposit, cancellationPolicy: policy }
          : {
              ...deposit,
              mode,
              plans: [
                {
                  ...deposit.plans[0]!,
                  balanceDueAt: null,
                  installments: [{ amount: '700000000', dueAt: '2027-01-02' }],
                },
              ],
            },
      );
      const customerReceipt = await receipt(c.id, '300000000');
      const owner = {
          ...actor,
          permissions: [
            ...actor.permissions,
            'reservations.documents.manage' as const,
          ],
        },
        caseSvc = new FinanceContractCases({ client: db } as never, service);
      const purchase = await hotelPurchase(c.id, '450000000');
      await run(() =>
        decidePurchase(
          db,
          'SERVICE',
          purchase.id,
          {
            action: 'APPROVE',
            operationId: randomUUID(),
            expectedFinanceVersion: 0,
            sourceVersion: purchase.version,
          },
          {
            ...actor,
            permissions: [...actor.permissions, 'finance.purchase.approve'],
          },
        ),
      );
      const outcome = {
        sourceId: purchase.id,
        status: 'CANCELLED' as const,
        fee: '12500000',
        currencyCode: 'IRR',
        reference: 'Synthetic supplier cancellation receipt',
      };
      await expect(
        service.assertReservationCancellation(db, c.id, 'CANCEL'),
      ).rejects.toThrow();
      const grant = async (
        type: 'CANCELLATION' | 'REACTIVATION' | 'DOCUMENT_RELEASE',
        version: number,
      ) =>
        run(() =>
          service.authorize(
            c.id,
            {
              operationId: randomUUID(),
              contractVersion: version,
              expectedVersion: 0,
              type,
              action: 'GRANT',
              reason: 'Verified evidence',
            },
            actor,
          ),
        );
      await grant('DOCUMENT_RELEASE', 1);
      if (mode === 'INSTALLMENTS') {
        const guarantees = await run(() =>
          service.registerGuarantees(
            c.id,
            {
              operationId: randomUUID(),
              contractVersion: 1,
              checks: [checkInput()],
            },
            actor,
          ),
        );
        const check = guarantees!.checks[0]!;
        const evidence = await proof(check.id);
        const rejected = await run(() =>
          service.decideCheck(
            check.id,
            {
              operationId: randomUUID(),
              expectedVersion: check.version,
              action: 'IMAGE_REJECTED',
              reason: 'Rejected guarantee image on the installment purchase',
              ...evidence,
            },
            actor,
          ),
        );
        expect(rejected).toMatchObject({
          guaranteeStatus: 'CORRECTION_REQUIRED',
        });
        await expect(
          service.assertReservationCancellation(db, c.id, 'CANCEL'),
        ).rejects.toThrow();
        await grant('CANCELLATION', 1);
      } else
        await new SalesRepository({
          client: db,
        } as never).requestReservationCancellation(
          c.id,
          1,
          'Buyer requested cancellation',
          { userId: user, branchId: branch },
        );
      await service.assertReservationCancellation(db, c.id, 'CANCEL');
      await db.reservationWorkflowRevision.create({
        data: {
          intakeId: purchase.intakeId,
          version: 1,
          actorUserId: user,
          state: { supplierStatus: 'CANCELLED' },
        },
      });
      const row = await caseSvc.submit(
        c.id,
        {
          operationId: randomUUID(),
          contractVersion: 1,
          kind: 'CANCELLATION_RESULT',
          reason: 'Supplier confirmed',
          outcomes: [outcome],
        },
        owner,
      );
      const decision = {
        operationId: randomUUID(),
        expectedVersion: 1,
        action: 'APPROVE' as const,
        reason: 'Actually cancelled',
      };
      const other = await contract(deposit);
      const otherReceipt = await receipt(other.id, '300000000');
      for (const original of [customerReceipt, otherReceipt]) {
        await db.financeOperationalRequest.create({
          data: {
            id: randomUUID(),
            branchId: branch,
            requesterId: user,
            kind: 'REFUND',
            fiscalPeriodId: scope.period!.id,
            refundReceiptId: original.id,
            title: original.id,
            party: 'Synthetic buyer',
            description: 'Requested refund',
            reference: original.id,
            dueAt: new Date('2026-12-01T10:00:00Z'),
            amount: '25',
            currencyCode: 'IRR',
            createFingerprint: 'd'.repeat(64),
          },
        });
      }
      const inbox = new FinancePayrollService(
        { client: db } as never,
        {} as never,
      );
      const detail = await run(() => inbox.detail(row.id, actor));
      expect(detail.contractRefunds).toEqual([
        expect.objectContaining({
          title: customerReceipt.id,
          requested: '25',
          paid: '0',
        }),
      ]);
      expect(
        (
          await db.financeOperationalRevision.findFirstOrThrow({
            where: { requestId: row.id, action: 'SUBMIT' },
          })
        ).snapshot,
      ).toMatchObject({
        outcomes: [outcome],
        refundReview:
          mode === 'DEPOSIT'
            ? { status: 'FINANCE_REVIEW_REQUIRED', acceptedPolicy: policy }
            : { status: 'POLICY_UNDETERMINED', acceptedPolicy: null },
      });
      await run(() => caseSvc.decide(row.id, decision, actor));
      await run(() => caseSvc.decide(row.id, decision, actor));
      expect(
        await db.salesContract.findUnique({ where: { id: c.id } }),
      ).toMatchObject({
        status: 'CANCELLED',
        contractNumber: c.contractNumber,
      });
      const readActivity = () =>
        db.$transaction((tx) =>
          contractLedgerActivity(
            tx,
            { id: book, branchId: branch },
            c.id,
            scope.period!,
          ),
        );
      const cancelled = await readActivity();
      expect(cancelled.purchases).toContainEqual(
        expect.objectContaining({
          amount: '450000000',
          paid: '0',
          remaining: '450000000',
        }),
      );
      const savedOutcome = () =>
        db.financeOperationalRevision.findFirstOrThrow({
          where: { requestId: row.id, action: 'SUBMIT' },
          select: { id: true, snapshot: true },
        });
      const recorded = await savedOutcome();
      const resumed = await grant('REACTIVATION', 2);
      expect(resumed).toMatchObject({
        releaseAllowed: false,
        balances: [{ confirmedPaid: '300000000' }],
      });
      expect(
        await db.salesContract.findUnique({ where: { id: c.id } }),
      ).toMatchObject({
        status: 'CONFIRMED',
        contractNumber: c.contractNumber,
      });
      const reopened = await readActivity();
      expect(reopened.purchases).toEqual(cancelled.purchases);
      expect(reopened.effects).toEqual(cancelled.effects);
      expect(reopened.postedAccounts).toEqual(cancelled.postedAccounts);
      expect(await savedOutcome()).toEqual(recorded);
      const reservation = await db.reservationWorkflowRevision.findFirstOrThrow(
        {
          where: { intakeId: purchase.intakeId },
          orderBy: { version: 'desc' },
        },
      );
      expect(reservation.state).toMatchObject({ supplierStatus: 'CANCELLED' });
      expect(
        (await run(() => inbox.detail(row.id, actor))).contractRefunds,
      ).toEqual([
        expect.objectContaining({
          title: customerReceipt.id,
          requested: '25',
          paid: '0',
        }),
      ]);
      expect(
        await db.salesContractStatusHistory.count({
          where: { contractId: c.id },
        }),
      ).toBe(2);
    },
  );
  it('keeps previous money on conversion and waits for finance and new guarantees', async () => {
    const c = await contract(deposit);
    await receipt(c.id, '300000000');
    await db.$transaction(async (tx) => {
      await tx.salesContract.update({
        where: { id: c.id },
        data: {
          version: { increment: 1 },
          paymentTerms: {
            version: 2,
            mode: 'INSTALLMENTS',
            channel: 'PHONE',
            plans: [
              {
                ...deposit.plans[0]!,
                balanceDueAt: null,
                installments: [{ amount: '700000000', dueAt: '2027-01-01' }],
              },
            ],
          },
        },
      });
      await queueContractAmendment(tx, c.id, user, 'Convert agreed balance');
    });
    const req = await db.financeOperationalRequest.findFirstOrThrow({
      where: { contractId: c.id, kind: 'CONTRACT_AMENDMENT' },
    });
    expect((await service.view(db, c.id))?.releaseAllowed).toBe(false);
    await run(() =>
      new FinanceContractCases({ client: db } as never, service).decide(
        req.id,
        {
          operationId: randomUUID(),
          expectedVersion: 1,
          action: 'APPROVE',
          reason: 'Agreement reviewed',
        },
        actor,
      ),
    );
    expect(await service.view(db, c.id)).toMatchObject({
      releaseAllowed: false,
      guaranteeStatus: 'IMAGES_PENDING',
      balances: [{ confirmedPaid: '300000000', outstanding: '700000000' }],
    });
    expect(
      await db.salesContractPaymentEntry.count({ where: { contractId: c.id } }),
    ).toBe(1);
  });
  it('ties two receipts to a single net payout and prevents allocating either twice', async () => {
    const svc = new GatewayBankSettlementService({ client: db } as never),
      ids: string[] = [],
      contracts: string[] = [];
    for (const amount of ['600', '400']) {
      const c = await contract(deposit);
      contracts.push(c.id);
      await db.websiteOrder.create({
        data: {
          siteCode: 'nss',
          branchId: branch,
          externalId: randomUUID(),
          fingerprint: 'f'.repeat(64),
          contractId: c.id,
        },
      });
      const r = await db.salesContractPaymentEntry.create({
        data: {
          contractId: c.id,
          amount,
          currencyCode: 'IRR',
          method: 'ONLINE_GATEWAY',
          status: 'FINANCE_CONFIRMED',
          dueAt: new Date(),
          financeConfirmedAt: new Date(),
          financeReceiptAccountId: accountId,
          financePaymentReference: 'SEP-' + randomUUID().replaceAll('-', ''),
          createdByUserId: user,
          idempotencyKey: randomUUID(),
          requestFingerprint: 'b'.repeat(64),
        },
      });
      const capture = () =>
        run(() =>
          db.$transaction((tx) =>
            recordFinancialEvent(tx, {
              source: 'SALES',
              recordId: r.id,
              requestId: c.id,
              kind: 'CUSTOMER_RECEIPT',
              branchId: branch,
              actorId: user,
              occurredAt: r.financeConfirmedAt!,
              currency: 'IRR',
              amount,
              settlementAccountId: accountId,
            }),
          ),
        );
      await capture();
      await capture();
      ids.push(r.id);
    }
    const operationId = randomUUID();
    const cmd = {
      operationId,
      accountId,
      reference: randomUUID(),
      occurredAt: new Date().toISOString(),
      amount: '980',
      fee: '20',
      currencyCode: 'IRR',
      reason: 'Synthetic payout',
      ...(await proof(operationId, 'gateway_bank_settlement')),
      allocations: ids.map((paymentId, i) => ({
        paymentId,
        amount: i ? '400' : '600',
      })),
    };
    const mismatched = randomUUID();
    await expect(
      run(async () =>
        svc.register(
          {
            ...cmd,
            operationId: mismatched,
            fee: '10',
            ...(await proof(mismatched, 'gateway_bank_settlement')),
          },
          actor,
        ),
      ),
    ).rejects.toThrow('کارمزد');
    expect((await run(() => svc.register(cmd, actor))).status).toBe('NEW');
    await run(() => svc.register(cmd, actor));
    const decision = {
      operationId: randomUUID(),
      expectedVersion: 1,
      action: 'APPROVE' as const,
      reason: 'Matched bank proof',
    };
    expect(
      (await run(() => svc.decide(operationId, decision, actor))).status,
    ).toBe('APPROVED');
    await run(() => svc.decide(operationId, decision, actor));
    const settlementEffect = await db.accountingPostingEffect.findFirstOrThrow({
      where: { bookId: book, settlementId: operationId },
    });
    expect(settlementEffect.facts).toMatchObject({
      gross: '1000',
      fee: '20',
      net: '980',
    });
    expect(
      await db.accountingPostingEffect.count({
        where: { settlementId: operationId },
      }),
    ).toBe(1);
    expect(
      await db.financeGatewaySettlementAllocation.count({
        where: { settlementId: operationId },
      }),
    ).toBe(2);
    expect(
      (
        await db.salesContractPaymentEntry.aggregate({
          where: { contractId: { in: contracts } },
          _sum: { amount: true },
        })
      )._sum.amount?.toString(),
    ).toBe('1000');
    const second = randomUUID(),
      over = {
        ...cmd,
        operationId: second,
        reference: randomUUID(),
        ...(await proof(second, 'gateway_bank_settlement')),
      };
    await expect(run(() => svc.register(over, actor))).rejects.toThrow(/تخصیص/);
    const { command, account } = postingCommands();
    const group = await account('8', 'GROUP');
    const general = await account('88', 'GENERAL', group);
    const bank = await account('8801', 'SUBSIDIARY', general);
    const clearing = await account('8802', 'SUBSIDIARY', general);
    const fee = await account('8803', 'SUBSIDIARY', general);
    const customer = await account('8804', 'SUBSIDIARY', general);
    await command(
      'daily-rule',
      {
        code: 'TEST_ONLINE_RECEIPT',
        kind: 'CUSTOMER_RECEIPT',
        currency: 'IRR',
        effectiveFrom: '2020-01-01',
        definition: {
          typeId: dailyVoucherType,
          criteria: { method: 'ONLINE_GATEWAY' },
          lines: [
            { accountId: clearing, side: 'debit', component: 'amount' },
            { accountId: customer, side: 'credit', component: 'amount' },
          ],
        },
      },
      0,
    );
    await command(
      'daily-rule',
      {
        code: 'TEST_GATEWAY_PAYOUT',
        kind: 'GATEWAY_SETTLEMENT',
        currency: 'IRR',
        effectiveFrom: '2020-01-01',
        definition: {
          typeId: dailyVoucherType,
          lines: [
            { accountId: bank, side: 'debit', component: 'net' },
            { accountId: clearing, side: 'credit', component: 'gross' },
            { accountId: fee, side: 'debit', component: 'fee' },
          ],
        },
      },
      0,
    );
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let date = settlementEffect.targetDate;
      vi.setSystemTime(new Date(settlementEffect.dueAt.getTime() + 1000));
      let prepared = await command('daily-run', { date, category: 'FUNDS' });
      if (prepared.state === 'DEFERRED') {
        const deferred = await db.accountingPostingEffect.findUniqueOrThrow({
          where: { id: settlementEffect.id },
        });
        date = deferred.nextDate!;
        vi.setSystemTime(new Date(deferred.nextDueAt!.getTime() + 1000));
        prepared = await command('daily-run', { date, category: 'FUNDS' });
      }
      expect(prepared.state).toBe('PREPARED');
      const payload = { date, category: 'FUNDS' };
      const posted = await command(
        'daily-finalize',
        payload,
        Number(prepared.journalVersion),
      );
      expect(posted.state).toBe('POSTED');
      expect(await command('daily-run', payload)).toMatchObject({
        state: 'POSTED',
        posted: 0,
      });
      const lines = await db.accountingPostingLine.findMany({
        where: { effectId: settlementEffect.id },
        include: { line: true },
      });
      expect(lines).toHaveLength(3);
      expect(
        lines.every(({ line }) => line.journalId === posted.journalId),
      ).toBe(true);
      const amounts = lines.map(({ line }) => [
        line.accountId,
        line.debit.toString(),
        line.credit.toString(),
      ]);
      expect(amounts).toEqual(
        expect.arrayContaining([
          [bank, '980', '0'],
          [fee, '20', '0'],
          [clearing, '0', '1000'],
        ]),
      );
      expect(
        await db.salesContractPaymentEntry.count({
          where: { contractId: { in: contracts } },
        }),
      ).toBe(2);
      const captured = await db.accountingPostingEffect.findMany({
        where: {
          bookId: book,
          contractId: { in: contracts },
          kind: 'CUSTOMER_RECEIPT',
        },
        include: { event: true, lines: { include: { line: true } } },
      });
      expect(captured).toHaveLength(2);
      expect(new Set(captured.map((e) => e.event?.recordId))).toEqual(
        new Set(ids),
      );
      for (const e of captured) {
        expect(e.state).toBe('POSTED');
        expect(
          e.lines.map(({ line }) => [
            line.accountId,
            line.debit.toString(),
            line.credit.toString(),
          ]),
        ).toEqual(
          expect.arrayContaining([
            [clearing, e.amount.toString(), '0'],
            [customer, '0', e.amount.toString()],
          ]),
        );
        expect(e.lines).toHaveLength(2);
      }
      const movements = await db.accountingJournalLine.groupBy({
        by: ['accountId'],
        where: {
          accountId: {
            in: [String(bank), String(clearing), String(fee), String(customer)],
          },
          journal: { bookId: book, status: 'POSTED' },
        },
        _sum: { debit: true, credit: true },
      });
      const balances = Object.fromEntries(
        movements.map((row) => [
          row.accountId,
          row._sum.debit!.minus(row._sum.credit!).toString(),
        ]),
      );
      expect(balances).toEqual({
        [String(bank)]: '980',
        [String(clearing)]: '0',
        [String(fee)]: '20',
        [String(customer)]: '-1000',
      });
    } finally {
      vi.useRealTimers();
    }
  }, 120000);
  it('retains each final packet review independently of open money', async () => {
    const c = await contract(deposit);
    const owner = {
      ...actor,
      permissions: [
        ...actor.permissions,
        'reservations.documents.manage' as const,
      ],
    };
    const svc = new FinanceContractCases({ client: db } as never, service);
    await db.reservationIntake.create({
      data: {
        requestId: randomUUID(),
        contractId: c.id,
        contractVersion: 1,
        branchId: branch,
        fingerprint: 'a'.repeat(64),
        snapshot: {},
        workflowRevisions: {
          create: {
            version: 1,
            actorUserId: user,
            state: { voucherIssued: true },
          },
        },
      },
    });
    const cmd = {
      operationId: randomUUID(),
      contractVersion: 1,
      kind: 'CONTRACT_FINAL_REVIEW' as const,
      reason: 'Voucher and purchases attached',
    };
    const entry = await svc.submit(c.id, cmd, owner);
    await svc.submit(c.id, cmd, owner);
    await run(() =>
      svc.decide(
        entry.id,
        {
          operationId: randomUUID(),
          expectedVersion: 1,
          action: 'CORRECTION_REQUIRED',
          reason: 'Review supplier',
        },
        actor,
      ),
    );
    const corrected = await svc.submit(
      c.id,
      { ...cmd, operationId: randomUUID(), reason: 'Supplier checked' },
      owner,
    );
    expect(corrected.id).toBe(entry.id);
    await run(() =>
      svc.decide(
        entry.id,
        {
          operationId: randomUUID(),
          expectedVersion: 3,
          action: 'APPROVE',
          reason: 'Complete',
        },
        actor,
      ),
    );
    expect(
      await db.financeOperationalRevision.count({
        where: { requestId: entry.id },
      }),
    ).toBe(4);
    expect(
      await db.salesContractPaymentEntry.count({ where: { contractId: c.id } }),
    ).toBe(0);
  });
  it('retains legacy permission and gates deposit operations independently from release', async () => {
    const legacy = await contract();
    expect(await service.view(db, legacy.id)).toBeNull();
    const sale = await contract(deposit);
    await expect(
      run(() => service.assertOperation(db, sale.id, 'RESERVATION')),
    ).rejects.toThrow();
    const { pending, confirm, delivery } = cashReceipts(sale.id);
    const first = await pending('300000000');
    await expect(
      service.assertOperation(db, sale.id, 'RESERVATION', actor),
    ).rejects.toThrow();
    await confirm(first.id);
    await service.assertOperation(db, sale.id, 'RESERVATION', actor);
    await service.assertOperation(db, sale.id, 'ISSUE', actor);
    await expect(
      service.assertOperation(db, sale.id, 'RELEASE', actor),
    ).rejects.toThrow();
    expect(await service.view(db, sale.id)).toMatchObject({
      reservationAllowed: true,
      issueAllowed: true,
      releaseAllowed: false,
      balances: [{ outstanding: '700000000' }],
    });
    const remaining = await pending('700000000');
    expect(await delivery.readCustomerContract(sale.id)).toMatchObject({
      approved: false,
    });
    await confirm(remaining.id);
    await service.assertOperation(db, sale.id, 'RELEASE', actor);
    expect((await service.view(db, sale.id))?.balances).toMatchObject([
      { outstanding: '0' },
    ]);
    expect(await delivery.readCustomerContract(sale.id)).toMatchObject({
      approved: true,
    });
    await db.salesContract.update({
      where: { id: sale.id },
      data: { status: 'CANCELLED' },
    });
    expect(await delivery.readCustomerContract(sale.id)).toMatchObject({
      approved: false,
    });
  });
  it('allows independent issue but protects the linked travel file from sales until release', async () => {
    const c = await contract(deposit);
    const salesActor = {
      ...actor,
      permissions: ['sales.contracts.read.own' as const],
    };
    const row = {
      sourceEntityType: 'sales_contract',
      sourceEntityId: c.id,
      documentType: { domain: 'TRAVEL' },
    };
    await run(() =>
      service.authorize(
        c.id,
        {
          operationId: randomUUID(),
          contractVersion: 1,
          type: 'DOCUMENT_ISSUE',
          action: 'GRANT',
          expectedVersion: 0,
          reason: 'Prepare separately',
        },
        actor,
      ),
    );
    await expect(
      service.assertOperation(db, c.id, 'ISSUE', salesActor),
    ).resolves.toMatchObject({ releaseAllowed: false });
    await expect(service.documentAccess(row, salesActor)).rejects.toThrow();
    await run(() =>
      service.authorize(
        c.id,
        {
          operationId: randomUUID(),
          contractVersion: 1,
          type: 'DOCUMENT_RELEASE',
          action: 'GRANT',
          expectedVersion: 0,
          reason: 'Independent actual approval',
        },
        actor,
      ),
    );
    await service.documentAccess(row, salesActor);
    await expect(
      service.documentAccess(row, { ...salesActor, branchIds: [randomUUID()] }),
    ).rejects.toThrow();
    await expect(
      service.documentAccess(row, { ...salesActor, userId: randomUUID() }),
    ).rejects.toThrow();
  });
  it('records separate authority once and invalidates it when agreed conditions change', async () => {
    const sale = await contract(deposit),
      input = {
        operationId: randomUUID(),
        type: 'DOCUMENT_ISSUE' as const,
        action: 'GRANT' as const,
        expectedVersion: 0,
        contractVersion: 1,
        reason: 'Synthetic approved exception',
      };
    const both = await Promise.all([
      run(() => service.authorize(sale.id, input, actor)),
      run(() => service.authorize(sale.id, input, actor)),
    ]);
    expect(both[0]).toMatchObject({
      issueAllowed: true,
      releaseAllowed: false,
    });
    expect(both[1]).toMatchObject({
      issueAllowed: true,
      releaseAllowed: false,
    });
    expect(
      await db.financeContractAuthorization.count({
        where: { contractId: sale.id },
      }),
    ).toBe(1);
    await expect(
      run(() =>
        service.authorize(
          sale.id,
          { ...input, reason: 'Changed request' },
          actor,
        ),
      ),
    ).rejects.toThrow();
    await db.salesContract.update({
      where: { id: sale.id },
      data: {
        version: { increment: 1 },
        departureDate: new Date('2027-03-02'),
      },
    });
    expect(await service.view(db, sale.id)).toMatchObject({
      issueAllowed: false,
    });
    expect(
      await db.salesContractPaymentEntry.count({
        where: { contractId: sale.id },
      }),
    ).toBe(0);
  });
  it('starts the guarantee clock for a travel-day balance without implying collection, issuance or release', async () => {
    const sale = await contract({
      ...deposit,
      plans: [{ ...deposit.plans[0]!, balanceDueAt: '2027-03-01' }],
    });
    await receipt(sale.id, '300000000');
    const input = {
      operationId: randomUUID(),
      contractVersion: 1,
      checks: [checkInput()],
    };
    const ordinary = await contract(deposit);
    await expect(
      run(() => service.registerGuarantees(ordinary.id, input, actor)),
    ).rejects.toThrow();
    let view = (await run(() =>
      service.registerGuarantees(sale.id, input, actor),
    ))!;
    expect(view.deadlineAt).toBeNull();
    await expect(
      run(() =>
        service.authorize(
          sale.id,
          {
            operationId: randomUUID(),
            contractVersion: 1,
            expectedVersion: 0,
            type: 'CHECK_DEADLINE_EXTENSION',
            action: 'GRANT',
            reason: 'Images not yet approved',
            expiresAt: new Date(Date.now() + 172800000).toISOString(),
          },
          actor,
        ),
      ),
    ).rejects.toThrow('تمدید مهلت');
    const grant = {
      operationId: randomUUID(),
      contractVersion: 1,
      expectedVersion: 0,
      action: 'GRANT' as const,
      type: 'RESERVATION_START' as const,
      reason: 'Reviewed deferred travel agreement',
    };
    view = (await run(() => service.authorize(sale.id, grant, actor)))!;
    expect(view.reservationAllowed).toBe(false);
    const id = view.checks[0]!.id;
    const evidence = await proof(id);
    for (const action of [
      'IMAGE_REJECTED',
      'IMAGE_APPROVED',
      'ORIGINAL_RECEIVED',
      'ORIGINAL_APPROVED',
    ] as const) {
      view = (await run(() =>
        service.decideCheck(
          id,
          {
            operationId: randomUUID(),
            expectedVersion: view.checks[0]!.version,
            action,
            reason: 'Deferred travel guarantee review',
            ...(action.startsWith('IMAGE_') ? evidence : {}),
            ...(action === 'ORIGINAL_RECEIVED'
              ? { occurredAt: new Date().toISOString() }
              : {}),
          },
          actor,
        ),
      ))!;
      if (action === 'IMAGE_REJECTED') {
        expect(view.guaranteeStatus).toBe('CORRECTION_REQUIRED');
        expect(await run(() => service.followups(actor))).toContainEqual(
          expect.objectContaining({ contractId: sale.id }),
        );
      }
    }
    expect(view).toMatchObject({
      deadlineAt: expect.any(String),
      guaranteeStatus: 'COMPLETE',
      reservationAllowed: true,
      issueAllowed: false,
      releaseAllowed: false,
    });
    expect(view.balances[0]?.outstanding).toBe('700000000');
    expect(await run(() => service.followups(actor))).not.toContainEqual(
      expect.objectContaining({ contractId: sale.id }),
    );
    await receipt(sale.id, '700000000');
    expect(await service.view(db, sale.id)).toMatchObject({
      reservationAllowed: true,
      issueAllowed: true,
      releaseAllowed: true,
      guaranteeStatus: 'NOT_REQUIRED',
    });
  });
  it('isolates reservation, issue, release, travel and extension authority for a balance due after departure', async ({
    onTestFinished,
  }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.setSystemTime(new Date('2027-01-15T13:00:00+03:30'));
    const sale = await contract({
      ...deposit,
      plans: [{ ...deposit.plans[0]!, balanceDueAt: '2027-03-02' }],
    });
    await receipt(sale.id, '300000000');
    let view = (await run(() =>
      service.registerGuarantees(
        sale.id,
        {
          operationId: randomUUID(),
          contractVersion: 1,
          checks: [checkInput()],
        },
        actor,
      ),
    ))!;
    const checkId = view.checks[0]!.id;
    const evidence = await proof(checkId);
    for (const action of [
      'IMAGE_APPROVED',
      'ORIGINAL_RECEIVED',
      'ORIGINAL_APPROVED',
    ] as const) {
      view = (await run(() =>
        service.decideCheck(
          checkId,
          {
            operationId: randomUUID(),
            expectedVersion: view.checks[0]!.version,
            action,
            reason: 'Reviewed deferred balance guarantee',
            ...(action === 'IMAGE_APPROVED' ? evidence : {}),
            ...(action === 'ORIGINAL_RECEIVED'
              ? { occurredAt: new Date().toISOString() }
              : {}),
          },
          actor,
        ),
      ))!;
    }
    const blocked = {
      reservationAllowed: false,
      issueAllowed: false,
      releaseAllowed: false,
    };
    expect(view).toMatchObject({
      ...blocked,
      guaranteeStatus: 'COMPLETE',
      balances: [{ outstanding: '700000000' }],
    });
    const authorization = (
      type: FinanceAuthorizationType,
      action: 'GRANT' | 'REVOKE',
      expectedVersion: number,
      expiresAt?: string,
    ) =>
      run(() =>
        service.authorize(
          sale.id,
          {
            operationId: randomUUID(),
            contractVersion: 1,
            expectedVersion,
            action,
            type,
            ...(expiresAt ? { expiresAt } : {}),
            reason: 'Synthetic decision for a single action',
          },
          actor,
        ),
      );
    for (const [type, field] of [
      ['RESERVATION_START', 'reservationAllowed'],
      ['DOCUMENT_ISSUE', 'issueAllowed'],
      ['DOCUMENT_RELEASE', 'releaseAllowed'],
    ] as const) {
      expect(await authorization(type, 'GRANT', 0)).toMatchObject({
        ...blocked,
        [field]: true,
        deadlineAt: view.deadlineAt,
      });
      expect(await authorization(type, 'REVOKE', 1)).toMatchObject(blocked);
    }
    const beforeTravel = new Date('2027-02-26T13:00:00+03:30').toISOString();
    const afterTravel = new Date('2027-03-03T13:00:00+03:30').toISOString();
    expect(
      await authorization('CHECK_DEADLINE_EXTENSION', 'GRANT', 0, beforeTravel),
    ).toMatchObject({
      ...blocked,
      deadlineAt: beforeTravel,
    });
    await expect(
      authorization('CHECK_DEADLINE_EXTENSION', 'GRANT', 1, afterTravel),
    ).rejects.toThrow('مجوز مستقل ادامه سفر');
    expect(
      await authorization('TRAVEL_WITHOUT_ORIGINAL', 'GRANT', 0),
    ).toMatchObject({ ...blocked, deadlineAt: beforeTravel });
    const result = await authorization(
      'CHECK_DEADLINE_EXTENSION',
      'GRANT',
      1,
      afterTravel,
    );
    expect(result).toMatchObject({
      ...blocked,
      deadlineAt: afterTravel,
      balances: [{ outstanding: '700000000' }],
    });
    const kind = 'GUARANTEE_ORIGINAL_APPROVED';
    const effect = await db.accountingPostingEffect.findFirstOrThrow({
      where: { bookId: book, contractId: sale.id, kind },
    });
    const activity = () =>
      db.$transaction((tx) =>
        contractLedgerActivity(
          tx,
          { id: book, branchId: branch },
          sale.id,
          scope.period!,
        ),
      );
    const baseline = await activity();
    expect(baseline.effects).toContainEqual(
      expect.objectContaining({ id: effect.id, state: 'READY', lines: [] }),
    );
    const { command } = postingCommands();
    let date = effect.targetDate;
    vi.setSystemTime(new Date(effect.dueAt.getTime() + 1000));
    // Prior settled batches in this shared fixture can defer a newly approved source.
    let attempt = await command('daily-run', {
      date,
      category: effect.category,
    });
    while (attempt.state === 'DEFERRED') {
      const queued = await db.accountingPostingEffect.findUniqueOrThrow({
        where: { id: effect.id },
      });
      expect(queued.nextDate! > date).toBe(true);
      date = queued.nextDate!;
      vi.setSystemTime(new Date(queued.nextDueAt!.getTime() + 1000));
      attempt = await command('daily-run', { date, category: effect.category });
    }
    const invalid = await db.accountingPostingEffect.findUniqueOrThrow({
      where: { id: effect.id },
    });
    expect(invalid).toMatchObject({ state: 'ERROR', ruleId: null });
    expect((await activity()).effects).toContainEqual(
      expect.objectContaining({ id: effect.id, state: 'ERROR', lines: [] }),
    );
    const approvedRule = await command(
      'daily-rule',
      {
        code: 'TEST_GUARANTEE_DISCLOSURE',
        kind,
        currency: 'IRR',
        effectiveFrom: '2020-01-01',
        definition: { noEntry: true, lines: [] },
      },
      0,
    );
    await command(
      'daily-retry',
      { id: effect.id, reason: 'Reviewed the synthetic no-entry policy' },
      invalid.version,
    );
    await command('daily-run', { date, category: effect.category });
    const resolved = await activity();
    expect(resolved.effects).toContainEqual(
      expect.objectContaining({ id: effect.id, state: 'NO_ENTRY', lines: [] }),
    );
    expect(resolved.postedAccounts).toEqual(baseline.postedAccounts);
    expect(resolved.balances).toEqual(baseline.balances);
    expect(
      await db.accountingPostingEffect.findUniqueOrThrow({
        where: { id: effect.id },
      }),
    ).toMatchObject({
      ruleId: approvedRule.id,
      state: 'NO_ENTRY',
      error: null,
    });
  }, 120000);
  it('waives only the installment deposit and still requires the guarantee image and original', async () => {
    const sale = await contract({
      ...deposit,
      mode: 'INSTALLMENTS',
      plans: [
        {
          ...deposit.plans[0]!,
          balanceDueAt: null,
          downPayment: '0',
          installments: [{ amount: '1000000000', dueAt: '2027-02-01' }],
        },
      ],
    });
    const registered = (await run(() =>
      service.registerGuarantees(
        sale.id,
        {
          operationId: randomUUID(),
          contractVersion: 1,
          checks: [{ ...checkInput(), amount: '1000000000' }],
        },
        actor,
      ),
    ))!;
    const setWaiver = (action: 'GRANT' | 'REVOKE', expectedVersion: number) =>
      run(() =>
        service.authorize(
          sale.id,
          {
            operationId: randomUUID(),
            contractVersion: 1,
            expectedVersion,
            action,
            type: 'INSTALLMENTS_WITHOUT_DEPOSIT',
            reason: 'Synthetic credit decision',
          },
          actor,
        ),
      );
    expect(await setWaiver('GRANT', 0)).toMatchObject({
      reservationAllowed: false,
      issueAllowed: false,
      releaseAllowed: false,
    });
    await setWaiver('REVOKE', 1);
    const check = registered.checks[0]!;
    const image = await proof(check.id);
    const withoutWaiver = await run(() =>
      service.decideCheck(
        check.id,
        {
          operationId: randomUUID(),
          expectedVersion: check.version,
          action: 'IMAGE_APPROVED',
          reason: 'Receipt of guarantee image',
          ...image,
        },
        actor,
      ),
    );
    expect(withoutWaiver).toMatchObject({
      reservationAllowed: false,
      issueAllowed: false,
      releaseAllowed: false,
    });
    expect(await setWaiver('GRANT', 2)).toMatchObject({
      reservationAllowed: true,
      issueAllowed: true,
      releaseAllowed: false,
      guaranteeStatus: 'ORIGINALS_PENDING',
      balances: [{ outstanding: '1000000000' }],
    });
    expect(
      await db.salesContractPaymentEntry.count({
        where: { contractId: sale.id },
      }),
    ).toBe(0);
  });
  it('starts one deadline after every required image, preserves it on replacement, and keeps timely receipt independent of approval', async ({
    onTestFinished,
  }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const at = (day: number, time: string) =>
      new Date(`2027-01-${day}T${time}:00+03:30`);
    vi.setSystemTime(at(15, '13:00'));
    const terms: SalesAgreedPaymentTerms = {
      ...deposit,
      mode: 'INSTALLMENTS',
      plans: [
        {
          ...deposit.plans[0]!,
          balanceDueAt: null,
          installments: [{ amount: '700000000', dueAt: '2027-02-01' }],
        },
      ],
    };
    const sale = await contract(terms);
    await receipt(sale.id, '300000000');
    const input = {
      operationId: randomUUID(),
      contractVersion: 1,
      checks: [
        { ...checkInput(), amount: '350000000' },
        { ...checkInput(), amount: '350000000' },
      ],
    };
    let view = (await run(() =>
      service.registerGuarantees(sale.id, input, actor),
    ))!;
    await run(() => service.registerGuarantees(sale.id, input, actor));
    expect(view.checks).toHaveLength(2);
    expect(view.deadlineAt).toBeNull();
    for (const [index, check] of view.checks.entries()) {
      const evidence = await proof(check.id);
      view = (await run(() =>
        service.decideCheck(
          check.id,
          {
            operationId: randomUUID(),
            expectedVersion: 1,
            action: 'IMAGE_APPROVED',
            reason: 'Verified registration and image',
            ...evidence,
          },
          actor,
        ),
      ))!;
      expect(Boolean(view.deadlineAt)).toBe(index === 1);
    }
    await service.assertOperation(db, sale.id, 'RESERVATION', actor);
    await service.assertOperation(db, sale.id, 'ISSUE', actor);
    await expect(
      service.assertOperation(db, sale.id, 'RELEASE', actor),
    ).rejects.toThrow();
    expect(view.balances[0]!.outstanding).toBe('700000000');
    const deadline = view.deadlineAt!;
    expect(
      new Date(deadline).getTime() -
        (
          await db.financeGuaranteeCycle.findUniqueOrThrow({
            where: { id: input.operationId },
          })
        ).startedAt!.getTime(),
    ).toBe(86400000);
    expect(deadline).toBe(at(16, '13:00').toISOString());
    const journalCount = await db.accountingJournal.count({
      where: { bookId: book },
    });
    vi.setSystemTime(at(16, '14:00'));
    expect(await run(() => service.followups(actor))).toContainEqual(
      expect.objectContaining({
        contractId: sale.id,
        reason: 'مهلت دریافت اصل چک پایان یافته',
      }),
    );
    const overdue = (await service.view(db, sale.id))!;
    expect(overdue).toMatchObject({
      guaranteeStatus: 'OVERDUE',
      releaseAllowed: false,
      cancellationAuthorized: false,
      authorizations: [],
      balances: [{ outstanding: '700000000' }],
      checks: view.checks,
    });
    expect(
      await db.salesContract.findUniqueOrThrow({ where: { id: sale.id } }),
    ).toMatchObject({
      status: 'CONFIRMED',
      version: 1,
    });
    expect(await db.accountingJournal.count({ where: { bookId: book } })).toBe(
      journalCount,
    );
    for (const check of view.checks) {
      const received = await run(() =>
        service.decideCheck(
          check.id,
          {
            operationId: randomUUID(),
            expectedVersion: check.version,
            action: 'ORIGINAL_RECEIVED',
            reason: 'Original received at company',
            occurredAt: at(16, '12:59').toISOString(),
          },
          actor,
        ),
      );
      const live = received!.checks.find((c) => c.id === check.id)!;
      view = (await run(() =>
        service.decideCheck(
          check.id,
          {
            operationId: randomUUID(),
            expectedVersion: live.version,
            action: 'ORIGINAL_APPROVED',
            reason: 'Original verified',
          },
          actor,
        ),
      ))!;
    }
    expect(view).toMatchObject({
      originalsReceivedOnTime: true,
      releaseAllowed: true,
    });
    await service.assertOperation(db, sale.id, 'RELEASE', actor);
    expect(view.balances[0]!.outstanding).toBe('700000000');
    const old = view.checks[0]!;
    const rejected = (await run(() =>
      service.decideCheck(
        old.id,
        {
          operationId: randomUUID(),
          expectedVersion: old.version,
          action: 'ORIGINAL_REJECTED',
          reason: 'Original discrepancies verified by Finance',
        },
        actor,
      ),
    ))!;
    expect(rejected.guaranteeStatus).toBe('CORRECTION_REQUIRED');
    const extendedDeadline = at(18, '13:00').toISOString();
    await run(() =>
      service.authorize(
        sale.id,
        {
          operationId: randomUUID(),
          expectedVersion: 0,
          contractVersion: 1,
          type: 'CHECK_DEADLINE_EXTENSION',
          action: 'GRANT',
          expiresAt: extendedDeadline,
          reason: 'Finance approved a replacement deadline',
        },
        actor,
      ),
    );
    view = (await run(() =>
      service.replaceCheck(
        old.id,
        {
          operationId: randomUUID(),
          expectedVersion: rejected.checks.find((c) => c.id === old.id)!
            .version,
          reason: 'Replacement by Finance',
          check: { ...checkInput(), amount: old.amount },
        },
        actor,
      ),
    ))!;
    expect(view.deadlineAt).toBe(extendedDeadline);
    expect(view.checks.find((c) => c.id === old.id)).toMatchObject({
      status: 'REPLACED',
      originalStatus: 'REJECTED',
      history: expect.arrayContaining([
        expect.objectContaining({ action: 'ORIGINAL_REJECTED' }),
      ]),
    });
    expect(view.releaseAllowed).toBe(false);
    expect(
      view.checks.some(
        (c) => c.replacementOfId === old.id && c.imageStatus === 'PENDING',
      ),
    ).toBe(true);
    const replacement = view.checks.find((c) => c.replacementOfId === old.id)!;
    for (const version of [replacement.version, replacement.version + 1]) {
      const evidence = await proof(replacement.id);
      view = (await run(() =>
        service.decideCheck(
          replacement.id,
          {
            operationId: randomUUID(),
            expectedVersion: version,
            action: 'IMAGE_APPROVED',
            reason: 'Check the updated replacement image',
            ...evidence,
          },
          actor,
        ),
      ))!;
      expect(view.deadlineAt).toBe(extendedDeadline);
    }
    vi.setSystemTime(at(18, '13:01'));
    const visits = await run(() => service.followups(actor));
    expect(visits.filter((c) => c.contractId === sale.id)).toEqual([
      expect.objectContaining({ reason: 'مهلت دریافت اصل چک پایان یافته' }),
    ]);
    const afterDeadline = (await service.view(db, sale.id))!;
    expect(afterDeadline).toMatchObject({
      checks: view.checks,
      authorizations: view.authorizations,
      releaseAllowed: false,
      guaranteeStatus: 'OVERDUE',
      balances: view.balances,
    });
    expect(await db.accountingJournal.count({ where: { bookId: book } })).toBe(
      journalCount,
    );
    expect(view.balances[0]!.outstanding).toBe('700000000');
    expect(
      await db.financeCheckEvent.count({
        where: { check: { contractId: sale.id } },
      }),
    ).toBeGreaterThan(8);
  });
  it('rejects foreign branch and shared-branch ambiguity before granting Finance authority', async () => {
    const sale = await contract(deposit),
      input = {
        operationId: randomUUID(),
        type: 'DOCUMENT_RELEASE' as const,
        action: 'GRANT' as const,
        expectedVersion: 0,
        contractVersion: 1,
        reason: 'Synthetic',
      };
    await expect(
      run(() => service.authorize(sale.id, input, { ...actor, branchIds: [] })),
    ).rejects.toThrow();
    const other = await db.legalEntity.create({
      data: {
        code: 'P03_' + randomUUID().slice(0, 8),
        persianName: 'Synthetic second company',
      },
    });
    const second = await db.accountingBook.create({
      data: {
        branchId: branch,
        legalEntityId: other.id,
        code: 'OTHER',
        title: 'Synthetic second book',
        baseCurrency: 'IRR',
      },
    });
    await expect(
      run(() => service.authorize(sale.id, input, actor)),
    ).rejects.toThrow('شعبه مشترک');
    await db.accountingBook.update({
      where: { id: second.id },
      data: { active: false },
    });
  });
});
