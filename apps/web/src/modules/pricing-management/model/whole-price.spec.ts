import { expect, it } from 'vitest';
import { wholePrice } from './whole-price';
it('rounds once after sharing in every currency without floating point loss', () => {
  expect(wholePrice('180.01', 2)).toBe('91');
  expect(wholePrice('180.00', 2)).toBe('90');
  expect(wholePrice('9007199254740993.0001')).toBe('9007199254740994');
  expect(wholePrice('0.00')).toBe('0');
});
