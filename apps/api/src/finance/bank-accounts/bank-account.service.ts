import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  hasAccessControl,
  type AuthenticatedActor,
  type CompanyBankAccountV1,
  type TreasuryBankReferencesV1,
  type TreasuryBankProfileInputV1,
  type CompanyBankAccountOptionsV1,
} from '@nora/contracts';
import { type Prisma, type DatabaseClient } from '@nora/database';
import { DatabaseService } from '../../database/database.service';
import { MasterProcurementDirectory } from '../../master-data/master-procurement-directory';
import {
  assertTreasuryBankProfile,
  normalizeTreasuryBankProfile,
  readTreasuryBankProfile,
  saveTreasuryBankProfile,
} from './bank-account-profile';
import { BankAccountCrypto, type BankIdentifiers } from './bank-account.crypto';
import { syncBankDetail } from '../accounting/bank-detail';
import { currentFinanceFiscalRequest } from '../fiscal-context/finance-fiscal-storage';
import {
  bankInput,
  bankUuid,
  bankVersion,
  maskedBankIdentifier,
  normalizeBankIdentifier,
} from './bank-account.validation';

type Account = NonNullable<
  Awaited<ReturnType<DatabaseClient['financeSettlementAccount']['findFirst']>>
>;
const fields = ['accountNumber', 'cardNumber', 'iban'] as const;

@Injectable()
export class BankAccountService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MasterProcurementDirectory)
    private readonly directory: MasterProcurementDirectory,
    @Inject(BankAccountCrypto) private readonly crypto: BankAccountCrypto,
  ) {}

  private require(actor: AuthenticatedActor, manage = false) {
    if (
      !actor.permissions.includes('finance.read') ||
      !actor.permissions.includes('master_data.read') ||
      !hasAccessControl(actor.permissions, 'master-data.resource.banks') ||
      (manage && !actor.permissions.includes('finance.account.manage'))
    )
      throw new ForbiddenException(
        'مجوز مدیریت یا مشاهده حساب بانکی وجود ندارد.',
      );
  }
  private scope(actor: AuthenticatedActor, branchId: string) {
    if (!actor.branchIds.includes(branchId))
      throw new ForbiddenException('شعبه خارج از دسترسی است.');
  }
  private context(row: {
    id: string;
    branchId: string | null;
    bankId: string | null;
  }) {
    return `finance:company-bank:v1:${row.branchId}:${row.bankId}:${row.id}`;
  }
  private projection(
    row: Account,
  ): Omit<CompanyBankAccountV1, 'bankProfile' | 'accountingDetail'> {
    return {
      id: row.id,
      branchId: row.branchId,
      bankId: row.bankId!,
      ...(row.bankAccountTypeId && row.bankBranchId && row.treasuryBookId
        ? {
            treasury: {
              bankAccountTypeId: row.bankAccountTypeId,
              bankBranchId: row.bankBranchId,
              treasuryBookId: row.treasuryBookId,
            },
          }
        : {}),
      title: row.title,
      accountingCode: row.accountingCode ?? null,
      currencyCode: row.currencyCode,
      version: row.version,
      isActive: row.isActive,
      isExternal: row.isExternal ?? false,
      accountNumber: row.maskedAccountNumber,
      cardNumber: row.maskedCardNumber,
      iban: row.maskedIban,
    };
  }
  async options(
    bankId: string,
    actor: AuthenticatedActor,
  ): Promise<CompanyBankAccountOptionsV1> {
    this.require(actor);
    await this.directory.assertBank(bankUuid(bankId));
    const scope = currentFinanceFiscalRequest();
    const bookId =
      scope && !scope.isAggregate && scope.actorId === actor.userId
        ? scope.bookId
        : null;
    const [branches, currencies, book] = await Promise.all([
      this.directory.branches([...actor.branchIds]),
      this.directory.currencies(),
      bookId && actor.permissions.includes('finance.account.manage')
        ? this.db.client.accountingBook.findFirst({
            where: {
              id: bookId,
              active: true,
              allowsPosting: true,
              branchId: { in: [...actor.branchIds] },
              legalEntity: { isActive: true },
            },
            select: { branchId: true, title: true },
          })
        : null,
    ]);
    return {
      ...(book && bookId
        ? {
            ledger: {
              bookId,
              ...book,
              types: await this.db.client.accountingConfiguration.findMany({
                where: { bookId, kind: 'bank-account-types' },
                select: { id: true, title: true, active: true },
                orderBy: { title: 'asc' },
              }),
            },
          }
        : {}),
      branches,
      currencies: currencies.map(({ code, name }) => ({ code, name })),
      canManage: actor.permissions.includes('finance.account.manage'),
    };
  }
  async list(
    bankId: string,
    page: string | undefined,
    actor: AuthenticatedActor,
    companyBranchId?: string,
    bookId?: string,
  ) {
    this.require(actor);
    bankId = bankUuid(bankId);
    if (companyBranchId !== undefined)
      this.scope(actor, bankUuid(companyBranchId));
    if (bookId !== undefined) {
      bankUuid(bookId);
      const scope = currentFinanceFiscalRequest();
      if (
        !companyBranchId ||
        (scope && scope.bookId !== bookId) ||
        !(await this.db.client.accountingBook.findFirst({
          where: { id: bookId, branchId: companyBranchId },
          select: { id: true },
        }))
      )
        throw new NotFoundException('دفتر حسابداری پیدا نشد.');
    }
    const selectedBook = currentFinanceFiscalRequest()?.bookId;
    const number = page === undefined ? 1 : Number(page);
    if (!Number.isSafeInteger(number) || number < 1 || number > 100000)
      throw new BadRequestException('صفحه حساب‌ها معتبر نیست.');
    const rows = await this.db.client.financeSettlementAccount.findMany({
      where: {
        bankId,
        kind: 'BANK',
        deletedAt: null,
        ...(companyBranchId
          ? {
              branchId:
                bookId &&
                actor.permissions.includes('finance.account.manage') &&
                currentFinanceFiscalRequest()?.bookId === bookId
                  ? { in: [...actor.branchIds] }
                  : companyBranchId,
              isExternal: false,
              ...(bookId
                ? {
                    OR: [
                      { treasuryBookId: bookId },
                      {
                        treasuryBookId: null,
                        OR: [
                          { branchId: companyBranchId },
                          { branch: { accountingBooks: { none: {} } } },
                        ],
                      },
                    ],
                  }
                : {}),
            }
          : {
              ...(selectedBook
                ? {
                    AND: [
                      {
                        OR: [
                          { treasuryBookId: selectedBook },
                          { treasuryBookId: null },
                        ],
                      },
                    ],
                  }
                : {}),
              OR: [
                { branchId: { in: [...actor.branchIds] } },
                { branchId: null, isExternal: true },
              ],
            }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 26,
      skip: (number - 1) * 25,
    });
    return {
      items: rows.slice(0, 25).map((row) => this.projection(row)),
      hasMore: rows.length > 25,
      page: number,
    };
  }
  private async find(
    tx: Prisma.TransactionClient,
    bankId: string,
    id: string,
    actor: AuthenticatedActor,
  ) {
    const row = await tx.financeSettlementAccount.findFirst({
      where: {
        id,
        bankId,
        kind: 'BANK',
        deletedAt: null,
        OR: [
          { branchId: { in: [...actor.branchIds] } },
          { branchId: null, isExternal: true },
        ],
      },
    });
    if (!row) throw new NotFoundException('حساب بانکی پیدا نشد.');
    return row;
  }
  private async audit(
    tx: Prisma.TransactionClient,
    row: Account,
    actor: AuthenticatedActor,
    action: string,
    before?: Omit<CompanyBankAccountV1, 'bankProfile' | 'accountingDetail'>,
  ) {
    await tx.financeBankAccountAudit.create({
      data: {
        accountId: row.id,
        actorUserId: actor.userId,
        action,
        metadata: {
          branchId: row.branchId,
          bankId: row.bankId,
          version: row.version,
          ...(before ? { before: { ...before } } : {}),
          after: { ...this.projection(row) },
        },
      },
    });
  }
  async details(bankId: string, id: string, actor: AuthenticatedActor) {
    this.require(actor, true);
    bankId = bankUuid(bankId);
    id = bankUuid(id);
    return this.db.client.$transaction(async (tx) => {
      const row = await this.find(tx, bankId, id, actor);
      const identifiers = this.crypto.open(
        row.bankIdentifiers,
        this.context(row),
      );
      await this.audit(tx, row, actor, 'REVEAL');
      const bankProfile = row.treasuryBookId
        ? await readTreasuryBankProfile(tx, row.id)
        : undefined;
      return {
        ...this.projection(row),
        ...identifiers,
        ...(bankProfile ? { bankProfile } : {}),
      };
    });
  }
  async remove(
    bankId: string,
    id: string,
    input: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, true);
    bankId = bankUuid(bankId);
    id = bankUuid(id);
    const expectedVersion = bankVersion(
      bankInput(input, ['expectedVersion']).expectedVersion,
    );
    return this.db.client.$transaction(
      async (tx) => {
        const current = await this.find(tx, bankId, id, actor);
        if (current.version !== expectedVersion)
          throw new ConflictException(
            'حساب هم‌زمان تغییر کرده است؛ دوباره آن را باز کنید.',
          );
        const usage = await tx.financeSettlementAccount.findUniqueOrThrow({
          where: { id },
          include: { _count: true },
        });
        if (
          Object.entries(usage._count).some(
            ([key, count]) => key !== 'bankAccountAudits' && count > 0,
          )
        )
          throw new ConflictException('حساب بانکی استفاده‌شده قابل حذف نیست.');
        const result = await tx.financeSettlementAccount.updateMany({
          where: {
            id,
            bankId,
            branchId: current.branchId,
            version: expectedVersion,
            deletedAt: null,
          },
          data: {
            isActive: false,
            deletedAt: new Date(),
            version: { increment: 1 },
          },
        });
        if (result.count !== 1)
          throw new ConflictException(
            'حساب هم‌زمان تغییر کرده است؛ دوباره آن را باز کنید.',
          );
        await this.audit(
          tx,
          { ...current, isActive: false, version: current.version + 1 },
          actor,
          'DELETE',
          this.projection(current),
        );
        return { id };
      },
      { isolationLevel: 'Serializable' },
    );
  }
  private identifiers(
    input: Record<string, unknown>,
    previous: BankIdentifiers,
    isExternal = false,
  ): BankIdentifiers {
    const values = { ...previous };
    for (const field of fields)
      if (Object.hasOwn(input, field))
        values[field] = normalizeBankIdentifier(field, input[field]);
    if (!isExternal && fields.every((field) => !values[field]))
      throw new BadRequestException(
        'حداقل یکی از شماره حساب، کارت یا شبا را وارد کنید.',
      );
    return values;
  }
  private protectedData(values: BankIdentifiers, context: string) {
    return {
      bankIdentifiers: this.crypto.seal(values, context),
      maskedAccountNumber: maskedBankIdentifier(values.accountNumber),
      maskedCardNumber: maskedBankIdentifier(values.cardNumber),
      maskedIban: maskedBankIdentifier(values.iban),
      maskedIdentifier: maskedBankIdentifier(
        values.iban ?? values.accountNumber ?? values.cardNumber,
      ),
      accountFingerprint: this.crypto.fingerprint(
        'accountNumber',
        values.accountNumber,
      ),
      cardFingerprint: this.crypto.fingerprint('cardNumber', values.cardNumber),
      ibanFingerprint: this.crypto.fingerprint('iban', values.iban),
    };
  }
  private async savedAccount(
    tx: Prisma.TransactionClient,
    row: Account,
    previousActive?: boolean,
  ): Promise<CompanyBankAccountV1> {
    const saved: CompanyBankAccountV1 = this.projection(row);
    if (row.treasuryBookId)
      saved.accountingDetail = await syncBankDetail(tx, row, previousActive);
    return saved;
  }
  // A legacy alias may keep its own history without being linked. Once one
  // record is attached, every other alias must remain outside the ledger.
  private async checkBankIdentity(
    tx: Prisma.TransactionClient,
    id: string,
    bankId: string,
    data: ReturnType<BankAccountService['protectedData']>,
    existingIdentifiers: boolean,
  ) {
    // One bank can appear under multiple master records. Serialize matching identifiers
    // even when different company books (and hence different code locks) are selected.
    const { ibanFingerprint, cardFingerprint, accountFingerprint } = data;
    const keys = [
      ibanFingerprint,
      cardFingerprint,
      accountFingerprint && bankId + accountFingerprint,
    ];
    for (const key of keys.filter(Boolean).sort()) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'bank-identity:' + key},0))::text`;
    }
    const duplicate = await tx.financeSettlementAccount.findFirst({
      where: {
        kind: 'BANK',
        isExternal: false,
        deletedAt: null,
        id: { not: id },
        ...(existingIdentifiers ? { treasuryBookId: { not: null } } : {}),
        OR: [
          ...(ibanFingerprint ? [{ ibanFingerprint }] : []),
          ...(cardFingerprint ? [{ cardFingerprint }] : []),
          ...(accountFingerprint ? [{ bankId, accountFingerprint }] : []),
        ],
      },
      select: { id: true },
    });
    if (duplicate)
      throw new ConflictException(
        'این حساب بانکی قبلاً ثبت شده است. حساب موجود را ویرایش کنید.',
      );
  }
  async save(
    bankId: string,
    id: string | null,
    body: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, true);
    bankId = bankUuid(bankId);
    if (id) id = bankUuid(id);
    const input = bankInput(body, [
      'title',
      'currencyCode',
      'isActive',
      'isExternal',
      'branchId',
      ...fields,
      'treasury',
      'bankProfile',
      ...(id ? ['expectedVersion'] : ['requestId']),
    ]);
    if (input.isExternal !== undefined && typeof input.isExternal !== 'boolean')
      throw new BadRequestException('اطلاعات حساب بانکی معتبر نیست.');
    const bankProfile =
      input.bankProfile === undefined
        ? undefined
        : normalizeTreasuryBankProfile(input.bankProfile);
    const expectedVersion = id ? bankVersion(input.expectedVersion) : null;
    const requestId = id ?? bankUuid(input.requestId);
    try {
      return await this.db.client.$transaction(
        async (tx) => {
          await this.directory.assertBank(bankId, tx);
          const current = id ? await this.find(tx, bankId, id, actor) : null;
          const isExternal = (input.isExternal ??
            current?.isExternal ??
            false) as boolean;
          if (
            (input.title !== undefined && typeof input.title !== 'string') ||
            (typeof input.title === 'string' &&
              input.title.trim().length > 160) ||
            (!isExternal &&
              (typeof input.title !== 'string' || !input.title.trim())) ||
            (input.currencyCode != null &&
              input.currencyCode !== '' &&
              (typeof input.currencyCode !== 'string' ||
                !/^[A-Z]{3}$/.test(input.currencyCode))) ||
            (!isExternal && !input.currencyCode) ||
            (input.isActive !== undefined &&
              typeof input.isActive !== 'boolean') ||
            (!isExternal && typeof input.isActive !== 'boolean')
          )
            throw new BadRequestException('اطلاعات حساب بانکی معتبر نیست.');
          const title =
            typeof input.title === 'string' ? input.title.trim() : '';
          const currencyCode = (input.currencyCode || null) as string | null;
          const isActive = (input.isActive ??
            current?.isActive ??
            true) as boolean;
          const branchValue = Object.hasOwn(input, 'branchId')
            ? input.branchId
            : current?.branchId;
          const branchId =
            branchValue == null || branchValue === ''
              ? null
              : bankUuid(branchValue);
          if (!isExternal && !branchId)
            throw new BadRequestException('شعبه خارج از دسترسی است.');
          if (branchId) {
            this.scope(actor, branchId);
            const branches = await this.directory.branches([branchId], tx);
            if (!branches.some((branch) => branch.id === branchId))
              throw new BadRequestException('شعبه خارج از دسترسی است.');
          }
          if (currencyCode)
            await this.directory.assertCurrency(currencyCode, tx);
          const scope = currentFinanceFiscalRequest();
          if (
            !isExternal &&
            scope &&
            (!scope.bookId ||
              scope.actorId !== actor.userId ||
              scope.isAggregate)
          )
            throw new ForbiddenException('دفتر شرکت فعال را انتخاب کنید.');
          if (
            !isExternal &&
            scope &&
            !current?.treasuryBookId &&
            !input.treasury
          )
            throw new BadRequestException(
              'شماره حساب، شعبه بانک و نوع حساب را وارد کنید.',
            );
          let treasury: TreasuryBankReferencesV1 | undefined;
          if (input.treasury !== undefined || current?.treasuryBookId) {
            const refs =
              input.treasury !== undefined
                ? bankInput(input.treasury, [
                    'treasuryBookId',
                    'bankAccountTypeId',
                    'bankBranchId',
                  ])
                : current!;
            treasury = {
              treasuryBookId: bankUuid(refs.treasuryBookId ?? scope?.bookId),
              bankBranchId: bankUuid(refs.bankBranchId),
              bankAccountTypeId: bankUuid(refs.bankAccountTypeId),
            };
            if (
              isExternal ||
              !branchId ||
              (current?.treasuryBookId &&
                current.treasuryBookId !== treasury.treasuryBookId)
            )
              throw new BadRequestException('دفتر حساب بانکی معتبر نیست.');
            if (scope && scope.bookId !== treasury.treasuryBookId)
              throw new ForbiddenException('دفتر شرکت فعال را انتخاب کنید.');
            // A legacy account may belong to a shared operational branch with no ledger.
            // Keep its branch and encryption context. Require access to BOTH branches.
            const crossBranch =
              !!current &&
              current.branchId === branchId &&
              scope?.bookId === treasury.treasuryBookId &&
              !scope.isAggregate &&
              scope.actorId === actor.userId &&
              (await tx.branch.findFirst({
                where: { id: branchId, accountingBooks: { none: {} } },
                select: { id: true },
              }));
            if (crossBranch && current && !current.treasuryBookId) {
              const conflicts = await tx.$queryRaw<
                { id: string }[]
              >`SELECT f.id FROM finance_accounting_events f
                WHERE f."settlementAccountId"=${current.id}::uuid AND NOT EXISTS (
                 SELECT 1 FROM accounting_books b WHERE b.id=${treasury.treasuryBookId}::uuid AND accounting_event_matches_book(f,b)
                ) LIMIT 1`;
              if (conflicts.length)
                throw new ConflictException(
                  'سوابق این حساب متعلق به یک دفتر مشخص نیست. ابتدا مغایرت را بررسی کنید.',
                );
            }
            const type = await tx.accountingConfiguration.findFirst({
              where: {
                id: treasury.bankAccountTypeId,
                bookId: treasury.treasuryBookId,
                kind: 'bank-account-types',
                ...(treasury.bankAccountTypeId !== current?.bankAccountTypeId
                  ? { active: true }
                  : {}),
                book: crossBranch
                  ? {
                      branchId: { in: [...actor.branchIds] },
                      active: true,
                      allowsPosting: true,
                      legalEntity: { isActive: true },
                    }
                  : {
                      branchId,
                      ...(scope
                        ? {
                            active: true,
                            allowsPosting: true,
                            legalEntity: { isActive: true },
                          }
                        : {}),
                    },
              },
              select: { id: true },
            });
            if (!type)
              throw new BadRequestException(
                'نوع حساب بانکی در دفتر انتخاب‌شده معتبر نیست.',
              );
            if (treasury.bankBranchId !== current?.bankBranchId)
              await this.directory.assertBankBranch(
                treasury.bankBranchId,
                bankId,
                tx,
              );
          }
          if (bankProfile && !treasury)
            throw new BadRequestException(
              'برای اطلاعات تکمیلی حساب، دفتر و شعبه بانک را انتخاب کنید.',
            );
          if (
            current &&
            treasury &&
            current.treasuryBookId !== treasury.treasuryBookId &&
            (await tx.accountingDetail.count({
              where: {
                sourceAccountId: current.id,
                bookId: { not: treasury.treasuryBookId },
              },
            }))
          )
            throw new ConflictException(
              'حساب بانکی به تفصیلی دفتر دیگری متصل است.',
            );
          if (current && id) {
            if (current.version !== expectedVersion)
              throw new ConflictException(
                'حساب هم‌زمان تغییر کرده است؛ دوباره آن را باز کنید.',
              );
            if (
              !isExternal &&
              !current.isExternal &&
              (current.currencyCode !== currencyCode ||
                current.branchId !== branchId)
            )
              throw new BadRequestException(
                'ارز حساب ثبت‌شده قابل تغییر نیست.',
              );
            if (
              current.branchId !== branchId ||
              current.currencyCode !== currencyCode ||
              (current.isExternal ?? false) !== isExternal
            ) {
              const usage = await tx.financeSettlementAccount.findUniqueOrThrow(
                {
                  where: { id },
                  include: { _count: true },
                },
              );
              if (
                Object.entries(usage._count).some(
                  ([key, count]) => key !== 'bankAccountAudits' && count > 0,
                )
              )
                throw new ConflictException(
                  'حساب بانکی استفاده‌شده قابل تغییر نوع، شعبه یا ارز نیست.',
                );
            }
            const identifiers = this.identifiers(
              input,
              this.crypto.open(current.bankIdentifiers, this.context(current)),
              isExternal,
            );
            if (treasury && !identifiers.accountNumber)
              throw new BadRequestException('شماره حساب الزامی است.');
            if (
              current.isExternal &&
              (Object.hasOwn(input, 'accountNumber') ||
                Object.hasOwn(input, 'iban')) &&
              (this.crypto.fingerprint(
                'accountNumber',
                identifiers.accountNumber,
              ) !== current.accountFingerprint ||
                this.crypto.fingerprint('iban', identifiers.iban) !==
                  current.ibanFingerprint) &&
              (await tx.financeBeneficiary.count({ where: { accountId: id } }))
            )
              throw new ConflictException(
                'برای تغییر شماره حساب ذی‌نفع، حساب جدید معرفی کنید.',
              );
            if (bankProfile && treasury && branchId) {
              const retained = await readTreasuryBankProfile(tx, id);
              await assertTreasuryBankProfile(
                tx,
                this.directory,
                { id, branchId, bookId: treasury.treasuryBookId, currencyCode },
                bankProfile,
                retained,
              );
            }
            const protectedData = this.protectedData(
              identifiers,
              this.context({ ...current, branchId }),
            );
            if (treasury)
              await this.checkBankIdentity(
                tx,
                id,
                bankId,
                protectedData,
                !current.isExternal &&
                  current.accountFingerprint ===
                    protectedData.accountFingerprint &&
                  current.ibanFingerprint === protectedData.ibanFingerprint &&
                  current.cardFingerprint === protectedData.cardFingerprint,
              );
            const result = await tx.financeSettlementAccount.updateMany({
              where: {
                id,
                bankId,
                branchId: current.branchId,
                version: expectedVersion!,
              },
              data: {
                title,
                isActive,
                isExternal,
                branchId,
                currencyCode,
                ...treasury,
                ...protectedData,
                version: { increment: 1 },
              },
            });
            if (result.count !== 1)
              throw new ConflictException(
                'حساب هم‌زمان تغییر کرده است؛ دوباره آن را باز کنید.',
              );
            if (bankProfile) await saveTreasuryBankProfile(tx, id, bankProfile);
            const row = await this.find(tx, bankId, id, actor);
            await this.audit(
              tx,
              row,
              actor,
              'UPDATE',
              this.projection(current),
            );
            return this.savedAccount(tx, row, current.isActive);
          }
          const identifiers = this.identifiers(
            input,
            {
              accountNumber: null,
              cardNumber: null,
              iban: null,
            },
            isExternal,
          );
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`company-bank:${requestId}`}, 0))::text`;
          const previous = await tx.financeSettlementAccount.findUnique({
            where: { id: requestId },
          });
          const protectedData = this.protectedData(
            identifiers,
            this.context({ id: requestId, bankId, branchId }),
          );
          if (treasury && !identifiers.accountNumber)
            throw new BadRequestException('شماره حساب الزامی است.');
          if (previous) {
            const storedProfile = bankProfile
              ? await readTreasuryBankProfile(tx, requestId)
              : undefined;
            if (
              (bankProfile &&
                Object.entries(bankProfile).some(
                  ([key, expected]) =>
                    JSON.stringify(
                      storedProfile?.[key as keyof TreasuryBankProfileInputV1],
                    ) !== JSON.stringify(expected),
                )) ||
              (previous.treasuryBookId ?? null) !==
                (treasury?.treasuryBookId ?? null) ||
              (previous.bankBranchId ?? null) !==
                (treasury?.bankBranchId ?? null) ||
              (previous.bankAccountTypeId ?? null) !==
                (treasury?.bankAccountTypeId ?? null) ||
              previous.bankId !== bankId ||
              previous.branchId !== branchId ||
              previous.kind !== 'BANK' ||
              previous.title !== title ||
              previous.currencyCode !== currencyCode ||
              previous.isActive !== isActive ||
              (previous.isExternal ?? false) !== isExternal ||
              previous.accountFingerprint !==
                protectedData.accountFingerprint ||
              previous.cardFingerprint !== protectedData.cardFingerprint ||
              previous.ibanFingerprint !== protectedData.ibanFingerprint
            )
              throw new ConflictException(
                'این درخواست قبلاً با اطلاعات دیگری ثبت شده است.',
              );
            return this.savedAccount(tx, previous, previous.isActive);
          }
          if (bankProfile && treasury && branchId)
            await assertTreasuryBankProfile(
              tx,
              this.directory,
              {
                id: requestId,
                branchId,
                bookId: treasury.treasuryBookId,
                currencyCode,
              },
              bankProfile,
            );
          if (treasury)
            await this.checkBankIdentity(
              tx,
              requestId,
              bankId,
              protectedData,
              false,
            );
          const row = await tx.financeSettlementAccount.create({
            data: {
              id: requestId,
              branchId,
              bankId,
              kind: 'BANK',
              title,
              currencyCode,
              isActive,
              isExternal,
              createdByUserId: actor.userId,
              ...treasury,
              ...protectedData,
            },
          });
          if (bankProfile)
            await saveTreasuryBankProfile(tx, row.id, bankProfile);
          await this.audit(tx, row, actor, 'CREATE');
          return this.savedAccount(tx, row);
        },
        {
          maxWait: 15000,
          timeout: 15000,
          isolationLevel: id ? 'Serializable' : 'ReadCommitted',
        },
      );
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2034'
      )
        throw new ConflictException(
          'حساب هم‌زمان تغییر کرده است؛ دوباره آن را باز کنید.',
        );
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2002'
      )
        throw new ConflictException(
          'حساب یا شماره واردشده قبلاً برای این بانک و شعبه ثبت شده است.',
        );
      throw error;
    }
  }
}
