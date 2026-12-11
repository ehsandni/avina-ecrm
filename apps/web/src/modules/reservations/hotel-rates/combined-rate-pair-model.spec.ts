import { expect, it } from 'vitest';
import type { CombinedHotelRatePackV1 } from '@nora/contracts';
import { copyCombinedRatePairs } from './combined-rate-pair-model';

it('copies pairings without copying old prices, deduplicates pairs, and allows reusing one hotel', () => {
  const pair = {
    firstHotelId: 'hotel-a',
    secondHotelId: 'hotel-b',
    total: '750',
  };
  const pack = {
    pairs: [
      pair,
      { ...pair, secondHotelId: 'hotel-c', total: '845' },
      { ...pair, secondHotelId: 'inactive', total: '920' },
    ],
  } as CombinedHotelRatePackV1;
  expect(
    copyCombinedRatePairs(
      pack,
      [pair],
      new Set(['hotel-a']),
      new Set(['hotel-b', 'hotel-c']),
    ),
  ).toEqual({
    added: [{ firstHotelId: 'hotel-a', secondHotelId: 'hotel-c', total: '' }],
    duplicates: 1,
    unavailable: 1,
  });
});
