import { Inject, Injectable } from '@nestjs/common';
import type {
  DocumentAccessPurposeCode,
  DocumentConfidentialityCode,
  DocumentDomainCode,
  DocumentListQueryV1,
} from '@nora/contracts';
import { AuditOutcome, Prisma } from '@nora/database';
import {
  activityEvent,
  activityPredicate,
  type ActivityRow,
  type ActivityWindow,
} from '../common/organization-activity';

import { DatabaseService } from '../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { NotificationTransaction } from '../notifications/notifications.types';
import type { LocalAntivirusResult } from './documents.antivirus';

export const documentListInclude = {
  documentType: {
    select: {
      id: true,
      code: true,
      name: true,
      domain: true,
      requiresExpiry: true,
    },
  },
  category: { select: { id: true, code: true, name: true } },
  owner: { select: { id: true, displayName: true } },
  currentVersion: {
    include: { createdBy: { select: { id: true, displayName: true } } },
  },
} satisfies Prisma.DocumentInclude;

export const documentDetailInclude = {
  ...documentListInclude,
  versions: {
    include: { createdBy: { select: { id: true, displayName: true } } },
    orderBy: { versionNumber: 'desc' as const },
  },
  relations: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.DocumentInclude;

export const maxDocumentScanAttempts = 3;
const documentScanLeaseMs = 5 * 60_000;

export const documentScanJobInclude = {
  version: {
    include: {
      document: { select: { id: true, branchId: true } },
    },
  },
} satisfies Prisma.DocumentProcessingJobInclude;

export type DocumentListRow = Prisma.DocumentGetPayload<{
  include: typeof documentListInclude;
}>;
export type DocumentDetailRow = Prisma.DocumentGetPayload<{
  include: typeof documentDetailInclude;
}>;
export type DocumentScanJobRow = Prisma.DocumentProcessingJobGetPayload<{
  include: typeof documentScanJobInclude;
}>;

const domainPermission: Readonly<
  Record<Exclude<DocumentDomainCode, 'GENERAL'>, string>
> = {
  CUSTOMER_IDENTITY: 'documents.customer_identity.read',
  SALES: 'documents.sales.read',
  TRAVEL: 'documents.travel.read',
  PROCUREMENT: 'documents.procurement.read',
  FINANCE: 'documents.finance.read',
  HUMAN_RESOURCES: 'documents.hr.read',
  ORGANIZATION: 'documents.organization.read',
  REPORTING: 'documents.reporting.read',
  BRAND: 'documents.brand.read',
};

export function allowedDocumentDomains(
  permissions: readonly string[],
): DocumentDomainCode[] {
  return [
    'GENERAL',
    ...Object.entries(domainPermission)
      .filter(([, permission]) => permissions.includes(permission))
      .map(([domain]) => domain as Exclude<DocumentDomainCode, 'GENERAL'>),
  ];
}

function dateAtEndOfDay(value: string): Date {
  const date = new Date(`${value.slice(0, 10)}T23:59:59.999Z`);
  return date;
}

@Injectable()
export class DocumentsRepository {
  async organizationActivity(
    org: string,
    branch: string,
    permissions: readonly string[],
    window: ActivityWindow,
  ) {
    const rows = await this.database.client.$queryRaw<ActivityRow[]>(Prisma.sql`
      WITH e AS (
        SELECT a.id, a.action, a.outcome, a.document_id AS "entityId", 'Document'::text AS "entityType",
          a.actor_user_id AS "actorUserId", a.occurred_at AS "occurredAt", 'DOCUMENT'::text AS category
        FROM document_audit_events a JOIN documents d ON d.id = a.document_id
        JOIN document_types t ON t.id = d.document_type_id
        WHERE d.branch_id = ${branch}::uuid AND a.actor_branch_id = ${branch}::uuid
          AND t.domain::text IN (${Prisma.join(allowedDocumentDomains(permissions))})
          ${permissions.includes('documents.sensitive.read') ? Prisma.empty : Prisma.sql`AND d.confidentiality::text NOT IN ('CONFIDENTIAL', 'RESTRICTED')`}
          AND EXISTS (SELECT 1 FROM document_relations r WHERE r.document_id = d.id
            AND r.relation_type = 'PRIMARY_CASE' AND r.source_module = 'master-data'
            AND r.source_entity_type = 'organizations' AND r.source_entity_id = ${org})
      ) SELECT * FROM e WHERE ${activityPredicate(window, 'DOCUMENTS')}
      ORDER BY "occurredAt" DESC, id DESC LIMIT 51`);
    return rows.map((row) => activityEvent(row, 'DOCUMENTS'));
  }
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  private notifyDocumentChange(
    transaction: NotificationTransaction,
    input: {
      action:
        | 'documents.upload'
        | 'documents.metadata.update'
        | 'documents.archive'
        | 'documents.restore'
        | 'documents.completion.update'
        | 'documents.permanently-delete';
      actorUserId: string;
      ownerUserId: string;
      documentId: string;
      documentTitle: string;
    },
  ): Promise<void> {
    const content = {
      'documents.upload': {
        title: 'سند جدید بارگذاری شد',
        verb: 'بارگذاری شد',
      },
      'documents.metadata.update': {
        title: 'اطلاعات سند ویرایش شد',
        verb: 'ویرایش شد',
      },
      'documents.archive': {
        title: 'سند آرشیو شد',
        verb: 'آرشیو شد',
      },
      'documents.restore': {
        title: 'سند بازیابی شد',
        verb: 'از آرشیو بازیابی شد',
      },
      'documents.completion.update': {
        title: 'وضعیت تکمیل سند تغییر کرد',
        verb: 'از نظر کامل‌بودن تغییر کرد',
      },
      'documents.permanently-delete': {
        title: 'سند برای همیشه حذف شد',
        verb: 'برای همیشه حذف شد',
      },
    }[input.action];
    return this.notifications.createWithinTransaction(transaction, {
      recipientUserIds: [input.actorUserId, input.ownerUserId],
      actorUserId: input.actorUserId,
      sourceModule: 'documents',
      eventType: input.action,
      title: content.title,
      message: `سند «${input.documentTitle}» ${content.verb}.`,
      entityType: 'Document',
      entityId: input.documentId,
      href:
        input.action === 'documents.permanently-delete'
          ? '/documents'
          : `/documents?document=${encodeURIComponent(input.documentId)}`,
    });
  }

  async organizationVersionReferences(
    versionIds: readonly string[],
    organizationId: string,
    branchId: string,
    includeSensitive = false,
  ) {
    const rows = await this.database.client.documentVersion.findMany({
      where: {
        id: { in: [...versionIds] },
        document: {
          branchId,
          archiveStatus: { not: 'DELETED' },
          confidentialAccessCodeHash: null,
          ...(!includeSensitive
            ? {
                confidentiality: {
                  notIn: ['CONFIDENTIAL', 'RESTRICTED'],
                },
              }
            : {}),
          documentType: { domain: 'ORGANIZATION' },
          relations: {
            some: {
              relationType: 'PRIMARY_CASE',
              sourceModule: 'master-data',
              sourceEntityType: 'organizations',
              sourceEntityId: organizationId,
            },
          },
        },
      },
      select: { id: true, documentId: true },
    });
    return rows.map((row) => ({
      versionId: row.id,
      documentId: row.documentId,
    }));
  }

  /** Reference-only lookup for B2B proof roundtrips; no document metadata leaves Documents. */
  async organizationProofVersionReferences(
    versionIds: readonly string[],
    organizationId: string,
    branchId: string,
    includeSensitive = false,
  ) {
    const rows = await this.database.client.documentVersion.findMany({
      where: {
        id: { in: [...versionIds] },
        document: {
          branchId,
          archiveStatus: { not: 'DELETED' },
          ...(!includeSensitive
            ? { confidentiality: { notIn: ['CONFIDENTIAL', 'RESTRICTED'] } }
            : {}),
          documentType: { domain: 'ORGANIZATION' },
          relations: {
            some: {
              relationType: 'PRIMARY_CASE',
              sourceModule: 'master-data',
              sourceEntityType: 'organizations',
              sourceEntityId: organizationId,
            },
          },
        },
      },
      select: { id: true, documentId: true },
    });
    return rows.map((row) => ({
      versionId: row.id,
      documentId: row.documentId,
    }));
  }

  async list(
    query: Required<
      Pick<
        DocumentListQueryV1,
        'page' | 'pageSize' | 'sortBy' | 'sortDirection'
      >
    > &
      DocumentListQueryV1,
    branchIds: readonly string[],
    domains: readonly DocumentDomainCode[],
    actorUserId: string,
    includeSensitive = false,
  ) {
    if (query.domain && !domains.includes(query.domain)) {
      return { rows: [] as DocumentListRow[], total: 0 };
    }
    if (query.branchId && !branchIds.includes(query.branchId)) {
      return { rows: [] as DocumentListRow[], total: 0 };
    }
    if (
      !includeSensitive &&
      (query.confidentiality === 'CONFIDENTIAL' ||
        query.confidentiality === 'RESTRICTED')
    ) {
      return { rows: [] as DocumentListRow[], total: 0 };
    }
    const requestedDomains = query.domain
      ? [query.domain]
      : query.domains?.split(',');
    const selectedDomains = requestedDomains?.filter((domain) =>
      domains.includes(domain as DocumentDomainCode),
    );
    const sourceModules: Record<string, string[]> = {
      SALES: ['sales'],
      TRAVEL: ['reservations'],
      FINANCE: ['finance'],
      HUMAN_RESOURCES: ['HUMAN_RESOURCES'],
    };
    const selectedSources =
      selectedDomains?.flatMap((domain) => sourceModules[domain] ?? []) ?? [];
    const now = new Date();
    const inThirtyDays = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const validity: Prisma.DateTimeNullableFilter | undefined =
      query.validity === 'EXPIRED'
        ? { lt: now }
        : query.validity === 'EXPIRING'
          ? { gte: now, lte: inThirtyDays }
          : query.validity === 'VALID'
            ? { gt: now }
            : query.validity === 'WITHOUT_EXPIRY'
              ? { equals: null }
              : undefined;
    const where: Prisma.DocumentWhereInput = {
      branchId: query.branchId ?? { in: [...branchIds] },
      // Feedback attachments are visible in the catalogue only to their
      // owner. This includes older records with inconsistent confidentiality.
      NOT: {
        sourceModule: 'WORKBENCH',
        sourceEntityType: 'WorkbenchFeedback',
        ownerUserId: { not: actorUserId },
      },
      documentType: {
        domain: { in: [...domains] },
        ...(query.typeCode ? { code: query.typeCode } : {}),
      },
      ...(query.archiveStatus
        ? { archiveStatus: { equals: query.archiveStatus, not: 'DELETED' } }
        : { archiveStatus: { not: 'DELETED' } }),
      ...(query.ownerUserId ? { ownerUserId: query.ownerUserId } : {}),
      ...(query.completion
        ? { isIncomplete: query.completion === 'INCOMPLETE' }
        : {}),
      ...(query.personalView === 'OWNED' ? { ownerUserId: actorUserId } : {}),
      ...(query.personalView === 'FAVORITES'
        ? { favorites: { some: { userId: actorUserId } } }
        : {}),
      ...(query.personalView === 'UPLOADED'
        ? { createdByUserId: actorUserId }
        : {}),
      ...(query.personalView === 'RECENTLY_VIEWED'
        ? {
            auditEvents: {
              some: {
                actorUserId,
                action: 'documents.metadata.view',
                outcome: AuditOutcome.SUCCESS,
              },
            },
          }
        : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.isIncomingLetter !== undefined
        ? { isIncomingLetter: query.isIncomingLetter }
        : {}),
      ...(query.sourceModule && query.sourceEntityType
        ? {
            relations: {
              some: {
                relationType: 'PRIMARY_CASE',
                sourceModule: query.sourceModule,
                sourceEntityType: query.sourceEntityType,
                ...(query.sourceEntityId
                  ? { sourceEntityId: query.sourceEntityId }
                  : {}),
              },
            },
          }
        : {}),
      ...(query.confidentiality
        ? { confidentiality: query.confidentiality }
        : {}),
      ...(validity ? { validUntil: validity } : {}),
      ...(query.scanStatus
        ? { currentVersion: { scanStatus: query.scanStatus } }
        : {}),
      ...(query.createdFrom || query.createdTo
        ? {
            createdAt: {
              ...(query.createdFrom
                ? {
                    gte: new Date(
                      `${query.createdFrom.slice(0, 10)}T00:00:00Z`,
                    ),
                  }
                : {}),
              ...(query.createdTo
                ? { lte: dateAtEndOfDay(query.createdTo) }
                : {}),
            },
          }
        : {}),
      ...(query.attention === 'INCOMPLETE_OR_EXPIRED'
        ? {
            OR: [{ isIncomplete: true }, { validUntil: { lt: now } }],
          }
        : {}),
      ...(query.search
        ? {
            AND: [
              {
                OR: [
                  { title: { contains: query.search, mode: 'insensitive' } },
                  {
                    senderName: { contains: query.search, mode: 'insensitive' },
                  },
                  {
                    archiveCode: {
                      contains: query.search,
                      mode: 'insensitive',
                    },
                  },
                  {
                    currentVersion: {
                      originalFileName: {
                        contains: query.search,
                        mode: 'insensitive',
                      },
                    },
                  },
                ],
              },
            ],
          }
        : {}),
    };
    if (selectedDomains) {
      const existing = where.AND
        ? Array.isArray(where.AND)
          ? where.AND
          : [where.AND]
        : [];
      where.AND = [
        ...existing,
        {
          OR: [
            {
              documentType: {
                domain: { in: selectedDomains as DocumentDomainCode[] },
              },
            },
            ...(selectedSources.length
              ? [
                  { sourceModule: { in: selectedSources } },
                  {
                    relations: {
                      some: { sourceModule: { in: selectedSources } },
                    },
                  },
                ]
              : []),
          ],
        },
      ];
    }
    if (!includeSensitive) {
      const existingConditions = where.AND
        ? Array.isArray(where.AND)
          ? where.AND
          : [where.AND]
        : [];
      where.AND = [
        ...existingConditions,
        { confidentiality: { notIn: ['CONFIDENTIAL', 'RESTRICTED'] } },
      ];
    }
    // A masked row still leaks its raw title, filename or size through
    // matching, total counts and ordering. Keep coded rows out of those views.
    if (
      query.search ||
      (query.sortBy &&
        query.sortBy !== 'updatedAt' &&
        query.sortBy !== 'createdAt') ||
      query.validity ||
      query.attention
    ) {
      const existingConditions = where.AND
        ? Array.isArray(where.AND)
          ? where.AND
          : [where.AND]
        : [];
      where.AND = [...existingConditions, { confidentialAccessCodeHash: null }];
    }
    const direction = query.sortDirection;
    const orderBy: Prisma.DocumentOrderByWithRelationInput =
      query.sortBy === 'sizeBytes'
        ? { currentVersion: { sizeBytes: direction } }
        : { [query.sortBy]: direction };
    const [total, rows] = await this.database.client.$transaction([
      this.database.client.document.count({ where }),
      this.database.client.document.findMany({
        where,
        include: documentListInclude,
        orderBy: [orderBy, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { rows, total };
  }

  findMasterDataLogoDuplicate(input: {
    branchId: string;
    resource: string;
    recordId: string;
    versionNote: string;
    actorUserId: string;
  }) {
    return this.database.client.document.findFirst({
      where: {
        branchId: input.branchId,
        archiveStatus: 'ACTIVE',
        documentType: { domain: 'BRAND' },
        confidentiality: { notIn: ['CONFIDENTIAL', 'RESTRICTED'] },
        NOT: {
          sourceModule: 'WORKBENCH',
          sourceEntityType: 'WorkbenchFeedback',
          ownerUserId: { not: input.actorUserId },
        },
        relations: {
          some: {
            relationType: 'PRIMARY_CASE',
            sourceModule: 'master-data',
            sourceEntityType: input.resource,
            sourceEntityId: input.recordId,
          },
        },
        currentVersion: { versionNote: input.versionNote },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        currentVersion: {
          select: { storageObjectKey: true, sizeBytes: true, scanStatus: true },
        },
      },
    });
  }

  findProfilePhoto(id: string, ownerUserId: string) {
    return this.database.client.document.findFirst({
      where: { id, ownerUserId, archiveStatus: 'ACTIVE' },
      include: documentDetailInclude,
    });
  }

  /** Owner-approved website branding projection; never a general document lookup. */
  websiteAirlineLogoSource(documentId: string, airlineId: string) {
    return this.database.client.document.findFirst({
      where: {
        id: documentId,
        archiveStatus: 'ACTIVE',
        confidentiality: 'INTERNAL',
        deletedAt: null,
        isIncomplete: false,
        requiresStepUpVerification: false,
        confidentialAccessCodeHash: null,
        OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }],
        documentType: { domain: 'BRAND' },
        relations: {
          some: {
            relationType: 'PRIMARY_CASE',
            sourceModule: 'master-data',
            sourceEntityType: 'airlines',
            sourceEntityId: airlineId,
          },
        },
      },
      select: { branchId: true, currentVersionId: true },
    });
  }

  findDetail(
    id: string,
    branchIds: readonly string[],
    includeSensitive = true,
    actorUserId?: string,
  ) {
    return this.database.client.document.findFirst({
      where: {
        id,
        branchId: { in: [...branchIds] },
        archiveStatus: { not: 'DELETED' },
        ...(!includeSensitive
          ? { confidentiality: { notIn: ['CONFIDENTIAL', 'RESTRICTED'] } }
          : {}),
        ...(actorUserId
          ? {
              NOT: {
                sourceModule: 'WORKBENCH',
                sourceEntityType: 'WorkbenchFeedback',
                ownerUserId: { not: actorUserId },
              },
            }
          : {}),
      },
      include: documentDetailInclude,
    });
  }

  feedbackAttachmentIds(input: {
    documentIds: readonly string[];
    feedbackId: string;
    branchId: string;
    ownerUserId: string;
  }) {
    return this.workbenchOwnedAttachmentIds({
      documentIds: input.documentIds,
      sourceModule: 'WORKBENCH',
      sourceEntityType: 'WorkbenchFeedback',
      sourceEntityId: input.feedbackId,
      branchId: input.branchId,
      ownerUserId: input.ownerUserId,
    });
  }

  workbenchOwnedAttachmentIds(input: {
    documentIds: readonly string[];
    sourceModule: 'WORKBENCH' | 'MESSAGING';
    sourceEntityType: string;
    sourceEntityId: string;
    branchId: string;
    ownerUserId: string;
    confidentiality?: DocumentConfidentialityCode;
  }) {
    if (!input.documentIds.length) return Promise.resolve([]);
    return this.database.client.document.findMany({
      where: {
        id: { in: [...input.documentIds] },
        branchId: input.branchId,
        ownerUserId: input.ownerUserId,
        ...(input.confidentiality
          ? { confidentiality: input.confidentiality }
          : {}),
        sourceModule: input.sourceModule,
        sourceEntityType: input.sourceEntityType,
        sourceEntityId: input.sourceEntityId,
        archiveStatus: 'ACTIVE',
        deletedAt: null,
      },
      select: {
        id: true,
        title: true,
        currentVersion: { select: { originalFileName: true } },
      },
    });
  }

  favoriteDocuments(
    userId: string,
    branchIds: readonly string[],
    domains: readonly string[],
    includeSensitive = true,
    actorUserId?: string,
  ) {
    return this.database.client.document.findMany({
      where: {
        branchId: { in: [...branchIds] },
        archiveStatus: { not: 'DELETED' },
        deletedAt: null,
        documentType: { domain: { in: [...domains] as never[] } },
        favorites: { some: { userId } },
        ...(!includeSensitive
          ? { confidentiality: { notIn: ['CONFIDENTIAL', 'RESTRICTED'] } }
          : {}),
        ...(actorUserId
          ? {
              NOT: {
                sourceModule: 'WORKBENCH',
                sourceEntityType: 'WorkbenchFeedback',
                ownerUserId: { not: actorUserId },
              },
            }
          : {}),
      },
      include: documentListInclude,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: 500,
    });
  }

  async setFavorite(userId: string, documentId: string, favorite: boolean) {
    if (favorite) {
      await this.database.client.documentFavorite.upsert({
        where: { userId_documentId: { userId, documentId } },
        create: { userId, documentId },
        update: {},
      });
    } else {
      await this.database.client.documentFavorite.deleteMany({
        where: { userId, documentId },
      });
    }
  }

  findDetails(
    ids: readonly string[],
    branchIds: readonly string[],
    includeSensitive = true,
    actorUserId?: string,
  ) {
    return this.database.client.document.findMany({
      where: {
        id: { in: [...ids] },
        branchId: { in: [...branchIds] },
        archiveStatus: { not: 'DELETED' },
        ...(!includeSensitive
          ? { confidentiality: { notIn: ['CONFIDENTIAL', 'RESTRICTED'] } }
          : {}),
        ...(actorUserId
          ? {
              NOT: {
                sourceModule: 'WORKBENCH',
                sourceEntityType: 'WorkbenchFeedback',
                ownerUserId: { not: actorUserId },
              },
            }
          : {}),
      },
      include: documentDetailInclude,
      orderBy: { id: 'asc' },
    });
  }

  async ensureMasterDataLogoReferences(actorUserId: string, branchId: string) {
    return this.database.client.$transaction(async (transaction) => {
      const [owner, branch] = await Promise.all([
        transaction.user.findFirst({
          where: {
            id: actorUserId,
            status: 'ACTIVE',
            branches: { some: { branchId } },
          },
          select: { id: true },
        }),
        transaction.branch.findFirst({
          where: { id: branchId, isActive: true },
          select: { id: true },
        }),
      ]);
      if (!owner || !branch) return false;
      // Insert-only: do not reactivate or rewrite administrator policies.
      await transaction.documentType.createMany({
        skipDuplicates: true,
        data: [
          {
            code: 'BRAND_ASSET_TEMPLATE',
            name: 'دارایی برند و قالب',
            domain: 'BRAND',
            defaultConfidentiality: 'INTERNAL',
            requiresExpiry: false,
            maxFileSizeBytes: BigInt(25 * 1024 * 1024),
            allowedMimeTypes: [
              'application/pdf',
              'image/png',
              'image/jpeg',
              'text/plain',
              'text/csv',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            ],
          },
        ],
      });
      await transaction.documentCategory.createMany({
        skipDuplicates: true,
        data: [{ code: 'BRAND_ASSETS', name: 'دارایی‌های برند' }],
      });
      return true;
    });
  }

  async options(branchIds: readonly string[], domains: readonly string[]) {
    const [documentTypes, categories, owners, branches] = await Promise.all([
      this.database.client.documentType.findMany({
        where: { isActive: true, domain: { in: [...domains] as never[] } },
        orderBy: [{ domain: 'asc' }, { name: 'asc' }],
      }),
      this.database.client.documentCategory.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
      }),
      this.database.client.user.findMany({
        where: {
          status: 'ACTIVE',
          branches: { some: { branchId: { in: [...branchIds] } } },
        },
        select: { id: true, displayName: true },
        orderBy: { displayName: 'asc' },
      }),
      this.database.client.branch.findMany({
        where: { id: { in: [...branchIds] }, isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return { documentTypes, categories, owners, branches };
  }

  async financialJournalAttachmentIds(
    branchId: string,
    journalIds: string[],
    includeSensitive: boolean,
  ) {
    const relations = await this.database.client.documentRelation.groupBy({
      by: ['sourceEntityId'],
      where: {
        relationType: 'PRIMARY_CASE',
        sourceModule: 'FINANCE',
        sourceEntityType: 'AccountingJournal',
        sourceEntityId: { in: journalIds },
        document: {
          branchId,
          documentType: { domain: 'FINANCE' },
          archiveStatus: { not: 'DELETED' },
          confidentialAccessCodeHash: null,
          ...(includeSensitive
            ? {}
            : { confidentiality: { in: ['PUBLIC', 'INTERNAL'] } }),
        },
      },
    });
    return new Set(relations.map((r) => r.sourceEntityId));
  }

  async caseOptions(input: {
    branchId: string;
    domains: readonly DocumentDomainCode[];
    includeSensitive: boolean;
    search: string;
    limit: number;
  }) {
    const scanLimit = Math.min(250, (input.limit + 1) * 5);
    const rows = await this.database.client.documentRelation.findMany({
      where: {
        relationType: 'PRIMARY_CASE',
        document: {
          branchId: input.branchId,
          archiveStatus: { not: 'DELETED' },
          confidentialAccessCodeHash: null,
          ...(input.includeSensitive
            ? {}
            : { confidentiality: { in: ['PUBLIC', 'INTERNAL'] } }),
          documentType: { domain: { in: [...input.domains] as never[] } },
        },
        ...(input.search
          ? {
              OR: [
                {
                  displayLabel: {
                    contains: input.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  sourceModule: {
                    contains: input.search,
                    mode: 'insensitive' as const,
                  },
                },
                {
                  sourceEntityType: {
                    contains: input.search,
                    mode: 'insensitive' as const,
                  },
                },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        displayLabel: true,
        sourceModule: true,
        sourceEntityType: true,
        sourceEntityId: true,
      },
      orderBy: [{ displayLabel: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }],
      take: scanLimit,
    });

    const uniqueRows = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const key = `${row.sourceModule}\u0000${row.sourceEntityType}\u0000${row.sourceEntityId}`;
      if (!uniqueRows.has(key)) uniqueRows.set(key, row);
      if (uniqueRows.size > input.limit) break;
    }
    const values = [...uniqueRows.values()];
    return {
      rows: values.slice(0, input.limit),
      hasMore: values.length > input.limit || rows.length === scanLimit,
    };
  }

  findCaseReference(input: {
    relationId: string;
    branchId: string;
    domains: readonly DocumentDomainCode[];
    includeSensitive: boolean;
  }) {
    return this.database.client.documentRelation.findFirst({
      where: {
        id: input.relationId,
        relationType: 'PRIMARY_CASE',
        document: {
          branchId: input.branchId,
          archiveStatus: { not: 'DELETED' },
          confidentialAccessCodeHash: null,
          ...(input.includeSensitive
            ? {}
            : { confidentiality: { in: ['PUBLIC', 'INTERNAL'] } }),
          documentType: { domain: { in: [...input.domains] as never[] } },
        },
      },
      select: {
        sourceModule: true,
        sourceEntityType: true,
        sourceEntityId: true,
        displayLabel: true,
      },
    });
  }

  async isOwnedTourImageVersion(
    documentId: string,
    versionId: string,
    actorUserId: string,
    branchId: string,
  ) {
    return Boolean(
      await this.database.client.documentAuditEvent.findFirst({
        where: {
          documentId,
          versionId,
          actorUserId,
          actorBranchId: branchId,
          action: 'documents.upload',
          outcome: AuditOutcome.SUCCESS,
          reason: 'TOUR_IMAGE_RASTER_REENCODED',
        },
        select: { id: true },
      }),
    );
  }

  async uploadReferences(input: {
    documentTypeId: string;
    categoryId: string | null;
    ownerUserId: string;
    branchId: string;
  }) {
    const [documentType, category, owner, branch] = await Promise.all([
      this.database.client.documentType.findFirst({
        where: { id: input.documentTypeId, isActive: true },
      }),
      input.categoryId
        ? this.database.client.documentCategory.findFirst({
            where: { id: input.categoryId, isActive: true },
          })
        : Promise.resolve(null),
      this.database.client.user.findFirst({
        where: {
          id: input.ownerUserId,
          status: 'ACTIVE',
          branches: { some: { branchId: input.branchId } },
        },
        select: { id: true },
      }),
      this.database.client.branch.findFirst({
        where: { id: input.branchId, isActive: true },
        select: { id: true },
      }),
    ]);
    return { documentType, category, owner, branch };
  }

  async editReferences(input: {
    categoryId: string;
    ownerUserId: string;
    branchId: string;
  }) {
    const [category, owner] = await Promise.all([
      this.database.client.documentCategory.findFirst({
        where: { id: input.categoryId, isActive: true },
        select: { id: true },
      }),
      this.database.client.user.findFirst({
        where: {
          id: input.ownerUserId,
          status: 'ACTIVE',
          branches: { some: { branchId: input.branchId } },
        },
        select: { id: true },
      }),
    ]);
    return { category, owner };
  }

  async updateMetadata(input: {
    documentId: string;
    expectedVersion: number;
    title: string;
    description: string | null;
    categoryId: string;
    ownerUserId: string;
    confidentiality: string;
    validUntil: Date | null;
    isIncomplete: boolean;
    actorUserId: string;
    actorBranchId: string;
    ipSummary: string;
    userAgentSummary: string;
  }): Promise<DocumentDetailRow | null> {
    return this.database.client.$transaction(async (transaction) => {
      const updated = await transaction.document.updateMany({
        where: { id: input.documentId, version: input.expectedVersion },
        data: {
          title: input.title,
          description: input.description,
          categoryId: input.categoryId,
          ownerUserId: input.ownerUserId,
          confidentiality: input.confidentiality as never,
          validUntil: input.validUntil,
          isIncomplete: input.isIncomplete,
          updatedByUserId: input.actorUserId,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) return null;
      await transaction.documentAuditEvent.create({
        data: {
          documentId: input.documentId,
          actorUserId: input.actorUserId,
          actorBranchId: input.actorBranchId,
          action: 'documents.metadata.update',
          outcome: AuditOutcome.SUCCESS,
          reason: input.isIncomplete
            ? 'DOCUMENT_MARKED_INCOMPLETE'
            : 'DOCUMENT_METADATA_UPDATED',
          ipSummary: input.ipSummary,
          userAgentSummary: input.userAgentSummary,
        },
      });
      await this.notifyDocumentChange(transaction, {
        action: 'documents.metadata.update',
        actorUserId: input.actorUserId,
        ownerUserId: input.ownerUserId,
        documentId: input.documentId,
        documentTitle: input.title,
      });
      return transaction.document.findUniqueOrThrow({
        where: { id: input.documentId },
        include: documentDetailInclude,
      });
    });
  }

  async changeArchiveStatus(input: {
    documentId: string;
    expectedVersion: number;
    expectedStatus: 'ACTIVE' | 'ARCHIVED';
    nextStatus: 'ACTIVE' | 'ARCHIVED';
    action: 'documents.archive' | 'documents.restore';
    reason: string;
    actorUserId: string;
    actorBranchId: string;
    ownerUserId: string;
    documentTitle: string;
    ipSummary: string;
    userAgentSummary: string;
  }): Promise<DocumentDetailRow | null> {
    return this.database.client.$transaction(async (transaction) => {
      const updated = await transaction.document.updateMany({
        where: {
          id: input.documentId,
          version: input.expectedVersion,
          archiveStatus: input.expectedStatus,
        },
        data: {
          archiveStatus: input.nextStatus,
          deletedAt: null,
          updatedByUserId: input.actorUserId,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) return null;
      await transaction.documentAuditEvent.create({
        data: {
          documentId: input.documentId,
          actorUserId: input.actorUserId,
          actorBranchId: input.actorBranchId,
          action: input.action,
          outcome: AuditOutcome.SUCCESS,
          reason: input.reason ?? '',
          ipSummary: input.ipSummary,
          userAgentSummary: input.userAgentSummary,
        },
      });
      await this.notifyDocumentChange(transaction, {
        action: input.action,
        actorUserId: input.actorUserId,
        ownerUserId: input.ownerUserId,
        documentId: input.documentId,
        documentTitle: input.documentTitle,
      });
      return transaction.document.findUniqueOrThrow({
        where: { id: input.documentId },
        include: documentDetailInclude,
      });
    });
  }

  async bulkAction(input: {
    rows: readonly DocumentDetailRow[];
    action: 'MARK_INCOMPLETE' | 'MARK_COMPLETE' | 'ARCHIVE' | 'RESTORE';
    reason: string;
    actorUserId: string;
    ipSummary: string;
    userAgentSummary: string;
  }): Promise<number> {
    return this.database.client.$transaction(async (transaction) => {
      for (const row of input.rows) {
        const isArchiveAction =
          input.action === 'ARCHIVE' || input.action === 'RESTORE';
        const updated = await transaction.document.updateMany({
          where: { id: row.id, version: row.version },
          data: {
            ...(input.action === 'MARK_INCOMPLETE'
              ? { isIncomplete: true }
              : input.action === 'MARK_COMPLETE'
                ? { isIncomplete: false }
                : input.action === 'ARCHIVE'
                  ? { archiveStatus: 'ARCHIVED' as const, deletedAt: null }
                  : { archiveStatus: 'ACTIVE' as const, deletedAt: null }),
            updatedByUserId: input.actorUserId,
            version: { increment: 1 },
          },
        });
        if (updated.count !== 1) throw new Error('DOCUMENT_VERSION_CONFLICT');
        await transaction.documentAuditEvent.create({
          data: {
            documentId: row.id,
            actorUserId: input.actorUserId,
            actorBranchId: row.branchId,
            action: isArchiveAction
              ? input.action === 'ARCHIVE'
                ? 'documents.archive'
                : 'documents.restore'
              : 'documents.completion.update',
            outcome: AuditOutcome.SUCCESS,
            reason: input.reason ?? '',
            ipSummary: input.ipSummary,
            userAgentSummary: input.userAgentSummary,
          },
        });
        await this.notifyDocumentChange(transaction, {
          action: isArchiveAction
            ? input.action === 'ARCHIVE'
              ? 'documents.archive'
              : 'documents.restore'
            : 'documents.completion.update',
          actorUserId: input.actorUserId,
          ownerUserId: row.ownerUserId,
          documentId: row.id,
          documentTitle: row.title,
        });
      }
      return input.rows.length;
    });
  }

  async permanentlyDelete(input: {
    documentId: string;
    expectedVersion: number;
    actorUserId: string;
    ownerUserId: string;
    documentTitle: string;
  }): Promise<boolean> {
    return this.database.client.$transaction(async (transaction) => {
      const current = await transaction.document.findUnique({
        where: { id: input.documentId },
        select: { version: true, branchId: true, archiveStatus: true },
      });
      if (
        !current ||
        current.version !== input.expectedVersion ||
        current.archiveStatus === 'DELETED'
      )
        return false;
      const versions = await transaction.documentVersion.findMany({
        where: { documentId: input.documentId },
        select: { id: true },
      });
      const versionIds = versions.map(({ id }) => id);
      const claimed = await transaction.document.updateMany({
        where: {
          id: input.documentId,
          version: input.expectedVersion,
          archiveStatus: { not: 'DELETED' },
        },
        data: { currentVersionId: null, version: { increment: 1 } },
      });
      if (claimed.count !== 1) return false;
      await transaction.documentProcessingJob.deleteMany({
        where: { versionId: { in: versionIds } },
      });
      await transaction.documentQuarantine.deleteMany({
        where: { versionId: { in: versionIds } },
      });
      // Keep append-only history; remove references to physically deleted versions.
      await transaction.documentAuditEvent.updateMany({
        where: { documentId: input.documentId },
        data: { versionId: null },
      });
      await transaction.documentRelation.updateMany({
        where: { documentId: input.documentId },
        data: { displayLabel: 'سند حذف‌شده' },
      });
      await transaction.documentVersion.deleteMany({
        where: { documentId: input.documentId },
      });
      // A minimal, inaccessible tombstone retains organization/domain audit scope.
      await transaction.document.update({
        where: { id: input.documentId },
        data: {
          archiveStatus: 'DELETED',
          deletedAt: new Date(),
          title: 'سند حذف‌شده',
          description: null,
          currentVersionNumber: 0,
          validUntil: null,
          updatedByUserId: input.actorUserId,
        },
      });
      await transaction.documentAuditEvent.create({
        data: {
          documentId: input.documentId,
          actorUserId: input.actorUserId,
          actorBranchId: current.branchId,
          action: 'documents.permanently-delete',
          outcome: AuditOutcome.SUCCESS,
          ipSummary: '',
          userAgentSummary: '',
        },
      });
      await this.notifyDocumentChange(transaction, {
        action: 'documents.permanently-delete',
        actorUserId: input.actorUserId,
        ownerUserId: input.ownerUserId,
        documentId: input.documentId,
        documentTitle: input.documentTitle,
      });
      return true;
    });
  }

  async createUploaded(input: {
    senderName?: string | null;
    isIncomingLetter?: boolean;
    skipAntivirusForMasterDataLogo?: boolean;
    sanitizedTourImage?: boolean;
    documentId: string;
    versionId: string;
    storageObjectKey: string;
    title: string;
    description: string | null;
    documentTypeId: string;
    categoryId: string | null;
    branchId: string;
    ownerUserId: string;
    sourceModule: string;
    sourceEntityType: string | null;
    sourceEntityId: string | null;
    sourceDisplayLabel: string | null;
    confidentiality: string;
    requiresStepUpVerification: boolean;
    confidentialAccessCodeHash: string | null;
    confidentialAccessCodeSalt: string | null;
    validUntil: Date | null;
    originalFileName: string;
    safeDownloadName: string;
    detectedMimeType: string;
    extension: string;
    sizeBytes: number;
    sha256: string;
    versionNote: string;
    actorUserId: string;
    actorBranchId: string;
    ipSummary: string;
    userAgentSummary: string;
  }): Promise<DocumentDetailRow> {
    return this.database.client.$transaction(async (transaction) => {
      await transaction.document.create({
        data: {
          id: input.documentId,
          senderName: input.senderName ?? null,
          isIncomingLetter: input.isIncomingLetter ?? false,
          title: input.title,
          description: input.description,
          documentTypeId: input.documentTypeId,
          categoryId: input.categoryId,
          branchId: input.branchId,
          ownerUserId: input.ownerUserId,
          sourceModule: input.sourceModule,
          sourceEntityType: input.sourceEntityType,
          sourceEntityId: input.sourceEntityId,
          confidentiality: input.confidentiality as never,
          requiresStepUpVerification: input.requiresStepUpVerification,
          confidentialAccessCodeHash: input.confidentialAccessCodeHash,
          confidentialAccessCodeSalt: input.confidentialAccessCodeSalt,
          validUntil: input.validUntil,
          createdByUserId: input.actorUserId,
          updatedByUserId: input.actorUserId,
        },
      });
      await transaction.documentVersion.create({
        data: {
          id: input.versionId,
          documentId: input.documentId,
          versionNumber: 1,
          storageObjectKey: input.storageObjectKey,
          originalFileName: input.originalFileName,
          safeDownloadName: input.safeDownloadName,
          detectedMimeType: input.detectedMimeType,
          extension: input.extension,
          sizeBytes: BigInt(input.sizeBytes),
          sha256: input.sha256,
          scanStatus: input.sanitizedTourImage
            ? 'CLEAN'
            : 'AWAITING_ANTIVIRUS_ADAPTER',
          versionNote: input.versionNote,
          createdByUserId: input.actorUserId,
        },
      });
      if (
        input.sourceEntityType &&
        input.sourceEntityId &&
        input.sourceDisplayLabel
      ) {
        await transaction.documentRelation.create({
          data: {
            documentId: input.documentId,
            relationType: 'PRIMARY_CASE',
            sourceModule: input.sourceModule,
            sourceEntityType: input.sourceEntityType,
            sourceEntityId: input.sourceEntityId,
            displayLabel: input.sourceDisplayLabel,
          },
        });
      }
      if (!input.skipAntivirusForMasterDataLogo && !input.sanitizedTourImage) {
        await transaction.documentQuarantine.create({
          data: {
            versionId: input.versionId,
            reasonCode: 'ANTIVIRUS_ADAPTER_UNAVAILABLE',
          },
        });
        await transaction.documentProcessingJob.create({
          data: { versionId: input.versionId, jobType: 'ANTIVIRUS_SCAN' },
        });
      }
      await transaction.document.update({
        where: { id: input.documentId },
        data: { currentVersionId: input.versionId, currentVersionNumber: 1 },
      });
      await transaction.documentAuditEvent.create({
        data: {
          documentId: input.documentId,
          versionId: input.versionId,
          actorUserId: input.actorUserId,
          actorBranchId: input.actorBranchId,
          action: 'documents.upload',
          outcome: AuditOutcome.SUCCESS,
          reason: input.sanitizedTourImage
            ? 'TOUR_IMAGE_RASTER_REENCODED'
            : input.skipAntivirusForMasterDataLogo
              ? 'MASTER_DATA_LOGO_ANTIVIRUS_EXEMPT'
              : 'UPLOAD_ACCEPTED_TO_QUARANTINE',
          ipSummary: input.ipSummary,
          userAgentSummary: input.userAgentSummary,
        },
      });
      await this.notifyDocumentChange(transaction, {
        action: 'documents.upload',
        actorUserId: input.actorUserId,
        ownerUserId: input.ownerUserId,
        documentId: input.documentId,
        documentTitle: input.title,
      });
      return transaction.document.findUniqueOrThrow({
        where: { id: input.documentId },
        include: documentDetailInclude,
      });
    });
  }

  appendAudit(input: {
    documentId: string;
    versionId?: string;
    actorUserId: string;
    actorBranchId: string;
    action: string;
    outcome: 'SUCCESS' | 'FAILURE';
    reason: string | null;
    ipSummary: string;
    userAgentSummary: string;
  }) {
    return this.database.client.documentAuditEvent.create({
      data: {
        ...input,
        versionId: input.versionId ?? null,
        outcome: input.outcome,
      },
    });
  }

  async createAccessGrant(input: {
    tokenHash: string;
    documentId: string;
    actorUserId: string;
    actorSessionId: string;
    purpose: DocumentAccessPurposeCode;
    expiresAt: Date;
  }): Promise<void> {
    await this.database.client.$transaction([
      this.database.client.documentAccessGrant.deleteMany({
        where: {
          expiresAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
      }),
      this.database.client.documentAccessGrant.create({
        data: input,
      }),
    ]);
  }

  confidentialAccessState(documentId: string) {
    return this.database.client.document.findUnique({
      where: { id: documentId },
      select: {
        confidentialAccessCodeHash: true,
        confidentialAccessCodeSalt: true,
      },
    });
  }

  async beginConfidentialAccessAttempt(input: {
    documentId: string;
    actorUserId: string;
    actorBranchId: string;
    ipSummary: string;
    userAgentSummary: string;
  }): Promise<boolean> {
    return this.database.client.$transaction(async (transaction) => {
      // Serialize attempts only for this document and actor, across API workers.
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${input.documentId}), hashtext(${input.actorUserId}))`;
      const since = new Date(Date.now() - 15 * 60_000);
      const lastSuccess = await transaction.documentAuditEvent.findFirst({
        where: {
          documentId: input.documentId,
          actorUserId: input.actorUserId,
          action: 'documents.access_grant.create',
          outcome: 'SUCCESS',
          reason: 'CONFIDENTIAL_VIEW',
          occurredAt: { gte: since },
        },
        orderBy: { occurredAt: 'desc' },
        select: { occurredAt: true },
      });
      const attempts = await transaction.documentAuditEvent.count({
        where: {
          documentId: input.documentId,
          actorUserId: input.actorUserId,
          action: 'documents.access_grant.create',
          reason: 'CONFIDENTIAL_CODE_ATTEMPT',
          occurredAt: { gt: lastSuccess?.occurredAt ?? since },
        },
      });
      if (attempts >= 5) return false;
      await transaction.documentAuditEvent.create({
        data: {
          documentId: input.documentId,
          actorUserId: input.actorUserId,
          actorBranchId: input.actorBranchId,
          action: 'documents.access_grant.create',
          outcome: 'FAILURE',
          reason: 'CONFIDENTIAL_CODE_ATTEMPT',
          ipSummary: input.ipSummary,
          userAgentSummary: input.userAgentSummary,
        },
      });
      return true;
    });
  }

  async hasConfidentialAccessGrant(input: {
    tokenHash: string;
    documentId: string;
    actorUserId: string;
    actorSessionId: string;
  }): Promise<boolean> {
    const grant = await this.database.client.documentAccessGrant.findFirst({
      where: {
        tokenHash: input.tokenHash,
        documentId: input.documentId,
        actorUserId: input.actorUserId,
        actorSessionId: input.actorSessionId,
        purpose: 'CONFIDENTIAL_VIEW',
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    return Boolean(grant);
  }

  async consumeAccessGrant(input: {
    tokenHash: string;
    documentId: string;
    actorUserId: string;
    actorSessionId: string;
    purpose: DocumentAccessPurposeCode;
  }): Promise<boolean> {
    const claimed = await this.database.client.documentAccessGrant.updateMany({
      where: {
        tokenHash: input.tokenHash,
        documentId: input.documentId,
        actorUserId: input.actorUserId,
        actorSessionId: input.actorSessionId,
        purpose: input.purpose,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { consumedAt: new Date() },
    });
    return claimed.count === 1;
  }

  audit(documentId: string) {
    return this.database.client.documentAuditEvent.findMany({
      where: { documentId },
      include: { actor: { select: { id: true, displayName: true } } },
      orderBy: { occurredAt: 'desc' },
      take: 200,
    });
  }

  pendingScanJobs(take: number) {
    return this.database.client.documentProcessingJob.findMany({
      where: {
        jobType: 'ANTIVIRUS_SCAN',
        availableAt: { lte: new Date() },
        OR: [
          {
            status: { in: ['PENDING', 'FAILED'] },
            attempts: { lt: maxDocumentScanAttempts },
          },
          { status: 'RUNNING' },
        ],
      },
      include: documentScanJobInclude,
      orderBy: [{ availableAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  scanJobForVersion(versionId: string) {
    return this.database.client.documentProcessingJob.findFirst({
      where: {
        versionId,
        jobType: 'ANTIVIRUS_SCAN',
        status: { in: ['PENDING', 'FAILED'] },
        attempts: { lt: maxDocumentScanAttempts },
        availableAt: { lte: new Date() },
      },
      include: documentScanJobInclude,
    });
  }

  claimScanJob(id: string): Promise<DocumentScanJobRow | null> {
    const now = new Date();
    return this.database.client.$transaction(async (transaction) => {
      const claimed = await transaction.documentProcessingJob.updateMany({
        where: {
          id,
          jobType: 'ANTIVIRUS_SCAN',
          status: { in: ['PENDING', 'FAILED', 'RUNNING'] },
          attempts: { lt: maxDocumentScanAttempts },
          availableAt: { lte: now },
        },
        // On a running row, availableAt is the lease expiry. The attempt
        // counter and expiry jointly identify this claim when it finishes.
        data: {
          status: 'RUNNING',
          attempts: { increment: 1 },
          availableAt: new Date(now.getTime() + documentScanLeaseMs),
        },
      });
      if (claimed.count !== 1) return null;
      return transaction.documentProcessingJob.findUnique({
        where: { id },
        include: documentScanJobInclude,
      });
    });
  }

  async finishScanJob(job: DocumentScanJobRow, result: LocalAntivirusResult) {
    const clean = result.status === 'CLEAN';
    const scanCompleted = result.status !== 'SCAN_FAILED';
    const nextAttemptAt = new Date(
      Date.now() + Math.min(15, Math.max(1, job.attempts)) * 60_000,
    );
    return this.database.client.$transaction(async (transaction) => {
      const completed = await transaction.documentProcessingJob.updateMany({
        where: {
          id: job.id,
          status: 'RUNNING',
          attempts: job.attempts,
          availableAt: job.availableAt,
        },
        data: {
          status: scanCompleted ? 'COMPLETED' : 'FAILED',
          availableAt: scanCompleted ? result.scannedAt : nextAttemptAt,
          lastErrorCode: result.threatCode,
        },
      });
      if (completed.count !== 1) return false;
      await transaction.documentVersion.update({
        where: { id: job.versionId },
        data: { scanStatus: result.status },
      });
      await transaction.documentQuarantine.update({
        where: { versionId: job.versionId },
        data: {
          status: clean ? 'RELEASED' : 'ACTIVE',
          reasonCode: clean
            ? 'ANTIVIRUS_SCAN_CLEAN'
            : result.threatCode || 'ANTIVIRUS_SCAN_FAILED',
          reviewedAt: clean ? result.scannedAt : null,
          reviewReason: `${result.engineVersion} · ${result.adapterReference}`,
        },
      });
      await transaction.documentAuditEvent.create({
        data: {
          documentId: job.version.document.id,
          versionId: job.versionId,
          actorUserId: job.version.createdByUserId,
          actorBranchId: job.version.document.branchId,
          action: 'documents.antivirus.scan',
          outcome: scanCompleted ? AuditOutcome.SUCCESS : AuditOutcome.FAILURE,
          reason:
            result.status === 'CLEAN'
              ? 'WINDOWS_DEFENDER_CLEAN'
              : result.threatCode,
          ipSummary: 'local-system',
          userAgentSummary: result.engineVersion,
        },
      });
      return true;
    });
  }
}
