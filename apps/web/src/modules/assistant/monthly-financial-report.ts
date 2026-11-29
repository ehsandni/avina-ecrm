import { moneyDecimal, moneyUnits } from '@nora/contracts';
import { z } from 'zod';
import type { AnswerPart } from './planned-answer';
import type { monthlyFinancialIntent } from './monthly-financial-intent';

type Intent = NonNullable<ReturnType<typeof monthlyFinancialIntent>>;
type Read = (path: string) => Promise<unknown>;
const code = z.string().regex(/^[A-Z]{3}$/u);
const decimal = z.string().regex(/^-?\d{1,18}(?:\.\d{1,4})?$/u);
const balance = z.object({ currencyCode: code, amount: decimal });
const contract = z.object({
  id: z.string().uuid(),
  status: z.string(),
  confirmedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  version: z.number().int(),
  updatedAt: z.string().datetime(),
  balances: z.array(balance),
  hasDiscount: z.boolean().optional(),
});
const pageSchema = z.object({
  data: z.array(contract),
  meta: z.object({
    page: z.number().int(),
    total: z.number().int().nonnegative(),
  }),
});
type Contract = z.infer<typeof contract>;
const finalized = new Set([
  'CONFIRMED',
  'SENT_TO_RESERVATIONS',
  'IN_PROGRESS',
  'COMPLETED',
]);
function units(value: string) {
  return value.startsWith('-')
    ? -moneyUnits(value.slice(1))
    : moneyUnits(value);
}
function add(sums: Map<string, bigint>, currency: string, value: bigint) {
  sums.set(currency, (sums.get(currency) ?? 0n) + value);
}
function values(rows: Contract['balances']) {
  const sums = new Map<string, bigint>();
  for (const row of rows) {
    if (sums.has(row.currencyCode)) throw Error('DUPLICATE_SALES_CURRENCY');
    sums.set(row.currencyCode, units(row.amount));
  }
  return sums;
}
async function readCohort(intent: Intent, end: string, read: Read) {
  const query = new URLSearchParams({
    createdFrom: intent.period.from,
    createdTo: new Date(Date.parse(end) - 1).toISOString(),
    sortBy: 'contractNumber',
    sortDirection: 'asc',
    pageSize: '100',
  });
  if (intent.measure === 'gross') query.set('reportProjection', 'DISCOUNT');
  const seen = new Set<string>(),
    rows: Contract[] = [];
  let total: number | undefined;
  for (let page = 1; page <= 50; page++) {
    const result = pageSchema.parse(
      await read('/sales/contracts?' + query + '&page=' + page),
    );
    if (
      result.meta.page !== page ||
      (total !== undefined && result.meta.total !== total) ||
      result.meta.total > 5000
    )
      throw Error('SALES_MONTH_LIST_CHANGED');
    total = result.meta.total;
    for (const row of result.data) {
      if (
        seen.has(row.id) ||
        Date.parse(row.createdAt) < Date.parse(intent.period.from) ||
        Date.parse(row.createdAt) >= Date.parse(end)
      )
        throw Error('SALES_MONTH_LIST_CHANGED');
      seen.add(row.id);
      if (
        finalized.has(row.status) &&
        row.confirmedAt &&
        Date.parse(row.confirmedAt) <= Date.parse(intent.asOf)
      )
        rows.push(row);
    }
    if (seen.size === total) return rows;
    if (!result.data.length || seen.size > total) break;
  }
  throw Error('INCOMPLETE_SALES_MONTH');
}
const detail = z.object({
  data: z.object({
    id: z.string().uuid(),
    version: z.number().int(),
    updatedAt: z.string().datetime(),
    priceComponents: z.array(
      z.object({ currencyCode: code, type: z.string(), amount: decimal }),
    ),
  }),
});
const profit = z.object({
  data: z.object({
    complete: z.boolean(),
    missingServiceKeys: z.array(z.string()),
    totals: z.array(
      z.object({
        currencyCode: code,
        salesAmount: decimal,
        purchaseAmount: decimal,
        profitAmount: decimal.nullable(),
      }),
    ),
  }),
});

async function contractAmount(
  row: Contract,
  measure: Intent['measure'],
  read: Read,
) {
  const amounts = values(row.balances);
  if (measure === 'profit') {
    const { data } = profit.parse(
      await read('/sales/contracts/' + row.id + '/profit'),
    );
    if (data.complete !== (data.missingServiceKeys.length === 0))
      throw Error('INCONSISTENT_COST');
    const totals = new Map<string, bigint>(),
      sales = new Map(amounts);
    for (const item of data.totals) {
      if (
        totals.has(item.currencyCode) ||
        units(item.salesAmount) !== (sales.get(item.currencyCode) ?? 0n)
      )
        throw Error('INCONSISTENT_COST');
      sales.delete(item.currencyCode);
      const difference = units(item.salesAmount) - units(item.purchaseAmount);
      if (
        data.complete
          ? item.profitAmount === null ||
            units(item.profitAmount) !== difference
          : item.profitAmount !== null
      )
        throw Error('INCONSISTENT_COST');
      totals.set(item.currencyCode, difference);
    }
    if (sales.size) throw Error('INCONSISTENT_COST');
    return data.complete && amounts.size ? totals : null;
  }
  if (measure === 'gross') {
    if (row.hasDiscount === undefined) throw Error('MISSING_DISCOUNT');
    if (row.hasDiscount) {
      const { data } = detail.parse(await read('/sales/contracts/' + row.id));
      if (
        data.id !== row.id ||
        data.version !== row.version ||
        data.updatedAt !== row.updatedAt
      )
        throw Error('SALES_MONTH_LIST_CHANGED');
      const net = new Map<string, bigint>(),
        gross = new Map<string, bigint>();
      for (const item of data.priceComponents) {
        const amount = units(item.amount),
          discount = item.type === 'DISCOUNT';
        add(net, item.currencyCode, discount ? -amount : amount);
        add(gross, item.currencyCode, discount ? 0n : amount);
      }
      if (
        net.size !== amounts.size ||
        Array.from(net).some(([c, v]) => amounts.get(c) !== v)
      )
        throw Error('INCONSISTENT_PRICE');
      return gross.size ? gross : null;
    }
  }
  return amounts.size ? amounts : null;
}

export async function monthlyFinancialReport(
  question: string,
  intent: Intent,
  permissions: readonly string[],
  read: Read,
): Promise<AnswerPart> {
  const result = {
    question,
    links: [{ href: '/sales', label: 'مشاهده در پنل' }],
  };
  if (
    (intent.measure === 'gross' &&
      !permissions.includes('sales.payments.read')) ||
    (intent.measure === 'profit' && !permissions.includes('finance.read'))
  )
    return {
      ...result,
      status: 'denied',
      text: 'مجوز مشاهدهٔ این گزارش در حساب فعلی وجود ندارد.',
    };
  const end = new Date(
    Math.min(Date.parse(intent.asOf), Date.parse(intent.period.to)),
  ).toISOString();
  if (end <= intent.period.from)
    return {
      ...result,
      status: 'clarify',
      text: 'این دوره هنوز شروع نشده است. ماه و سال موردنظر را مشخص کنید.',
    };
  const rows = await readCohort(intent, end, read);
  const sums = new Map<string, bigint>();
  let missing = 0;
  for (let index = 0; index < rows.length; index += 4) {
    const batch = await Promise.all(
      rows
        .slice(index, index + 4)
        .map((row) => contractAmount(row, intent.measure, read)),
    );
    for (const item of batch) {
      if (!item) {
        missing++;
        continue;
      }
      for (const [currency, value] of item) add(sums, currency, value);
    }
  }
  if (
    intent.measure === 'profit' ||
    (intent.measure === 'gross' && rows.some((r) => r.hasDiscount))
  ) {
    const after = await readCohort(intent, end, read);
    if (
      after.length !== rows.length ||
      after.some(
        (r, i) =>
          r.id !== rows[i]?.id ||
          r.version !== rows[i]?.version ||
          r.updatedAt !== rows[i]?.updatedAt,
      )
    )
      throw Error('SALES_MONTH_LIST_CHANGED');
  }
  const nf = (n: number) => n.toLocaleString('fa-IR');
  const dates = new Intl.DateTimeFormat('fa-IR', {
    dateStyle: 'long',
    timeZone: 'Asia/Tehran',
  });
  const display = new Intl.DisplayNames('fa', { type: 'currency' });
  const lines = [
    intent.title +
      ' — ' +
      dates.format(new Date(intent.period.from)) +
      ' تا ' +
      dates.format(new Date(Date.parse(end) - 1)),
  ];
  for (const [currency, value] of [...sums].sort(([a], [b]) =>
    a.localeCompare(b),
  ))
    lines.push(
      display.of(currency) +
        ' — ' +
        moneyDecimal(value).replace(/\d/gu, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!),
    );
  lines.push(
    'تعداد قراردادهای قطعی و لغونشده بر اساس تاریخ ثبت: ' + nf(rows.length),
  );
  if (intent.measure === 'profit')
    lines.push(
      'سود فقط برای قراردادهای دارای بهای تمام‌شدهٔ کامل محاسبه شد.',
      'قراردادهای فاقد مبلغ فروش یا بهای تمام‌شدهٔ کامل: ' + nf(missing),
    );
  else {
    lines.push(
      intent.measure === 'gross'
        ? 'مبنای مبلغ، اجزای قیمت پیش از کسر تخفیف است.'
        : 'مبنای مبلغ، جمع اجزای قیمت پس از کسر تخفیف است.',
    );
    if (missing) lines.push('قراردادهای فاقد مبلغ ثبت‌شده: ' + nf(missing));
  }
  if (end !== intent.period.to)
    lines.push('دورهٔ جاری تا زمان سؤال محاسبه شد.');
  return {
    ...result,
    status: !rows.length
      ? 'empty'
      : intent.measure !== 'profit' && missing
        ? 'partial'
        : 'answer',
    text: lines.join('\n'),
    observedAt: new Date().toISOString(),
    source:
      intent.measure === 'profit'
        ? 'sales/contracts + sales/contracts/profit'
        : 'sales/contracts',
  };
}
