import { expect, it, vi } from 'vitest';
import { travelDocumentRecords } from './owner-travel-document-report';

const row = {
  id: 'segment',
  label: 'رفت',
  contractId: 'contract',
  branch: 'branch',
  company: null,
};
const payload = {
  version: 1,
  kind: 'tickets',
  rows: [row],
  total: 1,
  observedAt: '2026-12-01T04:30:00Z',
  unknownStays: 0,
  unknownCases: 1,
};

it('preserves independent segment evidence, issuer uncertainty and the source observation time', async () => {
  const read = vi.fn().mockResolvedValue(payload);
  expect(await travelDocumentRecords('issuedTickets', read)).toMatchObject({
    rows: [row],
    observedAt: payload.observedAt,
    hasCompany: true,
    unknown: 1,
    unknownCases: 1,
  });
  expect(read).toHaveBeenCalledWith(
    '/reservations/reports/issued-documents?kind=tickets',
  );
});

it('retains the units of unresolved hotel stays and unresolved cases', async () => {
  const read = vi
    .fn()
    .mockResolvedValue({ ...payload, kind: 'vouchers', unknownStays: 2 });
  expect(await travelDocumentRecords('hotelVouchers', read)).toMatchObject({
    unknownStays: 2,
    unknownCases: 1,
  });
  expect(read).toHaveBeenCalledWith(
    '/reservations/reports/issued-documents?kind=vouchers',
  );
});

it('rejects truncated or duplicated records and a response for the other report', async () => {
  for (const data of [
    { ...payload, total: 2 },
    { ...payload, rows: [row, row], total: 2 },
    { ...payload, kind: 'vouchers' },
  ]) {
    await expect(
      travelDocumentRecords('issuedTickets', vi.fn().mockResolvedValue(data)),
    ).rejects.toThrow('INCOMPLETE');
  }
});
