import { expect, it } from 'vitest';
import { filterPackArchive, type DirectoryPack } from './existing-packs-model';

it('archives only completed past periods and applies overlapping date filters', () => {
  const packs = [
    { id: 'old', checkIn: '2026-12-01', checkOut: '2026-12-10' },
    { id: 'today', checkIn: '2026-12-20', checkOut: '2026-12-26' },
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
    ['old'],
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
  expect(filterPackArchive(packs, '2026-12-26', true, '2026-12-11')).toEqual(
    [],
  );
});
