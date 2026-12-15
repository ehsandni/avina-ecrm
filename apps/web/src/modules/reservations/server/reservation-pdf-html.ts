import { roomChildCounts } from '../model/reservation-form';
import { reservationDirectionLabel } from '../model/reservation-direction-label';
import { sharedHotelSupplierTables } from '../model/shared-hotel-supplier-tables';
import { sharedHotelSupplierScopes } from '../model/shared-hotel-supplier-form';
import {
  supplierPassengerWidths,
  supplierRoomPriceWidths,
} from '../model/supplier-form-layout';
import { supplierPriceTableData } from '../model/supplier-form-prices';
import { voucherPdfHtml } from './voucher-pdf-html';
import { reservationFormFooterHtml } from '../model/reservation-form-footer';

import { supplierFormData, voucherFormData } from '../model/voucher-settings';
import {
  reservationPassengerPages,
  reservationRoomAppendices,
  type ReservationFormIntake,
  type ReservationFormReferences,
} from '../model/reservation-form';
const escape = (value: unknown) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
export function reservationPdfHtml(
  intake: ReservationFormIntake,
  refs: ReservationFormReferences,
  logo: string,
  css: string,
  voucher = false,
  origin = '',
  publicDocumentUrl?: string,
  localizeTemplate: (html: string) => string = (html) => html,
) {
  if (voucher)
    return localizeTemplate(
      voucherPdfHtml(intake, refs, logo, css, true, origin, publicDocumentUrl),
    );
  const settings = voucher
    ? intake.workflow.voucherSettings
    : intake.workflow.supplierFormSettings;
  const withLetterhead = settings?.flags.withLetterhead !== false;
  if (
    withLetterhead &&
    !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)
  )
    throw new Error('PDF_LOGO_INVALID');
  const data = voucher
    ? voucherFormData(intake, refs)
    : supplierFormData(intake, refs);
  const pages = voucher
    ? reservationPassengerPages(
        data.passengers,
        settings
          ? Math.max(
              6,
              8 - Math.ceil(Object.values(settings.text).join('').length / 350),
            )
          : 10,
      )
    : [data.passengers];
  const heading = (n: string, title: string, note: string) =>
    `<div class="heading"><b>${n}</b><strong>${title}</strong><span>${note}</span></div>`;
  const fields = (items: unknown[][], cls: string) =>
    `<div class="${cls}">${items.map(([k, v]) => `<div${k === 'ROOMS / NIGHTS' ? ' class="roomsNights"' : ''}><span>${escape(k)}</span><b dir="auto">${escape(v)}</b></div>`).join('')}</div>`;
  const table = (
    heads: string[],
    rows: unknown[][],
    extra = '',
    different: readonly boolean[] = [],
    widths: readonly number[] = [],
    emptyText?: string,
  ) => {
    const columns = widths.length
      ? `<colgroup>${widths.map((width) => `<col style="width:${width}%"/>`).join('')}</colgroup>`
      : '';
    const body =
      rows.length === 0 && emptyText !== undefined
        ? `<tr><td colspan="${heads.length}" dir="auto">${escape(emptyText)}</td></tr>`
        : rows
            .map((row, i) => {
              const cells = row.map((value, j) => {
                const changed =
                  different[i] &&
                  ['CHECK-IN', 'CHECK-OUT'].includes(heads[j] ?? '');
                return `<td${changed ? ' class="differentStay"' : ''} dir="auto">${escape(value)}</td>`;
              });
              return `<tr>${cells.join('')}</tr>`;
            })
            .join('');
    return `<table class="table ${extra}">${columns}<thead><tr>${heads.map((h) => `<th>${escape(h)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
  };
  const priceTable = (source: ReservationFormIntake) => {
    const { headers, rows } = supplierPriceTableData(source);
    return table(
      headers,
      rows,
      '',
      [],
      headers.length === supplierRoomPriceWidths.length
        ? supplierRoomPriceWidths
        : [],
    );
  };
  const roomAppendices =
    voucher && (!settings || settings.flags.hotel)
      ? reservationRoomAppendices(data.roomBreakdown)
      : [];
  const pageCount = pages.length + roomAppendices.length;
  let first = 0;
  const sheets = pages
    .map((people, index) => {
      const rows = people.map((p, i) => {
        return [
          String(first + i + 1).padStart(2, '0'),
          p.name,
          p.sex,
          p.age === 'CHD (2-6)'
            ? 'CHD 2-6'
            : p.age === 'CHD (6-12)'
              ? 'CHD 6-12'
              : p.age,
          ...(!voucher
            ? [
                p.outboundFlight ? '✓' : '-',
                p.returnFlight ? '✓' : '-',
                p.checkIn ?? '-',
                p.checkOut ?? '-',
                p.outboundTransfer ? '✓' : '-',
                p.returnTransfer ? '✓' : '-',
              ]
            : []),
          ...(voucher && data.passengers.some((p) => p.checkIn !== undefined)
            ? [p.checkIn ?? '—', p.checkOut ?? '—']
            : []),
        ];
      });
      first += people.length;
      return `<article class="page" dir="ltr" lang="en"><header class="${withLetterhead ? 'header' : 'plainHeader'}"><div><h1>${voucher ? 'HOTEL VOUCHER' : intake.supplierDocumentKind && intake.supplierDocumentKind !== 'HOTEL' ? 'TRANSFER FORM' : 'RESERVATION FORM'}</h1><p>TRAVEL SERVICES / HOTEL / TRANSFER / TOUR LEADER</p></div><div class="brand${intake.workflow.branding?.kind === 'OWN' && intake.workflow.branding.companyCode === 'JAHAN_BASTAN' ? ' jahanBrand' : ''}">${withLetterhead ? `<img class="${intake.workflow.branding?.kind === 'OWN' ? (intake.workflow.branding.companyCode === 'JAHAN_BASTAN' ? 'jahanLogo' : intake.workflow.branding.companyCode === 'GHESATI_RO' ? 'ghesatiLogo' : 'logo') : 'agencyLogo'}" src="${logo}" alt=""/>` : ''}</div></header>
    ${fields(
      [
        [voucher ? 'BOOKING NO.' : 'REQUEST NO.', data.request],
        ['SUPPLIER', data.supplier],

        [voucher ? 'BOOKING DATE' : 'DATE OF ISSUE', data.issueDate],
        ['SERVICES', data.services],
      ],
      'meta',
    )}
    ${
      settings?.flags.hotel === false
        ? ''
        : sharedHotelSupplierTables(intake, refs).length
          ? sharedHotelSupplierTables(intake, refs)
              .map(
                (section) =>
                  heading(section.code, section.title, section.note) +
                  table(
                    section.headers,
                    section.rows,
                    'sharedHotels',
                    [],
                    section.widths,
                  ),
              )
              .join('')
          : (voucher ? [intake] : sharedHotelSupplierScopes(intake))
              .map((hotelIntake) => {
                const data = voucher
                  ? voucherFormData(hotelIntake, refs)
                  : supplierFormData(hotelIntake, refs);
                return `    ${heading('03', 'HOTEL INFORMATION', 'Accommodation')}${table(
                  [
                    'HOTEL',
                    'CITY',
                    'STAR',
                    'SERVICE',
                    ...(!data.roomBreakdown.length ? ['ROOM TYPE'] : []),
                  ],
                  [
                    [
                      data.hotel,
                      data.destination,
                      data.stars,
                      data.meal,
                      ...(!data.roomBreakdown.length ? [data.roomType] : []),
                    ],
                  ],
                  'hotelInformation',
                )}
    ${
      data.roomBreakdown.length
        ? table(
            [
              'ROOM',
              'ROOM TYPE',
              'ADULTS',
              'CHILDREN 2-6',
              'CHILDREN 6-12',
              'GUESTS',
            ],
            data.roomBreakdown
              .slice(0, voucher ? 4 : undefined)
              .map((r) => [
                r.ordinal,
                r.roomType,
                r.adults,
                roomChildCounts(r.childAges).twoToSix,
                roomChildCounts(r.childAges).sixToTwelve,
                r.adults + r.childAges.length,
              ]),
            'roomBreakdown',
          ).replace(
            '<thead>',
            '<caption>ROOM QUANTITIES BY TYPE</caption><thead>',
          )
        : ''
    }
    <table class="table"><tbody><tr><th>CHECK-IN</th><td>${escape(data.checkIn)}</td><th>CHECK-OUT</th><td>${escape(data.checkOut)}</td></tr></tbody></table>
${!voucher && sharedHotelSupplierScopes(intake).length > 1 ? heading('03P', 'PRICES', data.hotel) + priceTable(hotelIntake) : ''}`;
              })
              .join('')
    }
    ${
      intake.snapshot.serviceSelections.some((s) => s.kind === 'TRANSFER')
        ? heading('03A', 'FLIGHT INFORMATION', 'Arrival & departure') +
          table(
            ['DIRECTION', 'AIRLINE', 'FLIGHT', 'DATE', 'TIME'],
            data.flights.map((flight) => [
              reservationDirectionLabel(flight.leg),
              flight.airline,
              flight.number,
              flight.date,
              flight.time,
            ]),
          )
        : ''
    }
    ${heading('04', 'TOUR SERVICES', 'Leader & excursion')}${table(['TRANSFER', 'TOUR LEADER', 'EXCURSION'], [[voucher ? data.transfer + ' · Board: ' + (settings?.text.transferBoard?.trim() || '-') : reservationDirectionLabel(data.transfer), data.leader, data.excursion]])}
    ${heading('05', 'PASSENGERS', 'Passenger services')}${table(
      [
        '#',
        'SURNAME / NAME',
        'SEX',
        'AGE RATE',
        ...(!voucher
          ? [
              'FLIGHT OUT',
              'FLIGHT BACK',
              'CHECK-IN',
              'CHECK-OUT',
              'TRF IN',
              'TRF OUT',
            ]
          : []),
        ...(voucher && data.passengers.some((p) => p.checkIn !== undefined)
          ? ['CHECK-IN', 'CHECK-OUT']
          : []),
      ],
      rows,
      'passengers',
      people.map((p) => p.differentStay === true),
      supplierPassengerWidths,
      data.contractPartyName
        ? `CONTRACT PARTY: ${data.contractPartyName}`
        : '-',
    )}
    ${!voucher && sharedHotelSupplierScopes(intake).length < 2 ? heading('06', 'PRICES', 'Supplier quotation') + priceTable(intake) : ''}${!voucher && sharedHotelSupplierScopes(intake).length > 1 ? '<section style="break-inside:avoid">' : ''}${heading(voucher ? '06' : '07', 'NOTICE', 'Notes & confirmation')}<div class="notice"><span>SPECIAL REQUESTS / REMARKS</span><p dir="auto" translate="no"><!--supplier-notice--></p><div></div></div>${voucher ? '<div class="stamp"><strong>STAMP</strong></div>' : ''}${!voucher && sharedHotelSupplierScopes(intake).length > 1 ? '</section>' : ''}
    <footer class="footer"><div data-reservation-footer>${reservationFormFooterHtml(intake.id, origin, intake.workflow.branding?.companyCode, data.brand, publicDocumentUrl)}</div><div><span></span></div>${voucher ? `<b>${index + 1} / ${pageCount}</b>` : ''}</footer></article>`;
    })
    .join('');
  const appendices = roomAppendices
    .map(
      (rooms, index) =>
        `<article class="page" dir="ltr" data-reservation-form-page><header class="header"><h1>ROOM DETAILS</h1></header><p>${escape(data.request)} · ${escape(data.hotel)} · ${escape(data.checkIn)} / ${escape(data.checkOut)}</p>${table(
          [
            'ROOM',
            'ROOM TYPE',
            'ADULTS',
            'CHILDREN 2-6',
            'CHILDREN 6-12',
            'GUESTS',
          ],
          rooms.map((r) => [
            r.ordinal,
            r.roomType,
            r.adults,
            roomChildCounts(r.childAges).twoToSix,
            roomChildCounts(r.childAges).sixToTwelve,
            r.adults + r.childAges.length,
          ]),
        )}<footer class="footer"><b>${pages.length + index + 1} / ${pageCount}</b></footer></article>`,
    )
    .join('');
  const supplierFooter = !voucher
    ? (sheets.match(/<footer class="footer">[\s\S]*?<\/footer>/)?.[0] ?? '')
    : '';
  const content = voucher
    ? sheets
    : sheets.replace(/<footer class="footer">[\s\S]*?<\/footer>/g, '');
  const template = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"><title>${escape(data.request)}</title><style>${css}\n@page{size:A4;margin:0}html,body{margin:0;padding:0}.page{margin:0;break-after:page}.page:last-child{break-after:auto}${voucher ? '' : '@page reservationSupplier{size:A4;margin:8.5mm;@bottom-right{content:counter(page) " / " counter(pages);font:8pt Arial}}[data-supplier-form]{page:reservationSupplier}@media print{[data-supplier-form] .page{padding:0;min-height:0;width:auto;break-after:auto}[data-supplier-form] .footer{position:fixed;height:26mm;display:block;bottom:0;left:0;right:0;margin:0;padding-top:2mm;font:9px Arial;break-inside:auto;z-index:10;background:white}.pagination{width:100%;border-collapse:collapse}.pagination>tbody>tr>td{padding:0}.pagination>tfoot{display:table-footer-group}.pagination>tbody>tr{break-inside:auto}.pagination>tfoot tr{break-inside:avoid}.pagination>tfoot td{height:30mm;padding:0}[data-supplier-form] .footer>[data-reservation-footer]{position:absolute;top:2mm;left:0;right:0;height:24mm;display:block}[data-supplier-form] [data-reservation-contact]{position:absolute;top:4mm;left:0;line-height:1.3;display:block}[data-supplier-form] [data-reservation-qr]{position:absolute;top:0;right:0}}'}</style></head><body${voucher ? '' : ' data-supplier-form'}>${voucher ? content + appendices : `<table class="pagination"><tbody><tr><td>${content}</td></tr></tbody><tfoot><tr><td>&nbsp;</td></tr></tfoot></table>${supplierFooter}`}</body></html>`;
  // Only localize the template. Preserve exact escaped staff text, including line breaks and replacement characters.
  return localizeTemplate(template).replace(
    '<!--supplier-notice-->',
    () => escape(data.notes) || '&nbsp;',
  );
}
