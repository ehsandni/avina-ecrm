import type { SalesPriceComponentInput } from './index';
import { moneyUnits } from './pricing';

export interface SalesAgreedPaymentPlan {
  currencyCode: string;
  downPayment: string;
  balanceDueAt: string | null;
  installments: { amount: string; dueAt: string }[];
}

/** Explicit opt-in for new agreements. Stored version-one terms retain their rules. */
export interface SalesAgreedPaymentTerms {
  version: 2;
  cancellationPolicy?: SalesCancellationPolicy;
  mode: 'FULL_PAYMENT' | 'DEPOSIT' | 'INSTALLMENTS';
  websiteGuarantee?: {
    count: number;
    amount: string;
    currencyCode: string;
    policyVersion: number;
  };
  channel: 'PHONE' | 'IN_PERSON' | 'WEBSITE';
  plans: SalesAgreedPaymentPlan[];
}

export interface SalesCancellationPolicy {
  reference: string;
  version: number;
  text: string;
}

function day(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error('تاریخ برنامه پرداخت معتبر نیست.');
  const date = new Date(value + 'T00:00:00Z');
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new Error('تاریخ برنامه پرداخت معتبر نیست.');
}

export function validateAgreedPaymentTerms(
  terms: SalesAgreedPaymentTerms,
  components: readonly SalesPriceComponentInput[],
) {
  if (
    !terms ||
    terms.version !== 2 ||
    !['FULL_PAYMENT', 'DEPOSIT', 'INSTALLMENTS'].includes(terms.mode) ||
    !['PHONE', 'IN_PERSON', 'WEBSITE'].includes(terms.channel) ||
    !Array.isArray(terms.plans) ||
    (terms.channel === 'WEBSITE' && terms.mode === 'DEPOSIT')
  )
    throw new Error('روش فروش یا کانال شرایط پرداخت معتبر نیست.');
  const totals = new Map<string, bigint>();
  const policy = terms.cancellationPolicy;
  if (
    policy !== undefined &&
    (!policy ||
      !/^[a-f0-9]{64}$/.test(policy.reference) ||
      !Number.isSafeInteger(policy.version) ||
      policy.version < 1 ||
      typeof policy.text !== 'string' ||
      !policy.text.trim() ||
      policy.text.length > 2000)
  )
    throw new Error('نسخه شرایط استرداد معتبر نیست.');
  for (const part of components) {
    totals.set(
      part.currencyCode,
      (totals.get(part.currencyCode) ?? 0n) +
        moneyUnits(part.amount) * (part.type === 'DISCOUNT' ? -1n : 1n),
    );
  }
  const positive = [...totals].filter(([, amount]) => amount > 0n);
  if (
    !positive.length ||
    terms.plans.length !== positive.length ||
    new Set(terms.plans.map((p) => p?.currencyCode)).size !== positive.length
  )
    throw new Error('شرایط پرداخت همه ارزهای قرارداد را مشخص کنید.');
  for (const [currency, total] of positive) {
    const plan = terms.plans.find((p) => p?.currencyCode === currency);
    if (
      !plan ||
      typeof plan.downPayment !== 'string' ||
      !/^\d{1,20}(\.\d{1,4})?$/.test(plan.downPayment) ||
      !Array.isArray(plan.installments)
    )
      throw new Error('مبلغ پیش‌پرداخت و برنامه توافقی را کامل کنید.');
    const down = moneyUnits(plan.downPayment);
    if (down < 0n || down > total)
      throw new Error('پیش‌پرداخت باید در محدوده مبلغ قرارداد باشد.');
    if (terms.mode === 'FULL_PAYMENT') {
      if (
        down !== total ||
        plan.installments.length ||
        plan.balanceDueAt !== null
      )
        throw new Error(
          'در فروش یکجا، مبلغ برنامه باید برابر کل همان ارز باشد.',
        );
    } else if (terms.mode === 'DEPOSIT') {
      if (down <= 0n || down >= total || plan.installments.length)
        throw new Error('پیش‌پرداخت باید مثبت و کمتر از مبلغ قرارداد باشد.');
      day(plan.balanceDueAt);
    } else {
      if (
        down >= total ||
        plan.balanceDueAt !== null ||
        !plan.installments.length ||
        plan.installments.length > 120
      )
        throw new Error('مانده و اقساط توافقی را مشخص کنید.');
      let scheduled = 0n;
      for (const installment of plan.installments) {
        if (
          typeof installment?.amount !== 'string' ||
          !/^\d{1,20}(\.\d{1,4})?$/.test(installment.amount) ||
          moneyUnits(installment.amount) <= 0n
        )
          throw new Error('مبلغ هر قسط باید مثبت و معتبر باشد.');
        day(installment.dueAt);
        scheduled += moneyUnits(installment.amount);
      }
      if (scheduled !== total - down)
        throw new Error('جمع اقساط باید با مانده همان ارز برابر باشد.');
    }
  }
}
