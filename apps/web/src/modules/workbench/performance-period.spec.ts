import { expect, test } from 'vitest';
import { performancePeriodLabel } from './performance-period';

test('displays the actual attendance interval in the Persian calendar', () => {
  expect(performancePeriodLabel('2026-11-27 — 2026-12-26')).toBe(
    '۱۴۰۵/۰۹/۰۶ تا ۱۴۰۵/۱۰/۰۵',
  );
  expect(performancePeriodLabel('2026-03-20 — 2026-03-21')).toBe(
    '۱۴۰۴/۱۲/۲۹ تا ۱۴۰۵/۰۱/۰۱',
  );
});

test('preserves month names and unavailable period labels', () => {
  expect(performancePeriodLabel('دی ۱۴۰۵')).toBe('دی ۱۴۰۵');
  expect(performancePeriodLabel(undefined)).toBe('ماه جاری');
});
