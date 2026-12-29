'use client';

import type {
  FinanceInboxItemV1,
  FinancePaymentMethodOptionV1,
  FinanceSettlementAccountKind,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { formatSalesMoney } from '@/components/ui/money-input';
import { currencySymbol } from '@/lib/currency-symbol';
import { useAccessPermissions } from '@/modules/iam/access-context';

export type EmployeeAdvanceDetail = {
  workbenchRequestId: string;
  personnelCode: string;
  companyName: string;
  branchName: string;
  unitName: string;
  requestedAmount: string;
  requestedAt: string;
  approvedAt: string;
  approvedByName: string;
};

export type OperationalRevision = {
  id: string;
  action: string;
  reason: string;
  createdAt: string;
  paidAmount?: string | null;
  transferAt?: string | null;
  paymentReference?: string | null;
  reversesPaymentId?: string | null;
  actorName?: string | null;
};

export function isEmployeeAdvance(item: FinanceInboxItemV1) {
  return (
    item.kind === 'OPERATIONAL_REQUEST' &&
    item.operationSubtype === 'EMPLOYEE_ADVANCE'
  );
}

export function needsBankPayee(
  advance: boolean,
  kind: FinanceSettlementAccountKind | undefined,
  channel: FinancePaymentMethodOptionV1['channel'] | undefined,
) {
  return channel === 'BANK_TRANSFER' || (advance && kind === 'BANK');
}

export function advancePaymentLabel(item: FinanceInboxItemV1) {
  if (!isEmployeeAdvance(item)) return null;
  if (item.employeeAdvanceLastAction === 'REVERSE') return 'پرداخت برگشت‌خورده';
  if (item.employeeAdvanceLastAction === 'PAYMENT_FAILED')
    return 'پرداخت ناموفق';
  if (['NEW', 'UNDER_REVIEW', 'APPROVED'].includes(item.status))
    return 'در انتظار پرداخت';
  if (item.status === 'PAID') return 'پرداخت‌شده';
  return null;
}

/** The calendar emits a local civil minute. Modern Tehran dates have UTC+03:30. */
export function advancePaymentInput(
  amount: string,
  remaining: string,
  paidAt: string,
  approvedAt: string,
  reference: string,
  revisions: readonly OperationalRevision[],
  now = Date.now(),
) {
  if (
    amount &&
    (!/^[1-9]\d{0,17}$/.test(amount) ||
      !/^\d+(?:\.0{1,4})?$/.test(remaining) ||
      BigInt(amount) > BigInt(remaining.split('.')[0]!))
  )
    return {
      error: 'مبلغ پرداخت باید به ریال، مثبت و حداکثر برابر مانده باشد.',
    };
  const ref = reference.trim();
  if (
    ref &&
    revisions.some((r) => r.action === 'PAY' && r.paymentReference === ref)
  )
    return { error: 'این شماره پیگیری قبلاً ثبت شده است.' };
  if (!paidAt) return {};
  const time = Date.parse(paidAt + '+03:30');
  const approval = Date.parse(approvedAt);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(paidAt) ||
    !Number.isFinite(time) ||
    !Number.isFinite(approval) ||
    new Date(paidAt + 'Z').toISOString().slice(0, 16) !== paidAt ||
    time < approval ||
    time > now
  )
    return { error: 'زمان پرداخت باید از زمان تأیید تا اکنون باشد.' };
  return amount && ref && ref.length <= 160
    ? { transferAt: new Date(time).toISOString() }
    : {};
}

const date = new Intl.DateTimeFormat('fa-IR', {
  timeZone: 'Asia/Tehran',
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function AdvanceFacts({ advance }: { advance: EmployeeAdvanceDetail }) {
  return (
    <dl className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {[
        ['کد پرسنلی', advance.personnelCode],
        ['نام شرکت', advance.companyName],
        ['شعبه', advance.branchName],
        ['واحد سازمانی', advance.unitName],
        [
          'مبلغ درخواستی',
          formatSalesMoney(advance.requestedAmount) +
            ' ' +
            currencySymbol('IRR'),
        ],
        ['تاریخ ثبت درخواست', date.format(new Date(advance.requestedAt))],
        ['تاریخ تأیید منابع انسانی', date.format(new Date(advance.approvedAt))],
        ['تأییدکننده', advance.approvedByName],
      ].map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="break-words font-semibold">{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AdvanceOperations({
  revisions,
  status,
  disabled,
  act,
}: {
  revisions: readonly OperationalRevision[];
  status: string;
  disabled: boolean;
  act: (
    action: 'REVERSE' | 'PAYMENT_FAILED' | 'CANCEL',
    originalPaymentId?: string,
  ) => void;
}) {
  const permissions = useAccessPermissions();
  const canPay = permissions?.includes('finance.payment.create');
  const canReverse =
    canPay &&
    permissions?.includes('finance.journal.reverse') &&
    ['PAYING', 'PAID', 'CANCELLED'].includes(status);
  const payments = revisions.filter((r) => r.action === 'PAY');
  const reversed = new Set(
    revisions
      .filter((r) => r.action === 'REVERSE')
      .map((r) => r.reversesPaymentId),
  );
  return (
    <>
      {payments.map((payment) => (
        <div
          className="flex flex-wrap items-center gap-2 border-b py-2 text-sm"
          key={payment.id}
        >
          <bdi>
            {payment.paidAmount && formatSalesMoney(payment.paidAmount)}{' '}
            {currencySymbol('IRR')}
          </bdi>
          {payment.transferAt && (
            <span>{date.format(new Date(payment.transferAt))}</span>
          )}
          <span>
            شماره پیگیری پرداخت <bdi>{payment.paymentReference}</bdi>
          </span>
          <span>
            ثبت‌کننده پرداخت <bdi>{payment.actorName || '—'}</bdi>
          </span>
          {reversed.has(payment.id) ? (
            <span>پرداخت برگشت‌خورده</span>
          ) : canReverse ? (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                if (
                  window.confirm(
                    'این پرداخت برگشت داده شود؟' +
                      '\n' +
                      payment.paymentReference,
                  )
                )
                  act('REVERSE', payment.id);
              }}
            >
              برگشت پرداخت
            </Button>
          ) : null}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {canPay && ['APPROVED', 'PAYING'].includes(status) && (
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => act('PAYMENT_FAILED')}
          >
            ثبت پرداخت ناموفق
          </Button>
        )}
        {permissions?.includes('finance.request.manage') &&
          !payments.length &&
          ['NEW', 'UNDER_REVIEW', 'APPROVED', 'CORRECTION_REQUIRED'].includes(
            status,
          ) && (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                if (window.confirm('این درخواست مساعده لغو شود؟'))
                  act('CANCEL');
              }}
            >
              لغو درخواست
            </Button>
          )}
      </div>
    </>
  );
}
