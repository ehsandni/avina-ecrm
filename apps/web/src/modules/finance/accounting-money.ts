import type { AccountingFxSnapshotV1, AccountingLineV1 } from '@nora/contracts';
// Display-only exact totals. Posting amounts and currency rounding remain server validated.
function scaled(value: string): bigint | null {
  const n = value
    .trim()
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');
  if (n.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d{1,18})?$/.test(n))
    return null;
  const clean = n.replaceAll(',', '') || '0';
  if (!/^\d{1,20}(\.\d{1,18})?$/.test(clean)) return null;
  const [whole, fraction = ''] = clean.split('.');
  return BigInt(whole!) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
}
const formatted = (n: bigint) => {
  const sign = n < 0n ? '-' : '';
  const value = n < 0n ? -n : n;
  const tail = (value % 10n ** 18n)
    .toString()
    .padStart(18, '0')
    .replace(/0+$/, '');
  return sign + (value / 10n ** 18n).toString() + (tail ? '.' + tail : '');
};
export function journalDisplayTotals(
  rows: { debit: string; credit: string }[],
) {
  let debit = 0n,
    credit = 0n;
  for (const row of rows) {
    const d = scaled(row.debit),
      c = scaled(row.credit);
    if (d === null || c === null)
      return {
        valid: false,
        debit: '',
        credit: '',
        difference: '',
        balanced: false,
      };
    debit += d;
    credit += c;
  }
  return {
    valid: true,
    debit: formatted(debit),
    credit: formatted(credit),
    difference: formatted(debit - credit),
    balanced: debit === credit && debit > 0n,
  };
}

// Both operands have 18 decimal places. Round the exact ratio only once.
function roundedAmount(n: bigint, d: bigint, digits: number, mode: string) {
  const scale = 10n ** BigInt(digits);
  const quotient = (n * scale) / d,
    remainder = (n * scale) % d;
  const up =
    mode === 'UP'
      ? remainder > 0n
      : mode !== 'DOWN' &&
        (2n * remainder > d ||
          (2n * remainder === d &&
            (mode === 'HALF_UP' || quotient % 2n === 1n)));
  return formatted((quotient + (up ? 1n : 0n)) * (10n ** 18n / scale));
}

export function manualFxAmounts(
  line: AccountingLineV1,
  fx: AccountingFxSnapshotV1,
  baseCurrency: string,
  from: 'foreignAmount' | 'debit' | 'credit',
): Partial<AccountingLineV1> {
  const rate = scaled(fx.rate),
    amount = scaled(line[from] ?? '');
  if (!rate || amount === null) return {};
  const precision = fx.currencyPolicy;
  const mode =
    precision?.rounding === 'UP' || precision?.rounding === 'DOWN'
      ? precision.rounding
      : baseCurrency === 'IRR'
        ? 'HALF_UP'
        : 'HALF_EVEN';
  if (from === 'foreignAmount') {
    const side = (scaled(line.credit) ?? 0n) > 0n ? 'credit' : 'debit';
    return {
      [side]: roundedAmount(
        amount * rate,
        10n ** 36n,
        precision?.baseDigits ?? (baseCurrency === 'IRR' ? 0 : 2),
        mode,
      ),
    };
  }
  return {
    foreignAmount: amount
      ? roundedAmount(amount, rate, precision?.foreignDigits ?? 18, 'HALF_UP')
      : null,
  };
}
