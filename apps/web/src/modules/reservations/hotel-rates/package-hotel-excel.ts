import { buildManualRates, defaultCombinations } from './manual-coefficients';
import type { ImportedOccupancy } from './occupancy-import';

export const packageHotelHeaders = [
  'HOTEL NAME',
  'LOC',
  'STAR',
  'ROOM TYPE',
  'SGL',
  'CUR',
] as const;

export const isPackageHotelMatrix = (row: readonly string[]) =>
  packageHotelHeaders.every(
    (name, index) => row[index]?.trim().toUpperCase() === name,
  );

const months = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
const dayMs = 86400000;
const iso = (stamp: number) => new Date(stamp).toISOString().slice(0, 10);

export function parsePackageHotelMatrix(
  rows: readonly string[][],
  now = new Date(),
) {
  const header = rows[0] ?? [];
  if (!isPackageHotelMatrix(header))
    throw Error(
      'شش ستون اول باید HOTEL NAME، LOC، STAR، ROOM TYPE، SGL و CUR باشند.',
    );
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  const year = Number(local.find((part) => part.type === 'year')?.value);
  const month = Number(local.find((part) => part.type === 'month')?.value);
  const periods = Array.from(header.slice(6), (heading, offset) => {
    const column = offset + 7;
    const match = /^(\d{1,2})\s+([a-z]{3})\s+(\d{1,3})\s+nights?$/i.exec(
      heading?.trim() ?? '',
    );
    const monthIndex = months.indexOf(match?.[2]?.toLowerCase() ?? '');
    const day = Number(match?.[1]),
      nights = Number(match?.[3]);
    const start = Date.UTC(
      year + Number(monthIndex + 1 < month),
      monthIndex,
      day,
    );
    if (
      !match ||
      monthIndex < 0 ||
      !nights ||
      nights > 366 ||
      new Date(start).getUTCDate() !== day
    )
      throw Error(
        `ستون ${column}: تاریخ یا تعداد شب نامعتبر است؛ نمونه: 09 dec 5 night.`,
      );
    return {
      startsOn: iso(start),
      endsOnExclusive: iso(start + nights * dayMs),
      index: column - 1,
    };
  });
  if (
    !periods.length ||
    new Set(periods.map((p) => p.startsOn + p.endsOnExclusive)).size !==
      periods.length
  )
    throw Error('فایل باید حداقل یک بازه و سرستون‌های بدون تکرار داشته باشد.');
  const result: ImportedOccupancy[] = [],
    issues: string[] = [];
  let excluded = 0;
  rows.slice(1).forEach((cells, index) => {
    if (!cells.some((cell) => cell.trim())) return;
    const sourceRow = index + 2;
    const [hotel, , star, room, single, currencyRaw] = Array.from(
      { length: 6 },
      (_, i) => cells[i]?.trim() ?? '',
    );
    const board = /^(?:[1-5]\s*\*\s*\/\s*)([a-z]+)$/i
      .exec(star!)?.[1]
      ?.toUpperCase();
    const currency = currencyRaw!.toUpperCase();
    if (
      !hotel ||
      !room ||
      !board ||
      !/^(?:\d{1,3})(?:\.\d{1,3})?$/.test(single!) ||
      Number(single) <= 0 ||
      !['EUR', 'USD', 'IRR'].includes(currency) ||
      cells.slice(header.length).some((cell) => cell.trim())
    ) {
      issues.push(
        `ردیف ${sourceRow}: نام هتل، اتاق، بورد، ضریب سینگل، ارز یا تعداد ستون‌ها معتبر نیست.`,
      );
      return;
    }
    const [double, singleRoom, child] = defaultCombinations();
    const combinations = [
      { ...double!, coefficient: '1', perPersonDouble: true as const },
      { ...singleRoom!, coefficient: single! },
      { ...child!, coefficient: '0' },
    ];
    for (const period of periods) {
      const base = cells[period.index]?.trim() ?? '';
      if (
        !base ||
        /^(?:0+(?:\.0+)?|closed?|کلوز|بسته|stop[ -]?sales?|n\s*\/\s*a)$/i.test(
          base,
        )
      ) {
        excluded++;
        continue;
      }
      const rates = buildManualRates(
        combinations,
        base,
        currency,
        period.startsOn,
        period.endsOnExclusive,
      );
      if (!rates) {
        issues.push(
          `ردیف ${sourceRow}، ستون ${period.index + 1}: نرخ پایه معتبر نیست.`,
        );
        continue;
      }
      result.push(
        ...rates.map((rate): ImportedOccupancy => ({
          ...rate,
          hotel,
          room,
          board,
          capacity: '2',
          sourceRow,
          sourceColumn: period.index,
          exactStay: true,
        })),
      );
    }
  });
  const openColumns = new Set(result.map((row) => row.sourceColumn));
  const closedPeriods = !issues.length
    ? periods
        .filter((p) => !openColumns.has(p.index))
        .map((p) => ({ checkIn: p.startsOn, checkOut: p.endsOnExclusive }))
    : [];
  return { rows: result, issues, excluded, closedPeriods };
}
