import { expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import {
  buildServiceReportWorkbook,
  reportGregorianTime,
} from './service-report-workbook';
import type { ServiceReportRow } from './service-report';

const row = (overrides: Partial<ServiceReportRow> = {}): ServiceReportRow => ({
  id: 'row',
  customerId: 'p1',
  contractNumber: '001234',
  passengerDisplayName: 'Same Name',
  ticketNumber: '00001',
  pnr: null,
  originCityId: 'a',
  origin: 'Origin',
  destinationCityId: 'b',
  destination: 'Destination',
  airlineId: 'c',
  airline: 'Airline',
  issuedAt: '2026-11-08T21:00:00Z',
  departureAt: '2026-11-09T21:00:00Z',
  arrivalAt: '2026-11-09T23:30:00Z',
  direction: 'RETURN',
  flightNumber: 'T1',
  cabinClass: 'ECONOMY',
  source: 'MANUAL',
  status: 'issued',
  serviceKind: 'FLIGHT',
  serviceTitle: 'Flight',
  hotelId: '',
  hotelName: '',
  checkInDate: '',
  checkOutDate: '',
  reportStatus: 'ISSUED',
  ...overrides,
});
function sheet(rows: ServiceReportRow[], hotelOnly = false) {
  return strFromU8(
    unzipSync(buildServiceReportWorkbook(rows, { hotelOnly }))[
      'xl/worksheets/sheet1.xml'
    ]!,
  );
}
it('counts identities across directions/services and keeps equal passenger names distinct', () => {
  const rows = [
    row(),
    row({ id: 'return' }),
    row({
      id: 'hotel',
      serviceKind: 'HOTEL',
      hotelId: 'h',
      hotelName: 'Hotel',
      checkInDate: '2026-11-10',
      checkOutDate: '2026-11-14',
      reportStatus: 'ALLOCATED',
    }),
    row({ id: 'other-passenger', customerId: 'p2', reportStatus: 'CANCELLED' }),
  ];
  const xml = sheet(rows);
  const cell = (ref: string, value: string) =>
    expect(xml).toContain(
      `<c r="${ref}" s="0" t="inlineStr"><is><t xml:space="preserve">${value}</t>`,
    );
  cell('C2', '2');
  cell('C5', '2');
  expect(xml).toContain('2026-11-10 00:30');
  expect(xml).toContain('2026-11-10 03:00');
  cell('S4', '2026-11-10');
  cell('T4', '2026-11-14');
  cell('U4', '4');
  expect(xml).toContain('تاریخ چک این هتل');
  expect(xml).toContain('تاریخ چک اوت هتل');
  expect(xml).not.toContain('وضعیت خدمت');
  expect(xml).not.toContain('تخصیص‌یافته');
  expect(xml).not.toContain('<pane');
  expect(xml).toContain('autoFilter ref="A1:U5"');
  expect(xml).toContain(
    '<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">شماره قرارداد</t>',
  );
  for (const summary of [
    'تعداد مسافر یکتا',
    'تعداد قرارداد',
    'تعداد خدمات مسافران',
    'خدمات صادرشده',
    'خدمات تخصیص‌یافته',
    'خدمات باطل‌شده',
    'تعداد هتل',
    'خلاصه بر اساس تمام ردیف‌های منطبق با فیلترها',
  ])
    expect(xml).not.toContain(summary);
  expect(xml).not.toContain('<mergeCells');
  expect(xml).not.toContain('T21:00:00Z');
  expect(rows[0]?.departureAt).toBe('2026-11-09T21:00:00Z');
});
it('exports only a filterable header for empty results, preserving formula safety', () => {
  expect(sheet([])).toContain('autoFilter ref="A1:U1"');
  const xml = sheet([row({ passengerDisplayName: '=HYPERLINK("test")' })]);
  expect(xml).not.toContain('<f>');
  expect(xml).toContain('=HYPERLINK(&quot;test&quot;)');
  expect(xml).toContain('001234');
});
it('exports only hotel columns when the hotel service is selected', () => {
  const hotel = row({
    serviceKind: 'HOTEL',
    serviceTitle: 'Stay',
    reportStatus: 'ALLOCATED',
    hotelName: 'Hotel',
    checkInDate: '2026-11-10',
    checkOutDate: '2026-11-14',
  });

  const xml = sheet([hotel], true);
  expect(xml).toContain('autoFilter ref="A1:J2"');
  expect(xml).not.toContain('وضعیت خدمت');
  expect(xml).not.toContain('تخصیص‌یافته');
  expect(xml).toContain('تاریخ چک این هتل');
  expect(xml).toContain('تاریخ چک اوت هتل');
  expect(xml).toContain('2026-11-10</t>');
  expect(xml).toContain('2026-11-14</t>');
  expect(xml).toContain('>4</t>');
  for (const flightData of [
    'شماره بلیط',
    'PNR',
    'شماره پرواز',
    '00001',
    'Airline',
    'T1',
    'Origin',
  ]) {
    expect(xml).not.toContain(flightData);
  }

  expect(sheet([], true)).toContain('autoFilter ref="A1:J1"');
});

it('formats defined Gregorian local time across UTC midnight and preserves date-only stays', () => {
  expect(reportGregorianTime('2026-11-08T21:00:00Z')).toBe('2026-11-09 00:30');
  expect(reportGregorianTime('2026-11-09T00:30:00+03:30')).toBe(
    '2026-11-09 00:30',
  );
  expect(reportGregorianTime('2026-11-09')).toBe('2026-11-09');
  expect(reportGregorianTime('invalid')).toBe('');
  expect(reportGregorianTime('')).toBe('');
});
