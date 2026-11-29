import { describe, expect, it, vi } from 'vitest';
import { detailOwnerKind, financeCodingProfiles } from '@nora/contracts';
import { resolveDetailOwner, saveDetailOwner } from './detail-owners';

const book = {
  id: 'a6b56f40-494c-400e-b30f-09ec5caf46f7',
  branchId: 'b5fd4212-950f-4183-ab1b-a46c8f668440',
  baseCurrency: 'IRR',
};

describe('personnel detail references', () => {
  it('keeps existing site links readable and prevents new personnel codes for sites', async () => {
    const id = book.id;
    const source = {
      id,
      version: 1,
      active: true,
      code: 'legacy',
      title: 'Synthetic Site',
      attributes: { staffKind: 'site' },
    };
    const tx = {
      accountingConfiguration: {
        findFirst: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([source]),
      },
      $queryRaw: vi.fn(),
    } as never;
    await expect(
      saveDetailOwner(
        tx,
        book,
        { ownerKind: 'STAFF', code: '123', attributes: source.attributes },
        undefined,
        'fixture',
      ),
    ).rejects.toThrow('شخص');
    const type = { code: financeCodingProfiles[0].typeCode, title: 'پرسنل' };
    await expect(
      resolveDetailOwner(tx, book, type, { sourceConfigurationId: id }, null),
    ).rejects.toThrow('شخص');
    await expect(
      resolveDetailOwner(
        tx,
        book,
        type,
        {},
        { sourceConfigurationId: id, sourceAccountId: null },
      ),
    ).resolves.toMatchObject({ configurationId: id });
  });
  it('saves and resolves a person in the selected book', async () => {
    const input = {
      staffKind: 'person',
      firstName: 'Synthetic',
      lastName: 'Person',
      position: 'Finance',
      title: 'Synthetic Person',
    };
    const create = vi.fn();
    const database = {
      accountingConfiguration: {
        findFirst: vi.fn().mockResolvedValue(null),
        create,
        findMany: vi.fn(async () => [
          {
            ...create.mock.calls[0]![0].data,
            version: 1,
          },
        ]),
      },
      $queryRaw: vi.fn().mockResolvedValue([]),
    };
    const tx = database as unknown as Parameters<typeof saveDetailOwner>[0];
    const row = await saveDetailOwner(
      tx,
      book,
      {
        ownerKind: 'STAFF',
        code: '00007',
        title: 'Untrusted',
        attributes: input,
      },
      undefined,
      'unused',
    );
    expect(row).toMatchObject({
      title: input.title,
      code: '00007',
      configurationId: row.id,
      attributes: {
        staffKind: input.staffKind,
        firstName: input.firstName,
        lastName: input.lastName,
        position: input.position,
      },
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          bookId: book.id,
          kind: 'detail-owner-staff',
        }),
      }),
    );
    const profile = financeCodingProfiles[0];
    expect(detailOwnerKind('پرسنل')).toBeUndefined();
    await expect(
      resolveDetailOwner(
        tx,
        book,
        {
          title: profile.title,
          code: profile.typeCode,
        },
        { sourceConfigurationId: row.id },
        null,
      ),
    ).resolves.toEqual(row);
    expect(database.accountingConfiguration.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { bookId: book.id, kind: 'detail-owner-staff', id: row.id },
      }),
    );
  });
});
