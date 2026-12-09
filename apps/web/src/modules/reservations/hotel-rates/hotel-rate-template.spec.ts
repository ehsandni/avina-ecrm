import { expect, it } from 'vitest';
import { createHotelRateTemplate } from './hotel-rate-template';
import { unzipWorkbook } from '@/modules/organizations/model/organization-xlsx';
import { parsePackageHotelMatrix } from './package-hotel-excel';

it('exports an LTR, colored hotel template with literal import headers and empty input rows', async () => {
  const bytes = createHotelRateTemplate();
  const files = await unzipWorkbook(bytes.buffer as ArrayBuffer);
  const sheet = files.get('xl/worksheets/sheet1.xml')!;
  const styles = files.get('xl/styles.xml')!;
  expect(sheet).toContain('rightToLeft="0"');
  expect(sheet).toContain('state="frozen"');
  expect(sheet).toContain('HOTEL NAME');
  expect(sheet).toContain('09 dec 5 night');
  expect(sheet).not.toContain('<f>');
  expect(styles).toContain('horizontal="left"');
  expect(styles).toContain('patternType="solid"');
  expect(files.get('xl/_rels/workbook.xml.rels')).toContain(
    'relationships/styles',
  );
  expect(files.get('[Content_Types].xml')).toContain(
    'spreadsheetml.styles+xml',
  );
  const firstRow = /<row r="1"[^>]*>([\s\S]*?)<\/row>/.exec(sheet)![1]!;
  const headers = [...firstRow.matchAll(/<t>([^<]*)<\/t>/g)].map(
    (match) => match[1]!,
  );
  const input = [
    headers,
    ['Example Hotel', 'Lara', '5*/BB', 'Standard', '1.5', 'EUR', '100', '110'],
  ];
  expect(parsePackageHotelMatrix(input, new Date('2026-12-09')).issues).toEqual(
    [],
  );
});
