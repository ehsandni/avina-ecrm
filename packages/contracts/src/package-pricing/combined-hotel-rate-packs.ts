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
}

export interface CombinedHotelRatePackV1 extends CombinedHotelRatePackSummaryV1 {
  pairs: (CombinedHotelRatePairV1 & {
    firstHotelName: string;
    secondHotelName: string;
  })[];
}
