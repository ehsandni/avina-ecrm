import { BadRequestException, ConflictException } from '@nestjs/common';
import type { EmployeeAdvancePaymentResultV1 } from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { reportMonth } from '../accounting/accounting-report-calendar';
import { financeFiscalUtcRange } from '../fiscal-context/finance-fiscal-storage';

export const EMPLOYEE_ADVANCE_KIND = 'EMPLOYEE_ADVANCE';

type Row = Prisma.FinanceOperationalRequestGetPayload<{
  include: { employeeAdvance: true };
}>;
type Revision = Prisma.FinanceOperationalRevisionGetPayload<null>;

/** Internal projection for authorized queries and the transactional delivery worker. */
export function projectEmployeeAdvanceResult(
  row: Row,
  revision: Revision,
  originalPayment?: Revision | null,
): EmployeeAdvancePaymentResultV1 {
  const link = row.employeeAdvance;
  if (
    !link ||
    row.kind !== EMPLOYEE_ADVANCE_KIND ||
    row.currencyCode !== 'IRR' ||
    !row.payrollEmployeeId ||
    revision.requestId !== row.id ||
    link.requestId !== row.id
  )
    throw new ConflictException('اطلاعات این ثبت متفاوت است.');
  const reversed = revision.action === 'REVERSE';
  const cancelled = revision.action === 'CANCEL';
  const failed = revision.action === 'PAYMENT_FAILED';
  const payment = reversed
    ? originalPayment
    : revision.action === 'PAY'
      ? revision
      : null;
  if (
    (reversed &&
      (!payment ||
        revision.reversesPaymentId !== payment.id ||
        payment.version >= revision.version)) ||
    (payment &&
      (payment.requestId !== row.id ||
        payment.action !== 'PAY' ||
        !payment.transferAt ||
        !payment.paidAmount?.isInteger() ||
        !payment.paidAmount.gt(0) ||
        !payment.paymentReference ||
        !['PAYING', 'PAID'].includes(payment.toStatus)))
  )
    throw new ConflictException('اطلاعات این ثبت متفاوت است.');

  const result: EmployeeAdvancePaymentResultV1 = {
    eventId: revision.id,
    eventType:
      reversed || cancelled
        ? 'finance.employee-advance.payment-reversed.v1'
        : failed
          ? 'finance.employee-advance.payment-failed.v1'
          : payment
            ? 'finance.employee-advance.payment-completed.v1'
            : 'finance.employee-advance.status-changed.v1',
    requestId: link.workbenchRequestId,
    financeRequestId: row.id,
    employeeId: row.payrollEmployeeId,
    requesterUserId: row.requesterId,
    companyId: link.companyId,
    branchId: row.branchId,
    approvedAmount: row.amount.toFixed(),
    currencyCode: 'IRR',
    paymentStatus:
      reversed || cancelled
        ? 'REVERSED'
        : failed || revision.action === 'REJECT'
          ? 'PAYMENT_FAILED'
          : revision.toStatus === 'PAID'
            ? 'PAID'
            : 'PENDING_PAYMENT',
    workflowStatus: revision.toStatus,
    paidAmount: payment?.paidAmount?.toFixed() ?? '0',
    cumulativePaidAmount: revision.cumulativePaid.toFixed(),
    version: revision.version,
  };
  if (payment) {
    result.paymentId = payment.id;
    result.paidAt = payment.transferAt!.toISOString();
    result.paidByUserId = payment.actorId;
    result.paymentReference = payment.paymentReference!;
  }
  if (reversed || cancelled) {
    result.reversedAt = revision.createdAt.toISOString();
    result.reversalReason = revision.reason;
  }
  return result;
}

export function advanceUtc(value: string) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().replace('.000Z', 'Z') !==
      value.replace('.000Z', 'Z')
  )
    throw new BadRequestException('زمان UTC معتبر لازم است.');
  return new Date(value);
}

/** Locate Jalali month boundaries in Gregorian days, then use Finance's Tehran clock. */
export function advanceMonthRange(period: string) {
  if (!/^[12]\d{3}-(0[1-9]|1[0-2])$/.test(period))
    throw new BadRequestException('بازه تاریخ معتبر نیست.');
  const gregorianYear = Number(period.slice(0, 4)) + 621;
  const day = 86_400_000;
  const iso = (index: number) =>
    new Date(index * day).toISOString().slice(0, 10);
  const boundary = (end: boolean) => {
    let low = Date.UTC(gregorianYear, 0, 1) / day;
    let high = Date.UTC(gregorianYear + 1, 3, 1) / day;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const month = reportMonth(iso(middle), 'PERSIAN');
      if (month < period || (end && month === period)) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const range = financeFiscalUtcRange(
    iso(boundary(false)),
    iso(boundary(true) - 1),
  );
  return { from: range.gte.toISOString(), to: range.lt.toISOString() };
}
