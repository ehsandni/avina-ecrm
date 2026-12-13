import type { TourDepartureV1 } from '@nora/contracts';

/** Old duplicate records keep their IDs/prices; an open record stays selected. */
export function tourDepartureOptions(
  rows: readonly TourDepartureV1[],
  selectedId = '',
) {
  const unique = new Map<string, TourDepartureV1>();
  for (const row of rows) {
    const key = JSON.stringify([
      row.branchId,
      row.packageId,
      row.startsOn,
      row.endsOn,
      row.outboundOfferId,
      row.returnOfferId ?? null,
    ]);
    if (!unique.has(key) || row.id === selectedId) unique.set(key, row);
  }
  return [...unique.values()];
}

/** Distinct flight pairs on the same dates must not look like duplicate periods. */
export function tourDepartureOptionLabel(
  row: TourDepartureV1,
  rows: readonly TourDepartureV1[],
) {
  const base = `${row.startsOn} تا ${row.endsOn} · ظرفیت ${row.remainingCapacity}`;
  if (
    !rows.some(
      (other) =>
        other.id !== row.id &&
        other.startsOn === row.startsOn &&
        other.endsOn === row.endsOn,
    )
  )
    return base;
  const flight = (offer: TourDepartureV1['outbound']) =>
    `${offer.carrierName} ${offer.serviceNumber} · ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit' }).format(new Date(offer.departureAt))}`;
  return `${base} · ${flight(row.outbound)}${row.returning ? ' / ' + flight(row.returning) : ''}`;
}
