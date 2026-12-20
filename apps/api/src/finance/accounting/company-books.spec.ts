import { it, expect, vi } from 'vitest';
import { Prisma } from '@nora/database';
import type { FinanceFiscalRequestV1 } from '@nora/contracts';
import { FinanceFiscalStorage } from '../fiscal-context/finance-fiscal-storage';
import {
  companyTicketRequests,
  purchaseCostBook,
} from '../ticket-cost/ticket-book-scope';
import {
  captureEventPosting,
  captureReviewedPosting,
} from './daily-posting-source';
import { companyBalances } from './company-balances';

const storage = new FinanceFiscalStorage();
const niy = 'NIYAYESH_SEIR_SAHAR';
const jahan = 'JAHAN_BASTAN';
const gh = 'GHESATI_RO';
const scope = (code: string) =>
  ({
    company: { id: code, code },
    bookId: code,
    isAggregate: false,
  }) as FinanceFiscalRequestV1;
const request = { id: 'req', branchId: 'hq', offerId: 'flight' };
function ticket(siteCodes: string[], book?: string, branch = 'HQ') {
  return {
    branch: { findMany: async () => [{ id: 'hq', code: branch }] },
    websitePublication: {
      findMany: async () =>
        siteCodes.map((siteCode) => ({
          siteCode,
          resourceId: 'flight',
          branchId: 'hq',
        })),
    },
    financeTicketPurchaseCostRevision: {
      findMany: async () => (book ? [{ requestId: 'req', bookId: book }] : []),
    },
  } as unknown as Prisma.TransactionClient;
}
it.each([
  ['nss', niy],
  ['jahan-academy', jahan],
  ['jahan-bastan', jahan],
  ['ghestiroo', gh],
])(
  'routes a shared office ticket published on %s only to its company',
  async (site, owner) => {
    for (const code of [niy, jahan, gh])
      await storage.run(scope(code), async () => {
        const tx = ticket([site!]);
        expect(await companyTicketRequests(tx, [request])).toHaveLength(
          code === owner ? 1 : 0,
        );
        if (code !== owner)
          await expect(
            companyTicketRequests(tx, [request], true),
          ).rejects.toThrow();
        else expect(purchaseCostBook(null)).toBe(owner);
      });
  },
);
it('keeps acquired stock in its original book, maps academy branches and rejects ambiguous inventory', async () => {
  await storage.run(scope(jahan), async () => {
    expect(
      await companyTicketRequests(ticket(['nss'], jahan), [request]),
    ).toHaveLength(1);
    expect(
      await companyTicketRequests(ticket([], undefined, 'JAHAN_ACADEMIA'), [
        request,
      ]),
    ).toHaveLength(1);
    await expect(
      companyTicketRequests(ticket(['nss', 'jahan-bastan']), [request], true),
    ).rejects.toThrow();
    expect(() => purchaseCostBook(gh)).toThrow();
  });
  await storage.run({ ...scope(jahan), isAggregate: true }, async () => {
    expect(() => purchaseCostBook(null)).toThrow();
    await expect(
      companyTicketRequests(ticket([]), [request], true),
    ).rejects.toThrow();
  });
});
it('reserves an online sale in the issuer book for review even without an HTTP fiscal scope', async () => {
  const create = vi.fn();
  const tx = {
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce([{ id: 'owner' }])
      .mockResolvedValue([]),
    accountingPostingPolicy: {
      findUnique: async () => ({
        enabled: true,
        kinds: ['SALES_CONTRACT_CONFIRMED'],
      }),
    },
    accountingPostingEffect: { findUnique: async () => null },
    financeAccountingEvent: { findFirst: async () => null },
    accountingWorkflow: { findFirst: async () => null },
    accountingPostingReservation: { create },
  };
  await captureEventPosting(
    tx as never,
    {
      id: 'event',
      fiscalPeriodId: 'open',
      kind: 'SALES_CONTRACT_CONFIRMED',
      source: 'SALES',
      currency: 'IRR',
      requestId: 'contract',
      branchId: 'hq',
    } as never,
  );
  expect(create).toHaveBeenCalledWith({
    data: {
      eventId: 'event',
      bookId: 'owner',
      identity: 'SALES_CONTRACT_CONFIRMED:contract:IRR',
    },
  });
});
it('does not move a reserved sale to the year open at approval', async () => {
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    financeAccountingEvent: {
      findFirst: async () => ({
        fiscalPeriodId: 'original',
        dailyReservation: {
          bookId: 'owner',
          identity: 'SALES_CONTRACT_CONFIRMED:contract:IRR',
        },
      }),
    },
  };
  await expect(
    captureReviewedPosting(
      tx as never,
      {
        kind: 'SALES_CONTRACT_CONFIRMED',
        bookId: 'owner',
        periodId: 'other',
        branchId: 'hq',
        saleDecisionId: 'review',
        sourceVersion: '1',
        occurredAt: new Date('2026-04-04'),
        amount: new Prisma.Decimal('500'),
        currency: 'IRR',
        facts: {},
      },
      'contract',
    ),
  ).rejects.toThrow('رویداد مالی به سال یا دفتر دیگری اختصاص دارد');
});
it('totals posted lines once per book without mixing identical codes or missing periods', async () => {
  const groupBy = vi.fn().mockResolvedValue([
    {
      accountId: 'leaf',
      _sum: {
        debit: new Prisma.Decimal('9007199254740993.25'),
        credit: new Prisma.Decimal('0.2'),
      },
    },
  ]);
  const tx = {
    accountingBook: {
      findMany: async () =>
        [niy, jahan].map((id) => ({
          id,
          legalEntityId: id,
          baseCurrency: 'IRR',
        })),
    },
    accountingPeriod: {
      findMany: async () => [
        {
          id: 'p',
          bookId: niy,
          startDate: 'a',
          endDate: 'b',
          fiscalYear: { title: 'year' },
        },
      ],
    },
    accountingAccount: {
      findMany: async () => [
        { code: '1', id: 'parent' },
        { code: '11', id: 'leaf', parentId: 'parent' },
      ],
    },
    accountingJournalLine: { groupBy },
  };
  const data = await companyBalances(
    tx as never,
    ['hq'],
    [niy, jahan].map((id) => ({ id, title: id, code: id })),
  );
  expect(groupBy).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      where: { journal: { bookId: niy, periodId: 'p', status: 'POSTED' } },
    }),
  );
  expect(data.books[0]?.debit).toBe('9007199254740993.25');
  expect(data.books[0]?.accounts[0]?.balance).toBe('9007199254740993.05');
  expect(data.books[1]?.hasPeriod).toBe(false);
});
