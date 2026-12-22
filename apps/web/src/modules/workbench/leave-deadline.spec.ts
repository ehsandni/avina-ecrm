import { expect, it } from 'vitest';
import { leaveSubmissionError } from '@nora/contracts';
import { requestStage } from './request-progress';
const daily = {
  mode: 'روزانه' as const,
  from: '2026-12-22',
  to: '2026-12-22',
  reason: 'test',
};
it('applies cutoffs to filing only, leaving recorded decisions intact', () => {
  expect(
    leaveSubmissionError(daily, Date.parse('2026-12-21T20:30Z')),
  ).toBeTruthy();
  const hourly = {
    ...daily,
    mode: 'ساعتی' as const,
    startTime: '11:00',
    endTime: '15:00',
  };
  expect(leaveSubmissionError(hourly, Date.parse('2026-12-23T20:29:59Z'))).toBe(
    '',
  );
  expect(leaveSubmissionError({ ...hourly, endTime: '15:01' }, 0)).toBeTruthy();
  expect(
    requestStage({
      leave: daily,
      status: 'NEW',
      destinationUnit: 'منابع انسانی',
    }).tone,
  ).toBe('waiting');
  expect(
    requestStage({ leave: daily, status: 'EXPIRED', destinationUnit: null })
      .tone,
  ).toBe('stop');
});

it('shows HR approval and the financial handoff distinctly', () => {
  const row = {
    status: 'NEW',
    destinationUnit: 'منابع انسانی',
    advanceAmountRial: '45000000',
  };
  expect(requestStage(row).label).toBe('در انتظار تأیید مدیر منابع انسانی');
  expect(
    requestStage({ ...row, status: 'APPROVED', financeForwarded: true }).label,
  ).toContain('ارجاع به مالی');
});
