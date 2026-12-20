import { MasterDataService } from '../master-data/master-data.service';
import { isForeignKeyDependencyError } from '../database/foreign-key-error';
import type { LedgerCompanyView } from '@nora/contracts';
import { IamFinanceDirectory } from '../iam/iam-finance-directory';
import {
  ledgerPersonInput,
  ledgerCompanyInput,
  authoredPersonNotes,
} from './ledger-person.validation';
import type { LedgerPersonView } from '@nora/contracts';
import { createHash, randomUUID } from 'node:crypto';
import {
  canViewRoute,
  hasSalesContractSelfService,
  CUSTOMER_EDITABLE_FIELDS,
  allowAccessControl,
  hotelAgeOn,
  isOptionalOperationReason,
} from '@nora/contracts';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  CustomerActivityEntry,
  CustomerAuditEntry,
  CustomerAddressRequest,
  CustomerCompanionRequest,
  CustomerConsentRequest,
  CustomerContactRequest,
  CustomerListQuery,
  CustomerMutationRequest,
  CustomerRegistrationLookupRequest,
  CustomerStatusRequest,
  DuplicateCandidate,
  DuplicateReviewRequest,
} from '@nora/contracts';
import { changedDeniedFields, hasAccessControl } from '@nora/contracts';
import { CustomerKind, type Prisma } from '@nora/database';

import { CustomerContactCrypto } from './customer-contact.crypto';
import { canSelectForWorkflow } from '../common/workflow-selection.policy';
import {
  CustomerNationalIdProtector,
  type ProtectedPassportNumber,
  type ProtectedNationalId,
} from './customer-national-id';
import {
  type CustomerAuditRow,
  type CustomerRow,
  CustomerRepository,
  toCustomerDetail,
  toCustomerSummary,
} from './customer.repository';

function branchOf(actor: AuthenticatedActor, requested?: string): string {
  const branchId = requested ?? actor.branchIds[0];
  if (!branchId || !actor.branchIds.includes(branchId))
    throw new ForbiddenException('شعبه مجاز برای این عملیات مشخص نشده است.');
  return branchId;
}

function conflict(): ConflictException {
  return new ConflictException({
    code: 'CONCURRENT_MODIFICATION',
    message: 'رکورد هم‌زمان تغییر کرده است. اطلاعات را دوباره دریافت کنید.',
  });
}

function scopedBranches(
  actor: AuthenticatedActor,
  requested: CustomerListQuery['branchId'] = 'all',
) {
  if (requested === 'all') return actor.branchIds;
  if (!actor.branchIds.includes(requested))
    throw new ForbiddenException({
      code: 'CUSTOMER_BRANCH_SCOPE_FORBIDDEN',
      message: 'شعبه انتخاب‌شده در دامنه دسترسی کاربر نیست.',
    });
  return [requested];
}

function validateDateRange(
  from: string | null,
  to: string | null,
  label: string,
) {
  if (from && to && new Date(from).getTime() > new Date(to).getTime())
    throw new BadRequestException(`ابتدای بازه ${label} پس از انتهای آن است.`);
}

const consentReasonEmail = /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/i;
const consentReasonLongNumber = /(?:\d[\s()-]?){10,}/;
const consentReasonSecret =
  /\b(?:bearer\s+\S+|(?:api[_-]?key|password|secret|token)\s*[:=]\s*\S+)/i;

function consentReason(value: string): string {
  const reason = (value ?? '').trim();
  if (!isOptionalOperationReason(reason) || (reason ?? '').length > 500)
    throw new BadRequestException({
      code: 'CUSTOMER_CONSENT_REASON_INVALID',
      message: 'دلیل رضایت باید بین ۳ تا ۵۰۰ نویسه باشد.',
    });
  if (
    consentReasonEmail.test(reason) ||
    consentReasonLongNumber.test(reason) ||
    consentReasonSecret.test(reason)
  )
    throw new BadRequestException({
      code: 'CUSTOMER_CONSENT_REASON_SENSITIVE_DATA',
      message:
        'دلیل رضایت نباید شامل اطلاعات تماس، شناسه حساس یا اطلاعات محرمانه باشد.',
    });
  return reason;
}

export const CUSTOMER_SENSITIVE_READ_REASONS = [
  'customer-verification',
  'support-request',
  'data-correction',
] as const;

type CustomerSensitiveReadReason =
  (typeof CUSTOMER_SENSITIVE_READ_REASONS)[number];

function sensitiveReadReason(
  value: string | undefined,
): CustomerSensitiveReadReason | null {
  if (!value?.trim()) return null;
  if (
    !CUSTOMER_SENSITIVE_READ_REASONS.includes(
      value as CustomerSensitiveReadReason,
    )
  )
    throw new BadRequestException({
      code: 'CUSTOMER_SENSITIVE_READ_REASON_INVALID',
      message: 'دلیل مجاز برای مشاهده اطلاعات حساس مشخص نشده است.',
    });
  return value as CustomerSensitiveReadReason;
}

function prismaCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String(error.code)
    : undefined;
}

function passportUniqueConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('meta' in error))
    return false;
  return JSON.stringify(error.meta).includes('passportNumberFingerprint');
}

function prepareMutation(
  input: CustomerMutationRequest,
  update: boolean,
  protectedNationalId?: ProtectedNationalId,
  protectedPassportNumber?: ProtectedPassportNumber,
  nationalIdOptional = false,
  birthDateOptional = false,
) {
  const roles = new Set(input.roles);
  if (!roles.size)
    throw new BadRequestException('حداقل نقش مشتری یا مسافر لازم است.');
  if (
    input.kind === 'person' &&
    (!input.firstName?.trim() || !input.lastName?.trim())
  )
    throw new BadRequestException('نام و نام خانوادگی شخص الزامی است.');
  if (input.kind === 'organization' && !input.organizationId)
    throw new BadRequestException(
      'مرجع Organization برای مشتری سازمانی الزامی است.',
    );
  if (
    !update &&
    !nationalIdOptional &&
    input.kind === 'person' &&
    roles.has('passenger') &&
    !protectedNationalId
  )
    throw new BadRequestException({
      code: 'CUSTOMER_NATIONAL_ID_REQUIRED',
      message: 'کد ملی مشتری یا مسافر الزامی است.',
    });
  if (input.kind === 'organization' && input.nationalId)
    throw new BadRequestException({
      code: 'CUSTOMER_NATIONAL_ID_PERSON_ONLY',
      message: 'کد ملی فقط برای اشخاص حقیقی ثبت می‌شود.',
    });
  if (input.kind === 'organization' && input.passportNumber)
    throw new BadRequestException({
      code: 'CUSTOMER_PASSPORT_NUMBER_PERSON_ONLY',
      message: 'شماره پاسپورت فقط برای اشخاص حقیقی ثبت می‌شود.',
    });
  if (input.passportExpiryDate) {
    const expiry = new Date(input.passportExpiryDate + 'T00:00:00.000Z');
    if (
      input.kind !== 'person' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.passportExpiryDate) ||
      Number.isNaN(expiry.getTime()) ||
      expiry.toISOString().slice(0, 10) !== input.passportExpiryDate
    )
      throw new BadRequestException('تاریخ انقضای پاسپورت معتبر نیست.');
  }
  for (const [field, label] of [
    ['passportFirstName', 'نام لاتین پاسپورت'],
    ['passportLastName', 'نام خانوادگی لاتین پاسپورت'],
  ] as const) {
    const value = input[field];
    if (value && !/^[A-Za-z][A-Za-z '-]{0,119}$/.test(value.trim()))
      throw new BadRequestException(`${label} باید با حروف لاتین ثبت شود.`);
  }
  for (const field of [
    'nationalityCode',
    'passportIssuingCountryCode',
    'birthCountryCode',
  ] as const) {
    const value = input[field];
    if (value && !/^[A-Z]{3}$/.test(value.trim().toUpperCase()))
      throw new BadRequestException('کد کشور باید سه حرف لاتین ISO باشد.');
  }
  if (
    !update &&
    !birthDateOptional &&
    roles.has('passenger') &&
    !input.birthDate
  )
    throw new BadRequestException({
      code: 'CUSTOMER_PASSENGER_BIRTH_DATE_REQUIRED',
      message: 'تاریخ تولد مسافر الزامی است.',
    });
  if (input.kind === 'person' && input.organizationId)
    throw new BadRequestException({
      code: 'CUSTOMER_PERSON_ORGANIZATION_UNSUPPORTED',
      message:
        'اتصال شخص به سازمان در مدل فعلی پشتیبانی نمی‌شود؛ اطلاعات شرکت ذخیره نشد.',
    });
  if (input.birthDate) {
    const date = new Date(`${input.birthDate}T00:00:00.000Z`);
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== input.birthDate ||
      date > new Date()
    )
      throw new BadRequestException('تاریخ تولد معتبر نیست.');
  }
  const data: Record<string, unknown> = {
    kind:
      input.kind === 'person' ? CustomerKind.PERSON : CustomerKind.ORGANIZATION,
    organizationId: input.kind === 'organization' ? input.organizationId : null,
    firstName: input.kind === 'person' ? input.firstName?.trim() : null,
    lastName: input.kind === 'person' ? input.lastName?.trim() : null,
    displayName: input.displayName.trim(),
    birthDate: input.birthDate
      ? new Date(`${input.birthDate}T00:00:00.000Z`)
      : null,
    ...(input.passportExpiryDate !== undefined
      ? {
          passportExpiryDate: input.passportExpiryDate
            ? new Date(input.passportExpiryDate + 'T00:00:00.000Z')
            : null,
        }
      : {}),
    ...Object.fromEntries(
      (
        [
          'passportFirstName',
          'passportLastName',
          'gender',
          'nationalityCode',
          'passportIssuingCountryCode',
          'birthCountryCode',
        ] as const
      )
        .filter((field) => input[field] !== undefined)
        .map((field) => [
          field,
          typeof input[field] === 'string'
            ? input[field]!.trim().toUpperCase()
            : null,
        ]),
    ),
    isCustomer: roles.has('customer'),
    isPassenger: roles.has('passenger'),
    acquaintanceMethodId: input.acquaintanceMethodId ?? null,
    ...(protectedNationalId ?? {}),
    ...(protectedPassportNumber ?? {}),
  };
  if (update) {
    delete data.kind;
    // Masked/omitted values are not a request to clear an existing date.
    if (input.birthDate === undefined) delete data.birthDate;
  }
  return data;
}

function normalizeContact(type: 'phone' | 'email', value: string) {
  const normalized =
    type === 'email'
      ? value.trim().toLowerCase()
      : `${value.startsWith('+') ? '+' : ''}${value.replace(/\D/g, '')}`;
  if (type === 'email' && !/^\S+@\S+\.\S+$/.test(normalized))
    throw new BadRequestException('ایمیل معتبر نیست.');
  if (type === 'phone' && !/^\+?[0-9]{10,15}$/.test(normalized))
    throw new BadRequestException('شماره تماس باید ۱۰ تا ۱۵ رقم باشد.');
  const maskedValue =
    type === 'email'
      ? normalized.replace(/^(.{1,2}).*(@.*)$/, '$1•••$2')
      : normalized.length < 7
        ? '••••'
        : `${normalized.slice(0, 4)}•••${normalized.slice(-3)}`;
  return { normalized, maskedValue };
}

function duplicateDto(row: {
  id: string;
  sourceCustomerId: string;
  candidateCustomerId: string;
  score: number;
  reasons: string[];
  reviewStatus: string;
  reviewReason: string | null;
  version: number;
  reviewedAt: Date | null;
  createdAt: Date;
  candidateCustomer: { displayName: string };
}): DuplicateCandidate {
  return {
    id: row.id,
    sourceCustomerId: row.sourceCustomerId,
    candidateCustomerId: row.candidateCustomerId,
    candidateDisplayName: row.candidateCustomer.displayName,
    score: row.score,
    reasons: row.reasons,
    reviewStatus: row.reviewStatus
      .toLowerCase()
      .replaceAll('_', '-') as DuplicateCandidate['reviewStatus'],
    reviewReason: row.reviewReason,
    version: row.version,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

const activityPresentation: Record<
  string,
  Pick<CustomerActivityEntry, 'type' | 'title' | 'description'>
> = {
  'customers.create': {
    type: 'created',
    title: 'ایجاد مشتری',
    description: 'پرونده مشتری ایجاد شد.',
  },
  'customers.update': {
    type: 'updated',
    title: 'ویرایش مشتری',
    description: 'اطلاعات اصلی مشتری ویرایش شد.',
  },
  'customers.contact.create': {
    type: 'contact',
    title: 'ثبت راه تماس',
    description: 'یک راه تماس محافظت‌شده ثبت شد.',
  },
  'customers.address.create': {
    type: 'address',
    title: 'ثبت نشانی',
    description: 'یک نشانی مشتری ثبت شد.',
  },
  'customers.companion.create': {
    type: 'companion',
    title: 'ثبت همراه',
    description: 'یک رابطه همراه یا خانواده ثبت شد.',
  },
  'customers.consent.create': {
    type: 'consent',
    title: 'تغییر رضایت',
    description: 'وضعیت رضایت مشتری ثبت شد.',
  },
  'customers.status': {
    type: 'status',
    title: 'تغییر وضعیت',
    description: 'وضعیت مشتری با دلیل مجاز تغییر کرد.',
  },
  'customers.duplicate.detected': {
    type: 'duplicate-review',
    title: 'شناسایی مورد مشابه',
    description: 'یک کاندید تکراری برای بررسی دستی ثبت شد.',
  },
  'customers.duplicate.review': {
    type: 'duplicate-review',
    title: 'بررسی مورد مشابه',
    description: 'نتیجه بررسی دستی رکورد مشابه ثبت شد.',
  },
  'customers.sensitive.read': {
    type: 'sensitive-view',
    title: 'مشاهده اطلاعات حساس',
    description: 'نمایش کنترل‌شده و Audit‌شده انجام شد.',
  },
};

function auditDto(row: CustomerAuditRow): CustomerAuditEntry {
  return {
    id: row.id,
    action: row.action,
    outcome: row.outcome.toLowerCase() as CustomerAuditEntry['outcome'],
    reason: row.reason,
    actor: {
      userId: row.actorUserId,
      displayName: row.actor.displayName,
    },
    actorBranchId: row.actorBranchId,
    traceId: row.traceId,
    occurredAt: row.occurredAt.toISOString(),
  };
}

@Injectable()
export class CustomerService {
  constructor(
    @Inject(CustomerRepository) private readonly repository: CustomerRepository,
    @Inject(CustomerContactCrypto)
    private readonly contactCrypto: CustomerContactCrypto,
    @Inject(CustomerNationalIdProtector)
    private readonly nationalIdProtector: CustomerNationalIdProtector,
    @Optional()
    @Inject(IamFinanceDirectory)
    private readonly identities?: IamFinanceDirectory,
    @Optional()
    @Inject(MasterDataService)
    private readonly masterData?: MasterDataService,
  ) {}

  /** Request-local capabilities for the owner-authorized new-contract person workflow. */
  salesEntryActor(actor: AuthenticatedActor): AuthenticatedActor {
    if (
      !actor.permissions.includes('sales.contracts.create') ||
      !canViewRoute(actor.permissions, '/sales/contracts/new') ||
      !actor.branchIds.length
    )
      throw new ForbiddenException();
    return {
      ...actor,
      permissions: [
        ...new Set([
          ...actor.permissions.filter(
            (p) => !p.startsWith('ui.deny.field.customers.'),
          ),
          'customers.read',
          'customers.create',
          'customers.update',
          'customers.sensitive.read',
          ...CUSTOMER_EDITABLE_FIELDS.map((field) =>
            allowAccessControl(`field.customers.${field}`),
          ),
        ]),
      ] as AuthenticatedActor['permissions'],
    };
  }

  private async present(
    row: CustomerRow,
    actor: AuthenticatedActor,
    traceId?: string,
    requestedReason?: string,
  ) {
    const reason = sensitiveReadReason(requestedReason);
    if (!reason) return toCustomerDetail(row, false);
    if (!actor.permissions.includes('customers.sensitive.read'))
      throw new ForbiddenException({
        code: 'CUSTOMER_SENSITIVE_READ_FORBIDDEN',
        message: 'مجوز مشاهده اطلاعات حساس مشتری وجود ندارد.',
      });
    const detail = toCustomerDetail(row, true);
    let contacts;
    let nationalId;
    let passportNumber;
    try {
      contacts = detail.contacts.map((contact, index) => ({
        ...contact,
        value: this.contactCrypto.decrypt(
          row.contacts?.[index] ?? {
            type: contact.type.toUpperCase() as 'PHONE' | 'EMAIL',
            encryptedValue: null,
            encryptionIv: null,
            encryptionAuthTag: null,
            encryptionKeyVersion: null,
          },
        ),
      }));
      nationalId = this.nationalIdProtector.decrypt(row);
      passportNumber = this.nationalIdProtector.decryptPassportNumber({
        passportNumberEncrypted: row.passportNumberEncrypted ?? null,
        passportNumberIv: row.passportNumberIv ?? null,
        passportNumberAuthTag: row.passportNumberAuthTag ?? null,
        passportNumberKeyVersion: row.passportNumberKeyVersion ?? null,
      });
    } catch {
      throw new UnprocessableEntityException({
        code: 'CUSTOMER_SENSITIVE_DECRYPTION_FAILED',
        message: 'نمایش اطلاعات حساس مشتری ممکن نشد.',
      });
    }
    await this.repository.auditSensitiveRead(
      row.id,
      actor.userId,
      row.ownerBranchId,
      reason ?? '',
      traceId,
    );
    return { ...detail, contacts, nationalId, passportNumber };
  }

  /** Explicit identity suggestions only; a shared phone never proves identity. */
  async callCenterCandidates(
    phone: string,
    branchId: string,
    actor: AuthenticatedActor,
  ) {
    if (
      !actor.permissions.includes('customers.read') ||
      !actor.branchIds.includes(branchId)
    )
      throw new ForbiddenException();
    const values = phone.startsWith('0')
      ? [
          phone,
          '+98' + phone.slice(1),
          '0098' + phone.slice(1),
          '98' + phone.slice(1),
        ]
      : [phone];
    const rows = await this.repository.callCenterCandidates(
      branchId,
      values.map((v) => this.contactCrypto.fingerprint(v)),
    );
    return { data: rows.slice(0, 50), meta: { hasMore: rows.length > 50 } };
  }
  async callCenterReference(
    tx: Prisma.TransactionClient,
    id: string,
    branchId: string,
    actor: AuthenticatedActor,
  ) {
    if (
      !actor.permissions.includes('customers.read') ||
      !actor.branchIds.includes(branchId)
    )
      throw new ForbiddenException();
    const row = await this.repository.callCenterReference(tx, id, branchId);
    if (!row) throw new NotFoundException('مشتری یافت نشد.');
    return row;
  }
  async list(query: CustomerListQuery, actor: AuthenticatedActor) {
    validateDateRange(
      query.createdFrom ?? null,
      query.createdTo ?? null,
      'تاریخ ایجاد',
    );
    validateDateRange(
      query.updatedFrom ?? null,
      query.updatedTo ?? null,
      'آخرین ویرایش',
    );
    const branchIds = scopedBranches(actor, query.branchId ?? 'all');
    const { rows, total, metrics } = await this.repository.list(
      branchIds,
      query,
    );
    return {
      data: rows.map(toCustomerSummary),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        allowedBranchIds: actor.branchIds,
        metrics: {
          ...metrics,
          returningCustomerRate: null,
          returningCustomerRateStatus: 'awaiting-sales-public-contract',
        },
      },
    };
  }

  async statusHistory(id: string, actor: AuthenticatedActor) {
    const rows = await this.repository.statusHistory(id, actor.branchIds);
    if (!rows)
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'مشتری یافت نشد.',
      });
    return {
      data: rows.map((row) => ({
        id: row.id,
        fromStatus: row.fromStatus.toLowerCase() as
          'active' | 'inactive' | 'none',
        toStatus: row.toStatus.toLowerCase() as 'active' | 'inactive',
        reason: row.reason,
        actor: {
          userId: row.changedByUserId,
          displayName: row.changedBy.displayName,
        },
        actorBranchId: row.actorBranchId,
        occurredAt: row.changedAt.toISOString(),
      })),
    };
  }

  async activity(id: string, actor: AuthenticatedActor) {
    const rows = await this.repository.audit(id, actor.branchIds);
    if (!rows)
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'مشتری یافت نشد.',
      });
    return {
      data: rows.flatMap((row) => {
        const presentation = activityPresentation[row.action];
        if (!presentation) return [];
        return [
          {
            id: row.id,
            ...presentation,
            actor: {
              userId: row.actorUserId,
              displayName: row.actor.displayName,
            },
            actorBranchId: row.actorBranchId,
            occurredAt: row.occurredAt.toISOString(),
          },
        ];
      }),
    };
  }

  async audit(id: string, actor: AuthenticatedActor) {
    const rows = await this.repository.audit(id, actor.branchIds);
    if (!rows)
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'مشتری یافت نشد.',
      });
    return { data: rows.map(auditDto) };
  }

  async selectionOptions(
    actor: AuthenticatedActor,
    workflow: string,
    query: CustomerListQuery,
  ) {
    if (
      !['accounting', 'marketing'].includes(workflow) ||
      !canSelectForWorkflow(actor, workflow)
    )
      throw new ForbiddenException();
    const branches = scopedBranches(actor, query.branchId);
    return {
      data: await this.repository.selectionOptions(
        branches,
        {
          search: query.search,
          kind: query.kind ?? 'all',
          page: query.page,
          pageSize: query.pageSize,
        },
        workflow === 'marketing',
      ),
    };
  }

  /** Minimal public projection; Marketing must never persist contact/name snapshots. */
  async marketingTargetReference(
    id: string,
    branchId: string,
    actor: AuthenticatedActor,
  ) {
    if (
      (!actor.permissions.includes('customers.read') &&
        !canSelectForWorkflow(actor, 'marketing')) ||
      !actor.branchIds.includes(branchId)
    )
      throw new ForbiddenException('مجوز مشاهده مخاطب وجود ندارد.');
    const row = await this.repository.find(id, [branchId]);
    const consent = row?.consents?.find((item) => item.purpose === 'MARKETING');
    if (
      !row ||
      !row.isActive ||
      !row.isCustomer ||
      consent?.status !== 'GRANTED'
    )
      throw new BadRequestException(
        'مشتری فعال دارای رضایت مارکتینگ پیدا نشد.',
      );
    return { id: row.id, branchId: row.ownerBranchId };
  }

  async detail(
    id: string,
    actor: AuthenticatedActor,
    traceId?: string,
    requestedSensitiveReadReason?: string,
  ) {
    const row = await this.repository.find(id, actor.branchIds);
    if (!row)
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'مشتری یافت نشد.',
      });
    return {
      data: await this.present(
        row,
        actor,
        traceId,
        requestedSensitiveReadReason,
      ),
    };
  }

  async identityNumbers(
    id: string,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    if (
      !actor.permissions.includes('customers.read') ||
      !actor.permissions.includes('customers.sensitive.read')
    )
      throw new ForbiddenException();
    const row = await this.repository.find(id, actor.branchIds);
    if (!row) throw new NotFoundException();
    const nationalId = hasAccessControl(
      actor.permissions,
      'field.customers.nationalId',
    )
      ? this.nationalIdProtector.decrypt(row)
      : null;
    const passportNumber = hasAccessControl(
      actor.permissions,
      'field.customers.passportNumber',
    )
      ? this.nationalIdProtector.decryptPassportNumber({
          passportNumberEncrypted: row.passportNumberEncrypted ?? null,
          passportNumberIv: row.passportNumberIv ?? null,
          passportNumberAuthTag: row.passportNumberAuthTag ?? null,
          passportNumberKeyVersion: row.passportNumberKeyVersion ?? null,
        })
      : null;
    const data = { nationalId, passportNumber };
    const fields = Object.keys(data).filter(
      (key) => data[key as keyof typeof data] != null,
    );
    if (fields.length)
      await this.repository.auditSensitiveRead(
        row.id,
        actor.userId,
        row.ownerBranchId,
        'customer-verification',
        traceId,
        fields,
      );
    return { data };
  }

  async ledgerCompany(
    id: string,
    branchId: string,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    const branch = branchOf(actor, branchId),
      row = await this.repository.find(id, [branch]);
    if (
      !row ||
      row.kind !== 'ORGANIZATION' ||
      !row.isActive ||
      !row.organizationId
    )
      throw new NotFoundException();
    if (!actor.permissions.includes('customers.sensitive.read'))
      throw new ForbiddenException();
    const identity = await this.masterData!.ledgerCompanyIdentity(
      row.organizationId,
    );
    const data: LedgerCompanyView = {
      ...this.contactCrypto.openCompany(id, row.ledgerCompanyEnvelope),
      id,
      version: row.version,
      organizationVersion: identity.version,
      code: identity.agencyCode ?? row.ledgerCompanyCode ?? '',
      name: identity.name,
      nationalId: identity.nationalId,
      registrationNumber: identity.registrationNumber,
      economicCode: identity.economicCode,
    };
    await this.repository.auditSensitiveRead(
      id,
      actor.userId,
      branch,
      'data-correction',
      traceId,
      ['ledgerCompanyProfile', 'organizationIdentity'],
    );
    return { data };
  }
  async saveLedgerCompany(
    raw: unknown,
    branchId: string,
    actor: AuthenticatedActor,
    editId?: string,
    traceId?: string,
  ) {
    const input = ledgerCompanyInput(raw),
      branch = branchOf(actor, branchId),
      id = editId ?? randomUUID();
    const existing = editId ? await this.repository.find(id, [branch]) : null;
    if (
      editId &&
      (!existing ||
        existing.kind !== 'ORGANIZATION' ||
        !existing.isActive ||
        !existing.organizationId)
    )
      throw new NotFoundException();
    if (editId && !actor.permissions.includes('customers.sensitive.read'))
      throw new ForbiddenException();
    if (existing && input.version !== existing.version) throw conflict();
    const old = this.contactCrypto.openCompany(
      id,
      existing?.ledgerCompanyEnvelope,
    );
    const author =
      input.notes.length && this.identities
        ? (await this.identities.displayNames([actor.userId], [branch]))[0]
            ?.displayName
        : undefined;
    const notes = authoredPersonNotes(
      input.notes,
      old.notes,
      author ?? actor.userId,
    );
    const data = {
      displayName: input.name,
      ledgerCompanyCode: input.code,
      ledgerCompanyEnvelope: this.contactCrypto.sealCompany(id, {
        fields: input.fields,
        addresses: input.addresses,
        taxRows: input.taxRows,
        notes,
      }),
    };
    try {
      return await this.repository.ledgerCompanyTransaction(async (tx) => {
        const org = await this.masterData!.saveLedgerCompanyIdentity(
          tx,
          input,
          existing?.organizationId ?? null,
          actor,
          branch,
        );
        const mutation: CustomerMutationRequest = {
          kind: 'organization',
          organizationId: org.id,
          displayName: input.name,
          roles: ['customer'],
        };
        this.assertMutationFields(
          mutation,
          actor,
          existing ? this.mutationSnapshot(existing, []) : undefined,
        );
        if (
          !existing &&
          (await tx.customer.findFirst({
            where: {
              organizationId: org.id,
              ownerBranchId: branch,
              mergedIntoId: null,
            },
            select: { id: true },
          }))
        )
          throw new ConflictException(
            'پرونده این شرکت در شعبه موجود است؛ آن را از فهرست انتخاب کنید.',
          );
        const row = existing
          ? await this.repository.update(
              id,
              [branch],
              data,
              existing.version,
              actor.userId,
              branch,
              traceId,
              tx,
            )
          : await this.repository.create(
              {
                ...data,
                id,
                kind: 'ORGANIZATION',
                organizationId: org.id,
                isCustomer: true,
                isPassenger: false,
              },
              actor.userId,
              branch,
              traceId,
              tx,
            );
        if (!row) throw conflict();
        return {
          data: {
            id: row.id,
            displayName: row.displayName,
            version: row.version,
            organizationVersion: org.version,
            notes,
          },
        };
      });
    } catch (e) {
      if (prismaCode(e) === 'P2002')
        throw new ConflictException('کد شرکت یا مشخصات ثبتی تکراری است.');
      throw e;
    }
  }

  async ledgerPerson(
    id: string,
    branchId: string,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    const branch = branchOf(actor, branchId);
    const row = await this.repository.find(id, [branch]);
    if (!row || row.kind !== 'PERSON' || !row.isActive)
      throw new NotFoundException();
    if (!actor.permissions.includes('customers.sensitive.read'))
      throw new ForbiddenException();
    const extras = this.contactCrypto.openPerson(id, row.ledgerPersonEnvelope);
    if (!row.ledgerPersonEnvelope) {
      for (const c of row.contacts ?? []) {
        const key =
          c.type === 'EMAIL'
            ? 'email'
            : c.label?.includes('همراه')
              ? 'mobile'
              : 'telephone';
        if (!extras.fields[key] || c.isPrimary)
          extras.fields[key] = this.contactCrypto.decrypt(c) ?? '';
      }
      if (row.nationalityCode) extras.fields.nationality = row.nationalityCode;
    }
    const data: LedgerPersonView = {
      ...extras,
      id,
      version: row.version,
      code: row.ledgerPersonCode ?? '',
      firstName: row.firstName ?? '',
      lastName: row.lastName ?? '',
      gender: row.gender === 'F' || row.gender === 'M' ? row.gender : '',
      birthDate: row.birthDate?.toISOString().slice(0, 10) ?? '',
      nationalId: this.nationalIdProtector.decrypt(row) ?? '',
    };
    await this.repository.auditSensitiveRead(
      id,
      actor.userId,
      branch,
      'data-correction',
      traceId,
      ['ledgerPersonProfile', 'birthDate', 'nationalId'],
    );
    return { data };
  }
  async saveLedgerPerson(
    raw: unknown,
    branchId: string,
    actor: AuthenticatedActor,
    editId?: string,
    traceId?: string,
  ) {
    const input = ledgerPersonInput(raw),
      branch = branchOf(actor, branchId),
      id = editId ?? randomUUID();
    const existing = editId
      ? await this.repository.find(editId, [branch])
      : null;
    if (
      editId &&
      (!existing || existing.kind !== 'PERSON' || !existing.isActive)
    )
      throw new NotFoundException();
    if (editId && !actor.permissions.includes('customers.sensitive.read'))
      throw new ForbiddenException();
    if (existing && input.version !== existing.version) throw conflict();
    const displayName = input.firstName + ' ' + input.lastName;
    const changes = {
      firstName: input.firstName,
      lastName: input.lastName,
      displayName,
      gender: input.gender,
      birthDate: input.birthDate || null,
      ...(input.nationalId !== undefined
        ? { nationalId: input.nationalId || null }
        : {}),
    };
    const mutation: CustomerMutationRequest = {
      ...changes,
      kind: 'person',
      roles: existing
        ? [
            ...(existing.isCustomer ? ['customer' as const] : []),
            ...(existing.isPassenger ? ['passenger' as const] : []),
          ]
        : ['customer'],
    };
    this.assertMutationFields(
      mutation,
      actor,
      existing ? this.mutationSnapshot(existing, ['nationalId']) : undefined,
    );
    const protectedId = input.nationalId
      ? this.nationalIdProtector.protect(input.nationalId)
      : {};
    const old = this.contactCrypto.openPerson(
      id,
      existing?.ledgerPersonEnvelope,
    );
    const author =
      input.notes.length && this.identities
        ? (await this.identities.displayNames([actor.userId], [branch]))[0]
            ?.displayName
        : undefined;
    const profile = {
      fields: input.fields,
      addresses: input.addresses,
      taxRows: input.taxRows,
      notes: authoredPersonNotes(
        input.notes,
        old.notes,
        author ?? actor.userId,
      ),
    };
    const data = {
      firstName: input.firstName,
      lastName: input.lastName,
      displayName,
      gender: input.gender,
      birthDate: input.birthDate
        ? new Date(input.birthDate + 'T00:00:00Z')
        : null,
      ...(input.nationalId === ''
        ? {
            nationalIdEncrypted: null,
            nationalIdIv: null,
            nationalIdAuthTag: null,
            nationalIdKeyVersion: null,
            nationalIdMasked: null,
            nationalIdFingerprint: null,
          }
        : protectedId),
      ledgerPersonCode: input.code,
      ledgerPersonEnvelope: this.contactCrypto.sealPerson(id, profile),
    };
    try {
      const saved = existing
        ? await this.repository.update(
            id,
            [branch],
            data,
            existing.version,
            actor.userId,
            branch,
            traceId,
          )
        : await this.repository.create(
            {
              ...data,
              id,
              kind: 'PERSON',
              isCustomer: true,
              isPassenger: false,
            },
            actor.userId,
            branch,
            traceId,
          );
      if (!saved) throw conflict();
      return {
        data: {
          id: saved.id,
          displayName: saved.displayName,
          version: saved.version,
          notes: profile.notes,
        },
      };
    } catch (e) {
      if (prismaCode(e) === 'P2002')
        throw new ConflictException('کد شخص یا کد ملی قبلاً ثبت شده است.');
      throw e;
    }
  }

  /** Website passenger entry: same national-ID profile, supplied identity fields only. */
  async checkWebsitePassenger(
    input: CustomerMutationRequest,
    actor: AuthenticatedActor,
    requestedBranch: string,
  ) {
    this.salesEntryActor(actor);
    const branch = branchOf(actor, requestedBranch);
    if (input.kind !== 'person' || (!input.nationalId && !input.passportNumber))
      throw new BadRequestException();
    const national = input.nationalId
      ? this.nationalIdProtector.protect(input.nationalId)
      : undefined;
    const passport = input.passportNumber
      ? this.nationalIdProtector.protectPassportNumber(input.passportNumber)
      : undefined;
    const prepared = prepareMutation(
      { ...input, roles: ['customer', 'passenger'] },
      true,
      national,
      passport,
      true,
      true,
    );
    const identity = await this.websiteIdentity(
      branch,
      prepared,
      national,
      passport,
    );
    return identity.valid ? { valid: true } : identity;
  }

  private async websiteIdentity(
    branch: string,
    prepared: Record<string, unknown>,
    national?: ProtectedNationalId,
    passport?: ProtectedPassportNumber,
  ) {
    const candidates = await this.repository.websiteIdentityCandidates(
      national?.nationalIdFingerprint,
      passport?.passportNumberFingerprint,
    );
    const existing =
      national &&
      candidates.find(
        (row) => row.nationalIdFingerprint === national.nationalIdFingerprint,
      );
    if (
      existing &&
      (existing.ownerBranchId !== branch ||
        !existing.isActive ||
        existing.mergedIntoId ||
        existing.kind !== 'PERSON')
    )
      return { valid: false as const, code: 'IDENTITY_REVIEW_REQUIRED' };
    const passportOwner =
      passport &&
      candidates.find(
        (row) =>
          row.passportNumberFingerprint === passport.passportNumberFingerprint,
      );
    if (passport && passportOwner && !national) {
      const matched = await this.matchWebsitePassport(
        passport.passportNumberFingerprint,
        branch,
        prepared,
      );
      if (matched) return { valid: true as const, matched };
    }
    if (passportOwner && passportOwner.id !== existing?.id)
      return { valid: false as const, code: 'CUSTOMER_PASSPORT_NUMBER_EXISTS' };
    // The existing website sync owns updates to the same national-ID profile.
    // Do not reintroduce the retired strict name/DOB registration lookup here.
    return { valid: true as const };
  }

  private async matchWebsitePassport(
    fingerprint: string,
    branchId: string,
    data: Record<string, unknown>,
  ) {
    if (
      !(data.birthDate instanceof Date) ||
      !data.passportFirstName ||
      !data.passportLastName
    )
      return null;
    const person = await this.repository.findWebsitePassport(
      fingerprint,
      branchId,
    );
    if (
      !person ||
      person.birthDate?.getTime() !== data.birthDate.getTime() ||
      person.passportFirstName !== data.passportFirstName ||
      person.passportLastName !== data.passportLastName
    )
      return null;
    return person;
  }

  async syncWebsitePassenger(
    input: CustomerMutationRequest,
    actor: AuthenticatedActor,
    requestedBranch: string,
    traceId?: string,
    preserveExisting = false,
  ) {
    const salesActor = this.salesEntryActor(actor);
    const branch = branchOf(actor, requestedBranch);
    const scoped = { ...salesActor, branchIds: [branch] };
    if (input.kind !== 'person') throw new BadRequestException();
    const passenger: CustomerMutationRequest = {
      kind: 'person',
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
      displayName: input.displayName,
      roles: ['customer', 'passenger'],
      ...Object.fromEntries(
        (
          [
            'nationalId',
            'birthDate',
            'passportNumber',
            'passportExpiryDate',
            'passportFirstName',
            'passportLastName',
            'gender',
            'nationalityCode',
          ] as const
        )
          .filter((field) => input[field] !== undefined)
          .map((field) => [field, input[field]]),
      ),
    };
    const national = passenger.nationalId
      ? this.nationalIdProtector.protect(passenger.nationalId)
      : undefined;
    const passport = passenger.passportNumber
      ? this.nationalIdProtector.protectPassportNumber(passenger.passportNumber)
      : undefined;
    const prepared = prepareMutation(
      passenger,
      true,
      national,
      passport,
      true,
      true,
    );
    if (!national && !passport) throw new BadRequestException();
    const identity = await this.websiteIdentity(
      branch,
      prepared,
      national,
      passport,
    );
    if (!identity.valid) {
      throw new ConflictException({
        code: identity.code,
        message:
          identity.code === 'CUSTOMER_PASSPORT_NUMBER_EXISTS'
            ? 'برای این شماره پاسپورت قبلاً پرونده ثبت شده است.'
            : 'برای این کد ملی قبلاً پرونده ثبت شده است.',
      });
    }
    if (identity.matched) {
      return {
        data: {
          id: identity.matched.id,
          displayName: identity.matched.displayName,
        },
      };
    }
    const allowed = new Set([
      'firstName',
      'lastName',
      'displayName',
      'birthDate',
      'passportExpiryDate',
      'passportFirstName',
      'passportLastName',
      'gender',
      'nationalityCode',
      ...Object.keys(passport ?? {}),
    ]);
    const patch = Object.fromEntries(
      Object.entries(prepared).filter(([field]) => allowed.has(field)),
    );
    if (!national) {
      if (!passport) throw new BadRequestException();
      const match = () =>
        this.matchWebsitePassport(
          passport.passportNumberFingerprint,
          branch,
          prepared,
        );
      try {
        return await this.createForSales(passenger, scoped, branch, traceId);
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
        const concurrent = await match();
        if (!concurrent) throw error;
        return {
          data: { id: concurrent.id, displayName: concurrent.displayName },
        };
      }
    }
    const fingerprint = national.nationalIdFingerprint;
    for (let attempt = 0; attempt < 3; attempt++) {
      const existing = await this.repository.findRegistration(fingerprint, [
        branch,
      ]);
      if (!existing) {
        try {
          return await this.createForSales(passenger, scoped, branch, traceId);
        } catch (error) {
          const response =
            error instanceof ConflictException ? error.getResponse() : null;
          if (
            attempt < 2 &&
            typeof response === 'object' &&
            response &&
            'code' in response &&
            response.code === 'CUSTOMER_NATIONAL_ID_EXISTS'
          )
            continue;
          throw error;
        }
      }
      if (preserveExisting) {
        if (
          !(prepared.birthDate instanceof Date) ||
          existing.birthDate?.getTime() !== prepared.birthDate.getTime() ||
          existing.firstName !== prepared.firstName ||
          existing.lastName !== prepared.lastName
        )
          throw conflict();
        return { data: { id: existing.id, displayName: existing.displayName } };
      }
      const changes = Object.fromEntries(
        Object.entries(patch).filter(([field, value]) => {
          if (
            field.startsWith('passportNumber') &&
            passport &&
            existing.passportNumberFingerprint ===
              passport.passportNumberFingerprint
          )
            return false;
          const previous = existing[field as keyof typeof existing];
          return (
            (previous instanceof Date ? previous.toISOString() : previous) !==
            (value instanceof Date ? value.toISOString() : value)
          );
        }),
      );
      if (!Object.keys(changes).length)
        return { data: { id: existing.id, displayName: existing.displayName } };
      try {
        const updated = await this.repository.update(
          existing.id,
          [branch],
          changes,
          existing.version,
          actor.userId,
          branch,
          traceId,
        );
        if (updated)
          return { data: { id: updated.id, displayName: updated.displayName } };
      } catch (error) {
        if (prismaCode(error) === 'P2002')
          throw new ConflictException({
            code: 'CUSTOMER_PASSPORT_NUMBER_EXISTS',
            message: 'برای این شماره پاسپورت قبلاً پرونده ثبت شده است.',
          });
        throw error;
      }
    }
    throw conflict();
  }

  async registrationLookup(
    input: CustomerRegistrationLookupRequest,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    if (
      !actor.permissions.includes('customers.read') ||
      !actor.permissions.includes('customers.sensitive.read')
    )
      throw new ForbiddenException('مجوز بررسی اطلاعات مشتری وجود ندارد.');
    const fingerprint = this.nationalIdProtector.protect(
      input.nationalId,
    ).nationalIdFingerprint;
    const row = await this.repository.findRegistration(
      fingerprint,
      actor.branchIds,
    );
    if (!row) return { data: null };
    const normalize = (value: string) =>
      value.trim().replace(/\s+/g, ' ').normalize('NFC');
    if (
      !input.matchByNationalId &&
      (normalize(row.firstName ?? '') !== normalize(input.firstName) ||
        normalize(row.lastName ?? '') !== normalize(input.lastName) ||
        (input.birthDate &&
          row.birthDate?.toISOString().slice(0, 10) !==
            input.birthDate.slice(0, 10)))
    )
      throw new ConflictException({
        code: 'CUSTOMER_REGISTRATION_IDENTITY_MISMATCH',
        message:
          'پرونده‌ای با این کد ملی و اطلاعات متفاوت وجود دارد؛ اطلاعات را اصلاح یا پرونده موجود را انتخاب کنید.',
      });
    return {
      data: await this.present(row, actor, traceId, 'customer-verification'),
    };
  }

  async maskedDetail(id: string, actor: AuthenticatedActor) {
    const row = await this.repository.find(id, actor.branchIds);
    if (!row)
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'مشتری یافت نشد.',
      });
    return { data: toCustomerDetail(row, false) };
  }

  /** Sales output calls this only for passengers of an already-authorized contract. */
  async salesOutputIdentity(
    id: string,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    if (
      !actor.permissions.includes('sales.export') &&
      !hasSalesContractSelfService(actor.permissions)
    )
      throw new ForbiddenException();
    const row = await this.repository.find(id, actor.branchIds);
    if (!row || row.kind !== 'PERSON')
      throw new NotFoundException('مشتری یافت نشد.');
    await this.repository.auditSensitiveRead(
      row.id,
      actor.userId,
      row.ownerBranchId,
      'customer-verification',
      traceId,
    );
    return {
      displayName: row.displayName,
      passportName:
        row.passportFirstName?.trim() && row.passportLastName?.trim()
          ? `${row.passportFirstName.trim()} ${row.passportLastName.trim()}`
          : null,
      birthDate: row.birthDate?.toISOString().slice(0, 10) ?? null,
    };
  }

  /** Request-scoped Reservations output; never exposes raw DOB or document numbers. */
  async reservationOutputIdentity(
    id: string,
    travelDate: string | undefined,
    actor: AuthenticatedActor,
  ) {
    if (!actor.permissions.includes('reservations.read'))
      throw new ForbiddenException();
    const row = await this.repository.find(id, actor.branchIds);
    if (!row) throw new NotFoundException('مشتری یافت نشد.');
    const first = row.passportFirstName?.trim();
    const last = row.passportLastName?.trim();
    const age =
      row.birthDate && travelDate
        ? hotelAgeOn(row.birthDate.toISOString().slice(0, 10), travelDate)
        : null;
    const hotelChildAgeBand =
      age !== null && age >= 2 && age < 6
        ? ('CHD_2_TO_6' as const)
        : age !== null && age >= 6 && age < 12
          ? ('CHD_6_TO_12' as const)
          : null;
    return {
      customerId: id,
      passportName: first && last ? `${last} / ${first}` : null,
      gender: row.gender === 'M' || row.gender === 'F' ? row.gender : null,
      hotelChildAgeBand,
    };
  }

  /** Internal Sales reference: caller supplies buyers from its authorized contracts. */
  async salesPartyKinds(ids: readonly string[], actor: AuthenticatedActor) {
    if (
      !actor.permissions.some((permission) =>
        [
          'sales.contracts.read.all',
          'sales.contracts.read.branch',
          'sales.contracts.read.own',
        ].includes(permission),
      )
    )
      throw new ForbiddenException();
    return this.repository.salesPartyKinds(ids);
  }
  /** Sales-only create/reuse of an agency buyer; no general Customer write grant. */
  async resolveSalesOrganization(
    organization: { id: string; name: string },
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    if (
      !actor.permissions.includes('sales.contracts.create') ||
      !canViewRoute(actor.permissions, '/sales/contracts/new')
    )
      throw new ForbiddenException();
    const branchId = branchOf(actor, requestedBranch);
    const row = await this.repository.resolveSalesOrganization(
      organization.id,
      organization.name,
      branchId,
      actor.userId,
      traceId,
    );
    if (!row)
      throw new ConflictException(
        'پرونده این سازمان موجود است؛ فعال‌سازی یا نقش مشتری را در بخش مشتریان اصلاح کنید.',
      );
    return { data: toCustomerSummary(row) };
  }

  async create(
    input: CustomerMutationRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    return this.createRecord(input, actor, requestedBranch, traceId, false);
  }

  /** Contract-entry policy only; callers cannot opt in through a request DTO. */
  async createForSales(
    input: CustomerMutationRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
    registrationKey?: string,
  ) {
    const salesActor = this.salesEntryActor(actor);
    if (input.kind !== 'person') throw new BadRequestException();
    return this.createRecord(
      input,
      salesActor,
      requestedBranch,
      traceId,
      true,
      true,
      registrationKey,
    );
  }

  syncWebsiteBuyerNames(
    names: Pick<
      CustomerMutationRequest,
      'firstName' | 'lastName' | 'displayName'
    >,
    actor: AuthenticatedActor,
    branch: string,
    registrationKey: string,
  ) {
    return this.createRecord(
      { ...names, kind: 'person', roles: ['customer'] },
      this.salesEntryActor(actor),
      branch,
      'website-buyer-profile',
      true,
      true,
      registrationKey,
      true,
    );
  }

  /** Called only after Sales authorizes an available historical completion. */
  async createForSalesCompletion(
    input: CustomerMutationRequest,
    actor: AuthenticatedActor,
  ) {
    const salesActor = this.salesEntryActor(actor);
    if (input.kind !== 'person') throw new BadRequestException();
    return this.createRecord(
      input,
      salesActor,
      undefined,
      undefined,
      true,
      true,
    );
  }

  private async createRecord(
    input: CustomerMutationRequest,
    actor: AuthenticatedActor,
    requestedBranch: string | undefined,
    traceId: string | undefined,
    nationalIdOptional: boolean,
    birthDateOptional = false,
    registrationKey?: string,
    refreshRegisteredNames = false,
  ) {
    this.assertMutationFields(input, actor);
    let row;
    try {
      const data = prepareMutation(
        input,
        false,
        input.kind === 'person' && input.nationalId
          ? this.nationalIdProtector.protect(input.nationalId)
          : undefined,
        input.kind === 'person' && input.passportNumber
          ? this.nationalIdProtector.protectPassportNumber(input.passportNumber)
          : undefined,
        nationalIdOptional,
        birthDateOptional,
      );
      const branch = branchOf(actor, requestedBranch);
      row = registrationKey
        ? await this.repository.createSalesRegistration(
            data,
            actor.userId,
            branch,
            registrationKey,
            createHash('sha256')
              .update(
                JSON.stringify(
                  Object.fromEntries(
                    Object.entries(input).sort(([a], [b]) =>
                      a.localeCompare(b),
                    ),
                  ),
                ),
              )
              .digest('hex'),
            traceId,
            ...(refreshRegisteredNames ? ([true] as const) : []),
          )
        : await this.repository.create(data, actor.userId, branch, traceId);
    } catch (error) {
      if (refreshRegisteredNames && prismaCode(error) === 'P2025')
        throw conflict();
      if (prismaCode(error) === 'P2003')
        throw new BadRequestException({
          code: 'INVALID_MASTER_DATA_REFERENCE',
          message: 'مرجع اطلاعات پایه معتبر نیست.',
        });
      if (prismaCode(error) === 'P2002')
        throw new ConflictException({
          code: passportUniqueConflict(error)
            ? 'CUSTOMER_PASSPORT_NUMBER_EXISTS'
            : 'CUSTOMER_NATIONAL_ID_EXISTS',
          message: passportUniqueConflict(error)
            ? 'برای این شماره پاسپورت قبلاً پرونده ثبت شده است.'
            : 'برای این کد ملی قبلاً پرونده ثبت شده است.',
        });
      throw error;
    }
    return { data: await this.present(row, actor, traceId) };
  }

  /** Public module contract for atomic lead conversion; returns no sensitive fields. */
  async createPersonWithinTransaction(
    input: { firstName: string; lastName: string; nationalId: string },
    actor: AuthenticatedActor,
    branchId: string,
    transaction: Prisma.TransactionClient,
  ): Promise<{ id: string }> {
    if (!actor.permissions.includes('customers.create'))
      throw new ForbiddenException();
    const data = prepareMutation(
      {
        kind: 'person',
        ...input,
        displayName: `${input.firstName.trim()} ${input.lastName.trim()}`,
        roles: ['customer'],
      },
      false,
      this.nationalIdProtector.protect(input.nationalId),
    );
    try {
      const row = await this.repository.create(
        data,
        actor.userId,
        branchOf(actor, branchId),
        undefined,
        transaction,
      );
      return { id: row.id };
    } catch (error) {
      if (prismaCode(error) === 'P2002')
        throw new ConflictException({
          code: 'CUSTOMER_NATIONAL_ID_EXISTS',
          message:
            'این مشتری قبلاً ثبت شده است؛ از انتخاب مشتری موجود استفاده کنید.',
        });
      throw error;
    }
  }

  async update(
    id: string,
    input: CustomerMutationRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    if (!input.version)
      throw new BadRequestException('version برای ویرایش الزامی است.');
    const deniedSuppliedFields = Object.keys(input).filter(
      (field) =>
        field !== 'version' &&
        !hasAccessControl(actor.permissions, `field.customers.${field}`),
    );
    if (deniedSuppliedFields.length) {
      const existing = await this.repository.find(id, actor.branchIds);
      if (!existing)
        throw new NotFoundException({
          code: 'CUSTOMER_NOT_FOUND',
          message: 'مشتری یافت نشد.',
        });
      this.assertMutationFields(
        input,
        actor,
        this.mutationSnapshot(existing, deniedSuppliedFields),
      );
    }
    let row;
    try {
      row = await this.repository.update(
        id,
        actor.branchIds,
        prepareMutation(
          input,
          true,
          input.nationalId
            ? this.nationalIdProtector.protect(input.nationalId)
            : undefined,
          input.passportNumber
            ? this.nationalIdProtector.protectPassportNumber(
                input.passportNumber,
              )
            : undefined,
        ),
        input.version,
        actor.userId,
        branchOf(actor, requestedBranch),
        traceId,
      );
    } catch (error) {
      if (prismaCode(error) === 'P2002')
        throw new ConflictException({
          code: passportUniqueConflict(error)
            ? 'CUSTOMER_PASSPORT_NUMBER_EXISTS'
            : 'CUSTOMER_NATIONAL_ID_EXISTS',
          message: passportUniqueConflict(error)
            ? 'برای این شماره پاسپورت قبلاً پرونده ثبت شده است.'
            : 'برای این کد ملی قبلاً پرونده ثبت شده است.',
        });
      throw error;
    }
    if (!row) throw conflict();
    return { data: await this.present(row, actor, traceId) };
  }

  private mutationSnapshot(
    row: CustomerRow,
    deniedSuppliedFields: readonly string[],
  ): Record<string, unknown> {
    let nationalId: string | null = null;
    let passportNumber: string | null = null;
    try {
      if (deniedSuppliedFields.includes('nationalId'))
        nationalId = this.nationalIdProtector.decrypt(row);
      if (deniedSuppliedFields.includes('passportNumber'))
        passportNumber = this.nationalIdProtector.decryptPassportNumber({
          passportNumberEncrypted: row.passportNumberEncrypted ?? null,
          passportNumberIv: row.passportNumberIv ?? null,
          passportNumberAuthTag: row.passportNumberAuthTag ?? null,
          passportNumberKeyVersion: row.passportNumberKeyVersion ?? null,
        });
    } catch {
      // A denied unchanged sensitive value can still be omitted. Supplied values fail closed.
    }
    return {
      kind: row.kind.toLowerCase(),
      organizationId: row.organizationId,
      firstName: row.firstName,
      lastName: row.lastName,
      displayName: row.displayName,
      birthDate: row.birthDate?.toISOString().slice(0, 10) ?? null,
      nationalId,
      passportNumber,
      passportExpiryDate:
        row.passportExpiryDate?.toISOString().slice(0, 10) ?? null,
      passportFirstName: row.passportFirstName ?? null,
      passportLastName: row.passportLastName ?? null,
      gender: row.gender ?? null,
      nationalityCode: row.nationalityCode ?? null,
      passportIssuingCountryCode: row.passportIssuingCountryCode ?? null,
      birthCountryCode: row.birthCountryCode ?? null,
      roles: [
        ...(row.isCustomer ? ['customer'] : []),
        ...(row.isPassenger ? ['passenger'] : []),
      ].sort(),
      acquaintanceMethodId: row.acquaintanceMethodId,
    };
  }

  private assertMutationFields(
    input: CustomerMutationRequest,
    actor: AuthenticatedActor,
    current?: Readonly<Record<string, unknown>>,
  ) {
    const next = { ...input } as Record<string, unknown>;
    delete next.version;
    if (Array.isArray(next.roles)) next.roles = [...next.roles].sort();
    const denied = changedDeniedFields(
      actor.permissions,
      'field.customers',
      next,
      current,
    );
    if (denied.length)
      throw new ForbiddenException({
        code: 'CUSTOMER_FIELDS_RESTRICTED',
        controlIds: denied.map((field) => `field.customers.${field}`),
        message: 'ویرایش یک یا چند فیلد مشتری محدود شده است.',
      });
  }

  async remove(
    id: string,
    version: number,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    try {
      const removed = await this.repository.remove(
        id,
        version,
        actor.branchIds,
        actor.userId,
        traceId,
      );
      if (!removed) throw conflict();
      return { data: { id } };
    } catch (error) {
      if (isForeignKeyDependencyError(error))
        throw new ConflictException(
          'رکورد دیگری به این پرونده وابسته است. می‌توانید پرونده را غیرفعال کنید.',
        );
      throw error;
    }
  }

  async status(
    id: string,
    input: CustomerStatusRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    const row = await this.repository.setStatus(
      id,
      actor.branchIds,
      input.status === 'active',
      input.version,
      (input.reason ?? '').trim(),
      actor.userId,
      branchOf(actor, requestedBranch),
      traceId,
    );
    if (!row) throw conflict();
    return { data: await this.present(row, actor, traceId) };
  }

  async addContact(
    id: string,
    input: CustomerContactRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    const normalizedContact = normalizeContact(input.type, input.value);
    let row;
    try {
      row = await this.repository.addContact(
        id,
        actor.branchIds,
        {
          type: input.type,
          label: input.label ?? null,
          isPrimary: input.isPrimary ?? false,
          version: input.version,
          ...this.contactCrypto.protect(
            input.type,
            normalizedContact.normalized,
            normalizedContact.maskedValue,
          ),
        },
        actor.userId,
        branchOf(actor, requestedBranch),
        traceId,
      );
    } catch (error) {
      if (prismaCode(error) === 'P2002')
        throw new ConflictException({
          code: 'CUSTOMER_CONTACT_DUPLICATE',
          message: 'این اطلاعات تماس قبلاً برای مشتری ثبت شده است.',
        });
      throw error;
    }
    if (!row) throw conflict();
    return { data: await this.present(row, actor, traceId) };
  }

  async addAddress(
    id: string,
    input: CustomerAddressRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    let row;
    try {
      row = await this.repository.addAddress(
        id,
        actor.branchIds,
        input,
        actor.userId,
        branchOf(actor, requestedBranch),
        traceId,
      );
    } catch (error) {
      if (prismaCode(error) === 'P2003')
        throw new BadRequestException({
          code: 'INVALID_MASTER_DATA_REFERENCE',
          message: 'شهر انتخاب‌شده معتبر نیست.',
        });
      throw error;
    }
    if (!row) throw conflict();
    return { data: await this.present(row, actor, traceId) };
  }

  async addConsent(
    id: string,
    input: CustomerConsentRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    const normalizedInput = {
      ...input,
      source: input.source.trim(),
      reason: consentReason(input.reason),
    };
    const row = await this.repository.addConsent(
      id,
      actor.branchIds,
      normalizedInput,
      actor.userId,
      branchOf(actor, requestedBranch),
      traceId,
    );
    if (!row) throw conflict();
    return { data: await this.present(row, actor, traceId) };
  }

  async addCompanion(
    id: string,
    input: CustomerCompanionRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    if (id === input.relatedCustomerId)
      throw new BadRequestException({
        code: 'CUSTOMER_SELF_RELATION',
        message: 'مشتری نمی‌تواند همراه خودش باشد.',
      });
    const related = await this.repository.find(
      input.relatedCustomerId,
      actor.branchIds,
    );
    if (!related)
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'همراه در دامنه شعب مجاز یافت نشد.',
      });
    let row;
    try {
      row = await this.repository.addCompanion(
        id,
        actor.branchIds,
        input,
        actor.userId,
        branchOf(actor, requestedBranch),
        traceId,
      );
    } catch (error) {
      if (prismaCode(error) === 'P2002')
        throw new ConflictException({
          code: 'CUSTOMER_RELATION_EXISTS',
          message: 'این رابطه همراه قبلاً ثبت شده است.',
        });
      throw error;
    }
    if (!row) throw conflict();
    return { data: await this.present(row, actor, traceId) };
  }

  async detectDuplicates(
    sourceCustomerId: string,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    const branchId = branchOf(actor, requestedBranch);
    const inputs = await this.repository.duplicateInputs(sourceCustomerId, [
      branchId,
    ]);
    if (!inputs)
      throw new NotFoundException({
        code: 'CUSTOMER_NOT_FOUND',
        message: 'مشتری مبدأ یافت نشد.',
      });
    const sourceName =
      `${inputs.source.firstName ?? ''}|${inputs.source.lastName ?? ''}`.toLowerCase();
    const sourceHashes = new Set(
      inputs.source.contacts.map(({ valueFingerprint }) => valueFingerprint),
    );
    const results: DuplicateCandidate[] = [];
    for (const candidate of inputs.candidates) {
      let score = 0;
      const reasons: string[] = [];
      if (
        candidate.contacts.some(
          ({ valueFingerprint }) =>
            Boolean(valueFingerprint) && sourceHashes.has(valueFingerprint),
        )
      ) {
        score += 60;
        reasons.push('تماس یکسان');
      }
      if (
        sourceName !== '|' &&
        sourceName ===
          `${candidate.firstName ?? ''}|${candidate.lastName ?? ''}`.toLowerCase()
      ) {
        score += 25;
        reasons.push('نام و نام خانوادگی یکسان');
      }
      if (
        inputs.source.birthDate &&
        candidate.birthDate &&
        inputs.source.birthDate.getTime() === candidate.birthDate.getTime()
      ) {
        score += 15;
        reasons.push('تاریخ تولد یکسان');
      }
      if (score < 50) continue;
      const saved = await this.repository.saveDuplicateCandidate(
        { sourceCustomerId, candidateCustomerId: candidate.id, score, reasons },
        actor.userId,
        branchId,
        traceId,
      );
      results.push(duplicateDto(saved));
    }
    return { data: results, meta: { autoMergePerformed: false } };
  }

  async reviewDuplicate(
    id: string,
    input: DuplicateReviewRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    traceId?: string,
  ) {
    const branchId = branchOf(actor, requestedBranch);
    const row = await this.repository.reviewDuplicate(
      id,
      [branchId],
      input.status,
      (input.reason ?? '').trim(),
      input.version,
      actor.userId,
      branchId,
      traceId,
    );
    if (!row) throw conflict();
    return {
      data: duplicateDto(row),
      mergeProposal:
        input.status === 'merge-proposed'
          ? {
              duplicateCandidateId: row.id,
              sourceCustomerId: row.sourceCustomerId,
              targetCustomerId: row.candidateCustomerId,
              reason: input.reason ?? '',
              status: 'proposed' as const,
            }
          : null,
      mergeResult:
        input.status === 'merge-proposed'
          ? {
              status: 'blocked-by-open-decision' as const,
              code: 'MERGE_BLOCKED_BY_OPEN_DECISION' as const,
              mergedCustomerId: null,
            }
          : null,
    };
  }
}
