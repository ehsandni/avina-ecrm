'use client';
import { FinanceContractWorkflowPanel } from './finance-contract-workflow';
import { useRef, useState } from 'react';
import type {
  FinanceInboxItemV1,
  FinanceReviewCommandV1,
  FinanceReviewDecision,
} from '@nora/contracts';
import { formatSalesMoney } from '@/components/ui/money-input';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-controls';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { apiRequest } from '../api/finance-inbox-api';
const saleLabels = {
  APPROVE: 'تأیید فروش',
  REJECT: 'رد فروش',
  CORRECTION_REQUIRED: 'بازگشت برای اصلاح',
} as const;
const saleGrants = {
  APPROVE: 'finance.sale.approve',
  REJECT: 'finance.sale.reject',
  CORRECTION_REQUIRED: 'finance.review.return',
} as const;
const settlement: Record<string, string> = {
  UNPAID: 'پرداخت نشده',
  PARTIALLY_SETTLED: 'تسویهٔ جزئی',
  OVERPAID: 'اضافه‌پرداخت',
  SETTLED: 'تسویه شده',
};
const reviewLabels: Partial<Record<FinanceInboxItemV1['status'], string>> = {
  APPROVED: 'تأیید مالی شده',
  REJECTED: 'فروش رد شده',
  CORRECTION_REQUIRED: 'در انتظار اصلاح فروش',
  NEW: 'در انتظار بررسی مالی',
};
const stages: Record<string, string> = {
  CONFIRMED: 'تأیید فروش',
  SENT_TO_RESERVATIONS: 'ارسال به رزرواسیون',
  IN_PROGRESS: 'در حال انجام',
  COMPLETED: 'تکمیل شده',
};
export function FinanceSaleReview({
  item,
  onChanged,
}: {
  item: FinanceInboxItemV1;
  onChanged: () => void;
}) {
  const permissions = useAccessPermissions();
  const [reason, setReason] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef<{ key: string; body: FinanceReviewCommandV1 } | null>(
    null,
  );
  const review = item.saleReview;
  const purchase = item.purchaseReview;
  if (!review && !purchase) return null;
  const labels = purchase
    ? { ...saleLabels, APPROVE: 'تأیید خرید', REJECT: 'رد خرید' }
    : saleLabels;
  const grants = purchase
    ? ({
        ...saleGrants,
        APPROVE: 'finance.purchase.approve',
        REJECT: 'finance.purchase.reject',
      } as const)
    : saleGrants;
  const decisions = purchase?.decisions ?? review!.decisions;
  async function decide(action: FinanceReviewDecision) {
    if (busy) return;
    const key = JSON.stringify([
      item.id,
      item.sourceVersion,
      item.financeVersion,
      action,
      reason.trim(),
    ]);
    if (pending.current?.key !== key)
      pending.current = {
        key,
        body: {
          operationId: crypto.randomUUID(),
          sourceVersion: item.sourceVersion,
          expectedFinanceVersion: item.financeVersion ?? 0,
          action,
          reason: reason.trim(),
        },
      };
    setBusy(true);
    setError('');
    try {
      await apiRequest(
        purchase
          ? '/finance/inbox/purchase-reviews/' +
              purchase.sourceType +
              '/' +
              item.sourceReference +
              '/decision'
          : '/finance/inbox/sale-contracts/' +
              item.sourceReference +
              '/decision',
        { method: 'POST', body: JSON.stringify(pending.current.body) },
      );
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ثبت تصمیم ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }
  const actions = (Object.keys(labels) as FinanceReviewDecision[]).filter(
    (action) => permissions?.includes(grants[action]),
  );
  return (
    <section
      className="space-y-3 rounded-md border p-3"
      aria-label={purchase ? 'بررسی سند خرید' : 'بررسی سند فروش'}
    >
      <h4 className="font-bold">{purchase ? 'سند خرید' : 'سند فروش'}</h4>
      {review && (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {[
            ['صادرکننده', review.issuerName],
            ['شرکت مالی', review.financialCompany],
            ['سایت مبدأ', review.site],
            [
              'فروشنده',
              review.staff?.name ??
                item.requesterDisplaySnapshot ??
                review.salespersonId,
            ],
            [
              'کد پرسنلی',
              review.staff?.personnelCode ?? 'ارتباط پرسنلی تعیین نشده',
            ],
            [
              'تفصیلی مشتری',
              review.customerDetails
                ?.map((d) => d.code + ' · ' + d.title)
                .join('، ') || 'تعیین نشده',
            ],
            ['شناسه پرداخت‌کننده', review.payerId],
            [
              'وضعیت قرارداد',
              stages[review.sourceStatus] ?? review.sourceStatus,
            ],
            [
              'تسویه مشتری',
              settlement[review.settlementStatus] ?? review.settlementStatus,
            ],
            [
              'مبلغ قرارداد',
              review.totals
                .map((t) => formatSalesMoney(t.amount) + ' ' + t.currencyCode)
                .join('، '),
            ],
            ['نسخه قرارداد', String(item.sourceVersion)],
            ['وضعیت بررسی مالی', reviewLabels[item.status] ?? item.status],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value || 'ثبت نشده'}</dd>
            </div>
          ))}
        </dl>
      )}
      {decisions.length > 0 && (
        <ol
          className="space-y-1 border-t pt-2"
          aria-label={purchase ? 'سوابق بررسی خرید' : 'سوابق بررسی فروش'}
        >
          {decisions.map((d) => (
            <li key={d.id}>
              {labels[d.action]} · نسخه {d.sourceVersion} ·{' '}
              {new Date(d.decidedAt).toLocaleString('fa-IR')} · {d.actorId}
              {d.reason && ' · ' + d.reason}
            </li>
          ))}
        </ol>
      )}
      {item.status === 'NEW' && actions.length > 0 && (
        <>
          <label className="grid gap-1">
            علت رد یا بازگشت برای اصلاح
            <Textarea
              value={reason}
              disabled={busy}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {actions.map((a) => (
              <Button
                key={a}
                variant={a === 'APPROVE' ? 'primary' : 'outline'}
                disabled={busy || (a !== 'APPROVE' && !reason.trim())}
                onClick={() => void decide(a)}
              >
                {labels[a]}
              </Button>
            ))}
          </div>
        </>
      )}
      {review?.workflowVersion === 2 && (
        <FinanceContractWorkflowPanel contractId={item.sourceReference} />
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
