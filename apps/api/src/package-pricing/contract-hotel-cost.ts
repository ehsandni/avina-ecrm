import { saleCombinations, selectionFromCode } from './city-stay-publication';
import {
  childTariffBaseBoard,
  packageRoomCode,
  packageRoomIdentity,
  type SalesContractDetail,
  type SalesMoney,
} from '@nora/contracts';

type RoomRef = { publicationId: string; roomCode: string };
type Publication = {
  draft: { tourDepartureId: string };
  hotelCombinations: unknown;
  roomPrices: readonly {
    hotelRate: { hotelId: string };
    roomCode: string;
    hotelPurchase: { toString(): string };
    currencyCode: string;
  }[];
};

export function contractRoomQuote(contract: SalesContractDetail) {
  const hotel = contract.hotelSelection;
  const raw = contract.servicesDetail.find(
    (s) => s.metadata?.packagePublishedSale,
  )?.metadata?.packagePublishedSale;
  const departure = contract.servicesDetail.find(
    (s) => s.metadata?.tourDepartureId,
  )?.metadata?.tourDepartureId;
  if (
    !hotel?.rooms?.length ||
    typeof raw !== 'string' ||
    typeof departure !== 'string'
  )
    return null;
  try {
    const quote = JSON.parse(raw) as {
      tourDepartureId: string;
      items: RoomRef[];
    };
    if (
      quote?.tourDepartureId !== departure ||
      !Array.isArray(quote.items) ||
      quote.items.length !== hotel.rooms.length ||
      !quote.items.every(
        (item, i) =>
          typeof item?.publicationId === 'string' &&
          /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
            item.publicationId,
          ) &&
          packageRoomIdentity(item.roomCode)?.roomTypeId ===
            hotel.rooms?.[i]?.roomTypeId,
      )
    )
      return null;
    return {
      tourDepartureId: departure,
      items: quote.items,
      hotelIds: [
        hotel.hotelId,
        ...(hotel.additionalStays ?? []).map((stay) => stay.hotelId),
      ],
    };
  } catch {
    return null;
  }
}

// Published amounts are whole-room, whole-stay purchases. No extra nights, seats or sale markups.
function roomPurchase(
  publication: Publication,
  code: string,
  hotelIds: string[],
): SalesMoney[] | null {
  const identity = packageRoomIdentity(code);
  if (!identity) return null;
  if (publication.hotelCombinations) {
    const combinations = saleCombinations(
      publication.hotelCombinations,
      '',
      selectionFromCode({ publicationId: '', roomCode: code }),
    ).filter(
      (q) =>
        Array.isArray(q?.stays) &&
        q.stays.length === hotelIds.length &&
        q.stays.every((stay, i) => stay.hotelId === hotelIds[i]),
    );
    const exact = combinations.find((q) => q.roomCode === code);
    if (exact) return exact.purchase;
    // A published child-only supplement is sold with the corresponding double.
    const child = combinations.find((q) => {
      const part = packageRoomIdentity(q.roomCode);
      return (
        part?.adults === 0 &&
        JSON.stringify({
          ...JSON.parse(q.roomCode),
          identity: packageRoomCode({ ...part, adults: 2 }),
        }) === code
      );
    });
    const base =
      child?.definition.hotelGroupId &&
      combinations.find(
        (q) =>
          q.kind === 'DBL' &&
          q.definition.hotelGroupId === child.definition.hotelGroupId,
      );
    return base && child ? [...base.purchase, ...child.purchase] : null;
  }
  if (hotelIds.length !== 1) return null;
  const rooms = publication.roomPrices.filter(
    (r) => r.hotelRate.hotelId === hotelIds[0],
  );
  const money = (row: (typeof rooms)[number]) => ({
    currencyCode: row.currencyCode,
    amount: row.hotelPurchase.toString(),
  });
  const exact = rooms.filter((r) => r.roomCode === code);
  if (exact.length) return exact.length === 1 ? [money(exact[0]!)] : null;
  // The sale catalog splits hotel age bands at airline age limits and adds child
  // supplements to the double. Match the original tariff, never a cheaper room.
  const matches = (
    adults: number,
    board: string,
    bands: typeof identity.childAges,
  ) =>
    rooms.filter((row) => {
      const room = packageRoomIdentity(row.roomCode);
      return (
        room &&
        room.roomTypeId === identity.roomTypeId &&
        room.adults === adults &&
        room.board === board &&
        room.childAges.length === bands.length &&
        room.childAges.every(
          (age, i) =>
            age.min <= bands[i]!.min &&
            age.maxExclusive >= bands[i]!.maxExclusive,
        )
      );
    });
  const whole = matches(identity.adults, identity.board, identity.childAges);
  if (whole.length === 1) return [money(whole[0]!)];
  if (whole.length || identity.adults !== 2 || !identity.childAges.length)
    return null;
  const board = childTariffBaseBoard(
    identity.board.replace(/ · (?:نوزاد|کودک با تخت \+ کودک بدون تخت)$/, ''),
  );
  const base = matches(2, board, []);
  if (base.length !== 1) return null;
  const result = [money(base[0]!)];
  for (const band of identity.childAges) {
    const extras = matches(0, identity.board, [band]);
    if (extras.length !== 1) return null;
    result.push(money(extras[0]!));
  }
  return result;
}

export function publishedHotelCosts(
  quote: NonNullable<ReturnType<typeof contractRoomQuote>>,
  publications: ReadonlyMap<string, Publication>,
) {
  const costs: SalesMoney[] = [];
  for (const item of quote.items) {
    const publication = publications.get(item.publicationId);
    if (
      !publication ||
      publication.draft.tourDepartureId !== quote.tourDepartureId
    )
      return null;
    const purchase = roomPurchase(publication, item.roomCode, quote.hotelIds);
    if (
      !purchase?.length ||
      purchase.some(
        (p) =>
          !p ||
          !/^[A-Z]{3}$/.test(p.currencyCode) ||
          !/^\d+(?:\.\d{1,4})?$/.test(p.amount),
      )
    )
      return null;
    costs.push(...purchase);
  }
  return costs;
}
