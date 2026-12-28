import { expect, it } from 'vitest';
import {
  euroHotelPrice,
  hotelRateInEur,
  validUsdPerEur,
} from './hotel-eur-conversion';

it('divides USD hotel tariffs by the dollars per euro without changing source rates', () => {
  const row = {
    id: 'rate',
    version: 1 as const,
    batchId: 'batch',
    hotelId: 'hotel',
    hotelName: 'Hotel',
    brokerId: null,
    brokerName: '',
    basePerNight: '130',
    currencyCode: 'USD',
    factors: { double: '2' },
    roomRates: [],
  };
  expect(hotelRateInEur(row, 'USD', '1.3')).toMatchObject({
    currencyCode: 'EUR',
    basePerNight: '100.00000000',
    factors: row.factors,
  });
  expect(row.basePerNight).toBe('130');
  expect(validUsdPerEur('0')).toBe(false);
});

it('multiplies only the USD stay total and rounds upward without modifying the source', () => {
  const price = {
    currencyCode: 'USD',
    hotelPurchase: '123.45',
    hotelSale: '130',
    currencyAmounts: [
      {
        currencyCode: 'USD',
        purchase: '123.45',
        sale: '130',
        commission: '0',
        profit: '6.55',
      },
    ],
  };
  expect(euroHotelPrice(price, '0.91')).toMatchObject({
    currencyCode: 'EUR',
    hotelPurchase: '113',
    hotelSale: '119',
    currencyAmounts: [
      { currencyCode: 'EUR', purchase: '113', sale: '119', profit: '6' },
    ],
  });
  expect(euroHotelPrice(price, '1.3').hotelSale).toBe('169');
  expect(euroHotelPrice(price, '0.00000001').hotelPurchase).toBe('1');
  expect(euroHotelPrice(price, '')).toBe(price);
  for (const currencyCode of ['EUR', 'IRR', 'AED']) {
    const other = { ...price, currencyCode };
    expect(euroHotelPrice(other, '0.91')).toBe(other);
  }
  expect(price.hotelPurchase).toBe('123.45');
});
