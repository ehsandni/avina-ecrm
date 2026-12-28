import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

function output() {
  const context = {
    fflate: {
      strToU8: (value: string) => value,
      zipSync: (files: Record<string, string>) => files,
    },
    CharterExport: undefined as unknown as {
      workbook: (
        groups: unknown[],
        cards: unknown,
        unit: string,
        details: unknown,
      ) => Record<string, string>;
    },
  };
  runInNewContext(
    readFileSync('public/package-generator/charter-export.js', 'utf8'),
    context,
  );
  return context.CharterExport.workbook(
    [
      {
        hotels: [
          {
            hotel: 'Hotel A',
            city: 'Lara',
            room: 'Standard',
            service: 'UALL',
            stars: '5*',
          },
          {
            hotel: 'Hotel B',
            city: 'Belek',
            room: 'Suite',
            service: 'BB',
            stars: '4*',
          },
        ],
        prices: {
          double: {
            parts: [
              { amount: '12345.67', currencyCode: 'EUR' },
              { amount: '9007199254740993', currencyCode: 'IRR' },
            ],
          },
          single: { value: '23456', unit: 'USD' },
        },
      },
    ],
    {},
    'IRR',
    {
      outboundAt: '2027-01-01T21:00:00Z',
      returningAt: '2027-01-08T02:05:00Z',
      startsOn: '2027-01-02',
      nights: '6',
    },
  )['xl/worksheets/sheet1.xml']!;
}
describe('charter workbook export', () => {
  it('keeps combination merges, location and service stars with exact grouped prices and currency symbols', () => {
    const sheet = output();
    expect(sheet).toContain('Lara');
    expect(sheet).toContain('Belek');
    expect(sheet).toContain('5* · UALL');
    expect(sheet).toContain('4* · BB');
    expect(sheet).toContain('12,345.67 € + 9,007,199,254,740,993 IRR');
    expect(sheet).toContain('23,456 $');
    expect(sheet).toContain('mergeCell ref="E2:E3"');
  });
  it('places trip metadata after two empty rows without adding hotel entries', () => {
    const sheet = output();
    expect(sheet).toContain('<row r="6"');
    expect(sheet).not.toContain('<row r="4"');
    expect(sheet).not.toContain('<row r="5"');
    expect(sheet).toContain('تاریخ و ساعت حرکت');
    expect(sheet).toContain('تاریخ و ساعت برگشت');
    expect(sheet).toContain('تاریخ شروع پکیج و تعداد شب');
    expect(sheet).toContain('۰۰:۳۰');
    expect(sheet).toContain('۰۵:۳۵');
    expect(sheet).toContain('6 شب');
    expect(sheet).toContain('<c r="A6" s="2" t="inlineStr"><is><t></t>');
  });
});
