import {
  hotelStayPriceAdults,
  hotelStayPriceChildAges,
  hotelStayPriceKinds,
  type HotelOccupancyRateV1,
  type HotelStayPersonPrices,
} from '@nora/contracts';

export const totalColumns = hotelStayPriceKinds;
export type TotalPrices = HotelStayPersonPrices;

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
    rates.push({
      composition,
      adults: hotelStayPriceAdults[composition],
      childAges: hotelStayPriceChildAges(composition),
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
