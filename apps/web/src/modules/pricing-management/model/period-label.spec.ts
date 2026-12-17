import type { TourDepartureV1 } from '@nora/contracts';
import { expect, it } from 'vitest';
import { posterFlightSchedule } from './antalya-generator-data';
import { periodLabel, posterDates } from './period-label';
import { tourDepartureOptions } from './tour-departure-options';
import { departuresInPriceRange } from '../components/tour-bulk-price-model';

const tour = {
  id: 'a',
  priceGroupId: 'a',
  startsOn: '2027-01-28',
  endsOn: '2027-02-04',
  pricePeriods: [
    '2027-02-28',
    '2027-01-28',
    '2027-02-01',
    '2027-02-25',
    '2027-02-01',
  ].map((startsOn) => ({
    startsOn,
    endsOn: new Date(Date.parse(startsOn) + 604800000)
      .toISOString()
      .slice(0, 10),
  })),
} as unknown as TourDepartureV1;
it('orders and groups Persian departures, keeping different years separate', () => {
  expect(posterFlightSchedule(tour)).toBe(
    '۸، ۱۲ بهمن و ۶، ۹ اسفند\n۱۵، ۱۹ بهمن و ۱۳، ۱۶ اسفند',
  );
  expect(posterDates(tour)).toBe('۸، ۱۲ بهمن و ۶، ۹ اسفند');
  expect(
    periodLabel({
      pricePeriods: [
        tour.pricePeriods![1]!,
        { ...tour.pricePeriods![1]!, startsOn: '2028-01-28' },
      ],
    }),
  ).toBe('۸ بهمن ۱۴۰۵ و ۸ بهمن ۱۴۰۶');
  expect(posterDates({ ...tour, pricePeriods: [] })).toBe(
    '2027-01-28 — 2027-02-04',
  );
});
it('presents a group once and matches bulk adjustments by any of its dates', () => {
  const selected = { ...tour, id: 'b' };
  const choices = tourDepartureOptions([tour, selected], 'b');
  expect(choices).toEqual([selected]);
  expect(departuresInPriceRange(choices, '2027-02-24', '2027-02-26')).toEqual([
    selected,
  ]);
  expect(departuresInPriceRange(choices, '2027-02-10', '2027-02-20')).toEqual(
    [],
  );
});
