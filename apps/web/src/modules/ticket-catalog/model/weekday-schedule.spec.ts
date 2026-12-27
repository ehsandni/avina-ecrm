import { describe, expect, it } from 'vitest';
import { emptyInput } from './preview';
import {
  buildWeekdayTickets,
  chronologicalScheduleDates,
  scheduleDates,
  scheduleWeekdayName,
} from './weekday-schedule';

describe('weekly flight schedule', () => {
  it('sorts the preview chronologically and labels Wednesday', () => {
    expect(
      chronologicalScheduleDates([
        { outbound: '2026-10-14', returning: '2026-10-21' },
        { outbound: '2026-10-07', returning: '2026-10-10' },
      ]),
    ).toEqual([
      { outbound: '2026-10-07', returning: '2026-10-10' },
      { outbound: '2026-10-14', returning: '2026-10-21' },
    ]);
    expect(scheduleWeekdayName('2026-10-07')).toBe('چهارشنبه');
  });

  it('creates every Saturday and Sunday in the inclusive October range, with two-day returns', () => {
    const pairs = scheduleDates(
      '2026-10-01',
      '2026-10-30',
      [
        { day: 6, stayDays: 2 },
        { day: 0, stayDays: 2 },
      ],
      true,
    );
    expect(pairs).toEqual([
      { outbound: '2026-10-03', returning: '2026-10-05' },
      { outbound: '2026-10-04', returning: '2026-10-06' },
      { outbound: '2026-10-10', returning: '2026-10-12' },
      { outbound: '2026-10-11', returning: '2026-10-13' },
      { outbound: '2026-10-17', returning: '2026-10-19' },
      { outbound: '2026-10-18', returning: '2026-10-20' },
      { outbound: '2026-10-24', returning: '2026-10-26' },
      { outbound: '2026-10-25', returning: '2026-10-27' },
    ]);
  });
  it('includes both endpoints and generates the final return beyond the outbound range', () => {
    expect(
      scheduleDates(
        '2026-10-03',
        '2026-10-04',
        [
          { day: 6, stayDays: 2 },
          { day: 0, stayDays: 16 },
        ],
        true,
      ),
    ).toEqual([
      { outbound: '2026-10-03', returning: '2026-10-05' },
      { outbound: '2026-10-04', returning: '2026-10-20' },
    ]);
  });
  it('one-way ignores stay days and never creates returns', () => {
    expect(
      scheduleDates(
        '2026-10-03',
        '2026-10-10',
        [{ day: 6, stayDays: NaN }],
        false,
      ),
    ).toEqual([{ outbound: '2026-10-03' }, { outbound: '2026-10-10' }]);
  });
  it.each([
    ['2026-02-30', '2026-03-01', [{ day: 0, stayDays: 2 }]],
    ['2026-10-04', '2026-10-03', [{ day: 0, stayDays: 2 }]],
    ['2026-10-01', '2026-10-30', []],
    ['2026-10-01', '2026-10-02', [{ day: 6, stayDays: 2 }]],
    ['2026-10-01', '2026-10-30', [{ day: 0, stayDays: 1.5 }]],
  ] as const)('rejects invalid or empty plans %s to %s', (start, end, days) => {
    expect(() => scheduleDates(start, end, days, true)).toThrow();
  });
  const outbound = emptyInput();
  outbound.segments = [
    {
      ...outbound.segments[0]!,
      originCityId: 'a',
      destinationCityId: 'b',
      departureZone: 'UTC',
      arrivalZone: 'UTC',
    },
  ];
  const returning = {
    ...outbound,
    journeyRole: 'return' as const,
    segments: [
      { ...outbound.segments[0]!, originCityId: 'b', destinationCityId: 'a' },
    ],
  };
  const time = { departure: '10:00', arrival: '12:00', arrivalDayOffset: 0 };
  const utc = (wall: string) => new Date(wall + ':00Z').toISOString();
  it('keeps independent windows for missing outbound flights without generating returns', () => {
    const dates = scheduleDates(
      '2026-10-03',
      '2026-10-04',
      [
        { day: 6, stayDays: NaN, returnMinDays: 2, returnMaxDays: 5 },
        { day: 0, stayDays: NaN, returnMinDays: 3, returnMaxDays: 7 },
      ],
      false,
    );
    const rows = buildWeekdayTickets(
      dates,
      { ...outbound, journeyRole: 'one-way' },
      undefined,
      time,
      time,
      'batch-2',
      utc,
    );
    expect(
      rows.map((row) => [
        row.returnMinDays,
        row.returnMaxDays,
        row.scheduledReturnDate,
      ]),
    ).toEqual([
      [2, 5, undefined],
      [3, 7, undefined],
    ]);
  });
  it('deduplicates shared reverse flights and produces stable retry identities', () => {
    const dates = scheduleDates(
      '2026-10-03',
      '2026-10-04',
      [
        { day: 6, stayDays: 2 },
        { day: 0, stayDays: 1 },
      ],
      true,
    );
    const build = () =>
      buildWeekdayTickets(
        dates,
        outbound,
        returning,
        time,
        time,
        'batch-1',
        utc,
      );
    const products = build();
    expect(products).toHaveLength(3);
    expect(
      products
        .filter((p) => p.journeyRole === 'return')
        .map((p) => p.serviceDate),
    ).toEqual(['2026-10-05']);
    expect(build()).toEqual(products);
  });
  it('rejects automatically generated returns outside Min / Max', () => {
    expect(() =>
      buildWeekdayTickets(
        [{ outbound: '2026-10-03', returning: '2026-10-05' }],
        { ...outbound, returnMinDays: 3, returnMaxDays: 16 },
        returning,
        time,
        time,
        'batch',
        utc,
      ),
    ).toThrow(/Min/);
  });
  it('saves distinct Sunday and Tuesday limits on every matching outbound', () => {
    const dates = scheduleDates(
      '2026-10-04',
      '2026-10-13',
      [
        { day: 0, stayDays: 2, returnMinDays: 1, returnMaxDays: 4 },
        { day: 2, stayDays: 5, returnMinDays: 3, returnMaxDays: null },
      ],
      true,
    );
    const products = buildWeekdayTickets(
      dates,
      outbound,
      returning,
      time,
      time,
      'batch',
      utc,
      true,
      true,
    );
    expect(
      products
        .filter((p) => p.journeyRole !== 'return')
        .map((p) => [
          p.serviceDate,
          p.returnMinDays,
          p.returnMaxDays,
          p.scheduledReturnDate,
        ]),
    ).toEqual([
      ['2026-10-04', 1, 4, '2026-10-06'],
      ['2026-10-06', 3, null, '2026-10-11'],
      ['2026-10-11', 1, 4, '2026-10-13'],
      ['2026-10-13', 3, null, '2026-10-18'],
    ]);
    expect(() =>
      buildWeekdayTickets(
        dates.map((pair) =>
          pair.outbound === '2026-10-06' ? { ...pair, returnMaxDays: 2 } : pair,
        ),
        outbound,
        returning,
        time,
        time,
        'batch',
        utc,
        true,
        true,
      ),
    ).toThrow('بازه حداقل و حداکثر روزهای برگشت معتبر نیست.');
  });
  it('requires explicit arrival day for overnight flights', () => {
    const dates = [{ outbound: '2026-10-03' }];
    expect(() =>
      buildWeekdayTickets(
        dates,
        outbound,
        undefined,
        { departure: '23:00', arrival: '01:00', arrivalDayOffset: 0 },
        time,
        'batch',
        utc,
      ),
    ).toThrow(/رسیدن/);
    const result = buildWeekdayTickets(
      dates,
      outbound,
      undefined,
      { departure: '23:00', arrival: '01:00', arrivalDayOffset: 1 },
      time,
      'batch',
      utc,
    );
    expect(result[0]!.segments[0]!.arrivalAt).toBe('2026-10-04T01:00:00.000Z');
  });
  it('defaults Max per generated return and preserves explicit manual values or unlimited', () => {
    const dates = [
      { outbound: '2026-10-03', returning: '2026-10-05' },
      { outbound: '2026-10-04', returning: '2026-10-11' },
    ];
    const auto = buildWeekdayTickets(
      dates,
      outbound,
      returning,
      time,
      time,
      'batch',
      utc,
      true,
    );
    expect(
      auto
        .filter((p) => p.journeyRole !== 'return')
        .map((p) => p.returnMaxDays),
    ).toEqual([2, 7]);
    const both = buildWeekdayTickets(
      dates,
      outbound,
      returning,
      time,
      time,
      'batch',
      utc,
      true,
      true,
    );
    expect(
      both
        .filter((p) => p.journeyRole !== 'return')
        .map((p) => [p.returnMinDays, p.returnMaxDays]),
    ).toEqual([
      [2, 2],
      [7, 7],
    ]);
    const manual = buildWeekdayTickets(
      dates,
      { ...outbound, returnMaxDays: 15 },
      returning,
      time,
      time,
      'batch',
      utc,
      false,
    );
    expect(
      manual
        .filter((p) => p.journeyRole !== 'return')
        .map((p) => p.returnMaxDays),
    ).toEqual([15, 15]);
    expect(
      manual
        .filter((p) => p.journeyRole !== 'return')
        .map((p) => p.scheduledReturnDate),
    ).toEqual(['2026-10-05', '2026-10-11']);
    expect(
      manual
        .filter((p) => p.journeyRole === 'return')
        .every((p) => !p.scheduledReturnDate),
    ).toBe(true);
    const unlimited = buildWeekdayTickets(
      dates,
      { ...outbound, returnMaxDays: null },
      returning,
      time,
      time,
      'batch',
      utc,
      false,
    );
    expect(
      unlimited
        .filter((p) => p.journeyRole !== 'return')
        .every((p) => p.returnMaxDays === null),
    ).toBe(true);
  });
});
