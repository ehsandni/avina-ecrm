import { describe, it, expect } from 'vitest';
import type { FinanceInboxItemV1 } from '@nora/contracts';
import { accountingBasis, inboxBasis } from './operational-basis';
const item = {
  kind: 'RECEIPT_VERIFICATION',
  source: 'SALES',
  sourceReference: 'payment',
  branchReference: 'branch',
  status: 'NEW',
  amount: { amount: '300000000', currencyCode: 'IRR' },
} as FinanceInboxItemV1;
const event = {
  id: 'e',
  kind: 'CUSTOMER_RECEIPT',
  recordId: 'payment',
  requestId: 'contract',
  journalId: null,
  lastError: null,
};
describe('operational posting readiness', () => {
  it.each([
    ['RECEIPT_CONFIRMED', 'CORRECTION'],
    ['RECEIPT_VOIDED', 'ARCHIVED'],
    ['CANCELLED', 'ARCHIVED'],
  ] as const)(
    'does not reopen %s on a cancelled contract for an old missing rule',
    (status, state) => {
      const basis = inboxBasis({
        ...item,
        status,
        receiptContext: {
          customerId: 'buyer',
          contractCancelled: true,
          paymentReference: 'R1',
        },
      })!;
      const stale = { ...event, lastError: 'No rule' };
      expect(accountingBasis(basis, [stale], [], true).state).toBe(state);
      expect(accountingBasis(basis, [stale], [], false).state).toBe(
        'RESTRICTED',
      );
      expect(
        accountingBasis(
          basis,
          [{ ...event, journalId: 'journal' }],
          [
            {
              id: 'journal',
              bookId: 'book',
              status: 'POSTED',
              sourceKey: null,
            },
          ],
          true,
        ).state,
      ).toBe('POSTED');
    },
  );

  it('keeps unconfirmed cash claims separate from the contract accrual', () => {
    const basis = inboxBasis(item)!;
    expect(basis).toMatchObject({
      type: 'RECEIPT',
      group: 'RECEIPTS_PAYMENTS',
      state: 'UNREVIEWED',
      approvedAt: null,
      occurredAt: null,
    });
    expect(
      accountingBasis(
        basis,
        [
          {
            ...event,
            kind: 'SALES_CONTRACT_CONFIRMED',
            recordId: 'contract-event',
          },
        ],
        [],
        true,
      ).effects,
    ).toEqual([]);
  });
  it('reads the actual state of the matching event and journal, respecting journal access', () => {
    const basis = inboxBasis({
      ...item,
      status: 'RECEIPT_CONFIRMED',
      reviewedAt: '2026-06-03T12:00:00Z',
    })!;
    expect(basis).toMatchObject({
      state: 'NEEDS_CONFIGURATION',
      approvedAt: '2026-06-03T12:00:00Z',
    });
    expect(accountingBasis(basis, [event], [], true).state).toBe('PENDING');
    expect(
      accountingBasis(basis, [{ ...event, lastError: 'no rule' }], [], true)
        .state,
    ).toBe('ERROR');
    const rows = [{ ...event, journalId: 'journal' }],
      journals = [
        { id: 'journal', bookId: 'book', sourceKey: null, status: 'POSTED' },
      ];
    expect(accountingBasis(basis, rows, journals, true)).toMatchObject({
      state: 'POSTED',
      bookId: 'book',
      effects: [{ id: 'e', journalId: 'journal' }],
    });
    expect(accountingBasis(basis, rows, journals, false)).toMatchObject({
      state: 'RESTRICTED',
      effects: [],
    });
  });
});
