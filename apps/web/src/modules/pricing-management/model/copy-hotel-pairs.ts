import {
  independentPairRates,
  registeredCombinedHotelDefinitions,
  type HotelPairSourceV1,
  type PackageTourHotelPurchaseBatchV1,
} from '@nora/contracts';

export function copyHotelPairs(
  batch: PackageTourHotelPurchaseBatchV1,
  source: HotelPairSourceV1,
  existing: Set<string>,
  listed: Set<string>,
) {
  const rates = batch.registeredHotelRates!;
  const [first, second] = rates.independent!;
  const newKeys = new Set<string>();
  const selected: typeof rates.rates = [];
  let duplicate = 0,
    unmatched = 0,
    partial = 0,
    addedRates = 0;
  for (const {
    rooms: [a, b],
    kinds,
  } of source.pairs) {
    const left = first.filter(
      (o) => o.hotelId === a.hotelId && o.roomTypeId === a.roomTypeId,
    );
    const right = second.filter(
      (o) => o.hotelId === b.hotelId && o.roomTypeId === b.roomTypeId,
    );
    // Never choose a supplier or currency arbitrarily.
    if (left.length !== 1 || right.length !== 1) {
      unmatched++;
      continue;
    }
    const key = left[0]!.key + right[0]!.key;
    if (existing.has(key) || newKeys.has(key)) {
      duplicate++;
      continue;
    }
    const all = independentPairRates(left[0]!, right[0]!);
    const matched = all.filter(
      (r) =>
        r.kind &&
        kinds.includes(r.kind) &&
        (r.kind === 'SNG' || kinds.includes('DBL')),
    );
    if (!matched.length) {
      unmatched++;
      continue;
    }
    if (matched.length !== kinds.length) partial++;
    newKeys.add(key);
    if (!listed.has(key)) addedRates += all.length;
    selected.push(...matched);
  }
  return {
    keys: [...newKeys],
    duplicate,
    unmatched,
    partial,
    addedRates,
    definitions: registeredCombinedHotelDefinitions({
      ...batch,
      registeredHotelRates: { ...rates, rates: selected },
    }),
  };
}
