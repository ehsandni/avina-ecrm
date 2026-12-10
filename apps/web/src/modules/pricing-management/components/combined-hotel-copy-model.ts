import {
  combinedHotelOptions,
  type CombinedHotelPackageV1,
  type CombinedHotelQuoteV1,
  type PackageTourCostGridV1,
  type TourDepartureV1,
} from '@nora/contracts';
export function groupCombinedHotelFares(
  value: readonly CombinedHotelPackageV1[],
) {
  const groups = new Map<
    string,
    { id: string; fares: CombinedHotelPackageV1[] }
  >();
  for (const fare of value) {
    // Older drafts stored every tariff as a separate combination.
    const key = fare.hotelGroupId
      ? 'group:' + fare.hotelGroupId
      : 'legacy:' + JSON.stringify(fare.rooms.map((room) => room.rateId));
    const group = groups.get(key);
    if (group) group.fares.push(fare);
    else groups.set(key, { id: fare.hotelGroupId ?? fare.id, fares: [fare] });
  }
  return [...groups.values()];
}

export function canCopyCombinedHotels(
  from: TourDepartureV1,
  to: TourDepartureV1,
) {
  const fromRoute = from.package.details?.destinations;
  const toRoute = to.package.details?.destinations;
  return (
    from.id !== to.id &&
    from.branchId === to.branchId &&
    from.package.details?.isCombined === true &&
    to.package.details?.isCombined === true &&
    !!toRoute &&
    toRoute.length >= 2 &&
    fromRoute?.length === toRoute.length &&
    toRoute.every(({ cityId }, index) => fromRoute[index]?.cityId === cityId)
  );
}

export function copyCombinedHotelFares({
  source,
  target,
  definitions,
  published,
  current,
  newId,
}: {
  source: PackageTourCostGridV1;
  target: PackageTourCostGridV1;
  definitions: readonly CombinedHotelPackageV1[];
  published?: readonly CombinedHotelQuoteV1[];
  current: readonly CombinedHotelPackageV1[];
  newId: () => string;
}) {
  if (!canCopyCombinedHotels(source.tour, target.tour))
    throw Error('ترتیب مقصدهای تور مبدأ و مقصد باید یکسان باشد.');
  const sourceRows = new Map(
    source.purchaseBatches.flatMap((batch) =>
      batch.rows.map((row) => [row.id, row] as const),
    ),
  );
  const targetOptions = target.tour.package.details!.destinations!.map(
    (_, index) => combinedHotelOptions(target, index),
  );
  const existing = new Set(
    current
      .filter((fare) => fare.rooms.every((room) => room.roomCode))
      .map((fare) =>
        JSON.stringify(fare.rooms.map((room) => [room.rateId, room.roomCode])),
      ),
  );
  const faresToAdd: CombinedHotelPackageV1[] = [];
  let duplicates = 0;
  let incomplete = 0;
  let missingSource = 0;
  const unresolvedHotels = new Set<string>();
  for (const group of groupCombinedHotelFares(definitions)) {
    const first = group.fares[0]!;
    if (
      group.fares.some((fare) => fare.rooms.length !== targetOptions.length)
    ) {
      missingSource += group.fares.length;
      continue;
    }
    const sourceStays = published?.find(
      (quote) => quote.definition.id === first.id,
    )?.stays;
    const sourceHotels = first.rooms.map(
      (room, index) =>
        sourceRows.get(room.rateId)?.hotelId ?? sourceStays?.[index]?.hotelId,
    );
    if (sourceHotels.some((hotelId) => !hotelId)) {
      missingSource += group.fares.length;
      continue;
    }
    const selections = targetOptions.map((options, index) => {
      const row = sourceRows.get(first.rooms[index]!.rateId);
      const candidates = options.filter(
        (option) => option.row.hotelId === sourceHotels[index],
      );
      const full = candidates.filter((option) =>
        group.fares.every((fare) =>
          option.prices.some(
            (price) => price.roomCode === fare.rooms[index]?.roomCode,
          ),
        ),
      );
      const pool = full.length ? full : candidates;
      const sameSource = pool.find((option) => option.row.id === row?.id);
      const sameSupplier = pool.filter(
        (option) =>
          option.row.brokerId === row?.brokerId &&
          option.row.currencyCode === row?.currencyCode,
      );
      return (
        sameSource ??
        (sameSupplier.length === 1 ? sameSupplier[0] : undefined) ??
        (pool.length === 1 ? pool[0] : undefined)
      );
    });
    const hotelGroupId = newId();
    for (const fare of group.fares) {
      const rooms = fare.rooms.map(({ roomCode }, index) => {
        const option = selections[index];
        return {
          rateId: option?.row.id ?? '',
          roomCode: option?.prices.some((price) => price.roomCode === roomCode)
            ? roomCode
            : '',
        };
      });
      const complete = rooms.every((room) => room.roomCode);
      const key = JSON.stringify(
        rooms.map((room) => [room.rateId, room.roomCode]),
      );
      if (complete && existing.has(key)) {
        duplicates++;
        continue;
      }
      if (complete) existing.add(key);
      else {
        incomplete++;
        rooms.forEach((room, index) => {
          if (room.roomCode) return;
          unresolvedHotels.add(
            sourceRows.get(first.rooms[index]!.rateId)?.hotelName ??
              sourceStays?.[index]?.hotelName ??
              sourceHotels[index]!,
          );
        });
      }
      faresToAdd.push({ id: newId(), hotelGroupId, rooms });
    }
  }
  return {
    faresToAdd,
    duplicates,
    incomplete,
    missingSource,
    unresolvedHotels: [...unresolvedHotels],
  };
}
