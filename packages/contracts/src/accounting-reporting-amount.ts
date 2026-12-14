/** Convert a book amount using book units per reporting unit. Round the exact
 * quotient once, including when either operand has 18 fractional digits. */
export function accountingReportingAmount(
  bookAmount: string,
  rate: string,
  digits: number,
  rounding = 'AUTO',
): string | null {
  const decimal = /^(\d{1,20})(?:\.(\d{1,18}))?$/;
  const amountParts = decimal.exec(bookAmount);
  const rateParts = decimal.exec(rate);
  if (
    !amountParts ||
    !rateParts ||
    !Number.isInteger(digits) ||
    digits < 0 ||
    digits > 18
  )
    return null;
  const units = (parts: RegExpExecArray) =>
    BigInt(parts[1]! + (parts[2] ?? '').padEnd(18, '0'));
  const denominator = units(rateParts);
  if (denominator === 0n) return null;
  const scale = 10n ** BigInt(digits);
  const numerator = units(amountParts) * scale;
  const remainder = numerator % denominator;
  const roundUp =
    rounding === 'UP'
      ? remainder > 0n
      : rounding !== 'DOWN' && remainder * 2n >= denominator;
  const rounded = numerator / denominator + (roundUp ? 1n : 0n);
  const whole = (rounded / scale).toString();
  if (whole.length > 20) return null;
  const fraction = (rounded % scale)
    .toString()
    .padStart(digits, '0')
    .replace(/0+$/, '');
  return fraction ? whole + '.' + fraction : whole;
}
