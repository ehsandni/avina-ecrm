/** Round only the final displayed price, preserving precision in the ledger. */
export function wholePrice(value: string, persons = 1) {
  if (!/^-?\d+(?:\.\d+)?$/.test(value)) return value;
  const [whole = '0', fraction = ''] = value.split('.');
  const denominator = 10n ** BigInt(fraction.length) * BigInt(persons);
  const units = BigInt(whole + fraction);
  return String((units > 0n ? units + denominator - 1n : units) / denominator);
}
