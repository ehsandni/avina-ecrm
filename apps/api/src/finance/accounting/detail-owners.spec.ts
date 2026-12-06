import { describe, expect, it, vi } from 'vitest';
import { detailOwnerKind, financeCodingProfiles } from '@nora/contracts';
import { resolveDetailOwner, saveDetailOwner } from './detail-owners';

const book = {
  id: 'a6b56f40-494c-400e-b30f-09ec5caf46f7',
  branchId: 'b5fd4212-950f-4183-ab1b-a46c8f668440',
  baseCurrency: 'IRR',
};

describe('personnel detail references', () => {
  it('allows active site titles and retains inactive existing references', async () => {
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
        findMany: vi.fn().mockResolvedValue([source]),
      },
      $queryRaw: vi.fn(),
    } as never;
    const type = { code: financeCodingProfiles[0].typeCode, title: 'پرسنل' };
    await expect(
      resolveDetailOwner(tx, book, type, { sourceConfigurationId: id }, null),
    ).resolves.toMatchObject({ configurationId: id });
    source.active = false;
    await expect(
      resolveDetailOwner(tx, book, type, { sourceConfigurationId: id }, null),
    ).rejects.toThrow('عنوان فعال و معتبر');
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
  it.each(['person', 'site'] as const)(
    'saves and resolves a %s in the selected book',
    async (kind) => {
      const input = {
        staffKind: kind,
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
        title: kind === 'site' ? input.firstName : input.title,
        code: '00007',
        configurationId: row.id,
        attributes: {
          staffKind: input.staffKind,
          firstName: input.firstName,
          lastName: kind === 'site' ? '' : input.lastName,
          position: kind === 'site' ? 'سایت' : input.position,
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
      expect(
        database.accountingConfiguration.findMany,
      ).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { bookId: book.id, kind: 'detail-owner-staff', id: row.id },
        }),
      );
    },
  );
});
