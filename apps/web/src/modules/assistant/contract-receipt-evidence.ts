import { z } from 'zod';
import { reportDateRangeUtc } from '../reports/model/report-dates';
import type { AnswerPart } from './planned-answer';
const amount = z.object({
  currencyCode: z.string().regex(/^[A-Z]{3}$/u),
  amount: z.string().regex(/^\d{1,26}(?:\.\d{1,4})?$/u),
});
const amounts = z
  .array(amount)
  .refine(
    (rows) => new Set(rows.map((r) => r.currencyCode)).size === rows.length,
  );
const settlements = {
  UNPAID: 'تسویه‌نشده',
  PARTIALLY_SETTLED: 'بخشی تسویه شده',
  SETTLED: 'تسویه کامل',
  OVERPAID: 'بیش‌پرداخت',
};
const service = {
  FLIGHT: 'پرواز',
  HOTEL: 'هتل',
  VISA: 'ویزا',
  INSURANCE: 'بیمه',
  TRANSFER: 'ترانسفر',
  TOUR: 'تور',
  BUS: 'اتوبوس',
  TRAIN: 'قطار',
  CIP: 'تشریفات فرودگاهی',
  OTHER: 'سایر خدمات',
};
const list = z.object({
  data: z
    .array(
      z.object({
        contractNumber: z.string().min(1),
        createdAt: z.string().datetime(),
        services: z.array(
          z.enum([
            'FLIGHT',
            'HOTEL',
            'VISA',
            'INSURANCE',
            'TRANSFER',
            'TOUR',
            'BUS',
            'TRAIN',
            'CIP',
            'OTHER',
          ]),
        ),
        balances: amounts,
        settlementStatus: z.enum([
          'UNPAID',
          'PARTIALLY_SETTLED',
          'SETTLED',
          'OVERPAID',
        ]),
      }),
    )
    .max(1),
  meta: z.object({ total: z.number().int().nonnegative(), page: z.literal(1) }),
});
const window = z.object({
  fromUtc: z.string().datetime(),
  untilUtc: z.string().datetime(),
  count: z.number().int().nonnegative(),
  amounts,
});
const digits = (s: string) =>
  s.replace(/\d/gu, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);
const currencyNames = new Intl.DisplayNames(['fa'], { type: 'currency' });
function format(rows: z.infer<typeof amounts>) {
  return rows.map(
    (r) =>
      (currencyNames.of(r.currencyCode) ?? r.currencyCode) +
      ' — ' +
      digits(r.amount),
  );
}

export async function contractReceiptReport(
  question: string,
  intent: 'latest' | 'receipts',
  now: Date,
  read: (path: string) => Promise<unknown>,
): Promise<AnswerPart> {
  const observedAt = now.toISOString();
  if (intent === 'latest') {
    const source = 'sales/contracts';
    const result = list.parse(
      await read(
        '/sales/contracts?recordSet=REGISTERED&sortBy=createdAt&sortDirection=desc&pageSize=1&page=1&createdTo=' +
          encodeURIComponent(observedAt),
      ),
    );
    const row = result.data[0];
    if (!!row !== result.meta.total > 0 || (row && row.createdAt > observedAt))
      throw Error('INVALID_LATEST_CONTRACT');
    const links = [{ href: '/sales', label: 'قراردادها' }];
    if (!row)
      return {
        question,
        status: 'empty',
        text: 'قراردادی در محدودهٔ مجاز یافت نشد.',
        source,
        links,
        observedAt,
      };
    const count = new Map<string, number>();
    for (const k of row.services)
      count.set(service[k], 1 + (count.get(service[k]) ?? 0));
    const label = [...count]
      .map(([k, v]) => (v > 1 ? k + ' × ' + digits(String(v)) : k))
      .join('، ');
    return {
      question,
      status: row.balances.length ? 'answer' : 'partial',
      text: [
        'آخرین قرارداد بر اساس تاریخ ثبت: ' + digits(row.contractNumber),
        'خدمات: ' + (label || 'خدمتی ثبت نشده است.'),
        'وضعیت تسویه: ' + settlements[row.settlementStatus],
        'مبلغ قرارداد به تفکیک ارز',
        ...(row.balances.length
          ? format(row.balances)
          : ['مبلغی در منبع ثبت نشده است.']),
      ].join('\n'),
      source,
      links,
      observedAt,
    };
  }
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const first = new Date(Date.parse(today + 'T00:00:00Z') - 13 * 86400000)
    .toISOString()
    .slice(0, 10);
  const fromUtc = reportDateRangeUtc(first).fromUtc!;
  const query = new URLSearchParams({ fromUtc, untilUtc: observedAt });
  const result = window.parse(
    await read('/finance/reports/sales-receipts?' + query),
  );
  if (
    result.fromUtc !== fromUtc ||
    result.untilUtc !== observedAt ||
    (result.count === 0) !== (result.amounts.length === 0)
  )
    throw Error('INVALID_RECEIPT_WINDOW');
  const date = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      dateStyle: 'medium',
    }),
    time = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran',
      timeStyle: 'short',
    });
  return {
    question,
    status: result.count ? 'answer' : 'empty',
    text: [
      'مبنای محاسبه: زمان تأیید مالی هر دریافت',
      'بازه به وقت تهران: ' +
        date.format(new Date(fromUtc)) +
        ' تا ' +
        date.format(now),
      'ساعت پایان: ' + time.format(now),
      'تعداد دریافت‌های تأییدشده: ' + digits(String(result.count)),
      ...format(result.amounts),
    ].join('\n'),
    source: 'finance/reports/sales-receipts',
    observedAt,
    links: [{ href: '/finance/requests', label: 'دریافت‌ها' }],
  };
}
