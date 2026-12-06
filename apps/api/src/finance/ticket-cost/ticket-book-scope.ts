import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@nora/database';
import { currentFinanceFiscalRequest } from '../fiscal-context/finance-fiscal-storage';
// The procurement owner may price by branch. A company inbox needs an actual book link.
export function ticketBookWhere(
  allowUnassigned = false,
): Prisma.FinanceTicketPurchaseCostRevisionWhereInput | null {
  const scope = currentFinanceFiscalRequest();
  if (!scope || scope.isAggregate) return null;
  const bookId = scope.bookId;
  if (!bookId) return { id: { in: [] } };
  return {
    AND: [{ OR: [{ bookId: null }, { bookId }] }],
    ...(allowUnassigned
      ? {}
      : {
          OR: [
            { bookId },
            { payeeDesignations: { some: { bookId } } },
            { brokerTransfers: { some: { bookId } } },
            {
              payments: {
                some: {
                  account: {
                    OR: [
                      { treasuryBookId: bookId },
                      { treasuryInstrument: { bookId } },
                    ],
                  },
                },
              },
            },
          ],
        }),
    payments: {
      none: {
        account: {
          OR: [
            { treasuryBookId: { not: bookId } },
            { treasuryInstrument: { bookId: { not: bookId } } },
          ],
        },
      },
    },
    payeeDesignations: { none: { bookId: { not: bookId } } },
    brokerTransfers: { none: { bookId: { not: bookId } } },
  };
}

/** Keep an existing assignment on repricing, including owner calls outside the Finance UI. */
export function purchaseCostBook(previous: string | null | undefined) {
  const scope = currentFinanceFiscalRequest();
  if (scope && previous && scope.bookId && previous !== scope.bookId)
    throw new ConflictException(
      'دفتر مالی این خرید با دفتر انتخاب‌شده یکسان نیست.',
    );
  return previous ?? scope?.bookId ?? null;
}
