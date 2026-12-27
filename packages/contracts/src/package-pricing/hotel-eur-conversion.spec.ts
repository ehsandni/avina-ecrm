import { expect, it } from 'vitest';
import { hotelRateInEur, validUsdPerEur } from './hotel-eur-conversion';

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
