import { describe, it, expect } from 'vitest';
import {
  PAYROLL_DEFAULT_RATES,
  calculatePayroll,
  emptyPayrollRow,
} from '@nora/contracts';
import { OFFICE_DEFAULTS } from './hr-office-policy';
import { adjustment, monthPay, payrollPeriod } from './hr-office-pay';
import { checkPolicyRequest, correctedPunches } from './hr-policy-request';
import { localClockToUtc } from './hr.validation';

const day = (
  date: string,
  deficitMinutes: number | null,
  overtimeMinutes: number | null,
  status = 'حاضر',
  other = {},
) => ({
  id: date,
  values: ['کارمند', date],
  status,
  updatedAt: new Date(date),
  data: { officePolicy: true, deficitMinutes, overtimeMinutes, ...other },
});
const sheet = { rates: PAYROLL_DEFAULT_RATES, rows: [] };
const employee = {
  ...emptyPayrollRow('staff'),
  agreed: '300000000',
  daily: '400000',
};
describe('office payroll from Dey 1405', () => {
  it('counts completed hours across days only, and pays independently of late time', () => {
    const result = monthPay(
      [
        day('2026-12-26', 0, 45),
        day('2026-12-22', 13, 45),
        day('2026-12-23', 0, 45),
        day('2026-12-24', 0, 45),
        day('2026-12-27', 0, 59),
      ],
      [OFFICE_DEFAULTS],
    );
    expect(result).toMatchObject({
      ot: '3:59',
      short: '0:13',
      attendance: {
        bonusRial: '6000000',
        minuteFineRial: '6500000',
        pendingDays: 0,
      },
    });
    expect(result.dayAmounts.get('2026-12-22')).toEqual({
      dailyPenaltyToman: '650000',
      overtimeAmountToman: '0',
    });
    expect(result.dayAmounts.get('2026-12-23')?.overtimeAmountToman).toBe(
      '200000',
    );
    expect(payrollPeriod('2026-12-22')).toEqual('1405-10');
    expect(payrollPeriod('2027-01-21')).toEqual('1405-11');
  });
  it('charges only 1/30 of the agreed salary per unexcused full day', () => {
    const { attendance } = monthPay(
      [
        day('2026-12-22', 480, 0, 'غایب', { fullAbsence: true }),
        day('2026-12-24', 300, 0, 'غایب', { fullAbsence: true }),
      ],
      [OFFICE_DEFAULTS],
    );
    expect(attendance).toMatchObject({ absentDays: 2, minuteFineRial: '0' });
    expect(
      calculatePayroll({ ...employee, attendance }, sheet.rates),
    ).toMatchObject({ shortPay: '20000000', remaining: '280000000' });
  });
  it('does not turn a missed shift into 480 minutes of fines when verified overtime exists', () => {
    const { attendance } = monthPay(
      [day('2026-12-22', 0, 60, 'غایب', { fullAbsence: true })],
      [OFFICE_DEFAULTS],
    );
    expect(attendance).toMatchObject({
      absentDays: 1,
      minuteFineRial: '0',
      bonusRial: '2000000',
    });
    expect(
      calculatePayroll({ ...employee, attendance }, sheet.rates),
    ).toMatchObject({ shortPay: '10000000', remaining: '292000000' });
  });
  it('does not pay sales, exempt, disabled, or unverified days and never charges an incomplete attendance', () => {
    const result = monthPay(
      [
        day('2026-12-22', 0, 600, 'حاضر', { noOvertime: true }),
        day('2026-12-23', 15, 60, 'حاضر', { exempt: true }),
        day('2026-12-24', 20, 60, 'غیرفعال'),
        day('2026-12-26', null, null, 'نیازمند بررسی'),
      ],
      [OFFICE_DEFAULTS],
    );
    expect(result.attendance).toMatchObject({
      bonusRial: '0',
      minuteFineRial: '0',
      absentDays: 0,
      pendingDays: 1,
    });
  });
  it('applies dated rates when an hour becomes complete and only uses the most recent active day', () => {
    const result = monthPay(
      [
        day('2026-12-22', 1, 30),
        day('2026-12-23', 80, 70),
        { ...day('2026-12-23', 1, 30), updatedAt: new Date('2026-12-24') },
      ],
      [
        {
          ...OFFICE_DEFAULTS,
          effectiveFrom: '2026-12-23',
          hourlyBonusToman: 250000,
          missingMinuteToman: 40000,
        },
        OFFICE_DEFAULTS,
      ],
    );
    expect(result.attendance).toMatchObject({
      bonusRial: '2500000',
      minuteFineRial: '900000',
    });
  });
  it('reconciles an earlier paid deduction once and permits a later reversal', () => {
    const paid = {
      ...employee,
      attendance: monthPay([day('2026-12-22', 10, 0)], [OFFICE_DEFAULTS])
        .attendance,
    };
    const corrected = {
      ...employee,
      attendance: monthPay([day('2026-12-22', 0, 0)], [OFFICE_DEFAULTS])
        .attendance,
    };
    const delta = adjustment(paid, corrected, sheet);
    expect(delta).toBe(5000000n);
    const next = {
      ...corrected,
      attendance: { ...corrected.attendance, adjustmentRial: String(delta) },
    };
    expect(delta + adjustment(next, corrected, sheet)).toBe(0n);
    expect(adjustment(corrected, paid, sheet)).toBe(-5000000n);
    expect(paid.attendance.minuteFineRial).toBe('5000000');
  });
});
describe('partial attendance corrections', () => {
  const date = '2026-12-26';
  const event = (kind: string, time: string) => ({
    kind,
    at: localClockToUtc(date, time).toISOString(),
  });
  const punches = [
    event('ورود', '09:21'),
    event('خروج', '11:30'),
    event('ورود', '12:00'),
    event('خروج', '16:56'),
  ];
  it('changes only the requested edge and keeps the original mid-day punches', () => {
    const fixed = correctedPunches(punches, { date, arrival: '09:00' });
    expect(fixed).toEqual([event('ورود', '09:00'), ...punches.slice(1)]);
    expect(punches[0]).toEqual(event('ورود', '09:21'));
    expect(correctedPunches(punches, { date, departure: '17:00' })).toEqual([
      ...punches.slice(0, 3),
      event('خروج', '17:00'),
    ]);
    expect(() =>
      correctedPunches(punches, { date, arrival: '12:00' }),
    ).toThrow();
  });
  it('inserts a missing first punch and rejects reversed, empty or pre-policy inputs', () => {
    expect(correctedPunches([punches[3]!], { date, arrival: '09:00' })).toEqual(
      [event('ورود', '09:00'), punches[3]],
    );
    expect(() =>
      correctedPunches([], { date, arrival: '17:00', departure: '10:00' }),
    ).toThrow();
    expect(() =>
      checkPolicyRequest({ correction: { date } }, OFFICE_DEFAULTS, true),
    ).toThrow();
    expect(() =>
      checkPolicyRequest(
        { correction: { date: '2026-12-21', arrival: '10:00' } },
        OFFICE_DEFAULTS,
        true,
      ),
    ).toThrow();
  });
});
