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
it('reclassifies only against the posted suspense line and the matched customer, with no second clearing or bank debit', async () => {
  const f = fixture('GUEST_RECEIPT_ALLOCATION');
  const receiptId = randomUUID(),
    customerId = randomUUID(),
    customerDetail = randomUUID(),
    clearing = randomUUID();
  f.effect.guestAllocationId = randomUUID();
  f.effect.contractId = randomUUID();
  f.effect.sourceVersion = 'match';
  f.effect.facts = { customerId };
  f.lines[1]!.details.detail4Id = '@customer';
  f.tx.accountingDetail.findMany.mockResolvedValue([{ id: customerDetail }]);
  const blank = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => ['detail' + (4 + i) + 'Id', null]),
  );
  const suspense = {
    ...blank,
    accountId: f.lines[0]!.accountId,
    debit: new Prisma.Decimal(0),
    credit: new Prisma.Decimal(300),
  };
  const posted = {
    amount: new Prisma.Decimal(300),
    lines: [
      { line: suspense },
      {
        line: {
          ...blank,
          accountId: clearing,
          debit: new Prisma.Decimal(300),
          credit: new Prisma.Decimal(0),
        },
      },
    ],
  };
  const basis = vi.fn().mockResolvedValue(null);
  Object.assign(f.tx, {
    salesReceiptAllocation: {
      findFirst: async () => ({
        websiteReceiptId: receiptId,
        matchedCustomerId: customerId,
        targetContractId: f.effect.contractId,
        fingerprint: 'match',
        amount: new Prisma.Decimal(100),
      }),
    },
    accountingPostingEffect: { findFirst: basis },
  });
  await expect(f.propose()).rejects.toThrow(/ثبت قطعی/);
  basis.mockResolvedValue(posted);
  const proposal = await f.propose();
  expect(proposal.lines).toMatchObject([
    { accountId: suspense.accountId, debit: '100', credit: '0' },
    {
      accountId: f.lines[1]!.accountId,
      debit: '0',
      credit: '100',
      detail4Id: customerDetail,
    },
  ]);
  expect(basis).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        guestReceiptId: receiptId,
        state: 'POSTED',
      }),
    }),
  );
  f.lines[1]!.accountId = clearing;
  await expect(f.propose()).rejects.toThrow(/ثبت قطعی/);
  f.lines[1]!.accountId = randomUUID();
  f.lines[0]!.accountId = randomUUID();
  await expect(f.propose()).rejects.toThrow(/ثبت قطعی/);
});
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
it('blocks a receipt proposal until its required customer detail is unambiguous in the book', async () => {
  const f = fixture('CUSTOMER_RECEIPT');
  const customerId = randomUUID();
  f.effect.facts = { customerId };
  f.lines[1]!.details.detail8Id = '@customer';
  for (const matches of [[], [{ id: randomUUID() }, { id: randomUUID() }]]) {
    f.tx.accountingDetail.findMany.mockResolvedValue(matches);
    await expect(f.propose()).rejects.toThrow('تفصیلی یکتا');
  }
  expect(f.tx.accountingDetail.findMany).toHaveBeenLastCalledWith({
    where: { bookId: f.book.id, customerId, active: true },
    take: 2,
    select: { id: true },
  });
  const detail = randomUUID();
  f.tx.accountingDetail.findMany.mockResolvedValue([{ id: detail }]);
  expect((await f.propose()).lines[1]).toMatchObject({ detail8Id: detail });
});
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
  f.effect.facts = { gross: '1000', net: '980', fee: null };
  await expect(f.propose()).rejects.toThrow();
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
