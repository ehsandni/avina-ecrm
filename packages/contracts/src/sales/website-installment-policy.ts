import { moneyUnits } from './pricing';
import type { SalesAgreedPaymentTerms } from './agreed-payment-terms';
export function websiteInstallmentPolicy(raw: unknown, site: string) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const config = raw as Record<string, unknown>;
  if (config[site + '-enabled'] !== true) return null;
  const percent = (value: unknown) => {
    const text = String(value ?? '');
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'));
  };
  const minimum = percent(config[site + '-min']),
    maximum = percent(config[site + '-max']);
  if (
    minimum === null ||
    maximum === null ||
    minimum > maximum ||
    maximum > 10000n
  )
    return null;
  return {
    guarantee: websiteGuaranteePolicy(config, site),
    minimumBasisPoints: minimum.toString(),
    maximumBasisPoints: maximum.toString(),
  };
}
export function assertWebsiteInstallmentBounds(
  terms: SalesAgreedPaymentTerms,
  totals: { amount: string; currencyCode: string }[],
  policy: ReturnType<typeof websiteInstallmentPolicy>,
) {
  if (!policy)
    throw new Error('سیاست معتبر پیش‌پرداخت اقساطی سایت تعیین نشده است.');
  for (const plan of terms.plans) {
    const total = totals.find((t) => t.currencyCode === plan.currencyCode);
    if (
      !total ||
      moneyUnits(plan.downPayment) * 10000n <
        moneyUnits(total.amount) * BigInt(policy.minimumBasisPoints) ||
      moneyUnits(plan.downPayment) * 10000n >
        moneyUnits(total.amount) * BigInt(policy.maximumBasisPoints)
    )
      throw new Error('پیش‌پرداخت خارج از محدوده مصوب سایت است.');
  }
}

function websiteGuaranteePolicy(config: Record<string, unknown>, site: string) {
  const count = Number(config[site + '-check-count']);
  const amount = String(config[site + '-check-amount'] ?? '').trim();
  const currencyCode = String(config[site + '-check-currency'] ?? '')
    .trim()
    .toUpperCase();
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100 ||
    !/^\d{1,20}(\.\d{1,4})?$/.test(amount) ||
    moneyUnits(amount) <= 0n ||
    !/^[A-Z]{3}$/.test(currencyCode)
  )
    return null;
  return { count, amount, currencyCode };
}
