import {
  changedDeniedFields,
  hasAccessControl,
  isOptionalOperationReason,
} from '@nora/contracts';
import { isUUID } from 'class-validator';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  MasterCurrencyRateQuoteRequest,
} from '@nora/contracts';
import { AuditOutcome, MasterCurrencyRateStatus } from '@nora/database';
import type { Prisma } from '@nora/database';

import { DatabaseService } from '../database/database.service';
import type { CurrencyRateListDto } from './currency-rate.dto';

function branchOf(actor: AuthenticatedActor, requested?: string): string {
  const branchId = requested ?? actor.branchIds[0];
  if (!branchId || !actor.branchIds.includes(branchId))
    throw new ForbiddenException('شعبه مجاز برای این عملیات مشخص نشده است.');
  return branchId;
}

function redactedRate(
  row: Prisma.MasterDraftExchangeRateGetPayload<Record<string, never>>,
) {
  return {
    id: row.id,
    fromCurrencyId: row.fromCurrencyId,
    toCurrencyId: row.toCurrencyId,
    rate: String(row.rate),
    rateType: row.rateType,
    allowInverse: row.allowInverse,
    source: row.source,
    observedAt: row.observedAt,
    validFrom: row.validFrom,
    validTo: row.validTo,
    status: row.status,
    version: row.version,
    isAuthoritative: false,
  };
}

const nonMutatingAuditActions = [
  'master_data.export.requested',
  'master_data.export.downloaded',
  'master_data.organization_contact.unmask',
  'master_data.hotel_import.preview',
  'master_data.hotel_import.commit',
] as const;

type NotificationChangeKind =
  | 'created'
  | 'updated'
  | 'activated'
  | 'deactivated'
  | 'deleted'
  | 'approved'
  | 'rejected';

function snapshotObject(
  value: Prisma.JsonValue | null,
): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function notificationChangeKind(event: {
  action: string;
  beforeSnapshot: Prisma.JsonValue | null;
  afterSnapshot: Prisma.JsonValue | null;
}): NotificationChangeKind {
  if (event.action.endsWith('.approve')) return 'approved';
  if (event.action.endsWith('.reject')) return 'rejected';
  if (event.action.endsWith('.delete')) return 'deleted';
  if (event.action.endsWith('.create')) return 'created';

  const before = snapshotObject(event.beforeSnapshot);
  const after = snapshotObject(event.afterSnapshot);
  if (before.isActive !== after.isActive && typeof after.isActive === 'boolean')
    return after.isActive ? 'activated' : 'deactivated';
  return 'updated';
}

function notificationRecordLabel(value: Prisma.JsonValue | null) {
  const snapshot = snapshotObject(value);
  for (const key of [
    'name',
    'legalName',
    'englishName',
    'label',
    'code',
    'iso2Code',
  ]) {
    const candidate = snapshot[key];
    if (typeof candidate === 'string' && candidate.trim())
      return candidate.trim().slice(0, 120);
  }
  const from = snapshot.fromCurrencyCode;
  const to = snapshot.toCurrencyCode;
  if (typeof from === 'string' && typeof to === 'string')
    return `${from}/${to}`.slice(0, 120);
  return null;
}

@Injectable()
export class CurrencyRateService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  async createQuote(
    input: MasterCurrencyRateQuoteRequest,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    if (
      !actor.permissions.includes('master_data.create') ||
      !actor.permissions.includes('master_data.currency_rate.create')
    )
      throw new ForbiddenException('مجوز ثبت نرخ ارز وجود ندارد.');
    const actorBranchId = branchOf(actor, requestedBranch);
    const fromCode = input.fromCurrencyCode.trim().toUpperCase();
    const toCode = input.toCurrencyCode.trim().toUpperCase();
    if (
      !/^[A-Z]{3}$/.test(fromCode) ||
      !/^[A-Z]{3}$/.test(toCode) ||
      fromCode === toCode
    )
      throw new BadRequestException(
        'ارز مبدأ و مقصد باید معتبر و متفاوت باشند.',
      );
    const sides = [
      { rateType: 'BUY' as const, rate: input.buyRate },
      { rateType: 'SELL' as const, rate: input.sellRate },
    ].filter(
      (side): side is { rateType: 'BUY' | 'SELL'; rate: string } =>
        side.rate !== undefined,
    );
    if (
      !sides.length ||
      sides.some(
        ({ rate }) =>
          typeof rate !== 'string' ||
          !/^\d{1,14}(\.\d{1,10})?$/.test(rate) ||
          !/[1-9]/.test(rate),
      )
    )
      throw new BadRequestException(
        'حداقل یک نرخ مثبت با حداکثر ۱۴ رقم صحیح و ۱۰ رقم اعشار لازم است.',
      );
    const source = input.source?.trim() || 'ثبت دستی';
    if (source.length > 160)
      throw new BadRequestException('منبع نرخ حداکثر ۱۶۰ نویسه است.');
    const observedAt = input.observedAt
      ? new Date(input.observedAt)
      : new Date();
    const validFrom = input.validFrom ? new Date(input.validFrom) : observedAt;
    const validTo = input.validTo ? new Date(input.validTo) : null;
    if (
      [input.observedAt, input.validFrom, input.validTo].some(
        (value) =>
          value !== undefined &&
          (!/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
            Number.isNaN(new Date(value).getTime())),
      ) ||
      (validTo && validTo <= validFrom)
    )
      throw new BadRequestException(
        'زمان دارای منطقه زمانی و بازه اعتبار صحیح لازم است.',
      );
    const correctionReason = input.correctionReason?.trim() || null;
    if (correctionReason && correctionReason.length > 500)
      throw new BadRequestException('دلیل اصلاح حداکثر ۵۰۰ نویسه است.');

    return this.database.client.$transaction(async (tx) => {
      const currencies = await tx.masterCurrency.findMany({
        where: { code: { in: [fromCode, toCode] }, isActive: true },
      });
      const from = currencies.find((currency) => currency.code === fromCode);
      const to = currencies.find((currency) => currency.code === toCode);
      if (!from || !to)
        throw new BadRequestException('ارز فعال مبدأ یا مقصد یافت نشد.');
      const rows = [];
      for (const side of sides) {
        const row = await tx.masterDraftExchangeRate.create({
          data: {
            fromCurrencyId: from.id,
            toCurrencyId: to.id,
            rate: side.rate,
            rateType: side.rateType,
            source,
            observedAt,
            validFrom,
            validTo,
            correctionReason,
            // New reference quotes are final on registration, not pending a checker.
            // Keep the existing finalized-state representation and DB evidence.
            status: 'APPROVED',
            approvedByUserId: actor.userId,
            approvedAt: new Date(),
            isAuthoritative: false,
            createdByUserId: actor.userId,
            updatedByUserId: actor.userId,
          },
        });
        await tx.masterDataAuditEvent.create({
          data: {
            actorUserId: actor.userId,
            actorBranchId,
            action: 'master_data.create',
            resource: 'exchange-rates',
            entityId: row.id,
            outcome: AuditOutcome.SUCCESS,
            entityVersion: row.version,
            afterSnapshot: JSON.parse(
              JSON.stringify(redactedRate(row)),
            ) as Prisma.InputJsonValue,
            reason: correctionReason,
          },
        });
        rows.push({
          ...redactedRate(row),
          fromCurrencyCode: from.code,
          toCurrencyCode: to.code,
          createdByUserId: row.createdByUserId,
          approvedByUserId: row.approvedByUserId,
          approvedAt: row.approvedAt?.toISOString() ?? null,
        });
      }
      return { data: rows };
    });
  }

  async history(query: CurrencyRateListDto) {
    const observedFrom = query.observedFrom
      ? new Date(query.observedFrom)
      : undefined;
    const observedTo = query.observedTo
      ? new Date(query.observedTo)
      : undefined;
    if (observedFrom && observedTo && observedFrom > observedTo)
      throw new BadRequestException(
        'ابتدای بازه تاریخچه باید قبل از انتهای آن باشد.',
      );
    const where = {
      isActive: true,
      ...(query.search?.trim()
        ? {
            OR: [
              {
                source: {
                  contains: query.search.trim(),
                  mode: 'insensitive' as const,
                },
              },
              {
                fromCurrency: {
                  code: {
                    contains: query.search.trim().toUpperCase(),
                    mode: 'insensitive' as const,
                  },
                },
              },
              {
                toCurrency: {
                  code: {
                    contains: query.search.trim().toUpperCase(),
                    mode: 'insensitive' as const,
                  },
                },
              },
            ],
          }
        : {}),
      ...(query.fromCurrencyId ? { fromCurrencyId: query.fromCurrencyId } : {}),
      ...(query.toCurrencyId ? { toCurrencyId: query.toCurrencyId } : {}),
      ...(query.columnFilter1?.trim()
        ? {
            fromCurrency: {
              code: {
                contains: query.columnFilter1.trim(),
                mode: 'insensitive' as const,
              },
            },
          }
        : {}),
      ...(query.columnFilter2?.trim()
        ? {
            toCurrency: {
              code: {
                contains: query.columnFilter2.trim(),
                mode: 'insensitive' as const,
              },
            },
          }
        : {}),
      ...(query.rateType ? { rateType: query.rateType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(observedFrom || observedTo
        ? {
            observedAt: {
              ...(observedFrom ? { gte: observedFrom } : {}),
              ...(observedTo ? { lte: observedTo } : {}),
            },
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.database.client.masterDraftExchangeRate.findMany({
        where,
        include: { fromCurrency: true, toCurrency: true },
        orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: Math.min(query.pageSize, 100),
      }),
      this.database.client.masterDraftExchangeRate.count({ where }),
    ]);
    return {
      data: data.map((row) => ({
        ...redactedRate(row),
        fromCurrencyCode: row.fromCurrency.code,
        toCurrencyCode: row.toCurrency.code,
        createdByUserId: row.createdByUserId,
        approvedByUserId: row.approvedByUserId,
        approvedAt: row.approvedAt,
      })),
      meta: { page: query.page, pageSize: query.pageSize, total },
    };
  }

  async current(
    fromCurrencyId: string,
    toCurrencyId: string,
    rateType: 'BUY' | 'SELL' | 'REFERENCE',
  ) {
    const now = new Date();
    const row = await this.database.client.masterDraftExchangeRate.findFirst({
      where: {
        fromCurrencyId,
        toCurrencyId,
        rateType,
        isActive: true,
        status: MasterCurrencyRateStatus.APPROVED,
        validFrom: { lte: now },
        OR: [{ validTo: null }, { validTo: { gt: now } }],
      },
      include: { fromCurrency: true, toCurrency: true },
      orderBy: [{ validFrom: 'desc' }, { approvedAt: 'desc' }],
    });
    return {
      data: row
        ? {
            ...redactedRate(row),
            fromCurrencyCode: row.fromCurrency.code,
            toCurrencyCode: row.toCurrency.code,
          }
        : null,
    };
  }

  async websiteSellRates() {
    const now = new Date();
    const rows = await this.database.client.masterDraftExchangeRate.findMany({
      where: {
        isActive: true,
        status: MasterCurrencyRateStatus.APPROVED,
        rateType: 'SELL',
        rate: { gt: 0 },
        fromCurrency: { code: { in: ['USD', 'EUR', 'TRY'] }, isActive: true },
        toCurrency: { code: 'IRR', isActive: true },
        validFrom: { lte: now },
        OR: [{ validTo: null }, { validTo: { gt: now } }],
      },
      select: {
        rate: true,
        validFrom: true,
        validTo: true,
        fromCurrency: { select: { code: true } },
      },
      orderBy: [{ validFrom: 'desc' }, { approvedAt: 'desc' }, { id: 'desc' }],
      distinct: ['fromCurrencyId'],
    });
    return rows.map((row) => ({
      currencyCode: row.fromCurrency.code,
      rateType: 'SELL' as const,
      quoteCurrencyCode: 'IRR' as const,
      rate: row.rate.toFixed(),
      validFrom: row.validFrom.toISOString(),
      validTo: row.validTo?.toISOString() ?? null,
    }));
  }

  async mutate(
    id: string,
    input: { expectedVersion: number; rate?: string; source?: string },
    operation: 'update' | 'delete',
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const permission =
      operation === 'delete' ? 'master_data.delete' : 'master_data.update';
    if (
      !actor.permissions.includes(permission) ||
      !actor.permissions.includes('master_data.currency_rate.create') ||
      !hasAccessControl(
        actor.permissions,
        'master-data.resource.exchange-rates',
      )
    )
      throw new ForbiddenException('مجوز لازم برای این عملیات وجود ندارد.');
    const actorBranchId = branchOf(actor, requestedBranch);
    if (
      !isUUID(id) ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 1 ||
      input.expectedVersion > 2147483647
    )
      throw new BadRequestException('شناسه یا نسخه نرخ معتبر نیست.');
    const patch: { rate?: string; source?: string } = {};
    if (operation === 'update') {
      if (input.rate !== undefined) {
        if (
          typeof input.rate !== 'string' ||
          !/^\d{1,14}(\.\d{1,10})?$/.test(input.rate) ||
          !/[1-9]/.test(input.rate)
        )
          throw new BadRequestException('مقدار نرخ معتبر نیست.');
        patch.rate = input.rate;
      }
      if (input.source !== undefined) {
        if (
          typeof input.source !== 'string' ||
          input.source.trim().length > 160
        )
          throw new BadRequestException('منبع نرخ حداکثر ۱۶۰ نویسه است.');
        patch.source = input.source.trim() || 'ثبت دستی';
      }
      if (!Object.keys(patch).length)
        throw new BadRequestException('مقدار نرخ معتبر نیست.');
    }
    return this.database.client.$transaction(async (tx) => {
      const before = await tx.masterDraftExchangeRate.findUnique({
        where: { id },
      });
      if (!before || !before.isActive)
        throw new NotFoundException('نرخ ارز یافت نشد.');
      if (before.isAuthoritative)
        throw new ForbiddenException('ویرایش نرخ عملیاتی مجاز نیست.');
      if (
        operation === 'update' &&
        changedDeniedFields(
          actor.permissions,
          'field.master-data.exchange-rates',
          patch,
          { rate: before.rate.toString(), source: before.source },
        ).length
      )
        throw new ForbiddenException(
          'ویرایش یک یا چند فیلد اطلاعات پایه محدود شده است.',
        );
      const changed = await tx.masterDraftExchangeRate.updateMany({
        where: {
          id,
          version: input.expectedVersion,
          isActive: true,
          isAuthoritative: false,
        },
        data: {
          ...(operation === 'delete'
            ? {
                isActive: false,
                deactivatedAt: new Date(),
                deactivatedByUserId: actor.userId,
              }
            : patch),
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1)
        throw new ConflictException({
          code: 'CONCURRENT_MODIFICATION',
          message: 'نرخ هم‌زمان تغییر کرده است.',
        });
      const row = await tx.masterDraftExchangeRate.findUniqueOrThrow({
        where: { id },
      });
      await tx.masterDataAuditEvent.create({
        data: {
          actorUserId: actor.userId,
          actorBranchId,
          action: `master_data.${operation}`,
          resource: 'exchange-rates',
          entityId: id,
          entityVersion: row.version,
          outcome: AuditOutcome.SUCCESS,
          beforeSnapshot: JSON.parse(
            JSON.stringify({
              ...redactedRate(before),
              isActive: before.isActive,
            }),
          ) as Prisma.InputJsonValue,
          afterSnapshot: JSON.parse(
            JSON.stringify({
              ...redactedRate(row),
              isActive: row.isActive,
              deactivatedAt: row.deactivatedAt,
              deactivatedByUserId: row.deactivatedByUserId,
            }),
          ) as Prisma.InputJsonValue,
        },
      });
      return { data: { ...redactedRate(row), isActive: row.isActive } };
    });
  }

  decide(
    id: string,
    expectedVersion: number,
    reason: string,
    decision: 'approve' | 'reject',
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const normalizedReason = (reason ?? '').trim();
    if (!isOptionalOperationReason(normalizedReason))
      throw new BadRequestException('دلیل تصمیم الزامی است.');
    return this.database.client.$transaction(async (tx) => {
      const before = await tx.masterDraftExchangeRate.findUnique({
        where: { id },
      });
      if (!before || before.isActive === false)
        throw new NotFoundException('نرخ ارز یافت نشد.');
      if (before.status !== MasterCurrencyRateStatus.DRAFT)
        throw new ConflictException({
          code: 'CURRENCY_RATE_IMMUTABLE',
          message: 'فقط نرخ Draft قابل تصمیم‌گیری است.',
        });
      if (before.createdByUserId === actor.userId)
        throw new ForbiddenException(
          'ثبت‌کننده نرخ نمی‌تواند تأییدکننده یا ردکننده همان نرخ باشد.',
        );
      const nextStatus =
        decision === 'approve'
          ? MasterCurrencyRateStatus.APPROVED
          : MasterCurrencyRateStatus.REJECTED;
      const changed = await tx.masterDraftExchangeRate.updateMany({
        where: {
          id,
          version: expectedVersion,
          status: MasterCurrencyRateStatus.DRAFT,
          isActive: true,
        },
        data: {
          status: nextStatus,
          decisionReason: normalizedReason,
          approvedByUserId: decision === 'approve' ? actor.userId : null,
          approvedAt: decision === 'approve' ? new Date() : null,
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1)
        throw new ConflictException({
          code: 'CONCURRENT_MODIFICATION',
          message: 'نرخ هم‌زمان تغییر کرده است.',
        });
      const row = await tx.masterDraftExchangeRate.findUniqueOrThrow({
        where: { id },
      });
      await tx.masterDataAuditEvent.create({
        data: {
          actorUserId: actor.userId,
          actorBranchId: branchOf(actor, requestedBranch),
          action: `master_data.currency_rate.${decision}`,
          resource: 'exchange-rates',
          entityId: id,
          outcome: AuditOutcome.SUCCESS,
          beforeSnapshot: JSON.parse(
            JSON.stringify(redactedRate(before)),
          ) as Prisma.InputJsonValue,
          afterSnapshot: JSON.parse(
            JSON.stringify(redactedRate(row)),
          ) as Prisma.InputJsonValue,
          entityVersion: row.version,
          reason: normalizedReason,
        },
      });
      return { data: redactedRate(row) };
    });
  }

  async audit(resource: string, entityId: string, page = 1) {
    const pageSize = 25;
    const [data, total] = await Promise.all([
      this.database.client.masterDataAuditEvent.findMany({
        where: { resource, entityId },
        orderBy: { occurredAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.database.client.masterDataAuditEvent.count({
        where: { resource, entityId },
      }),
    ]);
    return { data, meta: { page, pageSize, total } };
  }

  async notifications(limit = 25) {
    const take = Math.min(60, Math.max(1, Math.trunc(limit) || 25));
    const events = await this.database.client.masterDataAuditEvent.findMany({
      where: {
        outcome: AuditOutcome.SUCCESS,
        action: { notIn: [...nonMutatingAuditActions] },
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take,
      select: {
        id: true,
        action: true,
        resource: true,
        entityId: true,
        entityVersion: true,
        occurredAt: true,
        beforeSnapshot: true,
        afterSnapshot: true,
      },
    });
    return {
      data: events.map((event) => ({
        id: event.id,
        action: event.action,
        changeKind: notificationChangeKind(event),
        resource: event.resource,
        entityId: event.entityId,
        entityVersion: event.entityVersion,
        recordLabel: notificationRecordLabel(
          event.afterSnapshot ?? event.beforeSnapshot,
        ),
        occurredAt: event.occurredAt.toISOString(),
      })),
      meta: { limit: take },
    };
  }
}
