import {
  canViewRoute,
  denyPermission,
  MANUAL_ACCESS_VERSION,
  screenPermission,
} from '../index';
import { expect, it } from 'vitest';
import {
  increaseStandaloneHotelSaleAmount,
  standaloneHotelSaleAmount,
} from './hotel-registered-periods';
it('rounds markup in currency precision and preserves free child tariffs', () => {
  expect(increaseStandaloneHotelSaleAmount('50.00', '15', 'EUR')).toBe('57.50');
  expect(increaseStandaloneHotelSaleAmount('0', '15', 'EUR')).toBe('0.00');
  expect(increaseStandaloneHotelSaleAmount('101.00', '10', 'IRR')).toBe('111');
  expect(standaloneHotelSaleAmount('101.50', 'IRR')).toBeNull();
  expect(
    increaseStandaloneHotelSaleAmount('999999999999', '100', 'IRR'),
  ).toBeNull();
});

it('inherits access from existing package management profiles and respects explicit denial', () => {
  const permissions = [
    MANUAL_ACCESS_VERSION,
    'package_pricing.read',
    screenPermission('sales.pricing.management'),
  ];
  expect(canViewRoute(permissions, '/sales/pricing/hotels')).toBe(true);
  expect(
    canViewRoute(
      [...permissions, denyPermission('sales.pricing.hotels')],
      '/sales/pricing/hotels',
    ),
  ).toBe(false);
  expect(
    canViewRoute(
      [MANUAL_ACCESS_VERSION, 'package_pricing.read'],
      '/sales/pricing/hotels',
    ),
  ).toBe(false);
});
