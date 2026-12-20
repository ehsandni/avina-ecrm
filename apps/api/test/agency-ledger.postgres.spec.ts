import { randomUUID } from 'node:crypto';
import { it, expect, describe } from 'vitest';
import { createDatabaseClient } from '@nora/database';
import { newFinanceCodingTypes } from '../src/finance/accounting/finance-coding-types';
import { shareDetail } from '../src/finance/accounting/shared-details.public';
import { financeCodingProfiles } from '@nora/contracts';
import {
  reconcileAgencies,
  syncAgency,
} from '../src/master-data/agency-ledger';
import { MasterDataRepository } from '../src/master-data/master-data.repository';
import {
  accountingTestUrl,
  assertAccountingTestDatabase,
} from './accounting-test-database';
const url = accountingTestUrl('ACCOUNTING_TEST_DATABASE_URL');
describe.skipIf(!url)('shared company identities', () => {
  it('allocates once for three ledgers, filters exclusions by legal name and safely retries', async () => {
    assertAccountingTestDatabase(url!, '55437', 'accounting_test');
    const db = createDatabaseClient(url);
    const user = randomUUID(),
      branch = randomUUID();
    try {
      await db.branch.create({
        data: { id: branch, code: branch, name: 'Shared branch' },
      });
      await db.user.create({
        data: {
          id: user,
          username: user,
          displayName: 'Test',
          passwordHash: 'never',
        },
      });
      const books: string[] = [];
      for (const code of [
        'NIYAYESH_SEIR_SAHAR',
        'JAHAN_BASTAN',
        'GHESATI_RO',
      ]) {
        const entity = await db.legalEntity.upsert({
          where: { code },
          create: { code, persianName: code },
          update: {},
        });
        const book = await db.accountingBook.create({
          data: {
            branchId: branch,
            legalEntityId: entity.id,
            code: 'A' + books.length,
            title: code,
            baseCurrency: 'IRR',
          },
        });
        books.push(book.id);
        await db.accountingConfiguration.createMany({
          data: newFinanceCodingTypes(book.id),
        });
      }
      const input = (name: string) => ({
        legalName: name,
        displayName: 'Label',
        code: randomUUID().slice(0, 12),
        roles: {
          create: { roleCode: 'AGENCY' as const, assignedByUserId: user },
        },
      });
      for (const name of ['آژانس آزمایشی', 'نیایش سیر سحر', 'First', 'Second'])
        await db.masterOrganization.create({
          data: {
            ...input(name),
            createdByUserId: user,
            updatedByUserId: user,
          },
        });
      const run = (apply: boolean) =>
        db.$transaction((tx) => reconcileAgencies(tx, user, branch, apply));
      expect(await run(false)).toMatchObject({
        excluded: 2,
        eligible: 2,
        created: 0,
      });
      expect(await run(true)).toMatchObject({ created: 6, issued: 2 });
      expect(await run(true)).toMatchObject({ created: 0, issued: 0 });
      const repo = new MasterDataRepository({ client: db } as never);
      const fresh = await repo.create(
        'organizations',
        { ...input('New'), agencyCode: '39999999' },
        user,
        branch,
      );
      expect(fresh.agencyCode).toBe('30000003');
      const sync = () =>
        db.$transaction((tx) => syncAgency(tx, fresh.id, user, branch));
      expect(
        (await Promise.all([sync(), sync()])).map((r) => r?.created),
      ).toEqual([0, 0]);
      for (const bookId of books) {
        const details = await db.accountingDetail.findMany({
          where: { bookId },
          orderBy: { code: 'asc' },
          include: { customer: true, agencyOrganization: true },
        });
        expect(details.map((d) => d.code)).toEqual([
          '30000001',
          '30000002',
          '30000003',
        ]);
        for (const row of details) {
          expect(row.agencyOrganization?.agencyCode).toBe(row.code);
          expect(row.customer?.organizationId).toBe(row.agencyOrganizationId);
        }
      }
      expect(
        await db.customer.count({ where: { ownerBranchId: branch } }),
      ).toBe(3);
      for (const profile of [
        financeCodingProfiles[0],
        financeCodingProfiles[2],
        financeCodingProfiles[3],
      ]) {
        const bookId = books[0]!;
        const type = await db.accountingConfiguration.findFirstOrThrow({
          where: { bookId, code: profile.typeCode },
        });
        const owner =
          profile.prefix === '2'
            ? await db.accountingConfiguration.create({
                data: {
                  bookId,
                  code: 'P1',
                  kind: 'detail-owner-staff',
                  title: 'Staff',
                  attributes: { staffKind: 'person' },
                },
              })
            : null;
        const customer =
          profile.prefix === '4'
            ? await db.customer.create({
                data: {
                  kind: 'PERSON',
                  firstName: 'Test',
                  lastName: 'Person',
                  displayName: 'Person',
                  ownerBranchId: branch,
                  createdByUserId: user,
                  updatedByUserId: user,
                },
              })
            : null;
        const detail = await db.accountingDetail.create({
          data: {
            bookId,
            typeId: type.id,
            title: profile.title,
            code: profile.firstCode,
            attributes: {},
            sourceConfigurationId: owner?.id ?? null,
            customerId: customer?.id ?? null,
          },
        });
        await db.$transaction((tx) => shareDetail(tx, profile, detail));
        expect(
          await db.accountingDetail.count({
            where: { bookId: { in: books }, code: detail.code },
          }),
        ).toBe(profile.prefix === '5' ? 1 : 3);
      }
      // Match the deployment batch size, including a retry and one duplicate identity.
      await db.$transaction(
        async (tx) => {
          for (let i = 4; i <= 191; i++)
            await tx.masterOrganization.create({
              data: {
                ...input('Eligible ' + i),
                createdByUserId: user,
                updatedByUserId: user,
              },
            });
          expect(await reconcileAgencies(tx, user, branch, true)).toMatchObject(
            { created: 564, issued: 188, excluded: 2 },
          );
        },
        { timeout: 90000 },
      );
      expect(
        await db.accountingDetail.count({
          where: { agencyOrganizationId: { not: null } },
        }),
      ).toBe(573);
      expect(
        await db.masterOrganization.count({
          where: { agencyCode: '30000191' },
        }),
      ).toBe(1);
      await expect(
        db.accountingDetail.updateMany({
          where: { code: '30000003' },
          data: { code: '39999999' },
        }),
      ).rejects.toThrow();
    } finally {
      await db.$disconnect();
    }
  }, 90000);
});
