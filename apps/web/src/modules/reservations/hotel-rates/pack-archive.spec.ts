import { hotelRateDay } from './hotel-rate-day';
import { expect, it } from 'vitest';
import { filterPackArchive, type DirectoryPack } from './existing-packs-model';

it('archives stays with past check-in even before check-out and applies overlapping date filters', () => {
  const packs = [
    { id: 'old', checkIn: '2026-12-01', checkOut: '2026-12-10' },
    { id: 'ongoing', checkIn: '2026-12-21', checkOut: '2026-12-27' },
    { id: 'today', checkIn: '2026-12-26', checkOut: '2026-12-30' },
    {
      id: 'future',
      checkIn: '2027-01-01',
      checkOut: '2027-01-10',
      combined: true,
    },
  ] as DirectoryPack[];
  expect(
    filterPackArchive(packs, '2026-12-26', false).map((p) => p.id),
  ).toEqual(['today', 'future']);
  expect(filterPackArchive(packs, '2026-12-26', true).map((p) => p.id)).toEqual(
    ['old', 'ongoing'],
  );
  expect(
    filterPackArchive(
      packs,
      '2026-12-26',
      true,
      '2026-12-05',
      '2026-12-06',
    ).map((p) => p.id),
  ).toEqual(['old']);
  expect(filterPackArchive(packs, '2026-12-26', true, '2026-12-28')).toEqual(
    [],
  );
});

it('switches days at Tehran midnight', () => {
  expect(hotelRateDay(new Date('2026-12-25T20:29:59Z'))).toBe('2026-12-25');
  expect(hotelRateDay(new Date('2026-12-25T20:30:00Z'))).toBe('2026-12-26');
});
