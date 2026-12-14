import { tourDestinationIds } from '@nora/contracts';
import type { TicketOfferV1, TourPackageV1 } from '@nora/contracts';
import type { CalendarDateRange } from '@/components/ui/date-picker';
import { currentCompanyLoadOffers } from '../model/flight-load';

export async function tourCalendarTicketDays(
  pack: Pick<
    TourPackageV1,
    'originId' | 'destinationId' | 'branchId' | 'details'
  >,
  direction: 'out' | 'back',
  range: CalendarDateRange,
  search: (
    origin: string,
    destination: string,
    start: string,
    end: string,
  ) => Promise<readonly TicketOfferV1[]>,
) {
  const offers = await Promise.all(
    tourDestinationIds(pack).map((cityId) =>
      direction === 'out'
        ? search(pack.originId, cityId, range.start, range.end)
        : search(cityId, pack.originId, range.start, range.end),
    ),
  );
  return tourTicketDays(activeTourTickets(offers.flat(), pack.branchId));
}

/** Fetch only explicitly selected travel days; the native search requires a date. */
export async function loadTourDepartureTickets(
  pack: Pick<
    TourPackageV1,
    'originId' | 'destinationId' | 'branchId' | 'details'
  >,
  dates: { start: string; end: string },
  roundtrip: boolean,
  search: (
    originId: string,
    destinationId: string,
    day: string,
  ) => Promise<readonly TicketOfferV1[]>,
) {
  const cities = tourDestinationIds(pack);
  const [out, back] = await Promise.all([
    dates.start
      ? Promise.all(
          cities.map((cityId) => search(pack.originId, cityId, dates.start)),
        )
      : Promise.resolve([]),
    roundtrip && dates.end
      ? Promise.all(
          cities.map((cityId) => search(cityId, pack.originId, dates.end)),
        )
      : Promise.resolve([]),
  ]);
  const scoped = (groups: readonly (readonly TicketOfferV1[])[]) => [
    ...new Map(
      activeTourTickets(groups.flat(), pack.branchId).map((offer) => [
        offer.id,
        offer,
      ]),
    ).values(),
  ];
  return { out: scoped(out), back: scoped(back) };
}
export const tourTicketDay = (value: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tehran' }).format(
    new Date(value),
  );
export function tourTicketDates(
  outbound: Pick<TicketOfferV1, 'departureAt' | 'arrivalAt'>,
  returning?: Pick<TicketOfferV1, 'departureAt'>,
) {
  return {
    start: tourTicketDay(outbound.departureAt),
    end: tourTicketDay(returning?.departureAt ?? outbound.arrivalAt),
  };
}
export function activeTourTickets(
  offers: readonly TicketOfferV1[],
  branchId: string,
) {
  return currentCompanyLoadOffers(offers).filter(
    (offer) => offer.status === 'ACTIVE' && offer.branchId === branchId,
  );
}

export const tourTicketsForDate = (
  offers: readonly TicketOfferV1[],
  day: string,
) => offers.filter((offer) => !day || tourTicketDay(offer.departureAt) === day);

export const tourTicketDays = (offers: readonly TicketOfferV1[]) =>
  [...new Set(offers.map((offer) => tourTicketDay(offer.departureAt)))].sort();

export function tourDatesAfterOutbound(
  offer: Pick<TicketOfferV1, 'departureAt' | 'arrivalAt'>,
  returnDay: string,
  roundtrip: boolean,
) {
  const dates = tourTicketDates(offer);
  return {
    start: dates.start,
    end: roundtrip ? (returnDay >= dates.start ? returnDay : '') : dates.end,
  };
}

export function changeTourTicketDate(
  current: {
    dates: { start: string; end: string };
    outbound: string;
    returning: string;
  },
  direction: 'out' | 'back',
  day: string,
  roundtrip: boolean,
) {
  if (day === current.dates[direction === 'out' ? 'start' : 'end'])
    return current;
  if (direction === 'back')
    return { ...current, dates: { ...current.dates, end: day }, returning: '' };
  const keepReturn = roundtrip && (!day || current.dates.end >= day);
  return {
    dates: { start: day, end: keepReturn ? current.dates.end : '' },
    outbound: '',
    returning: keepReturn ? current.returning : '',
  };
}
