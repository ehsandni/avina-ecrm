import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type {
  CustomerAddressRequest,
  CustomerContactRequest,
  CustomerDetail,
  CustomerListQuery,
  CustomerSummary,
} from '@nora/contracts';
import {
  AuditOutcome,
  CustomerDuplicateReviewStatus,
  type CustomerAddressType,
  type CustomerConsentChannel,
  type CustomerConsentPurpose,
  type CustomerConsentStatus,
  type CustomerContactType,
  type CustomerKind,
  type CustomerRelationshipType,
  type Prisma,
} from '@nora/database';

import { DatabaseService } from '../database/database.service';
import { findCustomerDocumentReference } from '../documents/customer-document-reference.public';
import { findCustomerQuoteReference } from '../package-pricing/customer-quote-reference.public';
import { findCustomerContractReference } from '../sales/customer-dossier.public';
import {
  childAuditSnapshot,
  controlledAuditReason,
  customerAuditSnapshot,
  duplicateAuditSnapshot,
} from './customer-audit';

export interface CustomerRow {
  ledgerCompanyCode?: string | null;
  ledgerCompanyEnvelope?: string | null;
  ledgerPersonCode?: string | null;
  ledgerPersonEnvelope?: string | null;
  customerCode?: string | null;
  id: string;
  kind: CustomerKind;
  organizationId: string | null;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
  birthDate: Date | null;
  nationalIdEncrypted: string | null;
  nationalIdIv: string | null;
  nationalIdAuthTag: string | null;
  nationalIdKeyVersion: number | null;
  nationalIdMasked: string | null;
  passportNumberFingerprint?: string | null;
  passportNumberEncrypted?: string | null;
  passportNumberIv?: string | null;
  passportNumberAuthTag?: string | null;
  passportNumberKeyVersion?: number | null;
  passportNumberMasked?: string | null;
  passportExpiryDate?: Date | null;
  passportFirstName?: string | null;
  passportLastName?: string | null;
  gender?: string | null;
  nationalityCode?: string | null;
  passportIssuingCountryCode?: string | null;
  birthCountryCode?: string | null;
  isActive: boolean;
  isCustomer: boolean;
  isPassenger: boolean;
  acquaintanceMethodId: string | null;
  ownerBranchId: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  contacts?: Array<{
    id: string;
    type: CustomerContactType;
    label: string | null;
    maskedValue: string;
    encryptedValue: string | null;
    encryptionIv: string | null;
    encryptionAuthTag: string | null;
    encryptionKeyVersion: number | null;
    valueFingerprint: string | null;
    isPrimary: boolean;
    verifiedAt: Date | null;
    createdAt: Date;
  }>;
  addresses?: Array<{
    id: string;
    type: CustomerAddressType;
    label: string;
    cityId: string | null;
    isPrimary: boolean;
    createdAt: Date;
  }>;
  consents?: Array<{
    id: string;
    purpose: CustomerConsentPurpose;
    channel: CustomerConsentChannel;
    status: CustomerConsentStatus;
    source: string;
    reason: string;
    occurredAt: Date;
    createdAt: Date;
  }>;
  relationships?: Array<{
    id: string;
    relatedCustomerId: string;
    relationshipType: CustomerRelationshipType;
    createdAt: Date;
    relatedCustomer: { displayName: string };
  }>;
  _count?: { relationships: number };
}

export interface CustomerStatusHistoryRow {
  id: string;
  fromStatus: string;
  toStatus: string;
  reason: string;
  changedByUserId: string;
  actorBranchId: string;
  changedAt: Date;
  changedBy: { displayName: string };
}

export interface CustomerAuditRow {
  id: string;
  action: string;
  outcome: string;
  reason: string | null;
  actorUserId: string;
  actorBranchId: string;
  traceId: string | null;
  occurredAt: Date;
  actor: { displayName: string };
}

const detailInclude: Prisma.CustomerInclude = {
  contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
  addresses: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
  consents: { orderBy: { occurredAt: 'desc' } },
  relationships: {
    include: { relatedCustomer: { select: { displayName: true } } },
    orderBy: { createdAt: 'asc' },
  },
  _count: { select: { relationships: true } },
};

function json(value: unknown): object {
  return JSON.parse(JSON.stringify(value)) as object;
}

const lower = (value: string) => value.toLowerCase().replaceAll('_', '-');

function utcRange(from: string | null, to: string | null) {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(from) } : {}),
    ...(to
      ? {
          lte: new Date(
            /^\d{4}-\d{2}-\d{2}$/.test(to) ? `${to}T23:59:59.999Z` : to,
          ),
        }
      : {}),
  };
}

export function toCustomerSummary(row: CustomerRow): CustomerSummary {
  const primary =
    row.contacts?.find(
      ({ isPrimary, type }) => isPrimary && type === 'PHONE',
    ) ?? row.contacts?.find(({ type }) => type === 'PHONE');
  const latestConsent = row.consents?.[0];
  return {
    id: row.id,
    customerCode: row.customerCode ?? null,
    kind: lower(row.kind) as CustomerSummary['kind'],
    organizationId: row.organizationId,
    displayName: row.displayName,
    status: row.isActive ? 'active' : 'inactive',
    roles: [
      ...(row.isCustomer ? (['customer'] as const) : []),
      ...(row.isPassenger ? (['passenger'] as const) : []),
    ],
    maskedPrimaryContact: primary?.maskedValue ?? null,
    maskedNationalId: row.nationalIdMasked ?? null,
    maskedPassportNumber: row.passportNumberMasked ?? null,
    currentConsentStatus: latestConsent
      ? (lower(latestConsent.status) as 'granted' | 'revoked')
      : 'not-recorded',
    companionCount: row._count?.relationships ?? row.relationships?.length ?? 0,
    ownerBranchId: row.ownerBranchId,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toCustomerDetail(
  row: CustomerRow,
  sensitive: boolean,
): CustomerDetail {
  return {
    ...toCustomerSummary(row),
    firstName: row.firstName,
    lastName: row.lastName,
    birthDate:
      sensitive && row.birthDate
        ? row.birthDate.toISOString().slice(0, 10)
        : null,
    birthDateMasked: Boolean(row.birthDate) && !sensitive,
    nationalId: null,
    passportNumber: null,
    passportExpiryDate:
      row.passportExpiryDate?.toISOString().slice(0, 10) ?? null,
    passportFirstName: row.passportFirstName ?? null,
    passportLastName: row.passportLastName ?? null,
    gender: row.gender === 'M' || row.gender === 'F' ? row.gender : null,
    nationalityCode: row.nationalityCode ?? null,
    passportIssuingCountryCode: row.passportIssuingCountryCode ?? null,
    birthCountryCode: row.birthCountryCode ?? null,
    acquaintanceMethodId: row.acquaintanceMethodId,
    contacts: (row.contacts ?? []).map((contact) => ({
      id: contact.id,
      type: lower(contact.type) as 'phone' | 'email',
      label: contact.label,
      maskedValue: contact.maskedValue,
      value: null,
      isPrimary: contact.isPrimary,
      verifiedAt: contact.verifiedAt?.toISOString() ?? null,
      createdAt: contact.createdAt.toISOString(),
    })),
    addresses: (row.addresses ?? []).map((address) => ({
      id: address.id,
      type: lower(address.type) as CustomerDetail['addresses'][number]['type'],
      label: address.label,
      cityId: address.cityId,
      isPrimary: address.isPrimary,
      createdAt: address.createdAt.toISOString(),
    })),
    consents: (row.consents ?? []).map((consent) => ({
      id: consent.id,
      purpose: lower(consent.purpose) as 'marketing',
      channel: lower(
        consent.channel,
      ) as CustomerDetail['consents'][number]['channel'],
      status: lower(consent.status) as 'granted' | 'revoked',
      source: consent.source,
      reason: consent.reason,
      occurredAt: consent.occurredAt.toISOString(),
      createdAt: consent.createdAt.toISOString(),
    })),
    companions: (row.relationships ?? []).map((relationship) => ({
      id: relationship.id,
      relatedCustomerId: relationship.relatedCustomerId,
      relatedDisplayName: relationship.relatedCustomer.displayName,
      relationshipType: lower(
        relationship.relationshipType,
      ) as CustomerDetail['companions'][number]['relationshipType'],
      createdAt: relationship.createdAt.toISOString(),
    })),
    mergeAvailability: 'blocked-by-open-decision',
  };
}

@Injectable()
export class CustomerRepository {
  /** Workflow options deliberately exclude contacts, identity documents and dossier fields. */
  async selectionOptions(
    branchIds: readonly string[],
    query: { search: string; kind: string; page: number; pageSize: number },
    marketing = false,
  ) {
    const rows = await this.database.client.customer.findMany({
      where: {
        ownerBranchId: { in: [...branchIds] },
        mergedIntoId: null,
        isActive: true,
        ...(query.kind !== 'all'
          ? {
              kind:
                query.kind === 'person'
                  ? ('PERSON' as const)
                  : ('ORGANIZATION' as const),
            }
          : {}),
        ...(query.search
          ? {
              displayName: {
                contains: query.search,
                mode: 'insensitive' as const,
              },
            }
          : {}),
        ...(marketing
          ? {
              isCustomer: true,
              consents: {
                some: {
                  purpose: 'MARKETING' as const,
                  status: 'GRANTED' as const,
                },
              },
            }
          : {}),
      },
      select: {
        id: true,
        displayName: true,
        ...(!marketing
          ? { ledgerPersonCode: true, ledgerCompanyCode: true }
          : {}),
        consents: {
          where: { purpose: 'MARKETING' },
          orderBy: { occurredAt: 'desc' },
          take: 1,
          select: { status: true },
        },
      },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    return rows
      .filter((row) => !marketing || row.consents[0]?.status === 'GRANTED')
      .map((row) => ({
        id: row.id,
        displayName: row.displayName,
        ...(!marketing && row.ledgerCompanyCode
          ? { companyCode: row.ledgerCompanyCode }
          : {}),
        ...(!marketing && row.ledgerPersonCode
          ? { personCode: row.ledgerPersonCode }
          : {}),
      }));
  }
  ledgerCompanyTransaction<T>(
    action: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    return this.database.client.$transaction(action);
  }
  salesPartyKinds(ids: readonly string[]) {
    return this.database.client.customer.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, kind: true },
    });
  }

  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  callCenterCandidates(branchId: string, fingerprints: string[]) {
    return this.database.client.customer.findMany({
      where: {
        ownerBranchId: branchId,
        mergedIntoId: null,
        contacts: {
          some: { type: 'PHONE', valueFingerprint: { in: fingerprints } },
        },
      },
      select: { id: true, displayName: true, isActive: true },
      orderBy: { id: 'asc' },
      take: 51,
    });
  }
  async callCenterReference(
    tx: Prisma.TransactionClient,
    id: string,
    branchId: string,
  ) {
    await tx.$queryRaw`SELECT id FROM customers WHERE id=${id}::uuid FOR SHARE`;
    return tx.customer.findFirst({
      where: { id, ownerBranchId: branchId, mergedIntoId: null },
      select: { id: true, displayName: true, isActive: true },
    });
  }
  async list(branchIds: readonly string[], query: CustomerListQuery) {
    const where: Record<string, unknown> = {
      ownerBranchId: { in: [...branchIds] },
      mergedIntoId: null,
    };
    if (query.kind && query.kind !== 'all')
      where.kind = query.kind === 'person' ? 'PERSON' : 'ORGANIZATION';
    if (query.status !== 'all') where.isActive = query.status === 'active';
    if (query.role === 'customer') where.isCustomer = true;
    if (query.role === 'passenger') where.isPassenger = true;
    if (query.acquaintanceMethodId && query.acquaintanceMethodId !== 'all')
      where.acquaintanceMethodId = query.acquaintanceMethodId;
    const createdAt = utcRange(
      query.createdFrom ?? null,
      query.createdTo ?? null,
    );
    const updatedAt = utcRange(
      query.updatedFrom ?? null,
      query.updatedTo ?? null,
    );
    if (createdAt) where.createdAt = createdAt;
    if (updatedAt) where.updatedAt = updatedAt;
    if (query.search) {
      const exactCustomerId =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          query.search,
        )
          ? query.search
          : null;
      where.OR = [
        ...(exactCustomerId ? [{ id: exactCustomerId }] : []),
        { displayName: { contains: query.search, mode: 'insensitive' } },
        { firstName: { contains: query.search, mode: 'insensitive' } },
        { lastName: { contains: query.search, mode: 'insensitive' } },
        {
          contacts: {
            some: {
              maskedValue: { contains: query.search, mode: 'insensitive' },
            },
          },
        },
      ];
    }
    const threeMonthsAgo = new Date();
    threeMonthsAgo.setUTCMonth(threeMonthsAgo.getUTCMonth() - 3);
    const filteredCreatedAt = where.createdAt as
      { gte?: Date; lte?: Date } | undefined;
    const newCustomerCreatedAt = {
      ...(filteredCreatedAt ?? {}),
      gte:
        filteredCreatedAt?.gte && filteredCreatedAt.gte > threeMonthsAgo
          ? filteredCreatedAt.gte
          : threeMonthsAgo,
    };
    const [rows, total, totalCustomers, totalPassengers, newCustomers] =
      await Promise.all([
        this.database.client.customer.findMany({
          where,
          include: {
            contacts: {
              where: { type: 'PHONE' },
              orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
              take: 1,
            },
            consents: { orderBy: { occurredAt: 'desc' }, take: 1 },
            _count: { select: { relationships: true } },
          },
          orderBy: { [query.sortBy]: query.sortDirection },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        this.database.client.customer.count({ where }),
        this.database.client.customer.count({
          where: { ...where, isCustomer: true },
        }),
        this.database.client.customer.count({
          where: { ...where, isPassenger: true },
        }),
        this.database.client.customer.count({
          where: {
            ...where,
            isCustomer: true,
            createdAt: newCustomerCreatedAt,
          },
        }),
      ]);
    return {
      rows: rows as unknown as CustomerRow[],
      total,
      metrics: {
        totalCustomers,
        totalPassengers,
        newCustomersLastThreeMonths: newCustomers,
      },
    };
  }

  async find(id: string, branchIds: readonly string[]) {
    return this.database.client.customer.findFirst({
      where: { id, ownerBranchId: { in: [...branchIds] }, mergedIntoId: null },
      include: detailInclude,
    }) as unknown as Promise<CustomerRow | null>;
  }

  async findRegistration(fingerprint: string, branchIds: readonly string[]) {
    const match = await this.database.client.customer.findFirst({
      where: {
        nationalIdFingerprint: fingerprint,
        ownerBranchId: { in: [...branchIds] },
        mergedIntoId: null,
        isActive: true,
        kind: 'PERSON',
      },
      select: { id: true },
    });
    return match ? this.find(match.id, branchIds) : null;
  }

  async findWebsitePassport(fingerprint: string, branchId: string) {
    return this.database.client.customer.findFirst({
      where: {
        passportNumberFingerprint: fingerprint,
        ownerBranchId: branchId,
        kind: 'PERSON',
        mergedIntoId: null,
        isActive: true,
      },
      select: {
        id: true,
        displayName: true,
        birthDate: true,
        passportFirstName: true,
        passportLastName: true,
      },
    });
  }

  /** Constraint probe owned by Customers. Never return these records to a website. */
  async websiteIdentityCandidates(
    nationalIdFingerprint?: string,
    passportNumberFingerprint?: string,
  ) {
    const OR = [
      ...(nationalIdFingerprint ? [{ nationalIdFingerprint }] : []),
      ...(passportNumberFingerprint ? [{ passportNumberFingerprint }] : []),
    ];
    if (!OR.length) return [];
    return this.database.client.customer.findMany({
      where: { OR },
      take: 2,
      select: {
        id: true,
        ownerBranchId: true,
        mergedIntoId: true,
        isActive: true,
        kind: true,
        nationalIdFingerprint: true,
        passportNumberFingerprint: true,
      },
    });
  }

  async statusHistory(id: string, branchIds: readonly string[]) {
    const customer = await this.database.client.customer.findFirst({
      where: { id, ownerBranchId: { in: [...branchIds] }, mergedIntoId: null },
      select: { id: true },
    });
    if (!customer) return null;
    return this.database.client.customerStatusHistory.findMany({
      where: { customerId: id },
      include: { changedBy: { select: { displayName: true } } },
      orderBy: { changedAt: 'desc' },
      take: 200,
    }) as unknown as Promise<CustomerStatusHistoryRow[]>;
  }

  async audit(id: string, branchIds: readonly string[]) {
    const customer = await this.database.client.customer.findFirst({
      where: { id, ownerBranchId: { in: [...branchIds] }, mergedIntoId: null },
      select: { id: true },
    });
    if (!customer) return null;
    const candidates =
      await this.database.client.customerDuplicateCandidate.findMany({
        where: {
          OR: [{ sourceCustomerId: id }, { candidateCustomerId: id }],
          sourceCustomer: { ownerBranchId: { in: [...branchIds] } },
          candidateCustomer: { ownerBranchId: { in: [...branchIds] } },
        },
        select: { id: true },
      });
    return this.database.client.customerAuditEvent.findMany({
      where: {
        OR: [
          { entityType: 'customer', entityId: id },
          {
            entityType: 'customer_duplicate_candidate',
            entityId: {
              in: candidates.map(({ id: candidateId }) => candidateId),
            },
          },
        ],
      },
      select: {
        id: true,
        action: true,
        outcome: true,
        reason: true,
        actorUserId: true,
        actorBranchId: true,
        traceId: true,
        occurredAt: true,
        actor: { select: { displayName: true } },
      },
      orderBy: { occurredAt: 'desc' },
      take: 200,
    }) as unknown as Promise<CustomerAuditRow[]>;
  }

  async resolveSalesOrganization(
    organizationId: string,
    displayName: string,
    branchId: string,
    actorUserId: string,
    traceId?: string,
  ) {
    return this.database.client.$transaction(async (transaction) => {
      const key = JSON.stringify(['sales-agency', branchId, organizationId]);
      await transaction.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      const rows = await transaction.customer.findMany({
        where: {
          organizationId,
          ownerBranchId: branchId,
          kind: 'ORGANIZATION',
          mergedIntoId: null,
        },
        include: detailInclude,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const active = rows.find((row) => row.isActive && row.isCustomer);
      if (active) return active as unknown as CustomerRow;
      if (rows.length) return null;
      return this.create(
        {
          kind: 'ORGANIZATION',
          organizationId,
          displayName,
          isCustomer: true,
          isPassenger: false,
          isActive: true,
        },
        actorUserId,
        branchId,
        traceId,
        transaction,
      );
    });
  }

  async createSalesRegistration(
    data: Record<string, unknown>,
    actorUserId: string,
    actorBranchId: string,
    key: string,
    requestHash: string,
    traceId?: string,
    refreshNames = false,
  ) {
    return this.database.client.$transaction(async (transaction) => {
      const receipt = `sales-person:${key}`;
      const lock = JSON.stringify([receipt, actorUserId, actorBranchId]);
      await transaction.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      const previous = await transaction.customerAuditEvent.findFirst({
        where: {
          actorUserId,
          actorBranchId,
          action: 'customers.sales-registration',
          traceId: receipt,
          outcome: AuditOutcome.SUCCESS,
        },
        select: { entityId: true, afterSnapshot: true },
      });
      if (previous) {
        if (!previous.entityId)
          throw new ConflictException('Registration receipt is incomplete.');
        const snapshot = previous.afterSnapshot as {
          requestHash?: string;
        } | null;
        if (!refreshNames && snapshot?.requestHash !== requestHash)
          throw new ConflictException(
            'Registration key was already used for different input.',
          );
        const row = await transaction.customer.findFirst({
          where: {
            id: previous.entityId,
            ownerBranchId: actorBranchId,
            kind: 'PERSON',
            mergedIntoId: null,
            isActive: true,
          },
          include: detailInclude,
        });
        if (!row)
          throw new ConflictException(
            'Registered person is no longer available.',
          );
        if (refreshNames) {
          const names = {
            firstName: String(data.firstName ?? ''),
            lastName: String(data.lastName ?? ''),
            displayName: String(data.displayName ?? ''),
          };
          if (
            names.firstName !== row.firstName ||
            names.lastName !== row.lastName ||
            names.displayName !== row.displayName
          ) {
            const changed = await transaction.customer.update({
              where: { id: row.id, version: row.version },
              data: {
                ...names,
                version: { increment: 1 },
                updatedByUserId: actorUserId,
              },
              include: detailInclude,
            });
            await transaction.customerAuditEvent.create({
              data: {
                actorUserId,
                actorBranchId,
                action: 'customers.update',
                outcome: AuditOutcome.SUCCESS,
                entityType: 'customer',
                entityId: row.id,
                afterSnapshot: json(customerAuditSnapshot(changed)),
                traceId: traceId ?? null,
              },
            });
            return changed as unknown as CustomerRow;
          }
        }
        return row as unknown as CustomerRow;
      }
      const row = await this.create(
        data,
        actorUserId,
        actorBranchId,
        traceId,
        transaction,
      );
      await transaction.customerAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'customers.sales-registration',
          entityType: 'customer',
          entityId: row.id,
          outcome: AuditOutcome.SUCCESS,
          traceId: receipt,
          afterSnapshot: json({ requestHash }),
        },
      });
      return row;
    });
  }

  async create(
    data: Record<string, unknown>,
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
    existingTransaction?: Prisma.TransactionClient,
  ) {
    const work = async (transaction: Prisma.TransactionClient) => {
      const row = await transaction.customer.create({
        data: {
          ...data,
          ownerBranchId: actorBranchId,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        } as Prisma.CustomerUncheckedCreateInput,
        include: detailInclude,
      });
      await transaction.customerStatusHistory.create({
        data: {
          customerId: row.id,
          fromStatus: 'none',
          toStatus: 'active',
          reason: 'customer-created',
          changedByUserId: actorUserId,
          actorBranchId,
        },
      });
      await transaction.customerAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'customers.create',
          entityType: 'customer',
          entityId: row.id,
          outcome: AuditOutcome.SUCCESS,
          afterSnapshot: json(customerAuditSnapshot(row)),
          traceId: traceId ?? null,
        },
      });
      return row as unknown as CustomerRow;
    };
    return existingTransaction
      ? work(existingTransaction)
      : this.database.client.$transaction(work);
  }

  async update(
    id: string,
    branchIds: readonly string[],
    data: Record<string, unknown>,
    expectedVersion: number,
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
    existingTransaction?: Prisma.TransactionClient,
  ) {
    const work = async (transaction: Prisma.TransactionClient) => {
      const before = await transaction.customer.findFirst({
        where: {
          id,
          ownerBranchId: { in: [...branchIds] },
          mergedIntoId: null,
        },
      });
      if (!before || before.version !== expectedVersion) return null;
      const claim = await transaction.customer.updateMany({
        where: { id, version: expectedVersion },
        data: { version: { increment: 1 }, updatedByUserId: actorUserId },
      });
      if (claim.count !== 1) return null;
      const row = await transaction.customer.update({
        where: { id },
        data,
        include: detailInclude,
      });
      await transaction.customerAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'customers.update',
          entityType: 'customer',
          entityId: id,
          outcome: AuditOutcome.SUCCESS,
          beforeSnapshot: json(customerAuditSnapshot(before)),
          afterSnapshot: json(customerAuditSnapshot(row, Object.keys(data))),
          traceId: traceId ?? null,
        },
      });
      return row as unknown as CustomerRow;
    };
    return existingTransaction
      ? work(existingTransaction)
      : this.database.client.$transaction(work);
  }

  async remove(
    id: string,
    version: number,
    branchIds: readonly string[],
    actorUserId: string,
    traceId?: string,
  ) {
    return this.database.client.$transaction(async (tx) => {
      const where = {
        id,
        version,
        ownerBranchId: { in: [...branchIds] },
        mergedIntoId: null,
      };
      const claim = await tx.customer.updateMany({
        where,
        data: { version: { increment: 1 } },
      });
      if (!claim.count) return false;
      const customer = await tx.customer.findUniqueOrThrow({
        where: { id },
        select: { ownerBranchId: true },
      });
      const references = await Promise.all([
        findCustomerContractReference(tx, id),
        findCustomerDocumentReference(tx, id),
        findCustomerQuoteReference(tx, id),
      ]);
      if (references.some(Boolean))
        throw new ConflictException(
          'این پرونده در قرارداد، سند یا پیش‌فاکتور استفاده شده است. برای خارج کردن آن از فهرست فعال، غیرفعال‌سازی را انتخاب کنید.',
        );

      const owned = { where: { customerId: id } };
      await tx.customerContact.deleteMany(owned);
      await tx.customerAddress.deleteMany(owned);
      await tx.customerConsent.deleteMany(owned);
      await tx.customerStatusHistory.deleteMany(owned);
      await tx.customerRelationship.deleteMany({
        where: { OR: [{ customerId: id }, { relatedCustomerId: id }] },
      });
      await tx.customerDuplicateCandidate.deleteMany({
        where: { OR: [{ sourceCustomerId: id }, { candidateCustomerId: id }] },
      });
      await tx.customer.delete({ where: { id } });
      await tx.customerAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId: customer.ownerBranchId,
          traceId: traceId ?? null,
          action: 'customers.delete',
          entityType: 'customer',
          entityId: id,
          outcome: AuditOutcome.SUCCESS,
          beforeSnapshot: { version },
        },
      });
      return true;
    });
  }

  async setStatus(
    id: string,
    branchIds: readonly string[],
    isActive: boolean,
    expectedVersion: number,
    reason: string,
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
  ) {
    return this.database.client.$transaction(async (transaction) => {
      const before = await transaction.customer.findFirst({
        where: {
          id,
          ownerBranchId: { in: [...branchIds] },
          mergedIntoId: null,
        },
      });
      if (!before || before.version !== expectedVersion) return null;
      const claim = await transaction.customer.updateMany({
        where: { id, version: expectedVersion },
        data: {
          version: { increment: 1 },
          updatedByUserId: actorUserId,
          isActive,
          deactivatedAt: isActive ? null : new Date(),
          deactivatedByUserId: isActive ? null : actorUserId,
        },
      });
      if (claim.count !== 1) return null;
      await transaction.customerStatusHistory.create({
        data: {
          customerId: id,
          fromStatus: before.isActive ? 'active' : 'inactive',
          toStatus: isActive ? 'active' : 'inactive',
          reason,
          changedByUserId: actorUserId,
          actorBranchId,
        },
      });
      const row = await transaction.customer.findUniqueOrThrow({
        where: { id },
        include: detailInclude,
      });
      await transaction.customerAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'customers.status',
          entityType: 'customer',
          entityId: id,
          outcome: AuditOutcome.SUCCESS,
          reason: controlledAuditReason('status-reason-provided'),
          beforeSnapshot: json({
            isActive: before.isActive,
            version: before.version,
          }),
          afterSnapshot: json({ isActive, version: row.version }),
          traceId: traceId ?? null,
        },
      });
      return row as unknown as CustomerRow;
    });
  }

  async addContact(
    id: string,
    branchIds: readonly string[],
    input: Omit<CustomerContactRequest, 'value'> & {
      maskedValue: string;
      encryptedValue: string;
      encryptionIv: string;
      encryptionAuthTag: string;
      encryptionKeyVersion: number;
      valueFingerprint: string;
      valueHash: string;
    },
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
  ) {
    return this.childMutation(
      id,
      branchIds,
      input.version,
      actorUserId,
      actorBranchId,
      'customers.contact.create',
      traceId,
      async (transaction) => {
        if (input.isPrimary)
          await transaction.customerContact.updateMany({
            where: {
              customerId: id,
              type: input.type.toUpperCase() as CustomerContactType,
            },
            data: { isPrimary: false },
          });
        return transaction.customerContact.create({
          data: {
            customerId: id,
            type: input.type.toUpperCase() as CustomerContactType,
            label: input.label ?? null,
            maskedValue: input.maskedValue,
            encryptedValue: input.encryptedValue,
            encryptionIv: input.encryptionIv,
            encryptionAuthTag: input.encryptionAuthTag,
            encryptionKeyVersion: input.encryptionKeyVersion,
            valueFingerprint: input.valueFingerprint,
            valueHash: input.valueHash,
            isPrimary: input.isPrimary ?? false,
            createdByUserId: actorUserId,
          },
        });
      },
    );
  }

  async addAddress(
    id: string,
    branchIds: readonly string[],
    input: CustomerAddressRequest,
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
  ) {
    return this.childMutation(
      id,
      branchIds,
      input.version,
      actorUserId,
      actorBranchId,
      'customers.address.create',
      traceId,
      async (transaction) => {
        if (input.isPrimary)
          await transaction.customerAddress.updateMany({
            where: { customerId: id },
            data: { isPrimary: false },
          });
        return transaction.customerAddress.create({
          data: {
            customerId: id,
            type: input.type.toUpperCase() as CustomerAddressType,
            label: input.label.trim(),
            cityId: input.cityId ?? null,
            isPrimary: input.isPrimary ?? false,
            createdByUserId: actorUserId,
          },
        });
      },
    );
  }

  async addConsent(
    id: string,
    branchIds: readonly string[],
    input: {
      purpose: 'marketing';
      channel: 'sms' | 'email' | 'phone' | 'all';
      status: 'granted' | 'revoked';
      source: string;
      reason: string;
      occurredAt?: string;
      version: number;
    },
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
  ) {
    return this.childMutation(
      id,
      branchIds,
      input.version,
      actorUserId,
      actorBranchId,
      'customers.consent.create',
      traceId,
      (transaction) =>
        transaction.customerConsent.create({
          data: {
            customerId: id,
            purpose: input.purpose.toUpperCase() as CustomerConsentPurpose,
            channel: input.channel.toUpperCase() as CustomerConsentChannel,
            status: input.status.toUpperCase() as CustomerConsentStatus,
            source: input.source.trim(),
            reason: (input.reason ?? '').trim(),
            occurredAt: input.occurredAt
              ? new Date(input.occurredAt)
              : new Date(),
            recordedByUserId: actorUserId,
          },
        }),
    );
  }

  async addCompanion(
    id: string,
    branchIds: readonly string[],
    input: {
      relatedCustomerId: string;
      relationshipType: 'family' | 'companion' | 'guardian' | 'dependent';
      version: number;
    },
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
  ) {
    return this.childMutation(
      id,
      branchIds,
      input.version,
      actorUserId,
      actorBranchId,
      'customers.companion.create',
      traceId,
      async (transaction) => {
        const related = await transaction.customer.findFirst({
          where: {
            id: input.relatedCustomerId,
            ownerBranchId: { in: [...branchIds] },
            mergedIntoId: null,
          },
        });
        if (!related) return null;
        if (!related.isPassenger) {
          const promoted = await transaction.customer.update({
            where: { id: related.id },
            data: {
              isPassenger: true,
              version: { increment: 1 },
              updatedByUserId: actorUserId,
            },
          });
          await transaction.customerAuditEvent.create({
            data: {
              actorUserId,
              actorBranchId,
              action: 'customers.role.passenger.add',
              entityType: 'customer',
              entityId: related.id,
              outcome: AuditOutcome.SUCCESS,
              beforeSnapshot: json({
                isCustomer: related.isCustomer,
                isPassenger: related.isPassenger,
                version: related.version,
              }),
              afterSnapshot: json({
                isCustomer: promoted.isCustomer,
                isPassenger: promoted.isPassenger,
                version: promoted.version,
              }),
              traceId: traceId ?? null,
            },
          });
        }
        return transaction.customerRelationship.create({
          data: {
            customerId: id,
            relatedCustomerId: input.relatedCustomerId,
            relationshipType:
              input.relationshipType.toUpperCase() as CustomerRelationshipType,
            createdByUserId: actorUserId,
          },
        });
      },
    );
  }

  async duplicateInputs(
    sourceCustomerId: string,
    branchIds: readonly string[],
  ) {
    const source = await this.database.client.customer.findFirst({
      where: {
        id: sourceCustomerId,
        ownerBranchId: { in: [...branchIds] },
        mergedIntoId: null,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        birthDate: true,
        contacts: {
          where: { valueFingerprint: { not: null } },
          select: { valueFingerprint: true },
        },
      },
    });
    if (!source) return null;
    const fingerprints = source.contacts
      .map(({ valueFingerprint }) => valueFingerprint)
      .filter((value): value is string => Boolean(value));
    const matchRules: Prisma.CustomerWhereInput[] = [];
    if (fingerprints.length)
      matchRules.push({
        contacts: {
          some: { valueFingerprint: { in: fingerprints } },
        },
      });
    if (source.firstName && source.lastName)
      matchRules.push({
        firstName: { equals: source.firstName, mode: 'insensitive' },
        lastName: { equals: source.lastName, mode: 'insensitive' },
      });
    if (source.birthDate) matchRules.push({ birthDate: source.birthDate });
    if (!matchRules.length) return { source, candidates: [] };

    const candidates = await this.database.client.customer.findMany({
      where: {
        id: { not: sourceCustomerId },
        ownerBranchId: { in: [...branchIds] },
        mergedIntoId: null,
        OR: matchRules,
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        birthDate: true,
        contacts: {
          where: { valueFingerprint: { in: fingerprints } },
          select: { valueFingerprint: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return { source, candidates };
  }

  async saveDuplicateCandidate(
    input: {
      sourceCustomerId: string;
      candidateCustomerId: string;
      score: number;
      reasons: string[];
    },
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
  ) {
    return this.database.client.$transaction(async (transaction) => {
      const candidate = await transaction.customerDuplicateCandidate.upsert({
        where: {
          sourceCustomerId_candidateCustomerId: {
            sourceCustomerId: input.sourceCustomerId,
            candidateCustomerId: input.candidateCustomerId,
          },
        },
        create: { ...input, createdByUserId: actorUserId },
        update: { score: input.score, reasons: input.reasons },
        include: { candidateCustomer: { select: { displayName: true } } },
      });
      await transaction.customerAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'customers.duplicate.detected',
          entityType: 'customer_duplicate_candidate',
          entityId: candidate.id,
          outcome: AuditOutcome.SUCCESS,
          afterSnapshot: json(
            duplicateAuditSnapshot({
              sourceCustomerId: candidate.sourceCustomerId,
              candidateCustomerId: candidate.candidateCustomerId,
              score: candidate.score,
              reasons: candidate.reasons,
            }),
          ),
          traceId: traceId ?? null,
        },
      });
      return candidate;
    });
  }

  async reviewDuplicate(
    id: string,
    branchIds: readonly string[],
    status: 'confirmed-distinct' | 'merge-proposed',
    reason: string,
    expectedVersion: number,
    actorUserId: string,
    actorBranchId: string,
    traceId?: string,
  ) {
    return this.database.client.$transaction(async (transaction) => {
      const before = await transaction.customerDuplicateCandidate.findFirst({
        where: {
          id,
          sourceCustomer: {
            ownerBranchId: { in: [...branchIds] },
            mergedIntoId: null,
          },
          candidateCustomer: {
            ownerBranchId: { in: [...branchIds] },
            mergedIntoId: null,
          },
        },
      });
      if (!before || before.version !== expectedVersion) return null;
      const claim = await transaction.customerDuplicateCandidate.updateMany({
        where: { id, version: expectedVersion },
        data: { version: { increment: 1 } },
      });
      if (claim.count !== 1) return null;
      const row = await transaction.customerDuplicateCandidate.update({
        where: { id },
        data: {
          reviewStatus:
            status === 'confirmed-distinct'
              ? CustomerDuplicateReviewStatus.CONFIRMED_DISTINCT
              : CustomerDuplicateReviewStatus.MERGE_PROPOSED,
          reviewReason: reason,
          reviewedByUserId: actorUserId,
          reviewedAt: new Date(),
        },
        include: { candidateCustomer: { select: { displayName: true } } },
      });
      await transaction.customerAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'customers.duplicate.review',
          entityType: 'customer_duplicate_candidate',
          entityId: id,
          outcome: AuditOutcome.SUCCESS,
          reason: controlledAuditReason('duplicate-review-reason-provided'),
          beforeSnapshot: json(
            duplicateAuditSnapshot({
              sourceCustomerId: before.sourceCustomerId,
              candidateCustomerId: before.candidateCustomerId,
              reviewStatus: before.reviewStatus,
              version: before.version,
            }),
          ),
          afterSnapshot: json(
            duplicateAuditSnapshot({
              sourceCustomerId: row.sourceCustomerId,
              candidateCustomerId: row.candidateCustomerId,
              reviewStatus: row.reviewStatus,
              version: row.version,
            }),
          ),
          traceId: traceId ?? null,
        },
      });
      return row;
    });
  }
  async auditSensitiveRead(
    customerId: string,
    actorUserId: string,
    actorBranchId: string,
    reason: string,
    traceId?: string,
    fields: string[] = ['birthDate', 'contacts.value'],
  ) {
    await this.database.client.customerAuditEvent.create({
      data: {
        actorUserId,
        actorBranchId,
        action: 'customers.sensitive.read',
        entityType: 'customer',
        entityId: customerId,
        outcome: AuditOutcome.SUCCESS,
        reason: controlledAuditReason(reason),
        afterSnapshot: json({
          customerId,
          fields,
          outcome: 'displayed',
        }),
        traceId: traceId ?? null,
      },
    });
  }
  private async childMutation(
    id: string,
    branchIds: readonly string[],
    version: number,
    actorUserId: string,
    actorBranchId: string,
    action: string,
    traceId: string | undefined,
    mutate: (transaction: Prisma.TransactionClient) => Promise<unknown>,
  ) {
    return this.database.client.$transaction(async (transaction) => {
      const customer = await transaction.customer.findFirst({
        where: {
          id,
          ownerBranchId: { in: [...branchIds] },
          mergedIntoId: null,
        },
      });
      if (!customer || customer.version !== version) return null;
      const claim = await transaction.customer.updateMany({
        where: { id, version },
        data: { version: { increment: 1 }, updatedByUserId: actorUserId },
      });
      if (claim.count !== 1) return null;
      const child = await mutate(transaction);
      await transaction.customerAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action,
          entityType: 'customer',
          entityId: id,
          outcome: AuditOutcome.SUCCESS,
          afterSnapshot: json(
            childAuditSnapshot(action, child as Record<string, unknown> | null),
          ),
          traceId: traceId ?? null,
        },
      });
      return transaction.customer.findUniqueOrThrow({
        where: { id },
        include: detailInclude,
      }) as unknown as CustomerRow;
    });
  }
}
