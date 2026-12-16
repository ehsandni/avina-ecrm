import {
  packageRoomCode,
  packageRoomIdentity,
  publishedSaleTotals,
  type PackagePublishedSaleV1,
  type PackageTourPriceFieldV1,
} from '@nora/contracts';
import { subtractPassengerAmounts } from './passenger-rates';

type Sale = PackagePublishedSaleV1;
type Identity = NonNullable<ReturnType<typeof packageRoomIdentity>>;

function withIdentity(sale: Sale, identity: Identity): Sale {
  const code = JSON.parse(sale.roomCode);
  const suffixIndex = identity.board.indexOf(' · ');
  const suffix = suffixIndex < 0 ? '' : identity.board.slice(suffixIndex);
  return {
    ...sale,
    roomCode: JSON.stringify({ ...code, identity: packageRoomCode(identity) }),
    stays: sale.stays!.map((stay) => ({
      ...stay,
      roomCode: packageRoomCode({
        ...identity,
        roomTypeId: stay.roomTypeId,
        board:
          packageRoomIdentity(stay.roomCode)!.board.split(' · ')[0] + suffix,
      }),
    })),
  };
}

/** Expand frozen combined hotel fares with at most one companion of each class. */
export function combinedSaleCompanions(
  rows: readonly Sale[],
  fields: readonly PackageTourPriceFieldV1[],
): Sale[] {
  const double = rows.find((row) => {
    const room = packageRoomIdentity(row.roomCode);
    return row.stays?.length && room?.adults === 2 && !room.childAges.length;
  });
  if (!double) return [];
  const base = packageRoomIdentity(double.roomCode)!;
  const additions: Sale[] = [];
  const existing = new Set(
    rows.map((row) => packageRoomCode(packageRoomIdentity(row.roomCode)!)),
  );
  const add = (sale: Sale) => {
    const key = packageRoomCode(packageRoomIdentity(sale.roomCode)!);
    if (existing.has(key)) return;
    existing.add(key);
    additions.push(sale);
  };
  const withoutBed = (room: Identity) => room.board.includes('کودک بدون تخت');
  for (const [kind, label, min, maxExclusive] of [
    ['childNoBed', 'کودک بدون تخت', 2, 12],
    ['infantFlight', 'نوزاد', 0, 2],
  ] as const) {
    const present = rows.some((row) => {
      const room = packageRoomIdentity(row.roomCode)!;
      return (
        room.adults === 2 &&
        room.childAges.length === 1 &&
        (kind === 'infantFlight'
          ? room.childAges[0]!.maxExclusive <= 2
          : withoutBed(room))
      );
    });
    const field = fields.find((field) => field.kind === kind);
    if (
      present ||
      !field?.amount ||
      (kind === 'infantFlight' && !/[1-9]/.test(field.amount))
    )
      continue;
    add({
      ...withIdentity(double, {
        ...base,
        board: base.board + ' · ' + label,
        childAges: [{ min, maxExclusive }],
      }),
      prices: publishedSaleTotals([double, { prices: [field] }]),
    });
  }
  const singles = [...rows, ...additions].filter((row) => {
    const room = packageRoomIdentity(row.roomCode)!;
    return room.adults === 2 && room.childAges.length === 1;
  });
  for (const companion of singles) {
    const identity = packageRoomIdentity(companion.roomCode)!;
    const band = identity.childAges[0]!;
    if (band.maxExclusive <= 2 || !withoutBed(identity)) continue;
    const supplement = subtractPassengerAmounts(
      companion.prices,
      double.prices,
    );
    if (!supplement) continue;
    for (const room of rows) {
      const shape = packageRoomIdentity(room.roomCode)!;
      if (
        shape.adults < 2 ||
        shape.childAges.length > 1 ||
        withoutBed(shape) ||
        shape.childAges.some((age) => age.maxExclusive <= 2)
      )
        continue;
      add({
        ...withIdentity(room, {
          ...shape,
          board:
            base.board +
            ' · ' +
            (shape.childAges.length
              ? 'کودک با تخت + کودک بدون تخت'
              : 'کودک بدون تخت'),
          childAges: [...shape.childAges, band],
        }),
        prices: publishedSaleTotals([room, { prices: supplement }]),
      });
    }
  }
  for (const infant of singles) {
    const band = packageRoomIdentity(infant.roomCode)!.childAges[0]!;
    if (band.maxExclusive > 2) continue;
    const supplement = subtractPassengerAmounts(infant.prices, double.prices);
    if (!supplement) continue;
    for (const room of [...rows, ...additions]) {
      const shape = packageRoomIdentity(room.roomCode)!;
      if (
        shape.adults < 2 ||
        (shape.adults === 2 && !shape.childAges.length) ||
        shape.childAges.some((age) => age.maxExclusive <= 2)
      )
        continue;
      add({
        ...withIdentity(room, {
          ...shape,
          childAges: [...shape.childAges, band],
        }),
        prices: publishedSaleTotals([room, { prices: supplement }]),
      });
    }
  }
  return additions;
}
