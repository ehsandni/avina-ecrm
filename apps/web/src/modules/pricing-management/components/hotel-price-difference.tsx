import { moneyDecimal } from '@nora/contracts';
import { formatSalesMoney } from '@/components/ui/money-input';
import { currencySymbol } from '@/lib/currency-symbol';

function priceUnits(value: string) {
  if (!/^\d{1,20}(?:\.\d{1,4})?$/.test(value)) return undefined;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(4, '0'));
}

function priceDifference(purchase: string, sale: string, currency: string) {
  const base = priceUnits(purchase);
  const finalPrice = priceUnits(sale);
  // The sale field may be empty or incomplete while the operator edits it.
  if (base === undefined || finalPrice === undefined) return undefined;
  const difference = finalPrice - base;
  if (difference === 0n)
    return { text: 'بدون تغییر', tone: 'text-muted-foreground' };
  const increase = difference > 0n;
  const magnitude = increase ? difference : -difference;
  const amount = formatSalesMoney(moneyDecimal(magnitude));
  const percent = base > 0n ? (magnitude * 10_000n + base / 2n) / base : null;
  return {
    text:
      `${increase ? '+' : '−'}${amount} ${currencySymbol(currency)}` +
      (percent === null
        ? ''
        : ` (${percent === 0n ? '<0.01' : formatSalesMoney(moneyDecimal(percent * 100n))}%)`),
    tone: increase
      ? 'text-emerald-700 dark:text-emerald-300'
      : 'text-red-700 dark:text-red-300',
  };
}

export function HotelPriceDifference({
  purchase,
  sale,
  currency,
}: {
  purchase: string;
  sale?: string | undefined;
  currency: string;
}) {
  const difference =
    sale === undefined ? undefined : priceDifference(purchase, sale, currency);
  if (!difference) return null;
  return (
    <span className="w-0 min-w-0 flex-1 ps-2 text-end">
      <bdi
        dir="ltr"
        title={difference.text}
        className={`inline-block max-w-full truncate align-middle text-xs font-medium tabular-nums ${difference.tone}`}
      >
        {difference.text}
      </bdi>
    </span>
  );
}
