import { describe, expect, it, vi } from 'vitest';
import type {
  AuthenticatedActor,
  FinanceFiscalRequestV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import type { DatabaseService } from '../../database/database.service';
import type { HrPayrollFinancePublicService } from '../../hr/hr-payroll-finance-public.service';
import type { MasterProcurementDirectory } from '../../master-data/master-procurement-directory';
import { FinanceFiscalStorage } from '../fiscal-context/finance-fiscal-storage';
import { FinancePayrollService } from './finance-payroll.service';
import {
  advanceReversal,
  assertAdvancePayee,
  assertAdvancePayment,
  readAdvance,
} from './employee-advance-actions';

const { owner, record } = vi.hoisted(() => ({
  owner: vi.fn(),
  record: vi.fn(),
}));
vi.mock('../../customers/accounting-owner.directory', () => ({
  accountingOwner: owner,
}));
vi.mock('../accounting/financial-event.public', () => ({
  recordFinancialEvent: record,
}));

const approvedAt = new Date('2025-11-03T11:00:00Z');
const paidAt = new Date('2025-11-05T07:30:00Z');
const amount = new Prisma.Decimal('10000000000000001');
const branchId = 'branch';
const bookId = 'book';
const requestId = 'advance';
const actor: AuthenticatedActor = {
  userId: 'cashier',
  sessionId: 'session',
  permissions: ['finance.read', 'finance.payment.create'],
  branchIds: [branchId],
};

describe('shared operational action endpoint', () => {
  const command = {
    operationId: '4c2b1410-d696-44fd-a5a2-f438532c06d5',
    expectedVersion: 4,
    reason: 'Synthetic rejection',
  };
  const id = 'a0688bc6-7434-492c-98ad-8348249f7de8';
  const manager: AuthenticatedActor = {
    ...actor,
    permissions: [
      ...actor.permissions,
      'finance.request.manage',
      'finance.journal.reverse',
    ],
  };
  function serviceFor(kind: string) {
    const findFirst = vi.fn().mockResolvedValue({ kind });
    const database = {
      client: { financeOperationalRequest: { findFirst } },
    } as unknown as DatabaseService;
    return {
      findFirst,
      service: new FinancePayrollService(
        database,
        {} as HrPayrollFinancePublicService,
      ),
    };
  }
  it('keeps new actions out of every legacy request and blocks manual resubmission of advances', async () => {
    const legacy = serviceFor('PAYROLL');
    for (const action of ['CANCEL', 'PAYMENT_FAILED', 'REVERSE'])
      await expect(
        legacy.service.action(id, { ...command, action }, manager),
      ).rejects.toMatchObject({ status: 400 });
    const { service } = serviceFor('EMPLOYEE_ADVANCE');
    await expect(
      service.action(id, { ...command, action: 'RESUBMIT' }, manager),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('requires a documented decision and both payment and reversal permissions before opening a case', async () => {
    const { service, findFirst } = serviceFor('EMPLOYEE_ADVANCE');
    for (const action of ['CANCEL', 'PAYMENT_FAILED', 'REVERSE'])
      await expect(
        service.action(id, { ...command, action, reason: '  ' }, manager),
      ).rejects.toMatchObject({ status: 400 });
    for (const denied of ['finance.payment.create', 'finance.journal.reverse'])
      await expect(
        service.action(
          id,
          { ...command, action: 'REVERSE' },
          {
            ...manager,
            permissions: manager.permissions.filter((p) => p !== denied),
          },
        ),
      ).rejects.toMatchObject({ status: 403 });
    expect(findFirst).not.toHaveBeenCalled();
  });
  it('cannot bypass the designated bank payee by selecting a cash method for a bank account', async () => {
    const period = {
      id: 'period',
      bookId,
      version: 1,
      status: 'OPEN',
      yearActive: true,
      isDefault: true,
      fiscalYear: { active: true },
      startDate: '2025-01-01',
      endDate: '2025-12-31',
    };
    const row = {
      id,
      kind: 'EMPLOYEE_ADVANCE',
      branchId,
      fiscalPeriodId: period.id,
      amount,
      currencyCode: 'IRR',
      requesterId: 'applicant',
      payrollEmployeeId: 'employee',
      version: 4,
      status: 'APPROVED',
      sourceVersion: 1,
      employeeAdvance: { companyId: 'company', approvedAt },
      fiscalPeriod: { book: { legalEntityId: 'company' } },
      revisions: [
        { remainingAmount: amount, cumulativePaid: new Prisma.Decimal(0) },
      ],
    };
    const designation = vi.fn().mockResolvedValue(null);
    const client = {
      $queryRaw: vi.fn(),
      $transaction: (run: (tx: unknown) => Promise<void>): Promise<void> =>
        run(client),
      financeOperationalRequest: {
        findFirst: async () => row,
        findUniqueOrThrow: async () => row,
      },
      financeOperationalRevision: { findUnique: async () => null },
      accountingPeriod: {
        findFirst: async () => period,
        findUnique: async () => period,
      },
      financeSettlementAccount: {
        findFirst: async () => ({
          id,
          branchId,
          kind: 'BANK',
          currencyCode: 'IRR',
        }),
      },
      financePayeeDesignation: { findFirst: designation },
    };
    const service = new FinancePayrollService(
      { client } as unknown as DatabaseService,
      {} as HrPayrollFinancePublicService,
      undefined,
      undefined,
      {
        activeOutgoingPaymentMethod: async () => ({
          id,
          name: 'Cash',
          channel: 'CASH',
        }),
      } as unknown as MasterProcurementDirectory,
    );
    const scope = {
      bookId,
      actorId: actor.userId,
      period,
      mode: 'default',
    } as unknown as FinanceFiscalRequestV1;
    await expect(
      new FinanceFiscalStorage().run(scope, () =>
        service.action(
          id,
          {
            ...command,
            action: 'PAY',
            accountId: id,
            methodId: id,
            paidAmount: '100',
            transferAt: paidAt.toISOString(),
            paymentReference: 'test',
          },
          actor,
        ),
      ),
    ).rejects.toThrow('ذی‌نفع شخصی');
    expect(designation.mock.calls[0]?.[0].where).toMatchObject({
      operationalId: id,
      bookId,
      book: { branchId },
    });
  });
});

describe('employee advance scope and receipt controls', () => {
  it('requires the actor and original company book even for carried balances', async () => {
    const request = { id: requestId, kind: 'EMPLOYEE_ADVANCE', branchId };
    const findFirst = vi.fn().mockResolvedValue({
      employeeAdvance: { companyId: 'company' },
      fiscalPeriod: { book: { legalEntityId: 'company' } },
    });
    const tx = {
      financeOperationalRequest: { findFirst },
    } as unknown as Prisma.TransactionClient;
    const scope = {
      bookId,
      actorId: actor.userId,
      period: { bookId, id: 'later-year' },
    } as FinanceFiscalRequestV1;
    const storage = new FinanceFiscalStorage();
    const read = () => readAdvance(tx, request, actor);
    await expect(read()).rejects.toThrow();
    await expect(
      storage.run({ ...scope, isAggregate: true }, read),
    ).rejects.toThrow();
    await expect(
      storage.run({ ...scope, actorId: 'other' }, read),
    ).rejects.toThrow();
    expect(findFirst).not.toHaveBeenCalled();
    await expect(storage.run(scope, read)).resolves.toMatchObject({ bookId });
    expect(findFirst.mock.calls[0]?.[0].where.fiscalPeriod).toEqual({
      bookId,
      book: { active: true, branchId },
    });
    findFirst.mockResolvedValueOnce({
      employeeAdvance: { companyId: 'different' },
      fiscalPeriod: { book: { legalEntityId: 'company' } },
    });
    await expect(storage.run(scope, read)).rejects.toThrow();
  });

  it('checks the designated active individual in the current branch and book', async () => {
    const findFirst = vi.fn().mockResolvedValue({ customerId: 'person' });
    const tx = {
      $queryRaw: vi.fn(),
      accountingDetail: { findFirst },
    } as unknown as Prisma.TransactionClient;
    await expect(
      assertAdvancePayee(tx, undefined, bookId, branchId),
    ).rejects.toThrow();
    expect(findFirst).not.toHaveBeenCalled();
    owner.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'person' });
    await expect(
      assertAdvancePayee(tx, 'detail', bookId, branchId),
    ).rejects.toThrow();
    await assertAdvancePayee(tx, 'detail', bookId, branchId);
    expect(findFirst.mock.calls[0]?.[0].where).toEqual({
      id: 'detail',
      bookId,
      active: true,
    });
    expect(owner).toHaveBeenCalledWith(tx, 'person', branchId, false);
  });

  it('preserves exact rials and rejects future, pre-approval, fractional and replayed transfers', async () => {
    const findMany = vi.fn().mockResolvedValue([{ paymentReference: 'a ۱۲٣' }]);
    const tx = {
      financeOperationalRevision: { findMany },
    } as unknown as Prisma.TransactionClient;
    const pay = (reference: string, value = amount, at = paidAt) =>
      assertAdvancePayment(tx, requestId, value, at, approvedAt, reference);
    await pay('a124');
    await expect(pay(' A１２3 ')).rejects.toThrow();
    await expect(pay('\u200c')).rejects.toThrow();
    await expect(pay('new', amount.add('0.01'))).rejects.toThrow();
    await expect(
      pay('new', amount, new Date(+approvedAt - 1)),
    ).rejects.toThrow();
    await expect(
      pay('new', amount, new Date(Date.now() + 60000)),
    ).rejects.toThrow();
    expect(findMany.mock.calls[0]?.[0].where).toEqual({
      requestId,
      action: 'PAY',
    });
  });
});

describe('employee advance compensation', () => {
  function fixture(journal?: object, daily = false) {
    record.mockClear();
    const findUnique = vi.fn().mockResolvedValue(null);
    const findEvent = vi.fn().mockResolvedValue({
      amount,
      currency: 'IRR',
      settlementAccountId: 'account',
      journalId: journal && !daily ? 'journal' : null,
      postingEffect: daily ? { slot: { journalId: 'journal' } } : null,
    });
    const tx = {
      $queryRaw: vi.fn(),
      financeOperationalRevision: {
        findFirst: vi.fn().mockResolvedValue({
          paidAmount: amount,
          transferAt: paidAt,
          accountId: 'account',
        }),
        findUnique,
      },
      financeAccountingEvent: { findFirst: findEvent },
      accountingJournal: { findFirst: vi.fn().mockResolvedValue(journal) },
    } as unknown as Prisma.TransactionClient;
    const reverse = () =>
      advanceReversal(tx, requestId, branchId, bookId, 'payment');
    return { tx, findUnique, findEvent, reverse };
  }

  it('appends a distinct compensating event even before the original journal has a rule', async () => {
    const { tx, findEvent, reverse } = fixture();
    const result = await reverse();
    expect(findEvent.mock.calls[0]?.[0].where).toMatchObject({
      requestId,
      branchId,
      fiscalPeriod: { bookId },
      kind: 'EMPLOYEE_ADVANCE_PAYMENT',
      sourceKey: 'OPERATIONAL:payment',
      amount,
      occurredAt: paidAt,
    });
    const reversedAt = new Date();
    await result.record('reversal', actor.userId, reversedAt);
    expect(record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        kind: 'EMPLOYEE_ADVANCE_REVERSAL',
        source: 'OPERATIONAL',
        recordId: 'reversal',
        requestId,
        branchId,
        actorId: actor.userId,
        occurredAt: reversedAt,
        amount: '10000000000000001',
        currency: 'IRR',
        settlementAccountId: 'account',
      }),
    );
  });

  it('refuses repeat reversals, mismatched sources and an incomplete journal reversal', async () => {
    const { findUnique, findEvent, reverse } = fixture({
      status: 'POSTED',
      reversal: { status: 'DRAFT' },
    });
    findUnique.mockResolvedValueOnce({ id: 'previous-reversal' });
    await expect(reverse()).rejects.toThrow();
    expect(findEvent).not.toHaveBeenCalled();
    findEvent.mockResolvedValueOnce(null);
    await expect(reverse()).rejects.toThrow();
    await expect(reverse()).rejects.toThrow();
    expect(record).not.toHaveBeenCalled();
  });

  it('does not compensate a cancelled or already reversed journal twice', async () => {
    for (const daily of [false, true]) {
      for (const journal of [
        { status: 'CANCELLED' },
        { status: 'POSTED', reversal: { status: 'POSTED' } },
      ]) {
        const reversal = await fixture(journal, daily).reverse();
        await reversal.record('reversal', actor.userId, new Date());
        expect(record).not.toHaveBeenCalled();
      }
    }
  });
});
