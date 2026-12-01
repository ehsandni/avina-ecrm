import { z } from 'zod';
import type { OwnerRead } from './owner-record-report';

const id = z.string().min(1);
const count = z.number().int().safe().nonnegative();
const report = z.object({
  version: z.literal(1),
  kind: z.enum(['tickets', 'vouchers']),
  observedAt: z.string().datetime(),
  total: count,
  unknownStays: count,
  unknownCases: count,
  rows: z
    .array(
      z.object({
        id,
        label: id,
        contractId: id,
        branch: id,
        company: z.object({ id, name: id }).nullable(),
      }),
    )
    .max(10000),
});

export async function travelDocumentRecords(
  subject: 'issuedTickets' | 'hotelVouchers',
  read: OwnerRead,
) {
  const kind = subject === 'issuedTickets' ? 'tickets' : 'vouchers';
  const source = 'reservations/reports/issued-documents?kind=' + kind;
  const data = report.parse(await read('/' + source));
  if (
    data.kind !== kind ||
    data.rows.length !== data.total ||
    new Set(data.rows.map((r) => r.id)).size !== data.total
  )
    throw new Error('INCOMPLETE_TRAVEL_DOCUMENT_REPORT');
  return {
    rows: data.rows,
    source,
    hasCompany: true,
    hasBranch: true,
    observedAt: data.observedAt,
    unknown: data.unknownStays + data.unknownCases,
    unknownStays: data.unknownStays,
    unknownCases: data.unknownCases,
  };
}
