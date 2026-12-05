import { expect, it, vi } from 'vitest';
import { deliveryRecords } from './owner-delivery-evidence';
const cases = ['issued', 'missing', 'unknown', 'unapproved'].map((id) => ({
  id,
  contractId: id,
  label: id,
  branch: 'branch',
}));
const approved = new Set(cases.slice(0, 3).map((c) => c.id));
const read = vi.fn(async (path: string) => ({
  data: {
    financeApproved: true,
    deliverable: true,
    requiredDocuments: { state: path.split('/')[3] },
  },
}));
it('checks all required issuance evidence for the approved reservation cohort', async () => {
  const r = await deliveryRecords(cases, approved, false, read);
  expect(r.rows.map((i) => i.id)).toEqual(['issued']);
  expect(r.unknown).toBe(1);
  expect(read.mock.calls.map((c) => c[0])).not.toContain(
    '/sales/contracts/unapproved/document-readiness',
  );
});
it('cannot infer a pending or a completed handover from issuance', async () => {
  expect(await deliveryRecords(cases, approved, true, read)).toMatchObject({
    rows: [],
    unknown: 2,
    confirmedReady: 1,
    unknownCoverage: 1,
  });
  expect(await deliveryRecords([], approved, true, read)).toMatchObject({
    rows: [],
    unknown: 0,
  });
});
it('rejects a revoked permit during assembly', async () => {
  await expect(
    deliveryRecords(cases, approved, false, async () => ({
      data: {
        deliverable: false,
        financeApproved: false,
        requiredDocuments: { state: 'missing' },
      },
    })),
  ).rejects.toThrow('DELIVERY_PERMISSION_CHANGED');
});
