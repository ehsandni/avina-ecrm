import { Prisma } from '@nora/database';
import { describe, expect, it } from 'vitest';
import { verifyPaymentReplay } from './payment-replay';

describe('supplier settlement replay', () => {
  const input = {
    expectedVersion: 1,
    accountId: 'bank',
    paymentMethodId: 'method',
    paidAmount: '5000.0000',
    exchangeRateToIrr: '10',
    transferAt: '2026-11-21T08:30:00.000Z',
    reason: 'installment',
  };
  const row = {
    actorUserId: 'accountant',
    version: 2,
    status: 'PARTIALLY_PAID',
    accountId: 'bank',
    paymentMethodId: 'method',
    beneficiaryId: null,
    exchangeOfficeId: null,
    payingSupplierId: null,
    brokerTransferId: null,
    brokerTransfer: null,
    paidAmount: new Prisma.Decimal('5000'),
    exchangeRateToIrr: new Prisma.Decimal('10'),
    transferAt: new Date(input.transferAt),
    reason: input.reason,
    paymentReference: null,
  };
  it('accepts the same installment after decimal normalization', () => {
    expect(() =>
      verifyPaymentReplay(row, input, true, 'accountant', true),
    ).not.toThrow();
  });
  it.each([
    { paidAmount: '6000' },
    { accountId: 'other' },
    { expectedVersion: 2 },
    { paymentReference: 'another' },
    { brokerReceiptId: 'other' },
  ])('rejects a conflicting retry %j', (change) => {
    expect(() =>
      verifyPaymentReplay(
        row,
        { ...input, ...change },
        true,
        'accountant',
        true,
      ),
    ).toThrow();
  });
  it('rejects a reused key across actors or obligations', () => {
    expect(() =>
      verifyPaymentReplay(row, input, true, 'other', true),
    ).toThrow();
    expect(() =>
      verifyPaymentReplay(row, input, true, 'accountant', false),
    ).toThrow();
  });
});
