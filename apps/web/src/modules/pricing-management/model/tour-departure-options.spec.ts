import { expect, it } from 'vitest';
import type { TourDepartureV1 } from '@nora/contracts';
import {
  tourDepartureOptions,
  tourDepartureOptionLabel,
} from './tour-departure-options';
const row = {
  id: 'one',
  branchId: 'branch',
  packageId: 'tour',
  startsOn: '2026-12-24',
  endsOn: '2026-12-29',
  outboundOfferId: 'out',
  returnOfferId: 'back',
  remainingCapacity: 4,
  outbound: {
    carrierName: 'Airline',
    serviceNumber: '100',
    departureAt: '2026-12-24T08:00:00Z',
  },
} as TourDepartureV1;
it('shows four identical legacy departures once without summing the same flight capacity', () => {
  const rows = ['one', 'two', 'three', 'four'].map((id) => ({ ...row, id }));
  expect(tourDepartureOptions(rows)).toEqual([row]);
  expect(rows).toHaveLength(4);
  expect(tourDepartureOptions(rows, 'three')[0]?.id).toBe('three');
});
it('retains different dates, branches, tours, outbound and return flight options', () => {
  const rows = [
    row,
    { ...row, id: 'date', endsOn: '2026-12-30' },
    { ...row, id: 'branch', branchId: 'other' },
    { ...row, id: 'tour', packageId: 'other' },
    { ...row, id: 'out', outboundOfferId: 'other' },
    { ...row, id: 'back', returnOfferId: 'other' },
  ];
  expect(tourDepartureOptions(rows)).toHaveLength(rows.length);
  expect(tourDepartureOptionLabel(row, rows)).toContain('Airline 100');
  expect(tourDepartureOptionLabel(row, rows)).toContain('11:30');
  expect(tourDepartureOptionLabel(row, [row])).not.toContain('Airline');
});
