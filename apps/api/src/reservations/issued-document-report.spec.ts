import 'reflect-metadata';
import { expect, it, vi } from 'vitest';
import { type AuthenticatedActor } from '@nora/contracts';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { readIssuedDocumentContracts } from '../sales/issued-document-scope.public';
import {
  IssuedDocumentReportController,
  issuedTicketEvidence,
  issuedVoucherEvidence,
} from './issued-document-report.controller';

const stay = {
  key: 'main',
  hotelId: 'hotel',
  hotelName: 'hotel',
  checkInDate: '2026-12-01',
  checkOutDate: '2026-12-03',
};
const contract = {
  id: 'contract',
  branchId: 'b',
  contractNumber: '100',
  company: { id: 'owner', name: 'issuer' },
  stays: [stay],
  floating: false,
  hotelService: true,
};
const voucher = {
  contractId: 'contract',
  branchId: 'b',
  intakeId: 'i',
  hasRevision: true,
  supplierStatus: 'CONFIRMED',
  issued: 'true',
  coverage: [stay],
};
const snapshot = {
  contractNumber: '100',
  passengerIds: ['p'],
  passengerAssignments: [
    {
      customerId: 'p',
      serviceClientKeys: ['flight'],
      displayNameSnapshot: 'Sensitive passenger name',
    },
  ],
  serviceSelections: [],
  ticketSelections: ['OUTBOUND', 'RETURN', 'RETURN'].map((direction) => ({
    serviceClientKey: 'flight',
    direction,
    departureAt:
      direction === 'OUTBOUND'
        ? '2026-12-01T04:30:00Z'
        : '2026-12-03T04:30:00Z',
  })),
};
const ticket = {
  id: 'd',
  customerId: 'p',
  number: '000001',
  source: 'AUTO',
  issuedAt: new Date(),
  intake: { contractId: 'contract', branchId: 'b', snapshot },
};

it('counts two independently allocated one-way segments on one issued number, without copying duplicates or passenger information', () => {
  const result = issuedTicketEvidence([contract], [ticket]);
  expect(result.rows.map((r) => r.id)).toEqual([
    'd:flight:OUTBOUND:2026-12-01T04:30:00Z',
    'd:flight:RETURN:2026-12-03T04:30:00Z',
  ]);
  expect(result.unknownCases).toBe(0);
  expect(JSON.stringify(result)).not.toContain('Sensitive');
  expect(() =>
    issuedTicketEvidence(
      [contract],
      [{ ...ticket, intake: { ...ticket.intake, branchId: 'other' } }],
    ),
  ).toThrow();
  expect(
    issuedTicketEvidence([contract], [{ ...ticket, customerId: 'unlinked' }]),
  ).toEqual({ rows: [], unknownCases: 1, unknownStays: 0 });
});

it('matches individual active stays to their current dates and preserves separate uncertainty for legacy cases', () => {
  const additional = { ...stay, key: 'second', hotelId: 'next' };
  const current = { ...contract, stays: [stay, additional] };
  expect(issuedVoucherEvidence([current], [voucher])).toMatchObject({
    rows: [{ id: 'i:main', company: contract.company }],
    unknownStays: 0,
  });
  expect(
    issuedVoucherEvidence([current], [{ ...voucher, coverage: null }]),
  ).toEqual({ rows: [], unknownCases: 0, unknownStays: 2 });
  expect(
    issuedVoucherEvidence([{ ...contract, stays: [] }], [voucher]),
  ).toEqual({ rows: [], unknownCases: 1, unknownStays: 0 });
  expect(
    issuedVoucherEvidence(
      [contract],
      [{ ...voucher, coverage: [{ ...stay, checkOutDate: '2026-12-02' }] }],
    ).rows,
  ).toEqual([]);
  expect(
    issuedVoucherEvidence(
      [contract],
      [{ ...voucher, supplierStatus: 'CANCELLED' }],
    ).rows,
  ).toEqual([]);
  expect(
    issuedVoucherEvidence([contract], [{ ...voucher, branchId: 'restricted' }])
      .rows,
  ).toEqual([]);
  expect(
    issuedVoucherEvidence(
      [{ ...contract, floating: true }],
      [{ ...voucher, issued: 'false' }],
    ),
  ).toEqual({ rows: [], unknownStays: 1, unknownCases: 0 });
});

const actor: AuthenticatedActor = {
  userId: 'u',
  sessionId: 's',
  branchIds: ['b'],
  permissions: [
    'reservations.read',
    'sales.contracts.read.own',
    'legal-entity.aggregate.read',
  ],
};
it('constrains both hidden indicators, issuer, reservation branch and Sales ownership before reading any document', async () => {
  const findMany = vi.fn().mockResolvedValue([]);
  await readIssuedDocumentContracts(
    { salesContract: { findMany } } as never,
    actor,
    'issuer',
    false,
  );
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        ownerUserId: 'u',
        branchId: { in: ['b'] },
        legalEntityId: 'issuer',
        hiddenAt: null,
        reservationHiddenAt: null,
      },
    }),
  );
  await expect(
    readIssuedDocumentContracts(
      { salesContract: { findMany } } as never,
      { ...actor, permissions: ['reservations.read'] },
      'issuer',
      false,
    ),
  ).rejects.toThrow();
  expect(findMany).toHaveBeenCalledTimes(1);
});

function controller() {
  const tx = {
    salesContract: { findMany: vi.fn().mockResolvedValue([]) },
    reservationTicketDocument: { findMany: vi.fn().mockResolvedValue([]) },
    $queryRaw: vi
      .fn()
      .mockResolvedValue([{ at: new Date('2026-12-01T04:00:00Z') }]),
  };
  const client = {
    $transaction: vi.fn(async (run: (tx: object) => unknown) => run(tx)),
  };
  const iam = {
    authenticateSessionReferenceV1: vi.fn().mockResolvedValue(actor),
  };
  const selection = { data: { isAggregate: true, legalEntity: null } };
  const entities = { current: vi.fn().mockResolvedValue(selection) };
  return {
    c: new IssuedDocumentReportController(
      { client } as never,
      iam as never,
      entities as never,
    ),
    tx,
    client,
    iam,
    entities,
  };
}
it('rechecks native session, company, permissions and branches before sending results', async () => {
  const req = { actor } as AuthenticatedRequest;
  const { c, iam, entities, tx } = controller();
  expect(await c.report('tickets', req)).toMatchObject({
    total: 0,
    unknownStays: 0,
    unknownCases: 0,
    observedAt: '2026-12-01T04:00:00.000Z',
  });
  expect(tx.reservationTicketDocument.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: { intake: { contractId: { in: [] }, branchId: { in: ['b'] } } },
    }),
  );
  iam.authenticateSessionReferenceV1.mockResolvedValueOnce({
    ...actor,
    branchIds: [],
  });
  await expect(c.report('tickets', req)).rejects.toThrow();
  iam.authenticateSessionReferenceV1.mockResolvedValueOnce({
    ...actor,
    permissions: ['sales.contracts.read.own'],
  });
  await expect(c.report('tickets', req)).rejects.toThrow();
  entities.current
    .mockResolvedValueOnce({ data: { isAggregate: true } })
    .mockResolvedValueOnce({
      data: { isAggregate: false, legalEntity: { id: 'other' } },
    });
  await expect(c.report('tickets', req)).rejects.toThrow();
});
