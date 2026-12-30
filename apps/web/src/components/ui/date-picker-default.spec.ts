import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { DatePicker } from './date-picker';
import * as calendar from './date-picker.utils';

it('allows a Gregorian default without changing the Persian default for other callers', () => {
  const gregorian = renderToStaticMarkup(
    createElement(DatePicker, {
      defaultCalendarSystem: 'gregorian',
      gregorianEnglish: true,
    }),
  );
  const existing = renderToStaticMarkup(createElement(DatePicker, {}));
  expect(gregorian).toContain('Select date');
  expect(existing).toContain('انتخاب تاریخ');
  expect(existing).not.toContain('Select date');
});

it.each(['persian', 'gregorian'] as const)(
  'renders a closed %s date field without building the day and month grids',
  (calendarSystem) => {
    const days = vi.spyOn(calendar, 'calendarMonthDays');
    const months = vi.spyOn(calendar, 'setCalendarMonthYear');
    try {
      const html = renderToStaticMarkup(
        createElement(DatePicker, { calendarSystem, value: '2026-03-21' }),
      );
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain('value="2026-03-21"');
      expect(html).toContain(calendarSystem === 'persian' ? '۱۴۰۵' : '2026');
      expect(days).not.toHaveBeenCalled();
      expect(months).not.toHaveBeenCalled();
    } finally {
      days.mockRestore();
      months.mockRestore();
    }
  },
);
