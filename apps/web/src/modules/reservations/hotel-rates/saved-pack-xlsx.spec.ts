import { expect, it } from 'vitest';
import type { CombinedHotelRatePackV1 } from '@nora/contracts';
import { savedPackRows, savedPackXlsx } from './saved-pack-xlsx';
import type { PackDetail } from './packs-workspace';

it('exports exact saved purchase amounts and basis without changing rates', () => {
  const pack = {
    cityName: 'Antalya',
    checkIn: '2027-01-01',
    checkOut: '2027-01-07',
    rows: [
      {
        hotelName: 'Hotel',
        currency: 'EUR',
        base: '50',
        factors: {},
        roomRates: [
          {
            roomTypeName: 'Standard',
            occupancyRates: [
              {
                startsOn: '2027-01-01',
                endsOnExclusive: '2027-01-07',
                composition: 'DBL',
                board: 'BB',
                amountBasis: 'PERSON_STAY',
                amount: '12345.67',
                currencyCode: 'EUR',
              },
            ],
          },
        ],
      },
    ],
  } as unknown as PackDetail;
  const before = JSON.stringify(pack);
  expect(savedPackRows(pack)[1]).toEqual([
    'Antalya',
    '2027-01-01',
    '2027-01-07',
    'Hotel',
    'Standard',
    'DBL',
    'BB',
    'هر نفر · کل اقامت',
    '12345.67',
    'EUR',
  ]);
  expect(savedPackXlsx(pack).slice(0, 2)).toEqual(new Uint8Array([80, 75]));
  expect(JSON.stringify(pack)).toBe(before);
});
it('exports combined itineraries and preserves room names and passenger price kinds', () => {
  const pack = {
    checkIn: '2027-01-01',
    checkOut: '2027-01-07',
    pairs: [],
    itinerary: {
      destinations: [{ name: 'Kuala Lumpur' }, { name: 'Penang' }],
      rates: [
        {
          currencyCode: 'USD',
          personPrices: { DBL: '500', SNG: '800' },
          hotels: [
            { name: 'Hotel A', roomTypeName: 'Suite' },
            { name: 'Hotel B', roomTypeName: 'Deluxe' },
          ],
        },
      ],
    },
  } as unknown as CombinedHotelRatePackV1;
  const rows = savedPackRows(pack);
  expect(rows).toHaveLength(3);
  expect(rows[1]).toContain('Suite / Deluxe');
  expect(rows[1]).toContain('500');
  expect(rows[2]).toContain('800');
});
