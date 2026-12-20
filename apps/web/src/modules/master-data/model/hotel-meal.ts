import type { MasterDataRecord } from '@nora/contracts';

export function mealServiceLabel(code?: string, name?: string): string {
  return code?.startsWith('MEAL_SERVICE_') ? name || code : code || name || '';
}

export function defaultHotelMealLabel(hotel?: MasterDataRecord): string {
  const attributes = hotel?.attributes;
  if (!attributes) return '';
  const parts = (value: unknown) =>
    typeof value === 'string'
      ? value.split(',').map((part) => part.trim())
      : [];
  const ids = parts(attributes.mealServiceIds);
  const primary =
    typeof attributes.mealServiceId === 'string'
      ? ids.indexOf(attributes.mealServiceId)
      : -1;
  const codes = parts(attributes.mealServiceCodes);
  const names = parts(attributes.mealServiceNames);
  if (primary >= 0) return mealServiceLabel(codes[primary], names[primary]);
  if (ids.length > 1 || codes.length > 1 || names.length > 1) return '';
  return mealServiceLabel(codes[0], names[0]);
}
