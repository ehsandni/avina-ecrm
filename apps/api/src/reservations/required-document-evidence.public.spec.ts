import { describe, expect, it } from 'vitest';
import type {
  SalesReservationRequestV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';
import { requiredDocumentEvidence } from './required-document-evidence.public';
const snapshot = {
  passengerIds: ['p1', 'p2'],
  serviceSelections: [{ kind: 'FLIGHT', clientKey: 'f1' }],
  passengerAssignments: [
    { customerId: 'p1', serviceClientKeys: ['f1'] },
    { customerId: 'p2', serviceClientKeys: ['f1'] },
  ],
  hotelSelection: null,
} as unknown as SalesReservationRequestV1;
const workflow = { voucherIssued: false } as TravelWorkflowStateV1;
describe('current reservation document evidence', () => {
  it('requires a ticket for each assigned passenger and rejects a duplicate or unrelated ticket', () => {
    expect(
      requiredDocumentEvidence(snapshot, workflow, [
        { customerId: 'p1' },
        { customerId: 'p1' },
        { customerId: 'p3' },
      ]).state,
    ).toBe('missing');
    expect(
      requiredDocumentEvidence(snapshot, workflow, [
        { customerId: 'p1' },
        { customerId: 'p2' },
      ]).state,
    ).toBe('issued');
  });
  it('leaves incomplete historical allocations unverified', () => {
    expect(
      requiredDocumentEvidence(
        { ...snapshot, passengerAssignments: [] },
        workflow,
        [],
      ).state,
    ).toBe('unknown');
  });
  it('requires evidence for every service', () => {
    const mixed = {
      ...snapshot,
      serviceSelections: [
        ...snapshot.serviceSelections,
        {
          ...snapshot.serviceSelections[0]!,
          clientKey: 'v1',
          kind: 'VISA' as const,
        },
      ],
    };
    expect(
      requiredDocumentEvidence(mixed, workflow, [
        { customerId: 'p1' },
        { customerId: 'p2' },
      ]).state,
    ).toBe('unknown');
  });
});
