import {
  companyKinds,
  requireSourceBook,
  sourceFiscalPeriod,
} from './event-book';
import { captureEventPosting } from './daily-posting-source';
import { isReceiptAllocation } from './receipt-funds.public';
import { financialDate } from './accounting.financial-events';
export { financialDate };
import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import { currentFinanceFiscalRequest } from '../fiscal-context/finance-fiscal-storage';
import { Prisma } from '@nora/database';

/** Owner modules call this public sink inside their own business transaction.
 * A failed event insert must roll back the source confirmation as well. */
export interface FinancialEventV1 {
  basisEventId?: string;
  carryingAmount?: string;
  carryingCurrency?: string;
  source: 'SALES' | 'TICKET' | 'RESERVATIONS' | 'INVOICE' | 'OPERATIONAL';
  recordId: string;
  requestId: string;
  kind: string;
  branchId: string;
  actorId: string;
  occurredAt: Date;
  amount: string;
  currency: string;
  trackingNumber?: string | null;
  trackingDate?: string | null;
  settlementAccountId?: string | null;
  partyId?: string | null;
  reference?: string | null;
}

/** The applied migration is the explicit cutover. Historical obligations need reconciliation. */
export async function isNewAccountingSource(
  tx: Prisma.TransactionClient,
  createdAt: Date | undefined,
) {
  if (!createdAt) return false;
  const [activation] = await tx.$queryRaw<{ eligible: boolean | null }[]>`
    SELECT ${createdAt.toISOString()}::timestamptz >= finished_at AS eligible FROM _prisma_migrations
    WHERE migration_name='20261018120000_financial_accounting_events' AND rolled_back_at IS NULL
    ORDER BY finished_at DESC LIMIT 1`;
  if (activation?.eligible == null)
    throw new ConflictException('زمان شروع اتصال حسابداری ثبت نشده است.');
  return activation.eligible;
}

export async function recordFinancialEvent(
  tx: Prisma.TransactionClient,
  input: FinancialEventV1,
  verifiedGateway = false,
): Promise<string> {
  if (
    !Number.isFinite(input.occurredAt.getTime()) ||
    ((input.kind === 'CUSTOMER_RECEIPT' || input.kind.endsWith('_PAYMENT')) &&
      input.occurredAt.getTime() > Date.now() + 300_000)
  )
    throw new ConflictException(
      'زمان رویداد مالی معتبر نیست؛ دریافت یا پرداخت آینده تأیید نمی‌شود.',
    );
  const allocation = isReceiptAllocation(input.kind);
  if (allocation) {
    if (
      input.source !== 'SALES' ||
      !input.basisEventId ||
      !input.carryingAmount ||
      !input.carryingCurrency ||
      input.settlementAccountId
    )
      throw new ConflictException('مبنای ثبت تخصیص دریافت معتبر نیست.');
    const carrying = new Prisma.Decimal(input.carryingAmount);
    if (
      !carrying.isFinite() ||
      !carrying.isPositive() ||
      carrying.decimalPlaces() > 4 ||
      !/^[A-Z]{3}$/.test(input.carryingCurrency)
    )
      throw new ConflictException('مبلغ دفتری تخصیص معتبر نیست.');
  } else if (
    input.basisEventId ||
    input.carryingAmount ||
    input.carryingCurrency
  )
    throw new ConflictException(
      'اطلاعات تخصیص فقط برای رویداد تخصیص دریافت مجاز است.',
    );
  const amount = new Prisma.Decimal(input.amount);
  if (!amount.isFinite() || !amount.isPositive() || amount.decimalPlaces() > 4)
    throw new ConflictException('مبلغ رویداد مالی معتبر نیست.');
  if (
    input.settlementAccountId &&
    !(await tx.financeSettlementAccount.findFirst({
      where: {
        id: input.settlementAccountId,
        branchId: input.branchId,
        currencyCode: input.currency,
        isActive: true,
      },
      select: { id: true },
    }))
  )
    throw new ConflictException(
      'حساب واقعی فعال با شعبه و ارز رویداد لازم است.',
    );
  // Coordinate source capture with period closure without taking a journal-writing lock.
  await tx.$queryRaw`SELECT id FROM accounting_books WHERE "branchId"=${input.branchId}::uuid AND active=true AND "allowsPosting"=true ORDER BY id FOR SHARE`;
  const scope = currentFinanceFiscalRequest();
  if (scope) {
    if (!scope.period || !scope.bookId)
      throw new ConflictException('ابتدا سال مالی شرکت را انتخاب کنید.');
    if (input.actorId !== scope.actorId)
      throw new ConflictException('کاربر فعال تغییر کرده است.');
    await tx.$queryRaw`SELECT id FROM accounting_books WHERE id=${scope.bookId}::uuid FOR SHARE`;
    const period = await tx.accountingPeriod.findFirst({
      where: {
        id: scope.period.id,
        bookId: scope.bookId,
        fiscalYear: { active: true, kind: 'fiscal-years' },
      },
    });
    if (
      !period ||
      period.version !== scope.period.version ||
      (scope.mode === 'default' && !period.isDefault)
    )
      throw new ConflictException(
        'سال مالی فعال تغییر کرده است؛ صفحه را دوباره بارگذاری کنید.',
      );
    const date = financialDate(input.occurredAt);
    if (
      period.status !== 'OPEN' ||
      date < period.startDate ||
      date > period.endDate
    )
      throw new ConflictException(
        'تاریخ دریافت یا پرداخت باید داخل سال مالی باز انتخاب‌شده باشد.',
      );
  }
  const cash =
    input.kind === 'CUSTOMER_RECEIPT' || input.kind.endsWith('_PAYMENT');
  const sourceKey = cash
    ? `${input.source}:${input.recordId}`
    : `${input.source}:${input.kind}:${input.recordId}`;
  const body = {
    ...input,
    amount: amount.toFixed(4),
    ...(allocation
      ? { carryingAmount: new Prisma.Decimal(input.carryingAmount!).toFixed(4) }
      : {}),
    occurredAt: input.occurredAt.toISOString(),
    trackingNumber: input.trackingNumber ?? input.requestId,
    trackingDate: input.trackingDate ?? financialDate(input.occurredAt),
    settlementAccountId: input.settlementAccountId ?? null,
    partyId: input.partyId ?? null,
    reference: input.reference ?? null,
  };
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(Object.fromEntries(Object.entries(body).sort())))
    .digest('hex');
  // The financial year is routing metadata. Replays must retain the original
  // period and fingerprint, even after the company changes its default.
  const routing = scope
    ? { fiscalPeriodId: scope.period!.id }
    : companyKinds.includes(input.kind)
      ? await sourceFiscalPeriod(tx, input)
      : {};
  const inserted = await tx.financeAccountingEvent.createMany({
    data: [
      {
        ...body,
        ...routing,
        sourceKey,
        fingerprint,
      },
    ],
    skipDuplicates: true,
  });
  const saved = await tx.financeAccountingEvent.findUniqueOrThrow({
    where: { sourceKey },
  });
  if (saved.fingerprint !== fingerprint)
    throw new ConflictException(
      'رویداد مالی قبلاً با اطلاعات دیگری ثبت شده است.',
    );
  if (
    scope &&
    saved.fiscalPeriodId &&
    saved.fiscalPeriodId !== scope.period?.id
  )
    throw new ConflictException(
      'رویداد مالی قبلاً به سال مالی دیگری اختصاص یافته است.',
    );
  if (
    inserted.count &&
    (scope ||
      verifiedGateway ||
      [
        'SALES_CONTRACT_CONFIRMED',
        'TICKET_PAYABLE',
        'RESERVATION_PAYABLE',
      ].includes(saved.kind))
  )
    await captureEventPosting(tx, saved, verifiedGateway);
  return saved.id;
}

/** Approval and first settlement can reach the same immutable invoice in either order. */
export async function ensurePurchasePayable(
  tx: Prisma.TransactionClient,
  input: FinancialEventV1 &
    (
      | { source: 'TICKET'; kind: 'TICKET_PAYABLE' }
      | { source: 'RESERVATIONS'; kind: 'RESERVATION_PAYABLE' }
    ),
) {
  const identity = [input.kind, input.recordId, input.currency].join(':');
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identity},0))::text`;
  const sourceKey = [input.source, input.kind, input.recordId].join(':');
  const existing = await tx.financeAccountingEvent.findUnique({
    where: { sourceKey },
  });
  if (!existing) return recordFinancialEvent(tx, input);
  // A later settlement can have a different actor and fiscal period.
  if (
    existing.branchId !== input.branchId ||
    existing.requestId !== input.requestId ||
    existing.recordId !== input.recordId ||
    existing.currency !== input.currency ||
    existing.partyId !== input.partyId ||
    existing.settlementAccountId ||
    !existing.amount.eq(input.amount)
  )
    throw new ConflictException(
      'رویداد خرید قبلی با اصل خرید یکسان نیست. تطبیق مالی لازم است.',
    );
  const bookId = currentFinanceFiscalRequest()?.bookId;
  if (bookId) await requireSourceBook(tx, existing.id, bookId);
  return existing.id;
}
