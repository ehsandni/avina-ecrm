import {
  buildHotelOnlyPackageCompositions,
  changePackageSale,
  childSaleFromDouble,
  packageRoomIdentity,
  childTariffBaseBoard,
  buildHotelPackageTable,
  hotelRateInEur,
  packageHotelStay,
  type PackageTourCostGridV1,
  type PackageTourHotelPurchaseBatchV1,
  type PackageTourDraftV1,
} from '@nora/contracts';

type Batch = PackageTourHotelPurchaseBatchV1;
const key = (id: string, room: string, currency: string) =>
  JSON.stringify([id, room, currency]);
function scaled(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'));
}
function decimal(value: bigint, currency: string) {
  if (value < 0n)
    throw Error('قیمت فروش جدید منفی می‌شود؛ تعدیل قبلی باید بررسی شود.');
  if (currency === 'IRR' && value % 100n)
    throw Error('دقت قیمت ریالی معتبر نیست.');
  return currency === 'IRR'
    ? String(value / 100n)
    : String(value / 100n) + '.' + String(value % 100n).padStart(2, '0');
}
/** Carry sales policy across purchase versions, retaining immutable old publications. */
export function rebaseHotelDraft(
  draft: PackageTourDraftV1,
  previous: Batch,
  next: Batch,
  grid: PackageTourCostGridV1,
  previousBatches: readonly Batch[] = [previous],
  successors: ReadonlyMap<string, string> = new Map(),
): PackageTourDraftV1 {
  const mapping = new Map<string, string>();
  const previousGrid = { ...grid, purchaseBatches: previousBatches };
  for (const old of previous.rows) {
    const oldSource =
      previousBatches.find((b) => b.id === old.batchId) ?? previous;
    const matches = next.rows.filter((row) => {
      if (row.id === old.id) return true;
      if (row.hotelId !== old.hotelId || row.brokerId !== old.brokerId)
        return false;
      const successor = successors.get(oldSource.id);
      if (successor) return row.batchId === successor;
      const source =
        grid.purchaseBatches.find((b) => b.id === row.batchId) ?? next;
      return (
        source.checkIn === oldSource.checkIn &&
        source.checkOut === oldSource.checkOut
      );
    });
    if (matches.length > 1)
      throw Error('تطبیق نسخهٔ قبلی با نرخ جدید یکتا نیست.');
    if (matches[0]) mapping.set(old.id, matches[0].id);
  }
  const defaults = (batch: Batch) =>
    new Map(
      batch.rows.flatMap((row) => {
        const oldId =
          batch === previous
            ? row.id
            : [...mapping].find(([, id]) => id === row.id)?.[0];
        const adjustment = draft.adjustments.find(
          (a) => a.hotelRateId === oldId,
        ) ?? {
          direction: 'increase' as const,
          mode: 'percent' as const,
          value: '0',
        };
        const zero = {
          amount: '0',
          currencyCode: row.currencyCode ?? batch.currencyCode,
        };
        return (
          draft.selectedRoomKeys
            ? buildHotelOnlyPackageCompositions
            : buildHotelPackageTable
        )({
          row: hotelRateInEur(row, batch.currencyCode, draft.usdPerEur),
          ...packageHotelStay(
            batch === previous ? previousGrid : grid,
            row.batchId || batch.id,
          ),
          currencyCode: batch.currencyCode,
          calculation: {
            adjustment,
            adultFlight: zero,
            childFlight: zero,
            businessUplift: zero,
            businessCabin: false,
            commissionPercent: '0',
          },
        }).flatMap((price) =>
          price.currencyAmounts.map(
            (part) =>
              [
                key(row.id, price.roomCode, part.currencyCode),
                part.sale,
              ] as const,
          ),
        );
      }),
    );
  const before = defaults(previous),
    after = defaults(next);
  const allSales = draft.roomSaleOverrides ?? [];
  const resolved = new Map<string, string>();
  const reference = (sale: (typeof allSales)[number]) => {
    const identity = packageRoomIdentity(sale.roomCode);
    if (
      !identity ||
      !(
        (identity.adults === 3 && !identity.childAges.length) ||
        (identity.adults === 2 && identity.childAges.length === 1)
      )
    )
      return undefined;
    const codes = [...before.keys()]
      .map((k) => JSON.parse(k) as string[])
      .filter(([id, code, currency]) => {
        const room = packageRoomIdentity(code!);
        return (
          id === sale.hotelRateId &&
          currency === sale.currencyCode &&
          room?.adults === 2 &&
          !room.childAges.length &&
          room.roomTypeId === identity.roomTypeId &&
          room.board === childTariffBaseBoard(identity.board)
        );
      });
    if (codes.length !== 1) throw Error('Matching double price is unavailable');
    return codes[0]![1]!;
  };
  const person = (
    sale: (typeof allSales)[number],
    total: string,
    base: string | undefined,
  ) => {
    if (base !== undefined) return scaled(total) - scaled(base);
    const room = packageRoomIdentity(sale.roomCode);
    const count = BigInt(
      room && !room.childAges.length ? Math.max(1, room.adults) : 1,
    );
    const unit = sale.currencyCode === 'IRR' ? 100n : 1n;
    return ((scaled(total) + (count * unit) / 2n) / (count * unit)) * unit;
  };
  const resolve = (sale: (typeof allSales)[number]): string => {
    const cacheKey = key(sale.hotelRateId, sale.roomCode, sale.currencyCode);
    if (resolved.has(cacheKey)) return resolved.get(cacheKey)!;
    if (sale.rebaseMode === 'fixed') return sale.amount;
    const id = mapping.get(sale.hotelRateId)!;
    const oldBase = before.get(cacheKey)!;
    const newBase = after.get(key(id, sale.roomCode, sale.currencyCode))!;
    const ref = reference(sale);
    if (!sale.rebasePolicy && !ref) {
      const value = decimal(
        scaled(newBase) + scaled(sale.amount) - scaled(oldBase),
        sale.currencyCode,
      );
      resolved.set(cacheKey, value);
      return value;
    }

    const oldDouble = ref
      ? before.get(key(sale.hotelRateId, ref, sale.currencyCode))
      : undefined;
    const newDouble = ref
      ? after.get(key(id, ref, sale.currencyCode))
      : undefined;
    const refSale = ref
      ? allSales.find(
          (s) =>
            s.hotelRateId === sale.hotelRateId &&
            s.roomCode === ref &&
            s.currencyCode === sale.currencyCode,
        )
      : undefined;
    let amount: string;
    if (sale.rebasePolicy) {
      const policy = sale.rebasePolicy;
      amount = decimal(
        person(sale, newBase, newDouble) +
          scaled(policy.initial) -
          scaled(policy.baseline),
        sale.currencyCode,
      );
      if (policy.doubleSharePercent !== undefined) {
        if (!ref) throw Error('Child share requires a matching double');
        amount = childSaleFromDouble(
          refSale ? resolve(refSale) : newDouble!,
          sale.currencyCode,
          policy.doubleSharePercent,
          '0',
          '0',
        );
      }
      for (const step of policy.steps)
        amount = changePackageSale(
          amount,
          sale.currencyCode,
          step.mode,
          step.value,
          step.direction,
        );
    } else
      amount = decimal(
        person(sale, newBase, newDouble) +
          person(sale, sale.amount, refSale?.amount ?? oldDouble) -
          person(sale, oldBase, oldDouble),
        sale.currencyCode,
      );
    const identity = packageRoomIdentity(sale.roomCode);
    const total = ref
      ? scaled(amount) + scaled(refSale ? resolve(refSale) : newDouble!)
      : scaled(amount) *
        BigInt(
          identity && !identity.childAges.length
            ? Math.max(1, identity.adults)
            : 1,
        );
    const value = decimal(total, sale.currencyCode);
    resolved.set(cacheKey, value);
    return value;
  };
  const sales = (draft.roomSaleOverrides ?? []).flatMap((sale) => {
    const id = mapping.get(sale.hotelRateId);
    if (!id) return [];
    const oldBase = before.get(
      key(sale.hotelRateId, sale.roomCode, sale.currencyCode),
    );
    const newBase = after.get(key(id, sale.roomCode, sale.currencyCode));
    if (oldBase === undefined || newBase === undefined) {
      const roomPrefix = JSON.stringify([id, sale.roomCode]).slice(0, -1) + ',';
      if (
        newBase === undefined &&
        [...after.keys()].some((k) => k.startsWith(roomPrefix))
      ) {
        throw Error(
          'ارز خرید این اتاق تغییر کرده است؛ برای حفظ تعدیل، نرخ تبدیل ارز را بررسی کنید.',
        );
      }
      return [];
    }
    return [
      {
        ...sale,
        hotelRateId: id,
        amount: resolve(sale),
      },
    ];
  });
  const selectedRoomKeys = draft.selectedRoomKeys?.flatMap((value) => {
    const [id, room] = JSON.parse(value) as [string, string];
    const nextId = mapping.get(id);
    return nextId &&
      [...after.keys()].some((k) =>
        k.startsWith(JSON.stringify([nextId, room]).slice(0, -1) + ','),
      )
      ? [JSON.stringify([nextId, room])]
      : [];
  });
  return {
    ...draft,
    id: '00000000-0000-4000-8000-000000000000',
    expectedVersion: 0,
    draftVersion: 0,
    batchId: next.id,
    roomSaleOverrides: sales,
    ...(selectedRoomKeys ? { selectedRoomKeys } : {}),
    ...(draft.selectedHotelRateIds
      ? {
          selectedHotelRateIds: draft.selectedHotelRateIds.flatMap((id) =>
            mapping.get(id) ? [mapping.get(id)!] : [],
          ),
        }
      : {}),
    adjustments: draft.adjustments.flatMap((a) =>
      mapping.get(a.hotelRateId)
        ? [{ ...a, hotelRateId: mapping.get(a.hotelRateId)! }]
        : [],
    ),
    hotelEvent: draft.hotelEvent
      ? {
          ...draft.hotelEvent,
          hotelRateIds: draft.hotelEvent.hotelRateIds.flatMap((id) =>
            mapping.get(id) ? [mapping.get(id)!] : [],
          ),
        }
      : null,
  };
}
