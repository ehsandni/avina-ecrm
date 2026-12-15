import { translateUiText } from '@/i18n/translate';
import type { DisplayLanguage } from '@/i18n/language';
import { createReservationXlsx } from '@/modules/reservations/foundation/reservation-xlsx';
import { purchaseStages, type TicketPurchaseRow } from './model';

export function registeredFlightPurchases(
  rows: readonly TicketPurchaseRow[],
  {
    supplier,
    currency,
    destination,
  }: Record<'supplier' | 'currency' | 'destination', string>,
) {
  return rows
    .filter(
      (row) =>
        row.cost &&
        (!supplier || row.request.supplierDisplaySnapshot === supplier) &&
        (!currency || row.cost.currencyCode === currency) &&
        (!destination || row.currentCapacity?.destinationId === destination),
    )
    .sort((a, b) =>
      (b.cost?.createdAt ?? '').localeCompare(a.cost?.createdAt ?? ''),
    );
}

export function createRegisteredFlightPurchasesXlsx(
  rows: readonly TicketPurchaseRow[],
  destinationNames: ReadonlyMap<string, string>,
  language: DisplayLanguage,
) {
  return createReservationXlsx(
    [
      [
        'پرواز',
        'مقصد',
        'تاریخ پرواز',
        'تأمین‌کننده',
        'آخرین ثبت قیمت',
        'صندلی خرید',
        'ارز',
        'قیمت هر صندلی',
        'جمع خرید',
        'پرداخت‌شده',
        'مانده پرداخت',
        'وضعیت',
      ],
      ...rows.flatMap(({ request, currentCapacity, dates, cost, stage }) =>
        cost
          ? [
              [
                request.title,
                destinationNames.get(currentCapacity?.destinationId ?? '') ??
                  '',
                dates.join(' / '),
                request.supplierDisplaySnapshot ?? '',
                cost.createdAt?.slice(0, 10) ?? '',
                String(cost.seatCount ?? request.seatCount ?? ''),
                cost.currencyCode,
                cost.unitCost ?? '',
                cost.invoiceAmount,
                cost.paidAmount,
                cost.remainingAmount,
                translateUiText(purchaseStages[stage], language),
              ],
            ]
          : [],
      ),
    ],
    { layout: 'flight-purchases' },
  );
}
