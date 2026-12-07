import { quoteHotelOccupancy } from './hotel-occupancy';
import {
  calculateTourRoom,
  type TourRoomCurrencyAmount,
} from './tour-calculation';
import { buildHotelPackageTable } from './hotel-package-table';

export interface PackageRoomIdentity {
  roomTypeId: string;
  adults: number;
  childAges: { min: number; maxExclusive: number }[];
  board: string;
}

/** Use explicit tariff labels only; an age alone does not determine bed service. */
export function packageChildFare(
  identity: PackageRoomIdentity,
  rates: readonly {
    adults: number;
    childAges: readonly { min: number; maxExclusive: number }[];
    board: string;
    composition: string;
    startsOn: string;
    endsOnExclusive: string;
  }[],
  currency: string,
  checkIn: string,
  checkOut: string,
): TourRoomCurrencyAmount['childFare'] {
  const age = identity.childAges[0];
  if (
    identity.childAges.length !== 1 ||
    !age ||
    age.maxExclusive <= 2 ||
    age.min >= 12
  )
    return undefined;
  const kinds = new Set(
    rates
      .filter(
        (rate) =>
          (rate.adults === identity.adults || rate.adults === 0) &&
          rate.board === identity.board &&
          rate.startsOn < checkOut &&
          rate.endsOnExclusive > checkIn &&
          rate.childAges.length === 1 &&
          rate.childAges[0]!.min <= age.min &&
          rate.childAges[0]!.maxExclusive >= age.maxExclusive,
      )
      .map((rate) => {
        if (
          /CNB|CHD\s*NB|no\s*bed|without\s*bed|بدون\s*تخت/i.test(
            rate.composition,
          )
        )
          return currency === 'IRR'
            ? ('WITHOUT_BED_FLIGHT_INCLUDED' as const)
            : ('WITHOUT_BED' as const);
        if (/CWB|CHD\s*WB|with\s*bed|با\s*تخت/i.test(rate.composition))
          return 'WITH_BED' as const;
        return undefined;
      }),
  );
  return kinds.size === 1 ? [...kinds][0] : undefined;
}
export function packageRoomCode(value: PackageRoomIdentity): string {
  return JSON.stringify([
    2,
    value.roomTypeId,
    value.adults,
    [...value.childAges]
      .sort((a, b) => a.min - b.min || a.maxExclusive - b.maxExclusive)
      .map((a) => [a.min, a.maxExclusive]),
    value.board,
  ]);
}
export function packageRoomIdentity(code: string): PackageRoomIdentity | null {
  if (typeof code !== 'string' || code.length > 2000) return null;
  try {
    let v: unknown = JSON.parse(code);
    if (
      v &&
      !Array.isArray(v) &&
      typeof v === 'object' &&
      'combined' in v &&
      v.combined === 1 &&
      'identity' in v &&
      typeof v.identity === 'string'
    )
      v = JSON.parse(v.identity);
    if (
      !Array.isArray(v) ||
      v.length !== 5 ||
      v[0] !== 2 ||
      typeof v[1] !== 'string' ||
      !v[1] ||
      v[1].length > 160 ||
      !Number.isInteger(v[2]) ||
      v[2] < 1 ||
      v[2] > 20 ||
      !Array.isArray(v[3]) ||
      v[3].length > 20 ||
      typeof v[4] !== 'string' ||
      v[4].length > 120 ||
      v[3].some(
        (a: unknown) =>
          !Array.isArray(a) ||
          a.length !== 2 ||
          !Number.isInteger(a[0]) ||
          !Number.isInteger(a[1]) ||
          a[0] < 0 ||
          a[1] > 15 ||
          a[0] >= a[1],
      )
    )
      return null;
    return {
      roomTypeId: v[1],
      adults: v[2],
      childAges: v[3].map((a: number[]) => ({
        min: a[0]!,
        maxExclusive: a[1]!,
      })),
      board: v[4],
    };
  } catch {
    return null;
  }
}
export function packageRoomTitle(code: string): string {
  const room = packageRoomIdentity(code);
  if (!room)
    return (
      (
        {
          single: 'سینگل',
          double: 'دبل',
          doubleChild: 'دبل با کودک با تخت',
        } as Record<string, string>
      )[code] ?? code
    );
  return (
    `${room.adults} بزرگسال` +
    room.childAges
      .map((a) => ` + کودک ${a.min} تا کمتر از ${a.maxExclusive}`)
      .join('')
  );
}
/** Exact room totals, never a cheapest-room substitute. Every night and age boundary must match. */
export function buildHotelPackageCompositions(
  input: Parameters<typeof buildHotelPackageTable>[0],
) {
  if (!input.row.roomRates.some((room) => room.occupancyRates?.length))
    return buildHotelPackageTable(input);
  const currency = input.row.currencyCode ?? input.currencyCode;
  return input.row.roomRates.flatMap((room) => {
    const rates = room.occupancyRates ?? [];
    const identities = new Map<string, PackageRoomIdentity>();
    for (const rate of rates) {
      if (
        rate.currencyCode !== currency ||
        rate.startsOn >= input.checkOut ||
        rate.endsOnExclusive <= input.checkIn
      )
        continue;
      const identity = {
        roomTypeId: room.roomTypeId,
        adults: rate.adults,
        childAges: [...rate.childAges],
        board: rate.board,
      };
      let variants = [identity];
      if (input.calculation.infantFlight) {
        let bands: (typeof identity.childAges)[] = [[]];
        for (const band of identity.childAges) {
          const boundaries = [
            band.min,
            ...[2, 12].filter(
              (age) => age > band.min && age < band.maxExclusive,
            ),
            band.maxExclusive,
          ];
          const options = boundaries.slice(0, -1).map((min, index) => ({
            min,
            maxExclusive: boundaries[index + 1]!,
          }));
          if (bands.length * options.length > 4096)
            throw Error('Too many age combinations');
          bands = bands.flatMap((prefix) =>
            options.map((option) => [...prefix, option]),
          );
        }
        variants = bands.map((childAges) => ({ ...identity, childAges }));
      }
      for (const variant of variants)
        identities.set(packageRoomCode(variant), variant);
    }
    return [...identities].flatMap(([roomCode, identity]) => {
      const quote = (ages: number[]) =>
        quoteHotelOccupancy(rates, {
          adults: identity.adults,
          childAges: ages,
          rooms: 1,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          currencyCode: currency,
          board: identity.board,
          priceBasis: 'PURCHASE',
        });
      // Enumerate all tariff boundaries inside the advertised bands, including overlaps.
      let ages: number[][] = [[]];
      for (const band of identity.childAges) {
        const boundaries = [
          ...new Set([
            band.min,
            ...rates
              .flatMap((r) =>
                r.childAges.flatMap((a) => [a.min, a.maxExclusive]),
              )
              .filter((a) => a > band.min && a < band.maxExclusive),
          ]),
        ];
        if (ages.length * boundaries.length > 4096) return [];
        ages = ages.flatMap((prefix) => boundaries.map((a) => [...prefix, a]));
      }
      const quotes = ages.map(quote);
      if (
        !quotes[0] ||
        quotes.some((q) => !q || q.amount !== quotes[0]!.amount)
      )
        return [];
      const calculated = calculateTourRoom({
        ...input.calculation,
        basePerNight: quotes[0].amount,
        factor: '1',
        nights: 1,
        hotelCurrency: currency,
        adults:
          identity.adults +
          (input.calculation.infantFlight
            ? identity.childAges.filter((band) => band.min >= 12).length
            : 0),
        children: identity.childAges.filter(
          (band) =>
            !input.calculation.infantFlight ||
            (band.min >= 2 && band.maxExclusive <= 12),
        ).length,
        infants: input.calculation.infantFlight
          ? identity.childAges.filter((band) => band.maxExclusive <= 2).length
          : 0,
      });
      return [
        {
          ...calculated,
          hotelRateId: input.row.id,
          roomCode,
          roomTypeName: room.roomTypeName,
          board: identity.board,
          currencyCode: currency,
        },
      ];
    });
  });
}

/** Hotel sale rows and footer prices are independent in the composition editor.
 * Keep the generic package calculator unchanged for historical/legacy consumers.
 */
export function buildHotelOnlyPackageCompositions(
  input: Parameters<typeof buildHotelPackageCompositions>[0],
) {
  const zero = {
    amount: '0',
    currencyCode: input.row.currencyCode ?? input.currencyCode,
  };
  return buildHotelPackageCompositions({
    ...input,
    calculation: {
      ...input.calculation,
      adultFlight: zero,
      childFlight: zero,
      infantFlight: undefined,
      businessUplift: zero,
      businessCabin: false,
      commissionPercent: '0',
      commissionMode: 'percent',
      commissionAmount: zero,
      extraSaleFields: [],
      flightCosts: [],
    },
  }).map((price) => {
    const identity = packageRoomIdentity(price.roomCode);
    const childFare = identity
      ? packageChildFare(
          identity,
          input.row.roomRates.find(
            (room) => room.roomTypeId === identity.roomTypeId,
          )?.occupancyRates ?? [],
          input.row.currencyCode ?? input.currencyCode,
          input.checkIn,
          input.checkOut,
        )
      : undefined;
    return {
      ...price,
      currencyAmounts: price.currencyAmounts.map((part) => ({
        ...part,
        priceBasis: 'HOTEL_ONLY' as const,
        ...(childFare ? { childFare } : {}),
      })),
    };
  });
}
