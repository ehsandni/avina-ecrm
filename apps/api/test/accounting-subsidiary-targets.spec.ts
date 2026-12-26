import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedActor } from '@nora/contracts';
import { AccountingService } from '../src/finance/accounting/accounting.service';
import { executeAccountSetup } from '../src/finance/accounting/accounting.accounts';

const sourceId = '00000000-0000-4000-8000-000000000001';
const targetId = '00000000-0000-4000-8000-000000000002';
const actor = {
  userId: 'demo',
  branchIds: ['branch'],
  permissions: [
    'finance.read',
    'finance.journal.read',
    'finance.account.manage',
  ],
} as AuthenticatedActor;
const source = {
  id: sourceId,
  legalEntityId: 'current-company',
  branchId: 'branch',
};
const target = {
  id: targetId,
  legalEntityId: 'allowed-company',
  branchId: 'branch',
  active: true,
};
function fixture() {
  const account = {
    id: 'target-account',
    bookId: targetId,
    level: 'SUBSIDIARY',
    active: true,
  };
  const detail = { id: 'target-detail', bookId: targetId, active: true };
  const client = {
    accountingBook: {
      findFirst: vi.fn(async () => source),
      findMany: vi.fn(async () => [target]),
    },
    accountingAccount: { findMany: vi.fn(async () => [account]) },
    accountingDetail: { findMany: vi.fn(async () => [detail]) },
  };
  const scope = {
    company: { id: 'current-company' },
    companies: [{ id: 'current-company' }, { id: 'allowed-company' }],
    isAggregate: false,
  };
  const service = new AccountingService(
    { client } as never,
    {} as never,
    undefined,
    undefined,
    undefined,
    { current: async () => scope } as never,
  );
  return { client, service, account, detail };
}
describe('authorized subsidiary destination directory', () => {
  it('uses the branch and selectable-company allowlists without exposing journals or whole snapshots', async () => {
    const { client, service, account, detail } = fixture();
    expect(await service.subsidiaryMappingTargets(sourceId, actor)).toEqual([
      { book: target, accounts: [account], details: [detail] },
    ]);
    expect(client.accountingBook.findMany).toHaveBeenCalledWith({
      where: {
        id: { not: sourceId },
        active: true,
        branchId: { in: ['branch'] },
        legalEntityId: { in: ['current-company', 'allowed-company'] },
      },
      orderBy: { code: 'asc' },
    });
    expect(client.accountingAccount.findMany).toHaveBeenCalledWith({
      where: { bookId: { in: [targetId] }, level: 'SUBSIDIARY', active: true },
      orderBy: { code: 'asc' },
    });
    expect(client.accountingDetail.findMany).toHaveBeenCalledWith({
      where: { bookId: { in: [targetId] }, active: true },
      orderBy: { code: 'asc' },
    });
  });
  it('rejects a reader without account-management permission before reading any book', async () => {
    const { client, service } = fixture();
    await expect(
      service.subsidiaryMappingTargets(sourceId, {
        ...actor,
        permissions: ['finance.read', 'finance.journal.read'],
      }),
    ).rejects.toThrow();
    expect(client.accountingBook.findFirst).not.toHaveBeenCalled();
    expect(client.accountingBook.findMany).not.toHaveBeenCalled();
  });
  it('keeps the source book limited to the active company', async () => {
    const { client, service } = fixture();
    client.accountingBook.findFirst.mockResolvedValue({
      ...source,
      legalEntityId: 'foreign-company',
    });
    await expect(
      service.subsidiaryMappingTargets(sourceId, actor),
    ).rejects.toThrow('دفتر حسابداری در شرکت فعال');
    expect(client.accountingBook.findMany).not.toHaveBeenCalled();
  });
  it('returns an empty directory without unbounded account queries', async () => {
    const { client, service } = fixture();
    client.accountingBook.findMany.mockResolvedValue([]);
    expect(await service.subsidiaryMappingTargets(sourceId, actor)).toEqual([]);
    expect(client.accountingAccount.findMany).not.toHaveBeenCalled();
    expect(client.accountingDetail.findMany).not.toHaveBeenCalled();
  });
  it('rejects a submitted target from an unselectable company before writing mappings', async () => {
    const sourceAccountId = '00000000-0000-4000-8000-000000000011';
    const targetAccountId = '00000000-0000-4000-8000-000000000012';
    const client = {
      accountingSubsidiaryMapping: {
        findMany: vi.fn(async () => []),
        deleteMany: vi.fn(),
      },
      accountingAccount: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce({ id: sourceAccountId, bookId: sourceId })
          .mockResolvedValueOnce({
            id: targetAccountId,
            bookId: targetId,
            book: target,
          }),
      },
    };
    await expect(
      executeAccountSetup(
        client as never,
        sourceId,
        'save-subsidiary-mappings',
        { rows: [{ sourceAccountId, targetAccountId }], versions: [] },
        undefined,
        actor,
        actor.userId,
        [],
      ),
    ).rejects.toThrow('دو دفتر مجاز');
    expect(
      client.accountingSubsidiaryMapping.deleteMany,
    ).not.toHaveBeenCalled();
  });
});
