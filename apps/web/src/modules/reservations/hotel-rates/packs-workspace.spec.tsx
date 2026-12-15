import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { automaticCheckOut, HotelRatePackTable } from './packs-workspace';

const callbacks = {
  opening: false,
  activeId: null,
  onOpen: vi.fn(),
  onDraftFocus: vi.fn(),
};

it('shows an unsaved new pack as a visible row in the hotel management table', () => {
  const html = renderToStaticMarkup(
    <HotelRatePackTable
      packs={[]}
      draft={{
        cityName: 'پکیج جدید',
        checkIn: '',
        checkOut: '',
        nights: 0,
        hotelCount: 0,
        currency: 'EUR',
      }}
      {...callbacks}
    />,
  );
  expect(html).toContain('aria-label="جدول پکیج‌های نرخ هتل"');
  expect(html).toContain('پکیج جدید');
  expect(html).toContain('ثبت‌نشده');
  expect(html).toContain('تکمیل پیش‌نویس');
  expect(html).not.toContain('هنوز پکیج‌ای ثبت نشده است');
});

it('lists city, dates, nights, selected hotels and a reopen action in columns', () => {
  const html = renderToStaticMarkup(
    <HotelRatePackTable
      draft={null}
      packs={[
        {
          id: 'pack-1',
          branchId: 'branch-1',
          cityId: 'city-1',
          cityName: 'تهران',
          checkIn: '2027-02-01',
          checkOut: '2027-02-06',
          hotelCount: 3,
          currency: 'EUR',
          method: 'STAY',
          version: 2,
          updatedAt: '2026-09-15T00:00:00Z',
        },
      ]}
      {...callbacks}
    />,
  );
  expect(html).toContain('<table');
  expect(html).toContain('تهران');
  expect(html).toContain('2027-02-01');
  expect(html).toContain('2027-02-06');
  expect(html).toContain('بازکردن و ویرایش');
  expect(html).toContain('هتل منتخب');
});

it('calculates checkout from check-in and the number of nights', () => {
  expect(automaticCheckOut('2027-02-01', 5)).toBe('2027-02-06');
  expect(automaticCheckOut('2028-02-28', 2)).toBe('2028-03-01');
  expect(automaticCheckOut('', 5)).toBe('');
  expect(automaticCheckOut('2027-02-01', 0)).toBe('');
});
