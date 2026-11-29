import { describe, expect, it, vi } from 'vitest';
import { contractReceiptIntent } from './contract-receipt-intent';
import { contractReceiptReport } from './contract-receipt-evidence';
import { planQuestion } from './question-plan';
const now = new Date('2026-11-29T07:24:00.000Z');
const latest =
  'شماره آخرین قرارداد ثبت‌شده، خدمات، مبلغ هر ارز و وضعیت تسویه‌ش رو بده.';
const receipts = 'جمع دریافت‌های تأییدشده دو هفته اخیر به تفکیک ارز چقدر بوده؟';
describe('native contract and money answers', () => {
  it.each([
    [latest, 'latest'],
    [receipts, 'receipts'],
  ])('preserves the complete question', (question, kind) => {
    expect(contractReceiptIntent(question!)).toBe(kind);
    expect(planQuestion(question!)).toEqual([{ kind: 'records', question }]);
  });
  it('preserves every component and returns only report fields', async () => {
    const read = vi.fn().mockResolvedValue({
      meta: { page: 1, total: 1 },
      data: [
        {
          contractNumber: '123456',
          createdAt: '2026-11-27T05:00:00.000Z',
          services: ['FLIGHT', 'FLIGHT', 'HOTEL'],
          settlementStatus: 'PARTIALLY_SETTLED',
          balances: [
            { amount: '12.34', currencyCode: 'EUR' },
            { amount: '11234567890123456', currencyCode: 'IRR' },
          ],
          customerNameSnapshot: 'PRIVATE-MARKER',
        },
      ],
    });
    const out = await contractReceiptReport(latest, 'latest', now, read);
    expect(read.mock.calls[0]?.[0]).toContain(
      'recordSet=REGISTERED&sortBy=createdAt&sortDirection=desc',
    );
    for (const value of [
      '۱۲۳۴۵۶',
      'پرواز × ۲',
      'هتل',
      'بخشی تسویه شده',
      '۱۲.۳۴',
      '۱۱۲۳۴۵۶۷۸۹۰۱۲۳۴۵۶',
    ])
      expect(out.text).toContain(value);
    expect(out.text).not.toContain('PRIVATE-MARKER');
  });
  it('requires the echoed Tehran interval and keeps the cutoff before future records', async () => {
    const fromUtc = '2026-11-15T20:30:00.000Z',
      untilUtc = now.toISOString();
    const read = vi.fn().mockResolvedValue({
      fromUtc,
      untilUtc,
      count: 2,
      amounts: [
        { currencyCode: 'USD', amount: '7.25' },
        { currencyCode: 'IRR', amount: '1000' },
      ],
    });
    expect(
      (await contractReceiptReport(receipts, 'receipts', now, read)).text,
    ).toContain('۷.۲۵');
    const u = new URL(read.mock.calls[0]?.[0], 'https://erp.invalid');
    expect(u.searchParams.get('fromUtc')).toBe(fromUtc);
    expect(u.searchParams.get('untilUtc')).toBe(untilUtc);
    read.mockResolvedValue({
      fromUtc,
      untilUtc: fromUtc,
      count: 0,
      amounts: [],
    });
    await expect(
      contractReceiptReport(receipts, 'receipts', now, read),
    ).rejects.toThrow();
  });
  it('does not discard customer or time filters', () => {
    expect(
      contractReceiptIntent(latest.replace('ثبت‌شده', 'ثبت‌شده شرکت الف')),
    ).toBeNull();
    expect(
      contractReceiptIntent(receipts.replace('اخیر', 'اخیر شعبه جنوب')),
    ).toBeNull();
  });
});
