import { ContractCompanyScope } from '../src/sales/contract-company-scope.public';
import { SalesFinanceReview } from '../src/sales/finance-sale-review.public';
import { captureEventPosting } from '../src/finance/accounting/daily-posting-source';
import { readAccountBrowser } from '../src/finance/accounting/accounting-account-browser';
import { FinancePayrollService } from '../src/finance/operations/finance-payroll.service';
import {
  customerPurchaseSettlement,
  assertCustomerPurchaseCoverage,
} from '../src/sales/customer-purchase-settlement.public';
import { reservedCustomerRefunds } from '../src/finance/operations/receipt-refund-reservations.public';
import { FinanceReceiptAllocationService } from '../src/finance/operations/receipt-allocation.service';
import { MasterProcurementDirectory } from '../src/master-data/master-procurement-directory';
import { readFinanceHistory } from '../src/finance/finance-history';
import { SalesRepository } from '../src/sales/sales.repository';
import { presentSalesContract } from '../src/sales/sales.service';
import { randomUUID } from 'node:crypto';
import {
  beforeAll,
  afterAll,
  describe,
  it,
  expect,
  onTestFinished,
  vi,
} from 'vitest';
import { FinanceFiscalStorage } from '../src/finance/fiscal-context/finance-fiscal-storage';
import {
  createDatabaseClient,
  type DatabaseClient,
  type Prisma,
} from '@nora/database';
import {
  ACCOUNTING_PERMISSIONS,
  type AuthenticatedActor,
} from '@nora/contracts';
import { AccountingService } from '../src/finance/accounting/accounting.service';
import { MasterDataService } from '../src/master-data/master-data.service';
import { MasterDataRepository } from '../src/master-data/master-data.repository';
import {
  recordFinancialEvent,
  type FinancialEventV1,
} from '../src/finance/accounting/financial-event.public';
import { FinancialEventDispatcher } from '../src/finance/accounting/financial-event-dispatcher';
const url =
  process.env.ACCOUNTING_TEST_DATABASE_URL ??
  (process.env.NORA_RUN_FINANCIAL_EVENT_POSTGRES_TESTS === '1'
    ? process.env.DATABASE_URL
    : undefined);
describe.skipIf(!url)(
  'confirmed financial events on isolated PostgreSQL',
  () => {
    let db: DatabaseClient,
      service: AccountingService,
      bookId: string,
      testPeriodId: string,
      typeId: string,
      debitId: string,
      creditId: string;
    const issuerId = randomUUID();
    const branchId = randomUUID(),
      makerId = randomUUID(),
      checkerId = randomUUID();
    const maker: AuthenticatedActor = {
      userId: makerId,
      sessionId: randomUUID(),
      branchIds: [branchId],
      permissions: [
        'finance.read',
        'finance.account.manage',
        'finance.request.manage',
        'finance.payment.create',
        'finance.receipt.approve',
        ...ACCOUNTING_PERMISSIONS,
      ],
    };
    const command = async <T = Record<string, unknown>>(
      action: string,
      payload: Record<string, unknown>,
      expectedVersion?: number,
      actor = maker,
      key: string = randomUUID(),
    ) =>
      JSON.parse(
        JSON.stringify(
          await service.command(
            bookId,
            action,
            {
              key,
              payload,
              ...(expectedVersion !== undefined ? { expectedVersion } : {}),
            },
            actor,
          ),
        ),
      ) as T;
    // Cover the fixed 2026 examples and live approval timestamps, including next-day posting.
    const fixtureEnd = new Date(
      Math.max(Date.UTC(2026, 11, 31), Date.now() + 7 * 86400000),
    )
      .toISOString()
      .slice(0, 10);
    beforeAll(async () => {
      const target = new URL(url!);
      if (
        target.hostname !== '127.0.0.1' ||
        !(
          (target.port === '55437' &&
            ['/accounting_test', '/accounting_clean'].includes(
              target.pathname,
            )) ||
          (target.port === '55494' &&
            target.pathname === '/accounting_design_qa') ||
          (process.env.CI === 'true' &&
            process.env.NORA_RUN_FINANCIAL_EVENT_POSTGRES_TESTS === '1' &&
            target.port === '5432' &&
            target.pathname === '/nora_ci' &&
            target.username === 'nora_ci')
        )
      )
        throw new Error('Dedicated accounting test container required.');
      db = createDatabaseClient(url);
      await db.branch.create({
        data: {
          id: branchId,
          code: branchId,
          name: 'Synthetic accounting branch',
        },
      });
      for (const id of [makerId, checkerId])
        await db.user.create({
          data: {
            id,
            username: id,
            displayName: 'Synthetic accountant',
            passwordHash: 'not-a-login-credential',
          },
        });
      service = new AccountingService(
        { client: db } as never,
        {
          branches: async (ids: string[]) =>
            ids.includes(branchId)
              ? [{ id: branchId, name: 'Synthetic', code: 'A' }]
              : [],
          displayNames: async (ids: string[]) =>
            ids.map((id) => ({ id, displayName: 'Synthetic accountant' })),
        } as never,
        undefined,
        new MasterDataService(
          new MasterDataRepository({ client: db } as never),
        ),
        undefined,
        undefined,
        undefined,
        undefined,
        {
          detail: async (id: string, actor: AuthenticatedActor) =>
            db.document.findFirstOrThrow({
              where: {
                id,
                branchId: { in: actor.branchIds },
                ownerUserId: actor.userId,
              },
            }),
        } as never,
      );
      bookId = (
        await service.createBook(
          {
            id: randomUUID(),
            branchId,
            code: '01',
            title: 'Synthetic book',
            baseCurrency: 'IRR',
            approvalPolicy: 'DUAL_CONTROL',
          },
          maker,
        )
      ).id;
      await db.legalEntity.create({
        data: {
          id: issuerId,
          code: randomUUID(),
          persianName: 'Synthetic issuer',
        },
      });
      await db.accountingBook.update({
        where: { id: bookId },
        data: { legalEntityId: issuerId },
      });
      const year = await command('save-configuration', {
        kind: 'fiscal-years',
        code: '2026',
        title: 'Fiscal 2026',
      });
      testPeriodId = String(
        (
          await command('save-period', {
            fiscalYearId: year.id,
            startDate: '2026-01-01',
            endDate: fixtureEnd,
          })
        ).id,
      );
      await db.accountingPeriod.update({
        where: { id: testPeriodId },
        data: { isDefault: true },
      });
      typeId = String(
        (
          await command('save-configuration', {
            kind: 'voucher-types',
            code: '01',
            title: 'Manual journal',
          })
        ).id,
      );
      const group = await command('save-account', {
        code: '1',
        title: 'Assets',
        level: 'GROUP',
        nature: 'DEBIT',
      });
      const general = await command('save-account', {
        code: '11',
        title: 'Cash',
        level: 'GENERAL',
        nature: 'DEBIT',
        parentId: group.id,
      });
      debitId = String(
        (
          await command('save-account', {
            code: '1101',
            title: 'Bank cash',
            level: 'SUBSIDIARY',
            nature: 'DEBIT',
            parentId: general.id,
          })
        ).id,
      );
      creditId = String(
        (
          await command('save-account', {
            code: '1102',
            title: 'Clearing',
            level: 'SUBSIDIARY',
            nature: 'CREDIT',
            parentId: general.id,
          })
        ).id,
      );
    }, 120000);
    afterAll(async () => {
      await db?.$disconnect();
    });

    const input = (
      changes: Partial<FinancialEventV1> = {},
    ): FinancialEventV1 => ({
      source: 'SALES',
      recordId: randomUUID(),
      requestId: randomUUID(),
      kind: 'CUSTOMER_RECEIPT',
      branchId,
      actorId: makerId,
      occurredAt: new Date('2026-10-18T08:00:00Z'),
      amount: '123400',
      currency: 'IRR',
      partyId: randomUUID(),
      ...changes,
    });
    // Fixtures must have the same contract -> issuer and payment -> contract
    // references that the production company routing guard requires.
    async function receiptOwner(
      tx: Prisma.TransactionClient,
      body: FinancialEventV1,
      legalEntityId: string,
    ) {
      const customerId = body.partyId ?? makerId;
      await tx.salesContract.createMany({
        skipDuplicates: true,
        data: [
          {
            id: body.requestId,
            contractNumber: randomUUID(),
            branchId: body.branchId,
            legalEntityId,
            ownerUserId: makerId,
            customerId,
            payerCustomerId: customerId,
            customerNameSnapshot: 'Synthetic buyer',
            status: 'CONFIRMED',
            confirmedAt: body.occurredAt,
            tripType: 'ONE_WAY',
            originId: randomUUID(),
            destinationId: randomUUID(),
            departureDate: body.occurredAt,
            createIdempotencyKey: randomUUID(),
            createRequestFingerprint: 'a'.repeat(64),
          },
        ],
      });
      await tx.salesContractPaymentEntry.createMany({
        skipDuplicates: true,
        data: [
          {
            id: body.recordId,
            contractId: body.requestId,
            amount: body.amount,
            currencyCode: body.currency,
            dueAt: body.occurredAt,
            method: 'BANK_TRANSFER',
            status: 'FINANCE_CONFIRMED',
            financeConfirmedAt: body.occurredAt,
            financeConfirmedByRef: randomUUID(),
            createdByUserId: makerId,
            idempotencyKey: randomUUID(),
            requestFingerprint: 'b'.repeat(64),
          },
        ],
      });
    }
    const capture = async (body = input()) => {
      await db.$transaction((tx) => receiptOwner(tx, body, issuerId));
      await db.$transaction((tx) => recordFinancialEvent(tx, body));
      return db.financeAccountingEvent.findUniqueOrThrow({
        where: { sourceKey: `${body.source}:${body.recordId}` },
      });
    };
    const mapping = () => ({
      typeId,
      debitAccountId: debitId,
      creditAccountId: creditId,
    });
    it('captures once under concurrent replay and rejects changed source facts', async () => {
      const body = input();
      await Promise.all([capture(body), capture(body)]);
      expect(
        await db.financeAccountingEvent.count({
          where: { sourceKey: `SALES:${body.recordId}` },
        }),
      ).toBe(1);
      await expect(capture({ ...body, amount: '123401' })).rejects.toThrow();
      expect((await capture(body)).amount.toString()).toBe('123400');
    });
    it('rolls back business facts when durable source capture fails', async () => {
      const body = input();
      await expect(
        db.$transaction(async (tx) => {
          await tx.branch.update({
            where: { id: branchId },
            data: { name: 'must roll back' },
          });
          await recordFinancialEvent(tx, { ...body, amount: '0' });
        }),
      ).rejects.toThrow();
      expect(
        (await db.branch.findUniqueOrThrow({ where: { id: branchId } })).name,
      ).toBe('Synthetic accounting branch');
    });
    it('keeps two legacy receipts for the same request independently traceable across replay', async () => {
      const requestId = randomUUID();
      const partyId = randomUUID();
      const receipts = [
        input({ requestId, partyId, amount: '40000' }),
        input({ requestId, partyId, amount: '60000' }),
      ];
      const journals = new Set<string>();
      for (const receipt of receipts) {
        const event = await capture(receipt);
        const payload = { eventId: event.id, ...mapping() };
        const journal = await command('financial-event-journal', payload);
        expect((await capture(receipt)).journalId).toBe(journal.id);
        expect((await command('financial-event-journal', payload)).id).toBe(
          journal.id,
        );
        journals.add(String(journal.id));
        const rows = await db.accountingJournalLine.findMany({
          where: { journalId: String(journal.id) },
          orderBy: { position: 'asc' },
        });
        expect(
          rows.map((line) => [line.debit.toString(), line.credit.toString()]),
        ).toEqual([
          [receipt.amount, '0'],
          ['0', receipt.amount],
        ]);
      }
      expect(journals.size).toBe(2);
      expect(
        await db.financeAccountingEvent.count({ where: { requestId } }),
      ).toBe(2);
    });
    it('creates one balanced immutable source draft with local date and rejects cross-branch access', async () => {
      const event = await capture(
        input({ occurredAt: new Date('2026-10-17T21:00:00Z') }),
      );
      const first = await command('financial-event-journal', {
        eventId: event.id,
        ...mapping(),
        amount: '1',
      });
      const second = await command('financial-event-journal', {
        eventId: event.id,
        ...mapping(),
      });
      expect(first.id).toBe(second.id);
      expect(first.documentDate).toBe('2026-10-18');
      const saved = await db.accountingJournal.findUniqueOrThrow({
        where: { id: String(first.id) },
        include: { lines: true },
      });
      expect(saved.status).toBe('DRAFT');
      expect(saved.lines.map((l) => l.debit.toString())).toEqual([
        '123400',
        '0',
      ]);
      expect(saved.lines.map((l) => l.credit.toString())).toEqual([
        '0',
        '123400',
      ]);
      expect(saved.lines[0]!.attributes).toMatchObject({
        trackingNumber: event.requestId,
      });
      await expect(
        service.financialEvents(bookId, { ...maker, branchIds: [] }),
      ).rejects.toThrow();
      await expect(
        db.financeAccountingEvent.update({
          where: { id: event.id },
          data: { amount: '5' },
        }),
      ).rejects.toThrow();
      await expect(
        db.financeAccountingEvent.update({
          where: { id: event.id },
          data: { journalId: null },
        }),
      ).rejects.toThrow();
    });
    it('retains an unposted source when period, mapping or currency is invalid', async () => {
      const event = await capture(
        input({ occurredAt: new Date('2025-02-01T08:00:00Z') }),
      );
      await expect(
        command('financial-event-journal', { eventId: event.id, ...mapping() }),
      ).rejects.toThrow();
      expect(
        (
          await db.financeAccountingEvent.findUniqueOrThrow({
            where: { id: event.id },
          })
        ).journalId,
      ).toBeNull();
      const foreign = await capture(input({ currency: 'USD' }));
      await expect(
        command('financial-event-journal', {
          eventId: foreign.id,
          ...mapping(),
        }),
      ).rejects.toThrow();
      expect(
        await db.accountingJournal.count({
          where: { sourceKey: foreign.sourceKey },
        }),
      ).toBe(0);
    });
    it('settles an agency contract from actual receipts and reopens the remainder after a partial refund', async () => {
      const sales = new SalesRepository({ client: db } as never);
      const customerId = randomUUID();
      const contract = await db.salesContract.create({
        data: {
          contractNumber: randomUUID(),
          branchId,
          ownerUserId: makerId,
          customerId,
          payerCustomerId: customerId,
          customerNameSnapshot: 'Synthetic agency',
          tripType: 'ONE_WAY',
          originId: randomUUID(),
          destinationId: randomUUID(),
          departureDate: new Date('2026-11-01'),
          createIdempotencyKey: randomUUID(),
          createRequestFingerprint: 'a'.repeat(64),
          priceComponents: {
            create: {
              type: 'BASE',
              title: 'Service',
              amount: '100000',
              currencyCode: 'IRR',
            },
          },
          payments: {
            create: {
              amount: '100000',
              currencyCode: 'IRR',
              dueAt: new Date(),
              method: 'BANK_TRANSFER',
              idempotencyKey: randomUUID(),
              requestFingerprint: 'b'.repeat(64),
              createdByUserId: makerId,
            },
          },
        },
        include: { payments: true },
      });
      const account = await db.financeSettlementAccount.create({
        data: {
          branchId,
          title: randomUUID(),
          kind: 'BANK',
          currencyCode: 'IRR',
          createdByUserId: makerId,
        },
      });
      const paymentId = contract.payments[0]!.id;
      const approval = {
        contractId: contract.id,
        paymentId,
        financePaymentReference: randomUUID(),
        receiptAccountId: account.id,
        financeConfirmationId: randomUUID(),
        confirmedAt: new Date().toISOString(),
        reviewedByUserId: makerId,
      };
      expect(await sales.applyFinanceConfirmation(approval)).toBe('confirmed');
      expect(await sales.applyFinanceConfirmation(approval)).toBe('replayed');
      await db.$transaction(async (tx) => {
        const facts = await customerPurchaseSettlement(tx, contract.id, [
          branchId,
        ]);
        const holds = await reservedCustomerRefunds(
          tx,
          facts.receipts,
          branchId,
        );
        expect(() =>
          assertCustomerPurchaseCoverage(facts, holds),
        ).not.toThrow();
        expect(facts.balances).toEqual([
          { currencyCode: 'IRR', outstanding: '0' },
        ]);
        // A concurrent authorization/refund writer cannot pass the shared row lock.
        await expect(
          db.$transaction(async (contender) => {
            await contender.$executeRawUnsafe(
              "SET LOCAL lock_timeout = '100ms'",
            );
            await customerPurchaseSettlement(contender, contract.id, [
              branchId,
            ]);
          }),
        ).rejects.toThrow(/lock timeout|55P03/i);
      });
      const event = await db.financeAccountingEvent.findUniqueOrThrow({
        where: { sourceKey: `SALES:${paymentId}` },
      });
      expect(event.requestId).toBe(contract.id);
      expect(event.partyId).toBe(customerId);
      expect((await sales.findById(contract.id))!.settlementStatus).toBe(
        'SETTLED',
      );
      await db.financeCustomerDocumentDeliveryRevision.create({
        data: {
          contractId: contract.id,
          branchId,
          version: 1,
          approved: true,
          basis: 'FULL_SETTLEMENT',
          reason: 'تأیید تسویه قرارداد آزمایشی',
          actorUserId: makerId,
        },
      });
      const paymentMethod = await db.masterPaymentMethod.create({
        data: {
          code: randomUUID().slice(0, 32).toUpperCase(),
          name: 'Synthetic manual transfer',
          direction: 'PAYMENT',
          channel: 'BANK_TRANSFER',
          createdByUserId: makerId,
          updatedByUserId: makerId,
        },
      });
      const requestId = randomUUID(),
        operationId = randomUUID();
      await db.$transaction(async (tx) => {
        await tx.financeOperationalRequest.create({
          data: {
            id: requestId,
            branchId,
            requesterId: makerId,
            kind: 'REFUND',
            title: 'Synthetic refund',
            party: 'Synthetic',
            description: '',
            reference: '',
            amount: '25000',
            currencyCode: 'IRR',
            dueAt: new Date(),
            status: 'PAID',
            createFingerprint: 'c'.repeat(64),
            refundReceiptId: paymentId,
          },
        });
        await tx.financeOperationalRevision.create({
          data: {
            id: operationId,
            requestId,
            actorId: makerId,
            version: 1,
            action: 'PAY',
            toStatus: 'PAID',
            reason: '',
            fingerprint: 'd'.repeat(64),
            snapshot: {},
            paidAmount: '25000',
            cumulativePaid: '25000',
            remainingAmount: '0',
            accountId: account.id,
            methodId: paymentMethod.id,
            transferAt: new Date(),
          },
        });
        await sales.applyFinanceRefund(tx, {
          paymentId,
          operationId,
          actorId: makerId,
          amount: '25000',
          currency: 'IRR',
          branchId,
        });
      });
      await db.$transaction((tx) =>
        sales.applyFinanceRefund(tx, {
          paymentId,
          operationId,
          actorId: makerId,
          amount: '25000',
          currency: 'IRR',
          branchId,
        }),
      );
      const row = (await sales.findById(contract.id))!;
      expect(row.settlementStatus).toBe('PARTIALLY_SETTLED');
      await db.$transaction(async (tx) => {
        const facts = await customerPurchaseSettlement(tx, contract.id, [
          branchId,
        ]);
        const holds = await reservedCustomerRefunds(
          tx,
          facts.receipts,
          branchId,
        );
        expect(holds.get('IRR')).toBe('0');
        expect(() => assertCustomerPurchaseCoverage(facts, holds)).toThrow(
          'تسویه کامل',
        );
      });
      expect(
        await db.financeCustomerDocumentDeliveryRevision.findFirst({
          where: { contractId: contract.id },
          orderBy: { version: 'desc' },
        }),
      ).toMatchObject({ approved: false, version: 2 });
      expect(presentSalesContract(row).balances[0]).toMatchObject({
        confirmedPaid: '75000',
        outstanding: '25000',
      });
      expect(await db.salesPaymentRefund.count({ where: { paymentId } })).toBe(
        1,
      );
      expect(
        (await sales.financeCustomerDocumentDeliveryFacts(contract.id, [
          branchId,
        ]))!.settlementStatus,
      ).toBe('PARTIALLY_SETTLED');
      const overdue = await db.salesContractPaymentEntry.create({
        data: {
          contractId: contract.id,
          amount: '25000',
          currencyCode: 'IRR',
          dueAt: new Date(Date.now() - 86400000),
          method: 'BANK_TRANSFER',
          status: 'SCHEDULED',
          idempotencyKey: randomUUID(),
          requestFingerprint: 'f'.repeat(64),
          createdByUserId: makerId,
        },
      });
      expect(
        (await sales.pendingFinancePayments([branchId])).some(
          (p) => p.id === overdue.id,
        ),
      ).toBe(true);
      expect(
        await sales.applyFinanceConfirmation({
          ...approval,
          paymentId: overdue.id,
          financeConfirmationId: randomUUID(),
        }),
      ).toBe('confirmed');
      expect((await sales.findById(contract.id))!.settlementStatus).toBe(
        'SETTLED',
      );
      const future = await db.salesContractPaymentEntry.create({
        data: {
          contractId: contract.id,
          amount: '1',
          currencyCode: 'IRR',
          dueAt: new Date(Date.now() + 86400000),
          method: 'BANK_TRANSFER',
          status: 'SCHEDULED',
          idempotencyKey: randomUUID(),
          requestFingerprint: 'e'.repeat(64),
          createdByUserId: makerId,
        },
      });
      expect(
        (await sales.pendingFinancePayments([branchId])).some(
          (p) => p.id === future.id,
        ),
      ).toBe(false);
      await expect(
        sales.applyFinanceConfirmation({
          ...approval,
          paymentId: future.id,
          financeConfirmationId: randomUUID(),
        }),
      ).rejects.toThrow('وضعیت بررسی مالی');
      expect(
        await db.financeAccountingEvent.count({
          where: { sourceKey: `SALES:${future.id}` },
        }),
      ).toBe(0);

      const dueAt = new Date('2001-01-01T00:00:00Z');
      const ids = Array.from({ length: 201 }, () => randomUUID()).sort();
      try {
        await db.salesContractPaymentEntry.createMany({
          data: ids.map((id) => ({
            id,
            contractId: contract.id,
            amount: '1',
            currencyCode: 'IRR',
            dueAt,
            createdAt: dueAt,
            method: 'BANK_TRANSFER',
            status: 'SCHEDULED',
            idempotencyKey: id,
            requestFingerprint: 'a'.repeat(64),
            createdByUserId: makerId,
          })),
        });
        const receipts = await sales.pendingFinancePayments([branchId], false, {
          id: contract.id,
        });
        expect(receipts.map((receipt) => receipt.id)).toEqual(ids);
      } finally {
        await db.salesContractPaymentEntry.deleteMany({
          where: { id: { in: ids } },
        });
      }
    }, 30000);
    it.each(['COMMISSION', 'ADJUSTMENT', 'CHECK'])(
      'requires independent approval and preserves the existing %s form workflow',
      async (kind) => {
        const finance = new FinancePayrollService(
          { client: db } as never,
          {} as never,
          undefined,
          undefined,
          { assertCurrency: async () => {} } as never,
        );
        const input = {
          operationId: randomUUID(),
          branchId,
          kind,
          title: 'Synthetic request',
          party: 'Synthetic payee',
          amount: '25.125',
          currencyCode: 'IRR',
          dueAt: '2026-10-26',
          reference: randomUUID(),
        };
        if (kind === 'CHECK') {
          await expect(
            finance.createManual({ ...input, reference: ' ' }, maker),
          ).rejects.toThrow('شماره چک');
          expect(
            await db.financeOperationalRequest.count({
              where: { id: input.operationId },
            }),
          ).toBe(0);
        }
        const { requestId } = await finance.createManual(input, maker);
        await finance.action(
          requestId,
          { operationId: randomUUID(), expectedVersion: 1, action: 'REVIEW' },
          maker,
        );
        const approve = {
          operationId: randomUUID(),
          expectedVersion: 2,
          action: 'APPROVE',
        };
        await expect(finance.action(requestId, approve, maker)).rejects.toThrow(
          'شخص دیگری',
        );
        expect(await finance.detail(requestId, maker)).toMatchObject({
          status: 'UNDER_REVIEW',
          version: 2,
        });
        expect(
          await db.financeAccountingEvent.count({ where: { requestId } }),
        ).toBe(0);
        const checker = { ...maker, userId: checkerId };
        await expect(
          finance.action(requestId, approve, checker),
        ).resolves.toMatchObject({ status: 'APPROVED', version: 3 });
        await expect(
          finance.action(requestId, approve, checker),
        ).resolves.toMatchObject({ status: 'APPROVED', version: 3 });
        expect(
          await db.financeOperationalRevision.count({
            where: { requestId, action: 'APPROVE' },
          }),
        ).toBe(1);
      },
      30000,
    );
    it.each(['IRR', 'USD'])(
      'records the full manual %s petty-cash cycle without treating funding as expense',
      async (currencyCode) => {
        const checker: AuthenticatedActor = { ...maker, userId: checkerId };
        const directory = new MasterProcurementDirectory({
          client: db,
        } as never);
        const documents = {
          detail: async (id: string) => {
            const doc = await db.document.findUniqueOrThrow({
              where: { id },
              include: { currentVersion: true },
            });
            return { data: { ...doc, currentVersion: doc.currentVersion! } };
          },
        };
        const finance = new FinancePayrollService(
          { client: db } as never,
          {} as never,
          undefined,
          documents as never,
          {
            assertCurrency: async () => {},
            activeOutgoingPaymentMethod:
              directory.activeOutgoingPaymentMethod.bind(directory),
            activeIncomingPaymentMethod:
              directory.activeIncomingPaymentMethod.bind(directory),
          } as never,
        );
        const method = await db.masterPaymentMethod.create({
          data: {
            code: randomUUID().slice(0, 32).toUpperCase(),
            name: 'Manual cash',
            channel: 'CASH',
            direction: 'BOTH',
            createdByUserId: makerId,
            updatedByUserId: makerId,
          },
        });
        const account = await db.financeSettlementAccount.create({
          data: {
            branchId,
            title: randomUUID(),
            kind: 'CASH',
            currencyCode,
            createdByUserId: makerId,
          },
        });
        const docType = await db.documentType.create({
          data: {
            code: randomUUID(),
            name: 'Synthetic expense proof',
            domain: 'FINANCE',
            allowedMimeTypes: ['application/pdf'],
          },
        });
        const proof = async () => {
          const doc = await db.document.create({
            data: {
              title: 'Synthetic receipt',
              documentTypeId: docType.id,
              branchId,
              ownerUserId: makerId,
              sourceModule: 'FINANCE',
              createdByUserId: makerId,
              updatedByUserId: makerId,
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
              sha256: 'a'.repeat(64),
              scanStatus: 'CLEAN',
              versionNote: 'Synthetic only',
              createdByUserId: makerId,
            },
          });
          await db.document.update({
            where: { id: doc.id },
            data: { currentVersionId: version.id, currentVersionNumber: 1 },
          });
          return doc.id;
        };
        const create = async (
          kind: string,
          amount: string,
          fundId?: string,
          documentId?: string,
        ) =>
          (
            await finance.createManual(
              {
                operationId: randomUUID(),
                branchId,
                kind,
                title: kind,
                party: 'Synthetic custodian',
                description: 'Synthetic isolated expense',
                reference: randomUUID(),
                amount,
                currencyCode,
                dueAt: '2026-10-18',
                ...(fundId ? { pettyFundId: fundId } : {}),
                ...(documentId ? { documentId } : {}),
              },
              maker,
            )
          ).requestId;
        const act = async (
          id: string,
          action: string,
          body: Record<string, unknown> = {},
          actor = checker,
        ) =>
          finance.action(
            id,
            {
              operationId: randomUUID(),
              expectedVersion: (await finance.detail(id, maker)).version,
              action,
              reason: 'Synthetic proof review',
              ...body,
            },
            actor,
          );
        const approve = async (id: string) => {
          await act(id, 'REVIEW');
          return act(id, 'APPROVE');
        };
        const pay = (amount: string) => ({
          paidAmount: amount,
          accountId: account.id,
          methodId: method.id,
          transferAt: new Date().toISOString(),
          paymentReference: randomUUID(),
        });
        const fund = await create('PETTY_CASH_ADVANCE', '1000');
        await act(fund, 'REVIEW');
        await expect(act(fund, 'APPROVE', {}, maker)).rejects.toThrow();
        await act(fund, 'APPROVE');
        await act(fund, 'PAY', pay('1000'));
        const firstProof = await proof();
        const expense = await create(
          'PETTY_CASH_EXPENSE',
          '600',
          fund,
          firstProof,
        );
        await approve(expense);
        expect(
          (await finance.detail(fund, maker)).pettyBalance?.available,
        ).toBe('400');
        await expect(
          create('PETTY_CASH_EXPENSE', '600', fund, firstProof),
        ).rejects.toThrow();
        await expect(act(expense, 'PAY', pay('600'))).rejects.toThrow();
        const overspend = await create(
          'PETTY_CASH_EXPENSE',
          '700',
          fund,
          await proof(),
        );
        await act(overspend, 'REVIEW');
        await expect(act(overspend, 'APPROVE')).rejects.toThrow();
        await act(overspend, 'REJECT');
        const topup = await create('PETTY_CASH_TOPUP', '700', fund);
        await approve(topup);
        await expect(act(topup, 'PAY', pay('700'))).rejects.toThrow();
        const secondExpense = await create(
          'PETTY_CASH_EXPENSE',
          '100',
          fund,
          await proof(),
        );
        await approve(secondExpense);
        await act(topup, 'PAY', pay('700'));
        await expect(act(fund, 'CLOSE')).rejects.toThrow();
        const receipt = await create('PETTY_CASH_RETURN', '1000', fund);
        await approve(receipt);
        await act(receipt, 'PAY', pay('1000'));
        const closed = await act(fund, 'CLOSE');
        expect(closed.status).toBe('CLOSED');
        expect(closed.pettyBalance).toMatchObject({
          funded: '1700',
          expenses: '700',
          returned: '1000',
          available: '0',
        });
        await expect(
          create('PETTY_CASH_EXPENSE', '1', fund, await proof()),
        ).rejects.toThrow();
        const history = await readFinanceHistory(
          { client: db } as never,
          {} as never,
          {} as never,
          { source: 'OPERATIONAL', requestId: receipt, direction: 'RECEIPT' },
          maker,
        );
        expect(history.items).toHaveLength(1);
        expect(history.items[0]!.direction).toBe('RECEIPT');
        const expenseEvents = await db.financeAccountingEvent.findMany({
          where: { requestId: expense },
        });
        expect(expenseEvents.map((e) => e.kind)).toEqual([
          'PETTY_CASH_EXPENSE_POSTED',
        ]);
        expect(
          await db.financeOperationalRevision.count({
            where: { requestId: expense, action: 'PAY' },
          }),
        ).toBe(0);
      },
      60000,
    );
    it('records late posting with its reason and rebuilds only an observed unposted draft', async () => {
      const event = await capture(
        input({ occurredAt: new Date('2025-12-31T08:00:00Z') }),
      );
      await expect(
        command('financial-event-journal', {
          eventId: event.id,
          ...mapping(),
          documentDate: '2026-01-01',
        }),
      ).rejects.toThrow('علت');
      const journal = await command('financial-event-journal', {
        eventId: event.id,
        ...mapping(),
        documentDate: '2026-01-01',
        latePostingReason: 'ثبت دریافت سنوات قبل پس از بررسی مدرک',
      });
      const rebuilt = await command(
        'financial-event-journal',
        {
          eventId: event.id,
          ...mapping(),
          rebuild: true,
          documentDate: '2026-01-02',
          latePostingReason: 'اصلاح تاریخ ثبت پیش از تأیید نهایی سند',
        },
        Number(journal.version),
      );
      expect(rebuilt.id).toBe(journal.id);
      expect(rebuilt.documentDate).toBe('2026-01-02');
      expect(
        (rebuilt.attributes as { sourceOccurredAt: string }).sourceOccurredAt,
      ).toBe(event.occurredAt.toISOString());
      expect(
        await db.accountingJournal.count({
          where: { sourceKey: event.sourceKey },
        }),
      ).toBe(1);
      await expect(
        command(
          'financial-event-journal',
          { eventId: event.id, ...mapping(), rebuild: true },
          Number(journal.version),
        ),
      ).rejects.toThrow();
      expect(
        (
          await db.financeAccountingEvent.findUniqueOrThrow({
            where: { id: event.id },
          })
        ).occurredAt,
      ).toEqual(event.occurredAt);
    });
    it('keeps the period open while a confirmed financial source has no journal', async () => {
      await capture();
      const period = await db.accountingPeriod.findFirstOrThrow({
        where: { id: testPeriodId, bookId, status: 'OPEN' },
      });
      await expect(
        command('close-period', { id: period.id }, period.version),
      ).rejects.toThrow('منابع مالی بدون سند');
      expect(
        (
          await db.accountingPeriod.findUniqueOrThrow({
            where: { id: period.id },
          })
        ).status,
      ).toBe('OPEN');
    });
    it('does not close a period merely because its financial draft was cancelled', async () => {
      const year = await command('save-configuration', {
        kind: 'fiscal-years',
        code: '2024',
        title: 'Synthetic prior year',
      });
      const period = await command('save-period', {
        fiscalYearId: year.id,
        startDate: '2024-01-01',
        endDate: '2024-12-31',
      });
      const event = await capture(
        input({ occurredAt: new Date('2024-06-01T08:00:00Z') }),
      );
      const journal = await command('financial-event-journal', {
        eventId: event.id,
        ...mapping(),
      });
      await command('cancel', { id: journal.id }, Number(journal.version));
      await expect(
        command('close-period', { id: period.id }, Number(period.version)),
      ).rejects.toThrow('منابع مالی بدون سند');
      expect(
        (
          await db.accountingPeriod.findUniqueOrThrow({
            where: { id: String(period.id) },
          })
        ).status,
      ).toBe('OPEN');
    });
    it('values foreign events at their approved operation-time rate and reports currencies separately', async () => {
      const parent = await db.accountingAccount.findFirstOrThrow({
        where: { bookId, level: 'GENERAL' },
      });
      const fxDebit = await command('save-account', {
        code: '1103',
        title: 'Foreign cash',
        level: 'SUBSIDIARY',
        nature: 'DEBIT',
        parentId: parent.id,
        attributes: { multiCurrency: true },
      });
      const fxCredit = await command('save-account', {
        code: '1104',
        title: 'Foreign clearing',
        level: 'SUBSIDIARY',
        nature: 'CREDIT',
        parentId: parent.id,
        attributes: { multiCurrency: true },
      });
      const rate = await db.accountingFxSnapshot.create({
        data: {
          bookId,
          currency: 'USD',
          rate: '500000',
          source: 'Synthetic approved operation rate',
          validFrom: new Date('2026-10-17T00:00:00Z'),
          validTo: new Date('2026-10-19T00:00:00Z'),
          status: 'APPROVED',
          makerId,
          approverId: checkerId,
        },
      });
      const event = await capture(
        input({ currency: 'USD', amount: '12.3456' }),
      );
      const journal = await command('financial-event-journal', {
        eventId: event.id,
        typeId,
        debitAccountId: fxDebit.id,
        creditAccountId: fxCredit.id,
      });
      const saved = await db.accountingJournal.findUniqueOrThrow({
        where: { id: String(journal.id) },
        include: { lines: true },
      });
      expect(saved.lines[0]!.debit.toString()).toBe('6172800');
      expect(saved.lines[0]!.foreignAmount?.toString()).toBe('12.3456');
      expect(saved.lines[0]!.fxSnapshotId).toBe(rate.id);
      const reconciliation = await service.financialEventReconciliation(
        bookId,
        maker,
      );
      expect(
        reconciliation.rows.find(
          (r) => r.currency === 'USD' && r.state === 'DRAFT',
        )?.amount,
      ).toBe('12.3456');
      expect(reconciliation.rows.some((r) => r.currency === 'IRR')).toBe(true);
      await expect(
        service.financialEventReconciliation(bookId, {
          ...maker,
          branchIds: [],
        }),
      ).rejects.toThrow();
      const page = await service.financialEvents(bookId, maker, {
        pending: 'true',
      });
      expect(page.items.some((e) => e.id === event.id)).toBe(false);
    });
    it('allocates a posted receipt without another cash movement and reverses it immutably', async () => {
      const customerId = randomUUID();
      const createContract = (amount: string) =>
        db.salesContract.create({
          data: {
            contractNumber: randomUUID(),
            branchId,
            legalEntityId: issuerId,
            ownerUserId: makerId,
            customerId,
            payerCustomerId: customerId,
            customerNameSnapshot: 'Synthetic allocation agency',
            tripType: 'ONE_WAY',
            originId: randomUUID(),
            destinationId: randomUUID(),
            departureDate: new Date('2026-11-01'),
            createIdempotencyKey: randomUUID(),
            createRequestFingerprint: 'a'.repeat(64),
            priceComponents: {
              create: {
                type: 'BASE',
                title: 'Service',
                amount,
                currencyCode: 'IRR',
              },
            },
          },
        });
      const source = await createContract('100000');
      const target = await createContract('60000');
      const account = await db.financeSettlementAccount.create({
        data: {
          branchId,
          title: randomUUID(),
          kind: 'BANK',
          currencyCode: 'IRR',
          createdByUserId: makerId,
        },
      });
      const payment = await db.salesContractPaymentEntry.create({
        data: {
          contractId: source.id,
          amount: '100000',
          currencyCode: 'IRR',
          dueAt: new Date(),
          method: 'BANK_TRANSFER',
          status: 'FINANCE_CONFIRMED',
          idempotencyKey: randomUUID(),
          requestFingerprint: 'b'.repeat(64),
          createdByUserId: makerId,
          financeReceiptAccountId: account.id,
          financeConfirmedAt: new Date(),
        },
      });
      const event = await capture(
        input({
          recordId: payment.id,
          requestId: source.id,
          partyId: customerId,
          amount: '100000',
        }),
      );
      const allocation = new FinanceReceiptAllocationService({
        client: db,
      } as never);
      expect((await allocation.context(event.id, maker)).accountingReady).toBe(
        false,
      );
      let journal = await command<{ id: string; version: number }>(
        'financial-event-journal',
        { eventId: event.id, ...mapping() },
      );
      for (const action of ['submit', 'approve', 'post'])
        journal = await command(
          action,
          { id: journal.id },
          journal.version,
          action === 'approve' ? { ...maker, userId: checkerId } : maker,
        );
      const context = await allocation.context(event.id, maker);
      const body = {
        operationId: randomUUID(),
        targetContractId: target.id,
        amount: '40000',
        reason: 'Synthetic contractual allocation',
        expectedSourceVersion: context.sourceVersion,
        expectedTargetVersion: target.version,
      };
      const [first, replay] = await Promise.all([
        allocation.command(event.id, body, maker),
        allocation.command(event.id, body, maker),
      ]);
      expect(replay).toEqual(first);
      expect((await allocation.context(event.id, maker)).availableAmount).toBe(
        '60000',
      );
      expect(
        (await db.salesContract.findUniqueOrThrow({ where: { id: target.id } }))
          .settlementStatus,
      ).toBe('PARTIALLY_SETTLED');
      expect(
        await db.salesContractPaymentEntry.count({
          where: { contractId: target.id },
        }),
      ).toBe(0);
      await expect(
        allocation.command(event.id, { ...body, amount: '1' }, maker),
      ).rejects.toThrow();
      await expect(
        allocation.context(event.id, { ...maker, branchIds: [] }),
      ).rejects.toThrow();
      const derived = await db.financeAccountingEvent.findUniqueOrThrow({
        where: { sourceKey: `SALES:RECEIPT_ALLOCATION:${first.id}` },
      });
      expect(derived.carryingAmount?.toString()).toBe('40000');
      const draft = await command<{ id: string; version: number }>(
        'financial-event-journal',
        { eventId: derived.id },
      );
      const lines = await db.accountingJournalLine.findMany({
        where: { journalId: draft.id },
        orderBy: { position: 'asc' },
      });
      expect(lines.map((line) => line.accountId)).toEqual([creditId, creditId]);
      expect(lines.map((line) => line.debit.toString())).toEqual([
        '40000',
        '0',
      ]);
      await expect(
        db.salesReceiptAllocation.update({
          where: { id: first.id },
          data: { amount: '1' },
        }),
      ).rejects.toThrow();
      const current = await allocation.context(event.id, maker);
      const row = current.allocations.find((item) => item.id === first.id)!;
      const rejectedOperation = randomUUID();
      await expect(
        allocation.command(
          event.id,
          {
            ...body,
            operationId: rejectedOperation,
            amount: '30000',
            expectedSourceVersion: current.sourceVersion,
            expectedTargetVersion: row.targetVersion,
          },
          maker,
        ),
      ).rejects.toThrow();
      expect(
        await db.salesReceiptAllocation.count({
          where: { id: rejectedOperation },
        }),
      ).toBe(0);
      expect(
        await db.financeAccountingEvent.count({
          where: { sourceKey: `SALES:RECEIPT_ALLOCATION:${rejectedOperation}` },
        }),
      ).toBe(0);
      let postedAllocation = await command<{ id: string; version: number }>(
        'submit',
        { id: draft.id },
        draft.version,
      );
      await expect(
        command('approve', { id: draft.id }, postedAllocation.version),
      ).rejects.toThrow();
      postedAllocation = await command(
        'approve',
        { id: draft.id },
        postedAllocation.version,
        { ...maker, userId: checkerId },
      );
      postedAllocation = await command(
        'post',
        { id: draft.id },
        postedAllocation.version,
      );
      await expect(
        command(
          'reverse',
          { id: draft.id, reason: 'Synthetic direct journal reversal' },
          postedAllocation.version,
        ),
      ).rejects.toThrow();
      const reverse = {
        operationId: randomUUID(),
        reason: 'Synthetic full allocation reversal',
        expectedSourceVersion: current.sourceVersion,
        expectedTargetVersion: row.targetVersion,
      };
      expect(
        (await allocation.command(event.id, reverse, maker, first.id)).status,
      ).toBe('REVERSED');
      expect((await allocation.context(event.id, maker)).availableAmount).toBe(
        '100000',
      );
      expect(
        (await db.salesContract.findUniqueOrThrow({ where: { id: target.id } }))
          .settlementStatus,
      ).toBe('UNPAID');
      await expect(
        allocation.command(
          event.id,
          { ...reverse, operationId: randomUUID() },
          maker,
          first.id,
        ),
      ).rejects.toThrow();
    }, 120000);
    it('dispatches only new exact-match sources using live authority and never approves them', async () => {
      const body = input();
      const old = await capture(body);
      const rule = await command('financial-rule-save', {
        eventId: old.id,
        ...mapping(),
      });
      const next = await capture({ ...body, recordId: randomUUID() });
      const unmatched = await capture({
        ...body,
        recordId: randomUUID(),
        partyId: randomUUID(),
      });
      const scopedDatabase = {
        client: {
          $queryRaw: db.$queryRaw.bind(db),
          financeAccountingEvent: {
            updateMany: db.financeAccountingEvent.updateMany.bind(
              db.financeAccountingEvent,
            ),
          },
          accountingConfiguration: db.accountingConfiguration,
          accountingPeriod: db.accountingPeriod,
        },
      };
      const dispatcher = new FinancialEventDispatcher(
        scopedDatabase as never,
        service,
        { reminderPrincipal: async () => maker } as never,
      );
      await dispatcher.tick({ branchId });
      expect(
        (
          await db.financeAccountingEvent.findUniqueOrThrow({
            where: { id: old.id },
          })
        ).journalId,
      ).toBeNull();
      const updated = await db.financeAccountingEvent.findUniqueOrThrow({
        where: { id: next.id },
        include: { journal: true },
      });
      expect(updated.journal?.status).toBe('DRAFT');
      expect(updated.journal?.approverId).toBeNull();
      expect(
        (
          await db.financeAccountingEvent.findUniqueOrThrow({
            where: { id: unmatched.id },
          })
        ).lastError,
      ).toBeTruthy();
      await dispatcher.tick({ branchId });
      expect(
        await db.accountingJournal.count({
          where: { sourceKey: next.sourceKey },
        }),
      ).toBe(1);
      const revoked = await capture({ ...body, recordId: randomUUID() });
      const noAuthority = new FinancialEventDispatcher(
        scopedDatabase as never,
        service,
        { reminderPrincipal: async () => null } as never,
      );
      await noAuthority.tick({ branchId });
      expect(
        (
          await db.financeAccountingEvent.findUniqueOrThrow({
            where: { id: revoked.id },
          })
        ).journalId,
      ).toBeNull();
      expect(rule.kind).toBe('financial-event-rules');
    });
    it('prepares two receipts in one journal, isolates a missing rule, finalizes once and defers a late receipt', async () => {
      const legal = await db.legalEntity.findUniqueOrThrow({
        where: { id: issuerId },
      });
      const fiscal = await db.accountingPeriod.findFirstOrThrow({
        where: { id: testPeriodId, bookId, status: 'OPEN' },
        include: { fiscalYear: true },
      });
      const scope = new FinanceFiscalStorage();
      const kind = 'CUSTOMER_RECEIPT';
      const policy = {
        enabled: true,
        automatic: false,
        kinds: [kind],
        timeZone: 'UTC',
        cutoff: '23:30',
      };
      await command('daily-policy', policy, 0);
      const accounts = [
        { side: 'debit', accountId: debitId },
        { side: 'credit', accountId: creditId },
      ].map((r) => ({
        ...r,
        component: 'amount',
        description: 'دریافت {reference}',
      }));
      const rule = (currency: string) => ({
        code: currency,
        kind,
        currency,
        effectiveFrom: '2020-01-01T00:00:00Z',
        definition: { typeId, lines: accounts },
      });
      await command('daily-rule', rule('IRR'), 0);
      const amounts = ['40000', '60000', '100'];
      const bodies = amounts.map((amount, i) =>
        input({ amount, currency: i === 2 ? 'EUR' : 'IRR' }),
      );
      const period = {
        ...fiscal,
        status: 'OPEN' as const,
        yearActive: true,
        code: fiscal.fiscalYear.code,
        title: fiscal.fiscalYear.title,
      };
      const captureDaily = (body: FinancialEventV1) =>
        scope.run(
          {
            bookId,
            bookVersion: 1,
            company: {
              id: legal.id,
              code: legal.code,
              title: legal.persianName,
            },
            issuerCompanyId: legal.id,
            companySelection: legal.code,
            isAggregate: false,
            periods: [period],
            period,
            actorId: makerId,
            defaultPeriodId: null,
            mode: 'temporary',
          },
          () => capture(body),
        );
      for (const body of bodies) await captureDaily(body);
      await captureDaily(bodies[0]!);
      const list = () =>
        db.accountingPostingEffect.findMany({
          where: { bookId },
          orderBy: { amount: 'desc' },
        });
      const source = await list();
      expect(source).toHaveLength(3);
      const date = source[0]!.targetDate,
        category = 'FUNDS';
      const run = { date, category };
      await expect(
        command('financial-event-journal', {
          eventId: source[0]!.eventId,
          ...mapping(),
        }),
      ).rejects.toThrow();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(source[0]!.dueAt.getTime() + 1000));
      try {
        const [a, b] = await Promise.all([
          command('daily-run', run),
          command('daily-run', run),
        ]);
        expect([a.state, b.state]).toEqual(['PREPARED', 'PREPARED']);
        expect((await list()).map((e) => e.state)).toEqual([
          'PREPARED',
          'PREPARED',
          'ERROR',
        ]);
        const prepared = (await list())[0]!;
        const editedDescription = 'Synthetic independently reviewed override';
        await command(
          'daily-override',
          {
            id: prepared.id,
            index: 0,
            accountId: debitId,
            description: editedDescription,
            reason: 'Reviewed the source receipt before posting',
          },
          prepared.version,
        );
        const edited = await db.accountingPostingEffect.findUniqueOrThrow({
          where: { id: prepared.id },
        });
        await expect(
          command(
            'daily-retry',
            {
              id: edited.id,
              acceptRuleChange: true,
              reason: 'Review updated rule',
            },
            edited.version,
          ),
        ).rejects.toThrow('کنارگذاشتن اصلاح دستی');
        expect(
          await db.accountingPostingEffect.findUniqueOrThrow({
            where: { id: edited.id },
          }),
        ).toMatchObject({
          version: edited.version,
          ruleId: prepared.ruleId,
          override: edited.override,
        });
        expect((await command('daily-run', run)).state).toBe('PREPARED');
        const slot = await db.accountingPostingSlot.findFirstOrThrow({
          where: { bookId },
          include: { journal: true },
        });
        expect(slot.journal?.status).toBe('DRAFT');
        const checker = { ...maker, userId: checkerId };
        const result = await command(
          'daily-finalize',
          run,
          slot.journal!.version,
          checker,
        );
        expect(result).toMatchObject({ state: 'POSTED', posted: 2 });
        const updatedRule = await command(
          'daily-rule',
          {
            ...rule('IRR'),
            definition: {
              typeId,
              lines: accounts.map((line) => ({
                ...line,
                description: 'Rule version two',
              })),
            },
          },
          1,
        );
        expect(updatedRule).toMatchObject({ version: 2 });
        expect(updatedRule.id).not.toBe(prepared.ruleId);
        const entries = await db.accountingPostingLine.findMany({
          where: { effect: { bookId } },
          include: { line: true, effect: true },
        });
        expect(entries).toHaveLength(4);
        expect(
          entries.find(
            (entry) => entry.effectId === edited.id && entry.line.debit.gt(0),
          ),
        ).toMatchObject({
          effect: { ruleId: prepared.ruleId, state: 'POSTED' },
          line: { description: editedDescription, journalId: result.journalId },
        });
        expect(new Set(entries.map((l) => l.line.journalId)).size).toBe(1);
        expect(new Set(entries.map((l) => l.effect.identity)).size).toBe(2);
        expect(entries.reduce((n, l) => n + Number(l.line.debit), 0)).toBe(
          100000,
        );
        expect(await command('daily-run', run)).toMatchObject({
          state: 'POSTED',
          posted: 0,
          alreadyPosted: 2,
          journalId: result.journalId,
        });
        const byJournal = await service.dailyPosting(bookId, maker, {
          journalId: String(result.journalId),
        });
        expect(byJournal.items.map((row) => row.state)).toEqual([
          'POSTED',
          'POSTED',
        ]);
        const byLine = await service.dailyPosting(bookId, maker, {
          lineId: entries[0]!.lineId,
        });
        expect(byLine.items.map((row) => row.id)).toEqual([
          entries[0]!.effectId,
        ]);
        await expect(
          command(
            'reverse',
            {
              id: result.journalId,
              periodId: fiscal.id,
              documentDate: date,
              reason: 'TEST',
            },
            4,
          ),
        ).rejects.toThrow();
        await captureDaily(input({ amount: '200' }));
        expect((await command('daily-run', run)).state).toBe('DEFERRED');
        expect(
          (await list()).find((e) => e.amount.eq(200))?.nextDate,
        ).toBeTruthy();
        expect(
          await db.accountingPostingSlot.count({ where: { bookId } }),
        ).toBe(1);
        await expect(
          service.dailyPosting(bookId, { ...maker, branchIds: [] }, {}),
        ).rejects.toThrow();
      } finally {
        vi.useRealTimers();
      }
    }, 120000);
    it('uses the most recent Tehran night at startup, including the exact boundary', async () => {
      const worker = new FinancialEventDispatcher(
        { client: db } as never,
        service,
        {} as never,
      );
      const boundary = new Date('2026-12-31T20:00:00.000Z');
      expect(await worker.postingWindow(new Date(+boundary - 1))).toEqual({
        through: new Date('2026-12-30T20:00:00.000Z'),
        remainingMs: 1,
      });
      expect(await worker.postingWindow(boundary)).toEqual({
        through: boundary,
        remainingMs: 86_400_000,
      });
      expect(
        await worker.postingWindow(new Date('2027-01-01T04:30:00Z')),
      ).toEqual({
        through: boundary,
        remainingMs: 55_800_000,
      });
    });

    it('drains more than one legacy page but skips later arrivals and previously attempted sources on reboot', async () => {
      const requestId = randomUUID();
      const through = new Date('2026-04-15T20:00:00Z');
      const events = Array.from({ length: 27 }, (_, i) => {
        const recordId = randomUUID();
        return {
          id: randomUUID(),
          recordId,
          requestId,
          sourceKey: 'fixture:' + recordId,
          fingerprint: randomUUID(),
          source: 'OPERATIONAL',
          kind: 'PETTY_CASH_ADVANCE_PAYMENT',
          amount: '100',
          currency: 'IRR',
          actorId: makerId,
          branchId,
          occurredAt: through,
          createdAt: through,
          attemptedAt: i === 26 ? through : null,
        };
      });
      await db.financeAccountingEvent.createMany({ data: events });
      const worker = () =>
        new FinancialEventDispatcher(
          { client: db } as never,
          service,
          {} as never,
        );
      await worker().tick({ requestId, through: new Date(+through - 1) });
      expect(
        await db.financeAccountingEvent.count({
          where: { requestId, lastError: { not: null } },
        }),
      ).toBe(0);
      await worker().tick({ requestId, through });
      const list = () =>
        db.financeAccountingEvent.findMany({
          where: { requestId },
          orderBy: { id: 'asc' },
        });
      const first = await list();
      expect(first.filter((e) => e.lastError)).toHaveLength(26);
      expect(first.find((e) => e.id === events[26]!.id)?.attemptedAt).toEqual(
        through,
      );
      await worker().tick({ requestId, through });
      expect(await list()).toEqual(first);
    });

    it('uses the book-local cutoff inclusively at millisecond precision', async () => {
      const targets = await db.$queryRaw<{ day: string; dueMs: bigint }[]>`
        SELECT c."targetDate" AS day,(extract(epoch from c."dueAt")*1000)::bigint AS "dueMs" FROM
        (VALUES ('2026-04-15T19:59:59.999Z'::timestamptz),('2026-04-15T20:00:00Z'::timestamptz),('2026-04-15T20:00:00.001Z'::timestamptz)) t(at)
        CROSS JOIN LATERAL accounting_posting_clock(t.at,'Asia/Tehran','23:30'::time) c ORDER BY t.at`;
      expect(targets.map((r) => r.day)).toEqual([
        '2026-04-15',
        '2026-04-15',
        '2026-04-16',
      ]);
      expect(new Date(Number(targets[2]!.dueMs)).toISOString()).toBe(
        '2026-04-16T20:00:00.000Z',
      );
    });
    it('recovers after rollback, posts 95 complete groups, isolates five and uses only two journals across worker restarts', async () => {
      const book = await db.accountingBook.findUniqueOrThrow({
        where: { id: bookId },
      });
      const legal =
        book.legalEntityId ??
        (
          await db.legalEntity.create({
            data: { code: randomUUID(), persianName: 'Synthetic daily run' },
          })
        ).id;
      if (!book.legalEntityId)
        await db.accountingBook.update({
          where: { id: bookId },
          data: { legalEntityId: legal },
        });
      const period = await db.accountingPeriod.findFirstOrThrow({
        where: { id: testPeriodId, bookId, status: 'OPEN' },
      });
      const date = '2026-04-15',
        instant = new Date(date + 'T09:00:00Z'),
        dueAt = new Date(date + 'T23:30:00Z');
      const funds = 'PETTY_CASH_ADVANCE_PAYMENT',
        trade = 'SUPPLIER_INVOICE_APPROVED';
      const previous = await db.accountingPostingPolicy.findUnique({
        where: { bookId },
      });
      await command(
        'daily-policy',
        {
          enabled: true,
          automatic: true,
          cutoff: '23:30',
          timeZone: 'UTC',
          kinds: [funds, trade],
        },
        previous?.version ?? 0,
      );
      for (const kind of [funds, trade]) {
        await command(
          'daily-rule',
          {
            code: 'batch-' + kind,
            kind,
            currency: 'IRR',
            effectiveFrom: '2020-01-01',
            definition: {
              typeId,
              lines: [
                {
                  accountId: debitId,
                  side: 'debit',
                  component: 'amount',
                  percent: '70',
                },
                {
                  accountId: debitId,
                  side: 'debit',
                  component: 'amount',
                  percent: '30',
                },
                { accountId: creditId, side: 'credit', component: 'amount' },
              ],
            },
          },
          0,
        );
      }
      const samples = Array.from({ length: 101 }, (_, index) => {
        const id = randomUUID(),
          recordId = randomUUID(),
          kind = index === 100 ? trade : funds;
        return {
          id,
          recordId,
          sourceKey: kind + ':' + recordId,
          fingerprint: randomUUID(),
          requestId: randomUUID(),
          kind,
          source: index === 100 ? 'INVOICE' : 'OPERATIONAL',
          amount: index === 100 ? '450000000' : '100',
          currency: index >= 95 && index < 100 ? 'EUR' : 'IRR',
          occurredAt: instant,
          fiscalPeriodId: period.id,
          actorId: makerId,
          branchId,
        };
      });
      await db.$transaction(async (tx) => {
        await tx.financeAccountingEvent.createMany({ data: samples });
        await tx.accountingPostingEffect.createMany({
          data: samples.map((s) => ({
            identity: s.sourceKey,
            category: s.kind === trade ? 'TRADE' : 'FUNDS',
            kind: s.kind,
            amount: s.amount,
            currency: s.currency,
            sourceVersion: s.fingerprint,
            eventId: s.id,
            bookId,
            periodId: period.id,
            occurredAt: instant,
            approvedAt: instant,
            targetDate: date,
            dueAt,
            facts: { reference: s.recordId },
            settings: {
              companyId: legal,
              automatic: true,
              timeZone: 'UTC',
              cutoff: '23:30',
              version: (previous?.version ?? 0) + 1,
            },
          })),
        });
      });
      expect(
        (await command('daily-run', { date: '2026-03-01', category: 'FUNDS' }))
          .state,
      ).toBe('EMPTY');
      const outcome = await command('daily-run', { date, category: 'TRADE' });
      expect(outcome).toMatchObject({ state: 'BLOCKED', posted: 0 });
      expect(
        await db.accountingJournal.count({
          where: {
            bookId,
            documentDate: date,
            sourceKey: { startsWith: 'DAILY:' },
          },
        }),
      ).toBe(0);
      const blocked = await db.accountingPostingEffect.findUniqueOrThrow({
        where: { eventId: samples[100]!.id },
      });
      expect(
        await db.accountingPostingLine.count({
          where: { effectId: blocked.id },
        }),
      ).toBe(0);
      const config = await db.accountingConfiguration.findFirstOrThrow({
        where: { bookId, kind: 'approval-policies', active: true },
      });
      await command(
        'save-configuration',
        {
          id: config.id,
          code: config.code,
          title: config.title,
          kind: config.kind,
          active: true,
          attributes: {
            ...(config.attributes as object),
            allowSelfApproval: true,
          },
        },
        config.version,
      );
      await command(
        'daily-retry',
        { id: blocked.id, reason: 'Synthetic approved policy' },
        blocked.version,
      );
      const worker = () =>
        new FinancialEventDispatcher({ client: db } as never, service, {
          reminderPrincipal: async () => maker,
        } as never);
      await Promise.all([
        worker().tickDaily(bookId),
        worker().tickDaily(bookId),
      ]);
      await worker().tickDaily(bookId);
      const slots = await db.accountingPostingSlot.findMany({
        where: { bookId, documentDate: date },
        include: { journal: true },
      });
      expect(slots.map((r) => r.journal?.status)).toEqual(['POSTED', 'POSTED']);
      expect(new Set(slots.map((r) => r.journal?.number)).size).toBe(2);
      const good = await db.accountingPostingEffect.findMany({
        where: { bookId, targetDate: date, state: 'POSTED' },
        include: { lines: true },
      });
      expect(good.filter((e) => e.category === 'FUNDS')).toHaveLength(95);
      const fundsJournal = slots.find(
        (slot) => slot.category === 'FUNDS',
      )!.journal!;
      const browseFunds = (options: Record<string, string>) =>
        db.$transaction((tx) =>
          readAccountBrowser(tx, bookId, period.id, date, date, {
            axis: 'SUBSIDIARY',
            selectedKey: debitId,
            number: String(fundsJournal.number),
            ...options,
          }),
        );
      const page = await browseFunds({});
      const all = await browseFunds({ export: 'true', exportScope: 'all' });
      expect(page.lines).toHaveLength(50);
      expect(all.lines).toHaveLength(190);
      expect(all.lines.slice(0, 50)).toEqual(page.lines);
      expect(all.lines.every((row) => row.journalId === fundsJournal.id)).toBe(
        true,
      );
      expect(new Set(all.lines.map((line) => line.id)).size).toBe(190);
      expect(
        all.lines.reduce((sum, line) => sum + BigInt(line.debit), 0n),
      ).toBe(9500n);
      await expect(
        browseFunds({ export: 'true', exportScope: 'all', page: '2' }),
      ).rejects.toThrow();

      expect(good.every((r) => r.lines.length === 3)).toBe(true);
      expect(
        await db.accountingPostingEffect.count({
          where: {
            bookId,
            targetDate: date,
            state: 'ERROR',
            lines: { none: {} },
          },
        }),
      ).toBe(5);
      expect(
        await db.accountingSelfApproval.count({
          where: { journalId: { in: slots.map((s) => s.journalId!) } },
        }),
      ).toBe(2);
      const original = good.find((e) => e.category === 'TRADE')!;
      const type = await db.documentType.create({
        data: {
          code: randomUUID(),
          name: 'Synthetic correction',
          domain: 'FINANCE',
          allowedMimeTypes: ['application/pdf'],
        },
      });
      const doc = await db.document.create({
        data: {
          title: 'Synthetic correction',
          documentTypeId: type.id,
          branchId,
          ownerUserId: makerId,
          sourceModule: 'FINANCE',
          sourceEntityType: 'daily-posting-correction',
          sourceEntityId: original.id,
          createdByUserId: makerId,
          updatedByUserId: makerId,
        },
      });
      const proof = await db.documentVersion.create({
        data: {
          documentId: doc.id,
          versionNumber: 1,
          storageObjectKey: randomUUID(),
          originalFileName: 'test.pdf',
          safeDownloadName: 'test.pdf',
          detectedMimeType: 'application/pdf',
          extension: 'pdf',
          sizeBytes: 1n,
          sha256: 'c'.repeat(64),
          scanStatus: 'CLEAN',
          versionNote: 'Fixture',
          createdByUserId: makerId,
        },
      });
      await db.document.update({
        where: { id: doc.id },
        data: { currentVersionId: proof.id, currentVersionNumber: 1 },
      });
      const correction = {
        id: original.id,
        periodId: period.id,
        reason: 'Synthetic approved purchase revision',
        direction: 'DECREASE',
        occurredAt: new Date().toISOString(),
        amount: '50000000',
        documentId: doc.id,
        documentVersionId: proof.id,
      };
      await expect(
        command(
          'daily-correct',
          { ...correction, amount: '450000001' },
          original.version,
        ),
      ).rejects.toThrow();
      const issued = await command(
        'daily-correct',
        correction,
        original.version,
      );
      expect(
        (await command('daily-correct', correction, original.version)).id,
      ).toBe(issued.id);
      const corrected = await db.accountingPostingEffect.findFirstOrThrow({
        where: { originalId: original.id },
      });
      await command(
        'daily-rule',
        {
          code: 'purchase-reduction',
          kind: 'TRADE_CORRECTION',
          currency: 'IRR',
          effectiveFrom: '2020-01-01',
          definition: {
            typeId,
            criteria: { subtype: 'DECREASE' },
            lines: [
              { accountId: creditId, side: 'debit', component: 'amount' },
              { accountId: debitId, side: 'credit', component: 'amount' },
            ],
          },
        },
        0,
      );
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(corrected.dueAt.getTime() + 1000));
      try {
        const result = await command('daily-run', {
          date: corrected.targetDate,
          category: 'TRADE',
        });
        expect(result).toMatchObject({ state: 'POSTED', posted: 1 });
        expect(
          await db.accountingPostingLine.findMany({
            where: { effectId: original.id },
            orderBy: { position: 'asc' },
          }),
        ).toEqual([...original.lines].sort((a, b) => a.position - b.position));
        expect(original.amount.minus(corrected.amount).toString()).toBe(
          '400000000',
        );
        expect(
          await db.accountingPostingLine.count({
            where: { effectId: corrected.id },
          }),
        ).toBe(2);
      } finally {
        vi.useRealTimers();
      }

      // One late arrival for an immutable posted day, two missed nights and
      // a later cutoff on the same date and one future night. Two independent
      // workers recover the same backlog without pulling either forward.
      const nights = [date, '2026-04-16', '2026-04-17', '2026-04-18'];
      const recoveryIds: string[] = [];
      for (const [index, day] of [...nights, '2026-04-17'].entries()) {
        const tehran = index < nights.length;
        const recordId = randomUUID();
        const sample = {
          ...samples[0]!,
          id: randomUUID(),
          recordId,
          requestId: randomUUID(),
          sourceKey: funds + ':' + recordId,
          fingerprint: randomUUID(),
          occurredAt: new Date(day + 'T09:00:00Z'),
        };
        await db.financeAccountingEvent.create({ data: sample });
        recoveryIds.push(sample.id);
        await db.accountingPostingEffect.create({
          data: {
            identity: sample.sourceKey,
            category: 'FUNDS',
            kind: funds,
            amount: sample.amount,
            currency: 'IRR',
            sourceVersion: sample.fingerprint,
            eventId: sample.id,
            bookId,
            periodId: period.id,
            occurredAt: sample.occurredAt,
            approvedAt: sample.occurredAt,
            targetDate: day,
            dueAt: new Date(day + (tehran ? 'T20:00:00Z' : 'T23:30:00Z')),
            facts: { reference: recordId },
            settings: {
              companyId: legal,
              automatic: true,
              timeZone: tehran ? 'Asia/Tehran' : 'UTC',
              cutoff: '23:30',
              version: (previous?.version ?? 0) + 1,
            },
          },
        });
      }
      const recover = () =>
        worker().tickDaily(bookId, new Date('2026-04-17T20:00:00Z'));
      await Promise.all([recover(), recover()]);
      await recover();
      const recovered = await db.accountingPostingEffect.findMany({
        where: { eventId: { in: recoveryIds } },
        orderBy: { dueAt: 'asc' },
        include: { slot: { include: { journal: true } } },
      });
      expect(recovered.map((e) => e.state)).toEqual([
        'POSTED',
        'POSTED',
        'POSTED',
        'READY',
        'READY',
      ]);
      expect(recovered.map((e) => e.slot?.documentDate)).toEqual([
        nights[1],
        nights[1],
        nights[2],
        undefined,
        undefined,
      ]);
      expect(
        new Set(recovered.slice(0, 3).map((e) => e.slot?.journalId)).size,
      ).toBe(2);
      expect(
        recovered
          .slice(0, 3)
          .every((e) => e.slot?.journal?.status === 'POSTED'),
      ).toBe(true);
      expect(
        await db.accountingJournal.count({
          where: {
            bookId,
            documentDate: { in: nights.slice(1) },
            sourceKey: { startsWith: 'DAILY:' },
          },
        }),
      ).toBe(2);
    }, 180000);
    it('routes 19 website orders through the inbox and posts 38 effects once despite callback and daily replays', async () => {
      const holder = { client: db } as never;
      const sales = new SalesRepository(holder);
      const reviews = new SalesFinanceReview(
        holder,
        new ContractCompanyScope(holder, {} as never),
      );
      const storage = new FinanceFiscalStorage();
      const branch = await db.branch.create({
        data: { code: randomUUID(), name: 'Synthetic website branch' },
      });
      const company = await db.legalEntity.create({
        data: { code: randomUUID(), persianName: 'Synthetic website issuer' },
      });
      const office = await db.branch.create({
        data: { code: randomUUID(), name: 'Synthetic ledger branch' },
      });
      const actor: AuthenticatedActor = {
        ...maker,
        branchIds: [branch.id, office.id],
        permissions: [...maker.permissions, 'finance.sale.approve'],
      };
      const book = await db.accountingBook.create({
        data: {
          branchId: office.id,
          legalEntityId: company.id,
          code: '1',
          title: 'Synthetic website',
          baseCurrency: 'IRR',
        },
      });
      const call = async (
        action: string,
        payload: Record<string, unknown>,
        expectedVersion?: number,
        who = actor,
      ) =>
        (await service.command(
          book.id,
          action,
          { key: randomUUID(), payload, expectedVersion },
          who,
        )) as Record<string, unknown>;
      const at = new Date();
      // Keep the cutoff ahead of this run in the book's local calendar.
      const zone = at.getUTCHours() >= 18 ? 'Etc/GMT+8' : 'UTC';
      const year = String(at.getUTCFullYear());
      const fiscalYear = await call('save-configuration', {
        kind: 'fiscal-years',
        code: year,
        title: year,
      });
      const period = await call('save-period', {
        fiscalYearId: fiscalYear.id,
        startDate: year + '-01-01',
        endDate: year + '-12-31',
      });
      const selected = {
        ...(await db.accountingPeriod.update({
          data: { isDefault: true },
          where: { id: String(period.id) },
        })),
        status: 'OPEN' as const,
        yearActive: true,
        code: year,
        title: year,
      };
      const scope = {
        actorId: actor.userId,
        period: selected,
        periods: [selected],
        bookId: book.id,
        bookVersion: 1,
        company: {
          id: company.id,
          code: company.code,
          title: company.persianName,
        },
        companySelection: company.code,
        isAggregate: false,
        issuerCompanyId: company.id,
        issuerCompanyIds: [company.id],
        defaultPeriodId: selected.id,
        mode: 'temporary' as const,
      };
      const bank = await db.financeSettlementAccount.create({
        data: {
          branchId: branch.id,
          title: randomUUID(),
          kind: 'BANK',
          currencyCode: 'IRR',
          createdByUserId: makerId,
        },
      });
      const sale = 'SALES_CONTRACT_CONFIRMED',
        receipt = 'CUSTOMER_RECEIPT';
      const policy = {
        enabled: true,
        automatic: true,
        kinds: [sale, receipt],
        cutoff: '23:59',
        timeZone: zone,
      };
      await expect(
        call('daily-policy', policy, 0, {
          ...actor,
          permissions: actor.permissions.filter(
            (p) => p !== 'finance.journal.post',
          ),
        }),
      ).rejects.toThrow();
      await call('daily-policy', policy, 0);
      await call('save-configuration', {
        kind: 'approval-policies',
        code: 'test',
        title: 'Synthetic only',
        attributes: {
          currency: 'IRR',
          minAmount: '0',
          maxAmount: '',
          permission: 'finance.journal.approve',
          allowSelfApproval: true,
        },
      });
      const type = await call('save-configuration', {
        kind: 'voucher-types',
        code: '01',
        title: 'Synthetic daily journal',
      });
      const account = (level: string, code: string, parentId?: unknown) =>
        call('save-account', {
          level,
          code,
          parentId,
          title: code,
          nature: 'DEBIT',
        });
      const group = await account('GROUP', '1');
      const general = await account('GENERAL', '11', group.id);
      const customer = await account('SUBSIDIARY', '1101', general.id);
      const revenue = await account('SUBSIDIARY', '1102', general.id);
      const gateway = await account('SUBSIDIARY', '1103', general.id);
      for (const kind of policy.kinds)
        await call(
          'daily-rule',
          {
            code: kind,
            kind,
            currency: 'IRR',
            effectiveFrom: '2020-01-01',
            definition: {
              typeId: type.id,
              ...(kind === sale ? { salesTreatment: 'RECOGNIZED' } : {}),
              lines: [
                {
                  side: 'debit',
                  component: 'amount',
                  accountId: kind === sale ? customer.id : gateway.id,
                },
                {
                  side: 'credit',
                  component: 'amount',
                  accountId: kind === sale ? revenue.id : customer.id,
                },
              ],
            },
          },
          0,
        );
      for (let i = 0; i < 19; i++) {
        const contract = await db.salesContract.create({
          data: {
            contractNumber: randomUUID(),
            branchId: branch.id,
            legalEntityId: company.id,
            ownerUserId: actor.userId,
            customerId: actor.userId,
            payerCustomerId: actor.userId,
            status: 'SENT_TO_RESERVATIONS',
            confirmedAt: at,
            customerNameSnapshot: 'Synthetic buyer',
            tripType: 'ONE_WAY',
            originId: randomUUID(),
            destinationId: randomUUID(),
            departureDate: at,
            createIdempotencyKey: randomUUID(),
            createRequestFingerprint: 'a'.repeat(64),
            websiteOrder: {
              create: {
                branchId: branch.id,
                siteCode: 'nss',
                externalId: randomUUID(),
                fingerprint: 'a'.repeat(64),
              },
            },
            priceComponents: {
              create: {
                type: 'BASE',
                title: 'Flight',
                amount: '2000',
                currencyCode: 'IRR',
              },
            },
            payments: {
              create: {
                amount: '2000',
                currencyCode: 'IRR',
                dueAt: at,
                method: 'ONLINE_GATEWAY',
                idempotencyKey: randomUUID(),
                requestFingerprint: 'b'.repeat(64),
                createdByUserId: actor.userId,
              },
            },
          },
          include: { payments: true },
        });
        const ack = {
          contractId: contract.id,
          paymentId: contract.payments[0]!.id,
          financePaymentReference: randomUUID(),
          receiptAccountId: bank.id,
          financeConfirmationId: randomUUID(),
          confirmedAt: at.toISOString(),
          reviewedByUserId: actor.userId,
        };
        expect(await sales.applyFinanceConfirmation(ack)).toBe('confirmed');
        expect(await sales.applyFinanceConfirmation(ack)).toBe('replayed');
      }
      expect(
        await db.financeAccountingEvent.count({
          where: { branchId: branch.id, fiscalPeriodId: selected.id },
        }),
      ).toBe(38);
      const verified = await db.financeAccountingEvent.findFirstOrThrow({
        where: { branchId: branch.id, kind: receipt },
      });
      for (const changed of [
        { amount: verified.amount.plus(1) },
        { currency: 'EUR' },
        { settlementAccountId: randomUUID() },
        { requestId: randomUUID() },
      ]) {
        await expect(
          db.$transaction((tx) =>
            captureEventPosting(tx, { ...verified, ...changed }, true),
          ),
        ).rejects.toThrow('دریافت قطعی درگاه');
      }
      const inbox = await storage.run(scope, () => reviews.list(actor));
      expect(inbox).toHaveLength(19);
      expect(inbox.every((i) => i.status === 'NEW')).toBe(true);
      expect(
        await db.accountingPostingReservation.count({
          where: { bookId: book.id },
        }),
      ).toBe(19);
      expect(
        await db.accountingPostingEffect.count({
          where: { bookId: book.id, kind: receipt },
        }),
      ).toBe(19);
      expect(
        await db.accountingPostingEffect.count({
          where: { bookId: book.id, kind: sale },
        }),
      ).toBe(0);
      const worker = new FinancialEventDispatcher(holder, service, {
        reminderPrincipal: async () => actor,
      } as never);
      await worker.tick({ branchId: branch.id });
      expect(
        await db.financeAccountingEvent.count({
          where: { branchId: branch.id, attemptedAt: null },
        }),
      ).toBe(38);
      for (const item of inbox) {
        const decision = {
          action: 'APPROVE' as const,
          operationId: randomUUID(),
          sourceVersion: item.sourceVersion!,
          expectedFinanceVersion: 0,
        };
        const approve = () =>
          storage.run(scope, () =>
            reviews.decide(item.sourceReference, decision, actor),
          );
        await approve();
        await approve();
      }
      const effects = await db.accountingPostingEffect.findMany({
        where: { bookId: book.id },
      });
      expect(effects).toHaveLength(38);
      expect(effects.every((e) => e.eventId !== null)).toBe(true);
      expect(new Set(effects.map((e) => e.eventId)).size).toBe(38);
      expect(
        (await storage.run(scope, () => reviews.list(actor))).every(
          (i) => i.status === 'APPROVED',
        ),
      ).toBe(true);
      const report = () =>
        service.report(
          book.id,
          { periodId: selected.id, level: 'SUBSIDIARY' },
          actor,
        );
      expect(Number((await report()).debit)).toBe(0);
      vi.useFakeTimers({ toFake: ['Date'] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      vi.setSystemTime(
        new Date(Math.max(...effects.map((e) => e.dueAt.getTime())) + 1000),
      );
      for (const category of ['TRADE', 'FUNDS']) {
        const run = () =>
          service.command(
            book.id,
            'daily-run',
            {
              key: randomUUID(),
              payload: { date: effects[0]!.targetDate, category },
            },
            actor,
            true,
          );
        expect(await run()).toMatchObject({ state: 'POSTED', posted: 19 });
        expect(await run()).toMatchObject({ posted: 0, alreadyPosted: 19 });
      }
      expect(
        await db.accountingJournal.count({
          where: { bookId: book.id, status: 'POSTED' },
        }),
      ).toBe(2);
      const balance = await report();
      expect([Number(balance.debit), Number(balance.credit)]).toEqual([
        76000, 76000,
      ]);
      expect(
        Number(balance.rows.find((r) => r.accountId === customer.id)?.balance),
      ).toBe(0);
      expect(
        Number(balance.rows.find((r) => r.accountId === gateway.id)?.balance),
      ).toBe(38000);
    }, 120000);
    it('posts the same financial date in two independent ledgers concurrently and confines drill-down to its owner', async () => {
      // Sales decisions use PostgreSQL's clock even when the worker clock is simulated.
      const clock = await db.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      const initialZone =
        clock[0]!.now.getUTCHours() >= 18 ? 'Etc/GMT+8' : 'UTC';
      const [slotDay] = await db.$queryRaw<{ date: string }[]>`
        SELECT "targetDate" AS date FROM accounting_posting_clock(clock_timestamp()::timestamptz(3), ${initialZone}, '23:30'::time)`;
      const date = slotDay!.date;
      const yearCode = date.slice(0, 4);
      vi.useFakeTimers({ toFake: ['Date'] });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      vi.setSystemTime(new Date(date + 'T10:00:00Z'));
      async function prepare(amount: string) {
        const branch = await db.branch.create({
          data: { code: randomUUID(), name: 'Synthetic parallel branch' },
        });
        const company = await db.legalEntity.create({
          data: { code: randomUUID(), persianName: 'شرکت آزمایشی مستقل' },
        });
        const actor = { ...maker, branchIds: [branch.id] };
        const book = await db.accountingBook.create({
          data: {
            branchId: branch.id,
            legalEntityId: company.id,
            code: '1',
            title: 'Synthetic ledger',
            baseCurrency: 'IRR',
          },
        });
        const call = async (
          action: string,
          payload: Record<string, unknown>,
          expectedVersion?: number,
          who = actor,
        ) =>
          JSON.parse(
            JSON.stringify(
              await service.command(
                book.id,
                action,
                { key: randomUUID(), payload, expectedVersion },
                who,
              ),
            ),
          ) as Record<string, unknown>;
        await call('save-configuration', {
          kind: 'approval-policies',
          code: 'dual',
          title: 'Synthetic independent approval',
          attributes: {
            currency: 'IRR',
            minAmount: '0',
            maxAmount: '',
            permission: 'finance.journal.approve',
          },
        });
        const year = await call('save-configuration', {
          kind: 'fiscal-years',
          code: yearCode,
          title: yearCode,
        });
        const period = await call('save-period', {
          fiscalYearId: year.id,
          startDate: yearCode + '-01-01',
          endDate: yearCode + '-12-31',
        });
        await db.accountingPeriod.update({
          where: { id: String(period.id) },
          data: { isDefault: true },
        });
        const type = await call('save-configuration', {
          kind: 'voucher-types',
          code: '01',
          title: 'Synthetic voucher',
        });
        const account = (level: string, code: string, parentId?: string) =>
          call('save-account', {
            level,
            code,
            parentId,
            title: code,
            nature: 'DEBIT',
          });
        const group = await account('GROUP', '1');
        const general = await account('GENERAL', '11', String(group.id));
        const debit = await account('SUBSIDIARY', '1101', String(general.id));
        const credit = await account('SUBSIDIARY', '1102', String(general.id));
        const batches = [
          { kind: 'SALES_CONTRACT_CONFIRMED', category: 'TRADE', count: 20 },
          { kind: 'SUPPLIER_INVOICE_APPROVED', category: 'TRADE', count: 15 },
          { kind: 'CUSTOMER_RECEIPT', category: 'FUNDS', count: 25 },
          { kind: 'PETTY_CASH_ADVANCE_PAYMENT', category: 'FUNDS', count: 10 },
        ];
        const kinds = batches.map((batch) => batch.kind);
        await call(
          'daily-policy',
          {
            enabled: true,
            automatic: false,
            kinds,
            cutoff: '23:30',
            timeZone: initialZone,
          },
          0,
        );
        const at = new Date(date + 'T10:00:00Z');
        const settings = {
          companyId: company.id,
          automatic: false,
          version: 1,
          cutoff: '23:30',
          timeZone: initialZone,
        };
        // Exercise the posting queue boundary. Source approval workflows have their own integration tests.
        for (const { kind, category, count } of batches) {
          const sale = kind === 'SALES_CONTRACT_CONFIRMED';
          await call(
            'daily-rule',
            {
              code: kind,
              kind,
              currency: 'IRR',
              effectiveFrom: '2020-01-01',
              definition: {
                typeId: type.id,
                ...(sale ? { salesTreatment: 'RECOGNIZED' } : {}),
                lines: [
                  { accountId: debit.id, side: 'debit', component: 'amount' },
                  { accountId: credit.id, side: 'credit', component: 'amount' },
                ],
              },
            },
            0,
          );
          const sources = Array.from({ length: count }, () => ({
            id: randomUUID(),
            recordId: randomUUID(),
            fingerprint: randomUUID(),
          }));
          if (sale) {
            await db.$transaction(async (tx) => {
              await tx.salesContract.createMany({
                data: sources.map(({ recordId }) => ({
                  id: recordId,
                  contractNumber: randomUUID(),
                  branchId: branch.id,
                  legalEntityId: company.id,
                  ownerUserId: actor.userId,
                  customerId: actor.userId,
                  payerCustomerId: actor.userId,
                  status: 'CONFIRMED',
                  confirmedAt: at,
                  customerNameSnapshot: 'Synthetic source',
                  tripType: 'ONE_WAY',
                  originId: randomUUID(),
                  destinationId: randomUUID(),
                  departureDate: at,
                  createIdempotencyKey: randomUUID(),
                  createRequestFingerprint: 'a'.repeat(64),
                })),
              });
              await tx.salesContractPriceComponent.createMany({
                data: sources.map(({ recordId }) => ({
                  contractId: recordId,
                  type: 'BASE',
                  title: 'Synthetic sale',
                  amount,
                  currencyCode: 'IRR',
                })),
              });
            });
            const holder = { client: db } as never;
            const reviews = new SalesFinanceReview(
              holder,
              new ContractCompanyScope(holder, {} as never),
            );
            const storage = new FinanceFiscalStorage();
            const fiscalPeriod = {
              ...(await db.accountingPeriod.findUniqueOrThrow({
                where: { id: String(period.id) },
              })),
              status: 'OPEN' as const,
              yearActive: true,
              code: yearCode,
              title: yearCode,
            };
            const scope = {
              actorId: actor.userId,
              period: fiscalPeriod,
              periods: [fiscalPeriod],
              bookId: book.id,
              bookVersion: 1,
              company: {
                id: company.id,
                code: company.code,
                title: company.persianName,
              },
              companySelection: company.code,
              isAggregate: false,
              issuerCompanyId: company.id,
              issuerCompanyIds: [company.id],
              defaultPeriodId: fiscalPeriod.id,
              mode: 'temporary' as const,
            };
            for (const source of sources)
              await storage.run(scope, () =>
                reviews.decide(
                  source.recordId,
                  {
                    operationId: source.id,
                    action: 'APPROVE',
                    sourceVersion: 1,
                    expectedFinanceVersion: 0,
                  },
                  {
                    ...actor,
                    permissions: [...actor.permissions, 'finance.sale.approve'],
                  },
                ),
              );
            continue;
          }
          await db.$transaction(async (tx) => {
            if (kind === 'CUSTOMER_RECEIPT')
              for (const source of sources) {
                await receiptOwner(
                  tx,
                  input({
                    recordId: source.recordId,
                    requestId: source.recordId,
                    branchId: branch.id,
                    amount,
                    occurredAt: at,
                  }),
                  company.id,
                );
              }
            await tx.financeAccountingEvent.createMany({
              data: sources.map((source) => ({
                ...source,
                sourceKey: kind + ':' + source.id,
                source:
                  kind === 'CUSTOMER_RECEIPT'
                    ? 'SALES'
                    : kind === 'SUPPLIER_INVOICE_APPROVED'
                      ? 'INVOICE'
                      : 'OPERATIONAL',
                requestId: source.recordId,
                kind,
                branchId: branch.id,
                actorId: actor.userId,
                fiscalPeriodId: String(period.id),
                amount,
                currency: 'IRR',
                occurredAt: at,
              })),
            });
            await tx.accountingPostingEffect.createMany({
              data: sources.map((source) => ({
                identity: kind + ':' + source.id,
                bookId: book.id,
                periodId: String(period.id),
                eventId: source.id,
                kind,
                category,
                amount,
                currency: 'IRR',
                sourceVersion: source.fingerprint,
                occurredAt: at,
                approvedAt: at,
                targetDate: date,
                dueAt: new Date(date + 'T23:30:00Z'),
                facts: { branchId: branch.id },
                settings,
              })),
            });
          });
        }
        return {
          actor,
          book,
          call,
          kinds,
          amount,
          settings,
          at,
          periodId: String(period.id),
          accounts: [debit.id, credit.id],
          generalId: general.id,
          typeId: type.id,
        };
      }
      const [closed, open] = await Promise.all([
        prepare('170'),
        prepare('240'),
      ]);
      const ledgers = [closed, open];
      vi.setSystemTime(
        new Date(new Date(date + 'T00:00:00Z').getTime() + 36 * 3600000),
      );
      const journalIds = new Set<string>();
      await Promise.all(
        ledgers.map(async (ledger, index) => {
          for (const category of ['TRADE', 'FUNDS']) {
            const payload = { date, category };
            const draft = await ledger.call('daily-run', payload);
            expect(draft.state).toBe('PREPARED');
            if (category === 'TRADE') {
              await ledger.call(
                'daily-policy',
                {
                  enabled: true,
                  automatic: true,
                  kinds: ledger.kinds,
                  cutoff: '20:00',
                  timeZone: 'Asia/Tehran',
                },
                1,
              );
            }
            const repeated = await ledger.call('daily-run', payload);
            expect(repeated).toMatchObject({
              state: 'PREPARED',
              journalId: draft.journalId,
            });
            const [posted, concurrentReport] = await Promise.all([
              ledger.call(
                'daily-finalize',
                payload,
                Number(repeated.journalVersion),
                { ...ledger.actor, userId: checkerId },
              ),
              db.$transaction(
                (tx) =>
                  readAccountBrowser(
                    tx,
                    ledger.book.id,
                    ledger.periodId,
                    date,
                    date,
                    {
                      axis: 'SUBSIDIARY',
                      selectedKey: String(ledger.accounts[0]),
                      export: 'true',
                      exportScope: 'all',
                    },
                  ),
                { isolationLevel: 'RepeatableRead' },
              ),
            ]);
            const alreadyPosted = category === 'TRADE' ? 0 : 35;
            expect([alreadyPosted, alreadyPosted + 35]).toContain(
              concurrentReport.lines.length,
            );
            expect(posted).toMatchObject({ state: 'POSTED', posted: 35 });
            const journal = await db.accountingJournal.findUniqueOrThrow({
              where: { id: String(posted.journalId) },
              include: { lines: true },
            });
            journalIds.add(journal.id);
            if (category === 'TRADE') {
              await ledger.call(
                'daily-policy',
                {
                  enabled: true,
                  automatic: true,
                  kinds: ledger.kinds,
                  cutoff: '19:45',
                  timeZone: 'Asia/Tehran',
                },
                2,
              );
              const reread = await db.accountingJournal.findUniqueOrThrow({
                where: { id: journal.id },
                include: { lines: true },
              });
              expect(reread.version).toBe(journal.version);
              expect(reread.documentDate).toBe(date);
              expect(reread.status).toBe('POSTED');
              expect(new Set(reread.lines.map((l) => l.id))).toEqual(
                new Set(journal.lines.map((l) => l.id)),
              );
            }
            expect(journal.bookId).toBe(ledger.book.id);
            expect(journal.documentDate).toBe(date);
            expect(journal.lines).toHaveLength(70);
            expect(new Set(journal.lines.map((l) => l.accountId))).toEqual(
              new Set(ledger.accounts),
            );
            const effects = await db.accountingPostingEffect.findMany({
              where: { slot: { journalId: journal.id } },
              include: { lines: { include: { line: true } } },
            });
            expect(effects).toHaveLength(35);
            const byKind = Object.fromEntries(
              ledger.kinds.map((kind) => [
                kind,
                effects.filter((effect) => effect.kind === kind).length,
              ]),
            );
            expect(Object.values(byKind)).toEqual(
              category === 'TRADE' ? [20, 15, 0, 0] : [0, 0, 25, 10],
            );
            const sourceIds = new Set(
              effects.map((e) => e.eventId ?? e.saleDecisionId),
            );
            expect(sourceIds.has(null)).toBe(false);
            expect(sourceIds.size).toBe(35);
            for (const effect of effects) {
              expect(effect.settings).toEqual(ledger.settings);
              expect(effect.occurredAt).toEqual(ledger.at);
              expect(effect.targetDate).toBe(date);
              expect(effect.lines).toHaveLength(2);
              expect(
                effect.lines.every((row) => row.line.journalId === journal.id),
              ).toBe(true);
              const debit = effect.lines.reduce(
                (a, r) => a + BigInt(r.line.debit.toString()),
                0n,
              );
              const credit = effect.lines.reduce(
                (a, r) => a + BigInt(r.line.credit.toString()),
                0n,
              );
              expect([debit, credit]).toEqual([
                BigInt(ledger.amount),
                BigInt(ledger.amount),
              ]);
            }
            await expect(
              service.dailyPosting(ledger.book.id, ledgers[1 - index]!.actor, {
                id: effects[0]!.id,
              }),
            ).rejects.toThrow();
          }
        }),
      );
      expect(journalIds.size).toBe(4);
      for (const ledger of ledgers) {
        expect(
          await db.accountingPostingSlot.count({
            where: { bookId: ledger.book.id, documentDate: date },
          }),
        ).toBe(2);
      }
      const period = await db.accountingPeriod.findUniqueOrThrow({
        where: { id: closed.periodId },
      });
      const bridge = await closed.call('save-account', {
        level: 'SUBSIDIARY',
        code: '1103',
        parentId: closed.generalId,
        title: 'Synthetic closing account',
        nature: 'ANY',
        permanent: true,
      });
      const closing = {
        operation: 'year-end-final',
        periodId: period.id,
        typeId: closed.typeId,
        retainedAccountId: bridge.id,
        documentDate: period.endDate,
        fxCarryPolicy: 'HISTORICAL_LOTS',
      };
      const preview = await closed.call('year-end-preview', closing);
      let final = await closed.call('year-end-final', {
        ...closing,
        checksum: preview.checksum,
      });
      final = await closed.call(
        'submit',
        { id: final.id },
        Number(final.version),
      );
      final = await closed.call(
        'approve',
        { id: final.id },
        Number(final.version),
        {
          ...closed.actor,
          userId: checkerId,
        },
      );
      await closed.call('post', { id: final.id }, Number(final.version));
      await closed.call('close-period', { id: period.id }, period.version);
      const nextYear = String(Number(yearCode) + 1);
      const nextFiscal = await closed.call('save-configuration', {
        kind: 'fiscal-years',
        code: nextYear,
        title: nextYear,
      });
      await closed.call('save-period', {
        fiscalYearId: nextFiscal.id,
        startDate: nextYear + '-01-01',
        endDate: nextYear + '-12-31',
      });
      function queueReceipt(ledger: typeof closed, targetDate: string) {
        const occurredAt = new Date(targetDate + 'T10:00:00Z');
        const sourceKey = randomUUID();
        return db.$transaction(async (tx) => {
          const receipt = input({
            branchId: ledger.book.branchId,
            amount: '110',
            occurredAt,
          });
          await receiptOwner(tx, receipt, ledger.settings.companyId);
          const event = await tx.financeAccountingEvent.create({
            data: {
              sourceKey,
              fingerprint: sourceKey,
              source: 'SALES',
              kind: 'CUSTOMER_RECEIPT',
              recordId: receipt.recordId,
              requestId: receipt.requestId,
              branchId: ledger.book.branchId,
              actorId: ledger.actor.userId,
              fiscalPeriodId: ledger.periodId,
              amount: '110',
              currency: 'IRR',
              occurredAt: occurredAt,
            },
          });
          return tx.accountingPostingEffect.create({
            data: {
              identity: sourceKey,
              bookId: ledger.book.id,
              periodId: ledger.periodId,
              eventId: event.id,
              kind: event.kind,
              category: 'FUNDS',
              amount: event.amount,
              currency: event.currency,
              sourceVersion: event.fingerprint,
              occurredAt: event.occurredAt,
              approvedAt: occurredAt,
              targetDate,
              dueAt: new Date(targetDate + 'T23:30:00Z'),
              facts: { branchId: ledger.book.branchId },
              settings: ledger.settings,
            },
          });
        });
      }
      // Replay delayed delivery to the closed period while independently approving a healthy book.
      const healthyDate =
        date === period.startDate ? period.endDate : period.startDate;
      vi.setSystemTime(new Date(period.endDate + 'T23:59:59Z'));
      const [effect, healthyEffect] = await Promise.all([
        queueReceipt(closed, date),
        queueReceipt(open, healthyDate),
      ]);
      const healthyRun = { date: healthyDate, category: 'FUNDS' };
      const ready = await open.call('daily-run', healthyRun);
      expect(ready).toMatchObject({ state: 'PREPARED', prepared: 1 });
      const [blocked, healthy] = await Promise.all([
        closed.call('daily-run', { date, category: 'FUNDS' }),
        open.call('daily-finalize', healthyRun, Number(ready.journalVersion), {
          ...open.actor,
          userId: checkerId,
        }),
      ]);
      expect(blocked).toMatchObject({
        state: 'BLOCKED',
        selected: 1,
        failed: 1,
        posted: 0,
      });
      expect(healthy).toMatchObject({
        state: 'POSTED',
        posted: 1,
        failed: 0,
      });
      const healthyLines = await db.accountingPostingLine.findMany({
        where: { effectId: healthyEffect.id },
        include: { line: true },
      });
      expect(healthyLines).toHaveLength(2);
      expect(
        healthyLines.every(
          (entry) => entry.line.journalId === healthy.journalId,
        ),
      ).toBe(true);
      expect(
        healthyLines
          .map((entry) => [
            entry.line.debit.toString(),
            entry.line.credit.toString(),
          ])
          .sort(),
      ).toEqual([
        ['0', '110'],
        ['110', '0'],
      ]);
      expect(
        await db.accountingPostingEffect.findUniqueOrThrow({
          where: { id: effect.id },
          include: { lines: true },
        }),
      ).toMatchObject({
        state: 'BLOCKED',
        periodId: period.id,
        occurredAt: closed.at,
        approvedAt: closed.at,
        targetDate: date,
        nextDate: null,
        nextDueAt: null,
        slotId: null,
        lines: [],
      });
      expect(
        await db.accountingJournal.count({ where: { bookId: closed.book.id } }),
      ).toBe(3); // Two daily journals and the posted closing journal.
    }, 120000);
  },
);
