import { BadRequestException } from '@nestjs/common';
import { strFromU8, unzipSync } from 'fflate';
import {
  moneyUnits,
  moneyDecimal,
  type FloatingTourMoney,
  type FloatingTourGroup,
  type FloatingTourSaleRow,
  type FloatingTourImportOptions,
  type FloatingTourImportPreview,
  type FloatingTourStay,
  type TourPackageInputV1,
} from '@nora/contracts';

const fail = (message: string): never => {
  throw new BadRequestException(message);
};
const text = (xml: string) =>
  xml
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([a-f0-9]+);/gi, (_, x: string) =>
      String.fromCodePoint(parseInt(x, 16)),
    )
    .replace(/&#(\d+);/g, (_, x: string) => String.fromCodePoint(Number(x)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const attr = (xml: string, name: string) =>
  new RegExp(`\\b${name}=["']([^"']*)["']`).exec(xml)?.[1] ?? '';
export const floatingHotelKey = (name: string) =>
  name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
const digits = (s: string) =>
  s.replace(/[۰-۹٠-٩]/g, (x) =>
    String(
      '۰۱۲۳۴۵۶۷۸۹'.indexOf(x) >= 0
        ? '۰۱۲۳۴۵۶۷۸۹'.indexOf(x)
        : '٠١٢٣٤٥٦٧٨٩'.indexOf(x),
    ),
  );
export type FloatingCell = {
  selectedHotelId?: string;
  hotelParts?: FloatingCell[];
  value: string;
  format: string;
  numeric: boolean;
  mergedRows?: { first: number; last: number };
};
export function readFloatingWorkbook(bytes: Uint8Array): FloatingCell[][] {
  if (!bytes.length || bytes.length > 5 * 1024 * 1024)
    return fail('فایل اکسل معتبر نیست یا از محدودیت مجاز عبور کرده است.');
  let entries = 0,
    size = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (
          ++entries > 300 ||
          (size += file.originalSize) > 20 * 1024 * 1024 ||
          /\.\.|\\|vba|externalLinks|embeddings|connections|activeX/i.test(
            file.name,
          )
        )
          throw new Error('Unsafe workbook');
        return /\.xml$|\.rels$/.test(file.name);
      },
    });
  } catch {
    return fail('فایل اکسل معتبر نیست یا از محدودیت مجاز عبور کرده است.');
  }
  for (const file of Object.values(files))
    if (
      /<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*["']External|<(?:\w+:)?(?:f|externalLink)\b/i.test(
        strFromU8(file),
      )
    )
      return fail('فرمول یا ارتباط خارجی در فایل مجاز نیست.');
  const workbook = strFromU8(files['xl/workbook.xml'] ?? new Uint8Array());
  const sheetTag = [...workbook.matchAll(/<sheet\b([^>]*)\/?\s*>/g)].find(
    (m) => text(attr(m[1]!, 'name')) === 'قیمت تور',
  );
  if (!sheetTag) return fail('Sheet قیمت تور یافت نشد.');
  const rels = strFromU8(
    files['xl/_rels/workbook.xml.rels'] ?? new Uint8Array(),
  );
  const relation = [...rels.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)].find(
    (m) => attr(m[1]!, 'Id') === attr(sheetTag[1]!, 'r:id'),
  );
  const target = relation ? attr(relation[1]!, 'Target') : '';
  const path = target.startsWith('/xl/') ? target.slice(1) : `xl/${target}`;
  if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path) || !files[path])
    return fail('ساختار XLSX قابل خواندن نیست.');
  const shared = [
    ...strFromU8(files['xl/sharedStrings.xml'] ?? new Uint8Array()).matchAll(
      /<si\b[^>]*>([\s\S]*?)<\/si>/g,
    ),
  ].map((m) =>
    [...m[1]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
      .map((t) => text(t[1]!))
      .join(''),
  );
  const styles = strFromU8(files['xl/styles.xml'] ?? new Uint8Array());
  const formats = new Map(
    [...styles.matchAll(/<numFmt\b([^>]*)\/?\s*>/g)].map((m) => [
      attr(m[1]!, 'numFmtId'),
      text(attr(m[1]!, 'formatCode')),
    ]),
  );
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  const cellFormats = [...xfs.matchAll(/<xf\b([^>]*)>/g)].map(
    (m) =>
      formats.get(attr(m[1]!, 'numFmtId')) ??
      (['5', '6', '7', '8', '42', '44'].includes(attr(m[1]!, 'numFmtId'))
        ? '$'
        : ''),
  );
  const rows: FloatingCell[][] = [];
  const sheet = strFromU8(files[path]!);
  for (const row of sheet.matchAll(
    /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g,
  )) {
    const rowNumber = Number(attr(row[1]!, 'r') || rows.length + 1);
    if (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || rowNumber > 2001)
      return fail('حداکثر ۲۰۰۰ ردیف قیمت مجاز است.');
    if (rows[rowNumber - 1]) return fail('ساختار XLSX قابل خواندن نیست.');
    const cells: FloatingCell[] = [];
    // Excel writes styled empty cells as self-closing tags. Consume each tag
    // so the next populated cell cannot be read under the empty cell's address.
    for (const cell of (row[2] ?? '').matchAll(
      /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      if (cell[2] === undefined) continue;
      const address = /^[A-Z]+/.exec(attr(cell[1]!, 'r'))?.[0];
      if (!address) return fail('ساختار XLSX قابل خواندن نیست.');
      const column =
        [...address].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
      if (column > 50) return fail('ساختار XLSX قابل خواندن نیست.');
      const type = attr(cell[1]!, 't');
      if (type === 'e' || /<(?:\w+:)?f\b/.test(cell[2]!))
        return fail('فرمول یا ارتباط خارجی در فایل مجاز نیست.');
      const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cell[2]!)?.[1] ?? '';
      const value =
        type === 's'
          ? shared[Number(raw)]
          : type === 'inlineStr'
            ? [...cell[2]!.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
                .map((t) => text(t[1]!))
                .join('')
            : text(raw);
      if (value === undefined || value.length > 1000)
        return fail('ساختار XLSX قابل خواندن نیست.');
      cells[column] = {
        value: value.trim(),
        format: cellFormats[Number(attr(cell[1]!, 's') || 0)] ?? '',
        numeric: !type || type === 'n',
      };
    }
    rows[rowNumber - 1] = cells;
  }
  const occupied = new Set<string>();
  for (const merge of sheet.matchAll(/<mergeCell\b([^>]*)\/?\s*>/g)) {
    const range = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(attr(merge[1]!, 'ref'));
    if (!range) return fail('ساختار XLSX قابل خواندن نیست.');
    if (range[1] !== range[3]) continue;
    const column =
      [...range[1]!].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
    const first = Number(range[2]),
      last = Number(range[4]);
    if (column > 50 || first < 2 || last <= first || last > rows.length)
      return fail('محدوده ادغام سلول‌ها معتبر نیست.');
    const anchor = rows[first - 1]?.[column] ?? {
      value: '',
      format: '',
      numeric: false,
    };
    for (let number = first; number <= last; number++) {
      const key = `${column}:${number}`;
      if (
        occupied.has(key) ||
        (number !== first && rows[number - 1]?.[column]?.value)
      )
        return fail('محدوده ادغام سلول‌ها معتبر نیست.');
      occupied.add(key);
      rows[number - 1] ??= [];
      rows[number - 1]![column] = { ...anchor, mergedRows: { first, last } };
    }
  }
  const table = Array.from({ length: rows.length }, (_, index) => {
    const cells = rows[index] ?? [];
    const metadata =
      !cells[0]?.value &&
      [
        'تاریخ و ساعت حرکت',
        'تاریخ و ساعت برگشت',
        'تاریخ شروع پکیج و تعداد شب',
      ].includes(cells[1]?.value ?? '') &&
      !cells.slice(3).some((cell) => cell?.value);
    return metadata ? [] : cells;
  });
  while (table.length && !table.at(-1)?.some((cell) => cell?.value))
    table.pop();
  return table;
}
const moneyAmountPattern = /^(?:0|[1-9]\d{0,14})(?:\.\d{1,4})?$/;
const unavailablePricePattern = /^(?:null|n\/a|na|#n\/a|[-–—])$/i;

const hasPrice = (cell?: FloatingCell) => {
  const value = cell?.value.trim();
  return Boolean(value && !unavailablePricePattern.test(value));
};

export function floatingMoney(cell?: FloatingCell): FloatingTourMoney[] {
  if (!cell || !hasPrice(cell)) return [];
  const source = digits(cell.value)
    .replace(/[,،٬\s]/g, '')
    .replace(/٫/g, '.');
  const parts = source.split('+');
  const result = new Map<FloatingTourMoney['currency'], bigint>();
  for (const part of parts) {
    const format = cell.format.replace(/\[\$([^\]]*)\]/g, (_, token: string) =>
      token.replace(/-[A-Fa-f0-9]+$/, ''),
    );
    const hints = (part + (cell.numeric ? format : '')).toUpperCase();
    const currencies = [
      /(?:\$|USD|دلار)/.test(hints) && 'USD',
      /(?:€|EUR|یورو)/.test(hints) && 'EUR',
      /(?:₺|TRY|لیر)/.test(hints) && 'TRY',
    ].filter(Boolean) as FloatingTourMoney['currency'][];
    if (currencies.length > 1)
      return fail('استفاده هم‌زمان از چند ارز خارجی در یک ردیف مجاز نیست.');
    const currency = currencies[0] ?? 'IRR';
    let amount = part.replace(
      /USD|EUR|TRY|IRR|IRT|دلار|یورو|لیر|تومان|ریال|[$€₺]/gi,
      '',
    );
    if (cell.numeric && /^(?:0|[1-9]\d{0,10})\.\d{5,}$/.test(amount)) {
      // Excel can serialize binary noise beyond its 15 significant digits.
      // With at most 11 integer digits, this preserves all four price decimals.
      amount = String(Number(Number(amount).toPrecision(15)));
    }
    if (!moneyAmountPattern.test(amount)) return fail('مبلغ قیمت معتبر نیست.');
    const rial = currency === 'IRR' && !/IRR|ریال/i.test(hints) ? 10n : 1n;
    result.set(
      currency,
      (result.get(currency) ?? 0n) + moneyUnits(amount) * rial,
    );
  }
  return [...result].map(([currency, amount]) => ({
    currency,
    amount: moneyDecimal(amount),
  }));
}
const add = (a: FloatingTourMoney[], b: FloatingTourMoney[]) => {
  const sums = new Map<FloatingTourMoney['currency'], bigint>();
  for (const m of [...a, ...b])
    sums.set(m.currency, (sums.get(m.currency) ?? 0n) + moneyUnits(m.amount));
  return [...sums].map(([currency, amount]) => ({
    currency,
    amount: moneyDecimal(amount),
  }));
};
export function floatingPrices(
  cells: Record<string, FloatingCell | undefined>,
) {
  const moneyAt = (column: string) => {
    try {
      return floatingMoney(cells[column]);
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      return fail(`${column.toUpperCase()}: ${error.message}`);
    }
  };
  const adult = moneyAt('flight per person');
  const childRate = moneyAt('flight child w bed');
  const child = childRate.length ? childRate : adult;
  const groups: [FloatingTourGroup, string][] = [
    ['double', 'dbl'],
    ['single', 'sgl'],
    ['extra', 'extra'],
    ['childBed', 'chd w bed'],
    ['childNoBed', 'child no bed'],
    ['infant', 'infant'],
  ];
  const prices: FloatingTourSaleRow['prices'] = {};
  const foreign = new Set<string>();
  for (const [group, column] of groups) {
    const base = moneyAt(column);
    if (!base.length) continue;
    const flight =
      cells[`add_flight_${column}`]?.value.toLowerCase() === 'no' ||
      group === 'infant' ||
      (group === 'childNoBed' && base.every((m) => m.currency === 'IRR'))
        ? []
        : group === 'childBed' || group === 'childNoBed'
          ? child
          : adult;
    prices[group] = add(base, flight);
    for (const m of prices[group]!)
      if (m.currency !== 'IRR') foreign.add(m.currency);
  }
  if (foreign.size > 1)
    return fail('استفاده هم‌زمان از چند ارز خارجی در یک ردیف مجاز نیست.');
  if (!Object.keys(prices).length) return fail('حداقل یک قیمت فروش لازم است.');
  return { prices, commission: moneyAt('commission') };
}
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export function floatingDate(cell: FloatingCell): string {
  const value = digits(cell.value);
  if (cell.numeric && /^\d+(?:\.0+)?$/.test(value)) {
    const serial = Number(value);
    if (serial < 61 || serial > 100000) return fail('تاریخ حرکت معتبر نیست.');
    return iso(Date.UTC(1899, 11, 30) + serial * 86400000);
  }
  const match = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(value);
  if (!match) return fail('تاریخ حرکت معتبر نیست.');
  const y = Number(match[1]),
    m = Number(match[2]),
    d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return fail('تاریخ حرکت معتبر نیست.');
  if (y >= 1700 && y <= 2200) {
    const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (iso(Date.parse(date)) !== date) return fail('تاریخ حرکت معتبر نیست.');
    return date;
  }
  if (y < 1300 || y > 1600) return fail('تاریخ حرکت معتبر نیست.');
  const fmt = new Intl.DateTimeFormat('en-US-u-ca-persian', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
  let lo = Math.floor(Date.UTC(y + 620, 0, 1) / 86400000),
    hi = Math.floor(Date.UTC(y + 623, 0, 1) / 86400000);
  const key = y * 10000 + m * 100 + d;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const parts = fmt.formatToParts(new Date(mid * 86400000));
    const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const actual = n('year') * 10000 + n('month') * 100 + n('day');
    if (actual === key) return iso(mid * 86400000);
    if (actual < key) lo = mid + 1;
    else hi = mid - 1;
  }
  return fail('تاریخ حرکت معتبر نیست.');
}
export interface FloatingHotelReference {
  id: string;
  name: string;
  englishName?: string;
  cityId: string;
}

export async function fillKualaHotelRatings(
  destination: string,
  rows: FloatingTourSaleRow[],
  load: (ids: string[]) => Promise<ReadonlyMap<string, number | null>>,
) {
  if (!/کوالا|kuala/i.test(destination)) return rows;
  const missing = [
    ...new Set(
      rows.flatMap((row) =>
        row.stays
          .filter((stay) => !stay.starRating)
          .map((stay) => stay.hotelId),
      ),
    ),
  ];
  if (!missing.length) return rows;
  const ratings = await load(missing);
  return rows.map((row) => ({
    ...row,
    stays: row.stays.map((stay) => {
      const starRating = ratings.get(stay.hotelId);
      return !stay.starRating && starRating ? { ...stay, starRating } : stay;
    }),
  }));
}
const hotelNames = (hotel: FloatingHotelReference) =>
  [hotel.name, hotel.englishName ?? ''].filter(Boolean).map(floatingHotelKey);

function matchHotels(
  cell: FloatingCell | undefined,
  hotels: FloatingHotelReference[],
) {
  const name = floatingHotelKey(cell?.value ?? '');
  return hotels.filter((hotel) =>
    cell?.selectedHotelId
      ? hotel.id === cell.selectedHotelId
      : name && hotelNames(hotel).includes(name),
  );
}

const hotelNamePairs = (value: string) =>
  new Set(
    Array.from({ length: Math.max(0, value.length - 1) }, (_, i) =>
      value.slice(i, i + 2),
    ),
  );

function combinedHotelParts(
  cell: FloatingCell | undefined,
  exactName: (name: string) => boolean,
) {
  if (
    !cell ||
    !/[/\r\n]/.test(cell.value) ||
    exactName(floatingHotelKey(cell.value))
  )
    return undefined;
  return (
    cell.hotelParts ??
    cell.value
      .split(/\/|\r\n|[\r\n]/)
      .map((value) => ({ ...cell, value: value.trim() }))
  );
}

export function resolveFloatingHotelCells(
  workbook: FloatingCell[][],
  hotels: FloatingHotelReference[],
  selections: Record<string, string> = {},
  combined = false,
): NonNullable<FloatingTourImportPreview['hotelMatches']> {
  const columns = (workbook[0] ?? []).flatMap((cell, index) =>
    /^hotel_name(?:_[12])?$/i.test(cell?.value.trim() ?? '') ? [index] : [],
  );
  const issues: NonNullable<FloatingTourImportPreview['hotelMatches']> = [];
  const suggestions = new Map<string, (typeof issues)[number]['candidates']>();
  const exactCounts = new Map<string, number>();
  const directory = hotels.map((hotel) => ({
    id: hotel.id,
    name: hotel.englishName || hotel.name,
    names: [...new Set(hotelNames(hotel))].map((name) => {
      exactCounts.set(name, (exactCounts.get(name) ?? 0) + 1);
      return { name, pairs: hotelNamePairs(name) };
    }),
  }));
  for (let index = 1; index < workbook.length; index++) {
    const cells = workbook[index]!;
    if (!cells.some((cell) => cell?.value)) continue;
    for (const column of columns) {
      const original = cells[column];
      const split =
        combined &&
        workbook[0]?.[column]?.value.trim().toLowerCase() === 'hotel_name'
          ? combinedHotelParts(original, (name) => exactCounts.has(name))
          : undefined;
      if (split && (split.length > 10 || split.some((part) => !part.value)))
        return fail(`Row ${index + 1}: نام هتل‌های ترکیب را بررسی کنید.`);
      if (original && split) original.hotelParts = split;
      for (const [part, cell] of (split ?? [original]).entries()) {
        const row = index + 1;
        const key = split
          ? `${row}:${column + 1}:${part + 1}`
          : `${row}:${column + 1}`;
        const name = cell?.value.trim() ?? '';
        const normalized = floatingHotelKey(name);
        if (normalized && exactCounts.get(normalized) === 1) continue;
        let candidates = suggestions.get(normalized);
        if (!candidates) {
          const pairs = hotelNamePairs(normalized);
          candidates = directory
            .map((hotel) => ({
              id: hotel.id,
              name: hotel.name,
              score: Math.max(
                0,
                ...hotel.names.map(({ name, pairs: reference }) => {
                  if (name === normalized) return 1;
                  let overlap = 0;
                  for (const pair of reference) if (pairs.has(pair)) overlap++;
                  return (2 * overlap) / (pairs.size + reference.size || 1);
                }),
              ),
            }))
            .sort(
              (a, b) =>
                b.score - a.score ||
                a.name.localeCompare(b.name) ||
                a.id.localeCompare(b.id),
            )
            .slice(0, 3)
            .map(({ id, name }) => ({ id, name }));
          suggestions.set(normalized, candidates);
        }
        const selected = selections[key];
        if (selected && candidates.some(({ id }) => id === selected)) {
          const resolved = {
            value: '',
            format: '',
            numeric: false,
            ...cell,
            selectedHotelId: selected,
          };
          if (split) split[part] = resolved;
          else cells[column] = resolved;
        } else issues.push({ key, row, name, candidates });
      }
    }
  }
  return issues;
}
export function parseFloatingRows(
  workbook: FloatingCell[][],
  options: FloatingTourImportOptions,
  tour: TourPackageInputV1,
  hotels: FloatingHotelReference[],
  previous: FloatingTourSaleRow[] = [],
  sourceRowNumbers?: number[],
): FloatingTourSaleRow[] {
  const headers =
    workbook[0]?.map((c) =>
      c?.value
        .trim()
        .toLowerCase()
        .replace(/^room type$/, 'room'),
    ) ?? [];
  if (headers.includes('hotel_name_1'))
    return parseDedicatedFloatingRows(
      workbook,
      options,
      tour,
      hotels,
      previous,
    );
  for (const h of [
    'departure_date',
    'hotel_name',
    'room',
    'service',
    'dbl',
    'sgl',
    'chd w bed',
    'child no bed',
    'infant',
    'flight per person',
    'flight child w bed',
  ])
    if (!headers.includes(h)) return fail(`Missing Excel column: ${h}`);
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length)
    return fail('ستون تکراری در فایل مجاز نیست.');
  if (options.combined) {
    const names = new Set(hotels.flatMap(hotelNames));
    const hotelColumn = headers.indexOf('hotel_name');
    const partsFor = (row: FloatingCell[]) =>
      combinedHotelParts(row[hotelColumn], (name) => names.has(name));
    const priceColumns = [
      'dbl',
      'sgl',
      'extra',
      'chd w bed',
      'child no bed',
      'infant',
    ].map((key) => headers.indexOf(key));
    const hasMergedPrices = workbook.some((row) =>
      priceColumns.some((col) => hasPrice(row[col]) && row[col]?.mergedRows),
    );
    if (hasMergedPrices || workbook.slice(1).some(partsFor))
      return parseGroupedFloatingRows(
        workbook,
        headers,
        options,
        tour,
        hotels,
        previous,
        partsFor,
        priceColumns,
        hasMergedPrices,
      );
  }
  const rows: FloatingTourSaleRow[] = [];
  const duplicate = new Set<string>();
  const errors: string[] = [];
  for (let index = 1; index < workbook.length; index++) {
    const source = workbook[index]!;
    const rowNumber = sourceRowNumbers?.[index - 1] ?? index + 1;
    if (!source.some((c) => c?.value)) continue;
    try {
      const fields = Object.fromEntries(headers.map((h, i) => [h, source[i]]));
      const matches = matchHotels(fields.hotel_name, hotels);
      if (matches.length !== 1) return fail('نام هتل یافت نشد یا مبهم است.');
      const hotel = matches[0]!;
      const date =
        options.mode === 'DATED'
          ? floatingDate(
              fields.departure_date ?? {
                value: '',
                format: '',
                numeric: false,
              },
            )
          : null;
      let room = fields.room?.value.trim() ?? '';
      if (!room) {
        const priorRooms = [
          ...new Set(
            previous
              .filter(
                (row) => row.startsOn === date && row.nights === options.nights,
              )
              .flatMap((row) =>
                row.stays
                  .filter((s) => s.hotelId === hotel.id)
                  .map((s) => s.room),
              ),
          ),
        ];
        if (priorRooms.length !== 1) return fail('نوع اتاق را مشخص کنید.');
        room = priorRooms[0]!;
      }
      const key = JSON.stringify([date, hotel.id, floatingHotelKey(room)]);
      if (duplicate.has(key))
        return fail('هتل و نوع اتاق در این تاریخ تکراری است.');
      const prices = floatingPrices(fields);
      duplicate.add(key);
      const stay: FloatingTourStay = {
        hotelId: hotel.id,
        hotelName: hotel.englishName || hotel.name,
        cityId: hotel.cityId,
        room,
        service: (fields.service?.value ?? '')
          .replace(/^\s*\d\s*\*\s*/, '')
          .trim(),
        location: fields.loc?.value ?? '',
        nights: options.nights,
      };
      rows.push({
        sourceRows: [rowNumber],
        startsOn: date,
        endsOn: date ? iso(Date.parse(date) + options.nights * 86400000) : null,
        nights: options.nights,
        stays: [stay],
        ...prices,
      });
    } catch (e) {
      if (!(e instanceof BadRequestException)) throw e;
      errors.push(`Row ${rowNumber}: ${e.message}`);
    }
  }
  if (errors.length) return fail(errors.join('\n'));
  if (!rows.length) return fail('فایل قیمت خالی است.');
  if (!options.combined) return rows;
  const combined: FloatingTourSaleRow[] = [];
  const destinationNights = options.destinationNights;
  const count = destinationNights?.length ?? 2;
  for (let i = 0; i < rows.length; i += count) {
    if (destinationNights) {
      combined.push(combineConfiguredRows(rows.slice(i, i + count), options));
      continue;
    }
    const a = rows[i]!,
      b = rows[i + 1];
    const definitions = tour.details?.destinations;
    const firstNights = definitions?.[0]?.nights;
    const secondNights = definitions?.[1]?.nights;
    if (
      !b ||
      a.startsOn !== b.startsOn ||
      a.stays[0]!.hotelId === b.stays[0]!.hotelId ||
      JSON.stringify(a.prices) !== JSON.stringify(b.prices) ||
      JSON.stringify(a.commission) !== JSON.stringify(b.commission) ||
      definitions?.length !== 2 ||
      !firstNights ||
      !secondNights ||
      firstNights + secondNights !== options.nights ||
      definitions[0]!.cityId !== a.stays[0]!.cityId ||
      definitions[1]!.cityId !== b.stays[0]!.cityId
    )
      return fail(
        `Row ${a.sourceRows.join(', ')}${b ? ', ' + b.sourceRows.join(', ') : ''}: ترتیب دو هتل، شب‌ها و قیمت مشترک تور ترکیبی را بررسی کنید.`,
      );
    combined.push({
      ...a,
      sourceRows: [...a.sourceRows, ...b.sourceRows],
      stays: [
        { ...a.stays[0]!, nights: firstNights },
        { ...b.stays[0]!, nights: secondNights },
      ],
    });
  }
  return combined;
}

/** Hotel references, rather than the saved tour route, own the imported cities. */
function combineConfiguredRows(
  rows: FloatingTourSaleRow[],
  options: FloatingTourImportOptions,
): FloatingTourSaleRow {
  const nights = options.destinationNights!;
  const first = rows[0];
  const sourceRows = [...new Set(rows.flatMap((row) => row.sourceRows))].join(
    ', ',
  );
  if (rows.length !== nights.length)
    return fail(
      `Row ${sourceRows}: این ترکیب ${rows.length} هتل دارد، ولی در فرم ${nights.length} اقامت مشخص شده است.`,
    );
  if (
    first &&
    rows.some(
      (row) =>
        JSON.stringify(row.prices) !== JSON.stringify(first.prices) ||
        JSON.stringify(row.commission) !== JSON.stringify(first.commission),
    )
  )
    return fail(
      `Row ${sourceRows}: قیمت مشترک اقامت‌ها یکسان نیست؛ ستون‌های قیمت این ترکیب را در اکسل یکپارچه ادغام کنید.`,
    );
  if (
    !first ||
    nights.length < 2 ||
    nights.length > 10 ||
    nights.some((n) => !Number.isInteger(n) || n < 1) ||
    nights.reduce((sum, n) => sum + n, 0) !== options.nights ||
    rows.length !== nights.length ||
    rows.some(
      (row) =>
        row.startsOn !== first.startsOn ||
        JSON.stringify(row.prices) !== JSON.stringify(first.prices) ||
        JSON.stringify(row.commission) !== JSON.stringify(first.commission),
    )
  )
    return fail(
      `Row ${sourceRows}: مجموع شب‌های اقامت ${nights.join(' + ')} باید با ${options.nights} شب فرم برابر باشد و تاریخ حرکت هتل‌ها یکسان باشد.`,
    );
  return {
    ...first,
    sourceRows: rows.flatMap((row) => row.sourceRows),
    stays: rows.map((row, index) => ({
      ...row.stays[0]!,
      nights: nights[index]!,
    })),
  };
}

/** A compact hotel cell or a vertical price merge defines a single package. */
function parseGroupedFloatingRows(
  workbook: FloatingCell[][],
  headers: string[],
  options: FloatingTourImportOptions,
  tour: TourPackageInputV1,
  hotels: FloatingHotelReference[],
  previous: FloatingTourSaleRow[],
  partsFor: (row: FloatingCell[]) => FloatingCell[] | undefined,
  priceColumns: number[],
  hasMergedPrices: boolean,
): FloatingTourSaleRow[] {
  const definitions = (tour.details?.destinations ?? []).map((stop) => ({
    ...stop,
    nights: stop.nights ?? 0,
  }));
  if (
    !options.destinationNights &&
    (!tour.details?.isCombined ||
      definitions.length < 2 ||
      definitions.some((stop) => !stop.nights) ||
      definitions.reduce((sum, stop) => sum + stop.nights, 0) !==
        options.nights)
  )
    return fail('مقصدها و مجموع شب‌های تور ترکیبی را بررسی کنید.');
  const result: FloatingTourSaleRow[] = [];
  const errors: string[] = [];
  const identities = new Set<string>();
  const hotelColumn = headers.indexOf('hotel_name');
  const stopCount = options.destinationNights?.length ?? definitions.length;
  for (let index = 1; index < workbook.length; index++) {
    const source = workbook[index]!;
    if (!source.some((cell) => cell?.value)) continue;
    let lastIndex = index;
    try {
      const ranges = priceColumns
        .map((column) =>
          hasPrice(source[column]) ? source[column]?.mergedRows : undefined,
        )
        .filter((range) => range !== undefined);
      const range = ranges[0];
      const parts = partsFor(source);
      const cells: FloatingCell[][] = [];
      const numbers: number[] = [];
      if (parts) {
        if (
          range ||
          parts.length !== stopCount ||
          parts.some((part) => !part.value)
        )
          return fail(
            `Row ${index + 1}: تعداد نام هتل‌ها باید با تعداد اقامت‌ها برابر باشد و قیمت ترکیب در همین ردیف وارد شود.`,
          );
        for (const part of parts) {
          const entry = source.slice();
          entry[hotelColumn] = part;
          cells.push(entry);
          numbers.push(index + 1);
        }
      } else {
        if (
          (hasMergedPrices && !range) ||
          (range &&
            (range.first !== index + 1 ||
              range.last - range.first + 1 !== stopCount ||
              ranges.some(
                (other) =>
                  other.first !== range.first || other.last !== range.last,
              )))
        )
          return fail(
            `Row ${index + 1}: ادغام قیمت‌ها باید تمام اقامت‌های همین ترکیب را پوشش دهد.`,
          );
        for (
          let i = index;
          i < workbook.length && cells.length < stopCount;
          i++
        ) {
          const entry = workbook[i]!;
          if (!entry.some((cell) => cell?.value)) continue;
          if (partsFor(entry)) break;
          cells.push(entry);
          numbers.push(i + 1);
          lastIndex = i;
        }
      }
      const members = parseFloatingRows(
        [workbook[0]!, ...cells],
        { ...options, combined: false },
        tour,
        hotels,
        previous,
        numbers,
      );
      const first = members[0]!;
      if (options.destinationNights) {
        const combined = combineConfiguredRows(members, options);
        const key = JSON.stringify([
          combined.startsOn,
          combined.stays.map((s) => [s.hotelId, floatingHotelKey(s.room)]),
        ]);
        if (identities.has(key))
          return fail(`Row ${index + 1}: ترکیب هتل و اتاق تکراری است.`);
        identities.add(key);
        result.push({
          ...combined,
          sourceRows: [
            ...new Set(members.flatMap((member) => member.sourceRows)),
          ],
        });
        index = lastIndex;
        continue;
      }
      if (
        members.length !== definitions.length ||
        members.some(
          (row, stop) =>
            row.startsOn !== first.startsOn ||
            row.stays[0]!.cityId !== definitions[stop]!.cityId ||
            JSON.stringify(row.prices) !== JSON.stringify(first.prices) ||
            JSON.stringify(row.commission) !== JSON.stringify(first.commission),
        )
      )
        return fail(
          `Row ${index + 1}: ترتیب مقصدها و قیمت مشترک تور ترکیبی را بررسی کنید.`,
        );
      const stays = members.map((row, stop) => ({
        ...row.stays[0]!,
        nights: definitions[stop]!.nights,
      }));
      const key = JSON.stringify([
        first.startsOn,
        stays.map((stay) => [stay.hotelId, floatingHotelKey(stay.room)]),
      ]);
      if (identities.has(key))
        return fail(`Row ${index + 1}: ترکیب هتل و اتاق تکراری است.`);
      identities.add(key);
      result.push({
        ...first,
        stays,
        sourceRows: [
          ...new Set(members.flatMap((member) => member.sourceRows)),
        ],
      });
      index = lastIndex;
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      errors.push(error.message);
      index = lastIndex;
    }
  }
  if (errors.length) return fail(errors.join('\n'));
  if (!result.length) return fail('فایل قیمت خالی است.');
  return result;
}

/** Explicit two-hotel template: one package row, one price, separate hotel nights. */
function parseDedicatedFloatingRows(
  workbook: FloatingCell[][],
  options: FloatingTourImportOptions,
  tour: TourPackageInputV1,
  hotels: FloatingHotelReference[],
  previous: FloatingTourSaleRow[],
) {
  if (!options.combined || !tour.details?.isCombined)
    return fail('قالب ترکیبی فقط برای تور ترکیبی مجاز است.');
  const headers = workbook[0]!.map((c) => c.value.toLowerCase().trim());
  if (new Set(headers).size !== headers.length)
    return fail('ستون تکراری در فایل مجاز نیست.');
  const result: FloatingTourSaleRow[] = [];
  const errors: string[] = [];
  const identities = new Set<string>();
  const baseHeaders = [
    'departure_date',
    'hotel_name',
    'loc',
    'room',
    'service',
    'dbl',
    'sgl',
    'extra',
    'chd w bed',
    'child no bed',
    'infant',
    'flight per person',
    'flight child w bed',
  ];
  for (let i = 1; i < workbook.length; i++) {
    if (!workbook[i]!.some((cell) => cell?.value)) continue;
    try {
      const fields = Object.fromEntries(
        headers.map((h, j) => [h, workbook[i]![j]]),
      );
      const nights = [1, 2].map((n) => Number(fields[`nights_${n}`]?.value));
      if (
        options.destinationNights &&
        JSON.stringify(nights) !== JSON.stringify(options.destinationNights)
      )
        return fail(
          `Row ${i + 1}: شب‌های فایل باید با شب‌های مقصدهای فرم برابر باشد.`,
        );
      if (
        nights.some((n) => !Number.isSafeInteger(n) || n < 1) ||
        nights[0]! + nights[1]! !== options.nights
      )
        return fail(
          `Row ${i + 1}: مجموع شب‌های دو هتل باید با تعداد شب بازه برابر باشد.`,
        );
      const selected = [1, 2].map((n) => {
        const found = matchHotels(fields[`hotel_name_${n}`], hotels);
        if (found.length !== 1)
          return fail(`Row ${i + 1}: نام هتل یافت نشد یا مبهم است.`);
        return found[0]!;
      });
      const combinedDefinition = {
        ...tour,
        details: {
          ...tour.details,
          version: 1 as const,
          destinations: selected.map((h, n) => ({
            cityId: h.cityId,
            nights: nights[n]!,
          })),
        },
      };
      const controls = [
        'dbl',
        'sgl',
        'extra',
        'chd w bed',
        'child no bed',
        'infant',
      ].map((g) => `add_flight_${g}`);
      for (const key of controls)
        if (
          fields[key]?.value &&
          !['yes', 'no'].includes(fields[key]!.value.toLowerCase())
        )
          return fail(`Row ${i + 1}: ${key}: YES / NO`);
      const columns = [...baseHeaders, 'commission', ...controls];
      const blank: FloatingCell = { value: '', format: '', numeric: false };
      const paired = [
        columns.map((value) => ({ ...blank, value })),
        ...[1, 2].map((n) =>
          columns.map(
            (key) =>
              fields[
                (
                  {
                    hotel_name: `hotel_name_${n}`,
                    loc: `loc_${n}`,
                    room: `room_${n}`,
                    service: `service_${n}`,
                  } as Record<string, string>
                )[key] ?? key
              ] ?? blank,
          ),
        ),
      ];
      const row = parseFloatingRows(
        paired,
        options,
        combinedDefinition,
        hotels,
        previous,
        [i + 1, i + 1],
      )[0]!;
      const key = JSON.stringify([
        row.startsOn,
        row.stays.map((s) => [s.hotelId, floatingHotelKey(s.room)]),
      ]);
      if (identities.has(key))
        return fail(`Row ${i + 1}: ترکیب هتل و اتاق تکراری است.`);
      identities.add(key);
      result.push({ ...row, sourceRows: [i + 1] });
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      errors.push(error.message);
    }
  }
  if (errors.length) return fail(errors.join('\n'));
  if (!result.length) return fail('فایل قیمت خالی است.');
  return result;
}
