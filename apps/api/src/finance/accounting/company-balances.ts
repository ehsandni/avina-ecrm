import { BadRequestException } from '@nestjs/common';
import type { AccountingLedgerCompanyV1 } from '@nora/contracts';
import { Prisma } from '@nora/database';

/** Never group accounts by code across books. Only posted movement in matching fiscal windows. */
export async function companyBalances(
  tx: Prisma.TransactionClient,
  branches: readonly string[],
  companies: AccountingLedgerCompanyV1[],
  year?: string,
) {
  const names = new Map(companies.map((c) => [c.id, c.title]));
  const books = await tx.accountingBook.findMany({
    where: {
      active: true,
      branchId: { in: [...branches] },
      legalEntityId: { in: [...names.keys()] },
    },
    select: { id: true, title: true, legalEntityId: true, baseCurrency: true },
    orderBy: { code: 'asc' },
  });
  const periods = await tx.accountingPeriod.findMany({
    where: {
      bookId: { in: books.map((b) => b.id) },
      fiscalYear: { kind: 'fiscal-years' },
    },
    select: {
      id: true,
      bookId: true,
      startDate: true,
      endDate: true,
      isDefault: true,
      fiscalYear: { select: { title: true, active: true } },
    },
    orderBy: { startDate: 'desc' },
  });
  const windowKey = (r: (typeof periods)[number]) =>
    r.startDate + '_' + r.endDate;
  const years = [
    ...new Map(
      periods.map((r) => [
        windowKey(r),
        {
          key: windowKey(r),
          title: r.fiscalYear.title,
          from: r.startDate,
          to: r.endDate,
        },
      ]),
    ).values(),
  ];
  const defaultYear = periods.find((r) => r.isDefault && r.fiscalYear.active);
  const selected =
    year ?? (defaultYear ? windowKey(defaultYear) : years[0]?.key);
  if (year !== undefined && !years.some((y) => y.key === year))
    throw new BadRequestException('سال مالی در دسترس نیست.');
  const results = [];
  for (const book of books) {
    const period = periods.find(
      (r) => r.bookId === book.id && windowKey(r) === selected,
    );
    const accounts = await tx.accountingAccount.findMany({
      where: { bookId: book.id },
      orderBy: { code: 'asc' },
      select: {
        id: true,
        code: true,
        title: true,
        parentId: true,
        level: true,
      },
    });
    const movements = period
      ? await tx.accountingJournalLine.groupBy({
          by: ['accountId'],
          where: {
            journal: { bookId: book.id, periodId: period.id, status: 'POSTED' },
          },
          _sum: { debit: true, credit: true },
        })
      : [];
    const values = new Map(
      accounts.map((a) => [
        a.id,
        { ...a, debit: new Prisma.Decimal(0), credit: new Prisma.Decimal(0) },
      ]),
    );
    let debit = new Prisma.Decimal(0),
      credit = new Prisma.Decimal(0);
    for (const movement of movements) {
      const d = movement._sum.debit ?? new Prisma.Decimal(0),
        c = movement._sum.credit ?? new Prisma.Decimal(0);
      debit = debit.add(d);
      credit = credit.add(c);
      let current = movement.accountId
        ? values.get(movement.accountId)
        : undefined;
      const visited = new Set<string>();
      while (current && !visited.has(current.id)) {
        visited.add(current.id);
        current.debit = current.debit.add(d);
        current.credit = current.credit.add(c);
        current = current.parentId ? values.get(current.parentId) : undefined;
      }
    }
    results.push({
      id: book.id,
      title: book.title,
      company: names.get(book.legalEntityId!)!,
      currency: book.baseCurrency,
      hasPeriod: !!period,
      debit: debit.toFixed(),
      credit: credit.toFixed(),
      accounts: [...values.values()].map((a) => ({
        id: a.id,
        code: a.code,
        title: a.title,
        level: a.level,
        debit: a.debit.toFixed(),
        credit: a.credit.toFixed(),
        balance: a.debit.minus(a.credit).toFixed(),
      })),
    });
  }
  return { years, selected, books: results };
}
