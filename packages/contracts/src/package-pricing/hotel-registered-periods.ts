import type { HotelOccupancyRateV1 } from './index';

export interface HotelRegisteredPeriodsQueryV1 {
  standaloneOnly?: boolean;
  branchId?: string;
  search?: string;
  cityId?: string;
  from?: string;
  to?: string;
  page?: number;
}

/** Read-only latest active pack metadata; no purchase/sale amounts. */
export interface HotelRegisteredPeriodV1 {
  flexibleNights?: number | null;
  hotelRateId: string;
  packId: string;
  batchId: string;
  branchId: string;
  cityId: string;
  cityName: string;
  hotelId: string;
  hotelName: string;
  brokerName: string;
  currencyCode: string;
  checkIn: string;
  checkOut: string;
  version: number;
  tourDepartureId: string | null;
  sharedPeriod: boolean;
}

export interface HotelRegisteredPeriodsPageV1 {
  version: 1;
  data: readonly HotelRegisteredPeriodV1[];
  total: number;
  page: number;
  pageSize: 50;
  cities?: readonly { id: string; name: string }[];
}

export interface StandaloneHotelSaleRateV1 {
  key: string;
  roomTypeId: string;
  roomTypeName: string;
  tariff: HotelOccupancyRateV1;
  saleAmount: string;
}

export interface StandaloneHotelSaleV1 {
  hotelRateId: string;
  hotelName: string;
  revision: number;
  publishedAt: string | null;
  rates: readonly StandaloneHotelSaleRateV1[];
}

export interface StandaloneHotelSalePublishV1 {
  expectedRevision: number;
  prices: readonly { key: string; saleAmount: string }[];
}

/** Normalize the entered hotel tariff without changing its currency or price basis. */
export function standaloneHotelSaleAmount(
  value: string,
  currency: string,
): string | null {
  if (typeof value !== 'string' || !/^\d{1,12}(?:\.\d{1,2})?$/.test(value))
    return null;
  const [whole, fraction = ''] = value.split('.');
  if (currency === 'IRR')
    return /[1-9]/.test(fraction) ? null : BigInt(whole!).toString();
  return `${BigInt(whole!)}.${fraction.padEnd(2, '0')}`;
}

/** A percentage is applied to the purchase amount, with exact currency rounding. */
export function increaseStandaloneHotelSaleAmount(
  purchase: string,
  percent: string,
  currency: string,
): string | null {
  const normalized = standaloneHotelSaleAmount(purchase, currency);
  if (normalized === null || !/^\d{1,4}(?:\.\d{1,2})?$/.test(percent))
    return null;
  const [whole, fraction = ''] = percent.split('.');
  const multiplier =
    10000n + BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'));
  const precision = currency === 'IRR' ? 0 : 2;
  const scale = 10n ** BigInt(precision);
  const units = BigInt(normalized.replace('.', ''));
  const sale = (units * multiplier + 5000n) / 10000n;
  const value = precision
    ? `${sale / scale}.${String(sale % scale).padStart(precision, '0')}`
    : String(sale);
  return standaloneHotelSaleAmount(value, currency);
}
