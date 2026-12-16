import type { TourDepartureV1 } from '@nora/contracts';

const dateFormat = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

/** A single calendar heading for a shared price. Never collapse matching months across years. */
export function periodLabel(
  tour: Pick<TourDepartureV1, 'pricePeriods'>,
  date: 'startsOn' | 'endsOn' = 'startsOn',
) {
  const dates = [
    ...new Set(tour.pricePeriods?.map((item) => item[date])),
  ].sort();
  if (dates.length < 2) return '';
  const groups = new Map<
    string,
    { year: string; month: string; days: string[] }
  >();
  const years = new Set<string>();
  for (const date of dates) {
    const parts = dateFormat.formatToParts(new Date(date + 'T12:00:00Z'));
    const part = (type: string) => parts.find((p) => p.type === type)!.value;
    const year = part('year'),
      month = part('month'),
      key = year + month;
    years.add(year);
    const group = groups.get(key) ?? { year, month, days: [] };
    group.days.push(part('day'));
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(
      ({ days, month, year }) =>
        days.join('، ') + ' ' + month + (years.size > 1 ? ' ' + year : ''),
    )
    .join(' و ');
}

export function posterDates(tour: TourDepartureV1) {
  return periodLabel(tour) || tour.startsOn + ' — ' + tour.endsOn;
}
