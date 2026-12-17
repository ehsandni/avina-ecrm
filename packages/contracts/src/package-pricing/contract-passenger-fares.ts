import { moneyDecimal, moneyUnits } from '../sales/pricing';
import { salesHotelGuestAges } from '../sales/passenger-age';
import type { SalesContractCreateRequest, SalesMoney } from '../sales';
import type { PackagePublishedSaleV1 } from './index';
import { childTariffBaseBoard, packageRoomIdentity } from './room-compositions';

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
  childTariffBaseBoard(value).replace(
    / · (?:کودک با تخت|کودک بدون تخت|نوزاد)$/,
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
  const ages = salesHotelGuestAges(
    people,
    hotel.checkInDate,
    hotel.rooms.flatMap((room) => [
      ...Array<number>(room.adults).fill(15),
      ...room.childAges,
    ]),
  );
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
