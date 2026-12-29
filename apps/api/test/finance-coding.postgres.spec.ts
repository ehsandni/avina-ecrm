import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { CustomerService } from '../src/customers/customer.service';
import { CustomerRepository } from '../src/customers/customer.repository';
import { CustomerContactCrypto } from '../src/customers/customer-contact.crypto';
import { CustomerNationalIdProtector } from '../src/customers/customer-national-id';
import { FinanceFiscalStorage } from '../src/finance/fiscal-context/finance-fiscal-storage';
import { BankAccountService } from '../src/finance/bank-accounts/bank-account.service';
import { BankAccountCrypto } from '../src/finance/bank-accounts/bank-account.crypto';
import { MasterProcurementDirectory } from '../src/master-data/master-procurement-directory';
import { MasterDataRepository } from '../src/master-data/master-data.repository';
import { MasterDataService } from '../src/master-data/master-data.service';
import { detailOwners } from '../src/finance/accounting/detail-owners';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  allowsManualFinanceCode,
  financeCodingProfiles,
  type AccountingConfigurationV1,
  type AccountingDetailOwnerV1,
  type AuthenticatedActor,
} from '@nora/contracts';
import { createDatabaseClient, type DatabaseClient } from '@nora/database';
import { AccountingService } from '../src/finance/accounting/accounting.service';
import { assertAccountingTestDatabase } from './accounting-test-database';

const url = process.env.FIN_CODING_TEST_DATABASE_URL;
const branchId = randomUUID();
const actor: AuthenticatedActor = {
  userId: randomUUID(),
  sessionId: randomUUID(),
  branchIds: [branchId],
  permissions: [
    'finance.read',
    'finance.journal.read',
    'finance.account.manage',
    'customers.create',
    'customers.read',
    'customers.sensitive.read',
    'master_data.read',
    'master_data.create',
  ],
};
type Detail = { id: string; code: string; title: string; version: number };

describe.skipIf(!url)('FIN-CODING-001 on isolated PostgreSQL', () => {
  let db: DatabaseClient;
  let accounting: AccountingService;
  let firstBook: string;
  let otherBook: string;
  let legacyTypeId: string;
  let bankId: string;
  let bankBranchId: string;
  let bankAccounts: BankAccountService;
  let customers: CustomerService;
  const typeByBook = new Map<string, string>();
  let serial = 0;

  beforeAll(async () => {
    const fixture = new URL(url!).pathname.slice(1);
    const ciFixture =
      fixture === 'nora_ci' &&
      process.env.CI === 'true' &&
      process.env.NORA_RUN_LEDGER_PARITY_POSTGRES_TESTS === '1';
    if (!/^fin_coding_test_\d+$/.test(fixture) && !ciFixture)
      throw new Error('Fresh FIN-CODING test fixture required');
    assertAccountingTestDatabase(
      url!,
      '55437',
      ciFixture ? 'fin_coding_test_0' : fixture,
    );
    db = createDatabaseClient(url);
    await db.branch.create({
      data: { id: branchId, code: branchId, name: 'Synthetic FIN-CODING' },
    });
    await db.user.create({
      data: {
        id: actor.userId,
        username: actor.userId,
        displayName: 'Synthetic accountant',
        passwordHash: 'not-a-login',
      },
    });
    accounting = new AccountingService(
      { client: db } as never,
      {
        branches: async () => [
          { id: branchId, code: 'F', name: 'Synthetic branch' },
        ],
        displayNames: async () => [],
      } as never,
    );
    firstBook = (
      await accounting.createBook(
        {
          id: randomUUID(),
          branchId,
          code: 'FC1',
          title: 'New synthetic ledger',
          baseCurrency: 'IRR',
          approvalPolicy: 'DUAL_CONTROL',
        },
        actor,
      )
    ).id;
    otherBook = (
      await db.accountingBook.create({
        data: {
          branchId,
          code: 'FC2',
          title: 'Existing synthetic ledger',
          baseCurrency: 'IRR',
        },
      })
    ).id;
    legacyTypeId = (
      await db.accountingConfiguration.create({
        data: {
          bookId: otherBook,
          kind: 'detail-types',
          code: 'LEGACY-8',
          title: 'Existing custom type',
          attributes: {
            classificationNumberLength: '8',
            defaultFirstCode: '10000000',
          },
        },
      })
    ).id;
    const holder = { client: db } as never;
    const master = new MasterDataService(new MasterDataRepository(holder));
    const config = new ConfigService({
      CUSTOMER_CONTACT_ENCRYPTION_KEY_BASE64: Buffer.alloc(32, 1).toString(
        'base64',
      ),
      CUSTOMER_CONTACT_FINGERPRINT_KEY_BASE64: Buffer.alloc(32, 2).toString(
        'base64',
      ),
      CUSTOMER_CONTACT_ENCRYPTION_KEY_VERSION: 1,
    });
    customers = new CustomerService(
      new CustomerRepository(holder),
      new CustomerContactCrypto(config),
      new CustomerNationalIdProtector(config),
      undefined,
      master,
    );
    const stamp = {
      createdByUserId: actor.userId,
      updatedByUserId: actor.userId,
    };
    await db.masterCurrency.upsert({
      where: { code: 'IRR' },
      create: { code: 'IRR', name: 'ریال', ...stamp },
      update: { isActive: true },
    });
    const country = await db.masterCountry.create({
      data: { code: 'XZ', name: 'Synthetic country', ...stamp },
    });
    const city = await db.masterCity.create({
      data: {
        code: 'QA',
        name: 'Synthetic city',
        countryId: country.id,
        ...stamp,
      },
    });
    const bank = await master.create(
      'banks',
      {
        code: '00123',
        name: 'Synthetic bank',
        englishName: 'Example bank',
        countryId: country.id,
        institutionKind: 'QARD_HASAN_FUND',
        publicRelationsPhone: '12345',
        website: 'https://example.invalid',
        description: 'Synthetic notes',
        descriptionEn: 'Synthetic EN',
      },
      actor,
    );
    bankId = bank.data.id;
    expect(bank.data).toMatchObject({
      code: '00123',
      attributes: {
        institutionKind: 'QARD_HASAN_FUND',
        publicRelationsPhone: '12345',
        website: 'https://example.invalid',
        descriptionEn: 'Synthetic EN',
      },
    });
    const branch = await master.create(
      'bank-branches',
      {
        code: '0002',
        name: 'Synthetic bank branch',
        englishName: 'Branch QA',
        phone: '0210000',
        address: 'Synthetic address',
        swiftCode: 'abcdxza1qa1',
        website: 'https://branch.example.invalid',
        cityId: city.id,
        bankId,
      },
      actor,
    );
    bankBranchId = branch.data.id;
    expect(branch.data).toMatchObject({
      code: '0002',
      attributes: {
        bankId,
        cityName: 'Synthetic city',
        englishName: 'Branch QA',
        phone: '0210000',
        address: 'Synthetic address',
        swiftCode: 'ABCDXZA1QA1',
        website: 'https://branch.example.invalid',
      },
    });
    await expect(
      master.create(
        'bank-branches',
        {
          code: '0003',
          name: 'Invalid branch',
          bankId,
          cityId: city.id,
          swiftCode: 'invalid',
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 400 });
    bankAccounts = new BankAccountService(
      holder,
      new MasterProcurementDirectory(holder),
      new BankAccountCrypto(
        new ConfigService({
          MASTER_DATA_IMPORT_TOKEN_KEY_BASE64: Buffer.alloc(32, 27).toString(
            'base64',
          ),
        }),
      ),
    );
    for (const bookId of [firstBook, otherBook]) {
      const hasCheckbook = bookId === firstBook;
      const type = await run<AccountingConfigurationV1>(
        bookId,
        'save-configuration',
        {
          kind: 'bank-account-types',
          title: 'Checking',
          active: true,
          attributes: { hasCheckbook },
        },
      );
      expect(type.code).toMatch(/^CFG-/);
      expect(type.attributes).toEqual({ hasCheckbook });
      typeByBook.set(bookId, type.id);
    }
  }, 30000);

  const accountInput = (bookId: string) => {
    serial += 1;
    return {
      requestId: randomUUID(),
      title: 'Synthetic account ' + serial,
      branchId,
      currencyCode: 'IRR',
      isActive: true,
      accountNumber: String(serial).padStart(9, '0'),
      treasury: {
        treasuryBookId: bookId,
        bankAccountTypeId: typeByBook.get(bookId)!,
        bankBranchId,
      },
    };
  };
  function newPerson() {
    serial += 1;
    return customers.saveLedgerPerson(
      {
        code: String(serial).padStart(5, '0'),
        firstName: 'Synthetic',
        lastName: 'Buyer',
        gender: 'F',
        birthDate: '2000-01-01',
        nationalId: '',
        fields: { salutation: 'خانم', mobile: '09000000001' },
        addresses: [],
        notes: [],
        taxRows: [],
      },
      branchId,
      actor,
    );
  }
  function newCompany(branch: string = branchId, companyActor = actor) {
    serial += 1;
    return customers.saveLedgerCompany(
      {
        code: String(serial).padStart(5, '0'),
        name: 'Synthetic Buyer Company ' + serial,
        registrationNumber: String(1000 + serial),
        fields: { companyType: 'سهامی خاص', workflowCode: 'WF-25' },
        addresses: [
          {
            id: randomUUID(),
            primary: true,
            title: 'Office',
            region: 'Area',
            address: 'Example address',
          },
        ],
        notes: [
          {
            id: randomUUID(),
            title: 'Memo',
            text: 'Internal',
            date: '2026-11-21',
          },
        ],
        taxRows: [{ operation: 'sale', kind: 'registered' }],
      },
      branch,
      companyActor,
    );
  }
  async function source(bookId: string, prefix: string) {
    if (prefix === '2') {
      const staff = await run<AccountingDetailOwnerV1>(
        bookId,
        'save-detail-owner',
        {
          ownerKind: 'STAFF',
          code: randomUUID(),
          attributes: {
            staffKind: 'person',
            firstName: 'Synthetic',
            lastName: 'Staff',
            position: 'Finance',
          },
        },
      );
      return { sourceConfigurationId: staff.id };
    }
    if (prefix === '3') return { customerId: (await newCompany()).data.id };
    if (prefix === '4') return { customerId: (await newPerson()).data.id };
    if (prefix !== '5') return {};
    return {
      sourceAccountId: (
        await bankAccounts.save(bankId, null, accountInput(bookId), actor)
      ).id,
    };
  }
  afterAll(async () => {
    await db?.$disconnect();
  });

  function run<T>(
    bookId: string,
    action: string,
    payload: Record<string, unknown>,
    expectedVersion?: number,
    who = actor,
    key = randomUUID(),
  ) {
    return accounting.command(
      bookId,
      action,
      { key, payload, expectedVersion },
      who,
    ) as Promise<T>;
  }
  async function typeId(bookId: string, code: string) {
    return (
      await db.accountingConfiguration.findFirstOrThrow({
        where: { bookId, kind: 'detail-types', code },
      })
    ).id;
  }

  it('defines the four categories under the existing ledger permission and preserves same-title records', async () => {
    const readOnly = {
      ...actor,
      permissions: ['finance.read', 'finance.journal.read'],
    } as AuthenticatedActor;
    await expect(
      run(otherBook, 'setup-finance-coding-types', {}, undefined, readOnly),
    ).rejects.toMatchObject({ status: 403 });
    const protectedBook = await db.accountingBook.create({
      data: {
        branchId,
        code: 'FC3',
        title: 'Synthetic conflict ledger',
        baseCurrency: 'IRR',
      },
    });
    const conflict = await db.accountingConfiguration.create({
      data: {
        bookId: protectedBook.id,
        kind: 'detail-types',
        code: 'LEGACY-BANK',
        title: 'حساب های بانکی',
        attributes: { classificationNumberLength: '7' },
      },
    });
    await expect(
      run(protectedBook.id, 'setup-finance-coding-types', {}),
    ).resolves.toEqual({
      created: 3,
      conflicts: ['حساب‌های بانکی'],
    });
    expect(
      await db.accountingConfiguration.findUnique({
        where: { id: conflict.id },
      }),
    ).toEqual(conflict);
    await expect(
      run(otherBook, 'setup-finance-coding-types', {}),
    ).resolves.toEqual({ created: 4, conflicts: [] });
    await expect(
      run(otherBook, 'setup-finance-coding-types', {}),
    ).resolves.toEqual({ created: 0, conflicts: [] });
    for (const profile of financeCodingProfiles) {
      const saved = await db.accountingConfiguration.findUniqueOrThrow({
        where: {
          id: await typeId(firstBook, profile.typeCode),
        },
      });
      expect(saved).toMatchObject({
        title: profile.title,
        attributes: {
          isSystem: true,
          classificationNumberLength: String(profile.firstCode.length),
          defaultFirstCode: profile.firstCode,
        },
      });
      await expect(
        run(
          firstBook,
          'save-configuration',
          {
            ...saved,
            attributes: {
              ...(saved.attributes as object),
              classificationNumberLength: '6',
            },
          },
          saved.version,
        ),
      ).rejects.toMatchObject({ status: 422 });
    }
  });

  it('skips personnel codes before their details exist, independently of the title picker page', async () => {
    const profile = financeCodingProfiles[0];
    const type = await typeId(firstBook, profile.typeCode);
    const owners = [
      '20000001',
      '۲۰۰۰۰۰۰۲',
      '٢٠٠٠٠٠٠٣',
      '20000004',
      '20000000',
      '20000006',
      '30000001',
      'STAFF-7',
    ].map((code, index) => ({
      id: randomUUID(),
      bookId: index === 2 ? otherBook : firstBook,
      kind: 'detail-owner-staff',
      code,
      title: 'Synthetic staff ' + index,
      attributes: { staffKind: 'person' },
    }));
    await db.accountingConfiguration.createMany({ data: owners });
    try {
      await expect(
        accounting.detailCodeSuggestion(firstBook, type, actor),
      ).resolves.toEqual({ code: '20000005' });
      expect(
        await db.systemIssuedNumber.findUnique({
          where: { issuedValue: '20000005' },
        }),
      ).toBeNull();
      await expect(
        accounting.detailCodeSuggestion(
          firstBook,
          await typeId(firstBook, financeCodingProfiles[1].typeCode),
          actor,
        ),
      ).resolves.toEqual({ code: '30000001' });
    } finally {
      await db.accountingConfiguration.deleteMany({
        where: { id: { in: owners.map((owner) => owner.id) } },
      });
    }
  });

  it('issues the first three per type across two ledgers, serializes concurrent writes and replays a request', async () => {
    for (const profile of financeCodingProfiles.filter(
      allowsManualFinanceCode,
    )) {
      const first = {
        typeId: await typeId(firstBook, profile.typeCode),
        title: 'Synthetic first',
        ...(await source(firstBook, profile.prefix)),
      };
      const second = {
        typeId: await typeId(otherBook, profile.typeCode),
        title: 'Synthetic next',
        ...(await source(otherBook, profile.prefix)),
      };
      for (const [bookId, type] of [
        [firstBook, first.typeId],
        [otherBook, second.typeId],
      ] as const)
        await expect(
          accounting.detailCodeSuggestion(bookId, type, actor),
        ).resolves.toEqual({ code: profile.firstCode });
      expect(
        await db.systemIssuedNumber.findUnique({
          where: { issuedValue: profile.firstCode },
        }),
      ).toBeNull();
      const key = randomUUID();
      for (const illegal of [
        profile.prefix + '0000000',
        '10000001',
        profile.prefix + '001',
        profile.prefix + '00000001',
      ]) {
        await expect(
          run(firstBook, 'save-detail', { ...first, code: illegal }),
        ).rejects.toMatchObject({ status: 422 });
      }
      const saved = await run<Detail>(
        firstBook,
        'save-detail',
        first,
        undefined,
        actor,
        key,
      );
      expect(saved.code).toBe(profile.firstCode);
      expect(
        await run<Detail>(
          firstBook,
          'save-detail',
          first,
          undefined,
          actor,
          key,
        ),
      ).toEqual(saved);
      const following = await Promise.all([
        run<Detail>(firstBook, 'save-detail', first),
        run<Detail>(otherBook, 'save-detail', second),
      ]);
      expect(following.map((row) => row.code).sort()).toEqual([
        profile.prefix + '0000002',
        profile.prefix + '0000003',
      ]);
      expect(
        await db.systemIssuedNumber.findUnique({
          where: { issuedValue: saved.code },
        }),
      ).toMatchObject({
        actorUserId: actor.userId,
        idempotencyKey: 'accounting-detail:' + saved.id,
      });
    }
  });

  it('keeps the earliest free staff code when higher codes are entered manually and prevents cross-ledger duplicates', async () => {
    const profile = financeCodingProfiles[0];
    const firstType = await typeId(firstBook, profile.typeCode);
    const otherType = await typeId(otherBook, profile.typeCode);
    const first = {
      typeId: firstType,
      title: 'Synthetic staff',
      ...(await source(firstBook, profile.prefix)),
    };
    const other = {
      typeId: otherType,
      title: 'Synthetic staff in another ledger',
      ...(await source(otherBook, profile.prefix)),
    };
    await expect(
      accounting.detailCodeSuggestion(otherBook, firstType, actor),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      accounting.detailCodeSuggestion(firstBook, firstType, {
        ...actor,
        permissions: ['finance.read', 'finance.journal.read'],
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      run(firstBook, 'save-detail', { ...first, code: '۲۰۰۰۰۰۰۹' }),
    ).resolves.toMatchObject({ code: '20000009' });
    await expect(
      accounting.detailCodeSuggestion(otherBook, otherType, actor),
    ).resolves.toEqual({ code: '20000004' });

    const sameCode = await Promise.allSettled([
      run(firstBook, 'save-detail', { ...first, code: '20000004' }),
      run(otherBook, 'save-detail', { ...other, code: '20000004' }),
    ]);
    expect(
      sameCode.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      sameCode.find((result) => result.status === 'rejected'),
    ).toMatchObject({
      reason: { status: 409 },
    });

    const legacy = await run<Detail>(otherBook, 'save-detail', {
      typeId: legacyTypeId,
      title: 'Synthetic inactive legacy detail',
      code: '20000005',
      active: false,
    });
    await expect(
      run(firstBook, 'save-detail', { ...first, code: legacy.code }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      accounting.detailCodeSuggestion(firstBook, firstType, actor),
    ).resolves.toEqual({ code: '20000006' });
    await expect(run(firstBook, 'save-detail', first)).resolves.toMatchObject({
      code: '20000006',
    });
    await run(
      otherBook,
      'delete-base-record',
      { entity: 'detail', id: legacy.id },
      legacy.version,
    );
    await expect(
      accounting.detailCodeSuggestion(firstBook, firstType, actor),
    ).resolves.toEqual({ code: '20000005' });
  });

  it('uses the bank identity in each ledger without sharing a detail or reserving a global number', async () => {
    const profile = financeCodingProfiles[3];
    const firstType = await typeId(firstBook, profile.typeCode);
    const otherType = await typeId(otherBook, profile.typeCode);
    const create = (book: string) =>
      bankAccounts.save(bankId, null, accountInput(book), actor);
    const [one, two] = await Promise.all([
      create(firstBook),
      create(otherBook),
    ]);
    expect(one.id).not.toBe(two.id);
    expect([one.accountingCode, two.accountingCode]).toEqual([
      '5000001',
      '5000001',
    ]);
    const input = {
      typeId: firstType,
      title: one.title,
      sourceAccountId: one.id,
    };
    await expect(
      run(firstBook, 'save-detail', { ...input, code: '5000001' }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(
      run(otherBook, 'save-detail', { ...input, typeId: otherType }),
    ).rejects.toMatchObject({ status: 422 });
    const saved = one.accountingDetail!;
    const other = two.accountingDetail!;
    expect(saved).toMatchObject({
      bookId: firstBook,
      sourceAccountId: one.id,
      typeId: firstType,
      code: '5000001',
      currency: 'IRR',
    });
    expect(other).toMatchObject({
      bookId: otherBook,
      sourceAccountId: two.id,
      typeId: otherType,
    });
    expect(saved.id).not.toBe(other.id);
    expect(
      await db.accountingDetail.count({ where: { sourceAccountId: one.id } }),
    ).toBe(1);
    expect(
      await db.accountingDetail.count({
        where: { bookId: otherBook, sourceAccountId: one.id },
      }),
    ).toBe(0);
    expect(other.code).toBe(saved.code);
    await expect(run(firstBook, 'save-detail', input)).rejects.toMatchObject({
      status: 422,
    });
    await expect(
      run(
        firstBook,
        'save-detail',
        { ...input, id: saved.id, code: '5000009' },
        saved.version,
      ),
    ).rejects.toMatchObject({ status: 422 });
    expect(
      await db.systemIssuedNumber.findUnique({
        where: { issuedValue: saved.code },
      }),
    ).toBeNull();
    const follow = await Promise.all([
      create(firstBook),
      create(firstBook),
      create(otherBook),
    ]);
    expect(
      follow
        .slice(0, 2)
        .map((row) => row.accountingCode)
        .sort(),
    ).toEqual(['5000002', '5000003']);
    expect(follow[2].accountingCode).toBe('5000002');
    await expect(
      run(
        firstBook,
        'save-detail',
        { ...input, id: saved.id, sourceAccountId: follow[0].id },
        saved.version,
      ),
    ).rejects.toMatchObject({ status: 422 });
    await run(
      firstBook,
      'delete-base-record',
      { entity: 'detail', id: saved.id },
      saved.version,
    );
    expect(
      await db.accountingDetail.findUnique({ where: { id: other.id } }),
    ).toMatchObject({ code: '5000001', sourceAccountId: two.id });
    expect((await create(firstBook)).accountingCode).toBe('5000004');
    const legacy = await run<Detail>(otherBook, 'save-detail', {
      typeId: legacyTypeId,
      title: 'Legacy bank-like code',
      code: '50000004',
      active: false,
    });
    expect(legacy.code).toBe('50000004');
  });

  it('assigns a number on first attachment only and prevents changing the owning ledger', async () => {
    const { treasury, ...unlinked } = accountInput(otherBook);
    const old = await bankAccounts.save(bankId, null, unlinked, actor);
    expect(old.accountingCode).toBeNull();
    const values = {
      treasury,
      title: old.title,
      isActive: true,
      currencyCode: 'IRR',
      branchId,
    };
    const attached = await bankAccounts.save(
      bankId,
      old.id,
      { ...values, expectedVersion: old.version },
      actor,
    );
    expect(attached.accountingCode).toBe('5000003');
    const renamed = await bankAccounts.save(
      bankId,
      old.id,
      { ...values, title: 'Edited bank', expectedVersion: attached.version },
      actor,
    );
    expect(renamed.accountingCode).toBe(attached.accountingCode);
    expect(renamed.accountingDetail).toMatchObject({
      id: attached.accountingDetail!.id,
      code: attached.accountingCode,
      title: 'Edited bank',
      sourceAccountId: old.id,
    });
    expect(
      await db.accountingDetail.count({ where: { sourceAccountId: old.id } }),
    ).toBe(1);
    await expect(
      db.financeSettlementAccount.update({
        where: { id: old.id },
        data: { accountingCode: '5000008' },
      }),
    ).rejects.toThrow();
    await expect(
      db.financeSettlementAccount.update({
        where: { id: old.id },
        data: {
          treasuryBookId: firstBook,
          bankAccountTypeId: typeByBook.get(firstBook)!,
        },
      }),
    ).rejects.toThrow();
  });

  it('rolls back both records on detail failure and reuses the saved detail on retry', async () => {
    const input = accountInput(firstBook);
    const id = await typeId(firstBook, financeCodingProfiles[3].typeCode);
    await db.accountingConfiguration.update({
      where: { id },
      data: { active: false },
    });
    try {
      await expect(
        bankAccounts.save(bankId, null, input, actor),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await db.financeSettlementAccount.findUnique({
          where: { id: input.requestId },
        }),
      ).toBeNull();
      expect(
        await db.financeBankAccountAudit.count({
          where: { accountId: input.requestId },
        }),
      ).toBe(0);
    } finally {
      await db.accountingConfiguration.update({
        where: { id },
        data: { active: true },
      });
    }
    const saved = await bankAccounts.save(bankId, null, input, actor);
    expect(saved.accountingDetail?.code).toBe(saved.accountingCode);
    expect(await bankAccounts.save(bankId, null, input, actor)).toEqual(saved);
    expect(
      await db.accountingDetail.count({ where: { sourceAccountId: saved.id } }),
    ).toBe(1);
  });

  it('prevents duplicate IBANs across books even on concurrent registration', async () => {
    const iban = 'GB82WEST12345698765432';
    const attempts = await Promise.allSettled(
      [firstBook, otherBook].map((book) =>
        bankAccounts.save(bankId, null, { ...accountInput(book), iban }, actor),
      ),
    );
    expect(attempts.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.find((x) => x.status === 'rejected')).toMatchObject({
      reason: { status: 409 },
    });
  });

  it('round-trips profile fields and masks identifiers in the title list', async () => {
    const backup = await bankAccounts.save(
      bankId,
      null,
      accountInput(firstBook),
      actor,
    );
    const unrelated = await bankAccounts.save(
      bankId,
      null,
      accountInput(otherBook),
      actor,
    );
    const person = await db.customer.create({
      data: {
        kind: 'PERSON',
        firstName: 'Synthetic',
        lastName: 'signer',
        displayName: 'Synthetic signer',
        ownerBranchId: branchId,
        createdByUserId: actor.userId,
        updatedByUserId: actor.userId,
      },
    });
    const method = await db.masterPaymentMethod.create({
      data: {
        code: 'QA-TRANSFER',
        name: 'Synthetic transfer',
        channel: 'BANK_TRANSFER',
        direction: 'PAYMENT',
        createdByUserId: actor.userId,
        updatedByUserId: actor.userId,
      },
    });
    const input = {
      ...accountInput(firstBook),
      bankProfile: {
        creditLimit: '۰۰۲۵٫۵۰',
        reserveBalance: '100',
        materiality: '1.25',
        backupAccountId: backup.id,
        automaticTransfer: true,
        transferMethodId: method.id,
        description: 'Synthetic profile',
        descriptionEn: 'Synthetic EN',
        notes: 'Synthetic notes',
        signerIds: [person.id, person.id],
      },
    };
    await expect(
      bankAccounts.save(
        bankId,
        null,
        {
          ...input,
          bankProfile: { ...input.bankProfile, backupAccountId: unrelated.id },
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      await db.financeSettlementAccount.findUnique({
        where: { id: input.requestId },
      }),
    ).toBeNull();
    const account = await bankAccounts.save(bankId, null, input, actor);
    expect(await bankAccounts.save(bankId, null, input, actor)).toEqual(
      account,
    );
    await expect(
      bankAccounts.save(
        bankId,
        null,
        { ...input, bankProfile: { ...input.bankProfile, notes: 'Different' } },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
    const loaded = await bankAccounts.details(bankId, account.id, actor);
    expect(loaded.bankProfile).toMatchObject({
      creditLimit: '25.5',
      reserveBalance: '100',
      materiality: '1.25',
      notes: 'Synthetic notes',
      backupAccountId: backup.id,
      transferMethodId: method.id,
      signers: [{ id: person.id, name: 'Synthetic signer' }],
    });
    expect(loaded.accountNumber).toBe(input.accountNumber);
    const owners = await detailOwners(
      db,
      { id: firstBook, branchId, baseCurrency: 'IRR' },
      { kind: 'BANK', search: 'Synthetic bank branch' },
    );
    const row = owners.rows.find((item) => item.id === account.id);
    expect(row?.attributes).toMatchObject({
      bankName: 'Synthetic bank',
      bankCode: '00123',
      bankBranchCode: '0002',
      bankAccountType: 'Checking',
    });
    expect(row?.attributes.maskedAccountNumber).not.toBe(input.accountNumber);
    expect(owners.rows.some((item) => item.id === unrelated.id)).toBe(false);
    const { requestId, ...savedInput } = input;
    expect(account.id).toBe(requestId);
    await bankAccounts.save(
      bankId,
      account.id,
      {
        ...savedInput,
        expectedVersion: account.version,
        bankProfile: { ...input.bankProfile, signerIds: [] },
      },
      actor,
    );
    expect(
      (await bankAccounts.details(bankId, account.id, actor)).bankProfile
        ?.signers,
    ).toEqual([]);
    await expect(
      bankAccounts.save(
        bankId,
        account.id,
        { ...savedInput, expectedVersion: account.version },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('links the native company profile to the corporate customer detail in its own branch', async () => {
    const typeIdForCompany = await typeId(
      firstBook,
      financeCodingProfiles[1].typeCode,
    );
    const { data: company } = await newCompany();
    const profile = (await customers.ledgerCompany(company.id, branchId, actor))
      .data;
    expect(profile).toMatchObject({
      code: String(serial).padStart(5, '0'),
      name: company.displayName,
      registrationNumber: String(1000 + serial),
      fields: { companyType: 'سهامی خاص', workflowCode: 'WF-25' },
      addresses: [
        { primary: true, title: 'Office', address: 'Example address' },
      ],
      notes: [{ title: 'Memo', text: 'Internal' }],
      taxRows: [{ operation: 'sale', kind: 'registered' }],
    });
    const { data: person } = await newPerson();
    const otherBranch = await db.branch.create({
      data: { code: randomUUID(), name: 'Different synthetic branch' },
    });
    const { data: otherCompany } = await newCompany(otherBranch.id, {
      ...actor,
      branchIds: [otherBranch.id],
    });
    for (const customerId of [undefined, person.id, otherCompany.id]) {
      await expect(
        run(firstBook, 'save-detail', {
          typeId: typeIdForCompany,
          title: 'Submitted title',
          customerId,
        }),
      ).rejects.toMatchObject({ status: 422 });
    }
    const saved = await run<Detail & { customerId: string; typeId: string }>(
      firstBook,
      'save-detail',
      {
        typeId: typeIdForCompany,
        title: 'Submitted title',
        customerId: company.id,
      },
    );
    expect(saved).toMatchObject({
      code: '30000004',
      title: company.displayName,
      typeId: typeIdForCompany,
      customerId: company.id,
    });
  });

  it('links the compact B2C form to an active Customer and rejects a visitor or unlinked new title', async () => {
    const type = await typeId(firstBook, financeCodingProfiles[2].typeCode);
    const { data: person } = await newPerson();
    const readback = (await customers.ledgerPerson(person.id, branchId, actor))
      .data;
    expect(readback).toMatchObject({
      code: String(serial).padStart(5, '0'),
      firstName: 'Synthetic',
      lastName: 'Buyer',
      gender: 'F',
      birthDate: '2000-01-01',
      fields: { salutation: 'خانم', mobile: '09000000001' },
    });
    await expect(
      run(firstBook, 'save-detail', {
        typeId: type,
        title: 'Unlinked',
      }),
    ).rejects.toMatchObject({ status: 422 });
    const visitor = await db.customer.create({
      data: {
        kind: 'PERSON',
        firstName: 'Synthetic',
        lastName: 'Passenger',
        displayName: 'Synthetic Passenger',
        isCustomer: false,
        isPassenger: true,
        ownerBranchId: branchId,
        createdByUserId: actor.userId,
        updatedByUserId: actor.userId,
      },
    });
    await expect(
      run(firstBook, 'save-detail', {
        typeId: type,
        title: 'Passenger',
        customerId: visitor.id,
      }),
    ).rejects.toMatchObject({ status: 422 });
    const created = await run<Detail & { customerId: string }>(
      firstBook,
      'save-detail',
      {
        typeId: type,
        title: 'Submitted title',
        customerId: person.id,
      },
    );
    expect(created).toMatchObject({
      code: '40000004',
      title: 'Synthetic Buyer',
      customerId: person.id,
    });
  });

  it('accepts manual codes on both linked customer types without renumbering the saved detail on edit', async () => {
    for (const profile of [
      financeCodingProfiles[1],
      financeCodingProfiles[2],
    ]) {
      const type = await typeId(firstBook, profile.typeCode);
      const input = {
        typeId: type,
        title: 'Synthetic customer',
        ...(await source(firstBook, profile.prefix)),
        code: profile.prefix + '0000010',
      };
      const detail = await run<Detail>(firstBook, 'save-detail', input);
      expect(detail.code).toBe(input.code);
      await expect(
        accounting.detailCodeSuggestion(firstBook, type, actor),
      ).resolves.toEqual({ code: profile.prefix + '0000005' });
      await expect(
        run(
          firstBook,
          'save-detail',
          { ...input, id: detail.id, code: profile.prefix + '0000011' },
          detail.version,
        ),
      ).rejects.toMatchObject({ status: 422 });
    }
  });
  it('initializes an older third ledger and saves a site personnel detail with a local source and an eight-digit code', async () => {
    const third = await db.accountingBook.create({
      data: {
        branchId,
        code: 'FC-SITE',
        title: 'Synthetic third ledger',
        baseCurrency: 'IRR',
      },
    });
    await expect(
      run(third.id, 'setup-finance-coding-types', {}),
    ).resolves.toEqual({ created: 4, conflicts: [] });
    await expect(
      run(third.id, 'setup-finance-coding-types', {}),
    ).resolves.toEqual({ created: 0, conflicts: [] });
    const owner = await run<AccountingDetailOwnerV1>(
      third.id,
      'save-detail-owner',
      {
        ownerKind: 'STAFF',
        code: 'SITE-TEST',
        attributes: {
          staffKind: 'site',
          firstName: 'Synthetic storefront',
          lastName: 'Ignored',
          position: 'Ignored',
        },
      },
    );
    expect(owner).toMatchObject({
      title: 'Synthetic storefront',
      attributes: { staffKind: 'site', lastName: '', position: 'سایت' },
    });
    const staffType = await typeId(third.id, financeCodingProfiles[0].typeCode);
    const saved = await run<Detail>(third.id, 'save-detail', {
      typeId: staffType,
      title: owner.title,
      sourceConfigurationId: owner.id,
    });
    expect(saved).toMatchObject({
      title: owner.title,
      sourceConfigurationId: owner.id,
    });
    expect(saved.code).toMatch(/^2(?!0000000)[0-9]{7}$/);
    const snapshot = await accounting.snapshot(third.id, actor);
    expect(snapshot.details).toContainEqual(
      expect.objectContaining({ id: saved.id }),
    );
    expect(
      snapshot.configurations.filter((row) =>
        row.code.startsWith('FIN-CODING-001-'),
      ),
    ).toHaveLength(4);
    await expect(
      run(otherBook, 'save-detail', {
        typeId: await typeId(otherBook, financeCodingProfiles[0].typeCode),
        title: owner.title,
        sourceConfigurationId: owner.id,
      }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it('derives the active ledger from company scope and links the first save without a separate accounting command', async () => {
    const company = await db.legalEntity.findUniqueOrThrow({
      where: { code: 'NIYAYESH_SEIR_SAHAR' },
    });
    await db.accountingBook.update({
      where: { id: firstBook },
      data: { legalEntityId: company.id },
    });
    const ctx = new FinanceFiscalStorage();
    const scope = {
      actorId: actor.userId,
      bookId: firstBook,
      isAggregate: false,
    };
    await ctx.run(scope as never, async () => {
      const options = await bankAccounts.options(bankId, actor);
      expect(options.ledger).toMatchObject({ bookId: firstBook, branchId });
      expect(options.ledger?.types.map((t) => t.id)).toContain(
        typeByBook.get(firstBook),
      );
      const input = accountInput(firstBook);
      const saved = await bankAccounts.save(
        bankId,
        null,
        {
          ...input,
          treasury: {
            bankBranchId,
            bankAccountTypeId: typeByBook.get(firstBook),
          },
        },
        actor,
      );
      expect(saved.treasury?.treasuryBookId).toBe(firstBook);
      expect(saved.accountingDetail).toMatchObject({
        bookId: firstBook,
        code: saved.accountingCode,
        sourceAccountId: saved.id,
      });
      expect(
        await db.accountingDetail.count({
          where: { sourceAccountId: saved.id },
        }),
      ).toBe(1);
    });
  });
});
