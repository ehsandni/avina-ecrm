import {
  calculateManualHotelPrices,
  hotelChildBed,
  packageAdultRoomTitle,
  type HotelOccupancyRateV1,
  type HotelSaleAdjustmentV1,
} from '@nora/contracts';

export type Combination = {
  id: string;
  label: string;
  adults: number;
  childAges: { min: number; maxExclusive: number }[];
  coefficient: string;
  amountBasis?: 'PERSON_NIGHT';
  perPersonDouble?: true;
};
export const defaultCombinations = (): Combination[] => [
  {
    id: 'double',
    label: 'دو تخته',
    adults: 2,
    childAges: [],
    coefficient: '1',
    amountBasis: 'PERSON_NIGHT',
  },
  {
    id: 'single',
    label: 'یک تخته',
    adults: 1,
    childAges: [],
    coefficient: '1.5',
    amountBasis: 'PERSON_NIGHT',
  },
  {
    id: 'child-bed',
    label: 'کودک با تخت',
    adults: 0,
    childAges: [{ min: 6, maxExclusive: 12 }],
    coefficient: '0',
    amountBasis: 'PERSON_NIGHT',
  },
  {
    id: 'extra-bed',
    label: 'تخت اضافه',
    adults: 3,
    childAges: [],
    coefficient: '',
    amountBasis: 'PERSON_NIGHT',
  },
];

export function combinationName(combination: Combination): string {
  if (!combination.childAges.length) {
    const title = packageAdultRoomTitle(combination.adults);
    if (title) return title;
  }
  if (combination.label) return combination.label;
  if (combination.adults === 0 && combination.childAges.length === 1)
    return 'کودک با تخت';
  return `${combination.adults} AD + ${combination.childAges.length} CHD`;
}

export const combinationKey = (
  row: Pick<HotelOccupancyRateV1, 'adults' | 'childAges'> & {
    label?: string;
    composition?: string;
  },
) =>
  JSON.stringify([
    row.adults,
    row.adults === 0
      ? (hotelChildBed(row.label ?? row.composition ?? '') ?? 'WITH_BED')
      : null,
    row.childAges
      .map((a) => [a.min, a.maxExclusive])
      .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!),
  ]);
export function combinationsFromRates(rates: readonly HotelOccupancyRateV1[]) {
  const manual = rates.filter((rate) => rate.manualPricing);
  if (!manual.length) return defaultCombinations();
  const restored = manual.map((rate, index) => ({
    id: `saved-${index}`,
    label: rate.composition,
    adults: rate.adults,
    childAges: rate.childAges.map((a) => ({ ...a })),
    coefficient: rate.manualPricing!.coefficient,
    ...(rate.amountBasis === 'PERSON_NIGHT'
      ? { amountBasis: rate.amountBasis }
      : {}),
    ...(rate.manualPricing!.perPersonDouble
      ? { perPersonDouble: true as const }
      : {}),
  }));
  return [
    ...restored,
    ...defaultCombinations()
      .filter(
        (c) => !restored.some((r) => combinationKey(r) === combinationKey(c)),
      )
      .map(({ amountBasis, ...c }) => ({
        ...c,
        coefficient: c.id === 'child-bed' ? c.coefficient : '',
        ...(manual.every((r) => r.amountBasis) && amountBasis
          ? { amountBasis }
          : {}),
      })),
  ];
}
export function buildManualRates(
  combinations: readonly Combination[],
  base: string,
  currency: string,
  startsOn: string,
  endsOnExclusive: string,
  adjustments: Readonly<Record<string, HotelSaleAdjustmentV1>> = {},
) {
  const validDate = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  const selected = combinations.filter((c) => c.coefficient !== '');
  if (
    !base ||
    !selected.length ||
    !validDate(startsOn) ||
    !validDate(endsOnExclusive) ||
    startsOn >= endsOnExclusive ||
    new Set(selected.map(combinationKey)).size !== selected.length
  )
    return null;
  const result: HotelOccupancyRateV1[] = [];
  for (const combination of selected) {
    if (
      !Number.isInteger(combination.adults) ||
      combination.adults < 0 ||
      (combination.adults === 0 && combination.childAges.length !== 1) ||
      combination.adults > 20 ||
      combination.childAges.length > 10 ||
      combination.childAges.some(
        (a) =>
          !Number.isInteger(a.min) ||
          !Number.isInteger(a.maxExclusive) ||
          a.min < 0 ||
          a.maxExclusive > 15 ||
          a.min >= a.maxExclusive,
      )
    )
      return null;
    if (
      combination.perPersonDouble &&
      (combination.adults !== 2 ||
        combination.childAges.length !== 0 ||
        Number(combination.coefficient) !== 1)
    )
      return null;
    const adjustment = adjustments[combinationKey(combination)] ?? {
      kind: 'AMOUNT',
      value: '0',
    };
    const calculated = calculateManualHotelPrices(
      base,
      combination.coefficient,
      currency,
      adjustment,
      combination.perPersonDouble,
    );
    if (!calculated) return null;
    result.push({
      adults: combination.adults,
      childAges: combination.childAges.map((a) => ({ ...a })),
      composition: combinationName(combination),
      board: '',
      startsOn,
      endsOnExclusive,
      currencyCode: currency,
      ...(combination.amountBasis && !combination.perPersonDouble
        ? { amountBasis: combination.amountBasis }
        : {}),
      amount: calculated.purchase,
      saleAmount: calculated.sale,
      manualPricing: {
        baseAmount: base,
        coefficient: combination.coefficient,
        adjustment,
        ...(combination.perPersonDouble
          ? { perPersonDouble: true as const }
          : {}),
      },
    });
  }
  return result;
}

export function retimeManualRates(
  rates: readonly HotelOccupancyRateV1[],
  startsOn: string,
  endsOnExclusive: string,
) {
  return rates.map((rate) =>
    rate.manualPricing || rate.amountBasis === 'PERSON_STAY'
      ? { ...rate, startsOn, endsOnExclusive }
      : rate,
  );
}
