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
function stylesXml(columnColors: readonly (readonly [string, string])[]) {
  const fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    ...[1, 0].flatMap((shade) =>
      columnColors.map(
        (colors) =>
          `<fill><patternFill patternType="solid"><fgColor rgb="FF${colors[shade]!}"/><bgColor indexed="64"/></patternFill></fill>`,
      ),
    ),
  ];
  const xfs = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    ...[0, 1].flatMap((header) =>
      columnColors.map(
        (_, index) =>
          `<xf numFmtId="0" fontId="${header}" fillId="${2 + header * columnColors.length + index}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"${columnColors.length > 1 ? ' readingOrder="1"' : ''}${header ? ' wrapText="1"' : ''}/></xf>`,
      ),
    ),
  ];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><color rgb="FF0F172A"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
function worksheetXml(
  rows: readonly (readonly string[])[],
  options: XlsxOptions,
) {
  const hotel = options.layout === 'hotel-rates';
  const flights = options.layout === 'flight-purchases';
  const displayRows =
    hotel && rows.length === 1
      ? [...rows, ...Array.from({ length: 30 }, () => rows[0]!.map(() => ''))]
      : rows;
  const body = displayRows
    .map(
      (row, rowIndex) =>
        `<row r="${rowIndex + 1}"${hotel || flights ? ` ht="${rowIndex === 0 ? 32 : 22}" customHeight="1"` : ''}>${row
          .map(
            (value, columnIndex) =>
              `<c r="${columnName(columnIndex)}${rowIndex + 1}"${hotel ? ` s="${1 + (columnIndex % 8) + (rowIndex === 0 ? 8 : 0)}"` : flights && rowIndex === 0 ? ' s="2"' : ''} t="inlineStr"><is><t>${escapeXml(rowIndex === 0 && !hotel ? translateUiText(value, browserDisplayLanguage()) : value)}</t></is></c>`,
          )
          .join('')}</row>`,
    )
    .join('');
  const widths = [36, 20, 16, 30, 12, 12];
  const columns = hotel
    ? (rows[0] ?? [])
        .map(
          (_, index) =>
            `<col min="${index + 1}" max="${index + 1}" width="${widths[index] ?? 22}" customWidth="1" style="${1 + (index % 8)}"/>`,
        )
        .join('')
    : '<col min="1" max="2" width="22" customWidth="1"/><col min="3" max="3" width="35" customWidth="1"/><col min="4" max="20" width="20" customWidth="1"/>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" rightToLeft="${hotel || browserDisplayLanguage() === 'en' ? '0' : '1'}"${hotel ? ' showGridLines="0"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:${columnName(Math.max(0, (rows[0]?.length ?? 1) - 1))}${displayRows.length}"/></worksheet>`;
}

export function createReservationXlsx(
  rows: readonly (readonly string[])[],
  options: XlsxOptions = {},
) {
  const columnColors =
    options.layout === 'hotel-rates'
      ? hotelRateColumnColors
      : options.layout === 'flight-purchases'
        ? [hotelRateColumnColors[0]]
        : undefined;
  return zipStored([
    {
      name: '[Content_Types].xml',
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${columnColors ? '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' : ''}</Types>`,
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
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>${columnColors ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' : ''}</Relationships>`,
    },
    { name: 'xl/worksheets/sheet1.xml', content: worksheetXml(rows, options) },
    ...(columnColors
      ? [{ name: 'xl/styles.xml', content: stylesXml(columnColors) }]
      : []),
  ]);
}
