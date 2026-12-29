import { BadRequestException } from '@nestjs/common';

export function performancePeriod(
  daysInput: string,
  filter: { range?: string; from?: string; to?: string } = {},
  now = new Date(),
  employmentStart?: string,
) {
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Tehran',
  }).format(now);
  let to = today;
  let from = today;
  const shift = (date: string, days: number) =>
    new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000)
      .toISOString()
      .slice(0, 10);
  if (filter.range === 'custom') {
    const valid = (v: string | undefined): v is string =>
      !!v &&
      /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v;
    if (!filter.from && !filter.to)
      throw new BadRequestException('از تاریخ و تا تاریخ را معتبر وارد کنید.');
    const start = filter.from || employmentStart;
    const end = filter.to || today;
    if (!valid(start) || !valid(end))
      throw new BadRequestException('از تاریخ و تا تاریخ را معتبر وارد کنید.');
    from = start;
    to = end;
  } else if (filter.from || filter.to) {
    throw new BadRequestException(
      'برای تاریخ دلخواه بازه سفارشی را انتخاب کنید.',
    );
  } else if (filter.range) {
    if (!['today', 'week', 'month', 'quarter', 'year'].includes(filter.range))
      throw new BadRequestException('بازه عملکرد معتبر نیست.');
    const calendar = new Intl.DateTimeFormat('en-u-ca-persian', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'Asia/Tehran',
    });
    if (filter.range === 'week') {
      from = shift(
        today,
        -((new Date(`${today}T12:00:00Z`).getUTCDay() + 1) % 7),
      );
    } else if (filter.range !== 'today') {
      for (let i = 0; i < 366; i++) {
        const parts = calendar.formatToParts(new Date(`${from}T12:00:00Z`));
        const day = Number(parts.find((p) => p.type === 'day')!.value);
        const month = Number(parts.find((p) => p.type === 'month')!.value);
        if (
          day === 1 &&
          (filter.range === 'month' ||
            (filter.range === 'quarter' && (month - 1) % 3 === 0) ||
            (filter.range === 'year' && month === 1))
        )
          break;
        from = shift(from, -1);
      }
    }
  } else {
    if (!['30', '90', '365'].includes(daysInput))
      throw new BadRequestException('بازه عملکرد معتبر نیست.');
    from = shift(today, 1 - Number(daysInput));
  }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (days < 1 || days > 36600 || to > today)
    throw new BadRequestException('بازه باید مرتب و تا امروز باشد.');
  return {
    from: new Date(`${from}T00:00:00+03:30`).toISOString(),
    to: new Date(`${to}T23:59:59.999+03:30`).toISOString(),
    days,
    fromDate: from,
    toDate: to,
  };
}
