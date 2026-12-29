import {
  childSaleFromDouble,
  childTariffBaseBoard,
  packageRoomIdentity,
  type PackageRoomSaleOverrideV1,
} from '@nora/contracts';
import type { PackageSaleRow } from './package-room-sales';

type Price = PackageSaleRow['prices'][number];
type Cell = PackageRoomSaleOverrideV1;
const key = (c: Cell) =>
  JSON.stringify([c.hotelRateId, c.roomCode, c.currencyCode]);
const precision = (currency: string) => (currency === 'IRR' ? 0 : 2);
function units(amount: string, currency: string) {
  const p = precision(currency);
  if (!/^\d{1,20}(?:\.\d{1,2})?$/.test(amount))
    throw Error('قیمت فروش معتبر نیست.');
  const [whole, fraction = ''] = amount.split('.');
  if (fraction.slice(p).replace(/0/g, ''))
    throw Error('دقت مبلغ با ارز سازگار نیست.');
  return (
    BigInt(whole!) * 10n ** BigInt(p) +
    BigInt(fraction.padEnd(p, '0').slice(0, p) || '0')
  );
}
function money(amount: bigint, currency: string) {
  if (amount < 0n) throw Error('قیمت فروش منفی مجاز نیست.');
  const p = precision(currency),
    scale = 10n ** BigInt(p);
  return (
    String(amount / scale) +
    (p ? '.' + String(amount % scale).padStart(p, '0') : '')
  );
}
export const compositionStoredSale = (cell: Cell, overrides: readonly Cell[]) =>
  overrides.find((item) => key(item) === key(cell))?.amount ?? cell.amount;

function doublePrice(row: PackageSaleRow, price: Price) {
  const room = packageRoomIdentity(price.roomCode);
  const matches = row.prices.filter((candidate) => {
    const identity = packageRoomIdentity(candidate.roomCode);
    return room
      ? identity?.adults === 2 &&
          !identity.childAges.length &&
          identity.roomTypeId === room.roomTypeId &&
          identity.board === childTariffBaseBoard(room.board)
      : candidate.roomCode === 'double';
  });
  if (matches.length !== 1) throw Error('قیمت دبل متناظر موجود نیست.');
  return matches[0]!;
}
function referenceCell(
  row: PackageSaleRow,
  price: Price,
  currency: string,
): Cell {
  const double = doublePrice(row, price);
  const part = double.currencyAmounts.find((p) => p.currencyCode === currency);
  if (!part) throw Error('قیمت دبل متناظر موجود نیست.');
  return {
    hotelRateId: row.id,
    roomCode: double.roomCode,
    currencyCode: currency,
    amount: part.sale,
  };
}
const dependent = (price: Price) => {
  const room = packageRoomIdentity(price.roomCode);
  return (
    !!room &&
    ((room.adults === 3 && !room.childAges.length) ||
      (room.adults === 2 && room.childAges.length === 1))
  );
};

/** Display one adult, or the extra/child passenger's supplement, for the full stay.
 * Persisted room totals remain compatible with existing publication snapshots.
 */
export function compositionPersonAmount(
  row: PackageSaleRow,
  price: Price,
  amount: string,
  currency: string,
  reference: (price: Price) => string,
) {
  const room = packageRoomIdentity(price.roomCode);
  if (dependent(price))
    return money(
      units(amount, currency) -
        units(reference(doublePrice(row, price)), currency),
      currency,
    );
  if (room && !room.childAges.length && room.adults > 1) {
    const count = BigInt(room.adults);
    return money((units(amount, currency) + count / 2n) / count, currency);
  }
  return amount;
}

export function compositionPersonSale(
  row: PackageSaleRow,
  price: Price,
  cell: Cell,
  overrides: readonly Cell[],
) {
  return compositionPersonAmount(
    row,
    price,
    compositionStoredSale(cell, overrides),
    cell.currencyCode,
    (double) =>
      compositionStoredSale(
        referenceCell(row, double, cell.currencyCode),
        overrides,
      ),
  );
}

/** Calculate against this hotel's same room/board/currency, never another hotel's rate. */
export function compositionChildShare(
  row: PackageSaleRow,
  price: Price,
  currency: string,
  share: string,
  overrides: readonly Cell[],
) {
  const cell = referenceCell(row, price, currency);
  const double = compositionStoredSale(cell, overrides);
  const total = packageRoomIdentity(cell.roomCode)
    ? double
    : money(units(double, currency) * 2n, currency);
  return childSaleFromDouble(total, currency, share, '0', '0');
}

/** Convert every changed passenger amount back together, then preserve supplements
 * in dependent compositions if their adult double base changed in this operation.
 */
export function updateCompositionPersonSales(
  rows: readonly PackageSaleRow[],
  overrides: readonly Cell[],
  changes: readonly Cell[],
) {
  const map = new Map(overrides.map((cell) => [key(cell), cell]));
  const changesByKey = new Map(changes.map((cell) => [key(cell), cell]));
  const resolve = (cell: Cell) => {
    const row = rows.find((r) => r.id === cell.hotelRateId);
    const price = row?.prices.find((p) => p.roomCode === cell.roomCode);
    if (!row || !price) throw Error('قیمت فروش معتبر نیست.');
    return { row, price };
  };
  for (const cell of changes) {
    const { price } = resolve(cell);
    if (dependent(price)) continue;
    const room = packageRoomIdentity(price.roomCode);
    const count = room && !room.childAges.length ? Math.max(1, room.adults) : 1;
    map.set(key(cell), {
      ...cell,
      amount: money(
        units(cell.amount, cell.currencyCode) * BigInt(count),
        cell.currencyCode,
      ),
    });
  }
  for (const row of rows)
    for (const price of row.prices) {
      if (!dependent(price)) continue;
      for (const part of price.currencyAmounts) {
        const cell = {
          hotelRateId: row.id,
          roomCode: price.roomCode,
          currencyCode: part.currencyCode,
          amount: part.sale,
        };
        const change = changesByKey.get(key(cell));
        // An unrelated incomplete composition must not block other rows.
        let base: Cell;
        try {
          base = referenceCell(row, price, part.currencyCode);
        } catch (error) {
          if (change) throw error;
          else continue;
        }
        if (!change && !changesByKey.has(key(base))) continue;
        const supplement =
          change?.amount ?? compositionPersonSale(row, price, cell, overrides);
        const baseAmount =
          map.get(key(base))?.amount ?? compositionStoredSale(base, overrides);
        map.set(key(cell), {
          ...cell,
          ...(!change ? map.get(key(cell)) : {}),
          ...(change?.rebasePolicy
            ? { rebasePolicy: change.rebasePolicy }
            : {}),
          ...(change?.rebaseMode ? { rebaseMode: change.rebaseMode } : {}),
          amount: money(
            units(supplement, part.currencyCode) +
              units(baseAmount, part.currencyCode),
            part.currencyCode,
          ),
        });
      }
    }
  return [...map.values()];
}

export function purchaseDifference(
  row: PackageSaleRow,
  previous: PackageSaleRow,
  price: Price,
  before: Price,
) {
  const currency = price.currencyCode;
  const amount = (source: PackageSaleRow, item: Price) =>
    compositionPersonAmount(
      source,
      item,
      item.hotelPurchase,
      currency,
      (double) => double.hotelPurchase,
    );
  let currentAmount: string;
  let previousAmount: string;
  try {
    currentAmount = amount(row, price);
    previousAmount = amount(previous, before);
  } catch {
    // A missing reference double makes the supplement incomparable.
    return null;
  }
  const difference =
    units(currentAmount, currency) - units(previousAmount, currency);
  if (!difference) return null;
  return {
    increase: difference > 0n,
    amount: money(difference > 0n ? difference : -difference, currency).replace(
      /\.00$/,
      '',
    ),
  };
}

/** Retain the operation, rather than inferring a percentage from its result. */
export function relativeSalePolicy(
  cell: Cell,
  overrides: readonly Cell[],
  baseline: string,
  current: string,
  mode: 'PERCENT' | 'AMOUNT' | 'SET',
  value: string,
  direction: 'increase' | 'decrease',
): Cell['rebasePolicy'] {
  const previous = overrides.find((item) => key(item) === key(cell));
  if (mode === 'SET' || previous?.rebaseMode === 'fixed') return undefined;
  const policy = previous?.rebasePolicy ?? {
    initial: current,
    baseline,
    steps: [],
  };
  return { ...policy, steps: [...policy.steps, { mode, value, direction }] };
}
