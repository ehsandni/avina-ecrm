import { browserDisplayLanguage } from '@/i18n/language';
import { translateUiText } from '@/i18n/translate';
// Stored ZIP and inline-string OOXML based on the existing repository workbook codec.
const encoder = new TextEncoder();
function escapeXml(value: string) {
  return [...value]
    .filter((character) => {
      const code = character.codePointAt(0)!;
      return code >= 32 || code === 9 || code === 10 || code === 13;
    })
    .join('')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function joinBytes(parts: readonly Uint8Array[]) {
  const output = new Uint8Array(
    parts.reduce((total, part) => total + part.byteLength, 0),
  );
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function zipStored(entries: readonly { name: string; content: string }[]) {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = encoder.encode(entry.content);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, localOffset, true);
    central.set(name, 46);
    centralParts.push(central);
    localOffset += local.length + data.length;
  }

  const locals = joinBytes(localParts);
  const central = joinBytes(centralParts);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, central.length, true);
  endView.setUint32(16, locals.length, true);
  return joinBytes([locals, central, end]);
}

function columnName(index: number) {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    value -= 1;
    name = String.fromCharCode(65 + (value % 26)) + name;
    value = Math.floor(value / 26);
  }
  return name;
}

type XlsxOptions = { layout?: 'hotel-rates' | 'flight-purchases' };
export const hotelRateColumnColors = [
  ['1D4ED8', 'EFF6FF'],
  ['0F766E', 'F0FDFA'],
  ['6D28D9', 'F5F3FF'],
  ['0369A1', 'F0F9FF'],
  ['B45309', 'FFFBEB'],
  ['475569', 'F8FAFC'],
  ['15803D', 'F0FDF4'],
  ['0E7490', 'ECFEFF'],
] as const;
function workbookStylesXml({ layout }: XlsxOptions) {
  const hotel = layout === 'hotel-rates';
  const headerColor =
    layout === 'flight-purchases' ? hotelRateColumnColors[0][0] : '10386B';
  const colors = hotel ? hotelRateColumnColors : [[headerColor, 'FFFFFF']];
  const fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    ...[1, 0].flatMap((shade) =>
      colors.map(
        (colors) =>
          `<fill><patternFill patternType="solid"><fgColor rgb="FF${colors[shade]!}"/><bgColor indexed="64"/></patternFill></fill>`,
      ),
    ),
  ];
  const xfs = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    ...[0, 1].flatMap((header) =>
      colors.map((_, index) => {
        const alignment = hotel
          ? `horizontal="left" readingOrder="1"${header ? ' wrapText="1"' : ''}`
          : `horizontal="${header ? 'center' : 'general'}" wrapText="1"`;
        return `<xf numFmtId="0" fontId="${header}" fillId="${2 + header * colors.length + index}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" ${alignment}/></xf>`;
      }),
    ),
  ];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><color rgb="FF0F172A"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
function worksheetXml(
  rows: readonly (readonly string[])[],
  options: XlsxOptions,
) {
  const hotel = options.layout === 'hotel-rates';
  const displayRows =
    hotel && rows.length === 1
      ? [...rows, ...Array.from({ length: 30 }, () => rows[0]!.map(() => ''))]
      : rows;
  const language = browserDisplayLanguage();
  const headers = (rows[0] ?? []).map((value) =>
    hotel ? value : translateUiText(value, language),
  );
  const templateWidths = [36, 20, 16, 30, 12, 12];
  const widths = headers.map((header, index) => {
    if (hotel) return templateWidths[index] ?? 22;
    // Allow room for the filter arrow and wrap long names instead of widening
    // the whole sheet to fit a single entry.
    let width = Math.max(20, Math.ceil(header.length * 1.2) + 5);
    for (const row of rows) {
      width = Math.max(width, Math.ceil((row[index]?.length ?? 0) * 1.2) + 3);
      if (width >= 46) break;
    }
    return Math.min(46, width);
  });
  const body = displayRows
    .map((row, rowIndex) => {
      const header = rowIndex === 0;
      const cells = (header ? headers : row).map((value, index) => {
        const style = hotel
          ? 1 +
            (index % hotelRateColumnColors.length) +
            (header ? hotelRateColumnColors.length : 0)
          : header
            ? 2
            : 1;
        return `<c r="${columnName(index)}${rowIndex + 1}" s="${style}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
      });
      const height = header ? 32 : hotel ? 22 : 0;
      return `<row r="${rowIndex + 1}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells.join('')}</row>`;
    })
    .join('');
  const columns = widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1" style="${hotel ? 1 + (index % hotelRateColumnColors.length) : 1}"/>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" rightToLeft="${hotel || language === 'en' ? '0' : '1'}"${hotel ? ' showGridLines="0"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:${columnName(Math.max(0, (rows[0]?.length ?? 1) - 1))}${displayRows.length}"/></worksheet>`;
}

export function createReservationXlsx(
  rows: readonly (readonly string[])[],
  options: XlsxOptions = {},
) {
  return zipStored([
    {
      name: '[Content_Types].xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Reservations" sheetId="1" r:id="rId1"/></sheets></workbook>',
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: 'xl/worksheets/sheet1.xml', content: worksheetXml(rows, options) },
    { name: 'xl/styles.xml', content: workbookStylesXml(options) },
  ]);
}
