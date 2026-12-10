import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CustomerEntrySheet,
  type CustomerEntryRow,
} from './customer-entry-sheet';
import { CustomerDateField } from './customer-date-field';

const row: CustomerEntryRow = {
  key: 'one',
  label: 'مسافر اول',
  role: 'مسافر',
  values: {
    firstName: '',
    lastName: '',
    nationalId: '',
    birthDate: '2000-03-20',
    passportNumber: '',
    passportExpiryDate: '2030-03-20',
    phone: '',
    email: '',
  },
  onChange: vi.fn(),
};

describe('Direct table calendar', () => {
  it.each(['gregorian', 'persian'] as const)(
    'shows a secondary Persian birthday only during Gregorian Sales entry (%s)',
    (mode) => {
      const html = renderToStaticMarkup(
        <CustomerEntrySheet
          rows={[row]}
          showPassportExpiry
          salesDatePolicy
          calendarMode={mode}
          onCalendarModeChange={vi.fn()}
        />,
      );
      expect(html.includes('dateTime="2000-03-20"')).toBe(mode === 'gregorian');
      expect(html).not.toContain('dateTime="2030-03-20"');
    },
  );
  it('places independently labelled birthday and expiry triggers in their cells without a modal', () => {
    const html = renderToStaticMarkup(
      <CustomerEntrySheet
        rows={[row]}
        showPassportExpiry
        calendarMode="gregorian"
        onCalendarModeChange={vi.fn()}
      />,
    );
    expect(html).toContain('id="one-birth-date"');
    expect(html).toContain('id="one-passport-expiry"');
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(2);
    expect(html).not.toContain('aria-modal="true"');
    expect(html).not.toContain('تاریخ را از تقویم');
    expect(html).not.toContain('نوع تقویم Customers');
    expect(html).toContain('2000');
    expect(html).toContain('2030');
  });
  it('uses a non-modal top-layer calendar with switching inside the opened field', () => {
    const html = renderToStaticMarkup(
      <CustomerDateField
        compact
        initialOpen
        id="date"
        label="تاریخ تولد"
        mode="persian"
        onModeChange={vi.fn()}
        onChange={vi.fn()}
        value=""
      />,
    );
    expect(html).toContain('popover="manual"');
    expect(html).toContain('aria-modal="false"');
    expect(html).toContain('aria-controls="date-calendar"');
    expect(html).toContain('نوع تقویم Customers');
    expect(html).toContain('overflow-y-auto');
  });
  it.each(['gregorian', 'persian'] as const)(
    'keeps month navigation in %s calendar direction inside an RTL form',
    (mode) => {
      const html = renderToStaticMarkup(
        <div dir="rtl">
          <CustomerDateField
            initialOpen
            id="navigation"
            label="تاریخ"
            mode={mode}
            onModeChange={vi.fn()}
            onChange={vi.fn()}
            value="2026-12-15"
          />
        </div>,
      );
      const header = html.match(
        /<div dir="(ltr|rtl)" class="flex items-center justify-between rounded-xl[^]*?(?=<div dir="ltr" class="mt-3 grid)/,
      )?.[0];
      expect(header).toBeDefined();
      expect(header).toContain('dir="ltr"');
      expect(header!.indexOf('aria-label="بازه قبل"')).toBeLessThan(
        header!.indexOf('aria-label="بازه بعد"'),
      );
      expect(header).toContain('lucide-chevron-right');
      expect(header).toContain('lucide-chevron-left');
      expect(header).not.toContain('rotate-180');
      expect(header!.indexOf('lucide-chevron-left')).toBeLessThan(
        header!.indexOf('lucide-chevron-right'),
      );
    },
  );

  it('cannot expose a calendar while a row is disabled, including initially open fields', () => {
    const html = renderToStaticMarkup(
      <CustomerDateField
        compact
        initialOpen
        disabled
        id="date"
        label="تاریخ تولد"
        mode="persian"
        onModeChange={vi.fn()}
        onChange={vi.fn()}
        value=""
      />,
    );
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="dialog"');
  });
});

it('allows typed DOB and disables dates before the Sales passport minimum', () => {
  const html = renderToStaticMarkup(
    <CustomerDateField
      allowTyping
      compact
      initialOpen
      minDate="2026-10-19"
      value="2026-10-19"
      id="expiry-policy"
      label="Expiry"
      mode="gregorian"
      onModeChange={vi.fn()}
      onChange={vi.fn()}
    />,
  );
  expect(html).toContain('YYYY/MM/DD');
  expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(18);
});

it.each(['persian', 'gregorian'] as const)(
  'allows the adult cutoff day and disables the following day in %s',
  (mode) => {
    const html = renderToStaticMarkup(
      <CustomerDateField
        initialOpen
        id="dob"
        label="DOB"
        mode={mode}
        onModeChange={vi.fn()}
        onChange={vi.fn()}
        value="2014-10-10"
        maxDate="2014-10-10"
      />,
    );
    const days = html.match(
      /<button[^>]*aria-pressed="(?:true|false)"[^>]*>/g,
    )!;
    const cutoff = days.findIndex((day) => day.includes('aria-pressed="true"'));
    expect(cutoff).toBeGreaterThanOrEqual(0);
    expect(days[cutoff]).not.toContain('disabled');
    expect(days[cutoff + 1]).toContain('disabled');
  },
);
