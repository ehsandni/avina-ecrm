import { ConflictException } from '@nestjs/common';
import { LEGAL_ENTITY_CODES } from '@nora/contracts';
import { ledgerCompanyCode } from '../../legal-entities/contract-issuer.public';
import { publishedTicketCompanies } from '../../site-commerce/purchase-company.public';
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
  if (scope && (scope.isAggregate || !scope.bookId || !scope.company))
    throw new ConflictException(
      'برای ثبت خرید، شرکت و دفتر مالی آن را انتخاب کنید.',
    );
  if (scope && previous && scope.bookId && previous !== scope.bookId)
    throw new ConflictException(
      'دفتر مالی این خرید با دفتر انتخاب‌شده یکسان نیست.',
    );
  return previous ?? scope?.bookId ?? null;
}

type Request = { id: string; branchId: string; offerId?: string | null };
export async function companyTicketRequests<T extends Request>(
  tx: Prisma.TransactionClient,
  rows: readonly T[],
  write = false,
) {
  const scope = currentFinanceFiscalRequest();
  if (!scope || !rows.length) return rows;
  if (scope.isAggregate || !scope.company || !scope.bookId) {
    if (write)
      throw new ConflictException(
        'دفتر مرکزی فقط برای مشاهده است. شرکت صاحب خرید را انتخاب کنید.',
      );
    return [];
  }
  const [costs, branches, sites] = await Promise.all([
    tx.financeTicketPurchaseCostRevision.findMany({
      where: { requestId: { in: rows.map((r) => r.id) } },
      orderBy: { version: 'desc' },
      distinct: ['requestId'],
      select: { requestId: true, bookId: true },
    }),
    tx.branch.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.branchId))] } },
      select: { id: true, code: true },
    }),
    publishedTicketCompanies(
      tx,
      rows.flatMap((r) => (r.offerId ? [r.offerId] : [])),
    ),
  ]);
  const assigned = new Map(costs.map((c) => [c.requestId, c.bookId]));
  const codes = new Map(branches.map((b) => [b.id, b.code]));
  const selected = scope.company.code;
  const result = rows.filter((r) => {
    // Publication changes never reassign an already purchased block of seats.
    const book = assigned.get(r.id);
    if (book) return book === scope.bookId;
    const branch = LEGAL_ENTITY_CODES.find((c) => c === codes.get(r.branchId));
    if (branch) return ledgerCompanyCode(branch) === selected;
    const owners = sites.get(r.branchId + ':' + r.offerId);
    // For unpublished shared inventory the operator explicitly selects the company.
    if (!owners?.size) return true;
    if (write && owners.size > 1)
      throw new ConflictException(
        'این پرواز در چند شرکت منتشر شده است. مالک خرید باید مشخص شود.',
      );
    return owners.has(selected);
  });
  if (write && result.length !== rows.length)
    throw new ConflictException(
      'خرید به شرکت دیگری تعلق دارد. شرکت فعال را بررسی کنید.',
    );
  return result;
}
