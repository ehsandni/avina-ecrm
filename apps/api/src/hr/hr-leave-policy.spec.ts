import { describe, expect, it } from 'vitest';
import {
  assertLeaveRequestQuota,
  assertLeaveDeadline,
  assertHourlyLeaveDuration,
  assertHourlyLeaveCount,
  assertMonthlyLeaveQuota,
  leavePolicyValues,
  leaveUsage,
  monthlyLeaveSummary,
  parseMonthlyLeavePolicy,
} from './hr-leave-policy';
const policy = parseMonthlyLeavePolicy([
  'استحقاقی',
  '2.5',
  '8',
  '1',
  '14:00',
  'خیر',
  '0',
])!;
const leave = {
  from: '2026-11-06',
  to: '2026-11-06',
  mode: 'روزانه' as const,
  reason: 'آزمایش مرخصی',
};
describe('monthly leave policy', () => {
  it('counts only elapsed days in the current Persian month and reserves future leave', () => {
    const summary = monthlyLeaveSummary(
      [
        { ...leave, from: '2026-03-20', to: '2026-03-21' },
        { ...leave, from: '2026-03-25', to: '2026-03-25' },
        {
          ...leave,
          mode: 'ساعتی',
          from: '2026-03-22',
          to: '2026-03-22',
          startTime: '09:00',
          endTime: '10:00',
        },
      ],
      '2026-03-23',
    );
    expect(summary).toEqual({
      usedDays: 1,
      remainingDays: 0,
      remainingSlots: 3,
      slotMinutes: 240,
    });
  });
  it('requires all quotas and registration deadlines and accepts Persian digits', () => {
    expect(
      parseMonthlyLeavePolicy([
        'استحقاقی',
        '۲.۵',
        '۸',
        '۱',
        '۱۴:۰۰',
        'خیر',
        '۰',
      ]),
    ).toEqual(policy);
    expect(() =>
      parseMonthlyLeavePolicy(['استحقاقی', '', '8', '1', '14:00', 'خیر', '0']),
    ).toThrow();
    expect(() =>
      parseMonthlyLeavePolicy(['استحقاقی', '2', '8', '1', '25:00', 'خیر', '0']),
    ).toThrow();
    expect(
      parseMonthlyLeavePolicy(['old', 'استحقاقی', '30', 'خیر', '0', '1405']),
    ).toBeNull();
    expect(
      leavePolicyValues(['old', 'استحقاقی', '30', 'خیر', '0', '1405']),
    ).toEqual(['استحقاقی', '', '', '1', '0', 'خیر', '0', '465']);
  });
  it('allows hourly registration on the leave day despite legacy notice days', () => {
    const numeric = parseMonthlyLeavePolicy([
      'استحقاقی',
      '2',
      '8',
      '1',
      '2',
      'خیر',
      '0',
    ])!;
    expect(numeric.hourlyNoticeDays).toBe(2);
    const hourly = {
      ...leave,
      mode: 'ساعتی' as const,
      startTime: '14:00',
      endTime: '16:00',
    };
    expect(() =>
      assertLeaveDeadline(hourly, new Date('2026-11-05T08:00:00Z')),
    ).not.toThrow();
    expect(() =>
      assertLeaveDeadline(hourly, new Date('2026-11-04T08:00:00Z')),
    ).not.toThrow();
    expect(
      leavePolicyValues(['استحقاقی', '2', '8', '1', '14:00', 'خیر', '0'])[4],
    ).toBe('0');
    expect(() =>
      parseMonthlyLeavePolicy(['استحقاقی', '2', '8', '1', '366', 'خیر', '0']),
    ).toThrow();
  });
  it('uses Tehran calendar days rather than UTC or rolling 24 hours', () => {
    expect(() =>
      assertLeaveDeadline(leave, new Date('2026-11-05T20:29:59Z')),
    ).not.toThrow();
    expect(() =>
      assertLeaveDeadline(leave, new Date('2026-11-05T20:30:00Z')),
    ).toThrow();
  });
  it('accepts four hours through next Tehran day and rejects one extra minute or midnight', () => {
    const hourly = {
      ...leave,
      mode: 'ساعتی' as const,
      startTime: '11:00',
      endTime: '15:00',
    };
    const last = new Date('2026-11-07T20:29:59.999Z');
    expect(() => assertLeaveDeadline(hourly, last)).not.toThrow();
    expect(() => assertLeaveDeadline(hourly, new Date(+last + 1))).toThrow();
    expect(() =>
      assertLeaveDeadline({ ...hourly, endTime: '15:01' }, last),
    ).toThrow();
    expect(() =>
      assertLeaveRequestQuota(hourly, [
        { ...hourly, startTime: '10:00', endTime: '11:00' },
      ]),
    ).toThrow('روز');
  });
  it('counts days across types and splits at the Persian month boundary', () => {
    const days = { ...leave, from: '2026-12-20', to: '2026-12-23' };
    expect(() => assertLeaveRequestQuota(days, [])).not.toThrow();
    expect(() =>
      assertLeaveRequestQuota({ ...days, to: '2026-12-24' }, []),
    ).toThrow('ماه');
    expect(() =>
      assertLeaveRequestQuota(days, [
        {
          ...leave,
          from: '2026-12-19',
          to: '2026-12-19',
          leaveType: 'استعلاجی',
        },
      ]),
    ).toThrow('ماه');
  });
  it('counts Jalali months separately and hourly quota independently from daily quota', () => {
    expect([
      ...leaveUsage({
        ...leave,
        from: '2026-11-21',
        to: '2026-11-22',
      }).values(),
    ]).toEqual([1, 1]);
    expect(() =>
      assertMonthlyLeaveQuota(leave, policy, [leave, leave]),
    ).toThrow();
    expect(() =>
      assertMonthlyLeaveQuota(leave, policy, [
        { ...leave, mode: 'ساعتی', startTime: '09:00', endTime: '17:00' },
      ]),
    ).not.toThrow();
    expect(() =>
      assertMonthlyLeaveQuota(
        { ...leave, mode: 'ساعتی', startTime: '14:00', endTime: '17:00' },
        policy,
        [{ ...leave, mode: 'ساعتی', startTime: '09:00', endTime: '15:00' }],
      ),
    ).toThrow();
  });
});

it('allows four hourly requests per Persian month across leave types', () => {
  const hourly = {
    ...leave,
    mode: 'ساعتی' as const,
    startTime: '10:00',
    endTime: '11:00',
  };
  const previous = [hourly, hourly, hourly, hourly];
  expect(() => assertHourlyLeaveCount(hourly, previous.slice(1))).not.toThrow();
  expect(() => assertHourlyLeaveCount(hourly, previous)).toThrow();
  expect(() =>
    assertHourlyLeaveCount(
      { ...hourly, from: '2026-12-06', to: '2026-12-06' },
      previous,
    ),
  ).not.toThrow();
});

describe('hourly leave duration per request', () => {
  const fields = ['استحقاقی', '2', '8', '1', '0', 'خیر', '0', '465'];
  const limited = parseMonthlyLeavePolicy([...fields, '۹۰'])!;
  const hourly = {
    ...leave,
    mode: 'ساعتی' as const,
    startTime: '09:15',
    endTime: '10:45',
  };

  it('allows the exact cap and rejects one extra minute at submission and approval', () => {
    expect(() => assertHourlyLeaveDuration(hourly, limited)).not.toThrow();
    const tooLong = { ...hourly, endTime: '10:46' };
    expect(() => assertHourlyLeaveDuration(tooLong, limited)).toThrow(/90/);
    expect(() => assertMonthlyLeaveQuota(tooLong, limited, [])).toThrow(/90/);
    expect(() => assertHourlyLeaveDuration(leave, limited)).not.toThrow();
  });

  it('keeps existing and blank policies uncapped and rejects invalid caps', () => {
    for (const values of [fields, [...fields, '']]) {
      const uncapped = parseMonthlyLeavePolicy(values)!;
      expect(() => assertHourlyLeaveDuration(hourly, uncapped)).not.toThrow();
    }
    for (const value of ['0', '1.5', '1441', '-1'])
      expect(() => parseMonthlyLeavePolicy([...fields, value])).toThrow();
  });
});

describe('Workbench and HR monthly limits', () => {
  const active = parseMonthlyLeavePolicy([
    'استحقاقی',
    '2',
    '16',
    '0',
    '0',
    'بله',
    '2',
    '480',
    '240',
  ])!;
  const slot = (d: number) => ({
    ...leave,
    mode: 'ساعتی' as const,
    from: '2026-12-0' + d,
    to: '2026-12-0' + d,
    startTime: '09:00',
    endTime: '13:00',
  });
  it('enforces a four-hour maximum and four separate slots even for short absences', () => {
    expect(active).toMatchObject({
      daily: 2,
      hourly: 16,
      hourlyLimitMinutes: 240,
    });
    expect(() =>
      assertMonthlyLeaveQuota(slot(4), active, [1, 2, 3].map(slot)),
    ).not.toThrow();
    expect(() =>
      assertMonthlyLeaveQuota({ ...slot(1), endTime: '13:01' }, active, []),
    ).toThrow();
    const short = [1, 2, 3, 4].map((d) => ({ ...slot(d), endTime: '09:15' }));
    expect(() => assertLeaveRequestQuota(slot(5), short)).toThrow();
    expect(monthlyLeaveSummary(short, slot(5).from).remainingSlots).toBe(0);
  });
  it('reserves two daily dates independently from hourly leave', () => {
    const dates = { ...leave, from: slot(1).from, to: slot(2).from };
    expect(() =>
      assertLeaveRequestQuota(
        { ...dates, from: slot(3).from, to: slot(3).to },
        [dates],
      ),
    ).toThrow();
    expect(monthlyLeaveSummary([dates, slot(3)], slot(5).from)).toMatchObject({
      remainingDays: 0,
      remainingSlots: 3,
    });
  });
});
