import { tourHotelCheckIn } from '@nora/contracts';
import {
  quoteHotelOccupancy,
  ticketCalendarDate,
  type PackageTourDraftV1,
  type PackageTourHotelPurchaseBatchV1,
  type PackageTourPublicationV1,
  type TourDepartureV1,
} from '@nora/contracts';

type Batch = PackageTourHotelPurchaseBatchV1;
const day = 86400000;

// Hotel matrix columns are alternatives for the whole departure. Never pick
// a different column per hotel when its cell is closed or missing.
export function packageStayBatches(
  tour: TourDepartureV1,
  batches: readonly Batch[],
): Batch[] {
  if (
    tour.package.details?.destinations?.length ||
    tour.package.details?.isCombined
  )
    return [...batches];
  const { endsOn } = tour;
  const startsOn = tourHotelCheckIn(tour);
  const returnAt = new Date(tour.returning?.departureAt ?? '');
  const overnight =
    Number.isFinite(returnAt.getTime()) &&
    ticketCalendarDate(returnAt) === endsOn &&
    Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Tehran',
        hour: '2-digit',
        hourCycle: 'h23',
      }).format(returnAt),
    ) < 6;
  const sources = batches.filter(
    (b) => !b.tourDepartureId || b.tourDepartureId === tour.id,
  );
  const matrix = sources.filter(
    (b) =>
      !b.flexibleNights &&
      b.method === 'STAY' &&
      b.checkIn === startsOn &&
      b.rows.some((row) =>
        row.roomRates?.some((room) =>
          room.occupancyRates?.some((rate) => rate.exactStay),
        ),
      ),
  );
  // Some pre-dawn flights leave the day after the last booked hotel night.
  // An explicit full stay always wins. No arbitrary sub-range may replace it.
  const checkout =
    overnight && !matrix.some((b) => b.checkOut === endsOn)
      ? (matrix.find((b) => Date.parse(endsOn) - Date.parse(b.checkOut) === day)
          ?.checkOut ?? endsOn)
      : endsOn;
  return sources.flatMap((batch) => {
    if (batch.registeredHotelRates || batch.flexibleNights) return [batch];
    const rows = batch.rows.flatMap((row) => {
      if (!row.roomRates?.some((room) => Array.isArray(room.occupancyRates)))
        return [row];
      const roomRates = row.roomRates.filter((room) => {
        const rates = room.occupancyRates;
        if (!rates)
          return Number(row.basePerNight) > 0 && Number(room.factor) > 0;
        const exact = rates.some((rate) => rate.exactStay);
        const checkOut = exact ? checkout : endsOn;
        if (
          exact &&
          (batch.checkIn !== startsOn || batch.checkOut !== checkOut)
        )
          return false;
        return rates.some(
          (rate) =>
            rate.adults > 0 &&
            Number(rate.amount) > 0 &&
            Number(
              quoteHotelOccupancy(rates, {
                adults: rate.adults,
                childAges: rate.childAges.map((age) => age.min),
                rooms: 1,
                checkIn: startsOn,
                checkOut,
                board: rate.board,
                currencyCode: row.currencyCode ?? batch.currencyCode,
              })?.amount,
            ) > 0,
        );
      });
      return roomRates.length ? [{ ...row, roomRates }] : [];
    });
    return rows.length || !batch.rows.length ? [{ ...batch, rows }] : [];
  });
}

// Filter stale references on read without rewriting historical publications.
export function currentHotelDraft(
  draft: PackageTourDraftV1,
  batch: Batch | undefined,
): PackageTourDraftV1 {
  if (!batch || batch.registeredHotelRates || draft.hotelCombinations?.length)
    return draft;
  const ids = new Set(batch.rows.map((row) => row.id));
  const keep = (id: string) => ids.has(id);
  return {
    ...draft,
    ...(draft.selectedHotelRateIds?.some((id) => !keep(id)) && {
      requiresHotelRateReview: true,
    }),
    ...(draft.selectedHotelRateIds && {
      selectedHotelRateIds: draft.selectedHotelRateIds.filter(keep),
    }),
    ...(draft.selectedRoomKeys && {
      selectedRoomKeys: draft.selectedRoomKeys.filter((k) =>
        keep((JSON.parse(k) as [string, string])[0]),
      ),
    }),
    ...(draft.roomSaleOverrides && {
      roomSaleOverrides: draft.roomSaleOverrides.filter((s) =>
        keep(s.hotelRateId),
      ),
    }),
    adjustments: draft.adjustments.filter((s) => keep(s.hotelRateId)),
    ...(draft.hotelEvent && {
      hotelEvent: {
        ...draft.hotelEvent,
        hotelRateIds: draft.hotelEvent.hotelRateIds.filter(keep),
      },
    }),
  };
}
export function currentHotelPublication(
  pub: PackageTourPublicationV1,
  batch: Batch | undefined,
): PackageTourPublicationV1 {
  if (!batch || batch.registeredHotelRates || pub.hotelCombinations?.length)
    return pub;
  const ids = new Set(batch.rows.map((row) => row.id));
  return {
    ...pub,
    ...(pub.hotelEvent && {
      hotelEvent: {
        ...pub.hotelEvent,
        hotelRateIds: pub.hotelEvent.hotelRateIds.filter((id) => ids.has(id)),
      },
    }),
    ...(pub.selectedHotelRateIds && {
      selectedHotelRateIds: pub.selectedHotelRateIds.filter((id) =>
        ids.has(id),
      ),
    }),
    roomPrices: pub.roomPrices.filter((price) => ids.has(price.hotelRateId)),
  };
}
