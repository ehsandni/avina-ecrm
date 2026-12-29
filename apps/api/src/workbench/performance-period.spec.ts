import { expect, test } from 'vitest';
import { performancePeriod } from './performance-period';

test('resolves Tehran day at a UTC date boundary and Persian month/week', () => {
  const now = new Date('2026-12-25T21:15:00Z');
  expect(performancePeriod('30', { range: 'today' }, now)).toMatchObject({
    fromDate: '2026-12-26',
    toDate: '2026-12-26',
    days: 1,
    from: '2026-12-25T20:30:00.000Z',
    to: '2026-12-26T20:29:59.999Z',
  });
  expect(performancePeriod('30', { range: 'month' }, now).fromDate).toBe(
    '2026-12-22',
  );
  expect(performancePeriod('30', { range: 'week' }, now).days).toBe(1);
  expect(performancePeriod('30', { range: 'year' }, now).fromDate).toBe(
    '2026-03-21',
  );
});

test('validates inclusive custom boundaries and rejects invalid input', () => {
  const now = new Date('2026-12-26T09:00:00Z');
  expect(
    performancePeriod(
      '30',
      { range: 'custom', from: '2026-12-22', to: '2026-12-23' },
      now,
    ).days,
  ).toBe(2);
  for (const filter of [
    { range: 'custom', from: '2026-02-30', to: '2026-03-01' },
    { range: 'custom', from: '2026-12-23', to: '2026-12-22' },
    { range: 'custom' },
    { range: 'custom', from: '2026-12-23', to: '2026-12-27' },
    { range: 'invalid' },
    { from: '2026-12-23' },
  ])
    expect(() => performancePeriod('30', filter, now)).toThrow();
});

test('uses Tehran today or scoped employment start for open dates', () => {
  const now = new Date('2026-12-25T21:15:00Z');
  expect(
    performancePeriod('30', { range: 'custom', from: '2026-12-23' }, now)
      .toDate,
  ).toBe('2026-12-26');
  expect(
    performancePeriod(
      '30',
      { range: 'custom', to: '2026-12-23' },
      now,
      '2020-04-03',
    ).fromDate,
  ).toBe('2020-04-03');
  expect(() =>
    performancePeriod('30', { range: 'custom', to: '2026-12-23' }, now),
  ).toThrow();
});

test('counts the Tehran month through today including the first day of Dey', () => {
  const month = (time: string) =>
    performancePeriod('30', { range: 'month' }, new Date(time));
  expect(month('2026-12-21T20:29:59Z').days).toBe(30);
  expect(month('2026-12-21T20:30:00Z')).toMatchObject({
    fromDate: '2026-12-22',
    toDate: '2026-12-22',
    days: 1,
  });
  expect(month('2026-12-29T10:00:00Z')).toMatchObject({
    fromDate: '2026-12-22',
    toDate: '2026-12-29',
    days: 8,
  });
});
