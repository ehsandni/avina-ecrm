import { describe, expect, it, vi } from 'vitest';
import { planQuestion } from './question-plan';
import { monthlyFinancialIntent } from './monthly-financial-intent';
import { monthlyFinancialReport } from './monthly-financial-report';
const now = new Date('2026-11-29T07:32:00.000Z');
const questions = [
  'فروش ناخالص آبان قبل از تخفیف به تفکیک ارز چقدر شد؟',
  'فروش خالص آبان بعد از تخفیف به تفکیک ارز چقدره؟',
  'سود ناخالص قراردادهای آبان بعد از کسر بهای تمام‌شده ثبت‌شده به تفکیک ارز چقدر شد؟ قراردادهای فاقد بهای تمام‌شده رو جدا بشمار.',
];
const id = '11111111-1111-4111-8111-111111111111',
  createdAt = '2026-11-09T00:00:00.000Z';
const row = {
  id,
  createdAt,
  updatedAt: createdAt,
  confirmedAt: createdAt,
  version: 1,
  status: 'CONFIRMED',
  balances: [
    { currencyCode: 'USD', amount: '90.1001' },
    { currencyCode: 'IRR', amount: '9007199254740993' },
  ],
  hasDiscount: true,
};
const permissions = ['sales.payments.read', 'finance.read'];
describe('named Tehran monthly financial questions', () => {
  it.each(questions)(
    'preserves the complete query and only the requested Tehran month: %s',
    (q) => {
      const intent = monthlyFinancialIntent(q, now);
      expect(intent?.period).toMatchObject({
        from: '2026-10-22T20:30:00.000Z',
        to: '2026-11-21T20:30:00.000Z',
      });
      expect(planQuestion(q)).toEqual([{ kind: 'records', question: q }]);
    },
  );
  it('leaves qualified, contradictory and procedural requests to the appropriate planner', () => {
    for (const q of [
      questions[0] + ' فقط شعبه غرب',
      'فروش ناخالص آبان بعد از تخفیف به تفکیک ارز چقدره؟',
      'چطور ' + questions[0],
    ])
      expect(monthlyFinancialIntent(q, now)).toBeNull();
  });
  it('applies an inclusive native upper bound just before Tehran midnight and keeps exact currency totals', async () => {
    const read = vi.fn(async (path: string) => {
      if (!path.includes('?'))
        return {
          data: {
            ...row,
            priceComponents: [
              { type: 'SERVICE', currencyCode: 'USD', amount: '100.1001' },
              { type: 'DISCOUNT', currencyCode: 'USD', amount: '10' },
              {
                type: 'SERVICE',
                currencyCode: 'IRR',
                amount: '9007199254740993',
              },
            ],
          },
        };
      const url = new URL(path, 'http://erp.invalid');
      expect(url.searchParams.get('createdTo')).toBe(
        '2026-11-21T20:29:59.999Z',
      );
      return {
        data: [
          row,
          {
            ...row,
            id: '22222222-2222-4222-8222-222222222222',
            status: 'DRAFT',
          },
        ],
        meta: { total: 2, page: 1 },
      };
    });
    for (const [i, amount] of [
      [0, '۱۰۰.۱۰۰۱'],
      [1, '۹۰.۱۰۰۱'],
    ] as const) {
      const q = questions[i]!,
        r = await monthlyFinancialReport(
          q,
          monthlyFinancialIntent(q, now)!,
          permissions,
          read,
        );
      expect(r.status).toBe('answer');
      expect(r.text).toContain(amount);
      expect(r.text).toContain('۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۳');
    }
  });
  it('excludes partially costed contracts from profit and names the missing-cost count', async () => {
    const q = questions[2]!,
      read = vi.fn(async (path: string) =>
        path.endsWith('/profit')
          ? {
              data: {
                complete: false,
                missingServiceKeys: ['hotel'],
                totals: [
                  {
                    currencyCode: 'USD',
                    salesAmount: '90.1001',
                    purchaseAmount: '10',
                    profitAmount: null,
                  },
                  {
                    currencyCode: 'IRR',
                    salesAmount: '9007199254740993',
                    purchaseAmount: '0',
                    profitAmount: null,
                  },
                ],
              },
            }
          : { data: [row], meta: { total: 1, page: 1 } },
      );
    const r = await monthlyFinancialReport(
      q,
      monthlyFinancialIntent(q, now)!,
      permissions,
      read,
    );
    expect(r.text).toContain('کامل: ۱');
    expect(r.text).not.toContain('۸۰');
    expect(r.source).toContain('profit');
  });
  it('blocks unauthorized access before calling the native endpoints', async () => {
    const read = vi.fn();
    for (const q of [questions[0]!, questions[2]!])
      expect(
        (
          await monthlyFinancialReport(
            q,
            monthlyFinancialIntent(q, now)!,
            [],
            read,
          )
        ).status,
      ).toBe('denied');
    expect(read).not.toHaveBeenCalled();
  });
});
