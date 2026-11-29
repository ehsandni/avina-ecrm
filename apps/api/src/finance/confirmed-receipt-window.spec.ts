import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedActor } from '@nora/contracts';
import { confirmedReceiptWindow } from './confirmed-receipt-window';
const actor = { userId: 'a' } as AuthenticatedActor;
const fromUtc = '2026-11-01T20:30:00.000Z',
  untilUtc = '2026-11-02T20:30:00.000Z';
const scope = {
  excludedReferences: vi
    .fn()
    .mockResolvedValue({ ids: ['hidden'], numbers: [] }),
};
const row = {
  id: 'one',
  occurredAt: fromUtc,
  source: 'SALES',
  direction: 'RECEIPT',
  currencyCode: 'EUR',
  amount: '0.1234',
};
describe('confirmed receipt event window', () => {
  it('uses owner-scoped confirmed events and exact decimals by currency', async () => {
    const sales = {
      financeReceiptHistory: vi
        .fn()
        .mockResolvedValue([
          row,
          { ...row, id: 'two', amount: '0.1001' },
          { ...row, id: 'three', currencyCode: 'IRR', amount: '4' },
        ]),
    };
    const result = await confirmedReceiptWindow(
      { fromUtc, untilUtc },
      actor,
      sales,
      scope,
    );
    expect(sales.financeReceiptHistory).toHaveBeenCalledWith(
      actor,
      {
        financeConfirmedAt: { gte: new Date(fromUtc), lt: new Date(untilUtc) },
        contractId: { notIn: ['hidden'] },
      },
      10001,
    );
    expect(result.count).toBe(3);
    expect(Number(result.amounts[0]?.amount)).toBe(0.2235);
    expect(Number(result.amounts[1]?.amount)).toBe(4);
  });
  it('refuses missing, backwards and oversized intervals before reading records', async () => {
    const sales = { financeReceiptHistory: vi.fn() };
    for (const q of [
      { untilUtc },
      { fromUtc: untilUtc, untilUtc: fromUtc },
      { fromUtc, untilUtc: '2027-01-01T00:00:00.000Z' },
    ])
      await expect(
        confirmedReceiptWindow(q, actor, sales, scope),
      ).rejects.toThrow();
    expect(sales.financeReceiptHistory).not.toHaveBeenCalled();
  });
  it('rejects duplicated or upper-bound records', async () => {
    for (const rows of [[row, row], [{ ...row, occurredAt: untilUtc }]]) {
      const sales = { financeReceiptHistory: vi.fn().mockResolvedValue(rows) };
      await expect(
        confirmedReceiptWindow({ fromUtc, untilUtc }, actor, sales, scope),
      ).rejects.toThrow();
    }
  });
});
