import type { PurchaseReviewOutcomeV1 } from '@nora/contracts';
export function PurchaseReviewOutcome({
  review,
  title,
}: {
  review: PurchaseReviewOutcomeV1;
  title: string;
}) {
  return (
    <p className="text-sm">
      <strong>{title}</strong> ·{' '}
      {
        {
          APPROVED: 'خرید تأیید شد',
          REJECTED: 'خرید رد شد',
          CORRECTION_REQUIRED: 'برای اصلاح برگشت خورد',
        }[review.status]
      }{' '}
      · {new Date(review.decidedAt).toLocaleDateString('fa-IR')}
      {review.reason && ' · ' + review.reason}
    </p>
  );
}
