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
    accountId: string;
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
      data: { kinds: { push: 'SALES_CONTRACT_CONFIRMED' } },
    });
    const owner = { client: db } as never;
    const review = new SalesFinanceReview(
      owner,
      new ContractCompanyScope(owner, {} as never),
    );
    await run(() =>
      review.decide(
        sale.id,
        {
          operationId: randomUUID(),
          action: 'APPROVE',
          expectedFinanceVersion: 0,
          sourceVersion: sale.version,
        },
        {
          ...actor,
          permissions: [...actor.permissions, 'finance.sale.approve'],
        },
      ),
    );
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
    const typeId = (
      await command('save-configuration', {
        kind: 'voucher-types',
        code: '05',
        title: 'Synthetic cheque reconciliation',
      })
    ).id;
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
    const group = await account('9', 'GROUP'),
      general = await account('99', 'GENERAL', group);
    const customer = await account('9901', 'SUBSIDIARY', general),
      notes = await account('9902', 'SUBSIDIARY', general),
      bank = await account('9903', 'SUBSIDIARY', general),
      revenue = await account('9904', 'SUBSIDIARY', general);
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
    expect(balance(bank)).toBe('700000000');
    expect(balance(customer)).toBe('500000000');
    expect(balance(notes)).toBe('0');
  }, 120000);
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
      const intake = await db.reservationIntake.create({
        data: {
          requestId: randomUUID(),
          contractId: c.id,
          contractVersion: 1,
          branchId: branch,
          fingerprint: 'a'.repeat(64),
          snapshot: {},
        },
      });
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
      if (mode === 'INSTALLMENTS') await grant('CANCELLATION', 1);
      else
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
          intakeId: intake.id,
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
  });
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
    await receipt(sale.id, '300000000');
    expect(await service.view(db, sale.id)).toMatchObject({
      reservationAllowed: true,
      issueAllowed: true,
      releaseAllowed: false,
      balances: [{ outstanding: '700000000' }],
    });
    await receipt(sale.id, '700000000');
    const delivery = new FinanceDeliveryService(
      { client: db } as never,
      {} as never,
      undefined,
      service,
    );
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
  it('starts one deadline after every required image, preserves it on replacement, and keeps timely receipt independent of approval', async () => {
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
      checks: [checkInput(), checkInput()],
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
    const deadline = view.deadlineAt!;
    expect(
      new Date(deadline).getTime() -
        (
          await db.financeGuaranteeCycle.findUniqueOrThrow({
            where: { id: input.operationId },
          })
        ).startedAt!.getTime(),
    ).toBe(86400000);
    const overdue = (await service.view(
      db,
      sale.id,
      new Date(new Date(deadline).getTime() + 1),
    ))!;
    expect(overdue.guaranteeStatus).toBe('OVERDUE');
    expect(
      await db.financeAccountingEvent.count({ where: { requestId: sale.id } }),
    ).toBe(0);
    for (const check of view.checks) {
      const received = await run(() =>
        service.decideCheck(
          check.id,
          {
            operationId: randomUUID(),
            expectedVersion: check.version,
            action: 'ORIGINAL_RECEIVED',
            reason: 'Original received at company',
            occurredAt: new Date().toISOString(),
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
    const old = view.checks[0]!;
    view = (await run(() =>
      service.replaceCheck(
        old.id,
        {
          operationId: randomUUID(),
          expectedVersion: old.version,
          reason: 'Replacement by Finance',
          check: checkInput(),
        },
        actor,
      ),
    ))!;
    expect(view.deadlineAt).toBe(deadline);
    expect(view.releaseAllowed).toBe(false);
    expect(
      view.checks.some(
        (c) => c.replacementOfId === old.id && c.imageStatus === 'PENDING',
      ),
    ).toBe(true);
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
