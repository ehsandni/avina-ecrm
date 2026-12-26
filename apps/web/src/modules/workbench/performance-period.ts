const dateFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function performancePeriodLabel(period: string | undefined): string {
  if (!period) return 'ماه جاری';
  const range = /^(\d{4}-\d{2}-\d{2}) — (\d{4}-\d{2}-\d{2})$/.exec(period);
  if (!range) return period;
  const dates = range.slice(1).map((value) => new Date(`${value}T12:00:00Z`));
  if (dates.some((date) => Number.isNaN(date.getTime()))) return period;
  return dates.map((date) => dateFormatter.format(date)).join(' تا ');
}

/** The HR ledger uses Gregorian allocation years; display both real boundaries. */
export function leaveLedgerPeriodLabel(year: number | null): string {
  if (year == null) return 'دورهٔ ثبت‌شده';
  const formatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return `${formatter.format(new Date(`${year}-01-01T12:00:00Z`))} تا ${formatter.format(new Date(`${year}-12-31T12:00:00Z`))}`;
}
