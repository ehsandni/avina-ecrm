import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WorkbenchHrPerformanceV1 } from '@nora/contracts';
import {
  PerformanceExtraCards,
  PersonalPerformance,
} from './workbench-performance';

describe('personal performance extra cards', () => {
  it('renders all seven cards without presenting missing data as zero', () => {
    const html = renderToStaticMarkup(<PerformanceExtraCards hr={null} />);
    for (const label of [
      'تأخیر',
      'پورسانت',
      'بدهکاری',
      'بستانکاری',
      'اضافه‌کاری',
      'کسری کار',
      'کسری کل',
    ])
      expect(html).toContain(label);
    expect(html.match(/>—</g)).toHaveLength(7);
  });
  it('formats measured minutes and zero while leaving unconnected financial amounts empty', () => {
    const hr = {
      monthlyAttendance: {
        period: 'مهر ۱۴۰۵',
        lateMinutes: 0,
        overtimeMinutes: 125,
      },
    } as WorkbenchHrPerformanceV1;
    const html = renderToStaticMarkup(<PerformanceExtraCards hr={hr} />);
    expect(html).toContain('00:00');
    expect(html).toContain('02:05');
    expect(html).not.toContain('مهر ۱۴۰۵');
    expect(html).not.toContain('به عملکرد متصل نشده');
    expect(html.match(/>—</g)).toHaveLength(5);
  });
});

it('renders measured own work deficit', () => {
  const hr = {
    monthlyAttendance: {
      period: 'آبان',
      lateMinutes: 5,
      overtimeMinutes: 30,
      deficitMinutes: 75,
    },
  } as WorkbenchHrPerformanceV1;
  const html = renderToStaticMarkup(<PerformanceExtraCards hr={hr} />);
  expect(html).toContain('01:15');
  expect(html).toContain('00:05');
  expect(html).toContain('00:30');
});

it('renders a read-only daily attendance table with source and unknown values', async () => {
  const { AttendanceHistory } = await import('./workbench-performance');
  const html = renderToStaticMarkup(
    <AttendanceHistory
      rows={[
        {
          date: '2026-10-29',
          dailyPenaltyToman: '800000',
          firstIn: '09:15',
          lastOut: '14:00',
          registrationType: 'device',
          lateMinutes: 0,
          overtimeMinutes: null,
          deficitMinutes: 0,
        },
        {
          date: '2026-10-28',
          dailyPenaltyToman: '0',
          firstIn: '09:20',
          lastOut: null,
          registrationType: 'manual',
          lateMinutes: 5,
          overtimeMinutes: null,
          deficitMinutes: null,
        },
      ]}
    />,
  );
  expect(html).toContain('پنجشنبه');
  expect(html.indexOf('09:20')).toBeLessThan(html.indexOf('09:15'));
  expect(html).toContain('انگشت');
  expect(html).toContain('دستی');
  expect(html).toContain('14:00');
  expect(html).toContain('کسری کل');
  expect(html).toContain('جریمه روز (تومان)');
  expect(html).toContain('۸۰۰٬۰۰۰ تومان');
  expect(html).toContain('۰ تومان');
  expect(html).not.toMatch(/<input|<button|contenteditable/i);
});

describe('personal performance profile state', () => {
  const hr: WorkbenchHrPerformanceV1 = {
    employee: null,
    leaves: [],
    shifts: [],
    leaveBalances: [],
    leaveYear: null,
    payslipVisible: false,
    latestPayslip: null,
  };
  it('only shows the connection notice for a missing profile', () => {
    const html = renderToStaticMarkup(
      <PersonalPerformance hr={hr} days={30} />,
    );
    expect(html).toContain('اتصال پرونده پرسنلی');
    expect(html).not.toContain('اولین ورود');
  });
  it('shows the linked employee schedule without a connection warning even with no punches', () => {
    const linked = {
      ...hr,
      employee: {
        name: 'Test',
        personnelCode: '1',
        unit: 'Sales',
        position: 'Test',
      },
      todayShift: '09:15 – 15:45',
      approvedLeaveCount: 0,
    };
    const html = renderToStaticMarkup(
      <PersonalPerformance hr={linked} days={90} />,
    );
    expect(html).not.toContain('اتصال پرونده پرسنلی');
    expect(html).toContain('09:15 – 15:45');
    expect(html).toContain('۹۰');
    expect(html).toContain('ترددی در این بازه ثبت نشده است');
  });
});
