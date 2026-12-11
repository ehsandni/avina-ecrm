import type {
  CombinedHotelRatePackV1,
  CombinedHotelRatePairV1,
} from '@nora/contracts';

export function combinedRatePairKey(pair: CombinedHotelRatePairV1) {
  return JSON.stringify([pair.firstHotelId, pair.secondHotelId]);
}

export function copyCombinedRatePairs(
  source: CombinedHotelRatePackV1,
  current: readonly CombinedHotelRatePairV1[],
  availableFirst: ReadonlySet<string>,
  availableSecond: ReadonlySet<string>,
) {
  const keys = new Set(current.map(combinedRatePairKey));
  const added: CombinedHotelRatePairV1[] = [];
  let unavailable = 0;
  let duplicates = 0;
  for (const pair of source.pairs) {
    if (
      !availableFirst.has(pair.firstHotelId) ||
      !availableSecond.has(pair.secondHotelId)
    ) {
      unavailable++;
      continue;
    }
    const key = combinedRatePairKey(pair);
    if (keys.has(key)) {
      duplicates++;
      continue;
    }
    keys.add(key);
    added.push({
      firstHotelId: pair.firstHotelId,
      secondHotelId: pair.secondHotelId,
      total: '',
    });
  }
  return { added, unavailable, duplicates };
}
