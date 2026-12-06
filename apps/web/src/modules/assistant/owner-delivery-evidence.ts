import { z } from 'zod';
import type { OwnerRead } from './owner-record-report';

const evidence = z.object({
  data: z.object({
    deliverable: z.boolean(),
    financeApproved: z.boolean(),
    requiredDocuments: z.object({
      state: z.enum(['issued', 'missing', 'unknown']),
    }),
  }),
});
type Candidate = {
  id: string;
  label: string;
  branch: string;
  contractId?: string;
};

/** Receives the intersection of the owning modules' scopes; never calls an issuance endpoint. */
export async function deliveryRecords(
  intakes: readonly Candidate[],
  approved: ReadonlySet<string>,
  pending: boolean,
  read: OwnerRead,
) {
  const rows: Candidate[] = [];
  let confirmedReady = 0;
  let unknownCoverage = 0;
  const candidates = intakes.filter(
    (i) => i.contractId && approved.has(i.contractId),
  );
  for (let offset = 0; offset < candidates.length; offset += 4) {
    const group = candidates.slice(offset, offset + 4);
    const results = await Promise.all(
      group.map((i) =>
        read(
          '/sales/contracts/' +
            encodeURIComponent(i.contractId!) +
            '/document-readiness',
        ).then((v) => evidence.parse(v).data),
      ),
    );
    for (const [index, result] of results.entries()) {
      if (!result.financeApproved) throw Error('DELIVERY_PERMISSION_CHANGED');
      if (!result.deliverable || result.requiredDocuments.state === 'missing')
        continue;
      if (result.requiredDocuments.state === 'unknown') {
        unknownCoverage++;
      } else {
        confirmedReady++;
        if (!pending) rows.push(group[index]!);
      }
    }
  }
  return {
    rows,
    hasCompany: false,
    hasBranch: true,
    confirmedReady,
    unknownCoverage,
    unknown: unknownCoverage + (pending ? confirmedReady : 0),
    source: 'finance/customer-document-delivery + sales/document-readiness',
  };
}
