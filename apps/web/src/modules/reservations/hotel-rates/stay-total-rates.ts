import type { HotelOccupancyRateV1 } from '@nora/contracts';

export const totalColumns = [
  'DBL',
  'SNG',
  'EXT ADL',
  'CHD WB',
  'CHD NB',
] as const;
export type TotalPrices = Partial<
  Record<(typeof totalColumns)[number], string>
>;

export function buildStayTotals(
  prices: TotalPrices,
  currencyCode: string,
  startsOn: string,
  endsOnExclusive: string,
): HotelOccupancyRateV1[] | null {
  if (!startsOn || startsOn >= endsOnExclusive || !endsOnExclusive) return null;
  const rates: HotelOccupancyRateV1[] = [];
  for (const composition of totalColumns) {
    const amount = prices[composition];
    if (!amount) continue;
    if (
      !/^\d{1,12}(?:\.\d{1,2})?$/.test(amount) ||
      (currencyCode === 'IRR' && !Number.isInteger(Number(amount)))
    )
      return null;
    const adults = { DBL: 2, SNG: 1, 'EXT ADL': 3, 'CHD WB': 0, 'CHD NB': 0 }[
      composition
    ];
    const childAges =
      composition === 'CHD WB'
        ? [{ min: 6, maxExclusive: 12 }]
        : composition === 'CHD NB'
          ? [{ min: 2, maxExclusive: 6 }]
          : [];
    rates.push({
      composition,
      adults,
      childAges,
      amount,
      board: '',
      currencyCode,
      startsOn,
      endsOnExclusive,
      exactStay: true,
      amountBasis: 'PERSON_STAY',
    });
  }
  if ((!prices.DBL && !prices.SNG) || (prices['EXT ADL'] && !prices.DBL))
    return null;
  return rates.length ? rates : null;
}
