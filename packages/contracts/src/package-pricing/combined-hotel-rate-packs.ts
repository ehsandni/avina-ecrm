import { validHotelStay } from './hotel-shared-period';

export interface CombinedRateDestinationV1 {
  cityId: string;
  nights: number;
}

export interface CombinedRateRowV1 {
  hotelIds: string[];
  currencyCode: string;
  total: string;
}

export interface CombinedRateItineraryV1 {
  destinations: (CombinedRateDestinationV1 & { name: string })[];
  rates: (CombinedRateRowV1 & {
    hotels: { name: string; roomTypeId: string; roomTypeName: string }[];
  })[];
}

export interface CombinedRateItineraryInputV1 {
  id: string;
  branchId: string;
  expectedVersion: number;
  checkIn: string;
  currencyCode: string;
  destinations: CombinedRateDestinationV1[];
  rates: CombinedRateRowV1[];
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
