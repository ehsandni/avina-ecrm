import { effectivePunches } from './hr-office-day';
import { describe, it, expect } from 'vitest';
import { HR_POLICY_FROM, type WorkbenchLeaveInputV1 } from '@nora/contracts';
import { earnedBank, type YearData } from './hr-earned-bank';
import {
  leaveMinutes,
  officeLeave,
  monthStart,
  persianPeriod,
} from './hr-office-policy';
import { officeDay, union, type DayInput } from './hr-office-day';
import { localClockToUtc } from './hr.validation';
import { overlaps, requestPeriods } from './hr-policy-store';

const leave: WorkbenchLeaveInputV1 = {
  mode: 'روزانه',
  from: HR_POLICY_FROM,
  to: HR_POLICY_FROM,
  reason: '',
};
const year: YearData = {
  asOf: HR_POLICY_FROM,
  startDate: '2026-03-21',
  holidays: new Set(),
  openings: [],
  charges: [],
};
const thursday = '2026-12-24';
const day: DayInput = {
  date: HR_POLICY_FROM,
  unit: 'فنی',
  exempt: false,
  holiday: false,
  incomplete: false,
  punches: [],
  credits: [],
  now: Date.parse('2027-01-15T00:00Z'),
};
const punches = (...times: string[]) =>
  times.map((time, i) => ({
    kind: i % 2 ? 'خروج' : 'ورود',
    at: localClockToUtc(day.date, time),
  }));
describe('shared earned-leave minutes', () => {
  it('keeps pending time visible but prevents spending a reserved hour or slot twice', () => {
    const hourly = {
      ...leave,
      mode: 'ساعتی' as const,
      startTime: '10:00',
      endTime: '11:00',
    };
    const input = {
      ...year,
      charges: [true, false, true, false].map((pending) => ({
        leave: hourly,
        pending,
      })),
    };
    const { bank } = earnedBank(input, 1405, 10);
    expect(bank.hourly).toMatchObject({ used: 2, reserved: 2, remaining: 0 });
    expect(bank.confirmedAvailable).toBe(3480);
    expect(bank.available).toBe(3360);
    expect(() => earnedBank(input, 1405, 10, hourly)).toThrow(/رزرو/);
    const released = earnedBank(
      { ...input, charges: input.charges.slice(1) },
      1405,
      10,
      hourly,
    );
    expect(released.bank.hourly?.remaining).toBe(1);
    expect(released.bank.available).toBe(3420);
    expect(released.bank.confirmedAvailable).toBe(3480);
  });
  it('starts on 1 Dey and round-trips the Persian calendar', () => {
    expect(persianPeriod(HR_POLICY_FROM)).toEqual({
      year: 1405,
      month: 10,
      day: 1,
    });
    for (const y of [1403, 1404, 1405, 1406, 1407])
      for (let m = 1; m <= 12; m++)
        expect(persianPeriod(monthStart(y, m))).toEqual({
          year: y,
          month: m,
          day: 1,
        });
  });
  it('excludes Fridays and official holidays and counts Thursdays at five hours', () => {
    const result = earnedBank(
      { ...year, holidays: new Set(['2026-12-23']) },
      1405,
      10,
      { ...leave, to: '2026-12-26' },
    );
    expect(result.minutes).toBe(1260);
    expect(result.allocations).toEqual([
      { month: 10, source: 10, minutes: 1200 },
      { month: 10, source: 11, minutes: 60 },
    ]);
    expect(result.bank).toMatchObject({
      annual: 14400,
      frozen: 10800,
      available: 3600,
      future: 2400,
    });
  });
  it('splits the real shift into two equal halves', () => {
    expect(officeLeave({ ...leave, half: 'second' })).toMatchObject({
      startTime: '13:00',
      endTime: '17:00',
    });
    for (const half of ['first', 'second'] as const) {
      const item = { ...leave, half, from: thursday, to: thursday };
      expect(leaveMinutes(item, new Set()).get(thursday)).toBe(150);
      expect(leaveMinutes({ ...leave, half }, new Set()).get(day.date)).toBe(
        240,
      );
    }
  });
  it('reserves the exact source buckets, restores on cancellation and rejects overspend', () => {
    const full = {
      ...year,
      charges: [
        {
          pending: false,
          leave,
          allocations: [{ month: 10, source: 10, minutes: 1200 }],
        },
      ],
    };
    const three = { ...leave, from: '2026-12-26', to: '2026-12-28' };
    const preview = earnedBank(full, 1405, 10, three);
    expect(preview.borrowKey).toBeTruthy();
    expect(preview.allocations).toEqual([
      { month: 10, source: 11, minutes: 1200 },
      { month: 10, source: 12, minutes: 240 },
    ]);
    const hold = {
      pending: true,
      leave: three,
      allocations: preview.allocations,
    };
    const held = { ...full, charges: [...full.charges, hold] };
    expect(earnedBank(held, 1405, 10).bank).toMatchObject({
      available: 960,
      reserved: 1440,
      used: 1200,
    });
    expect(() => earnedBank(held, 1405, 10, three)).toThrow(
      'بخشی از سهمیه در انتظار تأیید رزرو شده است',
    );
    expect(earnedBank(full, 1405, 10).bank.available).toBe(2400);
    hold.pending = false;
    expect(earnedBank(held, 1405, 11).bank).toMatchObject({
      available: 960,
      reserved: 0,
      used: 2640,
    });
  });
  it.each([
    [50, 50],
    [90, 72],
  ])('rolls %i hours into %i only once at Nowruz', (balance, carried) => {
    const start = monthStart(1406, 1);
    const input = {
      ...year,
      asOf: start,
      openings: Array.from({ length: 12 }, (_, i) => ({
        year: 1405,
        month: i + 1,
        minutes: balance * 5,
      })),
    };
    const result = earnedBank(input, 1406, 1, {
      ...leave,
      from: start,
      to: '2027-03-24',
    });
    expect(result.bank.carried).toBe(carried * 60);
    expect(result.allocations.map((r) => r.source)).toEqual([1, 0]);
    expect(result.borrowKey).toBeUndefined();
    expect(
      earnedBank({ ...input, asOf: '2027-03-19' }, 1406, 1).bank.carried,
    ).toBe(0);
  });
  it('keeps sick leave outside earned balance and rejects holidays and cross-year requests', () => {
    expect(
      earnedBank(year, 1405, 10, { ...leave, leaveType: 'استعلاجی' })
        .allocations,
    ).toEqual([]);
    expect(() =>
      earnedBank(year, 1405, 10, {
        ...leave,
        from: '2026-12-25',
        to: '2026-12-25',
      }),
    ).toThrow();
    expect(() =>
      earnedBank(year, 1405, 10, { ...leave, to: '2027-03-22' }),
    ).toThrow();
  });
  it('treats adjoining half days as disjoint', () => {
    const spans = (half: 'first' | 'second') =>
      requestPeriods({ leave: officeLeave({ ...leave, half }) }, new Set());
    expect(overlaps(spans('first'), spans('second'))).toBe(false);
    expect(overlaps(spans('second'), spans('second'))).toBe(true);
  });
});
describe('office day and approved intervals', () => {
  it('counts punctuality independently from overtime, once per minute', () => {
    expect(
      officeDay({ ...day, punches: punches('09:18', '16:50') }),
    ).toMatchObject({
      lateMinutes: 3,
      earlyMinutes: 10,
      deficitMinutes: 13,
      overtimeMinutes: 0,
    });
    expect(
      officeDay({ ...day, punches: punches('08:00', '17:29') }),
    ).toMatchObject({ lateMinutes: 0, overtimeMinutes: 0 });
    expect(
      officeDay({ ...day, punches: punches('09:18', '18:30') }),
    ).toMatchObject({ deficitMinutes: 3, overtimeMinutes: 60 });
    expect(
      officeDay({ ...day, punches: punches('09:15', '17:00') }),
    ).toMatchObject({ deficitMinutes: 0, lateMinutes: 0 });
  });
  it('requires return at 13:00 and allows overlapping coverage only once', () => {
    const credits = [{ start: 540, end: 780, mission: false, daily: false }];
    expect(
      officeDay({ ...day, credits, punches: punches('13:05', '17:00') }),
    ).toMatchObject({ lateMinutes: 5, deficitMinutes: 5, workedMinutes: 475 });
    expect(
      officeDay({ ...day, credits, punches: punches('11:00', '17:00') }),
    ).toMatchObject({ deficitMinutes: 0, workedMinutes: 480 });
    expect(
      union(
        [
          [0, 15],
          [10, 25],
          [25, 30],
          [50, 60],
        ],
        5,
        55,
      ),
    ).toEqual([
      [5, 30],
      [50, 55],
    ]);
  });
  it('counts uncovered mid-day gaps once', () => {
    expect(
      officeDay({
        ...day,
        punches: punches('09:10', '12:00', '12:30', '16:50'),
        credits: [{ start: 720, end: 740, mission: true, daily: false }],
      }),
    ).toMatchObject({ earlyMinutes: 10, deficitMinutes: 20 });
  });
  it('distinguishes full absence from incomplete and open attendance', () => {
    expect(officeDay(day)).toMatchObject({
      fullAbsence: true,
      deficitMinutes: 0,
    });
    expect(
      officeDay({ ...day, incomplete: true, punches: punches('09:00') }),
    ).toMatchObject({
      fullAbsence: false,
      deficitMinutes: null,
      overtimeMinutes: null,
    });
    expect(officeDay({ ...day, now: 0 })).toMatchObject({
      fullAbsence: false,
      deficitMinutes: null,
    });
  });
  it('treats a whole missed shift as one absence even if there are punches outside the shift', () => {
    expect(
      officeDay({ ...day, punches: punches('07:00', '08:45') }),
    ).toMatchObject({
      status: 'غایب',
      fullAbsence: true,
      deficitMinutes: 0,
      lateMinutes: 0,
      overtimeMinutes: 0,
    });
    expect(
      officeDay({ ...day, punches: punches('17:30', '18:30') }),
    ).toMatchObject({
      status: 'غایب',
      fullAbsence: true,
      deficitMinutes: 0,
      lateMinutes: 0,
      overtimeMinutes: 60,
    });
    for (const unit of ['فروش', 'بخش فروش', 'واحد فروش داخلی', 'دپارتمان فروش'])
      expect(
        officeDay({ ...day, unit, punches: punches('08:00', '18:30') }),
      ).toMatchObject({ overtimeMinutes: 0 });
  });
  it('exempts director, omits sales overtime, credits only actual holiday work', () => {
    expect(officeDay({ ...day, exempt: true })).toMatchObject({
      fullAbsence: false,
      deficitMinutes: 0,
    });
    expect(
      officeDay({ ...day, holiday: true, punches: punches('08:00', '11:30') }),
    ).toMatchObject({ overtimeMinutes: 210, deficitMinutes: 0 });
    for (const holiday of [true, false])
      expect(
        officeDay({
          ...day,
          unit: 'فروش',
          holiday,
          punches: punches('08:00', '20:00'),
        }),
      ).toMatchObject({ overtimeMinutes: 0 });
  });
  it('starts Thursday overtime at 14:30', () => {
    expect(
      officeDay({
        ...day,
        date: thursday,
        punches: ['09:00', '15:00'].map((time, i) => ({
          at: localClockToUtc(thursday, time),
          kind: i ? 'خروج' : 'ورود',
        })),
      }),
    ).toMatchObject({ overtimeMinutes: 30, deficitMinutes: 0 });
  });
  it('does not turn a daily trip into overtime and unions actual hourly mission work with punches', () => {
    const trip = { start: 0, end: 1440, mission: true, daily: true };
    expect(officeDay({ ...day, credits: [trip] })).toMatchObject({
      status: 'مأموریت',
      workedMinutes: 480,
      overtimeMinutes: 0,
      deficitMinutes: 0,
    });
    expect(
      officeDay({
        ...day,
        credits: [{ ...trip, daily: false, work: [[1050, 1110]] }],
        punches: punches('09:00', '18:00'),
      }),
    ).toMatchObject({ overtimeMinutes: 60 });
  });
});

it('selects one complete correction by source version even when timestamps tie', () => {
  const createdAt = new Date('2026-12-27T13:30:00Z');
  const punch = (
    parentId: string,
    correctionRevision: number,
    hour: string,
  ) => ({ parentId, createdAt, data: { correctionRevision }, hour });
  const data = [
    punch('z', 1, '09:18'),
    punch('a', 2, '09:00'),
    punch('a', 2, '16:50'),
    punch('z', 1, '17:00'),
  ];
  expect(effectivePunches(data).map((p) => p.hour)).toEqual(['09:00', '16:50']);
  expect(data).toHaveLength(4);
});
