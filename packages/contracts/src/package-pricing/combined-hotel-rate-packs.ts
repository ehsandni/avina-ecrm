import { validHotelStay } from './hotel-shared-period';

export interface CombinedRateDestinationV1 {
  cityId: string;
  nights: number;
}

export const hotelStayPriceKinds = [
  'DBL',
  'SNG',
  'EXT ADL',
  'CHD WB',
  'CHD NB',
] as const;
export type HotelStayPriceKind = (typeof hotelStayPriceKinds)[number];
export type HotelStayPersonPrices = Partial<Record<HotelStayPriceKind, string>>;

export const hotelStayPriceAdults: Record<HotelStayPriceKind, number> = {
  DBL: 2,
  SNG: 1,
  'EXT ADL': 3,
  'CHD WB': 0,
  'CHD NB': 0,
};

export function hotelStayPriceChildAges(kind: HotelStayPriceKind) {
  if (kind === 'CHD WB') return [{ min: 6, maxExclusive: 12 }];
  if (kind === 'CHD NB') return [{ min: 2, maxExclusive: 6 }];
  return [];
}

export function validCombinedPersonPrices(
  prices: HotelStayPersonPrices,
  currencyCode: string,
) {
  const pattern =
    currencyCode === 'IRR' ? /^\d{1,15}$/ : /^\d{1,15}(?:\.\d{1,2})?$/;
  return (
    Boolean(prices.DBL || prices.SNG) &&
    Boolean(
      prices.DBL ||
      !(prices['EXT ADL'] || prices['CHD WB'] || prices['CHD NB']),
    ) &&
    Object.values(prices).every((value) => pattern.test(value))
  );
}

export interface CombinedRateRowV1 {
  hotelIds: string[];
  currencyCode: string;
  /** Legacy two-person room total. */
  total?: string;
  /** Per-person amounts for the entire itinerary. */
  personPrices?: HotelStayPersonPrices;
}

export interface CombinedRateItineraryV1 {
  destinations: (CombinedRateDestinationV1 & { name: string })[];
  rates: (CombinedRateRowV1 & {
    hotels: {
      name: string;
      /** A hotel-level purchase rate may be recorded before a room is assigned. */
      roomTypeId?: string;
      roomTypeName?: string;
    }[];
  })[];
}

export const maxCombinedRateStays = 12;

export interface CombinedRateItineraryInputV1 {
  /** If present, checkIn is the first arrival and validUntil the last permitted departure. */
  validUntil?: string;
  id: string;
  branchId: string;
  expectedVersion: number;
  checkIn: string;
  currencyCode: string;
  destinations: CombinedRateDestinationV1[];
  rates: (CombinedRateRowV1 & {
    roomTypeIdsByHotel?: Record<string, string>;
  })[];
  /** Additional independent periods sharing the submitted route and prices on creation. */
  additionalStays?: { id: string; checkIn: string; validUntil?: string }[];
}

export function combinedRateEndDate(
  checkIn: string,
  destinations: readonly { nights: number }[],
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(checkIn) ||
    !Number.isFinite(Date.parse(checkIn)) ||
    new Date(checkIn).toISOString().slice(0, 10) !== checkIn ||
    destinations.length < 2 ||
    destinations.some(({ nights }) => !Number.isInteger(nights) || nights < 1)
  )
    return '';
  const nights = destinations.reduce((sum, stay) => sum + stay.nights, 0);
  if (nights > 365) return '';
  const end = new Date(Date.parse(checkIn) + nights * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return validHotelStay(checkIn, end) ? end : '';
}

export interface CombinedHotelRatePairV1 {
  firstHotelId: string;
  secondHotelId: string;
  total: string;
}

export interface CombinedHotelRatePackInputV1 {
  id: string;
  expectedVersion: number;
  branchId: string;
  firstCityId: string;
  secondCityId: string;
  title: string;
  checkIn: string;
  checkOut: string;
  currencyCode: string;
  pairs: CombinedHotelRatePairV1[];
}

export interface CombinedHotelRatePackSummaryV1 extends Omit<
  CombinedHotelRatePackInputV1,
  'pairs' | 'expectedVersion'
> {
  flexibleNights?: number;
  version: number;
  firstCityName: string;
  secondCityName: string;
  destinations?: CombinedRateItineraryV1['destinations'];
}

export interface CombinedHotelRatePackV1 extends CombinedHotelRatePackSummaryV1 {
  itinerary?: CombinedRateItineraryV1;
  pairs: (CombinedHotelRatePairV1 & {
    firstHotelName: string;
    secondHotelName: string;
  })[];
}
