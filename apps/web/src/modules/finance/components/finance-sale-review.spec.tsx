import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { FinanceInboxItemV1 } from '@nora/contracts';
import { PurchaseReviewOutcome } from './purchase-review-outcome';
import { FinanceSaleReview } from './finance-sale-review';
import { AccessPermissionsProvider } from '@/modules/iam/access-context';
const item = {
  sourceVersion: 2,
  financeVersion: 0,
  status: 'NEW',
  kind: 'SALE_REVIEW',
  saleReview: {
    issuerName: 'جهان آکادمی',
    financialCompany: 'جهان باستان',
    salespersonId: null,
    payerId: 'payer',
    sourceStatus: 'CONFIRMED',
    settlementStatus: 'UNPAID',
    totals: [{ amount: '20000', currencyCode: 'EUR' }],
    decisions: [],
  },
} as unknown as FinanceInboxItemV1;
it('shows sale, ledger owner and unpaid balance with only the granted decision', () => {
  const permissions = ['finance.sale.approve'];
  const html = renderToStaticMarkup(
    <AccessPermissionsProvider value={permissions}>
      <FinanceSaleReview item={item} onChanged={() => {}} />
    </AccessPermissionsProvider>,
  );
  expect(html).toContain('جهان آکادمی');
  expect(html).toContain('جهان باستان');
  expect(html).toContain('20,000 EUR');
  expect(html).toContain('پرداخت نشده');
  expect(html).toMatch(/<button[^>]*>تأیید فروش/);
  expect(html).not.toMatch(/<button[^>]*>رد فروش/);
});
it('requires a reason to return a sale to its owner', () => {
  const permissions = ['finance.review.return'];
  const html = renderToStaticMarkup(
    <AccessPermissionsProvider value={permissions}>
      <FinanceSaleReview item={item} onChanged={() => {}} />
    </AccessPermissionsProvider>,
  );
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>بازگشت برای اصلاح/);
});

it('shows purchase permission and preserves the source owner’s correction reason', () => {
  const review = {
    ...item,
    kind: 'PURCHASE_REVIEW',
    saleReview: undefined,
    purchaseReview: { sourceType: 'SERVICE', decisions: [] },
  } as unknown as FinanceInboxItemV1;
  const html = renderToStaticMarkup(
    <AccessPermissionsProvider value={['finance.purchase.approve']}>
      <FinanceSaleReview item={review} onChanged={() => {}} />
    </AccessPermissionsProvider>,
  );
  expect(html).toContain('تأیید خرید');
  expect(html).not.toContain('تأیید فروش');
  const archived = renderToStaticMarkup(
    <PurchaseReviewOutcome
      title="خرید هتل"
      review={{
        status: 'CORRECTION_REQUIRED',
        reason: 'شماره فاکتور ناقص است',
        decidedAt: '2026-11-29T10:00:00Z',
      }}
    />,
  );
  expect(archived).toContain('برای اصلاح برگشت خورد');
  expect(archived).toContain('شماره فاکتور ناقص است');
});
