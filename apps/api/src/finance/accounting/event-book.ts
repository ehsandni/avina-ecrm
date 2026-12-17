import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';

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
