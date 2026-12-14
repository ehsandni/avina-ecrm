import {
  accountingReportingAmount,
  type AccountingLineV1,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import * as v from './accounting.validation';

export type JournalReportingLine = Pick<
  AccountingLineV1,
  | 'accountId'
  | 'debit'
  | 'credit'
  | 'reportingFxSnapshotId'
  | 'reportingCurrency'
  | 'reportingRate'
  | 'reportingAmount'
>;

export async function resolveJournalReportingAmounts(
  tx: Prisma.TransactionClient,
  bookId: string,
  baseCurrency: string,
  documentDate: string | null,
  rows: JournalReportingLine[],
) {
  const selected = rows.filter((row) => row.reportingFxSnapshotId);
  if (!selected.length) return;
  if (!documentDate) v.rule('برای ارز مبنای ردیف، تاریخ سند لازم است.');
  const quotes = await tx.accountingFxSnapshot.findMany({
    where: {
      bookId,
      status: 'APPROVED',
      id: {
        in: [...new Set(selected.map((row) => row.reportingFxSnapshotId!))],
      },
    },
  });
  const accounts = await tx.accountingAccount.findMany({
    where: {
      bookId,
      active: true,
      level: 'SUBSIDIARY',
      id: {
        in: selected.flatMap((row) => (row.accountId ? [row.accountId] : [])),
      },
    },
    select: { id: true, attributes: true },
  });
  const eligible = new Set(
    accounts
      .filter((a) => v.attributes(a.attributes).multiCurrency === true)
      .map((a) => a.id),
  );
  const byId = new Map(quotes.map((q) => [q.id, q]));
  for (const row of selected) {
    if (!row.accountId || !eligible.has(row.accountId))
      v.rule('انتخاب ارز مبنای ردیف فقط برای معین ارزی همین دفتر مجاز است.');
    const quote = byId.get(row.reportingFxSnapshotId!);
    if (
      !quote ||
      !quote.approverId ||
      quote.approverId === quote.makerId ||
      quote.currency === baseCurrency ||
      quote.validFrom.toISOString().slice(0, 10) > documentDate ||
      quote.validTo.toISOString().slice(0, 10) < documentDate
    )
      v.rule(
        'نرخ ارز مبنای ردیف باید در همین دفتر و در تاریخ سند مصوب و معتبر باشد.',
      );
    if (row.debit !== '0' && row.credit !== '0')
      v.rule('برای محاسبه معادل ارزی فقط یک سمت مبلغ وارد کنید.');
    const policy = quote.currencyPolicy ? v.object(quote.currencyPolicy) : null;
    const digits = policy ? Number(policy.foreignDigits) : 18;
    const rate = quote.rate.toFixed();
    const amount = accountingReportingAmount(
      row.debit !== '0' ? row.debit : row.credit,
      rate,
      digits,
      String(policy?.foreignRounding ?? 'AUTO'),
    );
    if (amount === null) v.rule('معادل ارزی خارج از دقت قابل ذخیره است.');
    row.reportingRate = rate;
    row.reportingCurrency = quote.currency;
    row.reportingAmount = amount;
  }
}
