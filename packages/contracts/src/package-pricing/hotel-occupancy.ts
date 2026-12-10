import type { HotelOccupancyRateV1, HotelRoomRateV1 } from './index';

const dateStamp = (value: string): number => {
  const stamp = Date.parse(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(stamp) &&
    new Date(stamp).toISOString().slice(0, 10) === value
    ? stamp
    : NaN;
};

export function hotelMaximumCombinations(
  rates: readonly Pick<HotelOccupancyRateV1, 'adults' | 'childAges'>[],
): string {
  const pairs = [
    ...new Map(
      rates.map((r) => [
        `${r.adults}:${r.childAges.length}`,
        { a: r.adults, c: r.childAges.length },
      ]),
    ).values(),
  ];
  return pairs
    .filter(
      (p) =>
        !pairs.some(
          (q) => q.a >= p.a && q.c >= p.c && (q.a > p.a || q.c > p.c),
        ),
    )
    .sort((a, b) => b.a - a.a || b.c - a.c)
    .map((p) => `${p.a} AD + ${p.c} CHD`)
    .join(' / ');
}

export function hotelChildrenFit(
  ages: readonly number[],
  ranges: HotelOccupancyRateV1['childAges'],
): boolean {
  if (ages.length !== ranges.length) return false;
  if (ages.some((age) => !Number.isFinite(age) || age < 0)) return false;
  const ordered = [...ages].sort((a, b) => b - a);
  function match(index: number, used: Set<number>): boolean {
    if (index === ordered.length) return true;
    return ranges.some((range, slot) => {
      if (
        used.has(slot) ||
        ordered[index]! < range.min ||
        ordered[index]! >= range.maxExclusive
      )
        return false;
      used.add(slot);
      const result = match(index + 1, used);
      used.delete(slot);
      return result;
    });
  }
  return match(0, new Set());
}

const units = (amount: string) => {
  const [whole = '0', fraction = ''] = amount.split('.');
  return BigInt(whole) * 1000000000000n + BigInt(fraction.padEnd(12, '0'));
};
const decimal = (amount: bigint) => {
  // Preserve source nightly decimals; round the final financial total once.
  amount = (amount + 50000000n) / 100000000n;
  const fraction = (amount % 10000n)
    .toString()
    .padStart(4, '0')
    .replace(/0+$/, '');
  return `${amount / 10000n}${fraction ? `.${fraction}` : ''}`;
};

/** Exact room allocation, every stay night covered; never combines independent maxima. */
export function quoteHotelOccupancy(
  rates: readonly HotelOccupancyRateV1[],
  input: {
    adults: number;
    childAges: readonly number[];
    rooms: number;
    /** Price a standalone one-child tariff in the package editor. */
    childSupplement?: boolean;
    /** Optional exact adult occupancy for each booked room. */
    roomAdults?: readonly number[];
    checkIn: string;
    checkOut: string;
    currencyCode?: string;
    board?: string;
    priceBasis?: 'PURCHASE' | 'SALE';
  },
): { amount: string; currencyCode: string } | null {
  const start = dateStamp(input.checkIn),
    end = dateStamp(input.checkOut);
  const nights = (end - start) / 86400000;
  if (
    !Number.isInteger(nights) ||
    nights < 1 ||
    nights > 366 ||
    !Number.isInteger(input.rooms) ||
    input.rooms < 1 ||
    input.rooms > 20 ||
    !Number.isInteger(input.adults) ||
    (input.adults < 1 &&
      !(
        input.childSupplement &&
        input.adults === 0 &&
        input.rooms === 1 &&
        input.childAges.length === 1
      )) ||
    input.adults + input.childAges.length > 30 ||
    input.childAges.some((age) => !Number.isFinite(age) || age < 0 || age >= 18)
  )
    return null;
  if (
    input.roomAdults &&
    (input.roomAdults.length !== input.rooms ||
      input.roomAdults.some((a) => !Number.isInteger(a) || a < 1) ||
      input.roomAdults.reduce((a, b) => a + b, 0) !== input.adults)
  )
    return null;
  const currencies = [...new Set(rates.map((row) => row.currencyCode))];
  const currency =
    input.currencyCode ?? (currencies.length === 1 ? currencies[0] : undefined);
  if (!currency) return null;
  const activeRates = rates.filter(
    (row) =>
      row.currencyCode === currency &&
      (!row.exactStay ||
        (row.startsOn === input.checkIn &&
          row.endsOnExclusive === input.checkOut)) &&
      row.startsOn < input.checkOut &&
      row.endsOnExclusive > input.checkIn,
  );
  const boards = [...new Set(activeRates.map((row) => row.board))];
  const board = input.board ?? (boards.length === 1 ? boards[0] : undefined);
  if (board === undefined) return null;
  const options = activeRates.filter(
    (row) =>
      row.board === board &&
      /^\d{1,12}(?:\.\d{1,12})?$/.test(
        input.priceBasis === 'SALE'
          ? (row.saleAmount ?? row.amount)
          : row.amount,
      ),
  );
  const stayTotal = options.some((rate) => rate.amountBasis === 'PERSON_STAY');
  if (
    stayTotal &&
    options.some(
      (rate) =>
        rate.amountBasis !== 'PERSON_STAY' ||
        rate.startsOn !== input.checkIn ||
        rate.endsOnExclusive !== input.checkOut,
    )
  )
    return null;
  const chargePeriods = stayTotal ? 1 : nights;
  const day = (stamp: number) => new Date(stamp).toISOString().slice(0, 10);
  // Normalize only explicitly per-person tariffs to the whole-room quote.
  // Historical tariffs and imported room totals keep their original meaning.
  const rawValue = (row: HotelOccupancyRateV1) =>
    units(
      input.priceBasis === 'SALE' ? (row.saleAmount ?? row.amount) : row.amount,
    );
  const value = (row: HotelOccupancyRateV1, date: string): bigint | null => {
    if (!row.amountBasis) return rawValue(row);
    // The three-adult row is the advertised extra-bed fare for the third
    // traveler. Add it to the matching double; do not charge it three times.
    if (row.adults === 3 && !row.childAges.length) {
      const bases = options
        .filter(
          (base) =>
            base.adults === 2 &&
            !base.childAges.length &&
            base.startsOn <= date &&
            base.endsOnExclusive > date,
        )
        .map((base) => rawValue(base) * BigInt(base.amountBasis ? 2 : 1));
      if (!bases.length || new Set(bases.map(String)).size !== 1) return null;
      return bases[0]! + rawValue(row);
    }
    return rawValue(row) * BigInt(row.adults + row.childAges.length);
  };
  const values = (
    rows: readonly HotelOccupancyRateV1[],
    date: string,
  ): bigint[] | null => {
    const result = rows.map((row) => value(row, date));
    return result.some((amount) => amount === null)
      ? null
      : (result as bigint[]);
  };
  let budget = 25000;
  const cache = new Map<string, bigint | null>();
  function roomPrice(adults: number, ages: number[]): bigint | null {
    let total = 0n;
    for (let night = 0; night < chargePeriods; night++) {
      const date = day(start + night * 86400000);
      const prices = values(
        options.filter(
          (row) =>
            row.adults === adults &&
            row.startsOn <= date &&
            row.endsOnExclusive > date &&
            hotelChildrenFit(ages, row.childAges),
        ),
        date,
      );
      if (!prices) return null;
      if (!prices.length && adults > 0 && ages.length) {
        const nightly = options.filter(
          (row) => row.startsOn <= date && row.endsOnExclusive > date,
        );
        const bases = values(
          nightly.filter(
            (row) => row.adults === adults && row.childAges.length === 0,
          ),
          date,
        );
        if (!bases || !bases.length || new Set(bases.map(String)).size !== 1)
          return null;
        let combined = bases[0]!;
        for (const age of ages) {
          const child = values(
            nightly.filter(
              (row) =>
                row.adults === 0 &&
                row.childAges.length === 1 &&
                hotelChildrenFit([age], row.childAges),
            ),
            date,
          );
          if (!child || !child.length || new Set(child.map(String)).size !== 1)
            return null;
          combined += child[0]!;
        }
        prices.push(combined);
      }
      if (!prices.length) return null;
      if (new Set(prices.map(String)).size !== 1) return null;
      total += prices.reduce((a, b) => (a < b ? a : b));
    }
    return total;
  }
  function allocate(
    rooms: number,
    adults: number,
    ages: number[],
  ): bigint | null {
    if (--budget < 0) return null;
    if (rooms === 0) return adults === 0 && ages.length === 0 ? 0n : null;
    if (adults < rooms) return null;
    const key = JSON.stringify([rooms, adults, ages]);
    if (cache.has(key)) return cache.get(key)!;
    if (rooms === 1)
      return !input.roomAdults ||
        input.roomAdults[input.rooms - rooms] === adults
        ? roomPrice(adults, ages)
        : null;
    let best: bigint | null = null;
    const shapes = [
      ...new Set(options.map((row) => `${row.adults}:${row.childAges.length}`)),
    ];
    for (const shape of shapes) {
      const [a = 0, c = 0] = shape.split(':').map(Number);
      if (input.roomAdults && input.roomAdults[input.rooms - rooms] !== a)
        continue;
      if (a < 1 || a > adults - (rooms - 1) || c > ages.length) continue;
      function subsets(index: number, selected: number[]) {
        if (--budget < 0) return;
        if (selected.length === c) {
          const used = new Set(selected);
          const part = roomPrice(
            a,
            selected.map((i) => ages[i]!),
          );
          if (part === null) return;
          const rest = allocate(
            rooms - 1,
            adults - a,
            ages.filter((_, i) => !used.has(i)),
          );
          if (rest !== null && (best === null || part + rest < best))
            best = part + rest;
          return;
        }
        for (let i = index; i <= ages.length - (c - selected.length); i++)
          subsets(i + 1, [...selected, i]);
      }
      subsets(0, []);
    }
    cache.set(key, best);
    return best;
  }
  const total =
    input.childSupplement && input.adults === 0
      ? roomPrice(0, [...input.childAges])
      : allocate(
          input.rooms,
          input.adults,
          [...input.childAges].sort((a, b) => a - b),
        );
  return budget < 0 || total === null
    ? null
    : { amount: decimal(total), currencyCode: currency };
}

export function hotelAgeOn(
  birthDate: string,
  travelDate: string,
): number | null {
  const birth = dateStamp(birthDate.slice(0, 10)),
    travel = dateStamp(travelDate.slice(0, 10));
  if (!Number.isFinite(birth) || !Number.isFinite(travel) || birth > travel)
    return null;
  const b = new Date(birth),
    t = new Date(travel);
  let age = t.getUTCFullYear() - b.getUTCFullYear();
  if (
    t.getUTCMonth() < b.getUTCMonth() ||
    (t.getUTCMonth() === b.getUTCMonth() && t.getUTCDate() < b.getUTCDate())
  )
    age--;
  return age;
}

/** Preserve real rows: never combine independent adult/child maxima. */
export function hotelRoomCapacityCombinations(
  room: HotelRoomRateV1,
): readonly Pick<HotelOccupancyRateV1, 'adults' | 'childAges'>[] {
  if (room.capacityCombinations) return room.capacityCombinations;
  if (room.occupancyRates) return room.occupancyRates;
  const repeat = (count: number, min: number, maxExclusive: number) =>
    Array.from({ length: Math.max(0, count) }, () => ({ min, maxExclusive }));
  return [
    {
      adults: room.maxAdults,
      childAges: [
        ...repeat(room.maxChildren2To6 ?? room.maxChildren, 2, 6),
        ...repeat(room.maxChildren6To12 ?? 0, 6, 12),
        ...repeat(room.maxInfants ?? 0, 0, 2),
      ],
    },
  ];
}

export function hotelLargestCombinations(
  combinations: readonly Pick<HotelOccupancyRateV1, 'adults' | 'childAges'>[],
) {
  const unique = [
    ...new Map(
      combinations.map((row) => {
        const value = {
          adults: row.adults,
          childAges: [...row.childAges].sort(
            (a, b) => a.min - b.min || a.maxExclusive - b.maxExclusive,
          ),
        };
        return [JSON.stringify(value), value] as const;
      }),
    ).values(),
  ];
  const total = Math.max(
    0,
    ...unique.map((row) => row.adults + row.childAges.length),
  );
  return {
    total,
    combinations: unique
      .filter((row) => row.adults + row.childAges.length === total)
      .sort(
        (a, b) =>
          b.adults - a.adults ||
          JSON.stringify(a.childAges).localeCompare(
            JSON.stringify(b.childAges),
          ),
      ),
  };
}
