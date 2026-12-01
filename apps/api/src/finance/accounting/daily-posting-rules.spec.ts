import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { Prisma } from '@nora/database';
import { proposedLines, type Book, type Effect } from './daily-posting-rules';

function fixture(kind: string, currency = 'IRR') {
  const book = { id: randomUUID(), baseCurrency: 'IRR' } as Book;
  const effect = {
    id: randomUUID(),
    kind,
    currency,
    amount: new Prisma.Decimal(100),
    facts: {},
    occurredAt: new Date(),
    approvedAt: new Date(),
  } as Effect;
  const typeId = randomUUID(),
    ruleId = randomUUID();
  const lines = ['debit', 'credit'].map((side) => ({
    side,
    component: 'amount',
    accountId: randomUUID(),
    details: {} as Record<string, string>,
  }));
  const rule = { id: ruleId, code: 'synthetic', definition: { typeId, lines } };
  const tx = {
    accountingPostingRule: { findMany: vi.fn(async () => [rule]) },
    accountingFxSnapshot: { findMany: vi.fn() },
    accountingDetail: { findMany: vi.fn() },
  };
  return {
    book,
    effect,
    lines,
    rule,
    tx,
    propose: () =>
      proposedLines(tx as unknown as Prisma.TransactionClient, book, effect),
  };
}
it.each([8, 12])(
  'preserves independent detail levels through level %i in both articles',
  async (max) => {
    const f = fixture('CUSTOMER_RECEIPT');
    for (const entry of f.lines)
      for (let level = 4; level <= max; level++)
        if (level !== 6) entry.details['detail' + level + 'Id'] = randomUUID();
    const generated = await f.propose();
    for (const [index, line] of generated.lines.entries()) {
      expect(line).toMatchObject(f.lines[index]!.details);
      expect(line.detail6Id).toBeNull();
    }
  },
);
it('keeps the approved foreign amount, rate snapshot and base amount together', async () => {
  const f = fixture('CUSTOMER_RECEIPT', 'EUR');
  const rate = {
    id: randomUUID(),
    makerId: randomUUID(),
    approverId: randomUUID(),
    rate: new Prisma.Decimal('510.25'),
  };
  f.tx.accountingFxSnapshot.findMany.mockResolvedValue([rate]);
  const result = await f.propose();
  expect(result.lines[0]).toMatchObject({
    currency: 'EUR',
    foreignAmount: '100',
    debit: '51025',
    fxSnapshotId: rate.id,
  });
  expect(result.lines[1]).toMatchObject({
    credit: '51025',
    foreignAmount: '100',
  });
  f.tx.accountingFxSnapshot.findMany.mockResolvedValue([]);
  await expect(f.propose()).rejects.toThrow(/نرخ/);
});
it('distinguishes an approved memorandum or no-entry guarantee from an absent rule', async () => {
  const f = fixture('GUARANTEE_ORIGINAL_APPROVED');
  expect(
    (await f.propose()).lines.every((line) =>
      line.description.includes('چک تضمین'),
    ),
  ).toBe(true);
  f.tx.accountingPostingRule.findMany.mockResolvedValue([
    { ...f.rule, definition: { noEntry: true, lines: [] } },
  ] as never);
  expect(await f.propose()).toMatchObject({ typeId: null, lines: [] });
  f.tx.accountingPostingRule.findMany.mockResolvedValue([]);
  await expect(f.propose()).rejects.toThrow(/قاعده مصوب/);
});
it('posts actual gateway net and fee separately and rejects an incorrect split', async () => {
  const f = fixture('GATEWAY_SETTLEMENT');
  f.effect.amount = new Prisma.Decimal(980);
  f.effect.facts = { gross: '1000', net: '980', fee: '20' };
  f.lines[0]!.component = 'net';
  f.lines[1]!.component = 'gross';
  f.lines.push({ ...f.lines[0]!, component: 'fee', accountId: randomUUID() });
  expect((await f.propose()).lines.map((l) => [l.debit, l.credit])).toEqual([
    ['980', '0'],
    ['0', '1000'],
    ['20', '0'],
  ]);
  f.effect.facts = { gross: '1000', net: '980', fee: '19' };
  await expect(f.propose()).rejects.toThrow(/تراز/);
});
it('requires a new review for overlapping rules or a changed prepared version', async () => {
  const f = fixture('CUSTOMER_RECEIPT');
  f.tx.accountingPostingRule.findMany.mockResolvedValue([
    f.rule,
    { ...f.rule, id: randomUUID(), code: 'other' },
  ]);
  await expect(f.propose()).rejects.toThrow(/چند قاعده/);
  f.tx.accountingPostingRule.findMany.mockResolvedValue([f.rule]);
  f.effect.ruleId = randomUUID();
  await expect(f.propose()).rejects.toThrow(/نسخه قاعده/);
});
