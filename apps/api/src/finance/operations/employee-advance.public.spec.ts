import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import type {
  AuthenticatedActor,
  EmployeeAdvancePaymentRequestV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import { describe, expect, it, vi } from 'vitest';
import type { DatabaseService } from '../../database/database.service';
import type { HrWorkbenchRequestUnits } from '../../hr/hr-workbench-request-units';
import type { AccountingCompanyScope } from '../accounting/accounting-company-scope';
import {
  receiveApprovedAdvance,
  validateAdvanceApproval,
} from './employee-advance-intake';
import { advanceMonthRange } from './employee-advance-result';
import {
  FinanceEmployeeAdvancePublicService,
  projectEmployeeAdvanceResult,
} from './employee-advance.public';

const scope = {
  companyId: randomUUID(),
  branchId: randomUUID(),
  employeeId: randomUUID(),
};
const actor: AuthenticatedActor = {
  userId: randomUUID(),
  permissions: ['hr.approve', 'hr.manage', 'hr.sensitive'],
  branchIds: [scope.branchId],
  sessionId: randomUUID(),
};
const requestId = randomUUID();
const source: EmployeeAdvancePaymentRequestV1 = {
  ...scope,
  requestId,
  trackingNumber: 'TEST-ADV',
  requesterUserId: randomUUID(),
  branchName: 'Test branch',
  organizationUnitId: randomUUID(),
  requestedAmount: '999999999999999999',
  approvedAmount: '9007199254740993',
  currencyCode: 'IRR',
  requestedAt: '2025-03-19T00:00:00Z',
  approvedAt: '2025-03-20T10:00:00Z',
  approvedByUserId: actor.userId,
  approvedByName: 'Test HR',
  sourceVersion: 2,
  status: 'APPROVED',
  deliveryKey: 'advance-finance:' + requestId,
  idempotencyKey: randomUUID(),
};
const id = randomUUID();
const amount = new Prisma.Decimal(source.approvedAmount);
const row = {
  id,
  kind: 'EMPLOYEE_ADVANCE',
  requesterId: source.requesterUserId,
  branchId: scope.branchId,
  payrollEmployeeId: scope.employeeId,
  amount,
  currencyCode: 'IRR',
  employeeAdvance: {
    requestId: id,
    workbenchRequestId: requestId,
    companyId: scope.companyId,
  },
} as Parameters<typeof projectEmployeeAdvanceResult>[0];
const payment = {
  id: randomUUID(),
  requestId: id,
  actorId: randomUUID(),
  action: 'PAY',
  version: 4,
  toStatus: 'PAID',
  paidAmount: amount,
  cumulativePaid: amount,
  paymentReference: 'TEST-REF',
  transferAt: new Date('2025-03-20T20:30:00Z'),
} as Parameters<typeof projectEmployeeAdvanceResult>[1];
const reversal = {
  ...payment,
  id: randomUUID(),
  action: 'REVERSE',
  toStatus: 'CANCELLED',
  version: 5,
  paidAmount: null,
  cumulativePaid: new Prisma.Decimal(0),
  reversesPaymentId: payment.id,
  createdAt: new Date('2025-04-21T02:05:00Z'),
  reason: 'Test return',
};
function fixture() {
  const findFirst = vi.fn().mockResolvedValue({ ...row, revisions: [payment] });
  const findMany = vi.fn().mockResolvedValue([]);
  const db = {
    client: {
      financeOperationalRequest: { findFirst },
      financeOperationalRevision: { findMany },
    },
  };
  const companies = {
    current: vi.fn().mockResolvedValue({
      isAggregate: false,
      company: { id: scope.companyId },
    }),
  };
  const service = new FinanceEmployeeAdvancePublicService(
    db as unknown as DatabaseService,
    companies as unknown as AccountingCompanyScope,
    {} as HrWorkbenchRequestUnits,
  );
  return { service, findFirst, findMany, companies };
}

describe('approved advance server boundary', () => {
  it.each(['employee', 'code', 'unit', 'unitId'])(
    'requires an unambiguous HR mapping for %s',
    async (duplicate) => {
      const employee = {
        id: source.employeeId,
        userId: source.requesterUserId,
        unit: 'Test',
        name: 'Test employee',
      };
      const staff = {
        ...employee,
        personnelCode: 'X-1',
        branchId: scope.branchId,
      };
      const unit = {
        id: duplicate === 'unitId' ? randomUUID() : source.organizationUnitId,
        name: 'Test',
      };
      const units = {
        lockEmployee: vi.fn(),
        lock: vi.fn(),
        members: async () =>
          duplicate === 'employee' ? [employee, employee] : [employee],
        list: async () =>
          duplicate === 'unit' ? [unit, { ...unit, id: randomUUID() }] : [unit],
      };
      const tx = {
        $queryRaw: vi.fn(),
        financeEmployeeAdvance: { findMany: async () => [] },
        hrEmployee: {
          findMany: async () =>
            duplicate === 'code' ? [staff, staff] : [staff],
        },
        financeOperationalRequest: { create: vi.fn() },
      };
      await expect(
        receiveApprovedAdvance(
          tx as unknown as Prisma.TransactionClient,
          requestId,
          { readApproved: async () => source },
          actor,
          { id: scope.companyId, title: 'Test' },
          units as unknown as HrWorkbenchRequestUnits,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(tx.financeOperationalRequest.create).not.toHaveBeenCalled();
    },
  );
  it('accepts a frozen whole-rial snapshot and distinguishes changed approvals from transport retries', () => {
    const read = (change: Partial<EmployeeAdvancePaymentRequestV1>) =>
      validateAdvanceApproval(
        { ...source, ...change },
        requestId,
        actor,
        scope.companyId,
      );
    expect(read({}).approvedAmount).toBe('9007199254740993');
    expect(read({ idempotencyKey: randomUUID() }).fingerprint).toBe(
      read({}).fingerprint,
    );
    expect(read({ approvedAmount: '10' }).fingerprint).not.toBe(
      read({}).fingerprint,
    );
  });
  it.each([
    { deliveryKey: 'advance-finance:' + randomUUID() },
    { status: 'REJECTED' },
    { approvedByUserId: randomUUID() },
    { requesterUserId: actor.userId },
    { branchId: randomUUID() },
    { companyId: randomUUID() },
    { approvedAmount: '0' },
    { approvedAmount: '1.2' },
    { requestedAmount: '1' },
    { currencyCode: 'USD' },
    { sourceVersion: 0 },
    { requestedAt: '2025-02-31T12:30:00Z' },
    { approvedAt: '2025-01-01T10:00:00Z' },
  ])('refuses invalid evidence %o', (change) => {
    expect(() =>
      validateAdvanceApproval(
        { ...source, ...change } as EmployeeAdvancePaymentRequestV1,
        requestId,
        actor,
        scope.companyId,
      ),
    ).toThrow();
  });
  it('refuses a missing approval, insufficient privileges, and aggregate scope before writing', async () => {
    expect(() =>
      validateAdvanceApproval(null, requestId, actor, scope.companyId),
    ).toThrow(ForbiddenException);
    const { service, companies } = fixture();
    const reader = { readApproved: vi.fn() };
    await expect(
      service.submitApprovedAdvance(requestId, reader, {
        ...actor,
        permissions: ['hr.manage'],
      }),
    ).rejects.toThrow(ForbiddenException);
    companies.current.mockResolvedValue({ isAggregate: true, company: null });
    await expect(
      service.submitApprovedAdvance(requestId, reader, actor),
    ).rejects.toThrow(ForbiddenException);
    expect(reader.readApproved).not.toHaveBeenCalled();
  });
});

describe('durable employee advance events', () => {
  it.each([
    ['CREATE', 'NEW', 'PENDING_PAYMENT', 'status-changed'],
    ['APPROVE', 'APPROVED', 'PENDING_PAYMENT', 'status-changed'],
    [
      'CORRECTION_REQUIRED',
      'CORRECTION_REQUIRED',
      'PENDING_PAYMENT',
      'status-changed',
    ],
    ['REJECT', 'REJECTED', 'PAYMENT_FAILED', 'status-changed'],
    ['PAYMENT_FAILED', 'APPROVED', 'PAYMENT_FAILED', 'payment-failed'],
    ['CANCEL', 'CANCELLED', 'REVERSED', 'payment-reversed'],
  ])(
    'keeps %s distinct from confirmed money movements',
    (action, toStatus, paymentStatus, event) => {
      const result = projectEmployeeAdvanceResult(row, {
        ...payment,
        action,
        toStatus,
        createdAt: new Date(),
        paidAmount: null,
        cumulativePaid: new Prisma.Decimal(0),
      });
      expect(result).toMatchObject({
        paymentStatus,
        workflowStatus: toStatus,
        eventType: 'finance.employee-advance.' + event + '.v1',
        paidAmount: '0',
      });
      expect(result).not.toHaveProperty('paymentId');
    },
  );
  it('distinguishes confirmed partial transfers from completion of the request', () => {
    expect(
      projectEmployeeAdvanceResult(row, {
        ...payment,
        paidAmount: new Prisma.Decimal(7),
        cumulativePaid: new Prisma.Decimal(7),
        toStatus: 'PAYING',
      }),
    ).toMatchObject({
      paymentStatus: 'PENDING_PAYMENT',
      eventType: 'finance.employee-advance.payment-completed.v1',
      paidAmount: '7',
    });
    expect(projectEmployeeAdvanceResult(row, payment)).toMatchObject({
      paymentStatus: 'PAID',
      paidAmount: source.approvedAmount,
    });
  });
  it('allows only a matching earlier PAY as the basis for a reversal', () => {
    expect(() => projectEmployeeAdvanceResult(row, reversal)).toThrow();
    expect(() =>
      projectEmployeeAdvanceResult(row, reversal, {
        ...payment,
        requestId: randomUUID(),
      }),
    ).toThrow();
    expect(projectEmployeeAdvanceResult(row, reversal, payment)).toMatchObject({
      eventId: reversal.id,
      paymentId: payment.id,
      paidAmount: source.approvedAmount,
      cumulativePaidAmount: '0',
      reversedAt: reversal.createdAt.toISOString(),
      paidAt: payment.transferAt!.toISOString(),
    });
  });
  it('limits personal status to the authorized requester without banking or audit fields', async () => {
    const { service, findFirst } = fixture();
    const self = { ...actor, userId: source.requesterUserId, permissions: [] };
    const result = await service.getAdvanceStatus(requestId, self);
    expect(findFirst.mock.calls[0]![0].where).toMatchObject({
      branchId: { in: [source.branchId] },
      requesterId: self.userId,
      employeeAdvance: {
        companyId: scope.companyId,
        workbenchRequestId: requestId,
      },
    });
    for (const key of [
      'paymentReference',
      'paidByUserId',
      'financeRequestId',
      'eventId',
      'paymentId',
      'reversalReason',
    ])
      expect(result).not.toHaveProperty(key);
    await expect(
      service.listPaymentResults(requestId, 0, self),
    ).rejects.toThrow(ForbiddenException);
  });
  it('supports ordered per-request replay without duplicating already acknowledged versions', async () => {
    const { service, findFirst } = fixture();
    const results = await service.listPaymentResults(requestId, 3, actor);
    expect(results[0]!.eventId).toBe(payment.id);
    expect(findFirst.mock.calls[0]![0].include.revisions).toMatchObject({
      where: { version: { gt: 3 } },
      orderBy: { version: 'asc' },
    });
  });
});

describe('employee payroll projection', () => {
  it('uses the exact Tehran midnight and rolls over Jalali leap years', () => {
    const first = advanceMonthRange('1404-01');
    expect(first.from).toBe('2025-03-20T20:30:00.000Z');
    expect(advanceMonthRange('1403-12').to).toBe(first.from);
    expect(advanceMonthRange('1405-10').to).toBe(
      advanceMonthRange('1405-11').from,
    );
    expect(() => advanceMonthRange('1405-13')).toThrow();
  });
  it('sums exact transfer amounts separately from reversals recorded during this month', async () => {
    const { service, findMany } = fixture();
    const input = { ...scope, period: '1404-01' };
    const movement = { ...payment, request: row };
    findMany.mockResolvedValueOnce([
      movement,
      { ...movement, id: randomUUID(), paidAmount: new Prisma.Decimal(7) },
    ]);
    expect(await service.getMonthlyPaidTotal(input, actor)).toMatchObject({
      paidAmount: '9007199254741000',
      reversedAmount: '0',
      netAmount: '9007199254741000',
    });
    const where = findMany.mock.calls[0]![0].where;
    expect(where.request).toMatchObject({
      branchId: scope.branchId,
      payrollEmployeeId: scope.employeeId,
      employeeAdvance: { companyId: scope.companyId },
    });
    expect(where.OR[0].transferAt.gte.toISOString()).toBe(
      advanceMonthRange(input.period).from,
    );
    expect(where.OR[1].createdAt).toEqual(where.OR[0].transferAt);
    findMany.mockResolvedValueOnce([
      { ...reversal, request: row, reversesPayment: payment },
    ]);
    expect(
      await service.getMonthlyPaidTotal({ ...input, period: '1404-02' }, actor),
    ).toMatchObject({
      paidAmount: '0',
      reversedAmount: source.approvedAmount,
      netAmount: '-' + source.approvedAmount,
    });
  });
  it('refuses other branches, companies and non-sensitive HR callers', async () => {
    const { service, findMany } = fixture();
    const input = { ...scope, period: '1404-01' };
    await expect(
      service.getMonthlyPaidTotal({ ...input, branchId: randomUUID() }, actor),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.getMonthlyPaidTotal({ ...input, companyId: randomUUID() }, actor),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.getMonthlyPaidTotal(input, {
        ...actor,
        permissions: ['hr.read'],
      }),
    ).rejects.toThrow(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });
});
