import type { TicketPriceRow } from './ticket-price-rows';

const day = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran',
  calendar: 'gregory',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function ticketPriceExportRows(
  rows: readonly TicketPriceRow[],
  cities: Record<string, string>,
) {
  const headers = [
    'مسیر',
    'ایرلاین',
    'تاریخ رفت',
    'تاریخ برگشت',
    'قیمت بزرگسال',
    'قیمت کودک',
    'قیمت نوزاد',
    'ارز',
  ];
  return [
    headers,
    ...rows.map(({ offer, returning, base }) => {
      const route = [offer.originId, offer.destinationId]
        .map((id) => cities[id] || id)
        .join(' ← ');
      const airlines = [
        ...new Set([offer.carrierName, returning?.carrierName].filter(Boolean)),
      ].join(' / ');
      return [
        route,
        airlines,
        day.format(new Date(offer.departureAt)),
        returning ? day.format(new Date(returning.departureAt)) : '',
        base?.amount ?? '',
        base?.childAmount ?? '',
        base?.infantAmount ?? '',
        base?.currencyCode ?? '',
      ];
    }),
  ];
}
