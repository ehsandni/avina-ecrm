import { moneyDecimal, moneyUnits } from '../sales/pricing';
import { hotelAgeOn } from './hotel-occupancy';
import { salesBookedAgeCategory } from '../sales/passenger-age';
import type { SalesContractCreateRequest, SalesMoney } from '../sales';
import type { PackagePublishedSaleV1 } from './index';
import { packageRoomIdentity } from './room-compositions';

type Fare = readonly SalesMoney[];
type Sale = PackagePublishedSaleV1;
const amount = (fare: Fare, code: string) =>
  moneyUnits(fare.find((price) => price.currencyCode === code)?.amount ?? '0');
const codes = (...fares: Fare[]) =>
  [
    ...new Set(
      fares.flatMap((fare) => fare.map((price) => price.currencyCode)),
    ),
  ].sort();
const fareKey = (fare: Fare) =>
  codes(fare)
    .map((code) => `${code}:${amount(fare, code)}`)
    .join('/');

const board = (value: string) =>
  value.replace(
    /(?:^| · )(?:کودک با تخت|کودک بدون تخت|نوزاد)(?: \+ (?:کودک با تخت|کودک بدون تخت|نوزاد))*$/,
    '',
  );

function roomGroup(sale: Sale) {
  const identity = packageRoomIdentity(sale.roomCode);
  if (!identity) return null;
  return JSON.stringify([
    sale.publicationId,
    sale.hotelId,
    sale.checkIn,
    sale.checkOut,
    identity.roomTypeId,
    board(identity.board),
    sale.stays?.map((stay) => [
      stay.hotelId,
      stay.roomTypeId,
      stay.checkIn,
      stay.checkOut,
    ]),
  ]);
}

function difference(total: Fare, base: Fare): SalesMoney[] | undefined {
  const values = codes(total, base).map((currencyCode) => ({
    currencyCode,
    units: amount(total, currencyCode) - amount(base, currencyCode),
  }));
  if (values.some(({ units }) => units < 0n)) return undefined;
  return values.map(({ currencyCode, units }) => ({
    currencyCode,
    amount: moneyDecimal(units),
  }));
}

function splitAdults(fare: Fare, count: number): SalesMoney[][] {
  const size = BigInt(count);
  return Array.from({ length: count }, (_, index) =>
    fare.map(({ currencyCode, amount: value }) => {
      const step = currencyCode === 'IRR' ? 10000n : 100n;
      const units = moneyUnits(value) / step;
      const share = units / size + (BigInt(index) < units % size ? 1n : 0n);
      return { currencyCode, amount: moneyDecimal(share * step) };
    }),
  );
}

function roomFares(
  sale: Sale,
  catalog: readonly Sale[],
  childAges: readonly number[],
) {
  const identity = packageRoomIdentity(sale.roomCode);
  if (!identity || !identity.adults) return;
  if (!childAges.length && identity.adults <= 2)
    return splitAdults(sale.prices, identity.adults);
  const group = roomGroup(sale);
  const matching = catalog.filter(
    (candidate) => roomGroup(candidate) === group,
  );
  const adultCount =
    identity.adults === 3 && !childAges.length ? 2 : identity.adults;
  if (adultCount > 2) return;
  const adultRates = matching.filter((candidate) => {
    const room = packageRoomIdentity(candidate.roomCode);
    return room?.adults === adultCount && !room.childAges.length;
  });
  if (new Set(adultRates.map((rate) => fareKey(rate.prices))).size !== 1)
    return;
  const adultTotal = adultRates[0]!.prices;
  const supplement = difference(sale.prices, adultTotal);
  if (!supplement) return;
  const adults = splitAdults(adultTotal, adultCount);
  if (childAges.length < 2) return [...adults, supplement];

  // An age-specific rate must be backed by a published composition. When
  // two valid rate vectors could explain the same total, leave it unresolved.
  const children = childAges.map((age) => {
    const rates = new Map<string, Fare>();
    for (const candidate of matching) {
      const room = packageRoomIdentity(candidate.roomCode);
      const band = room?.childAges[0];
      if (
        room?.adults !== adultCount ||
        room.childAges.length !== 1 ||
        !band ||
        age < band.min ||
        age >= band.maxExclusive
      )
        continue;
      const rate = difference(candidate.prices, adultTotal);
      if (rate && difference(supplement, rate)) rates.set(fareKey(rate), rate);
    }
    return [...rates.values()];
  });
  const result = children.map((rates) =>
    rates.length === 1 ? rates[0]! : undefined,
  );
  if (result.some((rate) => !rate)) return adults;
  const verified = result as Fare[];
  if (
    codes(supplement, ...verified).some(
      (code) =>
        verified.reduce((total, rate) => total + amount(rate, code), 0n) !==
        amount(supplement, code),
    )
  )
    return adults;
  return [...adults, ...verified];
}

// Room entries may use a representative age. Only substitute a slot when
// the passenger belongs to the same booked band and published tariff.
function tariffAges(
  people: SalesContractCreateRequest['passengers'],
  hotel: NonNullable<SalesContractCreateRequest['hotelSelection']>,
  selected: readonly Sale[],
) {
  const slots = hotel.rooms!.flatMap((room, i) => {
    const bands =
      packageRoomIdentity(selected[i]?.roomCode ?? '')?.childAges ?? [];
    return [...Array<number>(room.adults).fill(15), ...room.childAges].map(
      (age) => ({ age, bands }),
    );
  });
  if (slots.length !== people.length) return null;
  const result: number[] = [];
  const order = people
    .map((person, i) => ({ person, i }))
    .sort(
      (a, b) =>
        Number(!!b.person.birthDate) - Number(!!a.person.birthDate) ||
        Number(!!b.person.childAgeBand) - Number(!!a.person.childAgeBand),
    );
  for (const { person, i } of order) {
    const category = salesBookedAgeCategory(person, hotel.checkInDate);
    if (!category) return null;
    const actual = person.birthDate
      ? hotelAgeOn(person.birthDate, hotel.checkInDate)
      : null;
    const band =
      person.childAgeBand ??
      (actual == null ? null : actual < 6 ? 'AGE_2_6' : 'AGE_6_12');
    const exact =
      actual == null
        ? -1
        : slots.findIndex((s) => s.age === Math.min(actual, 15));
    const index =
      exact >= 0
        ? exact
        : slots.findIndex(({ age, bands }) => {
            if (category === 'ADT')
              return age === 15 || (actual == null && age >= 12);
            if (
              category === 'INF'
                ? age >= 2
                : age < 2 ||
                  age >= 12 ||
                  (band && age < 6 !== (band === 'AGE_2_6'))
            )
              return false;
            return (
              actual == null ||
              bands.some(
                (b) =>
                  age >= b.min &&
                  age < b.maxExclusive &&
                  actual >= b.min &&
                  actual < b.maxExclusive,
              )
            );
          });
    if (index < 0) return null;
    result[i] = slots.splice(index, 1)[0]!.age;
  }
  return result;
}

export function contractPassengerFares(
  input: SalesContractCreateRequest,
  selected: readonly Sale[],
  catalog: readonly Sale[],
): Record<string, Fare> {
  const hotel = input.hotelSelection;
  if (!hotel?.rooms) return {};
  const people = input.passengers.filter((person) =>
    person.serviceClientKeys.includes(hotel.serviceClientKey),
  );
  const ages = tariffAges(people, hotel, selected);
  if (!ages) return {};
  const guests = people.map((person, i) => ({ person, age: ages[i]! }));
  const rooms = hotel.rooms.map((room) => ({
    room,
    children: [] as typeof guests,
  }));
  for (const entry of rooms) {
    for (const age of entry.room.childAges) {
      const index = guests.findIndex((guest) => guest.age === age);
      if (index < 0) return {};
      entry.children.push(guests.splice(index, 1)[0]!);
    }
  }
  const prices: Record<string, Fare> = {};
  rooms.forEach(({ room, children }, index) => {
    const people = [...guests.splice(0, room.adults), ...children];
    const sale = selected[index];
    const fares = sale && roomFares(sale, catalog, room.childAges);
    fares?.forEach((fare, i) => {
      prices[people[i]!.person.customerId] = fare;
    });
  });
  return prices;
}
