'use client';
import {
  packageRoomIdentity,
  moneyUnits,
  moneyDecimal,
  type PackagePublishedSaleV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { formatSalesMoney } from '@/components/ui/money-input';
import { currencySymbol } from '@/lib/currency-symbol';

export const fareKinds = [
  'double',
  'single',
  'extra',
  'childBed',
  'childNoBed',
  'infant',
] as const;
export type FareKind = (typeof fareKinds)[number];
const labels: Record<FareKind, string> = {
  double: 'دو تخته',
  single: 'یک تخته',
  extra: 'تخت اضافه',
  childBed: 'کودک با تخت',
  childNoBed: 'کودک بدون تخت',
  infant: 'نوزاد',
};
export function roomFareCounts(row?: PackagePublishedSaleV1) {
  const counts = {
    double: 0,
    single: 0,
    extra: 0,
    childBed: 0,
    childNoBed: 0,
    infant: 0,
  };
  const room = row && packageRoomIdentity(row.roomCode);
  if (!room) return counts;
  if (room.adults === 1) counts.single = 1;
  else {
    counts.double = 2;
    counts.extra = room.adults - 2;
  }
  const description = row!.roomTypeName + room.board;
  let noBedSlots = description.includes('بدون تخت')
    ? description.includes('کودک با تخت')
      ? 1
      : room.childAges.length
    : 0;
  for (const age of room.childAges)
    counts[
      age.maxExclusive <= 2
        ? 'infant'
        : noBedSlots-- > 0
          ? 'childNoBed'
          : 'childBed'
    ]++;
  return counts;
}
export const roomFareFamily = (row: PackagePublishedSaleV1) => {
  const room = packageRoomIdentity(row.roomCode);
  return JSON.stringify([
    row.publicationId,
    row.hotelId,
    row.checkIn,
    row.checkOut,
    room?.roomTypeId,
    room?.board.split(' · ')[0],
    row.stays?.map((s) => [s.hotelId, s.roomTypeId, s.checkIn, s.checkOut]),
  ]);
};
export function roomFareCandidates(
  rates: readonly PackagePublishedSaleV1[],
  current: PackagePublishedSaleV1 | undefined,
  kind: FareKind,
  value: number,
) {
  const next = roomFareCounts(current);
  if (value < 0 || value > (kind === 'double' ? 2 : 1)) return [];
  if (kind === 'single' && value) {
    if (next.extra || next.childBed || next.childNoBed || next.infant)
      return [];
    next.double = 0;
  }
  if (kind === 'double' && value) next.single = 0;
  next[kind] = value;
  if (
    (next.extra || next.childBed || next.childNoBed || next.infant) &&
    next.double !== 2
  )
    return [];
  const found = rates.filter(
    (row) =>
      (!current || roomFareFamily(row) === roomFareFamily(current)) &&
      fareKinds.every((k) => roomFareCounts(row)[k] === next[k]),
  );
  // Never silently choose between different published age bands or tariffs.
  return found;
}
export function roomFareTransition(
  rates: readonly PackagePublishedSaleV1[],
  current: PackagePublishedSaleV1 | undefined,
  kind: FareKind,
  value: number,
) {
  const found = roomFareCandidates(rates, current, kind, value);
  return found.length === 1 ? found[0] : undefined;
}
export function PublishedRoomFares({
  rates,
  current,
  onPick,
}: {
  rates: readonly PackagePublishedSaleV1[];
  current?: PackagePublishedSaleV1 | undefined;
  onPick: (rate: PackagePublishedSaleV1) => void;
}) {
  const families = [
    ...new Map(rates.map((row) => [roomFareFamily(row), row])).values(),
  ];
  const family = current
    ? roomFareFamily(current)
    : families[0] && roomFareFamily(families[0]);
  const options = rates.filter((row) => roomFareFamily(row) === family);
  const counts = roomFareCounts(current);
  return (
    <div className="grid gap-3">
      <label>
        نوع اتاق
        <NativeSearchSelect
          aria-label="نوع اتاق"
          value={family ?? ''}
          onChange={(event) => {
            const candidates = rates.filter(
              (row) => roomFareFamily(row) === event.target.value,
            );
            const picked =
              roomFareTransition(candidates, undefined, 'double', 2) ??
              roomFareTransition(candidates, undefined, 'single', 1);
            if (picked) onPick(picked);
          }}
        >
          {families.map((row) => (
            <option key={roomFareFamily(row)} value={roomFareFamily(row)}>
              {packageRoomIdentity(row.roomCode)?.roomTypeId &&
                row.roomTypeName.split(' · ')[0]}{' '}
              · {packageRoomIdentity(row.roomCode)?.board.split(' · ')[0]}
            </option>
          ))}
        </NativeSearchSelect>
      </label>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
        {fareKinds.map((kind) => {
          const step = kind === 'double' ? 2 : 1;
          const minus = roomFareTransition(
            options,
            current,
            kind,
            counts[kind] - step,
          );
          const plus = roomFareTransition(
            options,
            current,
            kind,
            counts[kind] + step,
          );
          const variants = roomFareCandidates(
            options,
            current,
            kind,
            counts[kind] + step,
          );
          const base = roomFareTransition(
            options,
            undefined,
            kind === 'single' ? 'single' : 'double',
            kind === 'single' ? 1 : 2,
          );
          const priced =
            kind === 'double' || kind === 'single'
              ? base
              : base && roomFareTransition(options, base, kind, 1);
          const amounts = priced?.prices.map((price) => {
            const baseAmount =
              kind === 'double' || kind === 'single'
                ? 0n
                : moneyUnits(
                    base?.prices.find(
                      (p) => p.currencyCode === price.currencyCode,
                    )?.amount ?? '0',
                  );
            return `${formatSalesMoney(moneyDecimal((moneyUnits(price.amount) - baseAmount) / (kind === 'double' ? 2n : 1n)))} ${currencySymbol(price.currencyCode)}`;
          });
          return (
            <div
              key={kind}
              className="grid content-between gap-2 rounded-xl border bg-secondary/20 p-3 text-center"
            >
              <strong className="text-sm">{labels[kind]}</strong>
              <bdi className="text-xs">{amounts?.join(' + ') ?? '—'}</bdi>
              <div
                className="flex items-center justify-between gap-2"
                dir="ltr"
              >
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`کم‌کردن ${labels[kind]}`}
                  disabled={!minus}
                  onClick={() => minus && onPick(minus)}
                >
                  −
                </Button>
                <span aria-live="polite">{counts[kind]}</span>
                <Button
                  type="button"
                  size="sm"
                  aria-label={`افزودن ${labels[kind]}`}
                  disabled={!plus}
                  onClick={() => plus && onPick(plus)}
                >
                  +
                </Button>
              </div>
              {variants.length > 1 &&
                variants.map((variant) => (
                  <Button
                    key={variant.publicationId + variant.roomCode}
                    type="button"
                    variant="outline"
                    className="h-auto whitespace-normal text-xs"
                    onClick={() => onPick(variant)}
                  >
                    {packageRoomIdentity(variant.roomCode)
                      ?.childAges.map(
                        (band) => `${band.min}–${band.maxExclusive}`,
                      )
                      .join(' / ')}{' '}
                    ·{' '}
                    {variant.prices
                      .map(
                        (price) =>
                          `${formatSalesMoney(price.amount)} ${currencySymbol(price.currencyCode)}`,
                      )
                      .join(' + ')}
                  </Button>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
