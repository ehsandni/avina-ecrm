import { describe, it, expect } from 'vitest';
import {
  applyPackageRoomSales,
  changePackageSale,
  childSaleFromDouble,
  validatePackageRoomSales,
} from './room-sale-overrides';
describe('package room sale changes', () => {
  it('adjusts the current sale repeatedly with exact rounding', () => {
    expect(changePackageSale('200', 'EUR', 'PERCENT', '10', 'increase')).toBe(
      '220.00',
    );
    expect(changePackageSale('220', 'EUR', 'PERCENT', '10', 'increase')).toBe(
      '242.00',
    );
    expect(changePackageSale('242', 'EUR', 'AMOUNT', '5', 'decrease')).toBe(
      '237.00',
    );
    expect(changePackageSale('237', 'EUR', 'SET', '0', 'increase')).toBe(
      '0.00',
    );
    expect(() =>
      changePackageSale('10', 'EUR', 'AMOUNT', '11', 'decrease'),
    ).toThrow();
    expect(() =>
      changePackageSale('10', 'IRR', 'SET', '1.25', 'increase'),
    ).toThrow();
  });
  it('changes only the selected room/currency and recomputes profit and commission without changing purchase', () => {
    const price = {
      hotelRateId: 'r',
      roomCode: 'double',
      hotelPurchase: '200',
      hotelSale: '200',
      currencyAmounts: [
        {
          currencyCode: 'EUR',
          purchase: '100',
          sale: '150',
          commission: '15',
          profit: '35',
        },
        {
          currencyCode: 'IRR',
          purchase: null,
          sale: '500',
          commission: '50',
          profit: null,
        },
      ],
    };
    const result = applyPackageRoomSales(
      price,
      [
        {
          hotelRateId: 'r',
          roomCode: 'double',
          currencyCode: 'EUR',
          amount: '180',
        },
      ],
      'percent',
      '10',
    );
    expect(result.currencyAmounts[0]).toEqual({
      currencyCode: 'EUR',
      purchase: '100',
      sale: '180.00',
      commission: '18.00',
      profit: '62.00',
    });
    expect(result.currencyAmounts[1]).toEqual(price.currencyAmounts[1]);
    expect(result.hotelPurchase).toBe('200');
    expect(price.currencyAmounts[0]?.sale).toBe('150');
    expect(
      applyPackageRoomSales(
        { ...price, roomCode: 'single' },
        [
          {
            hotelRateId: 'r',
            roomCode: 'double',
            currencyCode: 'EUR',
            amount: '180',
          },
        ],
        'percent',
        '10',
      ),
    ).toEqual({ ...price, roomCode: 'single' });
  });
  it('rejects duplicate keys, invalid precision, unfinished text and unknown composition', () => {
    const item = {
      hotelRateId: 'r',
      roomCode: 'double',
      currencyCode: 'EUR',
      amount: '12.5',
    };
    expect(validatePackageRoomSales([item])[0]?.amount).toBe('12.50');
    expect(() => validatePackageRoomSales([item, item])).toThrow();
    for (const amount of ['', '-2', 'NaN', '12.', '1.123'])
      expect(() => validatePackageRoomSales([{ ...item, amount }])).toThrow();
    expect(() =>
      validatePackageRoomSales([{ ...item, roomCode: 'unknown' }]),
    ).toThrow();
  });
});

it('prices a child from one adult share then adds the uplift and fixed amount exactly', () => {
  expect(childSaleFromDouble('2160', 'EUR', '30', '0', '0')).toBe('324.00');
  expect(childSaleFromDouble('2160', 'EUR', '30', '40', '10')).toBe('463.60');
  expect(childSaleFromDouble('2160', 'EUR', '100', '40', '10')).toBe('1522.00');
  expect(childSaleFromDouble('0', 'EUR', '30', '40', '10')).toBe('10.00');
  expect(childSaleFromDouble('101', 'IRR', '30', '40', '10')).toBe('31');
  expect(() => childSaleFromDouble('2160', 'EUR', '', '0', '0')).toThrow();
  expect(() => childSaleFromDouble('2160', 'EUR', '101', '0', '0')).toThrow();
  expect(() => childSaleFromDouble('2160', 'IRR', '30', '0', '0.5')).toThrow();
});

it('retains explicit fixed and relative sale policies for later purchase-rate imports', () => {
  for (const rebaseMode of ['fixed', 'delta'] as const) {
    expect(
      validatePackageRoomSales([
        {
          hotelRateId: 'hotel',
          roomCode: 'double',
          currencyCode: 'EUR',
          amount: '170',
          rebaseMode,
        },
      ])[0],
    ).toMatchObject({ amount: '170.00', rebaseMode });
  }
});

it('round trips ordered relative rules and rejects malformed or oversized policies', () => {
  const sale = {
    hotelRateId: 'h',
    roomCode: 'double',
    currencyCode: 'EUR',
    amount: '213',
    rebasePolicy: {
      initial: '200',
      baseline: '200',
      steps: [
        { mode: 'PERCENT', value: '10', direction: 'increase' },
        { mode: 'AMOUNT', value: '7', direction: 'decrease' },
      ],
    },
  };
  expect(validatePackageRoomSales([sale])[0]?.rebasePolicy).toEqual(
    sale.rebasePolicy,
  );
  for (const rebasePolicy of [
    null,
    { ...sale.rebasePolicy, steps: [] },
    { ...sale.rebasePolicy, steps: Array(65).fill(sale.rebasePolicy.steps[0]) },
    {
      ...sale.rebasePolicy,
      steps: [{ mode: 'PERCENT', value: '101', direction: 'increase' }],
    },
  ])
    expect(() =>
      validatePackageRoomSales([{ ...sale, rebasePolicy }]),
    ).toThrow();
});
