import {
  assertOperationalCommand,
  assertOperationalTypes,
  legacyFixtures,
} from './accounting-fixtures';
import { shareDetail } from './shared-details.public';
import {
  inboxEventFilter,
  validatePurchaseRevision,
} from './inbox-event-filter';
import { companyBalances } from './company-balances';
import {
  companyKinds,
  defaultBookPeriod,
  requireSourceBook,
} from './event-book';
import {
  generalBaseFields,
  isGeneralBaseKind,
  type GeneralBaseField,
} from '@nora/contracts';
import { DocumentsService } from '../../documents/documents.service';
import {
  dailyCommand,
  type Journal as DailyJournal,
} from './daily-posting-engine';
import { dailyRegister } from './daily-posting-register';
import {
  allowsManualFinanceCode,
  detailOwnerKind,
  financeCodingProfileForValue,
  financeCodingProfile,
  financeCodingProfiles,
} from '@nora/contracts';
import { assertFinanceCodeUnissued } from '../../system-management/finance-coding.public';
import {
  allocateFinanceAccountingCode,
  assertFinanceCodingTypeUnchanged,
  newFinanceCodingTypes,
  setupFinanceCodingTypes,
  suggestFinanceAccountingCode,
} from './finance-coding-types';
import {
  newOwnerTypes,
  detailOwners,
  saveDetailOwner,
  resolveDetailOwner,
} from './detail-owners';
import { bankCommand, bankReport } from './bank-reconciliation';
import { beneficiaryRegister, saveBeneficiary } from '../payments/bank-payee';
import {
  voidedSalesReceiptEvent,
  voidedSalesReceiptIds,
} from '../../sales/sales-receipt-void.public';
import { fiscalYearAttributes } from './accounting.fiscal-year';
import {
  resolveJournalReportingAmounts,
  type JournalReportingLine,
} from './journal-reporting-currency';
import { readAccountingJournal } from './accounting-journal-read';
import { FinanceSourceReferences } from '../source-read/finance-source-references.service';
import { listFilterAttributes } from './accounting-list-filter';
import {
  readOrderedBalance,
  readOrderedTurnover,
} from './accounting.balance-priorities';
import { trialBalanceTable } from './accounting.trial-balance';
import { codingStandardAttributes } from './accounting.coding-standard';
import {
  copyStandardCodes,
  seedStandardCatalogs,
  standardCommand,
  standardMapping,
  standardTurnover,
  syncStandardEntities,
} from './accounting-standard-ledger';
import {
  SALES_CONTRACT_EVENT,
  hasPendingSalesContractAccounting,
  assertSalesContractJournalReversible,
  validateSalesContractAccounts,
  validateSalesContractAccountingSource,
} from './sales-contract-accounting.public';
import {
  workflowPostingContext,
  captureWorkflow,
  workflowJournal,
  cancelWorkflow,
  workflowList,
  workflowSources,
  assertWorkflowsClosed,
} from './accounting.workflows';
import {
  isReceiptAllocation,
  postedReceiptBasis,
} from './receipt-funds.public';
import { receiptAllocationLines } from './receipt-allocation-journal';
import { accountingOwner } from '../../customers/accounting-owner.directory';
import {
  detailWidth,
  detailDigits,
  detailTypeKey,
  nextDetailCode,
  paddedDetailCode,
  accountingFinancialEventLabels,
} from '@nora/contracts';
import { validateAcademySalesDetail } from './academy-sales-detail';
import {
  accountingDetailLevels,
  accountingDetailTypeIds,
  isAccountingDetailLevelEnabled,
  type AccountingDetailField,
  type AccountingDetailIds,
} from '@nora/contracts';
import {
  detailFields,
  detailIds,
  journalDetailSql,
  lineDetails,
} from './accounting.detail-levels';
import {
  FINANCIAL_RULE_KIND,
  financialDate,
  financialEventLines,
  ruleMatches,
} from './accounting.financial-events';
import { createHash, randomUUID } from 'node:crypto';
import {
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@nora/database';
import type {
  AccountingAttributes,
  AccountingFinancialEventPageV1,
  AccountingCommandV1,
  AuthenticatedActor,
  IamPermissionCode,
} from '@nora/contracts';
import { DatabaseService } from '../../database/database.service';
import { AccountingCompanyScope } from './accounting-company-scope';
import { FinanceFiscalStorage } from '../fiscal-context/finance-fiscal-storage';
import { accountingFiscalMetadataActions } from '../fiscal-context/accounting-fiscal-actions';
import { assertAccountingFiscalCommand } from '../fiscal-context/accounting-fiscal-command';
import { ContractCompanyScope } from '../../sales/contract-company-scope.public';
import { MasterDataService } from '../../master-data/master-data.service';
import { accountingCurrencies } from './accounting.currency-directory';
import { IamFinanceDirectory } from '../../iam/iam-finance-directory';
import { DecimalValue } from '../finance.money';
import * as v from './accounting.validation';
import { contractLedgerActivity } from './contract-ledger-activity';
import { SalesFinanceContractRead } from '../../sales/finance-contract-read.public';
import { readAccountBrowser } from './accounting-account-browser';
import {
  importTaxReference,
  saveTaxMapping,
  taxKind,
  taxMappingView,
} from './tax-reference';
import {
  finalizeSeasonal,
  seasonalLayout,
  seasonalPreview,
  seasonalSnapshot,
  setSeasonalRegion,
} from './seasonal-report';
import { hasAccessControl } from '@nora/contracts';
import {
  saveTreasuryInstrument,
  treasuryInstruments,
} from './treasury-instruments';
import {
  treasuryConfigAttributes,
  treasuryConfigKinds,
} from './accounting-treasury';
import {
  executeAccountSetup,
  validateGroupDetailAllocations,
  validateSetupDetail,
} from './accounting.accounts';
import { setupNotes } from './accounting.setup-notes';
import { allocationTargets, allocateAmount } from './accounting.allocation';
import {
  accountControlFilters,
  validateAccountForm,
} from './accounting.account-form';
import { FinanceInboxService } from '../finance-inbox.service';
import {
  reorderJournals,
  numberJournalPreview,
  compareDocumentOrder,
  validateTemplateAssignments,
} from './accounting.documents';
import { documentSqlFilter } from './accounting.document-sql-filters';
import {
  documentFigures,
  documentFigureStatuses,
} from './accounting.document-figures';
import {
  documentPostingPreview,
  documentPostingInterval,
} from './accounting.document-posting';
import { automaticDocumentPreview } from './accounting.document-automatic';
import { generalDocumentPreview } from './accounting.document-general';
import { sourceRevaluationPreview } from './accounting.document-revaluation';
import { documentTransferPreview } from './accounting.document-transfer';
import { documentStatementBasis } from './accounting.document-statement';
import {
  distributeClosing,
  selectClosingLots,
  validateHistoricalCarry,
} from './accounting.year-end';

type Tx = Prisma.TransactionClient;
type BufferedStateEvent = {
  journalId: string;
  eventType: 'CREATE' | 'STATUS' | 'MOVE';
  fromStatus?: string | null;
  toStatus?: string | null;
  journalVersion: number;
  oldPeriodId?: string | null;
  newPeriodId?: string | null;
  oldDocumentDate?: string | null;
  newDocumentDate?: string | null;
  reason?: string | null;
};
type AccountingTemplateWithLines = Prisma.AccountingTemplateGetPayload<{
  include: { lines: true };
}>;
const templateSourceAssignments = (
  attributes: unknown,
): Record<string, number> => {
  const value = v.attributes(attributes).sourceAssignments;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return v.object(parsed) as Record<string, number>;
  } catch {
    v.rule('تخصیص حساب‌های الگو معتبر نیست.');
  }
};
const templateDto = (template: AccountingTemplateWithLines) => ({
  ...template,
  lines: template.lines.map((line) => ({
    ...line,
    percentage: v.decimal(line.percentage.toFixed(8))!,
    parentPosition:
      templateSourceAssignments(template.attributes)[String(line.position)] ??
      null,
  })),
});
const journalInclude = { lines: { orderBy: { position: 'asc' as const } } };
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [k, canonical(v)]),
        )
      : value;
const without = (
  input: Record<string, string | boolean | string[]>,
  keys: readonly string[],
) =>
  Object.fromEntries(
    Object.entries(input).filter(([key]) => !keys.includes(key)),
  );
const detailTypeRules = (attrs: ReturnType<typeof v.attributes>) =>
  JSON.stringify(
    canonical(
      without(
        {
          parentTypeId: '',
          defaultFirstCode: '',
          enforceParent: false,
          ...attrs,
        },
        ['notes'],
      ),
    ),
  );
const journalWritableAttributes = ['auxiliaryNumber', 'descriptionEn'];
const lineWritableAttributes = [
  'descriptionEn',
  'trackingNumber',
  'trackingDate',
];
const resetApprovalAttributes = (value: unknown) =>
  without(v.attributes(value), [
    'approvalPolicyId',
    'approvalPolicyVersion',
    'warnings',
  ]);
const kinds = [
  ...Object.keys(generalBaseFields),
  ...treasuryConfigKinds,
  'coding-standards',
  'accounting-list-filters',
  'approval-policies',
  'fiscal-years',
  'voucher-types',
  'detail-types',
  'account-mappings',
  'allocation-templates',
  'posting-rules',
  'tax-settings',
  'tax-invoices',
  'tax-returns',
];
// Compare posting semantics, treating absent optional form fields as defaults.
const accountRules = (value: unknown, permanent = true) => {
  const attrs = v.attributes(value);
  return {
    ...Object.fromEntries(
      ['traceable', 'multiCurrency', 'revaluable', 'zeroBalanceAtClose'].map(
        (key) => [key, attrs[key] === true],
      ),
    ),
    natureControl: attrs.natureControl || 'NONE',
    natureControlScope:
      attrs.natureControlScope ||
      (attrs.natureControl && attrs.natureControl !== 'NONE'
        ? 'ACCOUNT'
        : 'NONE'),
    accountType: attrs.accountType || (permanent ? 'PERMANENT' : 'TEMPORARY'),
  };
};

@Injectable()
export class AccountingService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(IamFinanceDirectory) private readonly identity: IamFinanceDirectory,
    @Optional()
    @Inject(FinanceInboxService)
    private readonly finance?: FinanceInboxService,
    @Optional()
    @Inject(MasterDataService)
    private readonly master?: MasterDataService,
    @Optional()
    @Inject(ContractCompanyScope)
    private readonly companyScope?: ContractCompanyScope,
    @Optional()
    @Inject(AccountingCompanyScope)
    private readonly ledgerCompanies?: AccountingCompanyScope,
    @Optional()
    @Inject(FinanceFiscalStorage)
    private readonly fiscal?: FinanceFiscalStorage,
    @Optional()
    @Inject(FinanceSourceReferences)
    private readonly sourceReferences?: FinanceSourceReferences,
    @Optional()
    @Inject(DocumentsService)
    private readonly documents?: DocumentsService,
    @Optional()
    @Inject(SalesFinanceContractRead)
    private readonly salesReader?: SalesFinanceContractRead,
  ) {}
  private require(
    actor: AuthenticatedActor,
    permission: IamPermissionCode = 'finance.journal.read',
  ) {
    if (
      !actor.permissions.includes('finance.read') ||
      !actor.permissions.includes(permission)
    )
      throw new ForbiddenException({
        code: 'ACCOUNTING_FORBIDDEN',
        message: 'مجوز این عملیات حسابداری را ندارید.',
      });
  }
  private async book(
    tx: Tx,
    id: string,
    actor: AuthenticatedActor,
    allowUnassigned = false,
  ) {
    v.uuid(id);
    const row = await tx.accountingBook.findFirst({
      where: { id, branchId: { in: actor.branchIds } },
    });
    if (!row) throw new NotFoundException('دفتر حسابداری پیدا نشد.');
    if (this.ledgerCompanies) {
      const scope = await this.ledgerCompanies.current(actor);
      if (
        !scope.isAggregate &&
        row.legalEntityId !== scope.company?.id &&
        !(allowUnassigned && !row.legalEntityId)
      )
        throw new NotFoundException(
          'دفتر حسابداری در شرکت فعال در دسترس نیست.',
        );
    }
    return row;
  }
  async companyBalances(actor: AuthenticatedActor, year?: string) {
    this.require(actor);
    if (!actor.permissions.includes('legal-entity.aggregate.read'))
      throw new ForbiddenException();
    const scope = await this.ledgerCompanies?.current(actor);
    if (!scope?.isAggregate) throw new ForbiddenException();
    return this.database.client.$transaction(
      (tx) => companyBalances(tx, actor.branchIds, scope.companies, year),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  /** Aggregate register across fiscal periods. No journal lines or amounts leave the ledger. */
  async journalRegister(
    status: string,
    rawPage: string,
    actor: AuthenticatedActor,
  ) {
    this.require(actor);
    if (!actor.permissions.includes('legal-entity.aggregate.read'))
      throw new ForbiddenException();
    const scope = await this.ledgerCompanies?.current(actor);
    if (!scope?.isAggregate) throw new ForbiddenException();
    const page = Number(rawPage ?? 1);
    if (
      !['DRAFT', 'POSTED'].includes(status) ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 100000
    )
      v.invalid('فیلتر نامعتبر است.');
    const companies = new Map(scope.companies.map((c) => [c.id, c.title]));
    const where: Prisma.AccountingJournalWhereInput = {
      status,
      book: {
        branchId: { in: actor.branchIds },
        OR: [
          { legalEntityId: null },
          { legalEntityId: { in: [...companies.keys()] } },
        ],
      },
    };
    const [total, rows] = await this.database.client.$transaction(
      [
        this.database.client.accountingJournal.count({ where }),
        this.database.client.accountingJournal.findMany({
          where,
          orderBy: { id: 'asc' },
          take: 50,
          skip: (page - 1) * 50,
          select: {
            id: true,
            number: true,
            book: { select: { branchId: true, legalEntityId: true } },
          },
        }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      data: rows.map((r) => ({
        id: r.id,
        number: r.number,
        branchId: r.book.branchId,
        company: r.book.legalEntityId
          ? {
              id: r.book.legalEntityId,
              name: companies.get(r.book.legalEntityId)!,
            }
          : null,
      })),
      meta: { total, page, period: 'ALL' as const },
    };
  }

  async books(actor: AuthenticatedActor) {
    this.require(actor);
    const scope = await this.ledgerCompanies?.current(actor);
    const allBooks = await this.database.client.accountingBook.findMany({
      where: { branchId: { in: actor.branchIds } },
      orderBy: { code: 'asc' },
    });
    return {
      books:
        scope && !scope.isAggregate
          ? allBooks.filter((book) => book.legalEntityId === scope.company?.id)
          : allBooks,
      unassignedBooks: scope
        ? allBooks.filter((book) => !book.legalEntityId)
        : [],
      branches: await this.identity.branches(actor.branchIds),
      ...(scope ?? {}),
    };
  }
  private async subsidiaryTargetBooks(
    tx: Tx,
    bookId: string,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'finance.account.manage');
    await this.book(tx, bookId, actor);
    const scope = await this.ledgerCompanies?.current(actor);
    return tx.accountingBook.findMany({
      where: {
        id: { not: bookId },
        active: true,
        branchId: { in: actor.branchIds },
        ...(scope
          ? { legalEntityId: { in: scope.companies.map((row) => row.id) } }
          : {}),
      },
      orderBy: { code: 'asc' },
    });
  }
  async subsidiaryMappingTargets(bookId: string, actor: AuthenticatedActor) {
    const books = await this.subsidiaryTargetBooks(
      this.database.client,
      bookId,
      actor,
    );
    const ids = books.map((row) => row.id);
    if (!ids.length) return [];
    const [accounts, details] = await Promise.all([
      this.database.client.accountingAccount.findMany({
        where: { bookId: { in: ids }, level: 'SUBSIDIARY', active: true },
        orderBy: { code: 'asc' },
      }),
      this.database.client.accountingDetail.findMany({
        where: { bookId: { in: ids }, active: true },
        orderBy: { code: 'asc' },
      }),
    ]);
    return books.map((book) => ({
      book,
      accounts: accounts.filter((row) => row.bookId === book.id),
      details: details.filter((row) => row.bookId === book.id),
    }));
  }
  async createBook(input: unknown, actor: AuthenticatedActor) {
    this.require(actor, 'finance.account.manage');
    const p = v.object(input);
    const id = v.uuid(p.id)!;
    const scope = await this.ledgerCompanies?.current(actor, true);
    const company = scope?.company;
    if (company && p.legalEntityId !== company.id)
      throw new ConflictException(
        'شرکت فعال تغییر کرده است؛ فرم را دوباره باز کنید.',
      );
    const branchId = v.uuid(p.branchId ?? actor.branchIds[0])!;
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    const branch = await this.identity.branches([branchId]);
    if (!branch.length) throw new ForbiddenException();
    if (p.approvalPolicy !== 'DUAL_CONTROL')
      v.rule('قاعده تأیید مستقل دفتر را انتخاب کنید.');
    const code = v.text(p.code, 20, true),
      title = company?.title ?? v.text(p.title, 160, true),
      baseCurrency = company ? 'IRR' : v.text(p.baseCurrency, 3, true);
    if (!/^[A-Z]{3}$/.test(baseCurrency)) v.invalid('کد ارز معتبر نیست.');
    return this.database.client.$transaction(async (tx) => {
      if (company)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${company.id}, 0))`;
      const existing = await tx.accountingBook.findUnique({ where: { id } });
      if (existing) {
        if (
          existing.legalEntityId !== (company?.id ?? null) ||
          existing.branchId !== branchId ||
          existing.code !== code ||
          existing.title !== title ||
          existing.baseCurrency !== baseCurrency ||
          existing.titleEn !== (v.text(p.titleEn, 160) || null) ||
          existing.description !== (v.text(p.description, 2000) || null) ||
          existing.notes !== (v.text(p.notes, 2000) || null) ||
          existing.isMain !== (p.isMain === true) ||
          existing.active !== (p.active !== false) ||
          existing.allowsPosting !== (p.allowsPosting !== false)
        )
          throw new ConflictException(
            'شناسه قبلاً با اطلاعات دیگری ثبت شده است.',
          );
        return existing;
      }
      if (
        company &&
        (await tx.accountingBook.findUnique({
          where: { legalEntityId: company.id },
        }))
      )
        throw new ConflictException(
          'برای این شرکت دفتر کل ثبت شده است؛ همان دفتر را ویرایش کنید.',
        );
      const created = await tx.accountingBook.create({
        data: {
          id,
          branchId,
          legalEntityId: company?.id ?? null,
          code,
          title,
          baseCurrency,
          isMain: p.isMain === true,
          titleEn: v.text(p.titleEn, 160) || null,
          description: v.text(p.description, 2000) || null,
          notes: v.text(p.notes, 2000) || null,
          active: p.active !== false,
          allowsPosting: p.allowsPosting !== false,
        },
      });
      await tx.accountingConfiguration.create({
        data: {
          bookId: id,
          kind: 'approval-policies',
          code: 'DUAL-CONTROL',
          title: 'تأیید مستقل اسناد',
          attributes: {
            currency: baseCurrency,
            minAmount: '0',
            maxAmount: '',
            permission: 'finance.journal.approve',
          },
          active: true,
        },
      });
      await tx.accountingConfiguration.createMany({
        data: [
          ...newOwnerTypes(id),
          ...newFinanceCodingTypes(id),
          ...['شخص', 'شرکت'].map((title) => ({
            bookId: id,
            kind: 'detail-types',
            code: 'DT-' + randomUUID(),
            title,
            attributes: {
              isSystem: true,
              classificationNumberLength: '6',
              defaultFirstCode: '',
              parentTypeId: '',
              enforceParent: false,
            },
          })),
        ],
      });
      await seedStandardCatalogs(tx, id);
      return created;
    });
  }
  async detailCodeSuggestion(
    bookId: string,
    rawTypeId: unknown,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'finance.account.manage');
    const tx = this.database.client;
    await this.book(tx, bookId, actor);
    const type = await tx.accountingConfiguration.findFirst({
      where: {
        id: v.uuid(rawTypeId)!,
        bookId,
        kind: 'detail-types',
        active: true,
      },
      select: { code: true },
    });
    const profile = financeCodingProfile(type?.code);
    if (!profile || !allowsManualFinanceCode(profile))
      throw new NotFoundException(
        'برای این نوع تفصیلی پیشنهاد کد در دسترس نیست.',
      );
    return { code: await suggestFinanceAccountingCode(tx, profile) };
  }

  async snapshot(id: string, actor: AuthenticatedActor) {
    this.require(actor);
    return this.database.client.$transaction(
      async (tx) => {
        const book = await this.book(tx, id, actor, true);
        const [
          periods,
          accounts,
          details,
          configurations,
          fxRates,
          accountGroups,
          detailGroups,
          templates,
          subsidiaryMappings,
          detailConversions,
          fixtures,
        ] = await Promise.all([
          tx.accountingPeriod.findMany({
            where: { bookId: id },
            orderBy: { startDate: 'desc' },
          }),
          tx.accountingAccount.findMany({
            where: { bookId: id },
            orderBy: { code: 'asc' },
          }),
          tx.accountingDetail.findMany({
            where: { bookId: id },
            orderBy: { code: 'asc' },
          }),
          tx.accountingConfiguration.findMany({
            where: {
              bookId: id,
              NOT: { kind: { startsWith: 'taxpayer-draft-' } },
            },
            orderBy: { code: 'asc' },
          }),
          tx.accountingFxSnapshot.findMany({
            where: { bookId: id },
            orderBy: { validFrom: 'desc' },
          }),
          tx.accountingAccountGroup.findMany({
            where: { bookId: id },
            include: {
              members: { orderBy: { accountId: 'asc' } },
              detailAllocations: true,
            },
            orderBy: [{ code: 'asc' }, { id: 'asc' }],
          }),
          tx.accountingDetailGroup.findMany({
            where: { bookId: id },
            include: { members: { orderBy: { detailId: 'asc' } } },
            orderBy: [{ code: 'asc' }, { id: 'asc' }],
          }),
          tx.accountingTemplate.findMany({
            where: { bookId: id },
            include: { lines: { orderBy: { position: 'asc' } } },
            orderBy: [{ kind: 'asc' }, { code: 'asc' }, { id: 'asc' }],
          }),
          tx.accountingSubsidiaryMapping.findMany({
            where: { bookId: id },
            orderBy: { sourceAccountId: 'asc' },
          }),
          tx.accountingDetailTypeConversion.findMany({
            where: { bookId: id },
            orderBy: { date: 'desc' },
          }),
          legacyFixtures(tx, id),
        ]);
        const testYears = new Set(
          periods
            .filter(
              (row) =>
                !row.isDefault &&
                fixtures.periods.get(row.id) === row.fiscalYearId,
            )
            .map((row) => row.fiscalYearId),
        );
        return {
          book,
          periods,
          accounts,
          details,
          configurations: configurations
            .filter(
              (row) =>
                row.kind !== 'posting-batches' ||
                !this.fiscal?.current() ||
                (row.attributes as Record<string, unknown>)?.periodId ===
                  this.fiscal.current()?.period?.id,
            )
            .map((row) =>
              fixtures.types.has(row.id) || testYears.has(row.id)
                ? { ...row, testFixture: true }
                : row,
            ),
          fxRates,
          accountGroups,
          detailGroups,
          templates: templates.map(templateDto),
          subsidiaryMappings,
          detailConversions,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  private async reportContract(
    number: string | undefined,
    actor: AuthenticatedActor,
  ) {
    if (!number) return undefined;
    if (!this.salesReader) throw new ForbiddenException();
    return (await this.salesReader.byNumber(v.text(number, 40, true), actor))
      .id;
  }
  async journals(
    bookId: string,
    query: Record<string, string>,
    actor: AuthenticatedActor,
  ) {
    this.require(actor);
    if (this.fiscal?.current()) {
      const period = this.fiscal.assertPeriod(bookId, query.periodId)!;
      query =
        query.from || query.to
          ? this.fiscal.query(bookId, query)
          : { ...query, periodId: period.id };
    }
    const book = await this.book(this.database.client, bookId, actor);
    const contractId = await this.reportContract(query.contractNumber, actor);
    const exporting = query.export === 'true';
    if (query.sourceKind && query.sourceKind !== 'revaluation')
      v.invalid('نوع فهرست معتبر نیست.');
    if (exporting) this.require(actor, 'finance.export');
    const page = exporting ? 1 : Math.max(1, Number(query.page) || 1),
      pageSize = exporting
        ? 10000
        : query.pageSize === undefined
          ? 30
          : Number(query.pageSize);
    if (!exporting && ![30, 50].includes(pageSize))
      v.invalid('اندازه صفحه معتبر نیست.');
    if (!Number.isSafeInteger(page) || page > 100000)
      v.invalid('شماره صفحه معتبر نیست.');
    const where: Prisma.AccountingJournalWhereInput = {
      bookId,
      ...(query.sourceKind === 'revaluation'
        ? {
            sourceKey: { startsWith: 'REVALUE:' },
            AND: [
              {
                attributes: {
                  path: ['revaluationCurrency'],
                  not: Prisma.AnyNull,
                },
              },
            ],
          }
        : {}),
      ...(query.id ? { id: v.uuid(query.id)! } : {}),
      ...(query.periodId ? { periodId: v.uuid(query.periodId)! } : {}),
      ...(query.status
        ? { status: query.status }
        : query.excludeCancelled === 'true'
          ? { status: { not: 'CANCELLED' } }
          : {}),
      ...(query.search
        ? {
            OR: [
              { description: { contains: v.text(query.search, 160) } },
              { reference: { contains: v.text(query.search, 160) } },
            ],
          }
        : {}),
      ...(query.from || query.to
        ? {
            documentDate: {
              ...(query.from ? { gte: v.date(query.from)! } : {}),
              ...(query.to ? { lte: v.date(query.to)! } : {}),
            },
          }
        : {}),
    };
    const currencies =
      query.sourceKind === 'revaluation' ||
      query.sort === 'revaluationCurrency' ||
      query.group === 'revaluationCurrency' ||
      query.filter?.includes('revaluationCurrency')
        ? await accountingCurrencies(this.master)
        : [];
    const currencyName = currencies.length
      ? Prisma.sql`CASE j.attributes->>'revaluationCurrency' ${Prisma.join(
          currencies.map(
            (currency) =>
              Prisma.sql`WHEN ${currency.code} THEN ${currency.name}`,
          ),
          ' ',
        )} ELSE NULL END`
      : Prisma.sql`NULL`;
    const expression = (value: string | Prisma.Sql) =>
      typeof value === 'string' ? Prisma.raw(value) : value;
    const actorSortFields = ['makerId', 'approverId', 'lastModifierId'];
    let actorSortNames: { id: string; displayName: string }[] = [];
    if (
      [query.sort, query.group].some(
        (field) => field && actorSortFields.includes(field),
      )
    ) {
      const ids = await this.database.client.$queryRaw<
        { id: string }[]
      >(Prisma.sql`
        SELECT id FROM (
          SELECT "makerId"::text AS id FROM accounting_journals WHERE "bookId"=${bookId}::uuid
          UNION SELECT "approverId"::text FROM accounting_journals WHERE "bookId"=${bookId}::uuid
          UNION SELECT attributes->>'lastModifierId' FROM accounting_journals WHERE "bookId"=${bookId}::uuid
        ) actors WHERE id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        ORDER BY id LIMIT 2001`);
      if (ids.length > 2000)
        v.rule('مرتب‌سازی نام کاربران از محدوده پشتیبانی خارج است.');
      actorSortNames = await this.identity.displayNames(
        ids.map((row) => row.id),
        actor.branchIds,
      );
    }
    const actorName = (field: string) =>
      actorSortNames.length
        ? Prisma.sql`CASE ${Prisma.raw(field)} ${Prisma.join(
            actorSortNames.map(
              (user) => Prisma.sql`WHEN ${user.id} THEN ${user.displayName}`,
            ),
            ' ',
          )} ELSE NULL END`
        : Prisma.sql`NULL`;
    const pageResult = await this.database.client.$transaction(
      async (tx) => {
        const sortColumns: Record<string, string | Prisma.Sql> = {
          number: 'j.number',
          documentDate: 'j."documentDate"',
          reference: 'j.reference',
          description: 'j.description',
          status: 'j.status',
          isCurrency:
            'EXISTS (SELECT 1 FROM accounting_journal_lines l JOIN accounting_accounts a ON a.id=l."accountId" AND a."bookId"=j."bookId" WHERE l."journalId"=j.id AND a.attributes->>\'multiCurrency\'=\'true\')',
          typeId:
            '(SELECT c.title FROM accounting_configurations c WHERE c.id=j."typeId" AND c."bookId"=j."bookId")',
          amount:
            'COALESCE((SELECT SUM(l.debit) FROM accounting_journal_lines l WHERE l."journalId"=j.id),0)',
          makerId: actorName('j."makerId"::text'),
          approverId: actorName('j."approverId"::text'),
          lastModifierId: actorName("j.attributes->>'lastModifierId'"),
          deletedAt:
            '(SELECT MAX(e."occurredAt") FROM accounting_journal_state_events e WHERE e."journalId"=j.id AND e."toStatus"=\'CANCELLED\')',
          referenceNumber: "j.attributes->>'referenceNumber'",
          auxiliaryNumber: "j.attributes->>'auxiliaryNumber'",
          revaluationCurrency: currencyName,
          revaluationRate:
            '(SELECT r.rate FROM accounting_fx_snapshots r WHERE r.id::text=j.attributes->>\'revaluationRateId\' AND r."bookId"=j."bookId")',
          dailyNumber:
            "CASE WHEN j.attributes->>'dailyNumber' ~ '^[0-9]{1,9}$' THEN (j.attributes->>'dailyNumber')::integer END",
        };
        if (query.sort && !Object.hasOwn(sortColumns, query.sort))
          v.invalid('ستون مرتب‌سازی معتبر نیست.');
        if (query.direction && !['asc', 'desc'].includes(query.direction))
          v.invalid('جهت مرتب‌سازی معتبر نیست.');
        const groupColumns: Record<string, string | Prisma.Sql> = sortColumns;
        if (query.group && !Object.hasOwn(groupColumns, query.group))
          v.invalid('ستون گروه‌بندی معتبر نیست.');
        let filteredIds: string[] | undefined;
        let filteredTotal: number | undefined;
        if (
          query.contractNumber ||
          query.filter ||
          query.sort ||
          query.group ||
          query.editable === 'true'
        ) {
          const scopes: Prisma.Sql[] = [Prisma.sql`j."bookId"=${bookId}::uuid`];
          if (contractId) {
            scopes.push(
              Prisma.sql`(EXISTS (SELECT 1 FROM finance_accounting_workflows w WHERE w."journalId"=j.id AND w."bookId"=j."bookId" AND w."contractId"=${contractId}::uuid) OR EXISTS (SELECT 1 FROM accounting_posting_effects e JOIN accounting_posting_slots slot ON slot.id=e."slotId" AND slot."bookId"=e."bookId" WHERE e."bookId"=j."bookId" AND slot."journalId"=j.id AND e.state IN ('PREPARED','POSTED') AND e."contractId"=${contractId}::uuid))`,
            );
          }
          if (query.editable === 'true') {
            scopes.push(
              Prisma.sql`j.status IN ('DRAFT', 'MEMORANDUM') AND COALESCE(j.attributes->>'revaluationSourceChecksum','')=''`,
            );
          }
          if (query.sourceKind === 'revaluation')
            scopes.push(
              Prisma.sql`j."sourceKey" LIKE 'REVALUE:%' AND j.attributes->>'revaluationCurrency' IS NOT NULL`,
            );
          if (query.filter)
            scopes.push(
              documentSqlFilter(
                this.parseDocumentFilter(query.filter),
                'journal',
                currencyName,
              ),
            );
          if (query.id)
            scopes.push(Prisma.sql`j.id=${v.uuid(query.id)!}::uuid`);
          if (query.periodId)
            scopes.push(
              Prisma.sql`j."periodId"=${v.uuid(query.periodId)!}::uuid`,
            );
          if (query.status) scopes.push(Prisma.sql`j.status=${query.status}`);
          else if (query.excludeCancelled === 'true')
            scopes.push(Prisma.sql`j.status<>'CANCELLED'`);
          if (query.from)
            scopes.push(Prisma.sql`j."documentDate">=${v.date(query.from)!}`);
          if (query.to)
            scopes.push(Prisma.sql`j."documentDate"<=${v.date(query.to)!}`);
          if (query.search) {
            const term = v.text(query.search, 160);
            scopes.push(
              Prisma.sql`(STRPOS(j.description,${term})>0 OR STRPOS(j.reference,${term})>0)`,
            );
          }
          const clauses = Prisma.join(
            scopes.map((scope) => Prisma.sql`(${scope})`),
            ' AND ',
          );
          const rowOrder = query.sort
            ? Prisma.sql`${expression(sortColumns[query.sort]!)} ${Prisma.raw(query.direction === 'asc' ? 'ASC' : 'DESC')} NULLS LAST, j.id ASC`
            : Prisma.raw('j."documentDate" DESC, j."createdAt" DESC, j.id ASC');
          const order = query.group
            ? Prisma.sql`${expression(groupColumns[query.group]!)} ASC NULLS LAST, ${rowOrder}`
            : rowOrder;
          const ids = await tx.$queryRaw<{ id: string }[]>(
            Prisma.sql`SELECT j.id FROM accounting_journals j WHERE ${clauses} ORDER BY ${order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
          );
          const counts = await tx.$queryRaw<{ total: bigint }[]>(
            Prisma.sql`SELECT COUNT(*) AS total FROM accounting_journals j WHERE ${clauses}`,
          );
          filteredIds = ids.map((row) => row.id);
          filteredTotal = Number(counts[0]?.total ?? 0);
        }
        const items = await tx.accountingJournal.findMany({
          where: filteredIds ? { ...where, id: { in: filteredIds } } : where,
          include: journalInclude,
          orderBy: [
            { documentDate: 'desc' },
            { createdAt: 'desc' },
            { id: 'asc' },
          ],
          ...(filteredIds
            ? {}
            : { skip: (page - 1) * pageSize, take: pageSize }),
        });
        if (filteredIds) {
          const positions = new Map(
            filteredIds.map((id, index) => [id, index]),
          );
          items.sort((a, b) => positions.get(a.id)! - positions.get(b.id)!);
        }
        const slot =
          query.id && items.length
            ? await tx.accountingPostingSlot.findFirst({
                where: { bookId, journalId: items[0]!.id },
                select: {
                  category: true,
                  automatic: true,
                  runs: {
                    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
                    take: 1,
                    select: { startedAt: true },
                  },
                },
              })
            : null;
        const sources =
          query.id && items.length
            ? await tx.accountingPostingEffect.findMany({
                where: {
                  bookId,
                  slot: { journalId: items[0]!.id, bookId },
                  state: { in: ['PREPARED', 'POSTED'] },
                },
                select: {
                  id: true,
                  version: true,
                  kind: true,
                  contractId: true,
                  occurredAt: true,
                  state: true,
                  lines: { select: { lineId: true } },
                },
              })
            : [];
        const contractNumbers = new Map(
          (
            (await this.salesReader?.references(
              [
                ...new Set(
                  sources.flatMap((e) => (e.contractId ? [e.contractId] : [])),
                ),
              ],
              actor,
            )) ?? []
          ).map((c) => [c.id, c.number]),
        );
        const postedSources = new Map(
          sources.flatMap((effect) =>
            effect.lines.map((link) => [link.lineId, effect] as const),
          ),
        );
        const preparedSources = new Map(
          sources.filter((e) => e.state === 'PREPARED').map((e) => [e.id, e]),
        );
        const deletionEvents =
          query.status === 'CANCELLED'
            ? await tx.accountingJournalStateEvent.findMany({
                where: {
                  bookId,
                  journalId: { in: items.map((item) => item.id) },
                  toStatus: 'CANCELLED',
                },
                orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
              })
            : [];
        return {
          items: items.map((j) => ({
            ...j,
            ...(slot
              ? {
                  dailySlot: {
                    category: slot.category,
                    automatic: slot.automatic,
                    lastRunAt: slot.runs[0]?.startedAt.toISOString() ?? null,
                  },
                }
              : {}),
            lines: j.lines.map((line) => {
              const effect =
                postedSources.get(line.id) ??
                preparedSources.get(
                  String(v.attributes(line.attributes).dailyEffectId ?? ''),
                );
              return effect
                ? {
                    ...line,
                    postingSource: {
                      id: effect.id,
                      version: effect.version,
                      state: effect.state,
                      kind: effect.kind,
                      contractId:
                        effect.contractId &&
                        contractNumbers.has(effect.contractId)
                          ? effect.contractId
                          : null,
                      contractNumber:
                        contractNumbers.get(effect.contractId ?? '') ?? null,
                      occurredAt: effect.occurredAt.toISOString(),
                    },
                  }
                : line;
            }),
          })),
          deletionEvents,
          total: filteredTotal ?? (await tx.accountingJournal.count({ where })),
          page,
          pageSize,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    if (exporting && pageResult.total > 10000)
      v.rule('خروجی بیش از ۱۰۰۰۰ سند است؛ محدوده فیلتر را کوچک‌تر کنید.');
    const names = new Map(
      (
        await this.identity.displayNames(
          [
            ...pageResult.items.flatMap((item) =>
              [
                item.makerId,
                item.approverId,
                String(v.attributes(item.attributes).lastModifierId ?? ''),
              ].filter((id): id is string => Boolean(id)),
            ),
            ...pageResult.deletionEvents.map((event) => event.actorId),
          ],
          actor.branchIds,
        )
      ).map((user) => [user.id, user.displayName]),
    );
    const attachments =
      query.includeAttachments === 'true'
        ? await this.documents?.financialJournalAttachmentIds(
            book.branchId,
            pageResult.items.map((j) => j.id),
            actor,
          )
        : undefined;
    return {
      total: pageResult.total,
      page: pageResult.page,
      pageSize: pageResult.pageSize,
      items: pageResult.items.map((item) => ({
        ...item,
        ...(attachments
          ? { hasVisibleAttachment: attachments.has(item.id) }
          : {}),
        makerName: names.get(item.makerId) ?? null,
        approverName: item.approverId
          ? (names.get(item.approverId) ?? null)
          : null,
        lastModifierName:
          names.get(
            String(v.attributes(item.attributes).lastModifierId ?? ''),
          ) ?? null,
        deletedAt:
          pageResult.deletionEvents.find((event) => event.journalId === item.id)
            ?.occurredAt ?? null,
        deletedByName:
          names.get(
            pageResult.deletionEvents.find(
              (event) => event.journalId === item.id,
            )?.actorId ?? '',
          ) ?? null,
      })),
    };
  }
  private parseDocumentFilter(value: string): unknown {
    if (value.length > 24000) v.invalid('فیلتر بیش از حد بزرگ است.');
    try {
      return JSON.parse(value);
    } catch {
      v.invalid('فیلتر معتبر نیست.');
    }
  }
  async financialEventReconciliation(
    bookId: string,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'finance.journal.read');
    const book = await this.book(this.database.client, bookId, actor);
    const period = this.fiscal?.require(bookId);
    const companyWhere =
      (await this.companyScope?.eventSqlWhere(actor)) ?? Prisma.sql`true`;
    const rows = await this.database.client.$queryRaw<
      {
        kind: string;
        currency: string;
        state: string;
        count: number;
        amount: string;
      }[]
    >`
      WITH classified AS (
        SELECT e.kind, e.currency, e.amount,
            CASE WHEN ${voidedSalesReceiptEvent} THEN 'VOIDED' WHEN d.id IS NOT NULL AND d."bookId"=${book.id}::uuid THEN d.state WHEN j.id IS NULL THEN 'UNLINKED' WHEN j."bookId"<>${book.id}::uuid THEN 'OTHER_BOOK'
            WHEN EXISTS (SELECT 1 FROM accounting_journals r WHERE r."reversalOfId"=j.id AND r.status='POSTED') THEN 'REVERSED'
            ELSE j.status END AS state
        FROM finance_accounting_events e LEFT JOIN accounting_journals j ON j.id=e."journalId"
        LEFT JOIN accounting_posting_effects d ON d."eventId"=e.id
        WHERE e."branchId"=${book.branchId}::uuid AND (${companyWhere})
          AND (${period ? Prisma.sql`(e."occurredAt" AT TIME ZONE 'Asia/Tehran')::date BETWEEN ${period.startDate}::date AND ${period.endDate}::date AND (e."fiscalPeriodId" IS NULL OR e."fiscalPeriodId"=${period.id}::uuid)` : Prisma.sql`true`})
      ) SELECT kind,currency,state,COUNT(*)::int AS count,SUM(amount)::text AS amount FROM classified
      GROUP BY kind,currency,state ORDER BY currency,kind,state`;
    return { version: 1 as const, rows };
  }

  async contractActivity(
    bookId: string,
    number: string,
    actor: AuthenticatedActor,
    query: Record<string, string> = {},
  ) {
    this.require(actor);
    const book = await this.book(this.database.client, bookId, actor);
    const period = this.fiscal?.assertPeriod(bookId, query.periodId);
    if (
      !this.salesReader ||
      !period ||
      this.fiscal?.current()?.actorId !== actor.userId
    )
      throw new ForbiddenException();
    const fullExport = query.export === 'true';
    if (fullExport) this.require(actor, 'finance.export');
    const page = Number(query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
      throw new BadRequestException('شماره صفحه معتبر نیست.');
    if (fullExport && page !== 1) v.invalid('صفحه خروجی کامل باید یک باشد.');
    const contract = await this.salesReader.byNumber(
      v.text(number, 40, true),
      actor,
    );
    if (!book.legalEntityId) throw new NotFoundException();
    const owner = await this.database.client.legalEntity.findUnique({
      where: { id: book.legalEntityId },
      select: { code: true },
    });
    if (
      !contract.legalEntity ||
      contract.branchId !== book.branchId ||
      !owner ||
      owner.code !==
        (contract.legalEntity.code === 'JAHAN_ACADEMIA'
          ? 'JAHAN_BASTAN'
          : contract.legalEntity.code)
    )
      throw new NotFoundException();
    return this.database.client.$transaction(
      async (tx) => {
        const result = await contractLedgerActivity(
          tx,
          book,
          contract.id,
          period,
          page,
          fullExport ? 500 : 50,
        );
        if (fullExport && result.hasNext)
          v.invalid(
            'پرونده بیش از ۵۰۰ ردیف در یک بخش دارد. خروجی کامل این پرونده نیازمند پردازش حجیم است.',
          );
        return result;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async dailyPosting(
    bookId: string,
    actor: AuthenticatedActor,
    query: Record<string, string>,
  ) {
    this.require(actor, 'finance.journal.read');
    const book = await this.book(this.database.client, bookId, actor);
    return dailyRegister(
      this.database.client,
      book,
      actor,
      this.fiscal?.require(bookId)?.id,
      query,
    );
  }
  async financialEvents(
    bookId: string,
    actor: AuthenticatedActor,
    query: Record<string, string> = {},
  ): Promise<AccountingFinancialEventPageV1> {
    this.require(actor, 'finance.journal.read');
    const book = await this.book(this.database.client, bookId, actor);
    const period = this.fiscal?.require(bookId);
    const range = this.fiscal?.range(bookId);
    const inbox = await inboxEventFilter(
      this.database.client,
      book.id,
      actor,
      query,
      async (id) => {
        if (!this.companyScope) throw new ForbiddenException();
        await this.companyScope.assertVisible(id, actor);
      },
    );
    // Do not run the owner lookup across a whole year for every open inbox card.
    const candidates = inbox
      ? await this.database.client.financeAccountingEvent.findMany({
          where: {
            ...inbox,
            branchId: { in: actor.branchIds },
            ...(range ? { occurredAt: range } : {}),
          },
          select: { id: true },
        })
      : null;
    const matches = await this.database.client.$queryRaw<{ id: string }[]>`
      SELECT f.id FROM finance_accounting_events f
      JOIN accounting_books b ON b.id=${book.id}::uuid
      WHERE f."branchId"=ANY(${actor.branchIds}::uuid[])
      ${candidates ? Prisma.sql`AND f.id=ANY(${candidates.map((c) => c.id)}::uuid[])` : Prisma.empty}
      AND accounting_event_matches_book(f,b)
      AND (${range?.gte ?? null}::timestamptz IS NULL OR f."occurredAt" >= ${range?.gte ?? null}::timestamptz)
      AND (${range?.lt ?? null}::timestamptz IS NULL OR f."occurredAt" < ${range?.lt ?? null}::timestamptz)`;
    const visibility: Prisma.FinanceAccountingEventWhereInput = {
      branchId: { in: actor.branchIds },
      AND: [
        inbox ?? {},
        { id: { in: matches.map((m) => m.id) } },
        (await this.companyScope?.eventWhere(actor)) ?? {},
        ...(period
          ? [{ OR: [{ fiscalPeriodId: null }, { fiscalPeriodId: period.id }] }]
          : []),
      ],
      ...(range ? { occurredAt: range } : {}),
    };
    const before = query.before
      ? await this.database.client.financeAccountingEvent.findFirst({
          where: { ...visibility, id: v.uuid(query.before)! },
        })
      : null;
    if (query.before && !before)
      throw new NotFoundException('نشانگر رویداد در شعبه مجاز پیدا نشد.');
    const events = await this.database.client.financeAccountingEvent.findMany({
      where: {
        ...visibility,
        ...(query.pending === 'true'
          ? {
              journalId: null,
              postingEffect: { is: null },
              NOT: {
                source: 'SALES',
                kind: 'CUSTOMER_RECEIPT',
                recordId: {
                  in: (
                    await Promise.all(
                      actor.branchIds.map((branchId) =>
                        voidedSalesReceiptIds(this.database.client, branchId),
                      ),
                    )
                  ).flat(),
                },
              },
            }
          : {}),
        ...(before
          ? {
              OR: [
                { createdAt: { lt: before.createdAt } },
                { createdAt: before.createdAt, id: { lt: before.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
      include: {
        dailyReservation: { select: { bookId: true } },
        postingEffect: {
          select: {
            bookId: true,
            state: true,
            error: true,
            slot: {
              select: {
                journal: {
                  select: {
                    id: true,
                    bookId: true,
                    status: true,
                    number: true,
                    version: true,
                  },
                },
              },
            },
          },
        },
        journal: {
          select: {
            id: true,
            bookId: true,
            status: true,
            number: true,
            version: true,
          },
        },
      },
    });
    const items = events.slice(0, 50);
    const receiptBranches = [
      ...new Set(
        items
          .filter((e) => e.kind === 'CUSTOMER_RECEIPT')
          .map((e) => e.branchId),
      ),
    ];
    const voided = new Set(
      (
        await Promise.all(
          receiptBranches.map((id) =>
            voidedSalesReceiptIds(this.database.client, id),
          ),
        )
      ).flat(),
    );
    const references = await this.sourceReferences?.events(items, actor);
    return {
      version: 1 as const,
      items: items.map((e, index) => ({
        ...(references ? { references: references[index] } : {}),
        id: e.id,
        recordId: e.recordId,
        dailyPosting: Boolean(e.dailyReservation || e.postingEffect),
        voided: e.kind === 'CUSTOMER_RECEIPT' && voided.has(e.recordId),
        source: e.source,
        ...(e.basisEventId
          ? {
              basisEventId: e.basisEventId,
              carryingAmount: e.carryingAmount!.toString(),
              carryingCurrency: e.carryingCurrency!,
            }
          : {}),
        kind: e.kind,
        requestId: e.requestId,
        trackingNumber: e.trackingNumber ?? e.requestId,
        trackingDate: e.trackingDate ?? financialDate(e.occurredAt),
        reference:
          e.kind === SALES_CONTRACT_EVENT ? e.trackingNumber : e.reference,
        amount: e.amount.toString(),
        currency: e.currency,
        occurredAt: e.occurredAt.toISOString(),
        createdAt: e.createdAt.toISOString(),
        lastError:
          (e.postingEffect?.bookId === book.id
            ? e.postingEffect.error
            : null) ?? e.lastError,
        journal:
          e.journal ??
          (e.postingEffect?.bookId === book.id &&
          ['PREPARED', 'POSTED'].includes(e.postingEffect.state)
            ? e.postingEffect.slot?.journal
            : null) ??
          null,
      })),
      nextCursor: events.length > 50 ? items.at(-1)!.id : null,
    };
  }

  async workflows(bookId: string, actor: AuthenticatedActor) {
    this.require(actor, 'finance.journal.read');
    return this.database.client.$transaction(async (tx) =>
      workflowList(
        tx,
        await this.book(tx, bookId, actor),
        this.fiscal?.range(bookId),
      ),
    );
  }
  async workflowSources(
    bookId: string,
    search: string,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'finance.journal.create');
    return this.database.client.$transaction(async (tx) =>
      workflowSources(
        tx,
        await this.book(tx, bookId, actor),
        v.text(search, 160),
      ),
    );
  }
  async command(
    bookId: string,
    action: string,
    body: unknown,
    actor: AuthenticatedActor,
    scheduled: boolean | Date = false,
  ) {
    const permission: IamPermissionCode = [
      'daily-run',
      'daily-finalize',
      'daily-retry',
      'daily-override',
    ].includes(action)
      ? 'finance.journal.create'
      : action === 'daily-correct'
        ? 'finance.journal.reverse'
        : action === 'workflow-cancel' || action === 'bank-statement-finalize'
          ? 'finance.journal.approve'
          : action.startsWith('workflow-')
            ? 'finance.journal.create'
            : ['export-batch', 'seasonal-finalize'].includes(action)
              ? 'finance.export'
              : [
                    'approve',
                    'approve-fx',
                    'review-document',
                    'unreview-document',
                    'review-documents',
                    'unreview-documents',
                    'review-all-preview',
                    'review-all-documents',
                  ].includes(action)
                ? 'finance.journal.approve'
                : [
                      'post',
                      'document-posting-preview',
                      'post-documents',
                      'general-document-preview',
                      'general-document-issue',
                      'general-document-date',
                    ].includes(action)
                  ? 'finance.journal.post'
                  : action === 'reverse'
                    ? 'finance.journal.reverse'
                    : [
                          'close-period',
                          'year-end-closing',
                          'year-end-opening',
                          'year-end-preview',
                          'year-end-final',
                          'year-end-nature-adjustment',
                        ].includes(action)
                      ? 'finance.period.close'
                      : [
                            'source-journal',
                            'financial-event-journal',
                            'allocation-run',
                            'allocation-preview',
                            'automatic-preview',
                            'automatic-run',
                            'document-revaluation-preview',
                            'document-revaluation-run',
                            'document-transfer-preview',
                            'document-transfer-run',
                            'document-import-run',
                            'revaluation-preview',
                            'revaluation-run',
                            'number-drafts',
                            'number-journal-preview',
                            'move-drafts',
                            'reorder-journals',
                          ].includes(action) ||
                          action.startsWith('journal') ||
                          ['submit', 'return', 'cancel', 'restore'].includes(
                            action,
                          )
                        ? 'finance.journal.create'
                        : 'finance.account.manage';
    this.require(actor, permission);
    const c = v.object(body) as unknown as AccountingCommandV1;
    const key = v.text(c.key, 100, true),
      p = v.object(c.payload);
    assertOperationalCommand(key);
    const hash = createHash('sha256')
      .update(
        JSON.stringify(
          canonical({
            action,
            payload: p,
            expectedVersion: c.expectedVersion,
            ...(!accountingFiscalMetadataActions.has(action) &&
            this.fiscal?.current()
              ? { fiscalPeriodId: this.fiscal.require(bookId)?.id }
              : {}),
          }),
        ),
      )
      .digest('hex');
    return this.database.client.$transaction(
      async (tx) => {
        if (this.ledgerCompanies && !scheduled)
          await this.ledgerCompanies.current(actor, true);
        if (scheduled && action !== 'daily-run') throw new ForbiddenException();
        if (!scheduled)
          await this.book(tx, bookId, actor, action === 'save-book');
        // A per-book lock serializes configuration, period closure, serials and journal posting.
        await tx.$queryRaw`SELECT id FROM accounting_books WHERE id=${bookId}::uuid FOR UPDATE`;
        const previous = await tx.accountingCommand.findUnique({
          where: { bookId_key: { bookId, key } },
        });
        if (previous) {
          if (previous.hash !== hash || previous.actorId !== actor.userId)
            throw new ConflictException('کلید درخواست قبلاً استفاده شده است.');
          return previous.result;
        }
        const book = scheduled
          ? await tx.accountingBook.findFirst({
              where: {
                id: bookId,
                active: true,
                branchId: { in: actor.branchIds },
                legalEntity: { isActive: true },
                postingPolicy: { actorId: actor.userId, enabled: true },
              },
            })
          : await this.book(tx, bookId, actor, action === 'save-book');
        if (!book) throw new ForbiddenException();
        const commandId = randomUUID();
        const stateEvents: BufferedStateEvent[] = [];
        const result = await this.execute(
          tx,
          book,
          action,
          p,
          c.expectedVersion,
          actor,
          false,
          stateEvents,
          false,
          scheduled instanceof Date ? scheduled : undefined,
        );
        await tx.accountingCommand.create({
          data: {
            id: commandId,
            bookId,
            actorId: actor.userId,
            key,
            hash,
            action,
            result: json(result),
          },
        });
        if (stateEvents.length)
          await tx.accountingJournalStateEvent.createMany({
            data: stateEvents.map((event, index) => ({
              ...event,
              bookId,
              commandId,
              actorId: actor.userId,
              sequence: index + 1,
            })),
          });
        return result;
      },
      { timeout: action.startsWith('daily-') ? 180000 : 20000 },
    );
  }
  private version(actual: number, expected: unknown) {
    if (actual !== expected)
      throw new ConflictException({
        code: 'ACCOUNTING_VERSION_CONFLICT',
        message: 'اطلاعات هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید.',
      });
  }
  private async allocationHasReferences(
    tx: Tx,
    bookId: string,
    periodId: string,
  ) {
    return !!(
      (await tx.financeAccountingEvent.findFirst({
        where: { fiscalPeriodId: periodId },
        select: { id: true },
      })) ||
      (await tx.financeOperationalRequest.findFirst({
        where: { fiscalPeriodId: periodId },
        select: { id: true },
      })) ||
      (await tx.accountingJournal.findFirst({
        where: { bookId, periodId },
        select: { id: true },
      })) ||
      (await tx.accountingGeneralDocument.findFirst({
        where: { bookId, periodId },
        select: { id: true },
      })) ||
      (await tx.accountingStatement.findFirst({
        where: { bookId, periodId },
        select: { id: true },
      })) ||
      (await tx.accountingJournalStateEvent.findFirst({
        where: {
          bookId,
          OR: [{ oldPeriodId: periodId }, { newPeriodId: periodId }],
        },
        select: { id: true },
      }))
    );
  }
  private async execute(
    tx: Tx,
    book: Prisma.AccountingBookGetPayload<object>,
    action: string,
    p: Record<string, unknown>,
    expected: number | undefined,
    actor: AuthenticatedActor,
    internal = false,
    stateEvents: BufferedStateEvent[] = [],
    financialSourceRebuild = false,
    scheduledThrough?: Date,
  ): Promise<unknown> {
    const bookId = book.id;
    if (
      !internal &&
      this.fiscal?.current() &&
      [
        'journal-save',
        'journal-document-save',
        'journal-memorandum-save',
      ].includes(action) &&
      !p.periodId
    )
      p = { ...p, periodId: this.fiscal.require(bookId)!.id };
    if (
      !internal &&
      this.fiscal?.current() &&
      !accountingFiscalMetadataActions.has(action)
    )
      await assertAccountingFiscalCommand(tx, bookId, action, p, this.fiscal);
    if (
      !internal &&
      p.id &&
      [
        'journal-save',
        'journal-document-save',
        'journal-memorandum-save',
        'submit',
        'approve',
        'post',
        'cancel',
        'reverse',
        'return',
        'reject',
      ].includes(action) &&
      (await tx.accountingPostingSlot.findFirst({
        where: { bookId, journalId: v.uuid(p.id)! },
        select: { id: true },
      }))
    )
      v.rule('این سند تجمیعی باید از گردش ثبت روزانه بررسی یا اصلاح شود.');
    if (action.startsWith('daily-'))
      return dailyCommand(
        tx,
        book,
        action,
        p,
        expected,
        actor,
        this.fiscal?.require(bookId)?.id,
        {
          save: async (payload, version) =>
            (await this.execute(
              tx,
              book,
              'journal-save',
              payload,
              version,
              actor,
              true,
              stateEvents,
              true,
            )) as DailyJournal,
          transition: async (name, id, version) =>
            (await this.execute(
              tx,
              book,
              name,
              { id },
              version,
              actor,
              true,
              stateEvents,
            )) as DailyJournal,
          validate: (journal) => this.validatePosting(tx, book, journal),
          checkpoint: () => stateEvents.length,
          rewind: (index) => {
            stateEvents.length = index;
          },
          authorizeProof: async (documentId) => {
            if (!this.documents) throw new ForbiddenException();
            await this.documents.detail(documentId, actor, {});
          },
        },
        scheduledThrough,
      );
    if (
      [
        'standard-map',
        'standard-unmap',
        'standard-code-save',
        'standard-code-delete',
      ].includes(action)
    )
      return standardCommand(tx, bookId, action, p, expected);
    if (action === 'save-beneficiary' || action.startsWith('bank-statement-')) {
      if (
        !actor.permissions.includes('master_data.read') ||
        !hasAccessControl(actor.permissions, 'master-data.resource.banks')
      )
        throw new ForbiddenException();
      if (action === 'save-beneficiary')
        return saveBeneficiary(tx, book, p, expected);
      const { period } = await this.reportPeriod(tx, bookId, {
        periodId: v.uuid(p.periodId)!,
      });
      return bankCommand(tx, book, period, action, p);
    }
    if (action === 'tax-reference-import')
      return importTaxReference(tx, bookId, p, actor.userId);
    if (action === 'tax-map-save') return saveTaxMapping(tx, bookId, p);
    if (action === 'seasonal-finalize' || action === 'seasonal-region') {
      const window = await this.reportPeriod(tx, bookId, {
        periodId: v.uuid(p.periodId)!,
        from: v.date(p.from)!,
        to: v.date(p.to)!,
      });
      return action === 'seasonal-region'
        ? setSeasonalRegion(tx, bookId, window, p)
        : finalizeSeasonal(
            tx,
            bookId,
            window,
            seasonalLayout(p.layout),
            p.digest,
            actor.userId,
          );
    }
    if (action === 'workflow-create')
      return captureWorkflow(tx, book, p, actor);
    if (action === 'workflow-cancel') return cancelWorkflow(tx, book, p, actor);
    if (action === 'workflow-journal') {
      const result = await workflowJournal(
        tx,
        book,
        p,
        actor,
        async (payload) =>
          this.execute(
            tx,
            book,
            'journal-save',
            payload,
            undefined,
            actor,
            true,
            stateEvents,
          ) as Promise<{ id: string }>,
      );
      if ('noJournal' in result) return result;
      const journal = await tx.accountingJournal.findUniqueOrThrow({
        where: { id: result.id },
        include: journalInclude,
      });
      await this.validatePosting(tx, book, journal);
      return journal;
    }
    if (
      action === 'close-period' ||
      action === 'year-end-final' ||
      (action === 'year-end-preview' && p.operation === 'year-end-final')
    ) {
      const period = await tx.accountingPeriod.findFirst({
        where: {
          id: v.uuid(action === 'close-period' ? p.id : p.periodId)!,
          bookId,
        },
      });
      if (!period) throw new NotFoundException();
      await assertWorkflowsClosed(tx, book, period.startDate, period.endDate);
      if (
        await tx.accountingPostingEffect.count({
          where: {
            bookId,
            periodId: period.id,
            state: { notIn: ['POSTED', 'NO_ENTRY'] },
          },
        })
      )
        v.rule('عملیات روزانه ثبت‌نشده این دوره را تعیین تکلیف کنید.');
      const [pending] = await tx.$queryRaw<
        { count: number }[]
      >`SELECT count(*)::int AS count FROM finance_accounting_events e
        LEFT JOIN accounting_journals j ON j.id=e."journalId"
        WHERE e.kind<>${SALES_CONTRACT_EVENT} AND e."branchId"=${book.branchId}::uuid AND (e."journalId" IS NULL OR j.status='CANCELLED')
          AND NOT EXISTS (SELECT 1 FROM accounting_posting_effects d WHERE d."eventId"=e.id)
          AND (e."occurredAt" AT TIME ZONE 'Asia/Tehran')::date BETWEEN ${period.startDate}::date AND ${period.endDate}::date`;
      if (
        pending?.count ||
        (await hasPendingSalesContractAccounting(
          tx,
          book.branchId,
          period.startDate,
          period.endDate,
        ))
      )
        v.rule(
          'منابع مالی بدون سند این شعبه در بازه دوره باید پیش از بستن دوره تعیین تکلیف شوند.',
        );
    }
    if (action === 'journal-statement-preview') {
      const currencies =
        p.currencyMode === true ? await accountingCurrencies(this.master) : [];
      const basis = await documentStatementBasis(tx, book, p, currencies);
      const maker = (
        await this.identity.displayNames([actor.userId], actor.branchIds)
      )[0];
      return { ...basis, makerName: maker?.displayName ?? '' };
    }
    if (
      action === 'journal-statement-save' ||
      action === 'journal-statement-cancel'
    ) {
      const id = v.uuid(p.id, true);
      const existing = id
        ? await tx.accountingStatement.findFirst({ where: { id, bookId } })
        : null;
      if (id && !existing) throw new NotFoundException();
      if (existing) this.version(existing.version, expected);
      if (action === 'journal-statement-cancel' && !existing)
        v.rule('اعلامیه ذخیره‌شده را انتخاب کنید.');
      const names = await this.identity.displayNames(
        [actor.userId],
        actor.branchIds,
      );
      const actorName = names[0]?.displayName ?? '';
      const statementStatus =
        action === 'journal-statement-cancel'
          ? 'CANCELLED'
          : v.text(p.status, 16, true);
      if (!['CREATED', 'SENT', 'CANCELLED'].includes(statementStatus))
        v.invalid('وضعیت اعلامیه معتبر نیست.');
      const periodId = existing?.periodId ?? v.uuid(p.periodId)!;
      if (existing && p.periodId !== undefined && p.periodId !== periodId)
        v.rule('دوره مالی اعلامیه ذخیره‌شده قابل تغییر نیست.');
      const documentDate =
        action === 'journal-statement-cancel'
          ? existing!.documentDate
          : v.date(p.documentDate)!;
      const period = await tx.accountingPeriod.findFirst({
        where: { id: periodId, bookId },
      });
      if (
        !period ||
        documentDate < period.startDate ||
        documentDate > period.endDate
      )
        v.rule('تاریخ اعلامیه باید در دوره مالی انتخاب‌شده باشد.');
      const description =
        action === 'journal-statement-cancel'
          ? existing!.description
          : v.text(p.description, 2000);
      const notes = json(
        action === 'journal-statement-cancel'
          ? existing!.notes
          : setupNotes(p.notes, existing?.notes, actorName),
      );
      let record;
      if (existing) {
        record = await tx.accountingStatement.update({
          where: { id: existing.id },
          data: {
            documentDate,
            description,
            status: statementStatus,
            notes,
            lastModifierId: actor.userId,
            version: { increment: 1 },
          },
        });
      } else {
        const currencies =
          p.currencyMode === true
            ? await accountingCurrencies(this.master)
            : [];
        const basis = await documentStatementBasis(tx, book, p, currencies);
        if (basis.checksum !== p.checksum)
          throw new ConflictException(
            'اقلام اعلامیه تغییر کرده‌اند؛ پیش‌نمایش را دوباره باز کنید.',
          );
        const sequence = await tx.accountingStatement.aggregate({
          where: { bookId, periodId },
          _max: { number: true },
        });
        const recipientSequence = await tx.accountingStatement.aggregate({
          where: { bookId, periodId, recipientId: basis.recipientId },
          _max: { recipientNumber: true },
        });
        record = await tx.accountingStatement.create({
          data: {
            bookId,
            journalId: basis.journalId,
            periodId,
            recipientId: basis.recipientId,
            level: basis.level,
            currencyMode: basis.currencyMode,
            number: (sequence._max.number ?? 0) + 1,
            recipientNumber: (recipientSequence._max.recipientNumber ?? 0) + 1,
            documentDate,
            description,
            type: basis.type,
            status: statementStatus,
            makerId: actor.userId,
            snapshot: json(basis),
            notes,
          },
        });
      }
      const users = await this.identity.displayNames(
        [
          record.makerId,
          ...(record.lastModifierId ? [record.lastModifierId] : []),
        ],
        actor.branchIds,
      );
      return {
        ...record,
        makerName:
          users.find((user) => user.id === record.makerId)?.displayName ?? null,
        lastModifierName:
          users.find((user) => user.id === record.lastModifierId)
            ?.displayName ?? null,
      };
    }
    if (action === 'document-import-run') {
      if (!['TEMP', 'MEMORANDUM'].includes(String(p.saveMode)))
        v.invalid('وضعیت ورود سند معتبر نیست.');
      if (
        !Array.isArray(p.documents) ||
        !p.documents.length ||
        p.documents.length > 100
      )
        v.invalid('حداکثر ۱۰۰ سند معتبر قابل ورود است.');
      const documents = p.documents.map((item) => v.object(item));
      const totalLines = documents.reduce(
        (total, document) =>
          total + (Array.isArray(document.lines) ? document.lines.length : 0),
        0,
      );
      if (totalLines > 5000) v.rule('حداکثر ۵۰۰۰ قلم در هر دریافت مجاز است.');
      const typeId = v.uuid(p.typeId)!;
      const created: unknown[] = [];
      for (const document of documents) {
        created.push(
          await this.execute(
            tx,
            book,
            p.saveMode === 'MEMORANDUM'
              ? 'journal-memorandum-save'
              : 'journal-document-save',
            {
              periodId: document.periodId,
              typeId,
              documentDate: document.documentDate,
              description: document.description,
              lines: document.lines,
              attributes: {
                auxiliaryNumber: v.text(document.auxiliaryNumber, 100),
                descriptionEn: v.text(document.descriptionEn, 2000),
              },
            },
            undefined,
            actor,
            false,
            stateEvents,
          ),
        );
      }
      return { items: created, total: created.length };
    }
    if (
      ['unreview-document', 'return', 'cancel', 'reverse'].includes(action) &&
      p.id
    ) {
      if (
        await tx.accountingJournalTransfer.findFirst({
          where: { sourceBookId: bookId, sourceJournalId: v.uuid(p.id)! },
        })
      )
        v.rule(
          'سند ارسال‌شده به دفتر فرعی تا تعیین تکلیف سند مقصد قابل لغو یا برگشت نیست.',
        );
    }
    if (
      action === 'document-transfer-preview' ||
      action === 'document-transfer-run'
    ) {
      const first = await documentTransferPreview(tx, book, p, actor);
      if (action === 'document-transfer-preview') return first;
      if (!first.documents.length) v.rule('سند قابل ارسال وجود ندارد.');
      const basis =
        p.basisChecksum !== undefined
          ? await documentTransferPreview(
              tx,
              book,
              { ...p, ids: undefined },
              actor,
            )
          : first;
      // Main books only send to subsidiary books: acquiring destination locks cannot form a reverse-transfer cycle.
      for (const id of [
        ...new Set(basis.documents.map((doc) => doc.targetBookId)),
      ].sort()) {
        await this.book(tx, id, actor);
        await tx.$queryRaw`SELECT id FROM accounting_books WHERE id=${id}::uuid FOR UPDATE`;
      }
      if (p.basisChecksum !== undefined) {
        const reviewed = await documentTransferPreview(
          tx,
          book,
          { ...p, ids: undefined },
          actor,
        );
        if (p.basisChecksum !== reviewed.checksum)
          throw new ConflictException(
            'فهرست بررسی‌شده تغییر کرده است؛ فیلتر را دوباره اجرا کنید.',
          );
      }
      const preview = await documentTransferPreview(tx, book, p, actor);
      if (p.checksum !== preview.checksum)
        throw new ConflictException(
          'سند، نگاشت یا دفتر مقصد تغییر کرده است؛ فهرست را دوباره بخوانید.',
        );
      const items = [];
      for (const [index, doc] of preview.documents.entries()) {
        const destination = await this.book(tx, doc.targetBookId, actor);
        const events: BufferedStateEvent[] = [];
        const sourceKey = `TRANSFER:${bookId}:${preview.checksum}:${index}`;
        const created = (await this.execute(
          tx,
          destination,
          'journal-document-save',
          {
            periodId: doc.periodId,
            typeId: doc.typeId,
            documentDate: doc.documentDate,
            description: doc.description,
            lines: doc.lines,
            sourceKey,
            attributes: { transferSourceBookId: bookId },
          },
          undefined,
          actor,
          true,
          events,
        )) as { id: string };
        const commandId = randomUUID();
        await tx.accountingCommand.create({
          data: {
            id: commandId,
            bookId: destination.id,
            actorId: actor.userId,
            key: `TRANSFER:${preview.checksum}:${index}`,
            hash: createHash('sha256')
              .update(JSON.stringify(doc))
              .digest('hex'),
            action: 'document-transfer-receive',
            result: json(created),
          },
        });
        if (events.length)
          await tx.accountingJournalStateEvent.createMany({
            data: events.map((event, sequence) => ({
              ...event,
              bookId: destination.id,
              commandId,
              actorId: actor.userId,
              sequence: sequence + 1,
            })),
          });
        await tx.accountingJournalTransfer.createMany({
          data: doc.sourceIds.map((sourceJournalId) => ({
            sourceBookId: bookId,
            sourceJournalId,
            targetBookId: destination.id,
            targetJournalId: created.id,
          })),
        });
        items.push({ bookId: destination.id, journal: created });
      }
      return { items, total: items.length };
    }
    if (action === 'document-posting-preview' || action === 'post-documents') {
      if (!actor.permissions.includes('finance.journal.post'))
        throw new ForbiddenException();
      const preview = await documentPostingPreview(tx, book, p);
      const warnings = [...preview.warnings];
      for (const journal of preview.rows)
        warnings.push(...(await this.validatePosting(tx, book, journal)));
      const uniqueWarnings = [...new Set(warnings)];
      const checksum = createHash('sha256')
        .update(
          JSON.stringify({
            basis: preview.checksum,
            warnings: uniqueWarnings,
          }),
        )
        .digest('hex');
      if (action === 'document-posting-preview')
        return { ...preview, warnings: uniqueWarnings, checksum };
      if (p.checksum !== checksum)
        throw new ConflictException(
          'اسناد یا مانده‌های پیش‌نمایش تغییر کرده‌اند؛ دوباره پیش‌نمایش بگیرید.',
        );
      if (!preview.rows.length)
        v.rule('سند بررسی‌شده‌ای برای قطعی‌کردن وجود ندارد.');
      if (uniqueWarnings.length && p.acknowledgeWarnings !== true)
        v.rule('اخطارهای پیش‌نمایش باید پیش از قطعی‌کردن تأیید شوند.');
      const items: unknown[] = [];
      for (const journal of preview.rows) {
        const actualWarnings = await this.validatePosting(tx, book, journal);
        if (actualWarnings.some((warning) => !uniqueWarnings.includes(warning)))
          v.rule(
            'اخطار جدید در مانده حساب‌ها ایجاد شده است؛ دوباره پیش‌نمایش بگیرید.',
          );
        items.push(
          await this.execute(
            tx,
            book,
            'post',
            { id: journal.id },
            journal.version,
            actor,
            true,
            stateEvents,
          ),
        );
      }
      return { items, fromDate: preview.fromDate, toDate: preview.toDate };
    }
    if (action === 'general-document-date') {
      if (!actor.permissions.includes('finance.journal.post'))
        throw new ForbiddenException();
      const document = await tx.accountingGeneralDocument.findFirst({
        where: { id: v.uuid(p.id)!, bookId },
        include: { period: true, members: { include: { journal: true } } },
      });
      if (!document) throw new NotFoundException();
      this.version(document.version, expected);
      const documentDate = v.date(p.documentDate)!;
      if (
        document.period.status !== 'OPEN' ||
        documentDate < document.period.startDate ||
        documentDate > document.period.endDate
      )
        v.rule('تاریخ سند کل باید در دوره مالی باز باشد.');
      if (
        document.members.some(
          (member) => member.journal.documentDate! > documentDate,
        )
      )
        v.rule('تاریخ سند کل نباید قبل از بزرگترین تاریخ اسناد آن باشد.');
      const next = await tx.accountingGeneralDocument.findFirst({
        where: {
          bookId,
          periodId: document.periodId,
          number: { gt: document.number },
        },
        orderBy: { number: 'asc' },
      });
      if (next && documentDate > next.documentDate)
        v.rule('تاریخ سند کل نباید بعد از سند کل بعدی باشد.');
      if (
        documentDate !== document.documentDate &&
        (await tx.accountingJournal.findFirst({
          where: {
            bookId,
            periodId: document.periodId,
            documentDate: {
              gte:
                documentDate < document.documentDate
                  ? documentDate
                  : document.documentDate,
              lte:
                documentDate > document.documentDate
                  ? documentDate
                  : document.documentDate,
              not: document.documentDate,
            },
            status: { not: 'CANCELLED' },
          },
        }))
      )
        v.rule('بین تاریخ قبلی و تاریخ جدید سند حسابداری وجود دارد.');
      return tx.accountingGeneralDocument.update({
        where: { id: document.id },
        data: { documentDate, version: { increment: 1 } },
        include: { lines: true, members: true },
      });
    }
    if (
      action === 'general-document-preview' ||
      action === 'general-document-issue'
    ) {
      if (!actor.permissions.includes('finance.journal.post'))
        throw new ForbiddenException();
      const preview = await generalDocumentPreview(tx, bookId, p);
      if (action === 'general-document-preview') {
        const [names, branches] = await Promise.all([
          this.identity.displayNames(
            preview.items.map((row) => row.makerId),
            [book.branchId],
          ),
          this.identity.branches([book.branchId]),
        ]);
        return {
          ...preview,
          branchName: branches[0]?.name ?? '',
          branchCode: branches[0]?.code ?? '',
          items: preview.items.map((row) => ({
            ...row,
            makerName:
              names.find((name) => name.id === row.makerId)?.displayName ?? '',
          })),
        };
      }
      if (!preview.documents.length)
        v.rule('سند قطعی که برای آن سند کل صادر نشده باشد وجود ندارد.');
      if (v.text(p.checksum, 64, true) !== preview.checksum)
        throw new ConflictException(
          'مبنای سند کل تغییر کرده است؛ پیش‌نمایش را دوباره بخوانید.',
        );
      const documents = [];
      for (const [position, group] of preview.documents.entries()) {
        const header = await tx.accountingGeneralDocument.create({
          data: {
            bookId,
            periodId: preview.periodId,
            number: preview.nextNumber + position,
            documentDate: group.documentDate,
            method: preview.method,
            makerId: actor.userId,
          },
        });
        await tx.accountingGeneralDocumentMember.createMany({
          data: group.journalIds.map((journalId) => ({
            bookId,
            documentId: header.id,
            journalId,
          })),
        });
        await tx.accountingGeneralDocumentLine.createMany({
          data: group.lines.map((line) => ({
            bookId,
            documentId: header.id,
            accountId: line.accountId,
            debit: line.debit,
            credit: line.credit,
          })),
        });
        documents.push(
          await tx.accountingGeneralDocument.findUniqueOrThrow({
            where: { id: header.id },
            include: { lines: true, members: true },
          }),
        );
      }
      return { documents };
    }
    if (action === 'review-all-preview' || action === 'review-all-documents') {
      const periodId = v.uuid(p.periodId)!;
      const period = await tx.accountingPeriod.findFirst({
        where: { id: periodId, bookId, status: 'OPEN' },
      });
      if (!period) v.rule('دوره مالی باز همین دفتر لازم است.');
      if (typeof p.undo !== 'boolean') v.invalid('عملیات بررسی معتبر نیست.');
      const undo = p.undo === true;
      const filter = documentSqlFilter(
        p.filter ?? { type: 'group', mode: 'all', children: [] },
      );
      const statuses = undo
        ? Prisma.sql`j.status='APPROVED'`
        : Prisma.sql`j.status IN ('DRAFT','PENDING_APPROVAL')`;
      const items = await tx.$queryRaw<
        { id: string; expectedVersion: number }[]
      >(
        Prisma.sql`SELECT j.id,j.version AS "expectedVersion" FROM accounting_journals j WHERE j."bookId"=${bookId}::uuid AND j."periodId"=${periodId}::uuid AND ${statuses} AND (${filter}) ORDER BY j."documentDate",j.number,j.id LIMIT 501`,
      );
      if (items.length > 500) v.rule('فیلتر را به حداکثر ۵۰۰ سند محدود کنید.');
      const checksum = createHash('sha256')
        .update(
          JSON.stringify({
            bookId,
            periodId,
            periodVersion: period.version,
            undo,
            filter: p.filter,
            items,
          }),
        )
        .digest('hex');
      if (action === 'review-all-preview')
        return { items, total: items.length, checksum };
      if (p.checksum !== checksum)
        throw new ConflictException(
          'فهرست یا نسخه اسناد تغییر کرده است؛ دوباره بررسی کنید.',
        );
      if (!items.length) v.rule('سندی برای عملیات انتخاب نشده است.');
      return this.execute(
        tx,
        book,
        undo ? 'unreview-documents' : 'review-documents',
        { items, reason: p.reason },
        undefined,
        actor,
        false,
        stateEvents,
      );
    }
    if (action === 'review-documents' || action === 'unreview-documents') {
      if (!actor.permissions.includes('finance.journal.approve'))
        throw new ForbiddenException();
      if (!Array.isArray(p.items) || !p.items.length || p.items.length > 500)
        v.invalid('بین یک تا ۵۰۰ سند انتخاب کنید.');
      const items = p.items.map((raw) => {
        const item = v.object(raw);
        const expectedVersion = Number(item.expectedVersion);
        if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
          v.invalid('نسخه معتبر همه اسناد لازم است.');
        return { id: v.uuid(item.id)!, expectedVersion };
      });
      if (new Set(items.map((item) => item.id)).size !== items.length)
        v.invalid('انتخاب تکراری سند مجاز نیست.');
      const reason = v.text(p.reason, 2000);
      const result: unknown[] = [];
      for (const item of items)
        result.push(
          await this.execute(
            tx,
            book,
            action === 'review-documents'
              ? 'review-document'
              : 'unreview-document',
            { id: item.id, reason },
            item.expectedVersion,
            actor,
            false,
            stateEvents,
          ),
        );
      return { items: result, total: result.length };
    }
    if (action === 'review-document' || action === 'unreview-document') {
      const id = v.uuid(p.id)!;
      const reason = v.text(p.reason, 2000);
      const journal = await tx.accountingJournal.findFirst({
        where: { id, bookId },
      });
      if (!journal) throw new NotFoundException();
      this.version(journal.version, expected);
      if (!actor.permissions.includes('finance.journal.approve'))
        throw new ForbiddenException();
      if (action === 'unreview-document') {
        if (journal.status !== 'APPROVED')
          v.rule('فقط سند بررسی‌شده قابل لغو بررسی است.');
        const accountIds = new Set(
          (
            await tx.accountingJournalLine.findMany({
              where: { journalId: id, journal: { bookId } },
              select: { accountId: true },
            })
          ).map((line) => line.accountId),
        );
        if (
          accountIds.has(null) ||
          (await tx.accountingAccount.count({
            where: {
              bookId,
              active: true,
              level: 'SUBSIDIARY',
              id: {
                in: [...accountIds].filter((value): value is string => !!value),
              },
            },
          })) !== accountIds.size
        )
          v.rule('سند دارای حساب معین غیرفعال قابل لغو بررسی نیست.');
        return this.execute(
          tx,
          book,
          'return',
          { id, reason },
          journal.version,
          actor,
          false,
          stateEvents,
        );
      }
      let version = journal.version;
      if (journal.status === 'DRAFT') {
        const submitted = (await this.execute(
          tx,
          book,
          'submit',
          { id, reason },
          version,
          actor,
          false,
          stateEvents,
        )) as { version: number };
        version = submitted.version;
      } else if (journal.status !== 'PENDING_APPROVAL')
        v.rule('وضعیت سند برای بررسی معتبر نیست.');
      return this.execute(
        tx,
        book,
        'approve',
        { id, reason },
        version,
        actor,
        false,
        stateEvents,
      );
    }
    const hasNotes =
      p.notes !== undefined ||
      (p.attributes &&
        typeof p.attributes === 'object' &&
        'notes' in p.attributes);
    const actorName = hasNotes
      ? ((await this.identity.displayNames([actor.userId], actor.branchIds))[0]
          ?.displayName ?? actor.userId)
      : actor.userId;
    const setupResult = await executeAccountSetup(
      tx,
      bookId,
      action,
      p,
      expected,
      actor,
      actorName,
      action === 'save-subsidiary-mappings'
        ? (await this.subsidiaryTargetBooks(tx, bookId, actor)).map(
            (row) => row.id,
          )
        : undefined,
    );
    if (setupResult !== undefined) return setupResult;
    if (action === 'delete-base-record') {
      const id = v.uuid(p.id)!.toLowerCase();
      const entity = v.text(p.entity, 30, true);
      const row =
        entity === 'configuration'
          ? await tx.accountingConfiguration.findFirst({
              where: { id, bookId },
            })
          : entity === 'account'
            ? await tx.accountingAccount.findFirst({ where: { id, bookId } })
            : entity === 'detail'
              ? await tx.accountingDetail.findFirst({ where: { id, bookId } })
              : entity === 'account-group'
                ? await tx.accountingAccountGroup.findFirst({
                    where: { id, bookId },
                  })
                : entity === 'detail-group'
                  ? await tx.accountingDetailGroup.findFirst({
                      where: { id, bookId },
                    })
                  : entity === 'template'
                    ? await tx.accountingTemplate.findFirst({
                        where: { id, bookId },
                      })
                    : null;
      if (!row) throw new NotFoundException('رکورد اطلاعات پایه پیدا نشد.');
      this.version(row.version, expected);
      if (
        entity === 'detail' &&
        'typeId' in row &&
        typeof row.typeId === 'string'
      ) {
        const type = await tx.accountingConfiguration.findUnique({
          where: { id: row.typeId },
        });
        if (
          ('agencyOrganizationId' in row && row.agencyOrganizationId) ||
          (type &&
            financeCodingProfile(type.code) &&
            detailOwnerKind(type.title, type.code) !== 'BANK' &&
            (await tx.accountingDetail.count({
              where: {
                code: row.code,
                bookId: { not: bookId },
                type: { code: type.code },
              },
            })))
        )
          v.rule('تفصیلی مشترک را به جای حذف از یک دفتر، غیرفعال کنید.');
      }
      if (
        entity === 'configuration' &&
        'kind' in row &&
        (typeof row.kind !== 'string' ||
          ![
            'fiscal-years',
            'voucher-types',
            'detail-types',
            'allocation-templates',
            'account-mappings',
            'coding-standards',
            'accounting-list-filters',
          ].includes(row.kind))
      )
        v.rule('حذف این نوع رکورد عملیاتی پشتیبانی نمی‌شود.');
      if (
        entity === 'configuration' &&
        'attributes' in row &&
        v.attributes(row.attributes).isSystem === true
      )
        v.rule('نوع تفصیلی سیستم قابل حذف نیست.');
      // JSON references supplement the restrictive foreign keys; never orphan a
      // mapping, template or hierarchy setting that refers to the selected UUID.
      const [configurations, accounts, templates, journals] = await Promise.all(
        [
          tx.accountingConfiguration.findMany({
            where: { bookId },
            select: { id: true, attributes: true },
          }),
          tx.accountingAccount.findMany({
            where: { bookId },
            select: { id: true, attributes: true },
          }),
          tx.accountingTemplate.findMany({
            where: { bookId },
            include: { lines: true },
          }),
          tx.accountingJournal.findMany({
            where: { bookId },
            select: { id: true, attributes: true },
          }),
        ],
      );
      if (
        configurations.some(
          (item) =>
            !(entity === 'configuration' && item.id === id) &&
            JSON.stringify(item.attributes).toLowerCase().includes(id),
        ) ||
        accounts.some(
          (item) =>
            !(entity === 'account' && item.id === id) &&
            JSON.stringify(item.attributes).toLowerCase().includes(id),
        ) ||
        templates.some(
          (item) =>
            !(entity === 'template' && item.id === id) &&
            JSON.stringify(item).toLowerCase().includes(id),
        ) ||
        journals.some((item) =>
          JSON.stringify(item.attributes).toLowerCase().includes(id),
        )
      )
        v.rule('رکورد در نگاشت، تنظیمات یا الگو استفاده شده و قابل حذف نیست.');
      // DeleteMany includes book and version even under the per-book command lock.
      // Restrict FKs reject any referenced period, journal, detail or group member.
      try {
        const deleted =
          entity === 'configuration'
            ? await tx.accountingConfiguration.deleteMany({
                where: { id, bookId, version: row.version },
              })
            : entity === 'account'
              ? await tx.accountingAccount.deleteMany({
                  where: { id, bookId, version: row.version },
                })
              : entity === 'detail'
                ? await tx.accountingDetail.deleteMany({
                    where: { id, bookId, version: row.version },
                  })
                : entity === 'account-group'
                  ? await tx.accountingAccountGroup.deleteMany({
                      where: { id, bookId, version: row.version },
                    })
                  : entity === 'detail-group'
                    ? await tx.accountingDetailGroup.deleteMany({
                        where: { id, bookId, version: row.version },
                      })
                    : await tx.accountingTemplate.deleteMany({
                        where: { id, bookId, version: row.version },
                      });
        if (deleted.count !== 1)
          throw new ConflictException('رکورد هم‌زمان تغییر کرده است.');
      } catch (cause) {
        if (
          cause &&
          typeof cause === 'object' &&
          'code' in cause &&
          cause.code === 'P2003'
        )
          v.rule('رکورد در اطلاعات حسابداری استفاده شده و قابل حذف نیست.');
        throw cause;
      }
      return { id, entity, deleted: true };
    }
    if (
      [
        'year-end-preview',
        'year-end-closing',
        'year-end-opening',
        'year-end-final',
        'year-end-nature-adjustment',
      ].includes(action)
    ) {
      if (
        Object.keys(p).some(
          (key) =>
            ![
              'periodId',
              'nextPeriodId',
              'retainedAccountId',
              'typeId',
              'documentDate',
              'fxCarryPolicy',
              'templateId',
              'templateVersion',
              'accountIds',
              'operation',
              'checksum',
              'auxiliaryNumber',
              'reverseAdjustment',
            ].includes(key),
        )
      )
        v.invalid('فیلد پایان سال معتبر نیست.');
      if (p.reverseAdjustment === true)
        v.rule('برگشت تعدیل ماهیت به فرمان مستقل نیاز دارد.');
      const periodId = v.uuid(p.periodId)!,
        period = await tx.accountingPeriod.findFirst({
          where: { id: periodId, bookId },
        });
      if (!period) throw new NotFoundException();
      const currencyReference = this.master
        ? (await accountingCurrencies(this.master)).find(
            (c) => c.code === book.baseCurrency,
          )
        : undefined;
      // Existing posting validation requires integer IRR amounts regardless of generic currency metadata.
      const scale =
        book.baseCurrency === 'IRR'
          ? 0
          : (currencyReference?.decimalDigits ??
            (['USD', 'EUR', 'TRY', 'AED'].includes(book.baseCurrency)
              ? 2
              : -1));
      if (!Number.isInteger(scale) || scale < 0 || scale > 8)
        v.rule('دقت ارز پایه برای عملیات پایان سال تعریف نشده است.');
      const operation =
        action === 'year-end-preview'
          ? (p.operation ?? 'year-end-closing')
          : action;
      if (
        ![
          'year-end-closing',
          'year-end-opening',
          'year-end-final',
          'year-end-nature-adjustment',
        ].includes(String(operation))
      )
        v.invalid('عملیات پایان سال معتبر نیست.');
      const closingTemplateId =
        operation === 'year-end-closing' ? v.uuid(p.templateId, true) : null;
      const closingTemplate = closingTemplateId
        ? await tx.accountingTemplate.findFirst({
            where: {
              id: closingTemplateId,
              bookId,
              kind: 'CLOSING',
              active: true,
            },
            include: { lines: true },
          })
        : null;
      if (closingTemplateId && !closingTemplate)
        v.rule('الگوی بستن حساب فعال همین دفتر لازم است.');
      if (closingTemplate) {
        this.version(closingTemplate.version, p.templateVersion);
      }
      const sourceKey =
        operation === 'year-end-opening'
          ? `OPEN:${periodId}`
          : operation === 'year-end-final'
            ? `FINAL:${periodId}`
            : operation === 'year-end-nature-adjustment'
              ? `NATURE:${periodId}`
              : `CLOSE:${periodId}`;
      const accounts = await tx.accountingAccount.findMany({
          where: { bookId },
          orderBy: { id: 'asc' },
        }),
        accountMap = new Map(accounts.map((a) => [a.id, a]));
      const lots = await tx.$queryRaw<
        (AccountingDetailIds & {
          accountId: string;
          detail4Id: string | null;
          detail5Id: string | null;
          detail6Id: string | null;
          currency: string | null;
          fxSnapshotId: string | null;
          rate: Prisma.Decimal | null;
          sourceLineIds: string[];
          trackingNumber: string | null;
          trackingDate: string | null;
          valuationCurrency: string | null;
          balance: Prisma.Decimal;
          foreignBalance: Prisma.Decimal | null;
        })[]
      >`
        SELECT l."accountId",${journalDetailSql},l.currency,l."fxSnapshotId",l.rate,l.attributes->>'trackingNumber' AS "trackingNumber",l.attributes->>'trackingDate' AS "trackingDate",l.attributes->>'valuationCurrency' AS "valuationCurrency",
          ARRAY_AGG(l.id ORDER BY l.id) AS "sourceLineIds", SUM(l.debit-l.credit) AS balance,
          SUM(CASE WHEN l.debit>0 THEN l."foreignAmount" ELSE -l."foreignAmount" END) AS "foreignBalance"
        FROM accounting_journal_lines l JOIN accounting_journals j ON j.id=l."journalId"
        WHERE j."bookId"=${bookId}::uuid AND j."periodId"=${periodId}::uuid AND j.status='POSTED'
          AND (${operation !== 'year-end-opening'} OR j."sourceKey" IS NULL OR j."sourceKey" NOT LIKE 'FINAL:%')
        GROUP BY l."accountId",${journalDetailSql},l.currency,l."fxSnapshotId",l.rate,l.attributes->>'trackingNumber',l.attributes->>'trackingDate',l.attributes->>'valuationCurrency'`;
      lots.sort((a, b) =>
        JSON.stringify([
          a.accountId,
          ...detailFields.map((field) => a[field] ?? null),
          a.currency,
          a.fxSnapshotId,
          a.rate?.toFixed(),
          a.valuationCurrency,
          a.trackingNumber,
          a.trackingDate,
        ]).localeCompare(
          JSON.stringify([
            b.accountId,
            ...detailFields.map((field) => b[field] ?? null),
            b.currency,
            b.fxSnapshotId,
            b.rate?.toFixed(),
            b.valuationCurrency,
            b.trackingNumber,
            b.trackingDate,
          ]),
        ),
      );
      for (const lot of lots)
        validateHistoricalCarry(
          lot.balance.toFixed(),
          lot.foreignBalance?.toFixed() ?? null,
        );
      const balances = lots
        .filter((r) => !DecimalValue.parse(r.balance.toFixed()).isZero)
        .map((r) => ({
          ...r,
          balance: r.balance.toFixed(),
          permanent: accountMap.get(r.accountId)?.permanent ?? true,
        }));
      const drafts = await tx.accountingJournal.count({
        where: {
          bookId,
          periodId,
          status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'] },
        },
      });
      const sourceJournals = await tx.accountingJournal.findMany({
        where: { bookId, periodId, status: { not: 'CANCELLED' } },
        select: { id: true, version: true, status: true },
        orderBy: { id: 'asc' },
      });
      const checksum = createHash('sha256')
        .update(
          JSON.stringify(
            canonical({
              book: { id: book.id, version: book.version },
              period,
              accounts,
              closingTemplate,
              currencyPolicy: {
                id: currencyReference?.id ?? 'DEC-OPEN-004',
                version: currencyReference?.version ?? 1,
                scale,
                declaredScale: currencyReference?.decimalDigits ?? null,
                postingPolicy:
                  book.baseCurrency === 'IRR'
                    ? 'IRR_INTEGER'
                    : 'CURRENCY_REFERENCE',
              },
              lots,
              sourceJournals,
              operation,
              payload: { ...p, checksum: undefined, operation: undefined },
            }),
          ),
        )
        .digest('hex');
      if (action === 'year-end-preview' && p.operation === undefined)
        return {
          period,
          unfinished: drafts,
          checksum,
          balances: balances.map((r) => ({
            accountId: r.accountId,
            ...lineDetails(r),
            balance: r.balance,
            permanent: r.permanent,
          })),
        };
      this.require(actor, 'finance.journal.create');
      let existing = await tx.accountingJournal.findUnique({
        where: { bookId_sourceKey: { bookId, sourceKey } },
        include: journalInclude,
      });
      const operationInput = JSON.stringify(
        canonical({ ...p, checksum: undefined, operation: undefined }),
      );
      const reissueOfId = existing?.status === 'CANCELLED' ? existing.id : null;
      if (existing && action !== 'year-end-preview') {
        if (existing.status === 'CANCELLED') {
          await tx.accountingJournal.update({
            where: { id: existing.id },
            data: {
              sourceKey: `${sourceKey}:CANCELLED:${existing.id}`,
              version: { increment: 1 },
              attributes: json({
                ...v.attributes(existing.attributes),
                supersededSourceKey: sourceKey,
              }),
            },
          });
          existing = null;
        } else {
          if (
            v.attributes(existing.attributes).operationInput !== operationInput
          )
            throw new ConflictException(
              'این عملیات قبلاً با مشخصات دیگری صادر شده است.',
            );
          return existing;
        }
      }
      if (drafts) v.rule('تمام اسناد دوره باید تعیین تکلیف شده باشند.');
      const hasFx = balances.some(
        (r) => r.currency && r.currency !== book.baseCurrency,
      );
      if (hasFx && p.fxCarryPolicy !== 'HISTORICAL_LOTS')
        v.rule(
          'برای انتقال ارزی، سیاست حفظ ارزش تاریخی و نرخ‌های سند مبدأ را انتخاب کنید.',
        );
      const targetDate = v.date(p.documentDate)!;
      if (
        operation !== 'year-end-opening' &&
        (await tx.accountingJournal.findFirst({
          where: {
            bookId,
            periodId,
            status: 'POSTED',
            documentDate: { gt: targetDate },
          },
        }))
      )
        v.rule('تاریخ سند پایان سال نباید قبل از آخرین سند قطعی دوره باشد.');
      let targetPeriodId = periodId,
        rows: Record<string, unknown>[] = [];
      if (operation === 'year-end-closing') {
        if (period.status !== 'OPEN') v.rule('دوره مبدأ باید باز باشد.');
        const retainedId = closingTemplate?.retainedAccountId
            ? closingTemplate.retainedAccountId
            : v.uuid(p.retainedAccountId)!,
          retained = accountMap.get(retainedId);
        if (
          !retained ||
          !retained.active ||
          retained.level !== 'SUBSIDIARY' ||
          !retained.permanent
        )
          v.rule('حساب دائمی مقصد سود و زیان لازم است.');
        const sourceSelections = (closingTemplate?.lines ?? []).filter(
          (line) => !accountMap.get(line.accountId)?.permanent,
        );
        const targets = (closingTemplate?.lines ?? [])
          .filter(
            (line) => accountMap.get(line.accountId)?.permanent && line.include,
          )
          .sort((a, b) => a.position - b.position);
        if (targets.length)
          distributeClosing(
            '0',
            targets.map((line) => line.percentage.toString()),
            scale,
          );
        const temp = selectClosingLots(balances, sourceSelections);
        if (!temp.length) v.rule('حساب موقت با مانده باقی نمانده است.');
        let net = DecimalValue.zero();
        rows = temp.map((r) => {
          const value = DecimalValue.parse(r.balance);
          net = net.add(value);
          return {
            accountId: r.accountId,
            ...lineDetails(r),
            currency: r.currency,
            fxSnapshotId: r.fxSnapshotId,
            attributes: {
              sourceLineIds: r.sourceLineIds,
              ...(r.valuationCurrency
                ? { valuationCurrency: r.valuationCurrency }
                : {}),
              ...(r.trackingNumber ? { trackingNumber: r.trackingNumber } : {}),
              ...(r.trackingDate ? { trackingDate: r.trackingDate } : {}),
            },
            rate: r.rate?.toFixed() ?? null,
            foreignAmount: r.foreignBalance
              ? DecimalValue.parse(r.foreignBalance.toFixed()).isNegative
                ? DecimalValue.zero()
                    .subtract(DecimalValue.parse(r.foreignBalance.toFixed()))
                    .toString()
                : r.foreignBalance.toFixed()
              : null,
            debit: value.isNegative
              ? DecimalValue.zero().subtract(value).toString()
              : '0',
            credit: value.isNegative ? '0' : value.toString(),
          };
        });
        const destinations = targets.length
          ? targets
          : [
              {
                accountId: retainedId,
                detail4Id: null,
                detail5Id: null,
                detail6Id: null,
                percentage: '100',
              },
            ];
        // Validate percentages even when selected positive and negative balances net to zero.
        const shares = distributeClosing(
          net.toString(),
          destinations.map((line) => line.percentage.toString()),
          scale,
        );
        for (const [index, target] of destinations.entries()) {
          const value = DecimalValue.parse(shares[index]!);
          if (!value.isZero)
            rows.push({
              accountId: target.accountId,
              ...lineDetails(target),
              debit: value.isNegative ? '0' : value.toString(),
              credit: value.isNegative
                ? DecimalValue.zero().subtract(value).toString()
                : '0',
            });
        }
      } else if (
        operation === 'year-end-final' ||
        operation === 'year-end-nature-adjustment'
      ) {
        if (period.status !== 'OPEN') v.rule('دوره مبدأ باید باز باشد.');
        if (
          operation === 'year-end-final' &&
          balances.some((r) => !r.permanent)
        )
          v.rule('حساب‌های موقت هنوز بسته نشده‌اند.');
        const counterpartId = v.uuid(p.retainedAccountId)!;
        const counterpart = accountMap.get(counterpartId);
        if (
          !counterpart?.active ||
          !counterpart.permanent ||
          counterpart.level !== 'SUBSIDIARY'
        )
          v.rule('حساب دائمی طرف مقابل لازم است.');
        if (
          operation === 'year-end-final' &&
          balances.some((r) => r.accountId === counterpartId)
        )
          v.rule('حساب واسطه اختتامیه باید بدون مانده باشد.');
        const selectedIds =
          operation === 'year-end-nature-adjustment'
            ? Array.isArray(p.accountIds)
              ? p.accountIds.map((id) => v.uuid(id)!)
              : []
            : [];
        if (
          operation === 'year-end-nature-adjustment' &&
          (!selectedIds.length ||
            new Set(selectedIds).size !== selectedIds.length)
        )
          v.rule('حساب‌های مجاز تعدیل را بدون تکرار انتخاب کنید.');
        if (selectedIds.includes(counterpartId))
          v.rule('طرف مقابل نمی‌تواند حساب مبدأ باشد.');
        if (
          selectedIds.some(
            (id) =>
              !accountMap.get(id)?.active ||
              accountMap.get(id)?.nature === 'ANY',
          )
        )
          v.rule('حساب مجاز با ماهیت کنترل‌شده لازم است.');
        const accountBalances = new Map<string, DecimalValue>();
        for (const r of balances)
          accountBalances.set(
            r.accountId,
            (accountBalances.get(r.accountId) ?? DecimalValue.zero()).add(
              DecimalValue.parse(r.balance),
            ),
          );
        const selected = balances.filter((r) => {
          if (operation === 'year-end-final')
            return r.accountId !== counterpartId;
          const account = accountMap.get(r.accountId)!;
          const value = accountBalances.get(r.accountId)!;
          return (
            selectedIds.includes(r.accountId) &&
            !value.isZero &&
            account.nature !== 'ANY' &&
            (account.nature === 'DEBIT' ? value.isNegative : !value.isNegative)
          );
        });
        if (!selected.length) v.rule('مانده مجازی برای عملیات وجود ندارد.');
        let net = DecimalValue.zero();
        rows = selected.map((r) => {
          const value = DecimalValue.parse(r.balance);
          net = net.add(value);
          return {
            accountId: r.accountId,
            ...lineDetails(r),
            currency: r.currency,
            fxSnapshotId: r.fxSnapshotId,
            rate: r.rate?.toFixed() ?? null,
            attributes: {
              sourceLineIds: r.sourceLineIds,
              ...(r.valuationCurrency
                ? { valuationCurrency: r.valuationCurrency }
                : {}),
              ...(r.trackingNumber ? { trackingNumber: r.trackingNumber } : {}),
              ...(r.trackingDate ? { trackingDate: r.trackingDate } : {}),
            },
            foreignAmount: r.foreignBalance
              ? r.foreignBalance.abs().toFixed()
              : null,
            debit: value.isNegative
              ? DecimalValue.zero().subtract(value).toString()
              : '0',
            credit: value.isNegative ? '0' : value.toString(),
          };
        });
        if (operation === 'year-end-final') {
          if (!net.isZero) v.rule('مانده‌های دائمی برای اختتامیه تراز نیستند.');
        } else {
          rows.push(
            ...selected.map((r, index) => ({
              ...rows[index]!,
              accountId: counterpartId,
              debit: rows[index]!.credit,
              credit: rows[index]!.debit,
            })),
          );
        }
      } else {
        if (period.status !== 'CLOSED') v.rule('ابتدا دوره مبدأ را ببندید.');
        const nextId = v.uuid(p.nextPeriodId)!,
          next = await tx.accountingPeriod.findFirst({
            where: { id: nextId, bookId, status: 'OPEN' },
          });
        if (!next || next.startDate <= period.endDate)
          v.rule('دوره باز بعدی لازم است.');
        if (balances.some((r) => r.permanent === false))
          v.rule('حساب‌های موقت هنوز بسته نشده‌اند.');
        if (!balances.length) v.rule('مانده‌ای برای انتقال وجود ندارد.');
        if (
          !(await tx.accountingJournal.findFirst({
            where: {
              bookId,
              periodId,
              sourceKey: `FINAL:${periodId}`,
              status: 'POSTED',
            },
          }))
        )
          v.rule('اختتامیه قطعی مبدأ برای افتتاحیه لازم است.');
        targetPeriodId = nextId;
        rows = balances.map((r) => {
          const value = DecimalValue.parse(r.balance);
          return {
            accountId: r.accountId,
            ...lineDetails(r),
            currency: r.currency,
            fxSnapshotId: r.fxSnapshotId,
            attributes: {
              sourceLineIds: r.sourceLineIds,
              ...(r.valuationCurrency
                ? { valuationCurrency: r.valuationCurrency }
                : {}),
              ...(r.trackingNumber ? { trackingNumber: r.trackingNumber } : {}),
              ...(r.trackingDate ? { trackingDate: r.trackingDate } : {}),
            },
            rate: r.rate?.toFixed() ?? null,
            foreignAmount: r.foreignBalance
              ? DecimalValue.parse(r.foreignBalance.toFixed()).isNegative
                ? DecimalValue.zero()
                    .subtract(DecimalValue.parse(r.foreignBalance.toFixed()))
                    .toString()
                : r.foreignBalance.toFixed()
              : null,
            debit: value.isNegative ? '0' : value.toString(),
            credit: value.isNegative
              ? DecimalValue.zero().subtract(value).toString()
              : '0',
          };
        });
        if (!rows.length) v.rule('مانده‌ای برای انتقال وجود ندارد.');
      }
      await this.references(tx, bookId, v.lines(rows, true));
      if (action === 'year-end-preview')
        return {
          period,
          unfinished: drafts,
          checksum,
          balances,
          lines: rows,
          operation,
        };
      if (action !== 'year-end-preview' && p.checksum !== checksum)
        throw new ConflictException(
          'مبنای پایان سال تغییر کرده است؛ دوباره پیش‌نمایش بگیرید.',
        );
      const result = (await this.execute(
        tx,
        book,
        'journal-save',
        {
          periodId: targetPeriodId,
          typeId: closingTemplate?.voucherTypeId ?? p.typeId,
          documentDate: targetDate,
          description:
            operation === 'year-end-opening'
              ? 'افتتاحیه دوره عملیاتی'
              : operation === 'year-end-final'
                ? 'اختتامیه دوره عملیاتی'
                : operation === 'year-end-nature-adjustment'
                  ? 'تعدیل ماهیت حساب‌ها'
                  : 'بستن حساب‌های موقت',
          lines: rows,
        },
        undefined,
        actor,
        true,
        stateEvents,
      )) as { id: string };
      const generated = await tx.accountingJournal.update({
        where: { id: result.id },
        data: {
          sourceKey,
          attributes: {
            sourcePeriodId: periodId,
            operation,
            operationInput,
            currencyPolicyId: currencyReference?.id ?? 'DEC-OPEN-004',
            currencyPolicyVersion: String(currencyReference?.version ?? 1),
            currencyScale: String(scale),
            declaredCurrencyScale: String(
              currencyReference?.decimalDigits ?? scale,
            ),
            currencyScalePolicy:
              book.baseCurrency === 'IRR'
                ? 'IRR_INTEGER'
                : 'CURRENCY_REFERENCE',
            ...(reissueOfId ? { reissueOfId } : {}),
            auxiliaryNumber: v.text(p.auxiliaryNumber, 100),
            sourceChecksum: checksum,
            sourceJournalChecksum: createHash('sha256')
              .update(JSON.stringify(sourceJournals))
              .digest('hex'),
            sourceAccountChecksum: createHash('sha256')
              .update(JSON.stringify(canonical(accounts)))
              .digest('hex'),
            fxCarryPolicy: hasFx ? 'HISTORICAL_LOTS' : 'BASE',
            ...(closingTemplate
              ? {
                  templateId: closingTemplate.id,
                  templateVersion: String(closingTemplate.version),
                  voucherTypeId: closingTemplate.voucherTypeId ?? '',
                  retainedAccountId: closingTemplate.retainedAccountId ?? '',
                }
              : {}),
          },
        },
        include: journalInclude,
      });
      await this.validatePosting(tx, book, generated);
      return generated;
    }
    if (action === 'revaluation-preview' || action === 'revaluation-run') {
      const periodId = v.uuid(p.periodId)!,
        asOf = v.date(p.asOfDate)!;
      const basis = await this.revaluationBasis(tx, book, periodId, asOf);
      const templateId = v.uuid(p.templateId, true),
        template = templateId
          ? await tx.accountingTemplate.findFirst({
              where: {
                id: templateId,
                bookId,
                kind: 'REVALUATION',
                active: true,
              },
              include: { lines: true },
            })
          : null;
      if (templateId && !template)
        v.rule('الگوی تسعیر فعال همین دفتر لازم است.');
      if (template) {
        this.version(template.version, p.templateVersion);
        if (template.lines.length)
          v.rule(
            'اجرای الگوی تسعیر دارای ردیف انتخابی یا درصدی هنوز پشتیبانی نمی‌شود.',
          );
      }
      const selections = v.object(p.rates),
        gainId = template?.gainAccountId ?? v.uuid(p.gainAccountId)!,
        lossId = template?.lossAccountId ?? v.uuid(p.lossAccountId)!;
      const changes: Record<string, unknown>[] = [],
        rows: Record<string, unknown>[] = [];
      for (const position of basis.rows) {
        const rateId = v.uuid(selections[position.currency])!,
          rate = await tx.accountingFxSnapshot.findFirst({
            where: {
              id: rateId,
              bookId,
              currency: position.currency,
              status: 'APPROVED',
            },
          });
        if (!rate || rate.validFrom > new Date() || rate.validTo < new Date())
          v.rule('نرخ مصوب معتبر برای تمام ارزها لازم است.');
        const value = DecimalValue.parse(position.quantity)
          .multiply(DecimalValue.parse(rate.rate.toString()))
          .round(
            book.baseCurrency === 'IRR' ? 0 : 2,
            book.baseCurrency === 'IRR' ? 'HALF_UP' : 'HALF_EVEN',
          );
        const delta = value.subtract(DecimalValue.parse(position.base));
        changes.push({
          ...position,
          rate: rate.rate.toString(),
          newValue: value.toString(),
          difference: delta.toString(),
        });
        if (delta.isZero) continue;
        const amount = delta.isNegative
          ? DecimalValue.zero().subtract(delta).toString()
          : delta.toString();
        rows.push({
          accountId: position.accountId,
          ...lineDetails(position),
          debit: delta.isNegative ? '0' : amount,
          credit: delta.isNegative ? amount : '0',
          fxSnapshotId: rate.id,
          attributes: { valuationCurrency: position.currency },
        });
        rows.push({
          accountId: delta.isNegative ? lossId : gainId,
          debit: delta.isNegative ? amount : '0',
          credit: delta.isNegative ? '0' : amount,
        });
      }
      if (action === 'revaluation-preview')
        return { rows: changes, basisChecksum: basis.checksum };
      if (!rows.length) v.rule('اختلاف تسعیر وجود ندارد.');
      if (p.basisChecksum !== basis.checksum)
        v.rule('مانده‌ها پس از پیش‌نمایش تغییر کرده‌اند؛ دوباره کنترل کنید.');
      const selectionHash = createHash('sha256')
        .update(JSON.stringify(canonical({ selections, gainId, lossId })))
        .digest('hex');
      const sourceKey = `REVALUE:${periodId}:${asOf}:${basis.checksum}:${selectionHash}`;
      const existing = await tx.accountingJournal.findUnique({
        where: { bookId_sourceKey: { bookId, sourceKey } },
        include: journalInclude,
      });
      if (existing) return existing;
      const pending = await tx.accountingJournal.count({
        where: {
          bookId,
          sourceKey: { startsWith: `REVALUE:${periodId}:${asOf}:` },
          status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'] },
        },
      });
      if (pending) v.rule('سند تسعیر قبلی این تاریخ هنوز نهایی نشده است.');
      const result = (await this.execute(
        tx,
        book,
        'journal-save',
        {
          periodId,
          typeId: template?.voucherTypeId ?? p.typeId,
          documentDate: asOf,
          description: v.text(p.reason, 2000),
          lines: rows,
        },
        undefined,
        actor,
        true,
        stateEvents,
      )) as { id: string };
      return tx.accountingJournal.update({
        where: { id: result.id },
        data: {
          sourceKey,
          attributes: {
            operation: 'REVALUATION',
            asOf,
            periodId,
            basisChecksum: basis.checksum,
            ...(template
              ? {
                  templateId: template.id,
                  templateVersion: String(template.version),
                  voucherTypeId: template.voucherTypeId ?? '',
                  gainAccountId: template.gainAccountId ?? '',
                  lossAccountId: template.lossAccountId ?? '',
                }
              : {}),
          },
        },
        include: journalInclude,
      });
    }
    if (action === 'create-batch') {
      const mappingId = v.uuid(p.mappingId)!,
        mapping = await tx.accountingConfiguration.findFirst({
          where: {
            id: mappingId,
            bookId,
            kind: 'account-mappings',
            active: true,
          },
        });
      if (!mapping) v.rule('نگاشت معتبر لازم است.');
      this.version(mapping.version, p.mappingVersion);
      const attrs = v.attributes(mapping.attributes),
        mappingRows = JSON.parse(String(attrs.rows)) as {
          accountId: string;
          targetCode: string;
        }[],
        map = new Map(mappingRows.map((r) => [r.accountId, r.targetCode]));
      const periodId = v.uuid(p.periodId)!,
        period = await tx.accountingPeriod.findFirst({
          where: { id: periodId, bookId },
        });
      if (!period) v.rule('دوره معتبر لازم است.');
      const journals = await tx.accountingJournal.findMany({
        where: { bookId, periodId, status: 'POSTED' },
        include: journalInclude,
        orderBy: { id: 'asc' },
        take: 501,
      });
      if (!journals.length || journals.length > 500)
        v.rule('بین ۱ و ۵۰۰ سند قطعی لازم است؛ دوره را محدود کنید.');
      if (
        journals.some((j) =>
          j.lines.some((l) => !l.accountId || !map.has(l.accountId)),
        )
      )
        v.rule('نگاشت تمام حساب‌های اسناد قطعی لازم است.');
      const payload = {
        version: 1,
        bookId,
        branchId: book.branchId,
        periodId,
        baseCurrency: book.baseCurrency,
        mapping: {
          id: mapping.id,
          version: mapping.version,
          effectiveFrom: attrs.effectiveFrom,
        },
        journals: journals.map((j) => ({
          id: j.id,
          number: j.number,
          date: j.documentDate,
          description: j.description,
          sourceKey: j.sourceKey,
          reversalOfId: j.reversalOfId,
          lines: j.lines.map((l) => ({
            accountCode: map.get(l.accountId!),
            ...lineDetails(l),
            debit: l.debit.toString(),
            credit: l.credit.toString(),
            currency: l.currency,
            foreignAmount: l.foreignAmount?.toString() ?? null,
            fxSnapshotId: l.fxSnapshotId,
            ...(l.reportingFxSnapshotId
              ? {
                  reportingFxSnapshotId: l.reportingFxSnapshotId,
                  reportingCurrency: l.reportingCurrency,
                  reportingRate: l.reportingRate?.toFixed(),
                  reportingAmount: l.reportingAmount?.toFixed(),
                }
              : {}),
            rate: l.rate?.toString() ?? null,
          })),
        })),
      };
      const payloadJson = JSON.stringify(payload);
      if (payloadJson.length > 1000000)
        v.rule('حجم بسته بیش از یک مگابایت است.');
      const checksum = createHash('sha256').update(payloadJson).digest('hex'),
        existing = await tx.accountingConfiguration.findFirst({
          where: {
            bookId,
            kind: 'posting-batches',
            attributes: { path: ['checksum'], equals: checksum },
          },
        });
      if (existing) return existing;
      return tx.accountingConfiguration.create({
        data: {
          bookId,
          kind: 'posting-batches',
          code: randomUUID(),
          title: `بسته دوره ${period.startDate}`,
          attributes: {
            checksum,
            payloadJson,
            state: 'VALIDATED',
            mappingId,
            mappingVersion: String(mapping.version),
            periodId,
          },
          active: true,
        },
      });
    }
    if (action === 'export-batch') {
      const id = v.uuid(p.id)!,
        batch = await tx.accountingConfiguration.findFirst({
          where: { id, bookId, kind: 'posting-batches' },
        });
      if (!batch) throw new NotFoundException();
      this.version(batch.version, expected);
      const attrs = batch.attributes as Record<string, string>,
        payloadJson = String(attrs.payloadJson),
        checksum = createHash('sha256').update(payloadJson).digest('hex');
      if (checksum !== attrs.checksum)
        v.rule('یکپارچگی بسته انتقال تأیید نشد.');
      await tx.accountingConfiguration.update({
        where: { id },
        data: {
          attributes: { ...attrs, state: 'EXPORTED' },
          version: { increment: 1 },
        },
      });
      return {
        filename: `accounting-${batch.code}.json`,
        content: JSON.stringify(
          { checksum, payload: JSON.parse(payloadJson) },
          null,
          2,
        ),
      };
    }
    if (action === 'number-journal-preview')
      return numberJournalPreview(tx, bookId, p);
    if (action === 'number-drafts') {
      const periodId = v.uuid(p.periodId)!;
      if (
        !(await tx.accountingPeriod.findFirst({
          where: { id: periodId, bookId, status: 'OPEN' },
        }))
      )
        v.rule('شماره‌گذاری فقط در دوره باز مجاز است.');
      const start = Number(p.startingNumber);
      if (!Number.isSafeInteger(start) || start < 1 || start > 2000000000)
        v.invalid('شماره شروع معتبر نیست.');
      const journals = await tx.accountingJournal.findMany({
        where: {
          bookId,
          periodId,
          status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'] },
        },
        orderBy: [{ documentDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: 501,
      });
      if (journals.length > 500) v.rule('در هر اجرا حداکثر ۵۰۰ سند مجاز است.');
      journals.sort(compareDocumentOrder);
      const ids = journals.map((j) => j.id);
      if (
        await tx.accountingJournal.count({
          where: {
            bookId,
            id: { notIn: ids },
            number: { gte: start, lt: start + journals.length },
          },
        })
      )
        v.rule('شماره‌های انتخاب‌شده قبلاً استفاده شده‌اند.');
      await tx.accountingJournal.updateMany({
        where: { id: { in: ids } },
        data: { number: null },
      });
      for (const [i, j] of journals.entries())
        await tx.accountingJournal.update({
          where: { id: j.id },
          data: { number: start + i, version: { increment: 1 } },
        });
      await tx.accountingBook.update({
        where: { id: bookId },
        data: {
          nextNumber: Math.max(book.nextNumber, start + journals.length),
        },
      });
      return {
        rows: journals.map((j, i) => ({
          id: j.id,
          oldNumber: j.number,
          newNumber: start + i,
        })),
      };
    }
    if (action === 'allocation-preview' || action === 'allocation-run') {
      const templateId = v.uuid(p.templateId)!,
        template = await tx.accountingConfiguration.findFirst({
          where: {
            id: templateId,
            bookId,
            kind: 'allocation-templates',
            active: true,
          },
        });
      if (!template) v.rule('الگوی تخصیص معتبر نیست.');
      this.version(template.version, p.templateVersion);
      const attrs = v.attributes(template.attributes),
        sourceAccountId = v.uuid(attrs.sourceAccountId)!,
        targets = allocationTargets(attrs.targets);
      const amount = v.decimal(p.amount)!;
      if (amount === '0') v.rule('مبلغ مثبت لازم است.');
      if (
        DecimalValue.parse(amount)
          .round(book.baseCurrency === 'IRR' ? 0 : 2, 'HALF_EVEN')
          .compare(DecimalValue.parse(amount)) !== 0
      )
        v.rule('مبلغ تخصیص با دقت ارز پایه سازگار نیست.');
      const targetRows = allocateAmount(
        amount,
        targets,
        book.baseCurrency,
      ).filter((r) => r.amount !== '0');
      const lines = [
        { accountId: sourceAccountId, debit: '0', credit: amount },
        ...targetRows.map((r) => ({
          accountId: r.accountId,
          debit: r.amount,
          credit: '0',
        })),
      ];
      if (action === 'allocation-preview')
        return { templateId, templateVersion: template.version, lines };
      const basis = v.text(p.basisReference, 100, true),
        sourceKey = `ALLOC:${templateId}:${template.version}:${basis}`;
      const existing = await tx.accountingJournal.findUnique({
        where: { bookId_sourceKey: { bookId, sourceKey } },
        include: journalInclude,
      });
      if (existing) return existing;
      const result = (await this.execute(
        tx,
        book,
        'journal-save',
        {
          periodId: p.periodId,
          typeId: p.typeId,
          documentDate: p.documentDate,
          description: template.title,
          lines,
        },
        undefined,
        actor,
        true,
        stateEvents,
      )) as { id: string };
      return tx.accountingJournal.update({
        where: { id: result.id },
        data: {
          sourceKey,
          attributes: {
            templateId,
            templateVersion: String(template.version),
            basisReference: basis,
          },
        },
        include: journalInclude,
      });
    }
    if (action === 'financial-rule-disable') {
      const rule = await tx.accountingConfiguration.findFirst({
        where: { id: v.uuid(p.id)!, bookId, kind: FINANCIAL_RULE_KIND },
      });
      if (!rule) throw new NotFoundException();
      this.version(rule.version, expected);
      return tx.accountingConfiguration.update({
        where: { id: rule.id },
        data: { active: false, version: { increment: 1 } },
      });
    }
    if (
      action === 'financial-rule-save' ||
      action === 'financial-event-journal'
    ) {
      const eventId = v.uuid(p.eventId)!;
      await tx.$queryRaw`SELECT id FROM finance_accounting_events WHERE id=${eventId}::uuid FOR UPDATE`;
      if (
        action === 'financial-event-journal' &&
        ((await tx.accountingPostingEffect.findUnique({
          where: { eventId },
        })) ||
          (await tx.accountingPostingReservation.findUnique({
            where: { eventId },
          })))
      )
        v.rule('این رویداد از مسیر ثبت روزانه پیگیری می‌شود.');
      const event = await tx.financeAccountingEvent.findFirst({
        where: { id: eventId, branchId: { in: actor.branchIds } },
      });
      if (!event) v.rule('رویداد مالی در این شعبه پیدا نشد.');
      if (companyKinds.includes(event.kind))
        await requireSourceBook(tx, event.id, bookId);
      else if (event.branchId !== book.branchId)
        v.rule('رویداد مالی در این شعبه پیدا نشد.');
      if (event.fiscalPeriodId) {
        const bound = await tx.accountingPeriod.findFirst({
          where: { id: event.fiscalPeriodId, bookId },
        });
        if (!bound) v.rule('رویداد مالی به سال یا دفتر دیگری اختصاص دارد.');
        if (action === 'financial-event-journal')
          this.fiscal?.assertPeriod(bookId, event.fiscalPeriodId);
      }
      if (action === 'financial-event-journal')
        this.fiscal?.assertDate(event.occurredAt);
      await validateSalesContractAccountingSource(tx, event);
      if (isReceiptAllocation(event.kind)) {
        if (action === 'financial-rule-save')
          v.rule('حساب تخصیص از سند دریافت اصلی حمل می‌شود و قاعده جدا ندارد.');
        return this.receiptAllocationJournal(
          tx,
          book,
          event,
          p,
          expected,
          actor,
          stateEvents,
        );
      }

      let mapping = p;
      if (p.ruleId) {
        const rule = await tx.accountingConfiguration.findFirst({
          where: {
            id: v.uuid(p.ruleId)!,
            bookId,
            kind: FINANCIAL_RULE_KIND,
            active: true,
          },
        });
        if (!rule || !ruleMatches(rule.attributes, event))
          v.rule('قاعده فعال و منطبق با رویداد پیدا نشد.');
        mapping = v.attributes(rule.attributes);
      }
      const rates =
        event.currency === book.baseCurrency
          ? []
          : await tx.accountingFxSnapshot.findMany({
              where: {
                bookId,
                ...(p.fxSnapshotId ? { id: v.uuid(p.fxSnapshotId)! } : {}),
                currency: event.currency,
                status: 'APPROVED',
                validFrom: { lte: event.occurredAt },
                validTo: { gte: event.occurredAt },
              },
            });
      if (event.currency !== book.baseCurrency && rates.length !== 1)
        v.rule(
          'برای زمان رویداد ارزی باید دقیقاً یک نرخ مستقل مصوب وجود داشته باشد.',
        );
      const fx = rates[0];
      const lines = financialEventLines(
        event,
        mapping,
        fx
          ? { id: fx.id, rate: fx.rate, baseCurrency: book.baseCurrency }
          : undefined,
      );
      await validateSalesContractAccounts(
        tx,
        event,
        bookId,
        lines[0]!.accountId,
        lines[1]!.accountId,
      );
      if (lines[0]!.accountId === lines[1]!.accountId)
        v.rule('حساب بدهکار و بستانکار باید متفاوت باشند.');
      if (action === 'financial-rule-save') {
        this.require(actor, 'finance.journal.create');
        const typeId = v.uuid(p.typeId)!;
        if (
          !(await tx.accountingConfiguration.findFirst({
            where: { id: typeId, bookId, kind: 'voucher-types', active: true },
          }))
        )
          v.rule('نوع سند فعال انتخاب کنید.');
        for (const line of lines) {
          const account = await tx.accountingAccount.findFirst({
            where: {
              id: line.accountId,
              bookId,
              active: true,
              level: 'SUBSIDIARY',
            },
          });
          if (!account) v.rule('حساب معین فعال همین دفتر انتخاب کنید.');
          const attrs = v.attributes(account.attributes);
          if (event.currency !== book.baseCurrency && !attrs.multiCurrency)
            v.rule('برای رویداد ارزی حساب با ویژگی ارزی انتخاب کنید.');
          for (const level of accountingDetailLevels) {
            const id = line[`detail${level}Id`];
            if (attrs[`detail${level}Required`] && !id)
              v.rule('تفصیلی الزامی قاعده باید انتخاب شود.');
            if (id) await validateSetupDetail(tx, bookId, account, id, level);
          }
        }
        // Rules are versioned records; replacing a match retires the old version.
        const old = await tx.accountingConfiguration.findMany({
          where: { bookId, kind: FINANCIAL_RULE_KIND, active: true },
        });
        for (const rule of old) {
          const a = v.attributes(rule.attributes);
          if (
            a.kind === event.kind &&
            a.currency === event.currency &&
            a.partyId === (event.partyId ?? '') &&
            a.settlementAccountId === (event.settlementAccountId ?? '')
          )
            await tx.accountingConfiguration.update({
              where: { id: rule.id },
              data: { active: false, version: { increment: 1 } },
            });
        }
        const attributes: Record<string, string> = {
          kind: event.kind,
          currency: event.currency,
          partyId: event.partyId ?? '',
          settlementAccountId: event.settlementAccountId ?? '',
          typeId,
          creatorId: actor.userId,
          effectiveFrom: new Date().toISOString(),
        };
        for (const side of ['debit', 'credit'])
          for (const field of [
            'AccountId',
            ...accountingDetailLevels.map((level) => `Detail${level}Id`),
          ])
            attributes[side + field] = String(mapping[side + field] ?? '');
        return tx.accountingConfiguration.create({
          data: {
            bookId,
            kind: FINANCIAL_RULE_KIND,
            code: randomUUID(),
            title: v.text(p.title, 160) || 'قاعده ثبت رویداد مالی',
            attributes,
          },
        });
      }
      if (event.journalId) {
        const linked = await tx.accountingJournal.findUniqueOrThrow({
          where: { id: event.journalId },
          include: journalInclude,
        });
        if (linked.bookId !== bookId)
          v.rule('رویداد قبلاً در دفتر دیگری سند دارد.');
        if (p.rebuild !== true) return linked;
        this.version(linked.version, expected);
        if (linked.status !== 'DRAFT')
          v.rule('فقط پیش‌نویس نهایی‌نشده از مبدأ بازسازی می‌شود.');
      }
      const previous = await tx.accountingJournal.findMany({
        where: {
          sourceKey: event.sourceKey,
          book: { branchId: book.branchId },
        },
        include: journalInclude,
      });
      if (previous.length > 1 || (previous[0] && previous[0].bookId !== bookId))
        v.rule(
          'برای این رویداد سند قبلی در دفتر دیگری وجود دارد؛ تطبیق لازم است.',
        );
      let journal = previous[0];
      if (!journal || p.rebuild === true) {
        if (journal && journal.status !== 'DRAFT')
          v.rule('سند تأییدشده یا نهایی از مبدأ بازنویسی نمی‌شود.');
        if (journal) this.version(journal.version, expected);
        const sourceDate = financialDate(event.occurredAt);
        const documentDate =
          v.date(p.documentDate, true) ?? journal?.documentDate ?? sourceDate;
        const oldReason =
          journal?.documentDate === documentDate
            ? String(v.attributes(journal.attributes).latePostingReason ?? '')
            : '';
        const latePostingReason =
          documentDate === sourceDate
            ? ''
            : v.text(p.latePostingReason, 500) || oldReason;
        if (
          (event.kind === 'CUSTOMER_RECEIPT' ||
            event.kind.endsWith('_PAYMENT')) &&
          documentDate < sourceDate
        )
          v.rule('ثبت دریافت و پرداخت پیش از تاریخ واقعی وجه مجاز نیست.');
        if (documentDate !== sourceDate && latePostingReason.length < 10)
          v.rule(
            'برای ثبت در تاریخی متفاوت از عملیات، علت حداقل ده‌حرفی ثبت کنید؛ تأیید مستقل سند لازم است.',
          );
        let periodId = p.periodId ? v.uuid(p.periodId)! : undefined;
        if (companyKinds.includes(event.kind)) {
          // A worker has no user-selected year. Unbound sources can only
          // resume automatically after their own default becomes valid.
          let bound = event.fiscalPeriodId;
          if (!bound && actor.sessionId === 'system:financial-event-draft') {
            const route = await defaultBookPeriod(tx, bookId, event.occurredAt);
            if (route.lastError) v.rule(route.lastError);
            bound = route.fiscalPeriodId;
          }
          if (bound && periodId && periodId !== bound)
            v.rule('رویداد مالی به سال یا دفتر دیگری اختصاص دارد.');
          periodId = bound ?? periodId;
        }
        const periods = await tx.accountingPeriod.findMany({
          where: {
            bookId,
            status: 'OPEN',
            startDate: { lte: documentDate },
            endDate: { gte: documentDate },
            ...(periodId ? { id: periodId } : {}),
          },
        });
        if (periods.length !== 1)
          v.rule('برای تاریخ ثبت حسابداری باید دقیقاً یک دوره باز انتخاب شود.');
        const created = (await this.execute(
          tx,
          book,
          'journal-save',
          {
            ...(journal ? { id: journal.id } : {}),
            periodId: periods[0]!.id,
            typeId: mapping.typeId,
            documentDate,
            description:
              journal?.description ??
              accountingFinancialEventLabels[event.kind] ??
              'عملیات مالی',
            reference:
              journal?.reference ??
              (event.kind === SALES_CONTRACT_EVENT
                ? event.trackingNumber
                : event.reference),
            sourceKey: event.sourceKey,
            attributes: {
              ...resetApprovalAttributes(journal?.attributes ?? {}),
              financialEventId: event.id,
              sourceOccurredAt: event.occurredAt.toISOString(),
              latePostingReason,
              source: event.source,
              recordId: event.recordId,
              sourceRequestId: event.requestId,
              sourceAmount: event.amount.toString(),
              sourceCurrency: event.currency,
              ruleId: String(p.ruleId ?? ''),
            },
            lines,
          },
          journal?.version,
          actor,
          true,
          stateEvents,
          Boolean(journal && p.rebuild === true),
        )) as { id: string };
        journal = await tx.accountingJournal.findUniqueOrThrow({
          where: { id: created.id },
          include: journalInclude,
        });
        await this.validatePosting(tx, book, journal);
      }
      await tx.financeAccountingEvent.update({
        where: { id: event.id },
        data: {
          journalId: journal.id,
          lastError: null,
          attemptedAt: new Date(),
        },
      });
      return journal;
    }
    if (action === 'source-journal') {
      if (!this.finance) v.rule('منبع عمومی مالی در دسترس نیست.');
      const source = v.text(p.source, 20, true),
        recordId = v.uuid(p.recordId)!;
      if (
        !['SALES', 'TICKET', 'RESERVATIONS', 'INVOICE', 'OPERATIONAL'].includes(
          source,
        )
      )
        v.invalid('منبع مالی معتبر نیست.');
      const captured = await tx.financeAccountingEvent.findFirst({
        where: { sourceKey: `${source}:${recordId}`, branchId: book.branchId },
      });
      if (captured)
        return this.execute(
          tx,
          book,
          'financial-event-journal',
          { ...p, eventId: captured.id },
          undefined,
          actor,
          true,
          stateEvents,
        );
      const history = await this.finance.history(
        { source: source as 'SALES', recordId },
        { ...actor, branchIds: [book.branchId] },
      );
      const item = history.items.find(
        (i) => i.id === recordId && i.source === source,
      );
      if (!item) v.rule('عملیات قطعی مالی در این شعبه پیدا نشد.');
      const sourceKey = `${source}:${recordId}`;
      const existing = await tx.accountingJournal.findUnique({
        where: { bookId_sourceKey: { bookId, sourceKey } },
        include: journalInclude,
      });
      if (existing) return existing;
      if (item.currencyCode !== book.baseCurrency)
        v.rule('منبع ارزی به نگاشت نرخ مصوب نیاز دارد.');
      const amount = item.amount;
      const result = (await this.execute(
        tx,
        book,
        'journal-save',
        {
          periodId: p.periodId,
          typeId: p.typeId,
          documentDate: p.documentDate,
          description: `${item.title} · ${item.reference ?? ''}`,
          reference: item.reference,
          lines: [
            { accountId: p.debitAccountId, debit: amount, credit: '0' },
            { accountId: p.creditAccountId, debit: '0', credit: amount },
          ],
        },
        undefined,
        actor,
        true,
        stateEvents,
      )) as { id: string };
      return tx.accountingJournal.update({
        where: { id: result.id },
        data: {
          sourceKey,
          attributes: {
            source,
            recordId,
            sourceRequestId: item.requestId,
            sourceAmount: item.amount,
            sourceCurrency: item.currencyCode,
          },
        },
        include: journalInclude,
      });
    }
    if (action === 'save-fx') {
      const currency = v.text(p.currency, 3, true);
      let rate =
        p.referenceRateId && p.useReferenceRate === true
          ? null
          : v.decimalAtScale(p.rate, 18);
      if (
        !/^[A-Z]{3}$/.test(currency) ||
        currency === book.baseCurrency ||
        (rate !== null && !new Prisma.Decimal(rate).gt(0))
      )
        v.invalid('ارز و نرخ مثبت معتبر انتخاب کنید.');
      const validFrom = v.text(p.validFrom, 30, true),
        validTo = v.text(p.validTo, 30, true);
      if (
        !/^\d{4}-\d{2}-\d{2}T/.test(validFrom) ||
        !validFrom.endsWith('Z') ||
        !validTo.endsWith('Z') ||
        !Number.isFinite(Date.parse(validFrom)) ||
        !Number.isFinite(Date.parse(validTo)) ||
        Date.parse(validFrom) >= Date.parse(validTo)
      )
        v.invalid('بازه اعتبار نرخ باید زمان UTC معتبر باشد.');
      const referenceRateId = v.uuid(p.referenceRateId, true);
      let currencyPolicy:
        | {
            baseDigits: number;
            foreignDigits: number;
            rounding: string;
            foreignRounding: string;
          }
        | undefined;
      if (referenceRateId) {
        if (!this.master) v.rule('سرویس اطلاعات پایه ارز در دسترس نیست.');
        const { data: reference } = await this.master.detail(
          'exchange-rates',
          referenceRateId,
        );
        const attrs = reference.attributes;
        const direct =
          attrs.fromCurrencyCode === currency &&
          attrs.toCurrencyCode === book.baseCurrency;
        const inverse =
          attrs.allowInverse === true &&
          attrs.toCurrencyCode === currency &&
          attrs.fromCurrencyCode === book.baseCurrency;
        if (
          reference.status !== 'active' ||
          attrs.status !== 'APPROVED' ||
          attrs.rateType !== 'REFERENCE' ||
          (!direct && !inverse)
        )
          v.rule('نرخ مرجع مصوب و منطبق با ارز دفتر لازم است.');
        if (
          Date.parse(validFrom) < Date.parse(String(attrs.validFrom)) ||
          (attrs.validTo &&
            Date.parse(validTo) > Date.parse(String(attrs.validTo)))
        )
          v.rule('بازه نرخ دفتر باید در محدوده اعتبار مرجع باشد.');
        const [foreign, base] = await Promise.all(
          [
            direct ? attrs.fromCurrencyId : attrs.toCurrencyId,
            direct ? attrs.toCurrencyId : attrs.fromCurrencyId,
          ].map((id) => this.master!.detail('currencies', String(id))),
        );
        if (
          !base ||
          !foreign ||
          base.data.status !== 'active' ||
          foreign.data.status !== 'active'
        )
          v.rule('ارز فعال مبدأ و ارز فعال مبنا لازم‌اند.');
        currencyPolicy = {
          baseDigits:
            book.baseCurrency === 'IRR'
              ? 0
              : Number(base.data.attributes.decimalDigits),
          foreignDigits: Number(foreign.data.attributes.decimalDigits),
          foreignRounding: String(
            foreign.data.attributes.roundingMethod ?? 'AUTO',
          ),
          rounding: String(base.data.attributes.roundingMethod ?? 'AUTO'),
        };
        const sourceValue = new Prisma.Decimal(String(attrs.rate));
        const suggested = direct
          ? sourceValue
          : new Prisma.Decimal(1).div(sourceValue).toDecimalPlaces(18);
        rate ??= suggested.toFixed();
        if (!suggested.eq(rate) && !v.text(p.overrideReason, 160))
          v.rule('علت تفاوت نرخ دفتر با نرخ مرجع را وارد کنید.');
      }
      if (!rate || !new Prisma.Decimal(rate).gt(0))
        v.rule('نرخ مثبت لازم است.');
      return tx.accountingFxSnapshot.create({
        data: {
          bookId,
          currency,
          rate,
          source: v.text(p.overrideReason || p.source, 160, true),
          validFrom: new Date(validFrom),
          validTo: new Date(validTo),
          referenceRateId,
          ...(currencyPolicy ? { currencyPolicy } : {}),
          makerId: actor.userId,
        },
      });
    }
    if (action === 'approve-fx') {
      const id = v.uuid(p.id)!;
      const rate = await tx.accountingFxSnapshot.findFirst({
        where: { id, bookId },
      });
      if (!rate) throw new NotFoundException();
      this.version(rate.version, expected);
      if (rate.status !== 'DRAFT' || rate.makerId === actor.userId)
        v.rule('نرخ باید با تأیید مستقل قطعی شود.');
      return tx.accountingFxSnapshot.update({
        where: { id },
        data: {
          status: 'APPROVED',
          approverId: actor.userId,
          version: { increment: 1 },
        },
      });
    }
    if (action === 'save-book') {
      this.version(book.version, expected);
      const company = (await this.ledgerCompanies?.current(actor, true))
        ?.company;
      if (company && p.legalEntityId !== company.id)
        throw new ConflictException(
          'شرکت فعال تغییر کرده است؛ فرم را دوباره باز کنید.',
        );
      if (company) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${company.id}, 0))`;
        const other = await tx.accountingBook.findUnique({
          where: { legalEntityId: company.id },
        });
        if (other && other.id !== bookId)
          throw new ConflictException('این شرکت دفتر کل دیگری دارد.');
      }
      return tx.accountingBook.update({
        where: { id: bookId },
        data: {
          title: company?.title ?? v.text(p.title, 160, true),
          ...(company ? { legalEntityId: company.id } : {}),
          ...(p.code !== undefined ? { code: v.text(p.code, 20, true) } : {}),
          ...(p.titleEn !== undefined
            ? { titleEn: v.text(p.titleEn, 160) || null }
            : {}),
          ...(p.description !== undefined
            ? { description: v.text(p.description, 2000) || null }
            : {}),
          ...(p.notes !== undefined
            ? { notes: v.text(p.notes, 2000) || null }
            : {}),
          active: p.active === true,
          allowsPosting: p.allowsPosting === true,
          isMain: p.isMain === true,
          version: { increment: 1 },
        },
      });
    }
    if (action === 'setup-finance-coding-types')
      return setupFinanceCodingTypes(tx, bookId);
    if (action === 'save-detail-owner')
      return saveDetailOwner(tx, book, p, expected, actor.userId);
    if (action === 'save-treasury-instrument')
      return saveTreasuryInstrument(tx, book, p, expected, actor.userId);
    if (action === 'save-configuration') {
      const kind = v.text(p.kind, 40, true);
      if (!kinds.includes(kind)) v.invalid('نوع اطلاعات پایه معتبر نیست.');
      const id = v.uuid(p.id, true) ?? randomUUID(),
        existing = await tx.accountingConfiguration.findFirst({
          where: { id, bookId },
        });
      if (existing) {
        this.version(existing.version, expected);
        if (existing.kind !== kind) v.invalid('نوع رکورد قابل تغییر نیست.');
      }
      const requestedCode = v.text(p.code, 40);
      if (
        kind === 'detail-types' &&
        requestedCode !== existing?.code &&
        /^QA[0-9]+$/i.test(requestedCode)
      )
        v.rule('این کد برای آزمون خودکار رزرو شده است.');
      const financeProfile = financeCodingProfile(existing?.code);
      if (
        (financeCodingProfile(requestedCode) &&
          requestedCode !== existing?.code) ||
        (financeProfile &&
          ((requestedCode && requestedCode !== financeProfile.typeCode) ||
            p.active === false))
      )
        v.rule('قواعد نوع تفصیلی سیستمی ثابت است.');
      let attributes = v.attributes(p.attributes);
      if (isGeneralBaseKind(kind)) {
        for (const field of generalBaseFields[
          kind
        ] as readonly GeneralBaseField[]) {
          if (field.when && field.when !== attributes.featureType) {
            delete attributes[field.key];
            continue;
          }
          if (
            field.choices &&
            (!field.when || attributes[field.key]) &&
            !field.choices.includes(String(attributes[field.key]))
          )
            v.invalid('گزینه انتخاب‌شده برای ' + field.label + ' معتبر نیست.');
        }
        if (['cost-centers', 'projects', 'funds'].includes(kind))
          v.text(p.code, 40, true);
        if (
          kind === 'funds' &&
          !(await tx.accountingConfiguration.findFirst({
            where: {
              bookId,
              kind: 'fund-types',
              active: true,
              id: v.uuid(attributes.fundTypeId)!,
            },
          }))
        )
          v.rule('نوع منبع فعال همین دفتر را انتخاب کنید.');
        if (
          kind === 'fund-types' &&
          p.active === false &&
          (await tx.accountingConfiguration.count({
            where: {
              bookId,
              kind: 'funds',
              active: true,
              attributes: { path: ['fundTypeId'], equals: id },
            },
          }))
        )
          v.rule('نوع منبع در یک منبع فعال استفاده شده است.');
        if (kind === 'features' && attributes.featureType === 'عددی') {
          const bound = (raw: unknown) => {
            if (!raw) return null;
            const value = String(raw).trim();
            return new Prisma.Decimal(
              (value.startsWith('-') ? '-' : '') +
                v.decimal(value.replace(/^-/, '')),
            );
          };
          const min = bound(attributes.minimum),
            max = bound(attributes.maximum);
          if (min && max && new Prisma.Decimal(min).gt(max))
            v.rule('حداقل ویژگی از حداکثر بیشتر است.');
          if (
            attributes.precision &&
            !/^([0-9]|1[0-8])$/.test(String(attributes.precision))
          )
            v.rule('دقت عددی نامعتبر است.');
        }
        if (
          kind === 'features' &&
          attributes.featureType === 'متنی' &&
          attributes.length &&
          !/^[1-9][0-9]{0,5}$/.test(String(attributes.length))
        )
          v.rule('طول متن باید عدد صحیح مثبت باشد.');
        if (kind === 'groupings') {
          const seen = new Set([id]);
          let ancestor = v.uuid(attributes.parentId, true);
          while (ancestor) {
            if (seen.has(ancestor))
              v.rule('گروه نمی‌تواند زیرمجموعه خودش باشد.');
            seen.add(ancestor);
            const parent = await tx.accountingConfiguration.findFirst({
              where: { id: ancestor, bookId, kind, active: true },
            });
            if (!parent) v.rule('گروه بالادست فعال در همین دفتر لازم است.');
            const parentFields = v.attributes(parent.attributes);
            if (parentFields.entity !== attributes.entity)
              v.rule('موجودیت گروه بالادست متفاوت است.');
            ancestor = v.uuid(parentFields.parentId, true);
          }
          if (
            existing &&
            (p.active === false ||
              v.attributes(existing.attributes).entity !== attributes.entity) &&
            (await tx.accountingConfiguration.count({
              where: {
                bookId,
                kind,
                active: true,
                attributes: { path: ['parentId'], equals: id },
              },
            }))
          )
            v.rule('ابتدا زیرگروه‌های فعال را منتقل کنید.');
          const members = attributes.members;
          if (!Array.isArray(members)) v.invalid('اعضای گروه معتبر نیستند.');
          const ids = [
            ...new Set((members as string[]).map((member) => v.uuid(member)!)),
          ];
          const where = { bookId, id: { in: ids } };
          const count =
            attributes.entity === 'حساب معین'
              ? await tx.accountingAccount.count({
                  where: { ...where, level: 'SUBSIDIARY' },
                })
              : attributes.entity === 'حساب تفصیلی'
                ? await tx.accountingDetail.count({ where })
                : await tx.accountingConfiguration.count({
                    where: {
                      ...where,
                      kind:
                        attributes.entity === 'پروژه'
                          ? 'projects'
                          : 'cost-centers',
                    },
                  });
          if (count !== ids.length)
            v.rule(
              'اعضای گروه باید به موجودیت و دفتر انتخابی تعلق داشته باشند.',
            );
          attributes.members = ids;
        }
      }
      if (financeProfile)
        assertFinanceCodingTypeUnchanged(financeProfile, attributes);
      if (treasuryConfigKinds.includes(kind))
        attributes = treasuryConfigAttributes(kind, p.code, attributes);
      if (kind === 'accounting-list-filters')
        attributes = listFilterAttributes(attributes);
      if (kind === 'coding-standards') {
        attributes = codingStandardAttributes(
          attributes,
          existing ? v.attributes(existing.attributes) : undefined,
        );
        attributes.notes = JSON.stringify(
          setupNotes(
            attributes.notes,
            existing ? v.attributes(existing.attributes).notes : undefined,
            actorName,
          ),
        );
        v.attributes(attributes);
      }
      if (kind === 'detail-types' && attributes.notes !== undefined)
        attributes.notes = JSON.stringify(
          setupNotes(
            attributes.notes,
            existing ? v.attributes(existing.attributes).notes : undefined,
            actorName,
          ),
        );
      if (kind === 'approval-policies') {
        if (
          attributes.allowSelfApproval === true &&
          !actor.permissions.includes('finance.journal.approve')
        )
          throw new ForbiddenException();
        if (
          attributes.currency !== book.baseCurrency ||
          attributes.permission !== 'finance.journal.approve'
        )
          v.rule('ارز و مجوز قاعده تأیید معتبر نیست.');
        const min = v.decimal(attributes.minAmount)!;
        const max = v.decimal(attributes.maxAmount, true);
        if (max && DecimalValue.parse(max).compare(DecimalValue.parse(min)) < 0)
          v.rule('حد بالای تأیید باید بزرگ‌تر از حد پایین باشد.');
      }

      if (
        kind === 'fiscal-years' &&
        existing &&
        p.active === false &&
        (await tx.accountingPeriod.count({
          where: { bookId, fiscalYearId: existing.id, isDefault: true },
        }))
      )
        v.rule('ابتدا سال مالی پیش‌فرض شرکت را تغییر دهید.');
      if (kind === 'fiscal-years')
        attributes = fiscalYearAttributes(
          attributes,
          existing ? v.attributes(existing.attributes) : undefined,
          actorName,
        );
      if (kind === 'detail-types') {
        if (
          existing &&
          v.attributes(existing.attributes).isSystem === true &&
          (p.title !== existing.title ||
            (v.text(p.titleEn, 160) || null) !== existing.titleEn ||
            (v.text(p.description, 2000) || null) !== existing.description ||
            attributes.isSystem !== true)
        )
          v.rule('عنوان و مشخصات پایه نوع تفصیلی سیستم قابل تغییر نیست.');
        const length = detailWidth(attributes.classificationNumberLength);
        if (!length)
          v.invalid('طول شماره طبقه‌بندی باید عددی صحیح بین ۱ و ۲۰ باشد.');
        attributes.classificationNumberLength = String(length);
        const first = detailDigits(v.text(attributes.defaultFirstCode, 20));
        if (first && !paddedDetailCode(first, length))
          v.invalid('اولین کد پیش‌فرض با طول کد سازگار نیست.');
        if (attributes.defaultFirstCode !== undefined)
          attributes.defaultFirstCode = first;
        const title = v.text(p.title, 160, true);
        if (
          title !== existing?.title &&
          financeCodingProfiles.some(
            (profile) => detailTypeKey(profile.title) === detailTypeKey(title),
          )
        )
          v.rule('برای این عنوان از تعریف نوع‌های تفصیلی سیستمی استفاده کنید.');
        const siblings = await tx.accountingConfiguration.findMany({
          where: { bookId, kind, id: { not: id } },
          select: { title: true },
        });
        if (
          siblings.some(
            (row) => detailTypeKey(row.title) === detailTypeKey(title),
          )
        )
          v.rule('عنوان نوع تفصیلی تکراری است.');
        if (
          ['شخص', 'شرکت'].includes(existing?.title ?? '') &&
          p.active === false
        )
          v.rule('نوع تفصیلی پیش‌فرض باید فعال بماند.');
        const parentTypeId = v.uuid(attributes.parentTypeId, true);
        if (attributes.enforceParent === true && !parentTypeId)
          v.rule('نوع تفصیلی پدر لازم است.');
        if (parentTypeId)
          await assertOperationalTypes(tx, bookId, [parentTypeId]);
        let cursor = parentTypeId;
        const seen = new Set([id]);
        while (cursor) {
          if (seen.has(cursor) || seen.size > 20)
            v.rule('رابطه نوع تفصیلی چرخه یا عمق بیش از حد دارد.');
          seen.add(cursor);
          const parent = await tx.accountingConfiguration.findFirst({
            where: { id: cursor, bookId, kind: 'detail-types', active: true },
          });
          if (!parent) v.rule('نوع تفصیلی پدر معتبر نیست.');
          cursor = v.uuid(v.attributes(parent.attributes).parentTypeId, true);
        }
        if (
          existing &&
          (await tx.accountingDetail.count({ where: { typeId: id } })) &&
          detailTypeRules(attributes) !==
            detailTypeRules(v.attributes(existing.attributes))
        )
          v.rule('قواعد نوع تفصیلی استفاده‌شده قابل تغییر نیست.');
      }
      if (kind === 'tax-settings') {
        v.text(attributes.sellerProfileRef, 160, true);
        v.text(attributes.connectorRef, 160, true);
        v.text(attributes.schemaVersion, 80, true);
        if (
          !['SANDBOX', 'PRODUCTION'].includes(String(attributes.environment)) ||
          p.active !== false
        )
          v.rule('درخواست اتصال مالیاتی تا اعتبارسنجی غیرفعال می‌ماند.');
      }
      if (kind === 'tax-invoices' || kind === 'tax-returns')
        v.rule(
          'قرارداد معتبر مقصد برای تولید صورتحساب یا گزارش مالیاتی لازم است.',
        );
      if (kind === 'account-mappings') {
        v.date(attributes.effectiveFrom);
        v.text(attributes.reason, 2000);
        let raw: unknown;
        try {
          raw = JSON.parse(String(attributes.rows));
        } catch {
          v.invalid('ردیف‌های نگاشت معتبر نیست.');
        }
        if (!Array.isArray(raw) || raw.length < 1 || raw.length > 500)
          v.invalid('ردیف‌های نگاشت لازم‌اند.');
        const ids = raw.map((row) => {
          const r = v.object(row);
          v.text(r.targetCode, 40, true);
          return v.uuid(r.accountId)!;
        });
        if (
          new Set(ids).size !== ids.length ||
          (await tx.accountingAccount.count({
            where: { id: { in: ids }, bookId, level: 'SUBSIDIARY' },
          })) !== ids.length
        )
          v.rule('حساب‌های نگاشت معتبر و غیرتکراری انتخاب کنید.');
        if (existing)
          v.rule('نگاشت منتشرشده با نسخه جدید و کد جدید ثبت می‌شود.');
      }
      if (kind === 'allocation-templates') {
        const sourceAccountId = v.uuid(attributes.sourceAccountId)!,
          targets = allocationTargets(attributes.targets);
        const ids = [sourceAccountId, ...targets.map((t) => t.accountId)];
        if (
          new Set(ids).size !== ids.length ||
          (await tx.accountingAccount.count({
            where: {
              id: { in: ids },
              bookId,
              active: true,
              level: 'SUBSIDIARY',
            },
          })) !== ids.length
        )
          v.rule('حساب‌های مبدأ و مقصد فعال، معین و متفاوت لازم‌اند.');
      }

      // Tax credentials/acknowledgements are never persisted through a generic form.
      if (
        kind.startsWith('tax-') &&
        Object.keys(attributes).some((k) =>
          /secret|password|token|key|ack|status/i.test(k),
        )
      )
        v.invalid('اطلاعات محرمانه و پاسخ سامانه در این فرم ثبت نمی‌شود.');
      const data = {
        bookId,
        kind,
        code:
          requestedCode ||
          existing?.code ||
          `${kind === 'fiscal-years' ? 'FY' : kind === 'voucher-types' ? 'VT' : kind === 'detail-types' ? 'DT' : 'CFG'}-${id.slice(0, 8).toUpperCase()}`,
        title: v.text(p.title, 160, true),
        titleEn: v.text(p.titleEn, 160) || null,
        description: v.text(p.description, 2000) || null,
        attributes: json(attributes),
        active: p.active !== false,
      };
      const saved = existing
        ? tx.accountingConfiguration.update({
            where: { id },
            data: { ...data, version: { increment: 1 } },
          })
        : tx.accountingConfiguration.create({ data: { id, ...data } });
      const configuration = await saved;
      if (kind === 'coding-standards') {
        await syncStandardEntities(tx, configuration);
        if (p.copySourceId !== undefined) {
          if (existing) v.rule('کپی فقط در استاندارد جدید مجاز است.');
          await copyStandardCodes(
            tx,
            configuration,
            p.copySourceId,
            p.copySourceVersion,
          );
        }
      }
      return configuration;
    }
    if (action === 'set-default-period') {
      this.version(book.version, expected);
      const id = v.uuid(p.id)!;
      if (typeof p.isDefault !== 'boolean')
        v.invalid('وضعیت پیش‌فرض سال مالی معتبر نیست.');
      const period = await tx.accountingPeriod.findFirst({
        where: {
          id,
          bookId,
          fiscalYear: { kind: 'fiscal-years', active: true },
        },
      });
      if (!period)
        v.rule(
          'سال مالی باید ابتدا با تاریخ شروع و پایان به دفتر شرکت تخصیص داده شود.',
        );
      if (p.isDefault && (await legacyFixtures(tx, bookId)).periods.has(id))
        v.rule('دوره آزمایشی نمی‌تواند پیش‌فرض دفتر باشد.');
      if (!p.isDefault && !period.isDefault)
        v.rule('این سال مالی پیش‌فرض شرکت نیست.');
      await tx.accountingPeriod.updateMany({
        where: { bookId, isDefault: true },
        data: { isDefault: false, version: { increment: 1 } },
      });
      if (p.isDefault)
        await tx.accountingPeriod.update({
          where: { id },
          data: { isDefault: true, version: { increment: 1 } },
        });
      await tx.accountingBook.update({
        where: { id: bookId },
        data: { version: { increment: 1 } },
      });
      return tx.accountingPeriod.findUniqueOrThrow({ where: { id } });
    }
    if (action === 'delete-period') {
      const id = v.uuid(p.id)!;
      const allocation = await tx.accountingPeriod.findFirst({
        where: { id, bookId },
      });
      if (!allocation) throw new NotFoundException();
      this.version(allocation.version, expected);
      const used =
        allocation.status !== 'OPEN' ||
        (await this.allocationHasReferences(tx, bookId, id));
      if (used)
        v.rule('فقط تخصیص سال مالی باز و بدون سابقه مالی قابل حذف است.');
      try {
        const removed = await tx.accountingPeriod.deleteMany({
          where: { id, bookId, version: allocation.version, status: 'OPEN' },
        });
        if (removed.count !== 1)
          throw new ConflictException(
            'اطلاعات هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید.',
          );
      } catch (cause) {
        if (
          cause &&
          typeof cause === 'object' &&
          'code' in cause &&
          cause.code === 'P2003'
        )
          v.rule('تخصیص سال مالی در سوابق استفاده شده و قابل حذف نیست.');
        throw cause;
      }
      // The year definition and the command's immutable audit snapshot remain.
      if (allocation.isDefault)
        await tx.accountingBook.update({
          where: { id: bookId },
          data: { version: { increment: 1 } },
        });
      return { ...allocation, deleted: true };
    }
    if (action === 'save-period') {
      const id = v.uuid(p.id, true) ?? randomUUID();
      let fiscalYearId = v.uuid(p.fiscalYearId || undefined, true);
      if (!fiscalYearId) {
        const code = detailDigits(v.text(p.fiscalYearCode, 4, true));
        const hasTitle = p.fiscalYearTitle !== undefined;
        const title = hasTitle ? v.text(p.fiscalYearTitle, 160, true) : code;
        if (!/^[1-9][0-9]{0,3}$/.test(code))
          v.invalid('سال باید عددی بین ۱ تا ۹۹۹۹ باشد.');
        const existingYear = await tx.accountingConfiguration.findFirst({
          where: { bookId, kind: 'fiscal-years', code },
        });
        if (
          existingYear &&
          (!existingYear.active || (hasTitle && existingYear.title !== title))
        )
          v.rule('این سال با مشخصات دیگری ثبت شده است.');
        if (!existingYear && p.createFiscalYear !== true)
          v.rule(
            'این سال مالی تعریف نشده است. ابتدا ایجاد سال جدید را تأیید کنید.',
          );
        const createdYear =
          existingYear ??
          (await tx.accountingConfiguration.create({
            data: { bookId, kind: 'fiscal-years', code, title, attributes: {} },
          }));
        fiscalYearId = createdYear.id;
      }
      const year = await tx.accountingConfiguration.findFirst({
        where: { id: fiscalYearId, bookId, kind: 'fiscal-years', active: true },
      });
      if (!year) v.rule('دوره مالی معتبر انتخاب کنید.');
      const startDate = v.date(p.startDate)!,
        endDate = v.date(p.endDate)!;
      if (startDate > endDate) v.rule('تاریخ پایان باید بعد از شروع باشد.');
      const existing = await tx.accountingPeriod.findFirst({
        where: { id, bookId },
      });
      if (!existing && expected !== undefined) throw new NotFoundException();
      if (existing) {
        this.version(existing.version, expected);
        if ((await legacyFixtures(tx, bookId)).periods.has(id))
          v.rule('تغییر تخصیص دوره آزمایشی مجاز نیست.');
        if (
          existing.status !== 'OPEN' ||
          (await this.allocationHasReferences(tx, bookId, id))
        )
          v.rule('دوره استفاده‌شده قابل تغییر نیست.');
      }
      if (
        await tx.accountingPeriod.count({
          where: { bookId, fiscalYearId, id: { not: id } },
        })
      )
        v.rule('این سال مالی قبلاً به دفتر تخصیص یافته است.');
      if (
        await tx.accountingPeriod.count({
          where: {
            bookId,
            id: { not: id },
            startDate: { lte: endDate },
            endDate: { gte: startDate },
          },
        })
      )
        v.rule('بازه دوره با دوره دیگری هم‌پوشانی دارد.');
      const data = { bookId, fiscalYearId, startDate, endDate };
      return existing
        ? tx.accountingPeriod.update({
            where: { id },
            data: { ...data, version: { increment: 1 } },
          })
        : tx.accountingPeriod.create({ data: { id, ...data } });
    }
    if (action === 'save-account') {
      const id = v.uuid(p.id, true) ?? randomUUID(),
        parentId = v.uuid(p.parentId, true),
        code = v.text(p.code, 20, true),
        level = v.text(p.level, 16, true),
        nature = v.text(p.nature, 8, true);
      if (
        !/^\d{1,20}$/.test(code) ||
        !['GROUP', 'GENERAL', 'SUBSIDIARY'].includes(level) ||
        !['DEBIT', 'CREDIT', 'ANY'].includes(nature)
      )
        v.invalid('کد، سطح یا ماهیت حساب معتبر نیست.');
      const existing = await tx.accountingAccount.findFirst({
        where: { id, bookId },
      });
      const parent = parentId
        ? await tx.accountingAccount.findFirst({
            where: {
              id: parentId,
              bookId,
              ...(existing?.parentId === parentId ? {} : { active: true }),
            },
          })
        : null;
      if (
        level === 'GROUP'
          ? parentId !== null
          : !parent ||
            parent.level !== (level === 'GENERAL' ? 'GROUP' : 'GENERAL') ||
            !code.startsWith(parent.code)
      )
        v.rule('والد و پیشوند کد با سطح حساب سازگار نیست.');
      if (existing) {
        this.version(existing.version, expected);
        if (
          level !== existing.level &&
          (await tx.accountingStandardMapping.count({
            where: { accountId: id, bookId },
          }))
        )
          v.rule('سطح حساب دارای نگاشت استاندارد قابل تغییر نیست.');
        if (
          (await tx.accountingJournalLine.count({
            where: { accountId: id },
          })) &&
          (code !== existing.code ||
            level !== existing.level ||
            parentId !== existing.parentId ||
            nature !== existing.nature ||
            (p.permanent !== false) !== existing.permanent ||
            JSON.stringify(
              canonical(accountRules(p.attributes, p.permanent !== false)),
            ) !==
              JSON.stringify(
                canonical(
                  accountRules(existing.attributes, existing.permanent),
                ),
              ))
        )
          v.rule('حساب استفاده‌شده قابل تغییر نیست.');
        if (
          (await tx.accountingAccount.count({ where: { parentId: id } })) &&
          (code !== existing.code ||
            level !== existing.level ||
            parentId !== existing.parentId)
        )
          v.rule('ساختار حساب دارای فرزند قابل تغییر نیست.');
      }
      const accountAttrs = v.attributes(p.attributes);
      validateAccountForm(accountAttrs, p.permanent !== false);
      if (
        accountAttrs.counterpartId &&
        !(await tx.accountingAccount.findFirst({
          where: {
            id: v.uuid(accountAttrs.counterpartId)!,
            bookId,
            active: true,
            level: 'SUBSIDIARY',
          },
        }))
      )
        v.rule('حساب طرف مقابل معتبر نیست.');
      const previousAccountAttrs = v.attributes(existing?.attributes);
      for (const n of accountingDetailLevels) {
        const ids = accountAttrs[`detail${n}TypeIds`];
        const legacyId = accountAttrs[`detail${n}TypeId`];
        const requestedIds = [
          ...new Set([
            ...(Array.isArray(ids) ? ids : []),
            ...(legacyId ? [v.uuid(legacyId)!] : []),
          ]),
        ];
        const oldIds = previousAccountAttrs[`detail${n}TypeIds`];
        const oldLegacyId = previousAccountAttrs[`detail${n}TypeId`];
        const retainedIds = [
          ...(Array.isArray(oldIds) ? oldIds : []),
          ...(oldLegacyId ? [String(oldLegacyId)] : []),
        ];
        await assertOperationalTypes(
          tx,
          bookId,
          requestedIds.filter((id) => !retainedIds.includes(id)),
        );
        if (
          requestedIds.length &&
          (await tx.accountingConfiguration.count({
            where: {
              id: { in: requestedIds },
              bookId,
              kind: 'detail-types',
              // Existing inactive references may be preserved, never newly assigned
              // or copied to another detail level/account.
              OR: [{ active: true }, { id: { in: retainedIds } }],
            },
          })) !== requestedIds.length
        )
          v.rule('نوع تفصیلی مجاز حساب معتبر نیست.');
      }
      if (
        accountAttrs.revaluable === true &&
        accountAttrs.multiCurrency !== true
      )
        v.rule('تسعیرپذیری فقط برای حساب ارزی مجاز است.');
      if (
        accountAttrs.natureControl &&
        !['NONE', 'WARN', 'BLOCK'].includes(String(accountAttrs.natureControl))
      )
        v.invalid('کنترل ماهیت معتبر نیست.');
      const data = {
        bookId,
        parentId,
        code,
        title: v.text(p.title, 160, true),
        titleEn: v.text(p.titleEn, 160) || null,
        level,
        nature,
        permanent: p.permanent !== false,
        active: p.active !== false,
        attributes: json({
          ...v.attributes(p.attributes),
          description: v.text(p.description, 2000),
        }),
      };
      return existing
        ? tx.accountingAccount.update({
            where: { id },
            data: { ...data, version: { increment: 1 } },
          })
        : tx.accountingAccount.create({ data: { id, ...data } });
    }
    if (action === 'save-detail') {
      const id = v.uuid(p.id, true) ?? randomUUID(),
        typeId = v.uuid(p.typeId)!,
        parentId = v.uuid(p.parentId, true);
      const detailType = await tx.accountingConfiguration.findFirst({
        where: { id: typeId, bookId, kind: 'detail-types', active: true },
      });
      if (!detailType) v.rule('نوع تفصیلی معتبر انتخاب کنید.');
      await assertOperationalTypes(tx, bookId, [typeId]);
      const typeAttrs = v.attributes(detailType.attributes),
        detailAttrs = v.attributes(p.attributes);
      const bankDetail =
        detailOwnerKind(detailType.title, detailType.code) === 'BANK';
      const classification = v.text(detailAttrs.classificationNumber, 20);
      if (typeAttrs.enforceParent === true && !parentId)
        v.rule('تفصیلی پدر لازم است.');
      if (
        parentId &&
        typeAttrs.parentTypeId &&
        !(await tx.accountingDetail.findFirst({
          where: {
            id: parentId,
            bookId,
            typeId: String(typeAttrs.parentTypeId),
            active: true,
          },
        }))
      )
        v.rule('نوع تفصیلی پدر سازگار نیست.');
      if (
        parentId &&
        (parentId === id ||
          !(await tx.accountingDetail.findFirst({
            where: { id: parentId, bookId, active: true },
          })))
      )
        v.rule('والد تفصیلی معتبر نیست.');
      let cursor = parentId;
      const seen = new Set([id]);
      while (cursor) {
        if (seen.has(cursor) || seen.size > 20)
          v.rule('رابطه تفصیلی چرخه یا عمق بیش از حد دارد.');
        seen.add(cursor);
        cursor =
          (
            await tx.accountingDetail.findFirst({
              where: { id: cursor, bookId },
            })
          )?.parentId ?? null;
      }
      const existing = await tx.accountingDetail.findFirst({
        where: { id, bookId },
        include: { type: { select: { code: true } } },
      });
      // Older clients may omit the mark when editing other title fields.
      if (
        detailAttrs.academySalesDetail === undefined &&
        existing &&
        v.attributes(existing.attributes).academySalesDetail === true
      )
        detailAttrs.academySalesDetail = true;
      if (detailAttrs.academySalesDetail !== undefined) {
        if (typeof detailAttrs.academySalesDetail !== 'boolean')
          v.invalid('وضعیت انتخاب تفصیلی معتبر نیست.');
        if (detailAttrs.academySalesDetail)
          await validateAcademySalesDetail(tx, bookId, id, p.active !== false);
        else delete detailAttrs.academySalesDetail;
      }
      const codingProfile = financeCodingProfile(detailType.code);
      // Historical bank details can keep an unchanged eight-digit classification.
      const retainClassification =
        bankDetail &&
        existing?.typeId === typeId &&
        classification ===
          v.attributes(existing.attributes).classificationNumber;
      if (
        classification &&
        !retainClassification &&
        (!/^\d+$/.test(classification) ||
          classification.length !==
            Number(typeAttrs.classificationNumberLength))
      )
        v.rule('شماره طبقه‌بندی با طول تعیین‌شده سازگار نیست.');
      if (
        existing &&
        existing.typeId !== typeId &&
        (codingProfile || financeCodingProfile(existing.type?.code))
      )
        v.rule('نوع تفصیلی رکورد دارای کد سیستمی قابل تغییر نیست.');
      if (existing) {
        this.version(existing.version, expected);
        if (
          (await tx.accountingJournalLine.count({
            where: {
              OR: detailFields.map((field) => ({ [field]: id })),
            },
          })) &&
          (typeId !== existing.typeId ||
            parentId !== existing.parentId ||
            v.text(p.code, 20) !== existing.code ||
            v.text(p.currency, 3) !== (existing.currency ?? '') ||
            String(detailAttrs.classificationNumber ?? '') !==
              String(
                v.attributes(existing.attributes).classificationNumber ?? '',
              ))
        )
          v.rule('تفصیلی استفاده‌شده قابل تغییر نیست.');
      }
      if (detailAttrs.notes !== undefined)
        detailAttrs.notes = JSON.stringify(
          setupNotes(
            detailAttrs.notes,
            existing ? v.attributes(existing.attributes).notes : undefined,
            actorName,
          ),
        );
      const supplied = detailDigits(v.text(p.code, 20));
      const sourceOwner = await resolveDetailOwner(
        tx,
        book,
        detailType,
        p,
        existing?.typeId === typeId ? existing : null,
        actor.branchIds,
      );
      let detailCode: string;
      if (bankDetail) {
        if (
          existing &&
          (existing.typeId !== typeId ||
            existing.sourceAccountId !== (sourceOwner?.accountId ?? null))
        )
          v.rule('حساب بانکی تفصیلی پس از ثبت قابل تغییر نیست.');
        if (supplied && supplied !== existing?.code)
          v.rule('کد حساب بانکی از دفتر شرکت خوانده می‌شود.');
        detailCode = existing?.code ?? sourceOwner?.code ?? '';
        if (!existing) {
          if (
            !sourceOwner?.accountId ||
            financeCodingProfileForValue(detailCode)?.prefix !== '5'
          )
            v.rule('حساب بانکی فعال و متصل به این دفتر را انتخاب کنید.');
          if (
            await tx.accountingDetail.findFirst({
              where: {
                bookId,
                OR: [
                  { sourceAccountId: sourceOwner.accountId },
                  { code: detailCode },
                ],
              },
              select: { id: true },
            })
          )
            v.rule('برای این حساب یا کد در این دفتر تفصیلی ثبت شده است.');
        }
      } else if (codingProfile) {
        if (existing && supplied && supplied !== existing.code)
          v.rule('کد حساب تفصیلی پس از ثبت قابل تغییر نیست.');
        detailCode =
          existing?.code ??
          (await allocateFinanceAccountingCode(
            tx,
            codingProfile,
            actor.userId,
            id,
            supplied,
          ));
      } else {
        const width = detailWidth(typeAttrs.classificationNumberLength);
        if (!width) v.rule('طول شماره طبقه‌بندی نوع تفصیلی معتبر نیست.');
        const preserveCode =
          existing?.typeId === typeId && existing.code === supplied;
        const codes = await tx.accountingDetail.findMany({
          where: { bookId, typeId, id: { not: id } },
          select: { code: true },
        });
        const candidateCode = preserveCode
          ? supplied
          : supplied
            ? paddedDetailCode(supplied, width)
            : nextDetailCode(
                width,
                v.text(typeAttrs.defaultFirstCode, 20),
                codes.map((row) => row.code),
              );
        if (!candidateCode)
          v.rule(
            supplied
              ? 'کد با طول نوع تفصیلی سازگار نیست.'
              : 'بازه کد این نوع تفصیلی تکمیل شده است.',
          );
        detailCode = candidateCode;
        if (
          !preserveCode &&
          codes.some((row) => paddedDetailCode(row.code, width) === detailCode)
        )
          v.rule('کد در این نوع تفصیلی تکراری است.');
        if (!preserveCode) {
          if (
            financeCodingProfileForValue(detailCode)?.prefix === '5' &&
            (await tx.financeSettlementAccount.findFirst({
              where: { treasuryBookId: bookId, accountingCode: detailCode },
              select: { id: true },
            }))
          )
            v.rule('این کد در دفتر به حساب بانکی اختصاص داده شده است.');
          await assertFinanceCodeUnissued(tx, detailCode);
        }
      }
      let title = v.text(p.title, 160, true);
      let customerId: string | null = null;
      const corporateCustomer = codingProfile?.prefix === '3';
      const codedCustomer = corporateCustomer || codingProfile?.prefix === '4';
      if (
        existing?.agencyOrganizationId &&
        ((p.customerId && p.customerId !== existing.customerId) ||
          title !== existing.title)
      )
        v.rule('هویت آژانس مشترک از مشتریان B2B خوانده می‌شود.');
      if (existing?.agencyOrganizationId) {
        customerId = existing.customerId;
      } else if (codedCustomer || ['شخص', 'شرکت'].includes(detailType.title)) {
        customerId = v.uuid(p.customerId ?? existing?.customerId, true);
        if (
          customerId &&
          !existing &&
          corporateCustomer &&
          (await tx.accountingDetail.findFirst({
            where: { bookId, customerId, agencyOrganizationId: { not: null } },
            select: { id: true },
          }))
        )
          v.rule('این آژانس از قبل تفصیلی مشترک دارد. همان کد را انتخاب کنید.');
        if (customerId) {
          const owner = await accountingOwner(
            tx,
            customerId,
            book.branchId,
            corporateCustomer || detailType.title === 'شرکت',
            codedCustomer,
          );
          if (!owner)
            v.rule('شخص یا شرکت انتخاب‌شده برای این دفتر معتبر نیست.');
          title = v.text(owner.displayName, 160, true);
        } else if (
          !existing ||
          existing.typeId !== typeId ||
          existing.title !== title
        )
          v.rule('شخص یا شرکت را از فهرست انتخاب کنید.');
        if (
          existing &&
          customerId !== existing.customerId &&
          (await tx.accountingJournalLine.count({
            where: {
              OR: detailFields.map((field) => ({ [field]: id })),
            },
          }))
        )
          v.rule('مالک تفصیلی استفاده‌شده قابل تغییر نیست.');
      }
      const sourceConfigurationId = sourceOwner?.configurationId ?? null,
        sourceAccountId = sourceOwner?.accountId ?? null;
      if (
        existing &&
        (existing.sourceConfigurationId !== sourceConfigurationId ||
          existing.sourceAccountId !== sourceAccountId) &&
        (await tx.accountingJournalLine.count({
          where: {
            OR: detailFields.map((field) => ({ [field]: id })),
          },
        }))
      )
        v.rule('مرجع تفصیلی استفاده‌شده قابل تغییر نیست.');
      if (sourceOwner) title = sourceOwner.title;
      const currency = sourceOwner?.currency ?? (v.text(p.currency, 3) || null);
      if (currency && !/^[A-Z]{3}$/.test(currency))
        v.invalid('کد ارز معتبر نیست.');
      const data = {
        bookId,
        typeId,
        parentId,
        code: detailCode,
        sourceConfigurationId,
        sourceAccountId,
        title,
        customerId,
        currency,
        attributes: json({
          ...detailAttrs,
          titleEn: v.text(p.titleEn, 160),
          description: v.text(p.description, 2000),
        }),
        active: p.active !== false,
      };
      const savedDetail = await (existing
        ? tx.accountingDetail.update({
            where: { id },
            data: { ...data, version: { increment: 1 } },
          })
        : tx.accountingDetail.create({ data: { id, ...data } }));
      if (codingProfile) await shareDetail(tx, codingProfile, savedDetail);
      return savedDetail;
    }
    if (action === 'save-account-group' || action === 'save-detail-group') {
      const accountGroup = action === 'save-account-group';
      const id = v.uuid(p.id, true) ?? randomUUID();
      const rawMembers = p.memberIds;
      if (!Array.isArray(rawMembers) || rawMembers.length > 500)
        v.invalid('فهرست اعضای گروه معتبر نیست.');
      const memberIds = rawMembers.map((member) =>
        v.uuid(member)!.toLowerCase(),
      );
      if (new Set(memberIds).size !== memberIds.length)
        v.invalid('عضو تکراری در گروه مجاز نیست.');
      const existing = accountGroup
        ? await tx.accountingAccountGroup.findFirst({ where: { id, bookId } })
        : await tx.accountingDetailGroup.findFirst({ where: { id, bookId } });
      if (existing) this.version(existing.version, expected);
      const referenceCount = accountGroup
        ? await tx.accountingAccount.count({
            where: { bookId, id: { in: memberIds } },
          })
        : await tx.accountingDetail.count({
            where: { bookId, id: { in: memberIds } },
          });
      if (referenceCount !== memberIds.length)
        v.rule('همه اعضای گروه باید متعلق به همین دفتر باشند.');
      const common = {
        notes: json(
          p.notes === undefined
            ? (existing?.notes ?? [])
            : setupNotes(p.notes, existing?.notes, actorName),
        ),
        bookId,
        code: v.text(p.code, 40, true),
        title: v.text(p.title, 160, true),
        titleEn: v.text(p.titleEn, 160) || null,
        description: v.text(p.description, 2000) || null,
        active: p.active !== false,
      };
      if (accountGroup) {
        const detailAllocations =
          p.detailAllocations === undefined
            ? (
                await tx.accountingAccountGroupDetail.findMany({
                  where: { groupId: id },
                })
              ).filter((row) => memberIds.includes(row.accountId))
            : await validateGroupDetailAllocations(
                tx,
                bookId,
                p.detailAllocations,
                memberIds,
              );
        const saveAllocations = async () => {
          await tx.accountingAccountGroupDetail.deleteMany({
            where: { groupId: id },
          });
          if (detailAllocations.length)
            await tx.accountingAccountGroupDetail.createMany({
              data: detailAllocations.map(
                ({ bookId, accountId, detailId }) => ({
                  bookId,
                  accountId,
                  detailId,
                  groupId: id,
                }),
              ),
            });
        };
        if (existing) {
          await tx.accountingAccountGroupMember.deleteMany({
            where: { groupId: id },
          });
          await tx.accountingAccountGroup.update({
            where: { id },
            data: {
              ...common,
              version: { increment: 1 },
            },
          });
          if (memberIds.length)
            await tx.accountingAccountGroupMember.createMany({
              data: memberIds.map((accountId) => ({
                bookId,
                groupId: id,
                accountId,
              })),
            });
          await saveAllocations();
          return tx.accountingAccountGroup.findUniqueOrThrow({
            where: { id },
            include: {
              members: { orderBy: { accountId: 'asc' } },
              detailAllocations: true,
            },
          });
        }
        await tx.accountingAccountGroup.create({ data: { id, ...common } });
        if (memberIds.length)
          await tx.accountingAccountGroupMember.createMany({
            data: memberIds.map((accountId) => ({
              bookId,
              groupId: id,
              accountId,
            })),
          });
        await saveAllocations();
        return tx.accountingAccountGroup.findUniqueOrThrow({
          where: { id },
          include: {
            members: { orderBy: { accountId: 'asc' } },
            detailAllocations: true,
          },
        });
      }
      if (existing) {
        await tx.accountingDetailGroupMember.deleteMany({
          where: { groupId: id },
        });
        await tx.accountingDetailGroup.update({
          where: { id },
          data: {
            ...common,
            version: { increment: 1 },
          },
        });
        if (memberIds.length)
          await tx.accountingDetailGroupMember.createMany({
            data: memberIds.map((detailId) => ({
              bookId,
              groupId: id,
              detailId,
            })),
          });
        return tx.accountingDetailGroup.findUniqueOrThrow({
          where: { id },
          include: { members: { orderBy: { detailId: 'asc' } } },
        });
      }
      await tx.accountingDetailGroup.create({ data: { id, ...common } });
      if (memberIds.length)
        await tx.accountingDetailGroupMember.createMany({
          data: memberIds.map((detailId) => ({
            bookId,
            groupId: id,
            detailId,
          })),
        });
      return tx.accountingDetailGroup.findUniqueOrThrow({
        where: { id },
        include: { members: { orderBy: { detailId: 'asc' } } },
      });
    }
    if (action === 'save-template') {
      const id = v.uuid(p.id, true) ?? randomUUID();
      const existing = await tx.accountingTemplate.findFirst({
        where: { id, bookId },
        include: { lines: true },
      });
      if (existing) this.version(existing.version, expected);
      const kind = v.text(p.kind, 16, true);
      const closingSource = p.sourceForm === 'rahkaran-closing-v1';
      const sourceForm =
        closingSource || p.sourceForm === 'rahkaran-documents-v1';
      if (sourceForm && closingSource !== (kind === 'CLOSING'))
        v.invalid('فرم الگو معتبر نیست.');
      if (
        existing &&
        (sourceForm ? p.sourceForm : undefined) !==
          v.attributes(existing.attributes).sourceForm
      )
        v.rule('فرم این الگو با قالب ذخیره‌شده یکسان نیست.');
      if (!['AUTOMATIC', 'REVALUATION', 'CLOSING'].includes(kind))
        v.invalid('نوع الگوی حسابداری معتبر نیست.');
      if (existing && existing.kind !== kind)
        v.rule('نوع الگوی ثبت‌شده قابل تغییر نیست.');
      const voucherTypeId = v.uuid(p.voucherTypeId, true);
      if (
        voucherTypeId &&
        !(await tx.accountingConfiguration.findFirst({
          where: {
            id: voucherTypeId,
            bookId,
            kind: 'voucher-types',
            active: true,
          },
        }))
      )
        v.rule('نوع سند فعال همین دفتر لازم است.');
      const gainAccountId = v.uuid(p.gainAccountId, true);
      const lossAccountId = v.uuid(p.lossAccountId, true);
      const retainedAccountId = v.uuid(p.retainedAccountId, true);
      if (
        sourceForm &&
        (voucherTypeId || gainAccountId || lossAccountId || retainedAccountId)
      )
        v.invalid('فرم مرجع این فیلدها را ندارد.');
      const accountIds = [
        gainAccountId,
        lossAccountId,
        retainedAccountId,
      ].filter((value): value is string => Boolean(value));
      if (
        accountIds.length &&
        (await tx.accountingAccount.count({
          where: { bookId, id: { in: accountIds }, active: true },
        })) !== new Set(accountIds).size
      )
        v.rule('حساب‌های الگو باید فعال و متعلق به همین دفتر باشند.');
      if (
        (kind === 'REVALUATION' &&
          !sourceForm &&
          (!voucherTypeId ||
            !gainAccountId ||
            !lossAccountId ||
            retainedAccountId)) ||
        (kind === 'CLOSING' &&
          !closingSource &&
          (!voucherTypeId ||
            !retainedAccountId ||
            gainAccountId ||
            lossAccountId)) ||
        (kind === 'AUTOMATIC' &&
          (gainAccountId || lossAccountId || retainedAccountId))
      )
        v.rule('حساب‌ها و نوع سند با نوع الگو سازگار نیستند.');
      if (!Array.isArray(p.lines) || p.lines.length > 500)
        v.invalid('ردیف‌های الگو معتبر نیستند.');
      const lines = [] as (AccountingDetailIds & {
        bookId: string;
        position: number;
        accountId: string;
        detail4Id: string | null;
        detail5Id: string | null;
        detail6Id: string | null;
        side: string;
        percentage: string;
        include: boolean;
        role: string | null;
      })[];
      const templateAccountAttributes = new Map<string, AccountingAttributes>();
      for (const [position, raw] of p.lines.entries()) {
        const line = v.object(raw),
          accountId = v.uuid(line.accountId)!,
          detail4Id = v.uuid(line.detail4Id, true),
          detail5Id = v.uuid(line.detail5Id, true),
          detail6Id = v.uuid(line.detail6Id, true),
          templateDetails: AccountingDetailIds = {
            detail4Id,
            detail5Id,
            detail6Id,
            ...Object.fromEntries(
              detailFields
                .slice(3)
                .map((field) => [field, v.uuid(line[field], true)]),
            ),
          },
          role = sourceForm ? v.text(line.role, 8, true) : null,
          side = sourceForm ? 'DEBIT' : v.text(line.side, 8, true),
          percentage =
            sourceForm && role !== 'TARGET'
              ? '100'
              : v.decimalAtScale(line.percentage, 8);
        if (!['DEBIT', 'CREDIT'].includes(side))
          v.invalid('ماهیت ردیف الگو معتبر نیست.');
        if (
          sourceForm &&
          !(
            kind !== 'REVALUATION' ? ['SOURCE', 'TARGET'] : ['OFFSET', 'BASIS']
          ).includes(role!)
        )
          v.invalid('نقش ردیف الگو معتبر نیست.');
        if (
          DecimalValue.parse(percentage).isZero ||
          DecimalValue.parse(percentage).compare(DecimalValue.parse('100')) > 0
        )
          v.invalid('درصد ردیف الگو باید بیشتر از صفر و حداکثر صد باشد.');
        const templateAccount = await tx.accountingAccount.findFirst({
          where: {
            id: accountId,
            bookId,
            active: true,
            ...(sourceForm ? { level: 'SUBSIDIARY' } : {}),
          },
        });
        if (!templateAccount) v.rule('حساب ردیف الگو معتبر نیست.');
        templateAccountAttributes.set(
          accountId,
          v.attributes(templateAccount.attributes),
        );
        const requestedDetails = detailIds(templateDetails);
        if (
          requestedDetails.length &&
          (await tx.accountingDetail.count({
            where: { bookId, id: { in: requestedDetails }, active: true },
          })) !== new Set(requestedDetails).size
        )
          v.rule('تفصیلی ردیف الگو معتبر نیست.');
        if (sourceForm) {
          const attrs = v.attributes(templateAccount.attributes);
          for (const level of accountingDetailLevels) {
            const detailId = templateDetails[`detail${level}Id`];
            if (!detailId) continue;
            if (!isAccountingDetailLevelEnabled(attrs, level))
              v.rule('نوع تفصیلی با سطح حساب ردیف الگو سازگار نیست.');
            const allowed = Array.isArray(attrs[`detail${level}TypeIds`])
              ? (attrs[`detail${level}TypeIds`] as string[])
              : [String(attrs[`detail${level}TypeId`] ?? '')].filter(Boolean);
            if (
              !(await tx.accountingDetail.findFirst({
                where: {
                  id: detailId,
                  bookId,
                  active: true,
                  typeId: { in: allowed },
                },
              }))
            )
              v.rule('نوع تفصیلی با سطح حساب ردیف الگو سازگار نیست.');
          }
        }
        lines.push({
          bookId,
          position,
          accountId,
          ...lineDetails(templateDetails),
          side,
          percentage,
          include: line.include !== false,
          role,
        });
      }
      const sourceAssignments = sourceForm
        ? validateTemplateAssignments(p.lines, kind)
        : {};
      if (sourceForm) {
        for (const [childPosition, rootPosition] of Object.entries(
          sourceAssignments,
        )) {
          const child = lines[Number(childPosition)]!;
          const root = lines[rootPosition]!;
          const rootAttrs = templateAccountAttributes.get(root.accountId)!;
          const childAttrs = templateAccountAttributes.get(child.accountId)!;
          if (
            kind === 'AUTOMATIC' &&
            rootAttrs.multiCurrency === true &&
            childAttrs.multiCurrency !== true
          )
            v.rule('مبدا مقصد ارزی باید حساب معین ارزی باشد.');
          if (kind === 'REVALUATION') {
            const hasLevel = (attrs: AccountingAttributes, level: number) =>
              Boolean(attrs[`detail${level}TypeId`]) ||
              (Array.isArray(attrs[`detail${level}TypeIds`]) &&
                (attrs[`detail${level}TypeIds`] as string[]).length > 0);
            for (const level of accountingDetailLevels) {
              if (
                hasLevel(rootAttrs, level) &&
                !root[`detail${level}Id`] &&
                !hasLevel(childAttrs, level)
              )
                v.rule(
                  'سطح تفصیلی خالی حساب تسعیر باید در حساب تسعیرپذیر وجود داشته باشد.',
                );
            }
          }
        }
      }
      const data = {
        bookId,
        kind,
        code: v.text(p.code, 40, true),
        title: v.text(p.title, 160, true),
        titleEn: v.text(p.titleEn, 160) || null,
        description: v.text(p.description, 2000) || null,
        descriptionEn: v.text(p.descriptionEn, 2000) || null,
        active: p.active !== false,
        voucherTypeId,
        gainAccountId,
        lossAccountId,
        retainedAccountId,
        ...(sourceForm
          ? {
              attributes: json({
                ...v.attributes(existing?.attributes ?? {}),
                sourceForm: closingSource
                  ? 'rahkaran-closing-v1'
                  : 'rahkaran-documents-v1',
                sourceAssignments: JSON.stringify(sourceAssignments),
                ...(p.notes !== undefined
                  ? {
                      notes: JSON.stringify(
                        setupNotes(
                          p.notes,
                          v.attributes(existing?.attributes ?? {}).notes,
                          (
                            await this.identity.displayNames(
                              [actor.userId],
                              actor.branchIds,
                            )
                          )[0]?.displayName ?? actor.userId,
                        ),
                      ),
                    }
                  : {}),
              }),
            }
          : {}),
      };
      if (existing) {
        await tx.accountingTemplateLine.deleteMany({
          where: { templateId: id },
        });
        await tx.accountingTemplate.update({
          where: { id },
          data: {
            ...data,
            version: { increment: 1 },
          },
        });
        if (lines.length)
          await tx.accountingTemplateLine.createMany({
            data: lines.map((line) => ({ ...line, templateId: id })),
          });
        return templateDto(
          await tx.accountingTemplate.findUniqueOrThrow({
            where: { id },
            include: { lines: { orderBy: { position: 'asc' } } },
          }),
        );
      }
      await tx.accountingTemplate.create({ data: { id, ...data } });
      if (lines.length)
        await tx.accountingTemplateLine.createMany({
          data: lines.map((line) => ({ ...line, templateId: id })),
        });
      return templateDto(
        await tx.accountingTemplate.findUniqueOrThrow({
          where: { id },
          include: { lines: { orderBy: { position: 'asc' } } },
        }),
      );
    }
    if (
      action === 'document-revaluation-preview' ||
      action === 'document-revaluation-run'
    ) {
      const preview = await sourceRevaluationPreview(
        tx,
        book,
        p,
        await accountingCurrencies(this.master),
      );
      if (action === 'document-revaluation-preview') return preview;
      if (p.checksum !== preview.checksum)
        throw new ConflictException(
          'مانده، الگو یا نرخ تغییر کرده است؛ دوباره پیش‌نمایش بگیرید.',
        );
      if (!preview.lines.length)
        v.rule('اختلافی برای صدور سند تسعیر وجود ندارد.');
      const sourceKey = `REVALUE:${preview.periodId}:${preview.asOf}:SOURCE:${preview.checksum}`;
      if (
        await tx.accountingJournal.findFirst({
          where: {
            bookId,
            periodId: preview.periodId,
            sourceKey: {
              startsWith: `REVALUE:${preview.periodId}:${preview.asOf}:`,
            },
            status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'] },
          },
        })
      )
        v.rule('سند تسعیر تعیین‌تکلیف‌نشده در این تاریخ وجود دارد.');
      return this.execute(
        tx,
        book,
        'journal-document-save',
        {
          periodId: preview.periodId,
          typeId: preview.typeId,
          documentDate: preview.asOf,
          description: preview.description,
          sourceKey,
          lines: preview.lines,
          ...(p.notes !== undefined ? { notes: p.notes } : {}),
          attributes: {
            ...preview.attributes,
            revaluationAsOf: preview.asOf,
            revaluationSourceChecksum: preview.checksum,
          },
        },
        undefined,
        actor,
        true,
        stateEvents,
      );
    }
    if (action === 'add-line-default-description') {
      const account = await tx.accountingAccount.findFirst({
        where: {
          id: v.uuid(p.accountId)!,
          bookId,
          active: true,
          level: 'SUBSIDIARY',
        },
      });
      if (!account) throw new NotFoundException();
      this.version(account.version, expected);
      const text = v.text(p.description, 2000, true),
        textEn = v.text(p.descriptionEn, 2000);
      const attrs = v.attributes(account.attributes);
      let rows: { text: string; textEn: string }[] = [];
      try {
        rows = JSON.parse(String(attrs.defaultDescriptions ?? '[]'));
      } catch {
        v.rule('شرح‌های پیش‌فرض معین معتبر نیستند.');
      }
      if (!Array.isArray(rows) || rows.length >= 100)
        v.rule('ظرفیت شرح‌های پیش‌فرض کافی نیست.');
      if (rows.some((row) => row.text === text && row.textEn === textEn))
        v.rule('این شرح پیش‌فرض قبلاً ثبت شده است.');
      const attributes = {
        ...attrs,
        defaultDescriptions: JSON.stringify([...rows, { text, textEn }]),
      };
      validateAccountForm(attributes, account.permanent);
      return tx.accountingAccount.update({
        where: { id: account.id },
        data: { attributes: json(attributes), version: { increment: 1 } },
      });
    }
    if (action === 'automatic-preview' || action === 'automatic-run') {
      if (!actor.permissions.includes('finance.journal.create'))
        throw new ForbiddenException();
      const preview = await automaticDocumentPreview(
        tx,
        book,
        p,
        await accountingCurrencies(this.master),
      );
      if (action === 'automatic-preview') return preview;
      if (p.checksum !== preview.checksum)
        throw new ConflictException(
          'مانده یا الگو از زمان پیش‌نمایش تغییر کرده است؛ دوباره پیش‌نمایش بگیرید.',
        );
      const created = await this.execute(
        tx,
        book,
        'journal-document-save',
        {
          periodId: preview.periodId,
          typeId: preview.typeId,
          documentDate: preview.documentDate,
          description: preview.description,
          lines: preview.lines,
          attributes: {
            ...preview.attributes,
            automaticTemplateId: preview.templateId,
            automaticTemplateVersion: String(preview.templateVersion),
            automaticAsOf: preview.asOf,
            automaticBasisChecksum: preview.checksum,
          },
        },
        undefined,
        actor,
        true,
        stateEvents,
      );
      return created;
    }
    if (action === 'journal-notes-save') {
      const id = v.uuid(p.id)!;
      const journal = await tx.accountingJournal.findFirst({
        where: { id, bookId },
      });
      if (!journal) throw new NotFoundException();
      this.version(journal.version, expected);
      const actorName =
        (await this.identity.displayNames([actor.userId], actor.branchIds))[0]
          ?.displayName ?? actor.userId;
      const attributes = v.attributes(journal.attributes);
      attributes.lastModifierId = actor.userId;
      attributes.notes = JSON.stringify(
        setupNotes(p.notes, attributes.notes, actorName),
      );
      v.attributes(attributes);
      return tx.accountingJournal.update({
        where: { id },
        data: { attributes: json(attributes), version: { increment: 1 } },
        include: journalInclude,
      });
    }
    if (action === 'journal-delete-documents') {
      if (!Array.isArray(p.items) || !p.items.length || p.items.length > 500)
        v.invalid('بین ۱ تا ۵۰۰ سند انتخاب کنید.');
      const ids = new Set<string>();
      const deleted = [];
      for (const raw of p.items) {
        const item = v.object(raw),
          id = v.uuid(item.id)!;
        if (
          ids.has(id) ||
          !Number.isSafeInteger(item.expectedVersion) ||
          Number(item.expectedVersion) < 1
        )
          v.invalid('انتخاب سند یا نسخه معتبر نیست.');
        ids.add(id);
        deleted.push(
          await this.execute(
            tx,
            book,
            'cancel',
            { id },
            Number(item.expectedVersion),
            actor,
            false,
            stateEvents,
          ),
        );
      }
      return { items: deleted, total: deleted.length };
    }
    if (
      [
        'journal-save',
        'journal-document-save',
        'journal-memorandum-save',
      ].includes(action)
    ) {
      const documentSave = action !== 'journal-save';
      const memorandum = action === 'journal-memorandum-save';
      const id = v.uuid(p.id, true) ?? randomUUID();
      const existing = await tx.accountingJournal.findFirst({
        where: { id, bookId },
        include: journalInclude,
      });
      if (existing) {
        this.version(existing.version, expected);
        if (!['DRAFT', 'MEMORANDUM'].includes(existing.status))
          v.rule('فقط پیش‌نویس قابل ویرایش است.');
        if (
          !internal &&
          v.attributes(existing.attributes).revaluationSourceChecksum
        )
          v.rule('سند تسعیر ارز قابل ویرایش نیست.');
        if (existing.status === 'MEMORANDUM' && !documentSave)
          v.rule('سند یادداشت باید از فرم صدور سند ثبت موقت یا یادداشت شود.');
      }
      const rows = v.lines(
        p.lines,
        internal,
        internal &&
          typeof p.sourceKey === 'string' &&
          p.sourceKey.startsWith('DAILY:'),
      );
      if (existing) {
        for (const [i, row] of rows.entries()) {
          const old = existing.lines[i];
          if (!old) continue;
          if (
            old.accountId === row.accountId &&
            Array.isArray(p.lines) &&
            v.object(p.lines[i]).id === old.id
          )
            for (const field of detailFields.slice(3))
              if (row[field] === undefined && old[field])
                row[field] = old[field];
          if (!internal)
            row.attributes = {
              ...without(v.attributes(old.attributes), lineWritableAttributes),
              ...row.attributes,
            };
          if (
            existing.sourceKey &&
            /^(REVALUE|OPEN|CLOSE|FINAL|NATURE|REVERSE):/.test(
              existing.sourceKey,
            ) &&
            detailFields.some((field) => (row[field] ?? null) !== old[field])
          )
            v.rule('تفصیلی‌های سند محاسباتی باید با مبنا یکسان بمانند.');
        }
      }

      if (existing?.sourceKey && !financialSourceRebuild) {
        const unchanged =
          rows.length === existing.lines.length &&
          rows.every((row, i) => {
            const old = existing.lines[i];
            return (
              old &&
              row.accountId === old.accountId &&
              row.debit === old.debit.toString() &&
              row.credit === old.credit.toString() &&
              row.currency === old.currency &&
              row.rate === (old.rate?.toString() ?? null) &&
              row.foreignAmount === (old.foreignAmount?.toString() ?? null) &&
              (row.fxSnapshotId ?? null) === old.fxSnapshotId &&
              detailFields.every(
                (field) => (row[field] ?? null) === old[field],
              ) &&
              v.attributes(row.attributes).trackingNumber ===
                v.attributes(old.attributes).trackingNumber &&
              v.attributes(row.attributes).trackingDate ===
                v.attributes(old.attributes).trackingDate
            );
          });
        if (!unchanged)
          v.rule('مبالغ و حساب‌های سند مبدأ فقط از جریان اصلی اصلاح می‌شوند.');
      }

      const periodId = v.uuid(p.periodId, true),
        typeId = v.uuid(p.typeId, true),
        documentDate = v.date(p.documentDate, true);
      if (
        existing?.sourceKey &&
        !internal &&
        (/^(OPEN|CLOSE|FINAL|NATURE):/.test(existing.sourceKey) ||
          !!v.attributes(existing.attributes).financialEventId ||
          !!v.attributes(existing.attributes).financialWorkflowId) &&
        (periodId !== existing.periodId ||
          typeId !== existing.typeId ||
          documentDate !== existing.documentDate)
      )
        v.rule(
          'دوره، نوع و تاریخ سند پایان سال فقط از جریان سازنده قابل تغییر است.',
        );
      const setupOpening =
        p.sourcePage === 'setup-opening' ||
        (existing &&
          v.attributes(existing.attributes).sourcePage === 'setup-opening');
      if (p.sourcePage !== undefined && p.sourcePage !== 'setup-opening')
        v.invalid('صفحه صدور سند معتبر نیست.');
      if (setupOpening) {
        const setupTypes = await tx.accountingConfiguration.findMany({
          where: {
            bookId,
            kind: 'voucher-types',
            active: true,
            title: 'افتتاحیه استقرار',
          },
          select: { id: true },
        });
        if (setupTypes.length !== 1 || typeId !== setupTypes[0]?.id)
          v.rule(
            'نوع سند افتتاحیه استقرار باید از نوع فعال همین دفتر باشد و قابل تغییر نیست.',
          );
        if (existing && existing.typeId !== typeId)
          v.rule('نوع سند موجود در فرم افتتاحیه استقرار قابل تبدیل نیست.');
      }
      const period = periodId
        ? await tx.accountingPeriod.findFirst({
            where: { id: periodId, bookId, status: 'OPEN' },
          })
        : null;
      if (periodId && !period) v.rule('دوره باز معتبر انتخاب کنید.');
      if (
        period &&
        documentDate &&
        (documentDate < period.startDate || documentDate > period.endDate)
      )
        v.rule('تاریخ سند باید داخل دوره انتخاب‌شده باشد.');
      if (
        typeId &&
        !(await tx.accountingConfiguration.findFirst({
          where: { id: typeId, bookId, kind: 'voucher-types', active: true },
        }))
      )
        v.rule('نوع سند معتبر انتخاب کنید.');
      if (periodId && documentDate) {
        const lastGeneral = await tx.accountingGeneralDocument.findFirst({
          where: { bookId, periodId },
          orderBy: { documentDate: 'desc' },
          select: { documentDate: true },
        });
        if (lastGeneral && documentDate <= lastGeneral.documentDate)
          v.rule('ثبت سند تا تاریخ آخرین سند کل مجاز نیست.');
      }
      if (documentSave) {
        if (!period || !documentDate || !typeId)
          v.rule('تاریخ داخل دوره باز و نوع سند فعال لازم است.');
        const lastPosted = await tx.accountingJournal.findFirst({
          where: { bookId, periodId, status: 'POSTED' },
          orderBy: { documentDate: 'desc' },
          select: { documentDate: true },
        });
        if (
          lastPosted?.documentDate &&
          (documentDate < lastPosted.documentDate ||
            (!existing && documentDate === lastPosted.documentDate))
        )
          v.rule('تاریخ سند نمی‌تواند قبل از آخرین سند قطعی دوره باشد.');
        if (
          await tx.accountingJournal.findFirst({
            where: {
              bookId,
              periodId,
              status: { not: 'CANCELLED' },
              OR: [
                { sourceKey: { startsWith: 'CLOSE:' } },
                {
                  attributes: {
                    path: ['operation'],
                    equals: 'year-end-closing',
                  },
                },
              ],
            },
            select: { id: true },
          })
        )
          v.rule('پس از صدور سند پایان دوره امکان ثبت سند وجود ندارد.');
        if (!memorandum) {
          if (rows.length < 2 || !v.totals(rows).balanced)
            v.rule(
              'ثبت موقت به اقلام بدهکار و بستانکار کامل و تراز نیاز دارد.',
            );
          for (const row of rows) {
            if (
              !row.accountId ||
              !row.description.trim() ||
              (row.debit === '0') === (row.credit === '0')
            )
              v.rule('هر قلم به حساب معین، شرح و یک سمت مبلغ مثبت نیاز دارد.');
          }
        }
      }
      await this.references(tx, bookId, rows);
      if (documentSave && !memorandum) {
        const currencyAccounts = new Set(
          (
            await tx.accountingAccount.findMany({
              where: {
                bookId,
                id: {
                  in: rows
                    .map((row) => row.accountId)
                    .filter((id): id is string => !!id),
                },
              },
              select: { id: true, attributes: true },
            })
          )
            .filter(
              (account) =>
                v.attributes(account.attributes).multiCurrency === true,
            )
            .map((account) => account.id),
        );
        for (const row of rows) {
          if (
            row.accountId &&
            currencyAccounts.has(row.accountId) &&
            !row.currency &&
            !(
              internal &&
              String(p.sourceKey).startsWith('REVALUE:') &&
              row.attributes.valuationCurrency
            )
          ) {
            row.currency = book.baseCurrency;
            row.rate = '1';
            row.foreignAmount = row.debit !== '0' ? row.debit : row.credit;
          }
          if (
            row.currency === book.baseCurrency &&
            (row.rate !== '1' ||
              row.foreignAmount !==
                (row.debit !== '0' ? row.debit : row.credit))
          )
            v.rule(
              'قلم با ارز عملیاتی باید نرخ یک و مبلغ ارز برابر مبلغ قلم داشته باشد.',
            );
        }
      }
      const oldReporting = new Map(
        existing?.lines.map((line) => [line.id, line.reportingFxSnapshotId]),
      );
      for (const [index, row] of rows.entries()) {
        const input = v.object((p.lines as unknown[])[index]);
        const retained =
          typeof input.id === 'string'
            ? oldReporting.get(input.id)
            : existing?.lines[index]?.accountId === row.accountId
              ? existing.lines[index]?.reportingFxSnapshotId
              : null;
        const requested =
          input.reportingFxSnapshotId === undefined
            ? retained
            : v.uuid(input.reportingFxSnapshotId, true);
        if (
          existing?.sourceKey &&
          !internal &&
          (requested ?? null) !==
            (existing.lines[index]?.reportingFxSnapshotId ?? null)
        )
          v.rule('ارز مبنای سند مبدأ فقط از جریان اصلی اصلاح می‌شود.');
        if (requested) row.reportingFxSnapshotId = requested;
      }
      await resolveJournalReportingAmounts(
        tx,
        bookId,
        book.baseCurrency,
        documentDate,
        rows,
      );
      const moved = Boolean(
        existing &&
        (existing.periodId !== periodId ||
          existing.documentDate !== documentDate),
      );
      if (moved && existing) {
        if (!period || !documentDate)
          v.rule('جابه‌جایی سند به دوره باز و تاریخ داخل همان دوره نیاز دارد.');
        const existingAttributes = v.attributes(existing.attributes);
        if (
          (existing.number !== null &&
            !(
              documentSave &&
              existing.periodId === periodId &&
              v.attributes(existing.attributes).sourceForm ===
                'rahkaran-documents-v1'
            )) ||
          (existing.sourceKey && !financialSourceRebuild) ||
          existing.reversalOfId ||
          existingAttributes.operation !== undefined ||
          existingAttributes.templateId !== undefined ||
          (existingAttributes.sourceRequestId !== undefined &&
            !financialSourceRebuild)
        )
          v.rule('سند شماره‌دار، مبدأدار یا برگشتی قابل جابه‌جایی نیست.');
        if (
          existing.makerId !== actor.userId &&
          !actor.permissions.includes('finance.journal.approve')
        )
          throw new ForbiddenException();
      }
      const submittedInput = { ...v.attributes(p.attributes) };
      if (existing && !internal) {
        const storedAttributes = v.attributes(existing.attributes);
        for (const key of Object.keys(submittedInput)) {
          if (journalWritableAttributes.includes(key)) continue;
          if (
            storedAttributes[key] === undefined ||
            JSON.stringify(storedAttributes[key]) !==
              JSON.stringify(submittedInput[key])
          )
            v.invalid('ویژگی سیستمی سند حسابداری قابل تغییر نیست.');
          delete submittedInput[key];
        }
      }
      const submittedAttributes = v.journalAttributes(submittedInput, internal);
      if (documentSave)
        submittedAttributes.sourceForm = 'rahkaran-documents-v1';
      if (setupOpening) submittedAttributes.sourcePage = 'setup-opening';
      submittedAttributes.lastModifierId = actor.userId;
      if (p.notes !== undefined) {
        const actorName =
          (await this.identity.displayNames([actor.userId], actor.branchIds))[0]
            ?.displayName ?? actor.userId;
        submittedAttributes.notes = JSON.stringify(
          setupNotes(
            p.notes,
            existing ? v.attributes(existing.attributes).notes : undefined,
            actorName,
          ),
        );
      }
      if (!existing || (moved && documentSave)) {
        const sameDay = await tx.accountingJournal.findMany({
          where: { bookId, documentDate },
          select: { attributes: true },
        });
        const highestDailyNumber = sameDay.reduce((highest, row) => {
          const value = Number(v.attributes(row.attributes).dailyNumber);
          return Number.isSafeInteger(value) && value > highest
            ? value
            : highest;
        }, sameDay.length);
        submittedAttributes.dailyNumber = String(highestDailyNumber + 1);
      }
      let documentNumber = existing?.number ?? null;
      if (documentSave && documentNumber === null) {
        const serial = await tx.accountingJournal.aggregate({
          where: { bookId, periodId },
          _max: { number: true },
        });
        documentNumber = (serial._max.number ?? 0) + 1;
        if (documentNumber >= 2000000000) v.rule('ظرفیت شماره سند کافی نیست.');
        if (book.nextNumber <= documentNumber)
          await tx.accountingBook.update({
            where: { id: bookId },
            data: { nextNumber: documentNumber + 1 },
          });
      }
      const generatedReference =
        !existing && (!internal || documentSave) && !p.reference
          ? String(
              (await tx.accountingJournal.count({ where: { bookId } })) + 1,
            )
          : null;
      const data = {
        ...(internal && !existing && p.sourceKey
          ? { sourceKey: v.text(p.sourceKey, 200, true) }
          : {}),
        ...(documentSave
          ? {
              status: memorandum ? 'MEMORANDUM' : 'DRAFT',
              number: documentNumber,
            }
          : {}),
        periodId,
        typeId,
        documentDate,
        description: v.text(p.description, 2000),
        reference: v.text(p.reference, 160) || generatedReference,
        attributes: json(
          existing && !internal
            ? {
                ...without(
                  resetApprovalAttributes(existing.attributes),
                  journalWritableAttributes,
                ),
                ...submittedAttributes,
              }
            : submittedAttributes,
        ),
      };
      if (existing) {
        await tx.accountingJournalLine.deleteMany({ where: { journalId: id } });
        const updated = await tx.accountingJournal.update({
          where: { id },
          data: {
            ...data,
            makerId: actor.userId,
            approverId: null,
            version: { increment: 1 },
            lines: {
              create: rows.map((row, position) => ({
                ...row,
                position,
                attributes: json(row.attributes),
              })),
            },
          },
          include: journalInclude,
        });
        if (documentSave && !memorandum)
          await this.validatePosting(tx, book, updated);
        if (documentSave && existing.status !== updated.status)
          stateEvents.push({
            journalId: id,
            eventType: 'STATUS',
            fromStatus: existing.status,
            toStatus: updated.status,
            journalVersion: updated.version,
            oldPeriodId: existing.periodId,
            newPeriodId: updated.periodId,
            oldDocumentDate: existing.documentDate,
            newDocumentDate: updated.documentDate,
          });
        if (moved)
          stateEvents.push({
            journalId: id,
            eventType: 'MOVE',
            fromStatus: existing.status,
            toStatus: updated.status,
            journalVersion: updated.version,
            oldPeriodId: existing.periodId,
            newPeriodId: updated.periodId,
            oldDocumentDate: existing.documentDate,
            newDocumentDate: updated.documentDate,
            reason: v.text(p.moveReason, 2000) || null,
          });
        return updated;
      }
      const created = await tx.accountingJournal.create({
        data: {
          id,
          bookId,
          makerId: actor.userId,
          ...data,
          lines: {
            create: rows.map((row, position) => ({
              ...row,
              position,
              attributes: json(row.attributes),
            })),
          },
        },
        include: journalInclude,
      });
      if (documentSave && !memorandum)
        await this.validatePosting(tx, book, created);
      stateEvents.push({
        journalId: created.id,
        eventType: 'CREATE',
        fromStatus: null,
        toStatus: created.status,
        journalVersion: created.version,
        newPeriodId: created.periodId,
        newDocumentDate: created.documentDate,
      });
      return created;
    }
    if (action === 'reorder-journals') {
      return reorderJournals(tx, bookId, p);
    }
    if (action === 'move-drafts') {
      if (!Array.isArray(p.items) || !p.items.length || p.items.length > 100)
        v.invalid('بین یک تا صد سند برای جابه‌جایی انتخاب کنید.');
      const items = p.items.map((raw) => {
        const item = v.object(raw),
          expectedVersion = Number(item.expectedVersion);
        if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1)
          v.invalid('نسخه مورد انتظار همه اسناد لازم است.');
        return { id: v.uuid(item.id)!, expectedVersion };
      });
      if (new Set(items.map((item) => item.id)).size !== items.length)
        v.invalid('شناسه تکراری سند مجاز نیست.');
      const periodId = v.uuid(p.periodId)!,
        documentDate = v.date(p.documentDate)!,
        reason = v.text(p.reason, 2000),
        period = await tx.accountingPeriod.findFirst({
          where: { id: periodId, bookId, status: 'OPEN' },
        });
      if (
        !period ||
        documentDate < period.startDate ||
        documentDate > period.endDate
      )
        v.rule('تاریخ مقصد باید داخل دوره باز انتخاب‌شده باشد.');
      const journals = await tx.accountingJournal.findMany({
        where: { bookId, id: { in: items.map((item) => item.id) } },
        orderBy: { id: 'asc' },
      });
      if (journals.length !== items.length) throw new NotFoundException();
      const versions = new Map(
        items.map((item) => [item.id, item.expectedVersion]),
      );
      for (const journal of journals) {
        this.version(journal.version, versions.get(journal.id));
        if (
          journal.documentDate !== documentDate &&
          (await tx.accountingJournalLine.count({
            where: {
              journalId: journal.id,
              reportingFxSnapshotId: { not: null },
              OR: [
                {
                  reportingFxSnapshot: {
                    validFrom: {
                      gte: new Date(
                        new Date(documentDate).getTime() + 86400000,
                      ),
                    },
                  },
                },
                {
                  reportingFxSnapshot: {
                    validTo: { lt: new Date(documentDate) },
                  },
                },
              ],
            },
          }))
        )
          v.rule(
            'برای جابه‌جایی، نرخ ارز مبنای ردیف را برای تاریخ مقصد انتخاب کنید.',
          );
        const journalAttributes = v.attributes(journal.attributes);
        if (
          journal.status !== 'DRAFT' ||
          journal.number !== null ||
          journal.sourceKey ||
          journal.reversalOfId ||
          journalAttributes.operation !== undefined ||
          journalAttributes.templateId !== undefined ||
          journalAttributes.sourceRequestId !== undefined
        )
          v.rule('فقط پیش‌نویس عادی و بدون شماره قابل جابه‌جایی است.');
        if (
          journal.makerId !== actor.userId &&
          !actor.permissions.includes('finance.journal.approve')
        )
          throw new ForbiddenException();
      }
      const results = [];
      for (const journal of journals) {
        const updated = await tx.accountingJournal.update({
          where: { id: journal.id },
          data: {
            periodId,
            documentDate,
            makerId: actor.userId,
            approverId: null,
            attributes: json(resetApprovalAttributes(journal.attributes)),
            version: { increment: 1 },
          },
          include: journalInclude,
        });
        stateEvents.push({
          journalId: journal.id,
          eventType: 'MOVE',
          fromStatus: journal.status,
          toStatus: updated.status,
          journalVersion: updated.version,
          oldPeriodId: journal.periodId,
          newPeriodId: updated.periodId,
          oldDocumentDate: journal.documentDate,
          newDocumentDate: updated.documentDate,
          reason,
        });
        results.push(updated);
      }
      return { items: results };
    }
    if (
      [
        'submit',
        'approve',
        'post',
        'return',
        'cancel',
        'restore',
        'reverse',
      ].includes(action)
    ) {
      const id = v.uuid(p.id)!;
      const journal = await tx.accountingJournal.findFirst({
        where: { id, bookId },
        include: journalInclude,
      });
      if (!journal) throw new NotFoundException();
      this.version(journal.version, expected);
      if (action === 'restore') {
        if (journal.status !== 'CANCELLED')
          v.rule('فقط سند لغوشده قابل بازیابی است.');
        if (v.attributes(journal.attributes).supersededSourceKey)
          v.rule('سند پایان سال جایگزین‌شده قابل بازیابی نیست.');
        if (
          journal.makerId !== actor.userId &&
          !actor.permissions.includes('finance.journal.approve')
        )
          throw new ForbiddenException();
        if (
          journal.periodId &&
          !(await tx.accountingPeriod.findFirst({
            where: { id: journal.periodId, bookId, status: 'OPEN' },
          }))
        )
          v.rule('دوره سند برای بازیابی باید باز باشد.');
        const deletion = await tx.accountingJournalStateEvent.findFirst({
          where: { journalId: id, bookId, toStatus: 'CANCELLED' },
          orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
        });
        const restored = await tx.accountingJournal.update({
          where: { id },
          data: {
            status:
              deletion?.fromStatus === 'MEMORANDUM' ? 'MEMORANDUM' : 'DRAFT',
            approverId: null,
            attributes: json(resetApprovalAttributes(journal.attributes)),
            version: { increment: 1 },
          },
          include: journalInclude,
        });
        stateEvents.push({
          journalId: id,
          eventType: 'STATUS',
          fromStatus: journal.status,
          toStatus: restored.status,
          journalVersion: restored.version,
          oldPeriodId: journal.periodId,
          newPeriodId: restored.periodId,
          oldDocumentDate: journal.documentDate,
          newDocumentDate: restored.documentDate,
          reason: v.text(p.reason, 2000) || null,
        });
        return restored;
      }
      if (action === 'return' || action === 'cancel') {
        if (action === 'return' && journal.status === 'MEMORANDUM')
          v.rule('سند یادداشت باید ابتدا ثبت موقت شود.');
        if (journal.status === 'POSTED' || journal.status === 'CANCELLED')
          v.rule('سند قطعی یا لغوشده قابل تغییر نیست.');
        if (
          journal.makerId !== actor.userId &&
          !actor.permissions.includes('finance.journal.approve')
        )
          throw new ForbiddenException();
        const returned = await tx.accountingJournal.update({
          where: { id },
          data: {
            status: action === 'return' ? 'DRAFT' : 'CANCELLED',
            approverId: null,
            attributes: json(resetApprovalAttributes(journal.attributes)),
            version: { increment: 1 },
          },
          include: journalInclude,
        });
        stateEvents.push({
          journalId: id,
          eventType: 'STATUS',
          fromStatus: journal.status,
          toStatus: returned.status,
          journalVersion: returned.version,
          oldPeriodId: journal.periodId,
          newPeriodId: returned.periodId,
          oldDocumentDate: journal.documentDate,
          newDocumentDate: returned.documentDate,
          reason: v.text(p.reason, 2000) || null,
        });
        return returned;
      }
      if (action === 'reverse') {
        const sourceEvent = journal.sourceKey?.startsWith('SALES:')
          ? await tx.financeAccountingEvent.findFirst({
              where: { journalId: journal.id },
            })
          : null;
        if (sourceEvent && isReceiptAllocation(sourceEvent.kind))
          v.rule('برگشت سند تخصیص باید از عملیات برگشت تخصیص انجام شود.');
        if (sourceEvent?.kind === 'CUSTOMER_RECEIPT') {
          const transfers = await tx.financeAccountingEvent.findMany({
            where: { basisEventId: sourceEvent.id },
            include: { journal: { select: { status: true } } },
          });
          const net = transfers.reduce(
            (sum, item) =>
              sum.add(
                item.amount.mul(item.kind === 'RECEIPT_ALLOCATION' ? 1 : -1),
              ),
            new Prisma.Decimal(0),
          );
          if (
            !net.isZero() ||
            transfers.some((item) => item.journal?.status !== 'POSTED')
          )
            v.rule(
              'ابتدا همه تخصیص‌های دریافت را برگشت دهید و اسناد تخصیص و برگشت را ثبت نهایی کنید.',
            );
        }
        await assertSalesContractJournalReversible(tx, journal.id);
        if (journal.status !== 'POSTED')
          v.rule('فقط سند قطعی برگشت داده می‌شود.');
        if (
          await tx.accountingJournal.findUnique({ where: { reversalOfId: id } })
        )
          v.rule('سند برگشتی قبلاً ایجاد شده است.');
        const periodId = v.uuid(p.periodId)!,
          documentDate = v.date(p.documentDate)!;
        const period = await tx.accountingPeriod.findFirst({
          where: { id: periodId, bookId, status: 'OPEN' },
        });
        if (
          !period ||
          documentDate < period.startDate ||
          documentDate > period.endDate
        )
          v.rule('تاریخ برگشت باید در دوره باز باشد.');
        const reversal = await tx.accountingJournal.create({
          data: {
            bookId,
            periodId,
            documentDate,
            typeId: journal.typeId,
            makerId: actor.userId,
            description: v.text(p.reason, 2000),
            reversalOfId: id,
            sourceKey: `REVERSE:${id}`,
            attributes: { reversalSourceKey: journal.sourceKey ?? '' },
            lines: {
              create: journal.lines.map((row) => ({
                position: row.position,
                accountId: row.accountId,
                ...lineDetails(row),
                description: row.description,
                debit: row.credit,
                credit: row.debit,
                currency: row.currency,
                foreignAmount: row.foreignAmount,
                rate: row.rate,
                fxSnapshotId: row.fxSnapshotId,
                reportingFxSnapshotId: row.reportingFxSnapshotId,
                reportingCurrency: row.reportingCurrency,
                reportingRate: row.reportingRate,
                reportingAmount: row.reportingAmount,
                attributes: json(row.attributes),
              })),
            },
          },
          include: journalInclude,
        });
        stateEvents.push({
          journalId: reversal.id,
          eventType: 'CREATE',
          fromStatus: null,
          toStatus: reversal.status,
          journalVersion: reversal.version,
          newPeriodId: reversal.periodId,
          newDocumentDate: reversal.documentDate,
          reason: v.text(p.reason, 2000),
        });
        return reversal;
      }
      if (
        journal.status !==
        (action === 'submit'
          ? 'DRAFT'
          : action === 'approve'
            ? 'PENDING_APPROVAL'
            : 'APPROVED')
      )
        v.rule('وضعیت سند برای این عملیات معتبر نیست.');
      const warnings = await this.validatePosting(tx, book, journal);
      const policy = await this.approvalPolicy(tx, book, journal);
      if (
        action === 'approve' &&
        !actor.permissions.includes('finance.journal.approve')
      )
        throw new ForbiddenException();
      if (
        action === 'post' &&
        (v.attributes(journal.attributes).approvalPolicyId !== policy.id ||
          v.attributes(journal.attributes).approvalPolicyVersion !==
            String(policy.version))
      )
        v.rule('قاعده تأیید سند تغییر کرده است؛ سند دوباره تأیید شود.');

      let selfApprovalId = journal.selfApprovalId;
      if (action === 'approve') {
        selfApprovalId = null;
        if (journal.makerId === actor.userId) {
          if (v.attributes(policy.attributes).allowSelfApproval !== true)
            v.rule('ایجادکننده نمی‌تواند سند خودش را تأیید کند.');
          const evidence = await tx.accountingSelfApproval.create({
            data: {
              journalId: journal.id,
              actorId: actor.userId,
              policyId: policy.id,
              policyVersion: policy.version,
            },
          });
          selfApprovalId = evidence.id;
        }
      }
      if (
        action === 'post' &&
        (!journal.approverId ||
          (journal.approverId === journal.makerId &&
            (!selfApprovalId ||
              v.attributes(policy.attributes).allowSelfApproval !== true)))
      )
        v.rule('تأیید مستقل سند لازم است.');
      let number: number | null = journal.number;
      if (action === 'post' && number === null) {
        const current = await tx.accountingBook.update({
          where: { id: bookId },
          data: { nextNumber: { increment: 1 } },
        });
        number = current.nextNumber - 1;
      }
      const transitioned = await tx.accountingJournal.update({
        where: { id },
        data: {
          status:
            action === 'submit'
              ? 'PENDING_APPROVAL'
              : action === 'approve'
                ? 'APPROVED'
                : 'POSTED',
          ...(action === 'approve'
            ? {
                approverId: actor.userId,
                selfApprovalId,
                attributes: {
                  ...v.attributes(journal.attributes),
                  approvalPolicyId: policy.id,
                  approvalPolicyVersion: String(policy.version),
                },
              }
            : {}),
          ...(action === 'post' ? { number, postedAt: new Date() } : {}),
          attributes: {
            ...v.attributes(journal.attributes),
            ...(action === 'approve'
              ? {
                  approvalPolicyId: policy.id,
                  approvalPolicyVersion: String(policy.version),
                }
              : {}),
            warnings,
          },
          version: { increment: 1 },
        },
        include: journalInclude,
      });
      stateEvents.push({
        journalId: id,
        eventType: 'STATUS',
        fromStatus: journal.status,
        toStatus: transitioned.status,
        journalVersion: transitioned.version,
        oldPeriodId: journal.periodId,
        newPeriodId: transitioned.periodId,
        oldDocumentDate: journal.documentDate,
        newDocumentDate: transitioned.documentDate,
        reason: v.text(p.reason, 2000) || null,
      });
      return transitioned;
    }
    if (action === 'close-period') {
      const id = v.uuid(p.id)!;
      const period = await tx.accountingPeriod.findFirst({
        where: { id, bookId },
      });
      if (!period) throw new NotFoundException();
      this.version(period.version, expected);
      if (period.status !== 'OPEN') v.rule('دوره قبلاً بسته شده است.');
      if (
        await tx.accountingJournal.count({
          where: {
            periodId: id,
            status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'] },
          },
        })
      )
        v.rule('اسناد نهایی‌نشده دوره را تعیین تکلیف کنید.');
      const balances = await tx.accountingJournalLine.groupBy({
        by: ['accountId'],
        where: { journal: { bookId, periodId: id, status: 'POSTED' } },
        _sum: { debit: true, credit: true },
      });
      for (const row of balances) {
        const account = row.accountId
          ? await tx.accountingAccount.findUnique({
              where: { id: row.accountId },
            })
          : null;
        if (
          account &&
          (!account.permanent ||
            v.attributes(account.attributes).zeroBalanceAtClose === true) &&
          DecimalValue.parse(row._sum.debit?.toString() ?? '0').compare(
            DecimalValue.parse(row._sum.credit?.toString() ?? '0'),
          ) !== 0
        )
          v.rule('حساب موقت یا حساب کنترل‌شده مانده غیرصفر دارد.');
      }
      if (
        !(await tx.accountingJournal.findFirst({
          where: {
            bookId,
            periodId: id,
            status: 'POSTED',
            sourceKey: `FINAL:${id}`,
          },
        }))
      ) {
        const outstanding = await tx.$queryRaw<{ present: number }[]>`
          SELECT 1 AS present FROM accounting_journal_lines l JOIN accounting_journals j ON j.id=l."journalId"
          WHERE j."bookId"=${bookId}::uuid AND j."periodId"=${id}::uuid AND j.status='POSTED'
          GROUP BY l."accountId",${journalDetailSql},l.currency,l."fxSnapshotId",l.rate,l.attributes->>'valuationCurrency',l.attributes->>'trackingNumber',l.attributes->>'trackingDate'
          HAVING SUM(l.debit-l.credit)<>0 OR COALESCE(SUM(CASE WHEN l.debit>0 THEN l."foreignAmount" ELSE -l."foreignAmount" END),0)<>0 LIMIT 1`;
        if (outstanding.length)
          v.rule('اختتامیه قطعی برای بستن دوره دارای مانده لازم است.');
      }
      return tx.accountingPeriod.update({
        where: { id },
        data: { status: 'CLOSED', version: { increment: 1 } },
      });
    }
    v.invalid('عملیات حسابداری ناشناخته است.');
  }
  private async references(
    tx: Tx,
    bookId: string,
    rows: ReturnType<typeof v.lines>,
  ) {
    const fxIds = [
      ...new Set(rows.flatMap((r) => (r.fxSnapshotId ? [r.fxSnapshotId] : []))),
    ];
    if (
      (await tx.accountingFxSnapshot.count({
        where: { id: { in: fxIds }, bookId },
      })) !== fxIds.length
    )
      v.rule('نرخ ارز متعلق به این دفتر نیست.');
    const accounts = [
        ...new Set(rows.flatMap((r) => (r.accountId ? [r.accountId] : []))),
      ],
      details = [...new Set(rows.flatMap((r) => detailIds(r)))];
    if (
      (await tx.accountingAccount.count({
        where: { id: { in: accounts }, bookId },
      })) !== accounts.length ||
      (await tx.accountingDetail.count({
        where: { id: { in: details }, bookId },
      })) !== details.length
    )
      v.rule('حساب یا تفصیلی متعلق به این دفتر نیست.');
  }
  private async validatePosting(
    tx: Tx,
    book: Prisma.AccountingBookGetPayload<object>,
    journal: Prisma.AccountingJournalGetPayload<{
      include: typeof journalInclude;
    }>,
  ) {
    const endAttributes = v.attributes(journal.attributes);
    const workflowContext = await workflowPostingContext(tx, book, journal);
    let financialValuationAt: Date | null = workflowContext.at;
    let allocationCarry = false;
    if (endAttributes.financialEventId) {
      const event = await tx.financeAccountingEvent.findFirst({
        where: {
          id: String(endAttributes.financialEventId),
          sourceKey: journal.sourceKey ?? '',
        },
      });
      if (!event) v.rule('مبنای رویداد مالی سند پیدا نشد.');
      if (companyKinds.includes(event.kind))
        await requireSourceBook(tx, event.id, book.id);
      else if (event.branchId !== book.branchId)
        v.rule('شعبه سند با رویداد سازگار نیست.');
      await validatePurchaseRevision(tx, event);
      await validateSalesContractAccountingSource(tx, event);
      await validateSalesContractAccounts(
        tx,
        event,
        book.id,
        journal.lines.find((l) => l.debit.gt(0))?.accountId ?? '',
        journal.lines.find((l) => l.credit.gt(0))?.accountId ?? '',
      );
      if (
        event.kind === SALES_CONTRACT_EVENT ||
        event.kind === 'TICKET_PAYABLE' ||
        event.kind === 'RESERVATION_PAYABLE'
      ) {
        const debit = journal.lines.find((l) => l.debit.gt(0));
        const credit = journal.lines.find((l) => l.credit.gt(0));
        if (
          journal.lines.length !== 2 ||
          !debit ||
          !credit ||
          !debit.credit.isZero() ||
          !credit.debit.isZero() ||
          (event.currency === book.baseCurrency
            ? !debit.debit.eq(event.amount) || !credit.credit.eq(event.amount)
            : !debit.foreignAmount?.eq(event.amount) ||
              !credit.foreignAmount?.eq(event.amount) ||
              debit.currency !== event.currency ||
              credit.currency !== event.currency)
        )
          v.rule('اقلام تعهد باید دقیقاً با مبلغ و ارز مبدأ منطبق باشند.');
      }
      financialValuationAt = event.occurredAt;
      if (isReceiptAllocation(event.kind)) {
        if (!event.basisEventId) v.rule('مبنای تخصیص سند یافت نشد.');
        const original = await tx.financeAccountingEvent.findFirst({
          where: { id: event.basisEventId, branchId: book.branchId },
        });
        if (!original) v.rule('دریافت اصلی سند یافت نشد.');
        const basis = await postedReceiptBasis(
          tx,
          original.recordId,
          book.branchId,
          false,
        );
        if (basis.journal.bookId !== book.id)
          v.rule('دفتر تخصیص با سند دریافت یکسان نیست.');
        const expectedLines = receiptAllocationLines(event, basis);
        if (
          journal.lines.length !== expectedLines.length ||
          expectedLines.some((line, index) => {
            const actual = journal.lines[index]!;
            return (
              actual.accountId !== line.accountId ||
              detailFields.some(
                (field) => (actual[field] ?? null) !== (line[field] ?? null),
              ) ||
              actual.debit.toString() !== line.debit ||
              actual.credit.toString() !== line.credit ||
              actual.currency !== (line.currency ?? null) ||
              actual.foreignAmount?.toString() !== line.foreignAmount ||
              actual.rate?.toString() !== line.rate ||
              actual.fxSnapshotId !== (line.fxSnapshotId ?? null) ||
              v.attributes(actual.attributes).trackingNumber !==
                line.attributes.trackingNumber ||
              v.attributes(actual.attributes).trackingDate !==
                line.attributes.trackingDate
            );
          })
        )
          v.rule(
            'اقلام تخصیص باید دقیقاً با مبنای دریافت و مبلغ دفتری ثبت‌شده منطبق باشند.',
          );
        allocationCarry = true;
        financialValuationAt = basis.event.occurredAt;
      }
    }
    const historicalHeader =
      allocationCarry ||
      (!!journal.sourceKey &&
        /^(OPEN|CLOSE|FINAL|NATURE|REVERSE):/.test(journal.sourceKey) &&
        (endAttributes.fxCarryPolicy === 'HISTORICAL_LOTS' ||
          !!journal.reversalOfId));
    if (endAttributes.sourceJournalChecksum && endAttributes.sourcePeriodId) {
      const basis = await tx.accountingJournal.findMany({
        where: {
          bookId: book.id,
          periodId: String(endAttributes.sourcePeriodId),
          id: { not: journal.id },
          status: { not: 'CANCELLED' },
        },
        select: { id: true, version: true, status: true },
        orderBy: { id: 'asc' },
      });
      const accounts = await tx.accountingAccount.findMany({
        where: { bookId: book.id },
        orderBy: { id: 'asc' },
      });
      if (
        createHash('sha256').update(JSON.stringify(basis)).digest('hex') !==
          endAttributes.sourceJournalChecksum ||
        createHash('sha256')
          .update(JSON.stringify(canonical(accounts)))
          .digest('hex') !== endAttributes.sourceAccountChecksum
      )
        v.rule(
          'مبنای سند پایان سال تغییر کرده است؛ سند را لغو و دوباره محاسبه کنید.',
        );
      if (endAttributes.templateId) {
        const template = await tx.accountingTemplate.findFirst({
          where: {
            id: String(endAttributes.templateId),
            bookId: book.id,
            active: true,
          },
        });
        if (
          !template ||
          String(template.version) !== endAttributes.templateVersion
        )
          v.rule('الگوی مبنای سند پایان سال تغییر کرده است.');
      }
    }
    if (journal.sourceKey?.startsWith('REVALUE:')) {
      const attrs = v.attributes(journal.attributes);
      if (attrs.revaluationSourceChecksum) {
        const preview = await sourceRevaluationPreview(
          tx,
          book,
          {
            templateId: attrs.revaluationTemplateId,
            asOf: attrs.revaluationAsOf,
            currency: attrs.revaluationCurrency,
            rateId: attrs.revaluationRateId,
            description: journal.description,
            descriptionEn: attrs.descriptionEn,
            auxiliaryNumber: attrs.auxiliaryNumber,
          },
          await accountingCurrencies(this.master),
          journal.id,
        );
        if (preview.checksum !== attrs.revaluationSourceChecksum)
          v.rule(
            'مانده، الگو یا نرخ مبنای تسعیر تغییر کرده است؛ سند را لغو و دوباره محاسبه کنید.',
          );
      } else {
        const basis = await this.revaluationBasis(
          tx,
          book,
          journal.periodId!,
          String(attrs.asOf),
        );
        if (basis.checksum !== attrs.basisChecksum)
          v.rule(
            'مانده‌های مبنای تسعیر تغییر کرده‌اند؛ سند را لغو و پیش‌نمایش جدید تهیه کنید.',
          );
      }
    }
    if (!book.active || !book.allowsPosting)
      v.rule('دفتر اجازه ثبت سند ندارد.');
    const period = journal.periodId
      ? await tx.accountingPeriod.findFirst({
          where: { id: journal.periodId, bookId: book.id, status: 'OPEN' },
        })
      : null;
    if (
      !period ||
      !journal.documentDate ||
      journal.documentDate < period.startDate ||
      journal.documentDate > period.endDate
    )
      v.rule('تاریخ سند باید داخل دوره باز باشد.');
    if (
      !journal.sourceKey?.startsWith('FINAL:') &&
      (await tx.accountingJournal.findFirst({
        where: {
          bookId: book.id,
          periodId: period.id,
          status: 'POSTED',
          sourceKey: `FINAL:${period.id}`,
        },
      }))
    )
      v.rule('پس از اختتامیه قطعی، ثبت سند در دوره مبدأ مجاز نیست.');
    if (
      !journal.typeId ||
      !(await tx.accountingConfiguration.findFirst({
        where: {
          id: journal.typeId,
          bookId: book.id,
          kind: 'voucher-types',
          active: true,
        },
      }))
    )
      v.rule('نوع سند فعال انتخاب کنید.');
    const sourceDocument =
      v.attributes(journal.attributes).sourceForm === 'rahkaran-documents-v1';
    if (
      (!sourceDocument && journal.description.trim().length < 3) ||
      journal.lines.length < 2
    )
      v.rule('شرح و حداقل دو ردیف کامل لازم است.');
    const rows = journal.lines.map((row) => ({
      ...row,
      debit: row.debit.toString(),
      credit: row.credit.toString(),
    }));
    if (!v.totals(rows).balanced)
      v.rule('جمع بدهکار و بستانکار باید برابر و غیرصفر باشد.');
    if (
      !journal.reversalOfId &&
      rows.some((row) => row.reportingFxSnapshotId)
    ) {
      const reporting: JournalReportingLine[] = rows
        .filter((row) => row.reportingFxSnapshotId)
        .map((row) => ({
          accountId: row.accountId,
          debit: row.debit,
          credit: row.credit,
          reportingFxSnapshotId: row.reportingFxSnapshotId,
        }));
      await resolveJournalReportingAmounts(
        tx,
        book.id,
        book.baseCurrency,
        journal.documentDate,
        reporting,
      );
      const stored = rows.filter((row) => row.reportingFxSnapshotId);
      for (const [index, calculated] of reporting.entries()) {
        const original = stored[index]!;
        if (
          original.reportingCurrency !== calculated.reportingCurrency ||
          original.reportingRate?.toFixed() !== calculated.reportingRate ||
          original.reportingAmount?.toFixed() !== calculated.reportingAmount
        )
          v.rule('معادل ارز مبنای ذخیره‌شده با نرخ مصوب ردیف مطابقت ندارد.');
      }
    }
    const warnings: string[] = [];
    const checkedNature = new Set<string>();
    for (const row of rows) {
      if (sourceDocument && !row.description.trim())
        v.rule('شرح همه اقلام سند برای ثبت موقت لازم است.');
      const account = row.accountId
        ? await tx.accountingAccount.findFirst({
            where: {
              id: row.accountId,
              bookId: book.id,
              active: true,
              level: 'SUBSIDIARY',
            },
          })
        : null;
      if (!account || (row.debit === '0') === (row.credit === '0'))
        v.rule('هر ردیف یک حساب معین فعال و فقط یک سمت مبلغ مثبت لازم دارد.');
      const accountAttrs = v.attributes(account.attributes);
      if (accountAttrs.traceable === true) {
        v.text(v.attributes(row.attributes).trackingNumber, 160, true);
        v.date(v.attributes(row.attributes).trackingDate);
      }
      if (
        account.nature !== 'ANY' &&
        ['WARN', 'BLOCK'].includes(String(accountAttrs.natureControl))
      ) {
        const detailTypes: Record<string, string> = {};
        if (accountAttrs.natureControlScope === 'SELECTED_DETAIL') {
          const ids = detailIds(row);
          for (const detail of await tx.accountingDetail.findMany({
            where: { bookId: book.id, id: { in: ids } },
            select: { id: true, typeId: true },
          }))
            detailTypes[detail.id] = detail.typeId;
        }
        for (const dimensions of accountControlFilters(
          accountAttrs,
          row,
          detailTypes,
        )) {
          const checkKey = `${account.id}:${JSON.stringify(dimensions)}`;
          if (checkedNature.has(checkKey)) continue;
          checkedNature.add(checkKey);
          const sums = await tx.accountingJournalLine.aggregate({
            where: {
              accountId: account.id,
              ...dimensions,
              journal: {
                bookId: book.id,
                periodId: journal.periodId,
                status: 'POSTED',
                documentDate: { lte: journal.documentDate },
              },
            },
            _sum: { debit: true, credit: true },
          });
          const projected = rows
            .filter(
              (r) =>
                r.accountId === account.id &&
                Object.entries(dimensions).every(
                  ([key, value]) => r[key as AccountingDetailField] === value,
                ),
            )
            .reduce(
              (a, r) =>
                a
                  .add(DecimalValue.parse(r.debit))
                  .subtract(DecimalValue.parse(r.credit)),
              DecimalValue.parse(sums._sum.debit?.toString() ?? '0').subtract(
                DecimalValue.parse(sums._sum.credit?.toString() ?? '0'),
              ),
            );
          if (
            !projected.isZero &&
            (account.nature === 'DEBIT'
              ? projected.isNegative
              : !projected.isNegative)
          ) {
            const message = `مانده حساب ${account.code} خلاف ماهیت تعیین‌شده است.`;
            if (accountAttrs.natureControl === 'BLOCK') v.rule(message);
            warnings.push(message);
          }
        }
      }
      for (const n of accountingDetailLevels) {
        const id = row[`detail${n}Id`];
        const attrs = accountAttrs;
        if (
          attrs[`detail${n}Required`] === true &&
          !id &&
          !journal.reversalOfId
        )
          v.rule(`تفصیلی سطح ${n} لازم است.`);
        if (id && !journal.reversalOfId) {
          if (!isAccountingDetailLevelEnabled(attrs, n))
            v.rule(`تفصیلی سطح ${n} برای این حساب فعال نیست.`);
          const detail = await tx.accountingDetail.findFirst({
            where: { id, bookId: book.id, active: true },
          });
          if (
            !detail ||
            (n > 6 &&
              !accountingDetailTypeIds(attrs, n).includes(detail.typeId)) ||
            (attrs[`detail${n}TypeId`] &&
              detail.typeId !== attrs[`detail${n}TypeId`]) ||
            (Array.isArray(attrs[`detail${n}TypeIds`]) &&
              (attrs[`detail${n}TypeIds`] as string[]).length > 0 &&
              !(attrs[`detail${n}TypeIds`] as string[]).includes(detail.typeId))
          )
            v.rule('تفصیلی با قواعد حساب سازگار نیست.');
        }
      }
      if (
        row.fxSnapshotId &&
        (!row.currency || row.currency === book.baseCurrency)
      ) {
        if (
          !historicalHeader &&
          !journal.sourceKey?.startsWith('REVALUE:') &&
          !(
            journal.reversalOfId &&
            String(
              v.attributes(journal.attributes).reversalSourceKey,
            ).startsWith('REVALUE:')
          )
        )
          v.rule('نرخ ارز باید به ردیف ارزی مربوط باشد.');
        const fx = await tx.accountingFxSnapshot.findFirst({
          where: {
            id: row.fxSnapshotId,
            bookId: book.id,
            status: 'APPROVED',
            currency: String(v.attributes(row.attributes).valuationCurrency),
          },
        });
        if (
          !fx ||
          (!historicalHeader &&
            !journal.reversalOfId &&
            (fx.validFrom > new Date() || fx.validTo < new Date()))
        )
          v.rule('نرخ تسعیر دیگر معتبر نیست.');
      }
      if (row.currency && row.currency !== book.baseCurrency) {
        const historicalCarry =
          workflowContext.carryAccounts.includes(row.accountId!) ||
          allocationCarry ||
          (!!journal.sourceKey &&
            /^(OPEN|CLOSE|FINAL|NATURE|REVERSE):/.test(journal.sourceKey) &&
            (v.attributes(journal.attributes).fxCarryPolicy ===
              'HISTORICAL_LOTS' ||
              !!journal.reversalOfId));
        if (!v.attributes(account.attributes).multiCurrency)
          v.rule('حساب ویژگی ارزی ندارد.');
        const fx = row.fxSnapshotId
          ? await tx.accountingFxSnapshot.findFirst({
              where: {
                id: row.fxSnapshotId,
                bookId: book.id,
                currency: row.currency,
                status: 'APPROVED',
              },
            })
          : null;
        const valuationAt = journal.sourceKey?.startsWith('DAILY:')
          ? new Date(String(v.attributes(row.attributes).sourceOccurredAt))
          : (financialValuationAt ??
            (journal.sourceKey
              ? new Date()
              : new Date(String(journal.documentDate))));
        if (
          !fx ||
          !fx.approverId ||
          fx.makerId === fx.approverId ||
          (!historicalCarry &&
            (!Number.isFinite(valuationAt.getTime()) ||
              (journal.sourceKey || financialValuationAt
                ? fx.validFrom > valuationAt
                : fx.validFrom.toISOString().slice(0, 10) >
                  String(journal.documentDate)) ||
              fx.validTo < valuationAt)) ||
          !row.foreignAmount ||
          !row.rate ||
          fx.rate.toString() !== row.rate.toString()
        )
          v.rule('نرخ مصوب معتبر و مبلغ ارزی لازم است.');
        const policy =
          !journal.sourceKey && fx.currencyPolicy
            ? v.object(fx.currencyPolicy)
            : null;
        const foreign = DecimalValue.parse(row.foreignAmount.toString());
        if (
          policy &&
          foreign
            .round(Number(policy.foreignDigits), 'DOWN')
            .compare(foreign) !== 0
        )
          v.rule('تعداد اعشار مبلغ ارزی بیشتر از دقت ارز است.');
        const product = foreign.multiply(
          DecimalValue.parse(fx.rate.toString()),
        );
        const expectedAmount = product.round(
          policy
            ? Number(policy.baseDigits)
            : book.baseCurrency === 'IRR'
              ? 0
              : 2,
          policy?.rounding === 'DOWN'
            ? 'DOWN'
            : policy?.rounding === 'UP'
              ? 'UP'
              : book.baseCurrency === 'IRR'
                ? 'HALF_UP'
                : 'HALF_EVEN',
        );
        if (
          !historicalCarry &&
          expectedAmount.compare(
            DecimalValue.parse(row.debit === '0' ? row.credit : row.debit),
          ) !== 0
        )
          v.rule('مبلغ پایه با مبلغ ارزی و نرخ مصوب مطابقت ندارد.');
      }
      const amount = DecimalValue.parse(
        row.debit === '0' ? row.credit : row.debit,
      );
      if (
        book.baseCurrency === 'IRR' &&
        amount.round(0, 'HALF_UP').compare(amount) !== 0
      )
        v.rule('مبلغ ریالی باید عدد صحیح باشد.');
    }
    return warnings;
  }
  private async receiptAllocationJournal(
    tx: Tx,
    book: Prisma.AccountingBookGetPayload<object>,
    event: Prisma.FinanceAccountingEventGetPayload<object>,
    p: Record<string, unknown>,
    expected: number | undefined,
    actor: AuthenticatedActor,
    stateEvents: BufferedStateEvent[],
  ) {
    this.require(actor, 'finance.receipt.approve');
    if (!event.basisEventId) v.rule('مبنای تخصیص یافت نشد.');
    const original = await tx.financeAccountingEvent.findFirst({
      where: { id: event.basisEventId, branchId: book.branchId },
    });
    if (!original) v.rule('دریافت اصلی تخصیص یافت نشد.');
    const basis = await postedReceiptBasis(
      tx,
      original.recordId,
      book.branchId,
      false,
    );
    if (basis.journal.bookId !== book.id)
      v.rule('تخصیص باید در دفتر سند دریافت اصلی ثبت شود.');
    const previous = event.journalId
      ? await tx.accountingJournal.findUniqueOrThrow({
          where: { id: event.journalId },
          include: journalInclude,
        })
      : null;
    if (previous && p.rebuild !== true) return previous;
    if (previous) {
      this.version(previous.version, expected);
      if (previous.status !== 'DRAFT')
        v.rule('فقط پیش‌نویس تخصیص قابل بازسازی است.');
    }
    const operationDate = financialDate(event.occurredAt),
      documentDate =
        v.date(p.documentDate, true) ?? previous?.documentDate ?? operationDate;
    const reason =
      documentDate === operationDate
        ? ''
        : v.text(p.latePostingReason, 500) ||
          String(
            v.attributes(previous?.attributes ?? {}).latePostingReason ?? '',
          );
    if (
      documentDate < operationDate ||
      (documentDate !== operationDate && reason.length < 10)
    )
      v.rule(
        'تاریخ تخصیص نباید پیش از عملیات باشد و ثبت دیرهنگام به علت نیاز دارد.',
      );
    const periods = await tx.accountingPeriod.findMany({
      where: {
        bookId: book.id,
        status: 'OPEN',
        startDate: { lte: documentDate },
        endDate: { gte: documentDate },
        ...(p.periodId ? { id: v.uuid(p.periodId)! } : {}),
      },
    });
    if (periods.length !== 1)
      v.rule('برای تاریخ تخصیص باید دقیقاً یک دوره باز انتخاب شود.');
    const lines = receiptAllocationLines(event, basis);
    const created = (await this.execute(
      tx,
      book,
      'journal-save',
      {
        ...(previous ? { id: previous.id } : {}),
        periodId: periods[0]!.id,
        typeId: basis.journal.typeId,
        documentDate,
        sourceKey: event.sourceKey,
        description: accountingFinancialEventLabels[event.kind],
        reference: event.reference,
        attributes: {
          ...resetApprovalAttributes(previous?.attributes ?? {}),
          financialEventId: event.id,
          receiptBasisEventId: basis.event.id,
          fxCarryPolicy: 'RECEIPT_ALLOCATION_CARRY',
          sourceOccurredAt: event.occurredAt.toISOString(),
          latePostingReason: reason,
          source: event.source,
          recordId: event.recordId,
          sourceRequestId: event.requestId,
          sourceAmount: event.amount.toString(),
          sourceCurrency: event.currency,
        },
        lines,
      },
      previous?.version,
      actor,
      true,
      stateEvents,
      !!previous,
    )) as { id: string };
    const journal = await tx.accountingJournal.findUniqueOrThrow({
      where: { id: created.id },
      include: journalInclude,
    });
    await this.validatePosting(tx, book, journal);
    await tx.financeAccountingEvent.update({
      where: { id: event.id },
      data: { journalId: journal.id, lastError: null, attemptedAt: new Date() },
    });
    return journal;
  }

  private async approvalPolicy(
    tx: Tx,
    book: Prisma.AccountingBookGetPayload<object>,
    journal: Prisma.AccountingJournalGetPayload<{
      include: typeof journalInclude;
    }>,
  ) {
    const amount = DecimalValue.parse(
      v.totals(
        journal.lines.map((l) => ({
          debit: l.debit.toString(),
          credit: l.credit.toString(),
        })),
      ).debit,
    );
    const policies = await tx.accountingConfiguration.findMany({
      where: { bookId: book.id, kind: 'approval-policies', active: true },
    });
    const matching = policies.filter((policy) => {
      const a = v.attributes(policy.attributes);
      return (
        a.currency === book.baseCurrency &&
        a.permission === 'finance.journal.approve' &&
        amount.compare(DecimalValue.parse(String(a.minAmount))) >= 0 &&
        (!a.maxAmount ||
          amount.compare(DecimalValue.parse(String(a.maxAmount))) <= 0)
      );
    });
    if (matching.length !== 1)
      v.rule('دقیقاً یک قاعده فعال تأیید باید مبلغ و ارز این سند را پوشش دهد.');
    return matching[0]!;
  }
  private async revaluationBasis(
    tx: Tx,
    book: Prisma.AccountingBookGetPayload<object>,
    periodId: string,
    asOf: string,
  ) {
    const period = await tx.accountingPeriod.findFirst({
      where: { id: periodId, bookId: book.id, status: 'OPEN' },
    });
    if (!period || asOf < period.startDate || asOf > period.endDate)
      v.rule('تاریخ تسعیر باید در دوره باز باشد.');
    const accounts = await tx.accountingAccount.findMany({
        where: { bookId: book.id, active: true, level: 'SUBSIDIARY' },
      }),
      eligible = new Set(
        accounts
          .filter((a) => v.attributes(a.attributes).revaluable === true)
          .map((a) => a.id),
      );
    const values = await tx.$queryRaw<
      (AccountingDetailIds & {
        accountId: string;
        detail4Id: string | null;
        detail5Id: string | null;
        detail6Id: string | null;
        currency: string | null;
        quantity: Prisma.Decimal | null;
        base: Prisma.Decimal;
      })[]
    >`
      SELECT l."accountId",${journalDetailSql},
        CASE WHEN j."sourceKey" LIKE 'REVALUE:%' OR j."sourceKey" LIKE 'OPEN:%' OR j."sourceKey" LIKE 'CLOSE:%' OR j."sourceKey" LIKE 'FINAL:%' OR j."sourceKey" LIKE 'NATURE:%' OR j."sourceKey" LIKE 'REVERSE:%' OR j."sourceKey" LIKE 'WORKFLOW:%' THEN COALESCE(l.attributes->>'valuationCurrency',l.currency) ELSE l.currency END AS currency,
        SUM(CASE WHEN l.currency<>${book.baseCurrency} THEN CASE WHEN l.debit>0 THEN l."foreignAmount" ELSE -l."foreignAmount" END ELSE 0 END) AS quantity,
        SUM(l.debit-l.credit) AS base
      FROM accounting_journal_lines l JOIN accounting_journals j ON j.id=l."journalId"
      WHERE j."bookId"=${book.id}::uuid AND j."periodId"=${periodId}::uuid AND j.status='POSTED' AND j."documentDate"<=${asOf}
      GROUP BY l."accountId",${journalDetailSql},CASE WHEN j."sourceKey" LIKE 'REVALUE:%' OR j."sourceKey" LIKE 'OPEN:%' OR j."sourceKey" LIKE 'CLOSE:%' OR j."sourceKey" LIKE 'FINAL:%' OR j."sourceKey" LIKE 'NATURE:%' OR j."sourceKey" LIKE 'REVERSE:%' OR j."sourceKey" LIKE 'WORKFLOW:%' THEN COALESCE(l.attributes->>'valuationCurrency',l.currency) ELSE l.currency END`;
    const rows = values
      .filter(
        (r) =>
          eligible.has(r.accountId) &&
          r.currency &&
          r.currency !== book.baseCurrency,
      )
      .map((r) => ({
        accountId: r.accountId,
        ...lineDetails(r),
        currency: r.currency!,
        quantity: r.quantity?.toString() ?? '0',
        base: r.base.toString(),
      }))
      .sort((a, b) =>
        JSON.stringify([
          a.accountId,
          ...detailFields.map((field) => a[field]),
          a.currency,
        ]).localeCompare(
          JSON.stringify([
            b.accountId,
            ...detailFields.map((field) => b[field]),
            b.currency,
          ]),
        ),
      );
    if (rows.length > 200)
      v.rule('تسعیر هر اجرا حداکثر ۲۰۰ مانده تفصیلی را پشتیبانی می‌کند.');
    return {
      rows,
      checksum: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    };
  }
  async sourceHistory(
    bookId: string,
    query: Record<string, string>,
    actor: AuthenticatedActor,
  ) {
    this.require(actor);
    const book = await this.book(this.database.client, bookId, actor);
    if (!this.finance) v.rule('منبع مالی در دسترس نیست.');
    const result = await this.finance.history(query, {
      ...actor,
      branchIds: [book.branchId],
    });
    const journals = await this.database.client.accountingJournal.findMany({
      where: {
        bookId,
        sourceKey: { in: result.items.map((i) => `${i.source}:${i.id}`) },
      },
      select: { id: true, sourceKey: true, status: true, number: true },
    });
    return {
      ...result,
      items: result.items.map((item) => ({
        ...item,
        accounting: item.references
          ? (item.references.journals.find((j) => j.bookId === bookId) ?? null)
          : (journals.find(
              (j) => j.sourceKey === `${item.source}:${item.id}`,
            ) ?? null),
      })),
    };
  }
  async readJournal(
    bookId: string,
    journalId: string,
    actor: AuthenticatedActor,
  ) {
    this.require(actor);
    await this.book(this.database.client, bookId, actor);
    return readAccountingJournal(
      this.database.client,
      bookId,
      v.uuid(journalId)!,
    );
  }

  async journalForExport(
    bookId: string,
    journalId: string,
    periodId: string,
    actor: AuthenticatedActor,
  ) {
    this.require(actor, 'finance.export');
    this.require(actor);
    const period = this.fiscal?.assertPeriod(bookId, periodId);
    if (!period || this.fiscal?.current()?.actorId !== actor.userId)
      throw new ForbiddenException();
    return this.database.client.$transaction(
      async (tx) => {
        await this.book(tx, bookId, actor);
        const journal = await tx.accountingJournal.findFirst({
          where: { id: v.uuid(journalId)!, bookId, periodId: period.id },
          select: { id: true, _count: { select: { lines: true } } },
        });
        if (!journal) throw new NotFoundException();
        if (journal._count.lines > 2000)
          v.invalid('خروجی سند بیش از ۲۰۰۰ آرتیکل نیازمند پردازش حجیم است.');
        return readAccountingJournal(tx, bookId, journal.id);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async journalEvents(
    bookId: string,
    journalId: string,
    actor: AuthenticatedActor,
  ) {
    this.require(actor);
    await this.book(this.database.client, bookId, actor);
    const journal = await this.database.client.accountingJournal.findFirst({
      where: {
        id: v.uuid(journalId)!,
        bookId,
        ...(this.fiscal?.current()
          ? { periodId: this.fiscal.require(bookId)!.id }
          : {}),
      },
      select: {
        id: true,
        status: true,
        financialWorkflow: {
          select: { id: true, kind: true, reference: true, createdAt: true },
        },
      },
    });
    if (!journal) throw new NotFoundException();
    const events =
      await this.database.client.accountingJournalStateEvent.findMany({
        where: { bookId, journalId },
        orderBy: [
          { occurredAt: 'asc' },
          { commandId: 'asc' },
          { sequence: 'asc' },
        ],
      });
    const names = new Map(
      (
        await this.identity.displayNames(
          events.map((event) => event.actorId),
          actor.branchIds,
        )
      ).map((user) => [user.id, user.displayName]),
    );
    return {
      workflow: journal.financialWorkflow,
      events: events.map((event) => ({
        ...event,
        actorName: names.get(event.actorId) ?? null,
      })),
      historicalGap:
        journal.status === 'CANCELLED' &&
        !events.some((event) => event.toStatus === 'CANCELLED'),
    };
  }
  private async reportPeriod(
    tx: Tx,
    bookId: string,
    query: Record<string, string>,
  ) {
    query = this.fiscal?.query(bookId, query) ?? query;
    const reference = query.to
      ? v.date(query.to)!
      : query.from
        ? v.date(query.from)!
        : new Date().toISOString().slice(0, 10);
    const period = query.periodId
      ? await tx.accountingPeriod.findFirst({
          where: { id: v.uuid(query.periodId)!, bookId },
        })
      : await tx.accountingPeriod.findFirst({
          where: {
            bookId,
            startDate: { lte: reference },
            endDate: { gte: reference },
          },
        });
    const selected =
      period ??
      (!query.periodId
        ? await tx.accountingPeriod.findFirst({
            where: { bookId },
            orderBy: { startDate: 'desc' },
          })
        : null);
    if (!selected) v.rule('دوره مالی گزارش را انتخاب کنید.');
    const from = query.from ? v.date(query.from)! : selected.startDate,
      to = query.to ? v.date(query.to)! : selected.endDate;
    if (from > to || from < selected.startDate || to > selected.endDate)
      v.rule('بازه گزارش باید داخل یک دوره مالی باشد.');
    return { period: selected, from, to };
  }
  private postedReportScope(
    bookId: string,
    periodId: string,
    query: Record<string, string>,
  ) {
    const journal = {
      bookId,
      status: 'POSTED',
      periodId,
      ...(query.typeId ? { typeId: v.uuid(query.typeId)! } : {}),
    };
    const detailFilter: Prisma.AccountingJournalLineWhereInput = {};
    for (const n of accountingDetailLevels)
      if (query[`detail${n}Id`])
        detailFilter[`detail${n}Id`] = v.uuid(query[`detail${n}Id`])!;
    return { ...detailFilter, journal };
  }
  async turnover(
    bookId: string,
    query: Record<string, string>,
    actor: AuthenticatedActor,
  ) {
    this.require(actor);
    query = this.fiscal?.query(bookId, query) ?? query;
    return this.database.client.$transaction(
      async (tx) => {
        await this.book(tx, bookId, actor);
        if (query.priorities !== undefined) {
          const { period, from, to } = await this.reportPeriod(
            tx,
            bookId,
            query,
          );
          return readOrderedTurnover(tx, bookId, period.id, from, to, query);
        }
        const accountId = v.uuid(query.accountId)!;
        const account = await tx.accountingAccount.findFirst({
          where: { id: accountId, bookId },
          select: { level: true },
        });
        if (!account) throw new NotFoundException();
        const { period, from, to } = await this.reportPeriod(tx, bookId, query);
        const page = Number(query.page ?? 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
          v.invalid('صفحه معتبر نیست.');
        // Filter by chart relationships in the database, including inactive accounts with historical entries.
        const accountScope =
          account.level === 'SUBSIDIARY'
            ? { accountId }
            : {
                account: {
                  bookId,
                  OR: [
                    { id: accountId },
                    { parentId: accountId },
                    ...(account.level === 'GROUP'
                      ? [{ parent: { bookId, parentId: accountId } }]
                      : []),
                  ],
                },
              };
        const base = {
          ...this.postedReportScope(bookId, period.id, query),
          ...accountScope,
        };
        const where = {
          ...base,
          journal: {
            ...base.journal,
            documentDate: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: to } : {}),
            },
          },
        };
        const aggregate = async (
          filter: Prisma.AccountingJournalLineWhereInput,
        ) => {
          const sum = await tx.accountingJournalLine.aggregate({
            where: filter,
            _sum: { debit: true, credit: true },
          });
          return DecimalValue.parse(sum._sum.debit?.toString() ?? '0').subtract(
            DecimalValue.parse(sum._sum.credit?.toString() ?? '0'),
          );
        };
        const opening = from
          ? await aggregate({
              ...base,
              journal: { ...base.journal, documentDate: { lt: from } },
            })
          : DecimalValue.zero();
        // Prefix aggregation maintains exact running balances across pages without loading all rows.
        const rows = await tx.accountingJournalLine.findMany({
          where,
          select: {
            id: true,
            journalId: true,
            position: true,
            description: true,
            debit: true,
            credit: true,
            journal: {
              select: { number: true, documentDate: true, description: true },
            },
            account: { select: { code: true } },
          },
          orderBy: [
            { journal: { documentDate: 'asc' } },
            { journalId: 'asc' },
            { position: 'asc' },
          ],
          skip: (page - 1) * 30,
          take: 30,
        });
        let balance = opening;
        if (rows[0] && page > 1) {
          const first = rows[0];
          balance = opening.add(
            await aggregate({
              ...where,
              OR: [
                {
                  journal: {
                    ...where.journal,
                    documentDate: {
                      ...(from ? { gte: from } : {}),
                      lt: first.journal.documentDate!,
                    },
                  },
                },
                {
                  journal: {
                    ...where.journal,
                    documentDate: first.journal.documentDate!,
                  },
                  journalId: { lt: first.journalId },
                },
                {
                  journalId: first.journalId,
                  position: { lt: first.position },
                },
              ],
            }),
          );
        }
        const mapped = rows.map((row) => {
          balance = balance
            .add(DecimalValue.parse(row.debit.toString()))
            .subtract(DecimalValue.parse(row.credit.toString()));
          return {
            journalId: row.journalId,
            lineId: row.id,
            accountCode: row.account?.code,
            number: row.journal.number!,
            date: row.journal.documentDate!,
            description: row.description || row.journal.description,
            debit: row.debit.toString(),
            credit: row.credit.toString(),
            balance: balance.toString(),
          };
        });
        return {
          opening: opening.toString(),
          closing: opening.add(await aggregate(where)).toString(),
          page,
          total: await tx.accountingJournalLine.count({ where }),
          rows: mapped,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  private async reportData(
    tx: Tx,
    bookId: string,
    query: Record<string, string>,
  ) {
    const { period, from, to } = await this.reportPeriod(tx, bookId, query);
    // Preserve the existing single-level chart, including unused accounts, for unfiltered base-currency reports.
    const singleChart =
      ['GROUP', 'GENERAL', 'SUBSIDIARY'].includes(query.priorities ?? '') &&
      Object.entries(query).every(
        ([key, value]) =>
          !value ||
          [
            'periodId',
            'from',
            'to',
            'priorities',
            'structure',
            'balanceType',
            'level',
          ].includes(key) ||
          (key === 'amountBasis' && value === 'BASE'),
      );
    if (query.priorities !== undefined && !singleChart)
      return readOrderedBalance(tx, bookId, period.id, from, to, query);
    if (singleChart) query = { ...query, level: query.priorities! };
    const groupId = v.uuid(query.groupId, true),
      group = groupId
        ? await tx.accountingAccountGroup.findFirst({
            where: { id: groupId, bookId },
            include: { members: true },
          })
        : null;
    if (groupId && !group) throw new NotFoundException();
    const groupMembers = group
      ? new Set(group.members.map((member) => member.accountId))
      : null;
    const accounts = await tx.accountingAccount.findMany({
      where: {
        bookId,
        ...(query.activeOnly === 'true' ? { active: true } : {}),
      },
      orderBy: { code: 'asc' },
    });
    const base = this.postedReportScope(bookId, period.id, query);
    const aggregate = async (dateFilter: Prisma.StringNullableFilter) =>
      tx.accountingJournalLine.groupBy({
        by: ['accountId'],
        where: {
          ...base,
          journal: { ...base.journal, documentDate: dateFilter },
        },
        _sum: { debit: true, credit: true },
      });
    const [openingRows, currentRows] = await Promise.all([
      from ? aggregate({ lt: from }) : Promise.resolve([]),
      aggregate({
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      }),
    ]);
    const map = new Map(
      accounts.map((a) => [
        a.id,
        {
          accountId: a.id,
          code: a.code,
          title: a.title,
          level: a.level,
          opening: DecimalValue.zero(),
          priorDebit: DecimalValue.zero(),
          priorCredit: DecimalValue.zero(),
          debit: DecimalValue.zero(),
          credit: DecimalValue.zero(),
        },
      ]),
    );
    for (const row of openingRows) {
      const a = row.accountId ? map.get(row.accountId) : null;
      if (a) {
        a.priorDebit = DecimalValue.parse(row._sum.debit?.toString() ?? '0');
        a.priorCredit = DecimalValue.parse(row._sum.credit?.toString() ?? '0');
        a.opening = DecimalValue.parse(
          row._sum.debit?.toString() ?? '0',
        ).subtract(DecimalValue.parse(row._sum.credit?.toString() ?? '0'));
      }
    }
    let debit = DecimalValue.zero(),
      credit = DecimalValue.zero();
    for (const row of currentRows) {
      const a = row.accountId ? map.get(row.accountId) : null;
      if (a) {
        a.debit = DecimalValue.parse(row._sum.debit?.toString() ?? '0');
        a.credit = DecimalValue.parse(row._sum.credit?.toString() ?? '0');
        debit = debit.add(a.debit);
        credit = credit.add(a.credit);
      }
    }
    // Aggregate each adjacent chart level exactly once; totals count only posting leaves.
    for (const level of ['SUBSIDIARY', 'GENERAL'])
      for (const account of accounts.filter((a) => a.level === level)) {
        const own = map.get(account.id),
          parent = account.parentId ? map.get(account.parentId) : null;
        if (own && parent) {
          parent.opening = parent.opening.add(own.opening);
          parent.priorDebit = parent.priorDebit.add(own.priorDebit);
          parent.priorCredit = parent.priorCredit.add(own.priorCredit);
          parent.debit = parent.debit.add(own.debit);
          parent.credit = parent.credit.add(own.credit);
        }
      }
    const rows = [...map.values()]
      .filter((a) =>
        query.level ? a.level === query.level : a.level === 'SUBSIDIARY',
      )
      .filter((account) => !groupMembers || groupMembers.has(account.accountId))
      .map((a) => ({
        accountId: a.accountId,
        code: a.code,
        title: a.title,
        opening: a.opening.toString(),
        priorDebit: a.priorDebit.toString(),
        priorCredit: a.priorCredit.toString(),
        debit: a.debit.toString(),
        credit: a.credit.toString(),
        balance: a.opening.add(a.debit).subtract(a.credit).toString(),
      }));
    const selectedDebit = rows.reduce(
        (sum, row) => sum.add(DecimalValue.parse(row.debit)),
        DecimalValue.zero(),
      ),
      selectedCredit = rows.reduce(
        (sum, row) => sum.add(DecimalValue.parse(row.credit)),
        DecimalValue.zero(),
      );
    const table = trialBalanceTable(rows, query.structure, query.balanceType);
    if (singleChart)
      table.rows = table.rows.map((row) => ({
        ...row,
        kind: 'item',
        scope: [row.accountId],
      }));
    return {
      generatedAt: new Date().toISOString(),
      rows,
      debit: (groupMembers ? selectedDebit : debit).toString(),
      credit: (groupMembers ? selectedCredit : credit).toString(),
      table,
    };
  }
  async analyticalReport(
    bookId: string,
    kind: string,
    query: Record<string, string>,
    actor: AuthenticatedActor,
  ) {
    this.require(actor);
    if (kind === 'detail-owners')
      return this.database.client.$transaction(async (tx) =>
        detailOwners(
          tx,
          await this.book(tx, bookId, actor),
          query,
          actor.branchIds,
        ),
      );
    if (kind === 'bank-reconciliation' || kind === 'beneficiaries') {
      if (
        !actor.permissions.includes('master_data.read') ||
        !hasAccessControl(actor.permissions, 'master-data.resource.banks')
      )
        throw new ForbiddenException();
      return this.database.client.$transaction(
        async (tx) => {
          const book = await this.book(tx, bookId, actor);
          if (kind === 'beneficiaries') return beneficiaryRegister(tx, book);
          const { period } = await this.reportPeriod(tx, bookId, query);
          return bankReport(tx, book, period, query);
        },
        { isolationLevel: 'RepeatableRead' },
      );
    }
    if (kind === 'tax-mapping' || kind === 'seasonal-report') {
      return this.database.client.$transaction(
        async (tx) => {
          await this.book(tx, bookId, actor);
          if (kind === 'tax-mapping')
            return taxMappingView(tx, bookId, taxKind(query.kind));
          const window = await this.reportPeriod(tx, bookId, query);
          if (query.snapshotId)
            return seasonalSnapshot(
              tx,
              bookId,
              window.period.id,
              query.snapshotId,
            );
          return seasonalPreview(
            tx,
            bookId,
            window,
            seasonalLayout(query.layout),
          );
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
          timeout: 20000,
        },
      );
    }
    if (kind === 'treasury-instruments') {
      if (
        ['bank-history', 'history-banks'].includes(query.view ?? '') &&
        (!actor.permissions.includes('master_data.read') ||
          !hasAccessControl(actor.permissions, 'master-data.resource.banks'))
      )
        throw new ForbiddenException();
      return this.database.client.$transaction(async (tx) =>
        treasuryInstruments(tx, await this.book(tx, bookId, actor), query),
      );
    }
    if (kind !== 'standard-mapping')
      query = this.fiscal?.query(bookId, query) ?? query;
    if (kind === 'account-browser') {
      if (query.export === 'true') this.require(actor, 'finance.export');
      const contractId = await this.reportContract(query.contractNumber, actor);
      return this.database.client.$transaction(
        async (tx) => {
          await this.book(tx, bookId, actor);
          const { period, from, to } = await this.reportPeriod(
            tx,
            bookId,
            query,
          );
          return readAccountBrowser(
            tx,
            bookId,
            period.id,
            from,
            to,
            query,
            contractId,
            this.salesReader
              ? (ids) => this.salesReader!.references(ids, actor)
              : undefined,
          );
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    }
    if (kind === 'standard-mapping' || kind === 'standard-turnover')
      return this.database.client.$transaction(
        async (tx) => {
          await this.book(tx, bookId, actor);
          return kind === 'standard-mapping'
            ? standardMapping(tx, bookId, query)
            : standardTurnover(tx, bookId, query);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
          timeout: 20000,
        },
      );
    if (kind === 'document-statements') {
      await this.book(this.database.client, bookId, actor);
      const journalId = v.uuid(query.journalId, true);
      const page = Number(query.page ?? '1');
      if (!Number.isSafeInteger(page) || page < 1 || page > 200000)
        v.invalid('صفحه معتبر نیست.');
      const where: Prisma.AccountingStatementWhereInput = {
        bookId,
        ...(journalId ? { journalId } : {}),
        ...(query.id ? { id: v.uuid(query.id)! } : {}),
        ...(query.periodId ? { periodId: v.uuid(query.periodId)! } : {}),
      };
      if (query.status) {
        if (!['CREATED', 'SENT', 'CANCELLED'].includes(query.status))
          v.invalid('وضعیت اعلامیه معتبر نیست.');
        where.status = query.status;
      }
      if (query.search) {
        const search = v.text(query.search, 160, true);
        where.OR = [
          { description: { contains: search, mode: 'insensitive' } },
          { snapshot: { path: ['recipientTitle'], string_contains: search } },
          ...(/^[1-9]\d{0,8}$/.test(search)
            ? [{ number: Number(search) }, { recipientNumber: Number(search) }]
            : []),
        ];
      }
      const rows = await this.database.client.accountingStatement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: journalId ? 101 : 50,
        skip: journalId ? 0 : (page - 1) * 50,
      });
      if (rows.length > 100)
        v.rule(
          'بیش از صد اعلامیه برای این سند موجود است؛ شناسه اعلامیه را مشخص کنید.',
        );
      const names = await this.identity.displayNames(
        rows.flatMap((row) => [
          row.makerId,
          ...(row.lastModifierId ? [row.lastModifierId] : []),
        ]),
        actor.branchIds,
      );
      return {
        page,
        pageSize: journalId ? 100 : 50,
        total: await this.database.client.accountingStatement.count({ where }),
        items: rows.map((row) => ({
          ...row,
          makerName:
            names.find((user) => user.id === row.makerId)?.displayName ?? null,
          lastModifierName:
            names.find((user) => user.id === row.lastModifierId)?.displayName ??
            null,
        })),
      };
    }
    if (kind === 'general-document-list') {
      const exporting = query.export === 'true';
      if (exporting) this.require(actor, 'finance.export');
      return this.database.client.$transaction(
        async (tx) => {
          await this.book(tx, bookId, actor);
          const page = exporting ? 1 : Number(query.page ?? 1),
            pageSize = exporting ? 10000 : Number(query.pageSize ?? 50);
          if (
            !Number.isSafeInteger(page) ||
            page < 1 ||
            page > 200000 ||
            !Number.isSafeInteger(pageSize) ||
            pageSize < 1 ||
            pageSize > (exporting ? 10000 : 100)
          )
            v.invalid('صفحه فهرست معتبر نیست.');
          let filter: unknown = { type: 'group', mode: 'all', children: [] };
          if (query.filter) {
            if (query.filter.length > 20000)
              v.invalid('فیلتر بیش از حد بزرگ است.');
            try {
              filter = JSON.parse(query.filter);
            } catch {
              v.invalid('فیلتر معتبر نیست.');
            }
          }
          const predicates = [
            Prisma.sql`j."bookId"=${bookId}::uuid`,
            documentSqlFilter(filter, 'general'),
          ];
          if (query.periodId)
            predicates.push(
              Prisma.sql`j."periodId"=${v.uuid(query.periodId)}::uuid`,
            );
          const where = Prisma.join(
            predicates.map((part) => Prisma.sql`(${part})`),
            ' AND ',
          );
          const orders: Record<string, string> = {
            number: 'j.number',
            documentDate: 'j."documentDate"',
            amount: 'amount',
            makerId: 'j."makerId"',
          };
          const order = orders[query.sort ?? 'number'];
          if (!Object.hasOwn(orders, query.sort ?? 'number') || !order)
            v.invalid('ستون مرتب‌سازی معتبر نیست.');
          const groupBy = query.groupBy || null;
          if (groupBy && !Object.hasOwn(orders, groupBy))
            v.invalid('ستون گروه‌بندی معتبر نیست.');
          const groupingOrder = groupBy
            ? Prisma.sql`${Prisma.raw(orders[groupBy]!)} ASC,`
            : Prisma.empty;
          const direction = query.direction === 'desc' ? 'DESC' : 'ASC';
          const [count, rows] = await Promise.all([
            tx.$queryRaw<{ total: bigint }[]>(
              Prisma.sql`SELECT COUNT(*) AS total FROM accounting_general_documents j WHERE ${where}`,
            ),
            tx.$queryRaw<
              {
                id: string;
                number: number;
                documentDate: string;
                makerId: string;
                version: number;
                amount: Prisma.Decimal;
              }[]
            >(
              Prisma.sql`SELECT j.id,j.number,j."documentDate",j."makerId",j.version,(SELECT COALESCE(SUM(a.debit),0) FROM accounting_general_document_lines a WHERE a."documentId"=j.id) AS amount FROM accounting_general_documents j WHERE ${where} ORDER BY ${groupingOrder} ${Prisma.raw(order)} ${Prisma.raw(direction)},j.id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
            ),
          ]);
          if (exporting && Number(count[0]?.total ?? 0) > 10000)
            v.rule('برای خروجی، فیلتر را به حداکثر ۱۰۰۰۰ سند کل محدود کنید.');
          const names = await this.identity.displayNames(
            [...new Set(rows.map((row) => row.makerId))],
            actor.branchIds,
          );
          const groups = groupBy
            ? await tx.$queryRaw<
                { key: string; count: bigint; amount: Prisma.Decimal }[]
              >(Prisma.sql`
            WITH grouped_source AS (SELECT j.number,j."documentDate",j."makerId",
              (SELECT COALESCE(SUM(a.debit),0) FROM accounting_general_document_lines a WHERE a."documentId"=j.id) AS amount
              FROM accounting_general_documents j WHERE ${where})
            SELECT ${Prisma.raw(groupBy === 'amount' || groupBy === 'number' ? groupBy : `"${groupBy}"`)}::text AS key,COUNT(*) AS count,SUM(amount) AS amount
              FROM grouped_source GROUP BY ${Prisma.raw(groupBy === 'amount' || groupBy === 'number' ? groupBy : `"${groupBy}"`)}
              ORDER BY ${Prisma.raw(groupBy === 'amount' || groupBy === 'number' ? groupBy : `"${groupBy}"`)} LIMIT 1001`)
            : [];
          if (groups.length > 1000)
            v.rule('فیلتر گروه‌بندی را به حداکثر ۱۰۰۰ گروه محدود کنید.');
          return {
            page,
            pageSize,
            total: Number(count[0]?.total ?? 0),
            groupBy,
            groups: groups.map((group) => ({
              key:
                groupBy === 'amount'
                  ? DecimalValue.parse(group.key).toString()
                  : group.key,
              count: Number(group.count),
              amount: group.amount.toString(),
            })),
            rows: rows.map((row) => ({
              ...row,
              amount: row.amount.toString(),
              makerName:
                names.find((name) => name.id === row.makerId)?.displayName ??
                row.makerId,
            })),
          };
        },
        { isolationLevel: 'RepeatableRead' },
      );
    }
    if (kind === 'journal-currencies') {
      const book = await this.book(this.database.client, bookId, actor);
      const currencies = await accountingCurrencies(this.master);
      return currencies
        .filter((row) => row.code !== book.baseCurrency)
        .map((row) => ({
          value: row.code,
          label: row.code + ' — ' + row.name,
        }));
    }
    if (kind === 'document-revaluation-currencies') {
      const book = await this.book(this.database.client, bookId, actor);
      const [currencies, values] = await Promise.all([
        accountingCurrencies(this.master),
        this.database.client.$queryRaw<{ value: string }[]>(Prisma.sql`
        SELECT DISTINCT l.currency AS value FROM accounting_journal_lines l
        JOIN accounting_journals j ON j.id=l."journalId"
        WHERE j."bookId"=${bookId}::uuid AND ${documentFigureStatuses}
          AND l.currency<>${book.baseCurrency}
        ORDER BY l.currency`),
      ]);
      const eligible = new Set(values.map((row) => row.value));
      return currencies
        .filter((currency) => eligible.has(currency.code))
        .map((currency) => ({ value: currency.code, label: currency.name }));
    }
    if (kind === 'document-filter-options') {
      const book = await this.book(this.database.client, bookId, actor);
      const [users, branches] = await Promise.all([
        this.identity.candidates(book.branchId),
        this.identity.branches([book.branchId]),
      ]);
      return {
        actors: users.map((user) => ({
          value: user.id,
          label: user.displayName,
        })),
        branches: branches.map((branch) => ({
          value: branch.id,
          label: branch.name,
          code: branch.code,
        })),
      };
    }
    if (kind === 'document-posting-context') {
      this.require(actor, 'finance.journal.post');
      return this.database.client.$transaction(
        async (tx) => {
          const book = await this.book(tx, bookId, actor);
          const interval = await documentPostingInterval(tx, book, query);
          return { fromDate: interval.fromDate, toDate: interval.toDate };
        },
        { isolationLevel: 'RepeatableRead' },
      );
    }
    if (kind === 'document-turnover' || kind === 'document-fx-balance')
      return this.database.client.$transaction(
        async (tx) => {
          const book = await this.book(tx, bookId, actor);
          if (query.export === 'true') this.require(actor, 'finance.export');
          return documentFigures(tx, book, kind, query);
        },
        { isolationLevel: 'RepeatableRead' },
      );
    if (
      ![
        'dormant',
        'nature-conflict-period',
        'nature-conflict-running',
        'comparative',
      ].includes(kind)
    )
      v.invalid('گزارش تحلیلی ناشناخته است.');
    return this.database.client.$transaction(
      async (tx) => {
        await this.book(tx, bookId, actor);
        const page = Number(query.page ?? 1),
          pageSize = 50;
        if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
          v.invalid('صفحه معتبر نیست.');
        const paged = <T>(rows: T[]) => ({
          page,
          pageSize,
          total: rows.length,
          rows: rows.slice((page - 1) * pageSize, page * pageSize),
        });
        if (kind === 'comparative') {
          this.fiscal?.assertPeriod(bookId, query.leftPeriodId);
          this.fiscal?.assertPeriod(bookId, query.rightPeriodId);
          const left = await this.reportData(tx, bookId, {
            periodId: query.leftPeriodId ?? query.periodId ?? '',
            from: query.leftFrom ?? '',
            to: query.leftTo ?? '',
            activeOnly: query.activeOnly ?? '',
            groupId: query.groupId ?? '',
          });
          const right = await this.reportData(tx, bookId, {
            periodId: query.rightPeriodId ?? query.periodId ?? '',
            from: query.rightFrom ?? '',
            to: query.rightTo ?? '',
            activeOnly: query.activeOnly ?? '',
            groupId: query.groupId ?? '',
          });
          const ids = new Set([
            ...left.rows.map((row) => row.accountId),
            ...right.rows.map((row) => row.accountId),
          ]);
          const rows = [...ids]
            .map((accountId) => {
              const l = left.rows.find((row) => row.accountId === accountId),
                r = right.rows.find((row) => row.accountId === accountId),
                zero = {
                  accountId,
                  code: r?.code ?? l?.code ?? '',
                  title: r?.title ?? l?.title ?? '',
                  opening: '0',
                  debit: '0',
                  credit: '0',
                  balance: '0',
                },
                lv = l ?? zero,
                rv = r ?? zero;
              return {
                accountId,
                code: lv.code || rv.code,
                title: lv.title || rv.title,
                left: lv,
                right: rv,
                difference: {
                  opening: DecimalValue.parse(rv.opening)
                    .subtract(DecimalValue.parse(lv.opening))
                    .toString(),
                  debit: DecimalValue.parse(rv.debit)
                    .subtract(DecimalValue.parse(lv.debit))
                    .toString(),
                  credit: DecimalValue.parse(rv.credit)
                    .subtract(DecimalValue.parse(lv.credit))
                    .toString(),
                  balance: DecimalValue.parse(rv.balance)
                    .subtract(DecimalValue.parse(lv.balance))
                    .toString(),
                },
              };
            })
            .sort(
              (a, b) =>
                a.code.localeCompare(b.code) ||
                a.accountId.localeCompare(b.accountId),
            );
          return { generatedAt: new Date().toISOString(), ...paged(rows) };
        }
        const { period, from, to } = await this.reportPeriod(tx, bookId, query);
        const groupId = v.uuid(query.groupId, true);
        const group = groupId
          ? await tx.accountingAccountGroup.findFirst({
              where: { id: groupId, bookId },
              include: { members: true },
            })
          : null;
        if (groupId && !group) throw new NotFoundException();
        const memberIds = group?.members.map((member) => member.accountId);
        const accounts = await tx.accountingAccount.findMany({
          where: {
            bookId,
            level: 'SUBSIDIARY',
            ...(query.activeOnly === 'true' ? { active: true } : {}),
            ...(memberIds ? { id: { in: memberIds } } : {}),
          },
          orderBy: [{ code: 'asc' }, { id: 'asc' }],
        });
        if (kind === 'dormant') {
          const activeRows = await tx.accountingJournalLine.groupBy({
            by: ['accountId'],
            where: {
              accountId: { in: accounts.map((account) => account.id) },
              journal: {
                bookId,
                periodId: period.id,
                status: 'POSTED',
                documentDate: { gte: from, lte: to },
              },
            },
            _count: true,
          });
          const activeIds = new Set(activeRows.map((row) => row.accountId));
          const all = accounts.filter((account) => !activeIds.has(account.id));
          return {
            generatedAt: new Date().toISOString(),
            definition: 'حساب معین بدون هیچ ردیف سند قطعی در بازه انتخاب‌شده',
            ...paged(all),
          };
        }
        if (kind === 'nature-conflict-period') {
          const sums = await tx.accountingJournalLine.groupBy({
            by: ['accountId'],
            where: {
              accountId: { in: accounts.map((account) => account.id) },
              journal: {
                bookId,
                periodId: period.id,
                status: 'POSTED',
                documentDate: { lte: to },
              },
            },
            _sum: { debit: true, credit: true },
          });
          const balances = new Map(
            sums.map((row) => [
              row.accountId,
              DecimalValue.parse(row._sum.debit?.toString() ?? '0').subtract(
                DecimalValue.parse(row._sum.credit?.toString() ?? '0'),
              ),
            ]),
          );
          const rows = accounts
            .filter((account) => {
              const balance = balances.get(account.id) ?? DecimalValue.zero();
              return (
                account.nature !== 'ANY' &&
                !balance.isZero &&
                (account.nature === 'DEBIT'
                  ? balance.isNegative
                  : !balance.isNegative)
              );
            })
            .map((account) => ({
              ...account,
              balance: (
                balances.get(account.id) ?? DecimalValue.zero()
              ).toString(),
            }));
          return {
            generatedAt: new Date().toISOString(),
            definition: 'مانده پایان بازه با ماهیت تعریف‌شده حساب ناسازگار است',
            ...paged(rows),
          };
        }
        const running = await tx.$queryRaw<
          {
            accountId: string;
            firstConflictDate: string;
            balance: Prisma.Decimal;
          }[]
        >`
          WITH per_journal AS (
            SELECT l."accountId", j.id AS "journalId", j."documentDate", j.number,
              SUM(l.debit-l.credit) AS movement
            FROM accounting_journal_lines l
            JOIN accounting_journals j ON j.id=l."journalId"
            WHERE j."bookId"=${bookId}::uuid AND j."periodId"=${period.id}::uuid
              AND j.status='POSTED' AND j."documentDate"<=${to}
            GROUP BY l."accountId",j.id,j."documentDate",j.number
          ), running AS (
            SELECT p.*, SUM(p.movement) OVER (
              PARTITION BY p."accountId"
              ORDER BY p."documentDate",p.number,p."journalId"
              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ) AS balance
            FROM per_journal p
          ), conflicts AS (
            SELECT r.*, ROW_NUMBER() OVER (
              PARTITION BY r."accountId" ORDER BY r."documentDate",r.number,r."journalId"
            ) AS occurrence
            FROM running r JOIN accounting_accounts a ON a.id=r."accountId"
            WHERE r."documentDate">=${from} AND r.balance<>0
              AND ((a.nature='DEBIT' AND r.balance<0) OR (a.nature='CREDIT' AND r.balance>0))
          )
          SELECT "accountId","documentDate" AS "firstConflictDate",balance
          FROM conflicts WHERE occurrence=1 ORDER BY "firstConflictDate","accountId"`;
        const byId = new Map(accounts.map((account) => [account.id, account]));
        const rows = running
          .filter((row) => byId.has(row.accountId))
          .map((row) => ({
            ...byId.get(row.accountId)!,
            firstConflictDate: row.firstConflictDate,
            balance: row.balance.toString(),
          }));
        return {
          generatedAt: new Date().toISOString(),
          definition:
            'اولین مانده جاری ناسازگار پس از هر سند قطعی با مانده ابتدای دوره',
          ...paged(rows),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async report(
    bookId: string,
    query: Record<string, string>,
    actor: AuthenticatedActor,
  ) {
    this.require(actor);
    query = this.fiscal?.query(bookId, query) ?? query;
    return this.database.client.$transaction(
      async (tx) => {
        await this.book(tx, bookId, actor);
        return this.reportData(tx, bookId, query);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
