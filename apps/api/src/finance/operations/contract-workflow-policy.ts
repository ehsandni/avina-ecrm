import { Prisma } from '@nora/database';
import type {
  FinanceAuthorizationType,
  SalesAgreedPaymentTerms,
  FinanceContractWorkflowView,
} from '@nora/contracts';
type Check = {
  required: boolean;
  imageStatus: string;
  originalStatus: string;
  originalReceivedAt: Date | null;
  status: string;
};
export function hasDeferredTravelBalance(
  terms: SalesAgreedPaymentTerms,
  departureDate: Date,
  balances: { currencyCode: string; outstanding: string }[],
) {
  const travelDay = departureDate.toISOString().slice(0, 10);
  return (
    terms.mode === 'DEPOSIT' &&
    terms.plans.some(
      (plan) =>
        plan.balanceDueAt !== null &&
        plan.balanceDueAt >= travelDay &&
        balances.some(
          (balance) =>
            balance.currencyCode === plan.currencyCode &&
            new Prisma.Decimal(balance.outstanding).gt(0),
        ),
    )
  );
}

export function evaluateContractWorkflow(input: {
  terms: SalesAgreedPaymentTerms;
  status: string;
  departureDate: Date;
  balances: {
    currencyCode: string;
    amount: string;
    confirmedPaid: string;
    outstanding: string;
  }[];
  checks: Check[];
  deadlineAt: Date | null;
  grants: FinanceAuthorizationType[];
  revoked: FinanceAuthorizationType[];
  now: Date;
}) {
  const granted = (type: FinanceAuthorizationType) =>
    input.grants.includes(type);
  const revoked = (type: FinanceAuthorizationType) =>
    input.revoked.includes(type);
  const blocked = ['DRAFT', 'PENDING_CONFIRMATION', 'CANCELLED'].includes(
    input.status,
  );
  const cancellationHold = granted('CANCELLATION');
  const fullyPaid =
    input.balances.length > 0 &&
    input.balances.every((b) => new Prisma.Decimal(b.outstanding).lte(0));
  const hasDeposit =
    input.terms.plans.length > 0 &&
    input.terms.plans.every((plan) => {
      const paid =
        input.balances.find((b) => b.currencyCode === plan.currencyCode)
          ?.confirmedPaid ?? '0';
      return (
        new Prisma.Decimal(plan.downPayment).gt(0) &&
        new Prisma.Decimal(paid).gte(plan.downPayment)
      );
    });
  const required = input.checks.filter(
    (c) => c.required && c.status !== 'REPLACED',
  );
  const imagesReady =
    required.length > 0 &&
    required.every(
      (c) =>
        c.imageStatus === 'APPROVED' &&
        !['CANCELLED', 'RETURNED'].includes(c.status),
    );
  const received =
    required.length > 0 && required.every((c) => c.originalReceivedAt !== null);
  const originalsReady =
    received && required.every((c) => c.originalStatus === 'APPROVED');
  const onTime =
    !!input.deadlineAt &&
    received &&
    required.every(
      (c) => c.originalReceivedAt!.getTime() <= input.deadlineAt!.getTime(),
    );
  const beforeTravel =
    required.length > 0 &&
    received &&
    required.every(
      (c) => c.originalReceivedAt!.getTime() < input.departureDate.getTime(),
    );
  const installment = input.terms.mode === 'INSTALLMENTS';
  const deferred = hasDeferredTravelBalance(
    input.terms,
    input.departureDate,
    input.balances,
  );
  const depositReady =
    hasDeposit || (installment && granted('INSTALLMENTS_WITHOUT_DEPOSIT'));
  const ordinaryOperation =
    input.terms.mode === 'FULL_PAYMENT'
      ? fullyPaid
      : !deferred && depositReady && (!installment || imagesReady);
  const collateralReady =
    !deferred ||
    (imagesReady &&
      originalsReady &&
      (beforeTravel || granted('TRAVEL_WITHOUT_ORIGINAL')));
  const reservationWaiver =
    input.terms.mode === 'DEPOSIT' && granted('RESERVATION_WITHOUT_DEPOSIT');
  const reservationAllowed =
    !blocked &&
    !cancellationHold &&
    !revoked('RESERVATION_START') &&
    collateralReady &&
    (ordinaryOperation || granted('RESERVATION_START') || reservationWaiver);
  const releaseNormal = installment
    ? depositReady &&
      imagesReady &&
      originalsReady &&
      (beforeTravel || granted('TRAVEL_WITHOUT_ORIGINAL'))
    : fullyPaid;
  const releaseAllowed =
    !blocked &&
    !cancellationHold &&
    !revoked('DOCUMENT_RELEASE') &&
    (releaseNormal || granted('DOCUMENT_RELEASE'));
  let guaranteeStatus: FinanceContractWorkflowView['guaranteeStatus'] =
    'NOT_REQUIRED';
  if (installment || deferred)
    guaranteeStatus = required.some(
      (c) =>
        c.imageStatus === 'REJECTED' ||
        c.originalStatus === 'REJECTED' ||
        ['RETURNED', 'CANCELLED'].includes(c.status),
    )
      ? 'CORRECTION_REQUIRED'
      : originalsReady && imagesReady
        ? 'COMPLETE'
        : received
          ? 'FINANCE_REVIEW_PENDING'
          : input.deadlineAt && input.now > input.deadlineAt
            ? 'OVERDUE'
            : imagesReady
              ? 'ORIGINALS_PENDING'
              : 'IMAGES_PENDING';
  return {
    reservationAllowed,
    issueAllowed:
      !blocked &&
      !cancellationHold &&
      !revoked('DOCUMENT_ISSUE') &&
      collateralReady &&
      (ordinaryOperation || granted('DOCUMENT_ISSUE')),
    releaseAllowed,
    cancellationAuthorized: !blocked && granted('CANCELLATION'),
    guaranteeStatus,
    originalsReceivedOnTime: onTime,
    blockers: [
      ...(blocked ? ['وضعیت قرارداد اجازه عملیات نمی‌دهد.'] : []),
      ...(deferred
        ? [
            'برای مانده با سررسید روز سفر یا بعد از آن، دریافت و تأیید چک تضمین و مجوز مالی اقدام لازم است.',
          ]
        : !ordinaryOperation
          ? ['شرایط دریافت یا تضامین برای شروع عادی عملیات کامل نیست.']
          : []),
      ...(!releaseNormal ? ['شرایط تحویل عادی مدارک کامل نیست.'] : []),
      ...(guaranteeStatus === 'OVERDUE'
        ? ['مهلت دریافت اصل چک گذشته است؛ تصمیم مالی لازم است.']
        : []),
    ],
  };
}
