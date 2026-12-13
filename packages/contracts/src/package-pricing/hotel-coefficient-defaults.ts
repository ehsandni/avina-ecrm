/** Reservations defaults contain no prices, currencies, dates or pack identity. */
export type HotelCoefficientCombinationV1 = {
  label: string;
  adults: number;
  childAges: { min: number; maxExclusive: number }[];
  coefficient: string;
  amountBasis?: 'PERSON_NIGHT';
  perPersonDouble?: true;
};

export type HotelCoefficientDefaultV1 = {
  roomTypeId: string;
  version: number;
  combinations: HotelCoefficientCombinationV1[];
};
