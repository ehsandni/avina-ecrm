import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';
import { financialDate } from './accounting.financial-events';

type Tx = Prisma.TransactionClient;
export const companyKinds = [
  'SALES_CONTRACT_CONFIRMED',
  'CUSTOMER_RECEIPT',
  'TICKET_PAYABLE',
  'TICKET_PAYMENT',
  'RESERVATION_PAYABLE',
  'RESERVATION_PAYMENT',
];

// Same predicate as the database guards. A shared capture branch is never
// sufficient evidence to select a company's book.
export async function eventBook(tx: Tx, eventId: string) {
  const books = await tx.$queryRaw<{ id: string }[]>`
 SELECT b.id FROM finance_accounting_events f
 JOIN accounting_books b ON accounting_event_matches_book(f,b)
 JOIN legal_entities l ON l.id=b."legalEntityId" AND l."isActive"
 WHERE f.id=${eventId}::uuid AND b.active AND b."allowsPosting"
 LIMIT 2`;
  if (books.length !== 1) return null;
  return books[0]!.id;
}

export async function requireSourceBook(
  tx: Tx,
  eventId: string,
  bookId: string,
) {
  if ((await eventBook(tx, eventId)) !== bookId)
    throw new ConflictException(
      'دفتر شرکت صاحب رویداد مشخص نیست یا با دفتر انتخاب‌شده مطابقت ندارد.',
    );
}

// Resolve the immutable company source before insertion. The same database
// predicate governs journal binding, including the academy and shared branches.
export async function sourceFiscalPeriod(
  tx: Tx,
  input: Pick<
    Prisma.FinanceAccountingEventGetPayload<object>,
    'source' | 'kind' | 'requestId' | 'recordId' | 'branchId' | 'occurredAt'
  >,
) {
  const books = await tx.$queryRaw<{ id: string }[]>`
 SELECT b.id FROM accounting_books b
 JOIN legal_entities l ON l.id=b."legalEntityId" AND l."isActive"
 WHERE b.active AND b."allowsPosting" AND accounting_event_matches_book(
   jsonb_populate_record(NULL::finance_accounting_events,jsonb_build_object(
   'source',${input.source}::text,'kind',${input.kind}::text,
   'requestId',${input.requestId}::uuid,'recordId',${input.recordId}::uuid,
   'branchId',${input.branchId}::uuid)),b)
 ORDER BY b.id LIMIT 2 FOR SHARE OF b`;
  if (books.length !== 1)
    return {
      fiscalPeriodId: null,
      lastError: 'دفتر یکتای فعال شرکت صاحب رویداد پیدا نشد.',
    };
  return defaultBookPeriod(tx, books[0]!.id, input.occurredAt);
}

export async function defaultBookPeriod(
  tx: Tx,
  bookId: string,
  occurredAt: Date,
) {
  const period = await tx.accountingPeriod.findFirst({
    where: {
      bookId,
      isDefault: true,
      fiscalYear: { bookId, kind: 'fiscal-years' },
    },
    select: {
      id: true,
      status: true,
      startDate: true,
      endDate: true,
      fiscalYear: { select: { active: true } },
    },
  });
  if (!period)
    return {
      fiscalPeriodId: null,
      lastError:
        'سال مالی تعریف نشده است؛ ابتدا سال مالی پیش‌فرض شرکت را انتخاب کنید.',
    };
  if (period.status !== 'OPEN' || !period.fiscalYear.active)
    return {
      fiscalPeriodId: null,
      lastError: 'ثبت عملیات در سال مالی بسته یا بایگانی‌شده مجاز نیست.',
    };
  const date = financialDate(occurredAt);
  if (date < period.startDate || date > period.endDate)
    return {
      fiscalPeriodId: null,
      lastError: 'تاریخ عملیات باید در بازهٔ سال مالی فعال باشد.',
    };
  return { fiscalPeriodId: period.id, lastError: null };
}
