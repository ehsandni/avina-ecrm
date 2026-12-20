import { expect, it } from 'vitest';
import type { MasterDataRecord } from '@nora/contracts';
import { defaultHotelMealLabel } from './hotel-meal';

it('reads the actual primary meal even when linked services are in a different order', () => {
  const hotel = {
    attributes: {
      mealServiceId: 'primary',
      mealServiceIds: 'other,primary',
      mealServiceCodes: 'HB,BB',
      mealServiceNames: 'Half board,Breakfast',
    },
  } as unknown as MasterDataRecord;
  expect(defaultHotelMealLabel(hotel)).toBe('BB');
});
it('does not guess a meal when several options have no primary', () => {
  expect(
    defaultHotelMealLabel({
      attributes: { mealServiceCodes: 'BB,HB' },
    } as unknown as MasterDataRecord),
  ).toBe('');
});
