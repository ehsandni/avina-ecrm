import { quoteHotelOccupancy, packageRoomCode } from '@nora/contracts';
import { compositionPersonAmount } from '../../pricing-management/components/composition-person-prices';
import { describe, expect, it } from 'vitest';
import {
  buildManualRates,
  combinationsFromRates,
  combinationKey,
  defaultCombinations,
  retimeManualRates,
} from './manual-coefficients';
describe('manual hotel combinations', () => {
  const build = (base = '100') =>
    buildManualRates(
      defaultCombinations(),
      base,
      'EUR',
      '2026-10-01',
      '2026-11-01',
    );
  it('defaults child with bed to zero while extra bed remains blank', () => {
    expect(defaultCombinations().map((c) => c.label)).toEqual([
      'دو تخته',
      'یک تخته',
      'کودک با تخت',
      'تخت اضافه',
    ]);
    expect(build()?.map((r) => r.amount)).toEqual(['200.00', '150.00', '0.00']);
    expect(build()?.[0]?.manualPricing?.baseAmount).toBe('100');
    expect(build()?.[0]?.amountBasis).toBeUndefined();
    expect(defaultCombinations()[0]?.coefficient).toBe('2');
  });
  it('defaults a missing child row to zero on reopen and preserves an explicitly saved child factor', () => {
    const adultRates = buildManualRates(
      defaultCombinations().slice(0, 2),
      '100',
      'EUR',
      '2026-10-01',
      '2026-11-01',
    )!;
    const reopened = combinationsFromRates(adultRates);
    expect(reopened.find((c) => c.id === 'child-bed')?.coefficient).toBe('0');
    expect(reopened.find((c) => c.id === 'extra-bed')?.coefficient).toBe('');
    const rates = buildManualRates(
      defaultCombinations().map((c) =>
        c.id === 'child-bed' ? { ...c, coefficient: '0.6' } : c,
      ),
      '100',
      'EUR',
      '2026-10-01',
      '2026-11-01',
    )!;
    expect(
      combinationsFromRates(rates).find((c) => c.childAges.length)?.coefficient,
    ).toBe('0.6');
  });
  it('restores metadata and exact children, ignoring invalid legacy coefficients', () => {
    const combinations = defaultCombinations().map((c) => ({
      ...c,
      coefficient: '2.5',
    }));
    const rates = buildManualRates(
      combinations,
      '100',
      'EUR',
      '2026-10-01',
      '2026-11-01',
    )!;
    expect(combinationsFromRates(rates).map(combinationKey)).toEqual(
      combinations.map(combinationKey),
    );
    expect(combinationsFromRates([])).toEqual(defaultCombinations());
    expect(rates[2]?.childAges).toEqual([{ min: 6, maxExclusive: 12 }]);
    expect(
      buildManualRates(
        combinations,
        '200',
        'EUR',
        '2026-10-01',
        '2026-11-01',
      )![0]?.amount,
    ).toBe('500.00');
  });
  it('changes only the selected composition sale, preserves purchase and base reprices once', () => {
    const c = defaultCombinations()
      .slice(0, 2)
      .map((r) => ({ ...r, coefficient: '2' }));
    const adjustments = {
      [combinationKey(c[0]!)]: { kind: 'PERCENT' as const, value: '10' },
    };
    const rates = buildManualRates(
      c,
      '100',
      'EUR',
      '2026-10-01',
      '2026-11-01',
      adjustments,
    )!;
    expect(rates.map((r) => [r.amount, r.saleAmount])).toEqual([
      ['200.00', '220.00'],
      ['200.00', '200.00'],
    ]);
    expect(
      buildManualRates(
        c,
        '200',
        'EUR',
        '2026-10-01',
        '2026-11-01',
        adjustments,
      )![0]?.saleAmount,
    ).toBe('440.00');
  });
  it('rejects reversed ages, duplicate compositions, empty prices and invalid dates', () => {
    const c = defaultCombinations();
    expect(
      buildManualRates(
        [c[0]!, c[0]!],
        '100',
        'EUR',
        '2026-10-01',
        '2026-11-01',
      ),
    ).toBeNull();
    expect(
      buildManualRates(
        [{ ...c[0]!, childAges: [{ min: 14, maxExclusive: 14 }] }],
        '100',
        'EUR',
        '2026-10-01',
        '2026-11-01',
      ),
    ).toBeNull();
    expect(
      buildManualRates(
        [{ ...c[0]!, childAges: [{ min: 2, maxExclusive: 18 }] }],
        '100',
        'EUR',
        '2026-10-01',
        '2026-11-01',
      ),
    ).toBeNull();
    expect(
      buildManualRates(c, '', 'EUR', '2026-10-01', '2026-11-01'),
    ).toBeNull();
    expect(
      buildManualRates(c, '100', 'EUR', '2026-02-30', '2026-11-01'),
    ).toBeNull();
  });
  it('retimes only manual tariffs and never alters source imports', () => {
    const manual = build()![0]!;
    const imported = { ...manual };
    delete imported.manualPricing;
    delete imported.saleAmount;
    const rates = retimeManualRates(
      [manual, imported],
      '2026-11-01',
      '2026-12-01',
    );
    expect(rates[0]?.startsOn).toBe('2026-11-01');
    expect(rates[0]?.amount).toBe(manual.amount);
    expect(rates[1]).toBe(imported);
    expect(manual.startsOn).toBe('2026-10-01');
  });
});

it('does not reclassify historical manual room totals or coefficients on reopen', () => {
  const old = buildManualRates(
    defaultCombinations(),
    '100',
    'EUR',
    '2026-10-01',
    '2026-11-01',
  )!.map(({ amountBasis, ...r }) => {
    void amountBasis;
    return {
      ...r,
      amount: '200.00',
      saleAmount: '200.00',
      manualPricing: { ...r.manualPricing!, coefficient: '2' },
    };
  });
  const restored = buildManualRates(
    combinationsFromRates(old),
    '100',
    'EUR',
    '2026-10-01',
    '2026-11-01',
  )!;
  expect(restored).toEqual(old);
});

it('keeps the matrix importer double room representation from being multiplied a second time', () => {
  const rates = buildManualRates(
    [{ ...defaultCombinations()[0]!, coefficient: '1', perPersonDouble: true }],
    '100',
    'EUR',
    '2026-10-01',
    '2026-11-01',
  )!;
  expect(rates[0]!.amount).toBe('200.00');
  expect(rates[0]!.amountBasis).toBeUndefined();
  expect(rates[0]!.manualPricing!.perPersonDouble).toBe(true);
  expect(combinationsFromRates(rates)[0]!.perPersonDouble).toBe(true);
});

it('quotes coefficient combinations as whole room nights and divides double only in the package editor', () => {
  const combinations = defaultCombinations().map((c) =>
    c.id === 'extra-bed' ? { ...c, coefficient: '2.7' } : c,
  );
  combinations.push({
    id: 'family',
    label: 'Family',
    adults: 4,
    childAges: [],
    coefficient: '3.4',
  });
  const rates = buildManualRates(
    combinations,
    '50',
    'EUR',
    '2026-12-01',
    '2026-12-04',
  )!;
  const quote = (adults: number) =>
    quoteHotelOccupancy(rates, {
      adults,
      childAges: [],
      rooms: 1,
      checkIn: '2026-12-01',
      checkOut: '2026-12-04',
      currencyCode: 'EUR',
      board: '',
      priceBasis: 'PURCHASE',
    })!.amount;
  expect(rates.map((r) => r.amount)).toEqual([
    '100.00',
    '75.00',
    '0.00',
    '135.00',
    '170.00',
  ]);
  expect(quote(2)).toBe('300');
  expect(quote(3)).toBe('405');
  expect(quote(4)).toBe('510');
  const price = {
    roomCode: packageRoomCode({
      roomTypeId: 'room',
      adults: 2,
      childAges: [],
      board: '',
    }),
  };
  expect(
    compositionPersonAmount(
      { prices: [price] } as never,
      price as never,
      quote(2),
      'EUR',
      () => '0',
    ),
  ).toBe('150.00');
});
