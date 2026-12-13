import { createHash } from 'node:crypto';
import {
  packageRoomCode,
  ticketCalendarDate,
  tourDestinationIds,
  tourStayPeriods,
  type CombinedHotelRatePackSummaryV1,
  type CombinedRateItineraryV1,
  type PackageTourHotelPurchaseBatchV1,
  type TourDepartureV1,
} from '@nora/contracts';

export function registeredCombinedHotelBatch(
  tour: TourDepartureV1,
  pack: CombinedHotelRatePackSummaryV1 & { itinerary: CombinedRateItineraryV1 },
): PackageTourHotelPurchaseBatchV1 | undefined {
  const { destinations, rates } = pack.itinerary;
  const cities = tourDestinationIds(tour.package);
  const entryCity = tour.outbound.destinationId;
  const day = ticketCalendarDate(tour.outbound.departureAt);
  if (
    !tour.package.details?.isCombined ||
    pack.branchId !== tour.branchId ||
    day < pack.checkIn ||
    day > pack.checkOut ||
    !destinations.some(({ cityId }) => cityId === entryCity) ||
    cities.length !== destinations.length ||
    destinations.some(({ cityId }) => !cities.includes(cityId))
  )
    return;
  const stays = tourStayPeriods(
    {
      ...tour.package,
      details: { ...tour.package.details, version: 1, destinations },
    },
    tour.startsOn,
    tour.endsOn,
    entryCity,
  );
  if (stays.at(-1)?.checkOut !== tour.endsOn) return;
  return {
    id: pack.id,
    version: pack.version,
    branchId: pack.branchId,
    cityId: entryCity,
    checkIn: pack.checkIn,
    checkOut: pack.checkOut,
    method: 'CHECK_IN',
    observedAt: pack.checkIn,
    currencyCode: pack.currencyCode,
    rows: [],
    registeredHotelRates: {
      version: pack.version,
      rates: rates.map((rate) => ({
        id: createHash('sha256').update(rate.hotelIds.join(':')).digest('hex'),
        currencyCode: rate.currencyCode,
        total: rate.total,
        stays: stays.map((stay) => {
          const index = destinations.findIndex(
            ({ cityId }) => cityId === stay.cityId,
          );
          const hotel = rate.hotels[index]!;
          return {
            ...stay,
            cityName: destinations[index]!.name,
            hotelId: rate.hotelIds[index]!,
            hotelName: hotel.name,
            roomTypeId: hotel.roomTypeId,
            roomTypeName: hotel.roomTypeName,
            roomCode: packageRoomCode({
              roomTypeId: hotel.roomTypeId,
              adults: 2,
              childAges: [],
              board: '',
            }),
          };
        }),
      })),
    },
  };
}
