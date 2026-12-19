import type { RequestView } from './model';
import type { ReservationTableFlagKey } from '@nora/contracts';
import { reservationDay, serviceLabels } from './model';
export const reservationColumns = [
  'شماره قرارداد',
  'مقصد',
  'Hotel',
  'تاریخ رفت',
  'تاریخ برگشت',
  'Check in',
  'Check out',
  'SGL',
  'DBL',
  'EXT',
  'FAM/TPL',
  'تعداد اتاق',
  'اقدام هتل',
  'تأیید هتل',
  'اصلاح',
  'تاریخ اصلاح',
  'خدمات',
  'فروشنده',
  'طرف قرارداد',
  'سرویس هتل',
  'ترانسفر',
  'راهنما',
  'مدت روز',
  'مدت شب',
  'تعداد مسافر',
  'درجه هتل',
  'گشت',
  'تعداد بزرگسال',
  'تعداد کودک ۲ تا ۶',
  'تعداد کودک ۶ تا ۱۲',
  'تعداد نوزاد زیر ۲ سال',
  'اقدام ویزا',
  'تأیید ویزا',
  'اقدام پرواز',
  'تأیید پرواز',
  'تاریخ ثبت قرارداد',
  'نوع بلیط',
  'قیمت فروش ریالی',
  'قیمت فروش ارزی',
  'نوع ارز',
  'تخفیف',
  'کمیسیون',
  'قیمت تمام‌شده',
  'بدهکار ریالی',
  'بدهکاری ارزی',
  'ابطال',
  'تاریخ ابطال',
] as const;
export const tableFlagColumns: Partial<
  Record<number, ReservationTableFlagKey>
> = {
  [reservationColumns.indexOf('اقدام ویزا')]: 'visaRequested',
  [reservationColumns.indexOf('تأیید ویزا')]: 'visaConfirmed',
  [reservationColumns.indexOf('اقدام پرواز')]: 'flightRequested',
  [reservationColumns.indexOf('تأیید پرواز')]: 'flightConfirmed',
};
export function tableDate(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: value.length === 10 ? 'UTC' : 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}
/** Use the latest recorded amendment or passenger correction in both UI and export. */
export function reservationCorrectionDate(
  row: RequestView,
): string | undefined {
  return [
    row.tableSummary?.amendedAt,
    row.amendedAt,
    row.tableSummary?.correctedAt,
    row.correctedAt,
  ].reduce<string | undefined>((latest, value) => {
    if (!value || !Number.isFinite(Date.parse(value))) return latest;
    return !latest || Date.parse(value) > Date.parse(latest) ? value : latest;
  }, undefined);
}
export function reservationCells(row: RequestView): string[] {
  return tableCells(row, true);
}

function tableCells(row: RequestView, groupAmounts: boolean): string[] {
  const s = row.tableSummary;
  const correctedAt = reservationCorrectionDate(row);
  const start = reservationDay(
    row.checkIn ?? s?.departureDate ?? row.travelDate,
  );
  const end = reservationDay(row.checkOut ?? s?.returnDate ?? undefined);
  const nights =
    start && end ? (Date.parse(end) - Date.parse(start)) / 86400000 : undefined;
  const validNights = nights !== undefined && nights >= 0 ? nights : undefined;
  const number = (value: number | undefined) => String(value ?? '—');
  const text = (value: string | null | undefined) => value || '—';
  const money = (value: string | null | undefined) => {
    if (!groupAmounts) return text(value);
    // Format each currency separately without rounding or converting to Number.
    return text(value).replace(
      /([0-9][0-9,]*)(\.\d+)?/g,
      (_, whole: string, fraction = '') =>
        whole.replaceAll(',', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
        fraction,
    );
  };
  const tick = (value: unknown) => (value ? '✓' : '—');
  return [
    row.contractNumber,
    text(row.destination),
    text(row.hotelName),
    tableDate(s?.departureDate ?? row.travelDate),
    tableDate(s?.returnDate),
    tableDate(row.checkIn),
    tableDate(row.checkOut),
    number(row.singleRooms),
    number(row.doubleRooms),
    number(row.extraBeds),
    number(row.familyTripleRooms),
    number(row.roomCount),
    tick(row.hotelRequested),
    tick(row.hotelConfirmed),
    tick(correctedAt),
    tableDate(correctedAt),
    row.serviceTitles?.join('، ') ||
      row.services.map((k) => serviceLabels[k]).join('، ') ||
      '—',
    text(row.salesCounter),
    text(row.customerName),
    text(row.mealServiceName),
    text(row.transfer),
    text(row.guide),
    number(validNights === undefined ? undefined : validNights + 1),
    number(validNights),
    number(s?.passengerCount),
    text(row.hotelStars),
    text(row.excursion),
    number(s?.adults),
    number(s?.children2To6),
    number(s?.children6To12),
    number(s?.infants),
    tick(row.tableFlags?.visaRequested?.checked),
    tick(row.tableFlags?.visaConfirmed?.checked),
    tick(row.tableFlags?.flightRequested?.checked),
    tick(row.tableFlags?.flightConfirmed?.checked),
    tableDate(s?.createdAt ?? row.createdAt),
    text(row.ticketKind),
    money(s?.saleRial),
    money(s?.saleForeign),
    text(s?.currencies),
    money(s?.discount),
    money(s?.commission),
    money(row.cost),
    money(s?.debtRial),
    money(s?.debtForeign),
    tick(s?.cancelledAt),
    tableDate(s?.cancelledAt),
  ];
}
export function reservationExportRows(rows: readonly RequestView[]) {
  return [
    [...reservationColumns],
    ...rows.map((row) => tableCells(row, false)),
  ];
}
