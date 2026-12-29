import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import type { Prisma } from '@nora/database';
import { accountingOwner } from '../../customers/accounting-owner.directory';
import { currentFinanceFiscalRequest } from '../fiscal-context/finance-fiscal-storage';
import { recordFinancialEvent } from '../accounting/financial-event.public';
import { EMPLOYEE_ADVANCE_KIND } from './employee-advance-result';

type Tx = Prisma.TransactionClient;
export const advanceTransitions = {
  PAYMENT_FAILED: { from: ['APPROVED', 'PAYING'], to: 'APPROVED' },
  CANCEL: {
    from: ['NEW', 'UNDER_REVIEW', 'CORRECTION_REQUIRED', 'APPROVED'],
    to: 'CANCELLED',
  },
  REVERSE: { from: ['PAYING', 'PAID', 'CANCELLED'], to: 'CANCELLED' },
};

/** Open advances carry forward within the original book. */
export async function readAdvance(
  tx: Tx,
  request: { id: string; branchId: string; kind: string },
  actor: AuthenticatedActor,
) {
  if (request.kind !== EMPLOYEE_ADVANCE_KIND) return null;
  const scope = currentFinanceFiscalRequest();
  const unavailable = () =>
    new NotFoundException('درخواست مساعده در شرکت فعال در دسترس نیست.');
  if (
    !scope?.bookId ||
    !scope.period ||
    scope.period.bookId !== scope.bookId ||
    scope.isAggregate ||
    scope.actorId !== actor.userId ||
    !actor.branchIds.includes(request.branchId)
  )
    throw unavailable();
  const row = await tx.financeOperationalRequest.findFirst({
    where: {
      id: request.id,
      branchId: request.branchId,
      kind: EMPLOYEE_ADVANCE_KIND,
      fiscalPeriod: {
        bookId: scope.bookId,
        book: { active: true, branchId: request.branchId },
      },
    },
    select: {
      employeeAdvance: true,
      fiscalPeriod: { select: { book: { select: { legalEntityId: true } } } },
    },
  });
  if (
    !row?.employeeAdvance ||
    row.fiscalPeriod?.book.legalEntityId !== row.employeeAdvance.companyId
  )
    throw unavailable();
  return { ...row.employeeAdvance, bookId: scope.bookId };
}

/** The account manager's designation is authoritative. Never infer ownership from a name. */
export async function assertAdvancePayee(
  tx: Tx,
  ownerId: string | undefined,
  bookId: string,
  branchId: string,
) {
  if (ownerId)
    await tx.$queryRaw`SELECT id FROM accounting_details WHERE id=${ownerId}::uuid FOR SHARE`;
  const owner = ownerId
    ? await tx.accountingDetail.findFirst({
        where: { id: ownerId, bookId, active: true },
        select: { customerId: true },
      })
    : null;
  if (
    !owner?.customerId ||
    !(await accountingOwner(tx, owner.customerId, branchId, false))
  )
    throw new ConflictException(
      'ذی‌نفع شخصی این مساعده را در دفتر فعال تعیین کنید.',
    );
}

function referenceKey(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[۰-۹٠-٩]/g, (c) =>
      String(c.charCodeAt(0) - (c >= '۰' ? 1776 : 1632)),
    )
    .replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .toUpperCase();
}

/** Under the request lock, even a new operation ID cannot reuse a receipt. */
export async function assertAdvancePayment(
  tx: Tx,
  requestId: string,
  paidAmount: Prisma.Decimal,
  transferAt: Date,
  approvedAt: Date,
  reference: string,
) {
  if (!paidAmount.isInteger() || !paidAmount.gt(0))
    throw new BadRequestException(
      'مبلغ پرداخت مساعده باید به ریال و عدد صحیح مثبت باشد.',
    );
  if (transferAt < approvedAt || transferAt.getTime() > Date.now())
    throw new BadRequestException(
      'زمان پرداخت مساعده باید بین تأیید منابع انسانی و زمان ثبت باشد.',
    );
  const key = referenceKey(reference);
  if (!key)
    throw new BadRequestException('شماره پیگیری پرداخت مساعده الزامی است.');
  const previous = await tx.financeOperationalRevision.findMany({
    where: { requestId, action: 'PAY' },
    select: { paymentReference: true },
  });
  if (previous.some((r) => referenceKey(r.paymentReference ?? '') === key))
    throw new ConflictException(
      'شماره پیگیری این پرداخت قبلاً برای همین مساعده ثبت شده است.',
    );
}

export async function advanceReversal(
  tx: Tx,
  requestId: string,
  branchId: string,
  bookId: string,
  paymentId: string,
) {
  const invalid = () =>
    new ConflictException(
      'پرداخت مبنای برگشت مساعده معتبر نیست یا قبلاً برگشت خورده است.',
    );
  const payment = await tx.financeOperationalRevision.findFirst({
    where: { id: paymentId, requestId, action: 'PAY' },
    select: { paidAmount: true, accountId: true, transferAt: true },
  });
  if (
    !payment?.paidAmount?.gt(0) ||
    !payment.accountId ||
    !payment.transferAt ||
    (await tx.financeOperationalRevision.findUnique({
      where: { reversesPaymentId: paymentId },
      select: { id: true },
    }))
  )
    throw invalid();
  const sourceKey = 'OPERATIONAL:' + paymentId.toLowerCase();
  await tx.$queryRaw`SELECT id FROM finance_accounting_events WHERE "sourceKey"=${sourceKey} FOR UPDATE`;
  const event = await tx.financeAccountingEvent.findFirst({
    where: {
      sourceKey,
      requestId,
      branchId,
      source: 'OPERATIONAL',
      kind: 'EMPLOYEE_ADVANCE_PAYMENT',
      fiscalPeriod: { bookId },
      currency: 'IRR',
      settlementAccountId: payment.accountId,
      amount: payment.paidAmount,
      occurredAt: payment.transferAt,
    },
    include: {
      postingEffect: { select: { slot: { select: { journalId: true } } } },
    },
  });
  if (!event) throw invalid();
  const journalId = event.journalId ?? event.postingEffect?.slot?.journalId;
  let compensate = true;
  if (journalId) {
    await tx.$queryRaw`SELECT id FROM accounting_journals WHERE id=${journalId}::uuid FOR UPDATE`;
    const journal = await tx.accountingJournal.findFirst({
      where: { id: journalId, bookId },
      select: { status: true, reversal: { select: { status: true } } },
    });
    if (!journal) throw invalid();
    const reversal = journal.reversal?.status;
    if (reversal && !['POSTED', 'CANCELLED'].includes(reversal))
      throw new ConflictException(
        'سند برگشت این پرداخت هنوز تعیین تکلیف نشده است.',
      );
    compensate = journal.status !== 'CANCELLED' && reversal !== 'POSTED';
  }
  return {
    paymentId,
    amount: event.amount,
    // Keep both immutable facts, even if the original awaits an accounting rule.
    async record(operationId: string, actorId: string, occurredAt: Date) {
      if (!compensate) return;
      await recordFinancialEvent(tx, {
        source: 'OPERATIONAL',
        kind: 'EMPLOYEE_ADVANCE_REVERSAL',
        recordId: operationId,
        requestId,
        branchId,
        actorId,
        occurredAt,
        amount: event.amount.toString(),
        currency: event.currency,
        settlementAccountId: event.settlementAccountId,
        partyId: event.partyId,
        trackingNumber: event.trackingNumber,
        trackingDate: event.trackingDate,
        reference: event.reference,
      });
    },
  };
}
