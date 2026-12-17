import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import type { FloatingTourSaleRow } from '@nora/contracts';
import {
  excelBannerPeriods,
  excelPackageGeneratorData,
} from './excel-package-generator-data';

const tour = {
  id: 'tour',
  name: 'آنتالیا',
  details: {
    version: 1 as const,
    services: 'TRANSFER / HOTEL',
    refundRules: 'Saved terms',
  },
};
const row: FloatingTourSaleRow = {
  sourceRows: [4],
  startsOn: '2027-01-01',
  endsOn: '2027-01-08',
  nights: 7,
  stays: [
    {
      hotelId: 'hotel',
      hotelName: 'HOTEL ONE',
      cityId: 'city',
      room: 'Standard',
      service: 'UALL',
      location: 'Lara',
      nights: 7,
    },
  ],
  prices: {
    double: [
      { currency: 'IRR', amount: '9007199254740993' },
      { currency: 'EUR', amount: '123.4567' },
    ],
    single: [{ currency: 'EUR', amount: '220' }],
    extra: [{ currency: 'EUR', amount: '50' }],
    childBed: [{ currency: 'EUR', amount: '40' }],
    childNoBed: [{ currency: 'EUR', amount: '0' }],
    infant: [{ currency: 'IRR', amount: '1000000' }],
  },
  commission: [{ currency: 'EUR', amount: 'SECRET-COMMISSION' }],
};
const bridge = () => {
  const context = {
    structuredClone,
    window: {} as {
      PackagePricingBridge?: {
        normalize: (v: unknown) => {
          priceKeys: string[];
          priceLabels: Record<string, string>;
          date: string;
          template: string;
          services: string;
          groups: Array<{
            hotels: Array<{ hotel: string; service: string }>;
            prices: Record<
              string,
              { parts: Array<{ amount: string; currencyCode: string }> }
            >;
          }>;
        };
        bannerModel: (v: unknown) => {
          fields: Record<string, string>;
          hotels: Array<{
            name: string;
            photo: string;
            price: { parts: Array<{ amount: string; currencyCode: string }> };
          }>;
        } | null;
        bannerPrice: (v: unknown) => string;
      };
    },
  };
  runInNewContext(
    readFileSync(
      resolve(process.cwd(), 'public/package-generator/pricing-bridge.js'),
      'utf8',
    ),
    context,
  );
  return context.window.PackagePricingBridge!;
};

it.each([
  ['Singapore', 'سنگاپور', 'kuala-singapore-niyayesh'],
  ['Penang', 'پنانگ', 'kuala-penang-niyayesh'],
  ['لنکاوی', 'لنکاوی', 'kuala-langkawi-niyayesh'],
])(
  'keeps Kuala Lumpur first in the paired poster for %s',
  (city, name, template) => {
    const stay = row.stays[0]!;
    const source: FloatingTourSaleRow = {
      ...row,
      stays: [
        {
          ...stay,
          hotelName: 'Singapore Hotel',
          location: city,
          nights: 3,
          starRating: 4,
        },
        {
          ...stay,
          hotelName: 'Kuala Hotel',
          location: 'Kuala Lumpur',
          nights: 4,
          starRating: 5,
        },
      ],
      prices: {
        double: [{ currency: 'USD', amount: '760' }],
        childNoBed: [{ currency: 'USD', amount: '540' }],
      },
      commission: [{ currency: 'IRR', amount: '80000000' }],
    };
    const data = excelPackageGeneratorData(
      { ...tour, name: `${name} + کوالالامپور` },
      [source],
      'combined',
    )!;
    expect(data.template).toBe(template);
    expect(data.duration).toBe(`4 شب کوالالامپور + 3 شب ${name}`);
    expect(data.groups[0]!.hotels.map((hotel) => hotel.hotel)).toEqual([
      'Kuala Hotel',
      'Singapore Hotel',
    ]);
    expect(data.groups[0]!.hotels.map((hotel) => hotel.stars)).toEqual([
      '5*',
      '4*',
    ]);
    expect(data.groups[0]!.prices.small!.parts).toEqual([
      { amount: '540', currencyCode: 'USD' },
    ]);
    expect(bridge().normalize(data).groups[0]!.hotels).toHaveLength(2);
  },
);

describe('Excel sale prices to the shared package generator', () => {
  it('seeds image banners with only the selected exact sale price, without sample hotels or commissions', () => {
    const api = bridge();
    const data = excelPackageGeneratorData(tour, [row], 'banner')!;
    const banner = api.bannerModel(api.normalize(data))!;
    expect(banner.hotels.map((h) => h.name)).toEqual(['HOTEL ONE']);
    expect(banner.hotels[0]?.photo).toBe('');
    expect(banner.fields.city).toBe(tour.name);
    expect(api.bannerPrice(banner.hotels[0]!.price)).toBe(
      '9,007,199,254,740,993 ریال + 123.4567 €',
    );
    const child = api.bannerModel(
      api.normalize({ ...data, bannerPriceKey: 'small' }),
    )!;
    expect(api.bannerPrice(child.hotels[0]!.price)).toBe('0 €');
    expect(child.fields.tagline).toContain('کودک بدون تخت');
    expect(JSON.stringify(banner)).not.toContain('SECRET');
    expect(api.bannerModel({ saleTableOnly: false })).toBeNull();
  });
  it('transfers all per-person columns without dividing, rounding, adding flight costs or exposing commissions', () => {
    const data = excelPackageGeneratorData(tour, [row], 'tour:dated:1')!;
    const output = bridge().normalize(data);
    expect(output.priceKeys).toEqual([
      'double',
      'single',
      'extra',
      'child',
      'small',
      'infant',
    ]);
    expect(output.priceLabels.small).toBe('کودک بدون تخت');
    expect(output.groups[0]!.prices.double!.parts).toEqual([
      { amount: '9007199254740993', currencyCode: 'IRR' },
      { amount: '123.4567', currencyCode: 'EUR' },
    ]);
    expect(output.groups[0]!.prices.small!.parts[0]!.amount).toBe('0');
    expect(output.template).toBe('antalya-niyayesh');
    expect(output.services).toBe('TRANSFER / HOTEL');
    expect(JSON.stringify(output)).not.toContain('SECRET');
    expect(JSON.stringify(output)).not.toContain('purchase');
  });
  it('preserves ordered combined hotels and their own nights, without repeating prices', () => {
    const combined = {
      ...row,
      stays: [
        { ...row.stays[0]!, nights: 3 },
        {
          ...row.stays[0]!,
          hotelId: 'two',
          hotelName: 'HOTEL TWO',
          room: 'Suite',
          service: 'BB',
          nights: 4,
        },
      ],
    };
    const data = excelPackageGeneratorData(
      { ...tour, name: 'Combined tour' },
      [combined],
      'combined',
    )!;
    const output = bridge().normalize(data);
    expect(output.template).toBe('combined');
    expect(output.groups).toHaveLength(1);
    expect(output.groups[0]!.hotels.map((h) => h.hotel)).toEqual([
      'HOTEL ONE',
      'HOTEL TWO',
    ]);
    expect(output.groups[0]!.hotels[0]!.service).toContain('3 شب');
    expect(output.groups[0]!.hotels[1]!.service).toContain('4 شب');
    expect(output.groups[0]!.prices.double!.parts[0]!.amount).toBe(
      '9007199254740993',
    );
  });
  it('never mixes dates/night counts and only exports active, populated price rows', () => {
    const next = { ...row, startsOn: '2027-02-01', endsOn: '2027-02-08' };
    expect(
      excelBannerPeriods([
        row,
        { ...row, stays: [{ ...row.stays[0]!, hotelName: 'OTHER' }] },
        next,
        { ...row, salesStopped: true },
        { ...row, prices: {} },
      ]).map((p) => p.length),
    ).toEqual([2, 1]);
    expect(excelPackageGeneratorData(tour, [row, next], 'bad')).toBeNull();
    expect(
      excelPackageGeneratorData(
        tour,
        [{ ...row, salesStopped: true }],
        'stopped',
      ),
    ).toBeNull();
  });
  it('exports monthly periods without inventing calendar dates and leaves missing columns empty', () => {
    const monthlyRow = {
      ...row,
      startsOn: null,
      endsOn: null,
      prices: { double: row.prices.double! },
    };
    const data = excelPackageGeneratorData(tour, [monthlyRow], 'monthly', {
      calendar: 'PERSIAN',
      months: [1, 2],
      rows: [monthlyRow],
    })!;
    const output = bridge().normalize(data);
    expect(output.date).toContain('ویژه ماه');
    expect(output.date).not.toContain('null');
    expect(output.priceKeys).toEqual(['double']);
    const mixed = bridge().normalize(
      excelPackageGeneratorData(
        tour,
        [row, { ...monthlyRow, startsOn: row.startsOn, endsOn: row.endsOn }],
        'missing',
      ),
    );
    expect(mixed.groups[1]!.prices.single!.parts).toEqual([]);
  });
  it('validates the iframe data boundary for sale columns, decimal precision and hotel text', () => {
    const data = excelPackageGeneratorData(tour, [row], 'valid')!;
    expect(() =>
      bridge().normalize({ ...data, priceKeys: ['purchase'] }),
    ).toThrow();
    expect(() =>
      bridge().normalize({ ...data, priceKeys: ['double', 'double'] }),
    ).toThrow();
    expect(() =>
      bridge().normalize({
        ...data,
        groups: [{ ...data.groups[0], hotels: [] }],
      }),
    ).toThrow();
    expect(() =>
      bridge().normalize({
        ...data,
        groups: [
          {
            ...data.groups[0],
            prices: {
              double: { parts: [{ amount: '1e9', currencyCode: 'IRR' }] },
            },
          },
        ],
      }),
    ).toThrow();
  });
});
