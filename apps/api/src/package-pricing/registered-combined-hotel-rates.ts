import { createHash } from 'node:crypto';
import {
  packageRoomCode,
  matchesFlexibleHotelStay,
  hotelStayPriceKinds,
  hotelStayPriceAdults,
  hotelStayPriceChildAges,
  childTariffBoard,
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
    (pack.flexibleNights !== undefined &&
      !matchesFlexibleHotelStay(
        pack.checkIn,
        pack.checkOut,
        pack.flexibleNights,
        tour.startsOn,
        tour.endsOn,
      )) ||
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
  // Legacy packages can end before the return flight. Flexible ones cover every night.
  const finalStay = stays.at(-1);
  if (
    !finalStay ||
    finalStay.checkOut > tour.endsOn ||
    (pack.flexibleNights && finalStay.checkOut !== tour.endsOn)
  )
    return;
  const eligibleRates = rates.flatMap((rate) => {
    const hotelStays = stays.flatMap((stay) => {
      const index = destinations.findIndex(
        ({ cityId }) => cityId === stay.cityId,
      );
      const hotel = rate.hotels[index];
      if (!hotel?.roomTypeId || !hotel.roomTypeName) return [];
      return [
        {
          ...stay,
          cityName: destinations[index]!.name,
          hotelId: rate.hotelIds[index]!,
          hotelName: hotel.name,
          roomTypeId: hotel.roomTypeId,
          roomTypeName: hotel.roomTypeName,
        },
      ];
    });
    if (hotelStays.length !== stays.length) return [];
    const hotelGroupId = createHash('sha256')
      .update(rate.hotelIds.join(':'))
      .digest('hex');
    const fares = rate.personPrices
      ? hotelStayPriceKinds.flatMap((kind) => {
          const amount = rate.personPrices?.[kind];
          return amount === undefined ? [] : [{ kind, amount }];
        })
      : rate.total === undefined
        ? []
        : [{ kind: undefined, amount: rate.total }];
    return fares.map(({ kind, amount }) => ({
      id: kind
        ? createHash('sha256')
            .update(hotelGroupId + ':' + kind)
            .digest('hex')
        : hotelGroupId,
      ...(kind ? { kind, hotelGroupId } : {}),
      currencyCode: rate.currencyCode,
      total: amount,
      stays: hotelStays.map((stay) => ({
        ...stay,
        roomCode: packageRoomCode({
          roomTypeId: stay.roomTypeId,
          adults: kind ? hotelStayPriceAdults[kind] : 2,
          childAges: kind ? hotelStayPriceChildAges(kind) : [],
          board: kind ? childTariffBoard('', kind) : '',
        }),
      })),
    }));
  });
  if (!eligibleRates.length) return;
  return {
    id: pack.id,
    ...(pack.flexibleNights ? { flexibleNights: pack.flexibleNights } : {}),
    version: 1,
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
      rates: eligibleRates,
    },
  };
}
