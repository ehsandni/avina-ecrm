import { describe, expect, it } from 'vitest';
import {
  accessibleRows,
  defaultQuery,
  queryRows,
  type RequestView,
} from './model';
import {
  reservationColumns,
  reservationCells,
  reservationExportRows,
  tableFlagColumns,
  reservationCorrectionDate,
} from './reservation-table';
import { createReservationXlsx } from './reservation-xlsx';
import { unzipWorkbook } from '@/modules/organizations/model/organization-xlsx';
const row = (id: string, branchId = 'allowed'): RequestView => ({
  id,
  branchId,
  contractNumber: id,
  branchName: '',
  issuerName: '',
  customerName: '',
  salesCounter: '',
  assignee: null,
  passengerNames: [],
  services: ['HOTEL'],
  priority: 'NORMAL',
  deadline: null,
  createdAt: '2026-09-09T10:00:00Z',
  status: 'NEW',
  issues: [],
});
describe('reservation table and workbook', () => {
  it('marks contract amendments and uses the latest real correction date in the table and export', () => {
    const amended = {
      ...row('AMENDED'),
      amendedAt: '2026-11-05T21:00:00Z',
      correctedAt: '2026-11-02T10:00:00Z',
      salesCorrectionPending: false,
    };
    expect(reservationCells(amended).slice(14, 16)).toEqual([
      '✓',
      '06/11/2026',
    ]);
    expect(reservationExportRows([amended])[1]!.slice(14, 16)).toEqual([
      '✓',
      '06/11/2026',
    ]);
    expect(
      reservationCorrectionDate({
        ...amended,
        correctedAt: '2026-11-07T10:00:00Z',
      }),
    ).toBe('2026-11-07T10:00:00Z');
    const summary = {
      ...row('SUMMARY'),
      tableSummary: {
        amendedAt: '2026-11-08T10:00:00Z',
        correctedAt: null,
      } as RequestView['tableSummary'],
    };
    expect(reservationCells(summary).slice(14, 16)).toEqual([
      '✓',
      '08/11/2026',
    ]);
    expect(
      reservationCells({ ...row('UNCHANGED'), amendedAt: 'invalid' }).slice(
        14,
        16,
      ),
    ).toEqual(['—', '—']);
  });
  it('exports all matching authorized rows rather than only the displayed page', () => {
    const rows = Array.from({ length: 125 }, (_, index) =>
      row(`DEMO-${index}`),
    );
    rows.push(row('FOREIGN', 'other'), {
      ...row('CANCELLED'),
      status: 'CANCELLED',
    });
    const result = queryRows(
      accessibleRows(rows, {
        authenticated: true,
        permissions: ['reservations.read'],
        branchIds: ['allowed'],
      }),
      { ...defaultQuery, status: 'NEW', page: 2 },
    );
    expect(result.rows).toHaveLength(10);
    expect(result.filteredRows).toHaveLength(125);
    const exported = reservationExportRows(result.filteredRows);
    expect(exported).toHaveLength(126);
    expect(exported.flat()).not.toContain('FOREIGN');
    expect(exported.flat()).not.toContain('CANCELLED');
    expect(
      queryRows(rows, {
        ...defaultQuery,
        fromDate: '2026-09-10',
        toDate: '2026-09-09',
      }).filteredRows,
    ).toEqual([]);
  });
  it('preserves known zero counts, missing counts, Gregorian dates and real flags', () => {
    const cells = reservationCells({
      ...row('DEMO'),
      checkIn: '2026-09-09',
      singleRooms: 0,
      doubleRooms: 2,
      roomCount: 2,
      hotelRequested: true,
      hotelConfirmed: false,
    });
    expect(cells.slice(5, 14)).toEqual([
      '09/09/2026',
      '—',
      '0',
      '2',
      '—',
      '—',
      '2',
      '✓',
      '—',
    ]);
  });
  it('writes an RTL filtered XLSX with a frozen header and untrusted text as literal strings', async () => {
    const bytes = createReservationXlsx(
      reservationExportRows([{ ...row('=1+1'), hotelName: 'Hotel & <Test>' }]),
    );
    const entries = await unzipWorkbook(bytes.buffer as ArrayBuffer);
    const xml = entries.get('xl/worksheets/sheet1.xml')!;
    expect(xml).toContain('rightToLeft="1"');
    expect(xml).toContain('state="frozen"');
    expect(xml).toContain('autoFilter ref="A1:AU2"');
    expect(xml.match(/<col min=/g)).toHaveLength(reservationColumns.length);
    expect(xml).toContain('<col min="47" max="47"');
    expect(entries.get('xl/styles.xml')).toContain('wrapText="1"');
    expect(entries.get('xl/_rels/workbook.xml.rels')).toContain(
      'Target="styles.xml"',
    );
    expect(xml).toContain('t="inlineStr"');
    expect(xml).toContain('=1+1');
    expect(xml).toContain('Hotel &amp; &lt;Test&gt;');
    expect(xml).not.toContain('<f>');
    expect(entries.get('xl/workbook.xml')).toContain('name="Reservations"');
  });
});

it('includes additional contract columns in the filtered workbook and keeps unknown values empty', () => {
  const exported = reservationExportRows([
    {
      ...row('QA'),
      salesCounter: 'Seller',
      customerName: 'Agency',
      serviceTitles: ['Flight', 'Hotel'],
      mealServiceName: 'UALL',
      hotelNotes: 'TWIN BED',
    },
  ]);
  expect(exported[0]!.slice(16, 20)).toEqual([
    'خدمات',
    'فروشنده',
    'طرف قرارداد',
    'سرویس هتل',
  ]);
  expect(exported[1]!.slice(16, 20)).toEqual([
    'Flight، Hotel',
    'Seller',
    'Agency',
    'UALL',
  ]);
  expect(reservationCells(row('EMPTY')).slice(17, 21)).toEqual([
    '—',
    '—',
    '—',
    '—',
  ]);
});

it('matches the exact column order, keeps ages/zero counts and independent currencies in export', () => {
  const fields = reservationColumns;
  expect(fields).toHaveLength(47);
  expect(fields.slice(11, 16)).toEqual([
    'تعداد اتاق',
    'اقدام هتل',
    'تأیید هتل',
    'اصلاح',
    'تاریخ اصلاح',
  ]);
  expect(fields.slice(31, 35)).toEqual([
    'اقدام ویزا',
    'تأیید ویزا',
    'اقدام پرواز',
    'تأیید پرواز',
  ]);
  expect(fields.slice(-4)).toEqual([
    'بدهکار ریالی',
    'بدهکاری ارزی',
    'ابطال',
    'تاریخ ابطال',
  ]);
  const summary = {
    createdAt: '2026-09-01T10:00:00Z',
    contractVersion: 4,
    correctedAt: '2026-09-20T10:00:00Z',
    cancelledAt: null,
    departureDate: '2026-10-01',
    returnDate: '2026-10-06',
    passengerCount: 4,
    adults: 1,
    children2To6: 1,
    children6To12: 1,
    infants: 1,
    saleRial: '900',
    saleForeign: '200 USD / 100 EUR',
    currencies: 'IRR / USD / EUR',
    discount: '100 IRR',
    commission: '3%',
    debtRial: '600',
    debtForeign: '200 USD / 100 EUR',
  };
  const cells = reservationCells({
    ...row('TEST'),
    tableSummary: summary,
    checkIn: '2026-10-01',
    checkOut: '2026-10-06',
    cost: '500 IRR / 150 USD',
    tableFlags: {
      visaRequested: {
        checked: true,
        updatedAt: '2026-09-20T10:00:00Z',
        updatedByUserId: 'user',
      },
    },
  });
  expect(cells.slice(22, 25)).toEqual(['6', '5', '4']);
  expect(cells.slice(27, 31)).toEqual(['1', '1', '1', '1']);
  expect(cells[31]).toBe('✓');
  expect(cells[35]).toBe('01/09/2026');
  expect(cells.slice(37, 45)).toEqual([
    '900',
    '200 USD / 100 EUR',
    'IRR / USD / EUR',
    '100 IRR',
    '3%',
    '500 IRR / 150 USD',
    '600',
    '200 USD / 100 EUR',
  ]);
  const large = {
    ...row('120583'),
    cost: '1200000 IRR / 1,500.30 USD',
    tableSummary: {
      ...summary,
      saleRial: '25398000000',
      saleForeign: '20000.1234 USD / 10000 EUR',
      discount: '100000 IRR',
      commission: '25000 IRR',
      debtRial: '9007199254740993',
      debtForeign: '-1000.20 USD / 0 EUR',
    },
  };
  expect(reservationCells(large)[0]).toBe('120583');
  expect(reservationCells(large).slice(37, 45)).toEqual([
    '25,398,000,000',
    '20,000.1234 USD / 10,000 EUR',
    'IRR / USD / EUR',
    '100,000 IRR',
    '25,000 IRR',
    '1,200,000 IRR / 1,500.30 USD',
    '9,007,199,254,740,993',
    '-1,000.20 USD / 0 EUR',
  ]);
  expect(reservationExportRows([large])[1]![37]).toBe('25398000000');
});

it('keeps FAM/TPL alongside equally scoped room counters and shifts workflow flags correctly', () => {
  expect(reservationColumns.slice(7, 11)).toEqual([
    'SGL',
    'DBL',
    'EXT',
    'FAM/TPL',
  ]);
  const cells = reservationCells({
    ...row('ROOMS'),
    singleRooms: 1,
    doubleRooms: 2,
    extraBeds: 1,
    familyTripleRooms: 3,
  });
  expect(cells.slice(7, 11)).toEqual(['1', '2', '1', '3']);
  expect(
    Object.entries(tableFlagColumns).map(([index, flag]) => [
      reservationColumns[Number(index)],
      flag,
    ]),
  ).toEqual([
    ['اقدام ویزا', 'visaRequested'],
    ['تأیید ویزا', 'visaConfirmed'],
    ['اقدام پرواز', 'flightRequested'],
    ['تأیید پرواز', 'flightConfirmed'],
  ]);
});

it('places the hotel third before flight dates in both table and export', () => {
  const source = {
    ...row('120541'),
    destination: 'ANTALYA',
    hotelName: 'Synthetic Hotel',
    travelDate: '2027-01-01',
    tableSummary: {
      departureDate: '2026-11-06',
      returnDate: '2026-11-13',
    } as RequestView['tableSummary'],
  };
  expect(reservationColumns.slice(0, 5)).toEqual([
    'شماره قرارداد',
    'مقصد',
    'Hotel',
    'تاریخ رفت',
    'تاریخ برگشت',
  ]);
  expect(reservationCells(source).slice(0, 5)).toEqual([
    '120541',
    'ANTALYA',
    'Synthetic Hotel',
    '06/11/2026',
    '13/11/2026',
  ]);
  expect(reservationExportRows([source])[1]).toEqual(reservationCells(source));
  expect(
    reservationCells({ ...row('LEGACY'), travelDate: '2026-11-06' }).slice(
      3,
      5,
    ),
  ).toEqual(['06/11/2026', '—']);
});
