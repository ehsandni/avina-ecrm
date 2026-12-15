import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ACCOUNTING_PERMISSIONS } from '@nora/contracts';
import { AccountingService } from '../src/finance/accounting/accounting.service';
import { GatewayBankSettlementService } from '../src/finance/operations/gateway-bank-settlement.service';
import { createDatabaseClient, type DatabaseClient } from '@nora/database';
import type {
  AuthenticatedActor,
  FinanceFiscalRequestV1,
} from '@nora/contracts';
import { assertAccountingTestDatabase } from './accounting-test-database';
import { FinanceFiscalStorage } from '../src/finance/fiscal-context/finance-fiscal-storage';
import { GuestReceiptService } from '../src/finance/operations/guest-receipt.service';
import {
  guestRecognition,
  guestReclassification,
} from '../src/finance/accounting/guest-receipt-posting';
import { gatewayBankIdentity } from '../src/site-commerce/guest-receipt-source.public';
import { salesSettlementBalances } from '../src/sales/sales-financial-settlement';
import { contractLedgerActivity } from '../src/finance/accounting/contract-ledger-activity';
import { readAccountBrowser } from '../src/finance/accounting/accounting-account-browser';
import { proposedLines } from '../src/finance/accounting/daily-posting-rules';

const url = process.env.GUEST_RECEIPT_TEST_DATABASE_URL;
describe.skipIf(!url)('guest receipts in an isolated finance database', () => {
  let db: DatabaseClient,
    service: GuestReceiptService,
    branch: string,
    company: string,
    book: string,
    customer: string,
    context: FinanceFiscalRequestV1;
  const user = randomUUID(),
    storage = new FinanceFiscalStorage();
  const actor: AuthenticatedActor = {
    userId: user,
    sessionId: randomUUID(),
    branchIds: [],
    permissions: ['finance.read', 'finance.receipt.approve'],
  };
  const run = <T>(fn: () => T) => storage.run(context, fn);
  beforeAll(async () => {
    assertAccountingTestDatabase(url!, '55437', 'accounting_guest_test');
    db = createDatabaseClient(url);
    await db.user.create({
      data: {
        id: user,
        username: user,
        passwordHash: 'synthetic',
        displayName: 'Synthetic reviewer',
      },
    });
    const owner = await db.legalEntity.upsert({
      where: { code: 'NIYAYESH_SEIR_SAHAR' },
      update: {},
      create: { code: 'NIYAYESH_SEIR_SAHAR', persianName: 'Synthetic NSS' },
    });
    company = owner.id;
    let ledger = await db.accountingBook.findUnique({
      where: { legalEntityId: company },
    });
    if (!ledger) {
      const org = await db.branch.create({
        data: { code: randomUUID(), name: 'Synthetic guest branch' },
      });
      ledger = await db.accountingBook.create({
        data: {
          code: 'GUEST',
          title: 'Synthetic guest book',
          baseCurrency: 'IRR',
          branchId: org.id,
          legalEntityId: company,
        },
      });
    }
    branch = ledger.branchId;
    book = ledger.id;
    actor.branchIds = [branch];
    const customerRow = await db.customer.create({
      data: {
        kind: 'PERSON',
        firstName: 'Synthetic',
        lastName: 'Customer',
        displayName: 'Synthetic Customer',
        ownerBranchId: branch,
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    customer = customerRow.id;
    let period = await db.accountingPeriod.findFirst({
      where: { bookId: book, isDefault: true },
    });
    if (!period) {
      const year = await db.accountingConfiguration.create({
        data: {
          bookId: book,
          kind: 'fiscal-years',
          code: 'GUEST',
          title: 'Synthetic',
          attributes: {},
        },
      });
      period = await db.accountingPeriod.create({
        data: {
          bookId: book,
          fiscalYearId: year.id,
          startDate: '2020-01-01',
          endDate: '2035-12-31',
          isDefault: true,
        },
      });
    }
    const selected = {
      ...period,
      yearActive: true,
      code: 'GUEST',
      title: 'Synthetic',
      status: 'OPEN' as const,
    };
    context = {
      actorId: user,
      issuerCompanyId: company,
      company: { id: company, code: owner.code, title: 'Synthetic' },
      companySelection: owner.code,
      bookId: book,
      bookVersion: 1,
      defaultPeriodId: period.id,
      period: selected,
      mode: 'default',
      periods: [selected],
      isAggregate: false,
    };
    await db.accountingPostingPolicy.upsert({
      where: { bookId: book },
      update: {},
      create: {
        bookId: book,
        version: 1,
        enabled: true,
        automatic: false,
        timeZone: 'Asia/Tehran',
        cutoff: '23:30',
        actorId: user,
        kinds: [guestRecognition, guestReclassification],
      },
    });
    service = new GuestReceiptService({ client: db } as never);
  }, 30000);
  afterAll(async () => {
    await db?.$disconnect();
  });
  async function bankAccount(treasuryBookId: string | null = book) {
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
        name: 'Synthetic',
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    const metadata = {
      code: randomUUID().slice(0, 12).toUpperCase(),
      name: 'Synthetic',
      createdByUserId: user,
      updatedByUserId: user,
    };
    const city = await db.masterCity.create({
      data: { ...metadata, countryId: country.id },
    });
    const office = await db.masterBankBranch.create({
      data: { ...metadata, bankId: bank.id, cityId: city.id },
    });
    const type =
      treasuryBookId &&
      (await db.accountingConfiguration.create({
        data: {
          bookId: treasuryBookId,
          kind: 'bank-account-types',
          code: randomUUID(),
          title: 'Synthetic account',
          attributes: {},
        },
      }));
    return db.financeSettlementAccount.create({
      data: {
        branchId: branch,
        kind: 'BANK',
        ...(type
          ? {
              treasuryBookId,
              bankAccountTypeId: type.id,
              bankBranchId: office.id,
            }
          : {}),
        bankId: bank.id,
        title: 'Synthetic ' + bank.id,
        currencyCode: 'IRR',
        createdByUserId: user,
      },
    });
  }
  async function setup(destinationAccountId: string | null = null) {
    const number = 'G-' + randomUUID().slice(0, 12);
    const contract = await db.salesContract.create({
      data: {
        contractNumber: number,
        legalEntityId: company,
        branchId: branch,
        ownerUserId: user,
        customerId: customer,
        payerCustomerId: customer,
        customerNameSnapshot: 'Synthetic Customer',
        tripType: 'ONE_WAY',
        originId: branch,
        destinationId: customer,
        departureDate: new Date(),
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        createIdempotencyKey: randomUUID(),
        createRequestFingerprint: 'a'.repeat(64),
        priceComponents: {
          create: {
            type: 'BASE',
            title: 'synthetic',
            amount: 100000,
            currencyCode: 'IRR',
          },
        },
      },
    });
    const receipt = await db.websiteContractPayment.create({
      data: {
        branchId: branch,
        attempt: randomBytes(20).toString('hex'),
        amountRial: 30000,
        customerName: 'Synthetic Third Party',
        contractNumber: 'declared-' + number,
        bankReference: randomUUID(),
        trackingNumber: randomUUID(),
        terminalId: '100',
        verifiedAt: new Date(),
        destinationAccountId,
      },
    });
    const input = {
      operationId: randomUUID(),
      contractId: contract.id,
      customerId: customer,
      version: contract.version,
      bookId: book,
      currency: 'IRR',
      amount: '20000',
      expectedFree: '30000',
      evidenceReviewed: true,
      reason: 'Synthetic third-party evidence reviewed',
    };
    return {
      contract,
      receipt,
      input,
      allocate: (p: unknown = input) =>
        run(() => service.allocate(actor, receipt.id, p)),
    };
  }
  it('keeps the original and declared numbers distinct, books no money on review, and applies the same partial allocation once', async () => {
    const f = await setup();
    expect(
      (await run(() => service.list(actor, f.receipt.bankReference, 1, false)))
        .data[0],
    ).toMatchObject({ status: 'PENDING', free: '30000', bankSettled: '0' });
    const targets = await run(() =>
      service.targets(actor, f.receipt.id, f.contract.contractNumber),
    );
    expect(targets[0]).toMatchObject({
      customerId: customer,
      outstanding: '100000',
    });
    await run(() => service.sync(actor, f.receipt.id));
    const first = await f.allocate();
    expect(await f.allocate()).toEqual(first);
    await expect(f.allocate({ ...f.input, amount: '1' })).rejects.toThrow();
    const [row] = (
      await run(() => service.list(actor, f.receipt.bankReference, 1, false))
    ).data;
    expect(row).toMatchObject({
      status: 'PARTIAL',
      free: '10000',
      bankSettled: '0',
      declared: f.receipt.contractNumber,
    });
    expect(row!.allocations[0]).toMatchObject({
      number: f.contract.contractNumber,
      amount: '20000',
    });
    expect(
      (
        await db.$transaction((tx) =>
          salesSettlementBalances(tx, f.contract.id),
        )
      )[0]?.outstanding,
    ).toBe('80000');
    expect(
      await db.salesContractPaymentEntry.count({
        where: { contractId: f.contract.id },
      }),
    ).toBe(0);
    const effects = await db.accountingPostingEffect.findMany({
      where: {
        OR: [{ guestReceiptId: f.receipt.id }, { guestAllocationId: first.id }],
      },
    });
    expect(effects.map((e) => e.kind).sort()).toEqual(
      [guestRecognition, guestReclassification].sort(),
    );
    const ledger = await db.accountingBook.findUniqueOrThrow({
      where: { id: book },
    });
    await expect(
      db.$transaction((tx) => proposedLines(tx, ledger, effects[0]!)),
    ).rejects.toThrow(/قاعده مصوب/);
    expect(
      await db.accountingPostingLine.count({
        where: { effectId: { in: effects.map((e) => e.id) } },
      }),
    ).toBe(0);
  });
  it('serializes competing approvals with different keys and rejects stale free balances', async () => {
    const f = await setup();
    const other = await setup();
    const decisions = await Promise.allSettled([
      f.allocate(),
      f.allocate({
        ...f.input,
        operationId: randomUUID(),
        contractId: other.contract.id,
        version: other.contract.version,
      }),
    ]);
    expect(decisions.filter((d) => d.status === 'fulfilled')).toHaveLength(1);
    expect(
      await db.salesReceiptAllocation.count({
        where: { websiteReceiptId: f.receipt.id },
      }),
    ).toBe(1);
  });
  it('rejects wrong book, currency, customer, excess amount, missing evidence and cross-company access', async () => {
    const f = await setup();
    for (const delta of [
      { bookId: randomUUID() },
      { currency: 'USD' },
      { customerId: randomUUID() },
      { amount: '30001' },
      { evidenceReviewed: false },
      { version: -1 },
      { documentVersionId: randomUUID(), documentId: randomUUID() },
    ])
      await expect(f.allocate({ ...f.input, ...delta })).rejects.toThrow();
    await expect(
      run(() =>
        service.allocate(
          { ...actor, permissions: ['finance.read'] },
          f.receipt.id,
          f.input,
        ),
      ),
    ).rejects.toThrow();
    await expect(
      run(() =>
        service.list({ ...actor, branchIds: [randomUUID()] }, '', 1, false),
      ),
    ).rejects.toThrow();
    await expect(
      storage.run({ ...context, companySelection: 'JAHAN_BASTAN' }, () =>
        service.list(actor, '', 1, false),
      ),
    ).rejects.toThrow();
    expect(
      await db.salesReceiptAllocation.count({
        where: { websiteReceiptId: f.receipt.id },
      }),
    ).toBe(0);
  });
  it('preserves an authenticated order receipt and bars duplicate use of its gateway identity', async () => {
    const f = await setup();
    const account = await bankAccount();
    await db.salesContractPaymentEntry.create({
      data: {
        contractId: f.contract.id,
        amount: 30000,
        currencyCode: 'IRR',
        method: 'ONLINE_GATEWAY',
        status: 'FINANCE_CONFIRMED',
        dueAt: new Date(),
        financeConfirmedAt: new Date(),
        financeReceiptAccountId: account.id,
        paymentReference: f.receipt.trackingNumber,
        financePaymentReference: gatewayBankIdentity(
          f.receipt.terminalId,
          f.receipt.bankReference,
        ),
        createdByUserId: user,
        idempotencyKey: randomUUID(),
        requestFingerprint: 'c'.repeat(64),
      },
    });
    expect(
      (await run(() => service.list(actor, f.receipt.bankReference, 1, false)))
        .data[0],
    ).toMatchObject({ status: 'NATIVE', free: '0' });
    await expect(f.allocate()).rejects.toThrow();
    await run(() => service.sync(actor, f.receipt.id));
    expect(
      await db.accountingPostingEffect.count({
        where: { guestReceiptId: f.receipt.id },
      }),
    ).toBe(0);
  });
  it('settles only the selected book on a shared branch before independent guest allocation', async () => {
    const bank = await bankAccount(),
      f = await setup(bank.id),
      id = randomUUID();
    const gateway = new GatewayBankSettlementService({ client: db } as never);
    const other = await db.legalEntity.create({
      data: {
        code: 'T' + randomUUID().slice(0, 8),
        persianName: 'Other test company',
      },
    });
    const sibling = await db.accountingBook.create({
      data: {
        legalEntityId: other.id,
        branchId: branch,
        code: 'S' + randomUUID().slice(0, 8),
        title: 'Other book',
        baseCurrency: 'IRR',
      },
    });
    const unassigned = await setup();
    for (const foreign of [
      await bankAccount(null),
      await bankAccount(sibling.id),
    ]) {
      await expect(
        run(() => gateway.choices(foreign.id, '', actor)),
      ).rejects.toThrow();
    }
    expect(
      await run(() => gateway.choices(bank.id, f.receipt.bankReference, actor)),
    ).toMatchObject([{ websiteReceiptId: f.receipt.id }]);
    expect(
      await run(() =>
        gateway.choices(bank.id, unassigned.receipt.bankReference, actor),
      ),
    ).toEqual([]);
    const reader: AuthenticatedActor = {
      ...actor,
      permissions: ['finance.read'],
    };
    await expect(
      run(() => gateway.choices(bank.id, '', reader)),
    ).rejects.toThrow();
    await expect(
      run(() => gateway.list({ ...actor, branchIds: [] })),
    ).rejects.toThrow();
    await expect(
      storage.run({ ...context, isAggregate: true }, () => gateway.list(actor)),
    ).rejects.toThrow();
    await expect(
      storage.run(
        { ...context, company: { ...context.company!, id: other.id } },
        () => gateway.list(actor),
      ),
    ).rejects.toThrow();
    const documentType = await db.documentType.create({
      data: {
        code: randomUUID(),
        name: 'Synthetic proof',
        domain: 'FINANCE',
        allowedMimeTypes: ['application/pdf'],
      },
    });
    const doc = await db.document.create({
      data: {
        title: 'Synthetic bank statement',
        documentTypeId: documentType.id,
        branchId: branch,
        ownerUserId: user,
        sourceModule: 'FINANCE',
        sourceEntityType: 'gateway_bank_settlement',
        sourceEntityId: id,
        createdByUserId: user,
        updatedByUserId: user,
      },
    });
    const version = await db.documentVersion.create({
      data: {
        documentId: doc.id,
        versionNumber: 1,
        storageObjectKey: randomUUID(),
        originalFileName: 'statement.pdf',
        safeDownloadName: 'statement.pdf',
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
    await run(() =>
      gateway.register(
        {
          operationId: id,
          accountId: bank.id,
          reference: randomUUID(),
          occurredAt: new Date().toISOString(),
          amount: '30000',
          fee: '0',
          currencyCode: 'IRR',
          reason: 'Synthetic matched statement',
          documentId: doc.id,
          documentVersionId: version.id,
          allocations: [{ websiteReceiptId: f.receipt.id, amount: '30000' }],
        },
        actor,
      ),
    );
    expect(await run(() => gateway.list(reader))).toMatchObject([
      { id, status: 'NEW' },
    ]);
    const decision = {
      operationId: randomUUID(),
      action: 'APPROVE' as const,
      expectedVersion: 1,
      reason: 'Synthetic',
    };
    await expect(
      run(() => gateway.decide(id, decision, reader)),
    ).rejects.toThrow();
    await run(() =>
      gateway.decide(
        id,
        {
          operationId: randomUUID(),
          action: 'APPROVE',
          expectedVersion: 1,
          reason: 'Synthetic bank confirmation',
        },
        actor,
      ),
    );
    expect(await run(() => gateway.list(reader))).toMatchObject([
      { id, status: 'APPROVED' },
    ]);
    const view = async () =>
      (await run(() => service.list(actor, f.receipt.bankReference, 1, false)))
        .data[0];
    expect(await view()).toMatchObject({
      bankSettled: '30000',
      free: '30000',
      status: 'PENDING',
    });
    await f.allocate();
    expect(await view()).toMatchObject({
      bankSettled: '30000',
      free: '10000',
      status: 'PARTIAL',
    });
    const report = await db.$transaction((tx) =>
      contractLedgerActivity(
        tx,
        { id: book, branchId: branch },
        f.contract.id,
        context.period!,
      ),
    );
    expect(report.allocations).toHaveLength(1);
    expect(report.allocations[0]).toMatchObject({
      receipt: '30000',
      amount: '20000',
      free: '10000',
      settled: '30000',
    });
    expect(report.settlements).toHaveLength(0);
    expect(
      await db.financeGatewaySettlementAllocation.count({
        where: { websiteReceiptId: f.receipt.id },
      }),
    ).toBe(1);
  });
  it('posts the approved gateway clearing and customer reclassification to the real ledger without duplicating money', async () => {
    const bank = await bankAccount(),
      f = await setup(bank.id);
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
    );
    const command = async (
      action: string,
      payload: Record<string, unknown>,
      expectedVersion?: number,
    ) =>
      (await ledger.command(
        book,
        action,
        { key: randomUUID(), payload, expectedVersion },
        ledgerActor,
      )) as Record<string, unknown>;
    async function configuration(kind: string, code: string, attributes = {}) {
      return db.accountingConfiguration.upsert({
        where: { bookId_kind_code: { bookId: book, kind, code } },
        update: {},
        create: { bookId: book, kind, code, title: code, attributes },
      });
    }
    const voucher = await configuration('voucher-types', 'GV'),
      detailType = await configuration('detail-types', 'GT');
    await configuration('approval-policies', 'GA', {
      currency: 'IRR',
      minAmount: '0',
      maxAmount: '',
      permission: 'finance.journal.approve',
      allowSelfApproval: true,
    });
    async function account(
      code: string,
      level: string,
      parentId: string | null,
      attributes = {},
    ) {
      return db.accountingAccount.upsert({
        where: { bookId_code: { bookId: book, code } },
        update: {},
        create: {
          bookId: book,
          code,
          level,
          parentId,
          nature: 'DEBIT',
          title: code,
          attributes,
        },
      });
    }
    const group = await account('1', 'GROUP', null),
      general = await account('11', 'GENERAL', group.id);
    const clearing = await account('1110', 'SUBSIDIARY', general.id),
      suspense = await account('1111', 'SUBSIDIARY', general.id);
    const customerAccount = await account('1112', 'SUBSIDIARY', general.id, {
      detailLevels: ['4'],
      detail4Required: true,
      detail4TypeIds: [detailType.id],
    });
    const count = await db.accountingDetail.count({ where: { bookId: book } });
    const detail = await db.accountingDetail.create({
      data: {
        bookId: book,
        typeId: detailType.id,
        customerId: customer,
        code: String(count + 1).padStart(8, '0'),
        title: 'Synthetic matched customer',
        attributes: {},
      },
    });
    for (const [kind, debit, credit] of [
      [guestRecognition, clearing.id, suspense.id],
      [guestReclassification, suspense.id, customerAccount.id],
    ] as const) {
      await command(
        'daily-rule',
        {
          code: kind + bank.id.slice(0, 8),
          kind,
          currency: 'IRR',
          effectiveFrom: '2020-01-01T00:00:00Z',
          definition: {
            typeId: voucher.id,
            criteria: { accountId: bank.id },
            lines: [
              { side: 'debit', accountId: debit, component: 'amount' },
              {
                side: 'credit',
                accountId: credit,
                component: 'amount',
                details:
                  kind === guestReclassification
                    ? { detail4Id: '@customer' }
                    : {},
              },
            ],
          },
        },
        0,
      );
    }
    async function post(id: string) {
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        for (let i = 0; i < 32; i++) {
          const effect = await db.accountingPostingEffect.findUniqueOrThrow({
            where: { id },
          });
          vi.setSystemTime(
            new Date((effect.nextDueAt ?? effect.dueAt).getTime() + 1000),
          );
          const batch = {
            date: effect.nextDate ?? effect.targetDate,
            category: 'FUNDS',
          };
          const draft = await command('daily-run', batch);
          if (draft.state === 'DEFERRED') continue;
          if (draft.journalVersion)
            await command(
              'daily-finalize',
              batch,
              Number(draft.journalVersion),
            );
          const finished = await db.accountingPostingEffect.findUniqueOrThrow({
            where: { id },
            include: { lines: { include: { line: true } } },
          });
          expect(finished.state, finished.error ?? JSON.stringify(draft)).toBe(
            'POSTED',
          );
          return finished.lines.map((l) => l.line);
        }
        throw Error('A free synthetic posting day was not reached');
      } finally {
        vi.useRealTimers();
      }
    }
    await run(() => service.sync(actor, f.receipt.id));
    const recognition = await db.accountingPostingEffect.findUniqueOrThrow({
      where: { guestReceiptId: f.receipt.id },
    });
    const first = await post(recognition.id);
    expect(
      first.map((l) => [l.accountId, l.debit.toString(), l.credit.toString()]),
    ).toEqual(
      expect.arrayContaining([
        [clearing.id, '30000', '0'],
        [suspense.id, '0', '30000'],
      ]),
    );
    const allocated = await f.allocate();
    const effect = await db.accountingPostingEffect.findUniqueOrThrow({
      where: { guestAllocationId: allocated.id },
    });
    const second = await post(effect.id);
    const period = context.period!;
    const report = await db.$transaction((tx) =>
      contractLedgerActivity(
        tx,
        { id: book, branchId: branch },
        f.contract.id,
        period,
      ),
    );
    expect(
      report.effects.flatMap((e) => e.lines.map((l) => l.line.id)).sort(),
    ).toEqual(second.map((l) => l.id).sort());
    const browse = (extra: Record<string, string>) =>
      db.$transaction((tx) =>
        readAccountBrowser(
          tx,
          book,
          period.id,
          period.startDate,
          period.endDate,
          { axis: 'SUBSIDIARY', ...extra },
          f.contract.id,
        ),
      );
    expect((await browse({})).rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: customerAccount.id,
          opening: '0',
          balance: '-20000',
        }),
      ]),
    );
    expect(
      (await browse({ selectedKey: customerAccount.id })).lines.map(
        (l) => l.id,
      ),
    ).toEqual(
      second.filter((l) => l.accountId === customerAccount.id).map((l) => l.id),
    );
    expect(
      second.map((l) => [
        l.accountId,
        l.debit.toString(),
        l.credit.toString(),
        l.detail4Id,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [suspense.id, '20000', '0', null],
        [customerAccount.id, '0', '20000', detail.id],
      ]),
    );
    await f.allocate();
    expect(
      await db.accountingPostingLine.count({
        where: { effectId: { in: [recognition.id, effect.id] } },
      }),
    ).toBe(4);
  }, 60000);
});
