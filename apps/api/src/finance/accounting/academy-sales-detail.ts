import type { Prisma } from '@nora/database';
import * as v from './accounting.validation';

const assigned = { path: ['academySalesDetail'], equals: true };

/** Called under the existing accounting-book write lock. The mark lives on the actual detail row. */
export async function validateAcademySalesDetail(
  tx: Prisma.TransactionClient,
  bookId: string,
  id: string,
  active: boolean,
) {
  if (!active) v.rule('تفصیلی فروش جهان آکادمی باید فعال باشد.');
  if (
    !(await tx.accountingBook.count({
      where: {
        id: bookId,
        active: true,
        legalEntity: { code: 'JAHAN_BASTAN' },
      },
    }))
  )
    v.rule('تفصیلی فروش جهان آکادمی را در دفتر جهان باستان انتخاب کنید.');
  if (
    await tx.accountingDetail.count({
      where: { bookId, id: { not: id }, attributes: assigned },
    })
  )
    v.rule('ابتدا انتخاب تفصیلی فروش قبلی جهان آکادمی را بردارید.');
}

/** Current configuration for authorized readers. A posted line keeps its own historical FK. */
export function readAcademySalesDetail(
  tx: Prisma.TransactionClient,
  branchIds: readonly string[],
) {
  return tx.accountingDetail.findFirst({
    where: {
      active: true,
      type: { active: true },
      attributes: assigned,
      book: {
        active: true,
        branchId: { in: [...branchIds] },
        legalEntity: { code: 'JAHAN_BASTAN' },
      },
    },
    select: { id: true, code: true, title: true },
  });
}
