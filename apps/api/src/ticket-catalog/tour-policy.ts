import { BadRequestException } from '@nestjs/common';
import * as Joi from 'joi';
import type { TourDepartureInputV1, TourPackageInputV1 } from '@nora/contracts';

const id = Joi.string().guid();
const date = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const copy = (max = 5000) => Joi.string().trim().max(max);
const money = Joi.object({
  amount: Joi.string()
    .pattern(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/)
    .required(),
  currency: Joi.string()
    .valid(
      'IRT',
      'IRR',
      'USD',
      'EUR',
      'TRY',
      'RUB',
      'GEL',
      'GBP',
      'AED',
      'CNY',
      'JPY',
      'CAD',
      'AUD',
      'AZN',
      'AMD',
      'KZT',
      'SAR',
      'QAR',
      'KWD',
      'OMR',
      'CHF',
    )
    .required(),
});
const detailsSchema = Joi.object({
  version: Joi.number().valid(1).default(1),
  summary: copy(500),
  description: copy(),
  requiredDocuments: copy(),
  services: copy(),
  installmentTerms: copy(),
  refundRules: copy(),
  originAirportCode: Joi.string().pattern(/^[A-Z]{3}$/),
  destinationAirportCode: Joi.string().pattern(/^[A-Z]{3}$/),
  isFloating: Joi.boolean(),
  isCombined: Joi.boolean(),
  destinations: Joi.array()
    .min(2)
    .max(10)
    .items(
      Joi.object({
        cityId: id.required(),
        nights: Joi.number().integer().min(1).max(365),
      }),
    ),
  rating: Joi.number().min(0).max(5),
  transport: Joi.string().valid('FLIGHT', 'TRAIN'),
  ticketIncluded: Joi.boolean(),
  airlineName: copy(160),
  basePrice: money,
  flightPrice: money,
  imageDocumentId: id,
  itinerary: Joi.array()
    .max(100)
    .items(
      Joi.object({
        kind: Joi.string().valid(
          'START',
          'TRANSPORT',
          'TRANSIT',
          'STAY',
          'EVENT',
          'END',
        ),
        title: copy(160),
        location: copy(160),
        stayDays: Joi.number().integer().min(0).max(366),
        startTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/),
        durationMinutes: Joi.number().integer().min(0).max(527040),
        transport: copy(100),
        cabinClass: copy(100),
        baggageKg: Joi.number().min(0).max(1000),
        description: copy(2000),
      }),
    ),
});
const packageSchema = Joi.object({
  publicationStatus: Joi.string().valid('DRAFT', 'PUBLISHED'),
  name: Joi.string().trim().min(1).max(160).required(),
  originId: id.allow('').default(''),
  destinationId: id.allow('').default(''),
  hotelIds: Joi.array().items(id).unique().max(30).default([]),
  insuranceId: id,
  transferOutbound: Joi.boolean().default(false),
  transferReturn: Joi.boolean().default(false),
  visa: Joi.boolean().default(false),
  cityTour: Joi.boolean(),
  tourGuide: Joi.boolean(),
  details: detailsSchema,
});
const departureSchema = Joi.object({
  packageId: id.required(),
  packageVersion: Joi.number().integer().min(1).required(),
  startsOn: date.required(),
  endsOn: date.required(),
  outboundOfferId: id.required(),
  returnOfferId: id.invalid(Joi.ref('outboundOfferId')),
});

function normalizeTourDefinition(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const value = structuredClone(input) as Record<string, unknown>;
  const clean = (record: Record<string, unknown>, keys: readonly string[]) => {
    for (const key of keys) {
      if (typeof record[key] !== 'string') continue;
      record[key] = record[key].trim();
      if (record[key] === '') delete record[key];
    }
  };
  if (typeof value.name === 'string') value.name = value.name.trim();
  clean(value, ['originId', 'destinationId', 'insuranceId']);
  const details = value.details;
  if (details && typeof details === 'object' && !Array.isArray(details)) {
    const fields = details as Record<string, unknown>;
    // Older clients may send a package-wide duration; departures define their own dates.
    delete fields.durationDays;
    clean(fields, [
      'summary',
      'description',
      'requiredDocuments',
      'services',
      'installmentTerms',
      'refundRules',
      'originAirportCode',
      'destinationAirportCode',
      'airlineName',
      'imageDocumentId',
      'transport',
      'rating',
    ]);
    if (Array.isArray(fields.itinerary))
      for (const step of fields.itinerary) {
        if (!step || typeof step !== 'object' || Array.isArray(step)) continue;
        clean(step, [
          'kind',
          'title',
          'location',
          'startTime',
          'transport',
          'cabinClass',
          'description',
          'stayDays',
          'durationMinutes',
          'baggageKg',
        ]);
      }
  }
  return value;
}

export function validateTourPackage(input: unknown): TourPackageInputV1 {
  const result = packageSchema.validate(normalizeTourDefinition(input), {
    convert: false,
  });
  if (result.error) {
    const path = result.error.details[0]?.path ?? [];
    const labels: Record<string, string> = {
      name: 'عنوان تور',
      originId: 'شهر مبدأ',
      destinationId: 'شهر مقصد',
      hotelIds: 'هتل‌های تور',
      insuranceId: 'بیمه تور',
      basePrice: 'قیمت پایه و ارز پکیج',
      flightPrice: 'هزینه جداگانه پرواز و ارز',
      itinerary: 'برنامه سفر (ساعت HH:mm و مدت مثبت)',
      originAirportCode: 'کد سه‌حرفی فرودگاه مبدأ',
      rating: 'امتیاز تور (۰ تا ۵)',
      imageDocumentId: 'تصویر تور',
    };
    const label =
      path[0] === 'details'
        ? (labels[String(path[1])] ?? 'مشخصات تکمیلی تور')
        : (labels[String(path[0])] ?? 'نام، مسیر و خدمات تور');
    throw new BadRequestException(`${label} را بررسی کنید.`);
  }
  const value = structuredClone(result.value) as TourPackageInputV1;
  if (value.originId && value.originId === value.destinationId)
    throw new BadRequestException('شهر مبدأ و مقصد باید متفاوت باشند.');
  if (value.hotelIds.length && !value.destinationId)
    throw new BadRequestException(
      'برای انتخاب هتل، شهر مقصد تور را مشخص کنید.',
    );
  const stays = value.details?.destinations;
  if (
    stays &&
    (!value.details?.isCombined ||
      stays[0]?.cityId !== value.destinationId ||
      new Set(stays.map((s) => s.cityId)).size !== stays.length ||
      stays.reduce((n, s) => n + (s.nights ?? 0), 0) > 365)
  )
    throw new BadRequestException(
      'مقصد اول، مقصدهای متفاوت و تعداد شب اقامت تور ترکیبی را بررسی کنید.',
    );
  for (const key of ['basePrice', 'flightPrice'] as const) {
    const price = value.details?.[key];
    if (price?.currency !== 'IRT') continue;
    // Toman is an input/display unit, never a second ledger currency.
    const [whole, fraction = ''] = price.amount.split('.');
    const scaled = BigInt(whole! + fraction.padEnd(4, '0')) * 10n;
    const integer = (scaled / 10000n).toString();
    if (integer.length > 15)
      throw new BadRequestException('مبلغ ریالی بیش از سقف مجاز است.');
    const decimal = (scaled % 10000n)
      .toString()
      .padStart(4, '0')
      .replace(/0+$/, '');
    price.amount = integer + (decimal ? `.${decimal}` : '');
    price.currency = 'IRR';
  }
  return value;
}

export function validateTourDeparture(
  input: unknown,
  now = new Date(),
): TourDepartureInputV1 {
  const result = departureSchema.validate(input, { convert: false });
  if (result.error)
    throw new BadRequestException('تاریخ و بلیت نوبت تور را کامل کنید.');
  const value = result.value as TourDepartureInputV1;
  for (const raw of [value.startsOn, value.endsOn]) {
    const parsed = new Date(`${raw}T00:00:00.000Z`);
    if (
      !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== raw
    )
      throw new BadRequestException('تاریخ برگزاری معتبر نیست.');
  }
  if (
    value.endsOn < value.startsOn ||
    value.startsOn <
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Tehran',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now)
  )
    throw new BadRequestException(
      'بازه برگزاری باید در آینده و پایان آن پس از شروع باشد.',
    );
  return value;
}

/** Dates remain attached to their own pair of offers, including during retries. */
export function validatePricePeriods(raw: unknown) {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 50)
    throw new BadRequestException('برای قیمت مشترک، ۲ تا ۵۰ بازه انتخاب کنید.');
  const rows = raw.map((item) =>
    validateTourDeparture(item, new Date('1900-01-01T00:00:00Z')),
  );
  const first = rows[0]!;
  const length = (r: TourDepartureInputV1) =>
    Date.parse(r.endsOn) - Date.parse(r.startsOn);
  if (
    length(first) <= 0 ||
    rows.some(
      (r) =>
        !r.returnOfferId ||
        r.packageId !== first.packageId ||
        r.packageVersion !== first.packageVersion ||
        length(r) !== length(first),
    ) ||
    new Set(rows.map((r) => r.startsOn)).size !== rows.length ||
    new Set(rows.flatMap((r) => [r.outboundOfferId, r.returnOfferId])).size !==
      2 * rows.length
  )
    throw new BadRequestException(
      'تاریخ‌های رفت باید متفاوت و تعداد شب‌ها یکسان باشد. برای هر بازه بلیت رفت و برگشت جدا انتخاب کنید.',
    );
  return rows.sort((a, b) => a.startsOn.localeCompare(b.startsOn));
}
