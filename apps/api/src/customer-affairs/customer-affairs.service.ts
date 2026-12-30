import {
  cancelPolicy,
  canWithdrawRequest,
  decidePolicy,
  planRequest,
  policyView,
} from './workbench-policy.domain';
import { halfDayHours, type WorkbenchPolicyDraft } from '@nora/contracts';
import type {
  WorkbenchMissionV1,
  WorkbenchLeaveInputV1,
} from '@nora/contracts';
import {
  leaveSubmissionCutoff,
  canViewScreen,
  getHrResource,
} from '@nora/contracts';
import {
  HrConnectionsService,
  type HrInboxSource,
} from '../hr/hr-connections.service';
import { HrService } from '../hr/hr.service';
import {
  validateWorkbenchLeave,
  workbenchReviewStatus,
  isHrRequestUnit,
} from './workbench-hr-request.domain';
import { isOptionalOperationReason } from '@nora/contracts';
import { HrDirectoryService } from '../hr/hr-directory.service';
import { IamService } from '../iam/iam.service';
import { IamWorkbenchRequestDirectory } from '../iam/iam-workbench-request-directory';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createdDateFilter } from './customer-affairs-date-filter';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  CustomerAffairsDashboard,
  CustomerAffairsLeadInput,
  CustomerAffairsLeadStage,
  CustomerAffairsLeadView,
  CustomerAffairsTicketInput,
  CustomerAffairsTicketView,
  CustomerAffairsTimelineInput,
  WorkbenchRequestInputV1,
  WorkbenchRequestItemV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';

import { CustomerService } from '../customers/customer.service';
import { DocumentsService } from '../documents/documents.service';
import { SalesService } from '../sales/sales.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ReservationsPublicService } from '../reservations/reservations-public.service';
import { SettingsRuntimeService } from '../settings/settings-runtime.service';
import { resolutionPausePatch } from './customer-affairs-sla';
import {
  canTransitionLead,
  canTransitionTicket,
  evaluateQualification,
} from './customer-affairs.domain';
import {
  type CustomerAffairsLeadRow,
  CustomerAffairsRepository,
  type CustomerAffairsTicketRow,
} from './customer-affairs.repository';
import type {
  CorrectiveActionDto,
  HandoffResponseDto,
  LeadTransitionDto,
  ListQueryDto,
  QualificationDto,
  ReferralDto,
  ReferralResponseDto,
  SatisfactionDto,
  TicketActionDto,
  TicketTransitionDto,
} from './customer-affairs.dto';

const ACTIVE_LEAD_STAGES = [
  'NEW',
  'CONTACTED',
  'QUALIFYING',
  'NURTURE',
  'QUALIFIED',
  'HANDOFF_PROPOSED',
];
const ACTIVE_TICKET_STATUSES = [
  'NEW',
  'TRIAGED',
  'IN_PROGRESS',
  'WAITING_CUSTOMER',
  'WAITING_EXTERNAL',
  'REOPENED',
];
const SLA_POLICY_VERSION = 'customer-affairs.elapsed-clock.v1';
const SLA_MINUTES: Record<string, { first: number; resolution: number }> = {
  LOW: { first: 480, resolution: 7200 },
  NORMAL: { first: 240, resolution: 4320 },
  HIGH: { first: 60, resolution: 1440 },
  URGENT: { first: 30, resolution: 480 },
  CRITICAL: { first: 15, resolution: 240 },
};

interface CustomerAffairsSlaSetting {
  urgent?: number;
  normal?: number;
  resolution?: number;
}

function positiveNumber(value: unknown, fallback: number): number {
  const candidate =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(candidate) && candidate > 0 ? candidate : fallback;
}

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function requiredIdempotencyKey(value?: string): string {
  const key = value?.trim();
  if (!key || key.length > 160)
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key معتبر الزامی است.',
    });
  return key;
}

function branchScope(actor: AuthenticatedActor, requested?: string): string {
  const branchId = requested ?? actor.branchIds[0];
  if (!branchId || !actor.branchIds.includes(branchId))
    throw new ForbiddenException({
      code: 'CUSTOMER_AFFAIRS_BRANCH_FORBIDDEN',
      message: 'شعبه خارج از دامنه دسترسی است.',
    });
  return branchId;
}

function assertRowBranch(actor: AuthenticatedActor, branchId: string): void {
  if (!actor.branchIds.includes(branchId))
    throw new NotFoundException({
      code: 'CUSTOMER_AFFAIRS_NOT_FOUND',
      message: 'رکورد پیدا نشد.',
    });
}

function conflict(): ConflictException {
  return new ConflictException({
    code: 'CONCURRENT_MODIFICATION',
    message: 'رکورد هم‌زمان تغییر کرده است؛ اطلاعات را تازه‌سازی کنید.',
  });
}

function cleanDate(
  value: string | null | undefined,
  label: string,
): Date | null {
  if (!value) return null;
  const result = new Date(value);
  if (!Number.isFinite(result.getTime()))
    throw new BadRequestException(`${label} معتبر نیست.`);
  return result;
}

function presentTimeline(
  row:
    | CustomerAffairsLeadRow['timeline'][number]
    | CustomerAffairsTicketRow['timeline'][number],
) {
  return {
    id: row.id,
    type: row.type,
    outcome: row.outcome,
    summary: row.summary,
    customerVisible: row.customerVisible,
    channel: row.channel,
    recipientReference: row.recipientReference,
    templateVersion: row.templateVersion,
    deliveryStatus: row.deliveryStatus,
    deliveryKey: row.deliveryKey,
    documentVersionIds: row.documentVersionIds,
    actorUserId: row.actorUserId,
    occurredAt: row.occurredAt.toISOString(),
  };
}

function leadInput(row: CustomerAffairsLeadRow): CustomerAffairsLeadInput {
  return {
    title: row.title,
    sourceReference: row.sourceReference,
    inboundChannel:
      row.inboundChannel as CustomerAffairsLeadInput['inboundChannel'],
    contactOccurredAt: row.contactOccurredAt.toISOString(),
    travelNeed: row.travelNeed,
    originReference: row.originReference,
    destinationReference: row.destinationReference,
    travelStart: row.travelStart?.toISOString() ?? null,
    travelEnd: row.travelEnd?.toISOString() ?? null,
    datePrecision: row.datePrecision as NonNullable<
      CustomerAffairsLeadInput['datePrecision']
    >,
    dateFlexibility: row.dateFlexibility,
    passengerCount: row.passengerCount,
    passengerComposition: row.passengerComposition as NonNullable<
      CustomerAffairsLeadInput['passengerComposition']
    >,
    requestedServices: row.requestedServices as string[],
    budget:
      row.currencyCode || row.budgetUnknownReason
        ? {
            minimum: row.budgetMinimum?.toString() ?? null,
            maximum: row.budgetMaximum?.toString() ?? null,
            currencyCode: row.currencyCode,
            basis: row.budgetBasis as 'TOTAL' | 'PER_PERSON' | null,
            unknownReason: row.budgetUnknownReason,
          }
        : null,
    specialPreferences: row.specialPreferences,
    contactFingerprint: row.contactFingerprint,
    customerId: row.customerId,
    priority: row.priority as CustomerAffairsLeadInput['priority'],
    assigneeUserId: row.assigneeUserId,
    queueCode: row.queueCode,
    nextAction: row.nextAction,
    nextActionAt: row.nextActionAt.toISOString(),
  };
}

function ticketInput(
  row: CustomerAffairsTicketRow,
): CustomerAffairsTicketInput {
  return {
    subject: row.subject,
    description: row.description,
    channel: row.channel as CustomerAffairsTicketInput['channel'],
    contactOccurredAt: row.contactOccurredAt.toISOString(),
    category: row.category,
    serviceType: row.serviceType,
    impact: row.impact as CustomerAffairsTicketInput['impact'],
    urgency: row.urgency as CustomerAffairsTicketInput['urgency'],
    priority: row.priority as CustomerAffairsTicketInput['priority'],
    customerId: row.customerId,
    customerOwnerUserId: row.customerOwnerUserId,
    executionOwnerUserId: row.executionOwnerUserId,
    executionUnit: row.executionUnit,
    references: row.references as unknown as NonNullable<
      CustomerAffairsTicketInput['references']
    >,
    nextAction: row.nextAction,
    nextActionAt: row.nextActionAt.toISOString(),
  };
}

@Injectable()
export class CustomerAffairsService {
  constructor(
    @Inject(CustomerAffairsRepository)
    private readonly repository: CustomerAffairsRepository,
    @Inject(CustomerService) private readonly customers: CustomerService,
    @Inject(SalesService) private readonly sales: SalesService,
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(ReservationsPublicService)
    private readonly reservations: ReservationsPublicService,
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
    @Inject(HrDirectoryService)
    private readonly hrDirectory: HrDirectoryService,
    @Optional()
    @Inject(SettingsRuntimeService)
    private readonly settings?: SettingsRuntimeService,
    @Optional()
    @Inject(IamWorkbenchRequestDirectory)
    private readonly requestDirectory?: IamWorkbenchRequestDirectory,
    @Optional() @Inject(HrService) private readonly hr?: HrService,
    @Optional()
    @Inject(HrConnectionsService)
    private readonly hrConnections?: HrConnectionsService,
    @Optional() @Inject(IamService) private readonly iam?: IamService,
  ) {}

  async dashboard(
    actor: AuthenticatedActor,
  ): Promise<{ data: CustomerAffairsDashboard }> {
    const access = {
      leadsRead: actor.permissions.includes('customer_affairs.lead.read'),
      leadCreate: actor.permissions.includes('customer_affairs.lead.create'),
      ticketsRead: actor.permissions.includes('customer_affairs.ticket.read'),
      ticketCreate: actor.permissions.includes(
        'customer_affairs.ticket.create',
      ),
      reportsRead:
        actor.permissions.includes('customer_affairs.lead.read') &&
        actor.permissions.includes('customer_affairs.ticket.read'),
    };
    return {
      data: {
        access,
        ...(await this.repository.dashboard(actor.branchIds, access)),
      },
    };
  }

  async report(actor: AuthenticatedActor, query: ListQueryDto = {}) {
    return { data: await this.repository.report(actor.branchIds, query) };
  }

  async exportRows(
    kind: 'leads' | 'tickets',
    query: ListQueryDto,
    actor: AuthenticatedActor,
  ) {
    const branchIds = query.branchId
      ? [branchScope(actor, query.branchId)]
      : actor.branchIds;
    const common = {
      ...createdDateFilter(query),
      branchId: { in: branchIds },
      ...(query.priority ? { priority: query.priority } : {}),
    };
    const rows =
      kind === 'leads'
        ? await this.repository.exportLeads({
            ...common,
            ...(query.stage ? { stage: query.stage } : {}),
            ...(query.overdueOnly
              ? {
                  stage: { in: ACTIVE_LEAD_STAGES },
                  nextActionAt: { lt: new Date() },
                }
              : {}),
            ...(query.search
              ? {
                  OR: [
                    {
                      trackingNumber: {
                        contains: query.search,
                        mode: 'insensitive',
                      },
                    },
                    { title: { contains: query.search, mode: 'insensitive' } },
                    {
                      sourceReference: {
                        contains: query.search,
                        mode: 'insensitive',
                      },
                    },
                  ],
                }
              : {}),
          })
        : await this.repository.exportTickets({
            ...common,
            ...(query.sourceSite
              ? { siteOrigin: { site: { code: query.sourceSite } } }
              : {}),
            ...(query.status ? { status: query.status } : {}),
            ...(query.overdueOnly
              ? {
                  status: { in: ACTIVE_TICKET_STATUSES },
                  nextActionAt: { lt: new Date() },
                }
              : {}),
            ...(query.search
              ? {
                  OR: [
                    {
                      trackingNumber: {
                        contains: query.search,
                        mode: 'insensitive',
                      },
                    },
                    {
                      subject: { contains: query.search, mode: 'insensitive' },
                    },
                  ],
                }
              : {}),
          });
    if (rows.length > 10000)
      throw new BadRequestException(
        'خروجی به ۱۰٬۰۰۰ پرونده محدود است؛ فیلترها را محدودتر کنید.',
      );
    return rows as Array<Record<string, unknown>>;
  }

  async audit(
    entityType: 'LEAD' | 'TICKET',
    id: string,
    actor: AuthenticatedActor,
  ) {
    if (entityType === 'LEAD') await this.requireLead(id, actor);
    else await this.requireTicket(id, actor);
    const rows = await this.repository.audit(entityType, id, actor.branchIds);
    return {
      data: rows.map((row) => ({
        ...row,
        occurredAt: row.occurredAt.toISOString(),
      })),
    };
  }

  async listLeads(query: ListQueryDto, actor: AuthenticatedActor) {
    const branchIds = query.branchId
      ? [branchScope(actor, query.branchId)]
      : actor.branchIds;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const now = new Date();
    const where: Prisma.CustomerAffairsLeadWhereInput = {
      ...createdDateFilter(query),
      branchId: { in: branchIds },
      ...(query.stage ? { stage: query.stage } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.overdueOnly
        ? { stage: { in: ACTIVE_LEAD_STAGES }, nextActionAt: { lt: now } }
        : {}),
      ...(query.search
        ? {
            OR: [
              {
                trackingNumber: { contains: query.search, mode: 'insensitive' },
              },
              { title: { contains: query.search, mode: 'insensitive' } },
              {
                sourceReference: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };
    const result = await this.repository.listLeads(where, page, pageSize);
    return {
      data: await Promise.all(
        result.data.map((row) => this.presentLead(row, actor)),
      ),
      meta: { total: result.total, page, pageSize },
    };
  }

  async getLead(id: string, actor: AuthenticatedActor) {
    const row = await this.requireLead(id, actor);
    return { data: await this.presentLead(row, actor) };
  }

  async createLead(
    input: CustomerAffairsLeadInput,
    actor: AuthenticatedActor,
    requestedBranch: string | undefined,
    idempotencyValue: string | undefined,
    traceId?: string,
  ) {
    const branchId = branchScope(actor, requestedBranch);
    const key = requiredIdempotencyKey(idempotencyValue);
    const hash = fingerprint(input);
    const prior = await this.repository.findLeadCommand(actor.userId, key);
    if (prior) {
      if (prior.requestFingerprint !== hash) throw conflict();
      return this.getLead(prior.resultEntityId, actor);
    }
    if (!input.assigneeUserId && !input.queueCode?.trim())
      throw new BadRequestException({
        code: 'LEAD_ASSIGNMENT_REQUIRED',
        message: 'مالک یا صف سرنخ الزامی است.',
      });
    await this.assertCustomer(input.customerId, actor, traceId);
    this.validateLead(input);
    const trackingNumber = `CA-L-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    try {
      const id = await this.repository.transaction(async (tx) => {
        const row = await tx.customerAffairsLead.create({
          data: {
            ...this.leadData(input),
            branchId,
            trackingNumber,
            createdByUserId: actor.userId,
            updatedByUserId: actor.userId,
          },
        });
        await tx.customerAffairsTimeline.create({
          data: {
            leadId: row.id,
            type: 'STATUS_CHANGE',
            outcome: 'NEW',
            summary: 'درخواست ثبت شد.',
            actorUserId: actor.userId,
            documentVersionIds: [],
          },
        });
        await tx.customerAffairsCommand.create({
          data: {
            actorUserId: actor.userId,
            scope: 'lead.create',
            idempotencyKey: key,
            requestFingerprint: hash,
            resultEntityId: row.id,
          },
        });
        if (row.assigneeUserId)
          await this.notifications.createWithinTransaction(tx, {
            recipientUserIds: [row.assigneeUserId],
            actorUserId: actor.userId,
            sourceModule: 'customer-affairs',
            eventType: 'lead.assigned',
            title: 'سرنخ جدید',
            message: `${trackingNumber} به شما تخصیص یافت.`,
            entityType: 'customer-affairs-lead',
            entityId: row.id,
            href: `/customer-affairs?view=leads&lead=${row.id}`,
          });
        await tx.customerAffairsAuditEvent.create({
          data: {
            branchId,
            actorUserId: actor.userId,
            entityType: 'LEAD',
            entityId: row.id,
            action: 'CREATE',
            traceId: traceId ?? null,
            version: row.version,
            afterSnapshot: json({
              trackingNumber,
              stage: row.stage,
              assigneeUserId: row.assigneeUserId,
              queueCode: row.queueCode,
            }),
          },
        });
        return row.id;
      });
      return this.getLead(id, actor);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const replay = await this.repository.findLeadCommand(actor.userId, key);
        if (replay) {
          if (replay.requestFingerprint !== hash) throw conflict();
          return {
            ...(await this.getLead(replay.resultEntityId, actor)),
            meta: { idempotentReplay: true },
          };
        }
        // A source reference identifies one intake, not every request from that
        // source. Never report an unrelated existing lead as a successful create.
        if (
          await this.repository.findLeadBySource(
            branchId,
            input.sourceReference,
          )
        )
          throw new ConflictException({
            code: 'LEAD_SOURCE_REFERENCE_EXISTS',
            message: 'شناسهٔ منبع درخواست قبلاً ثبت شده است.',
          });
      }
      throw error;
    }
  }

  async updateLead(
    id: string,
    input: CustomerAffairsLeadInput,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    const current = await this.requireLead(id, actor);
    const expectedVersion = input.expectedVersion;
    if (!expectedVersion)
      throw new BadRequestException('expectedVersion الزامی است.');
    if (!input.assigneeUserId && !input.queueCode?.trim())
      throw new BadRequestException('مالک یا صف سرنخ الزامی است.');
    await this.assertCustomer(input.customerId, actor, traceId);
    this.validateLead(input);
    const changed = await this.repository.transaction(async (tx) => {
      const result = await tx.customerAffairsLead.updateMany({
        where: { id, version: expectedVersion },
        data: {
          ...this.leadData(input),
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (!result.count) throw conflict();
      const row = await tx.customerAffairsLead.findUniqueOrThrow({
        where: { id },
      });
      if (row.assigneeUserId && row.assigneeUserId !== current.assigneeUserId)
        await this.notifications.createWithinTransaction(tx, {
          recipientUserIds: [row.assigneeUserId],
          actorUserId: actor.userId,
          sourceModule: 'customer-affairs',
          eventType: 'lead.assigned',
          title: 'تخصیص پیگیری سرنخ',
          message: `${row.trackingNumber} به شما تخصیص یافت.`,
          entityType: 'customer-affairs-lead',
          entityId: id,
          href: `/customer-affairs?view=leads&lead=${id}`,
        });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.branchId,
          actorUserId: actor.userId,
          entityType: 'LEAD',
          entityId: id,
          action: 'UPDATE',
          traceId: traceId ?? null,
          version: row.version,
          beforeSnapshot: json({ version: current.version }),
          afterSnapshot: json({ version: row.version }),
        },
      });
      return row;
    });
    return this.getLead(changed.id, actor);
  }

  async addLeadTimeline(
    id: string,
    input: CustomerAffairsTimelineInput,
    actor: AuthenticatedActor,
  ) {
    await this.requireLead(id, actor);
    this.validateTimeline(input);
    const row = await this.repository.transaction(async (tx) =>
      tx.customerAffairsTimeline.create({
        data: this.timelineData(input, actor.userId, { leadId: id }),
      }),
    );
    return { data: presentTimeline(row) };
  }

  async qualify(
    id: string,
    input: QualificationDto,
    actor: AuthenticatedActor,
  ) {
    const current = await this.requireLead(id, actor);
    if (
      !['NEW', 'CONTACTED', 'QUALIFYING', 'QUALIFIED'].includes(current.stage)
    )
      throw new BadRequestException({
        code: 'LEAD_QUALIFICATION_STAGE_INVALID',
        message: 'ارزیابی آمادگی فروش در مرحله فعلی درخواست مجاز نیست.',
      });
    const qualification = evaluateQualification(
      input,
      new Date().toISOString(),
    );
    const result = await this.repository.transaction(async (tx) => {
      const changed = await tx.customerAffairsLead.updateMany({
        where: {
          id,
          version: input.expectedVersion,
          stage: { in: ['NEW', 'CONTACTED', 'QUALIFYING', 'QUALIFIED'] },
        },
        data: {
          qualification: json({
            ...qualification,
            conversionProbability:
              input.conversionProbability ??
              (current.qualification as Record<string, unknown> | null)
                ?.conversionProbability ??
              null,
          }),
          stage:
            qualification.state === 'QUALIFIED' ? 'QUALIFIED' : 'QUALIFYING',
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (!changed.count) throw conflict();
      const row = await tx.customerAffairsLead.findUniqueOrThrow({
        where: { id },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          leadId: id,
          type: 'STATUS_CHANGE',
          outcome: row.stage,
          summary: `ارزیابی با امتیاز ${qualification.score} ثبت شد.`,
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.branchId,
          actorUserId: actor.userId,
          entityType: 'LEAD',
          entityId: id,
          action: 'QUALIFY',
          version: row.version,
          afterSnapshot: json(qualification),
        },
      });
      return row;
    });
    return this.getLead(result.id, actor);
  }

  async transitionLead(
    id: string,
    input: LeadTransitionDto,
    actor: AuthenticatedActor,
  ) {
    const current = await this.requireLead(id, actor);
    if (!canTransitionLead(current.stage as never, input.stage as never))
      throw new BadRequestException({
        code: 'LEAD_TRANSITION_INVALID',
        message: 'تغییر مرحله مجاز نیست.',
      });
    if (input.stage === 'LOST' && !isOptionalOperationReason(input.lostReason))
      throw new BadRequestException('دلیل از دست رفتن الزامی است.');
    const result = await this.repository.transaction(async (tx) => {
      const changed = await tx.customerAffairsLead.updateMany({
        where: { id, version: input.expectedVersion },
        data: {
          stage: input.stage,
          lostReason:
            input.stage === 'LOST' ? (input.lostReason ?? null) : null,
          lostNote: input.stage === 'LOST' ? input.reason : null,
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (!changed.count) throw conflict();
      const row = await tx.customerAffairsLead.findUniqueOrThrow({
        where: { id },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          leadId: id,
          type: 'STATUS_CHANGE',
          outcome: input.stage,
          summary: input.reason,
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.branchId,
          actorUserId: actor.userId,
          entityType: 'LEAD',
          entityId: id,
          action: 'TRANSITION',
          reason: input.reason ?? '',
          version: row.version,
          beforeSnapshot: json({ stage: current.stage }),
          afterSnapshot: json({ stage: row.stage }),
        },
      });
      return row;
    });
    return this.getLead(result.id, actor);
  }

  async convertLeadCustomer(
    id: string,
    input: {
      firstName: string;
      lastName: string;
      nationalId: string;
      expectedVersion: number;
    },
    actor: AuthenticatedActor,
  ) {
    await this.repository.transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM customer_affairs_leads WHERE id = ${id}::uuid FOR UPDATE`,
      );
      const lead = await tx.customerAffairsLead.findUnique({ where: { id } });
      if (!lead || !actor.branchIds.includes(lead.branchId))
        throw new NotFoundException();
      if (lead.customerId) return;
      if (lead.version !== input.expectedVersion) throw conflict();
      if (['LOST', 'HANDED_OFF'].includes(lead.stage))
        throw new BadRequestException('این مرحله قابل تبدیل نیست.');
      const customer = await this.customers.createPersonWithinTransaction(
        input,
        actor,
        lead.branchId,
        tx,
      );
      await tx.customerAffairsLead.update({
        where: { id },
        data: {
          customerId: customer.id,
          version: { increment: 1 },
          updatedByUserId: actor.userId,
        },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          leadId: id,
          type: 'STATUS_CHANGE',
          outcome: 'CUSTOMER_CREATED',
          summary: 'پرونده مشتری ایجاد و به سرنخ متصل شد.',
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: lead.branchId,
          actorUserId: actor.userId,
          entityType: 'LEAD',
          entityId: id,
          action: 'CUSTOMER_CONVERTED',
          version: lead.version + 1,
          afterSnapshot: { customerId: customer.id },
        },
      });
    });
    return this.getLead(id, actor);
  }

  async proposeHandoff(
    id: string,
    expectedVersion: number,
    actor: AuthenticatedActor,
    idempotencyValue?: string,
  ) {
    const current = await this.requireLead(id, actor);
    if (current.stage !== 'QUALIFIED' && current.stage !== 'HANDOFF_PROPOSED')
      throw new BadRequestException({
        code: 'LEAD_NOT_QUALIFIED',
        message: 'فقط سرنخ واجد شرایط قابل ارسال است.',
      });
    const key = requiredIdempotencyKey(idempotencyValue);
    const existing = current.handoffs.find(
      (item) => item.idempotencyKey === key,
    );
    if (existing)
      return {
        data: this.presentHandoff(existing),
        meta: { idempotentReplay: true },
      };
    const packageVersion = (current.handoffs[0]?.packageVersion ?? 0) + 1;
    const snapshot = {
      contractVersion: 'customer-affairs.v1',
      lead: leadInput(current),
      qualification: current.qualification,
      sourceLeadVersion: current.version,
    };
    const row = await this.repository.transaction(async (tx) => {
      const changed = await tx.customerAffairsLead.updateMany({
        where: { id, version: expectedVersion },
        data: {
          stage: 'HANDOFF_PROPOSED',
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (!changed.count) throw conflict();
      const handoff = await tx.customerAffairsHandoff.create({
        data: {
          leadId: id,
          packageVersion,
          idempotencyKey: key,
          requestFingerprint: fingerprint(snapshot),
          payloadSnapshot: json(snapshot),
          dispatchedAt: new Date(),
          createdByUserId: actor.userId,
        },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          leadId: id,
          type: 'REFERRAL',
          outcome: 'WAITING_SALES',
          summary: `بسته نسخه ${packageVersion} برای فروش ارسال شد.`,
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.branchId,
          actorUserId: actor.userId,
          entityType: 'HANDOFF',
          entityId: handoff.id,
          action: 'PROPOSE',
          version: packageVersion,
          afterSnapshot: json({ status: handoff.status }),
        },
      });
      return handoff;
    });
    return { data: this.presentHandoff(row) };
  }

  async respondHandoff(
    handoffId: string,
    input: HandoffResponseDto,
    actor: AuthenticatedActor,
  ) {
    const lead = await this.repository.transaction(async (tx) => {
      const handoff = await tx.customerAffairsHandoff.findUnique({
        where: { id: handoffId },
        include: { lead: true },
      });
      if (!handoff || !actor.branchIds.includes(handoff.lead.branchId))
        throw new NotFoundException('ارجاع فروش پیدا نشد.');
      if (handoff.status !== 'WAITING_SALES') {
        if (
          handoff.status === input.status &&
          handoff.salesContractId === (input.salesContractId ?? null) &&
          handoff.responseReason === input.reason
        )
          return handoff.lead;
        throw conflict();
      }
      if (input.status === 'ACCEPTED' && !input.salesContractId)
        throw new BadRequestException({
          code: 'SALES_CONTRACT_REQUIRED',
          message: 'پذیرش فروش بدون قرارداد واقعی مجاز نیست.',
        });
      if (input.status === 'ACCEPTED') {
        const contract = await this.sales.detail(input.salesContractId!, actor);
        if (contract.data.branchId !== handoff.lead.branchId)
          throw new BadRequestException(
            'شعبه قرارداد با درخواست مشتری یکسان نیست.',
          );
        if (
          handoff.lead.customerId &&
          contract.data.customerId !== handoff.lead.customerId
        )
          throw new BadRequestException({
            code: 'SALES_CONTRACT_CUSTOMER_MISMATCH',
            message: 'مشتری قرارداد فروش با سرنخ یکسان نیست.',
          });
      }
      const response = await tx.customerAffairsHandoff.updateMany({
        where: { id: handoffId, status: 'WAITING_SALES' },
        data: {
          status: input.status,
          salesContractId:
            input.status === 'ACCEPTED'
              ? (input.salesContractId ?? null)
              : null,
          responseReason: input.reason,
          respondedAt: new Date(),
          respondedByUserId: actor.userId,
        },
      });
      if (!response.count) throw conflict();
      const stage = input.status === 'ACCEPTED' ? 'HANDED_OFF' : 'QUALIFIED';
      const updated = await tx.customerAffairsLead.update({
        where: { id: handoff.leadId },
        data: {
          stage,
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          leadId: handoff.leadId,
          type: 'REFERRAL',
          outcome: input.status,
          summary: input.reason,
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await this.notifications.createWithinTransaction(tx, {
        recipientUserIds: [
          handoff.lead.assigneeUserId ?? handoff.lead.createdByUserId,
        ],
        actorUserId: actor.userId,
        sourceModule: 'customer-affairs',
        eventType: 'handoff.responded',
        title: 'پاسخ فروش به درخواست مشتری',
        message: `${handoff.lead.trackingNumber}: ${input.status === 'ACCEPTED' ? 'پذیرفته شد' : input.status === 'RETURNED' ? 'برای تکمیل برگشت داده شد' : 'پذیرفته نشد'}.`,
        entityType: 'customer-affairs-lead',
        entityId: handoff.leadId,
        href: `/customer-affairs?view=leads&lead=${handoff.leadId}`,
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: handoff.lead.branchId,
          actorUserId: actor.userId,
          entityType: 'HANDOFF',
          entityId: handoffId,
          action: input.status,
          reason: input.reason ?? '',
          version: handoff.packageVersion,
          afterSnapshot: json({
            status: input.status,
            salesContractId: input.salesContractId ?? null,
          }),
        },
      });
      return updated;
    });
    return this.getLead(lead.id, actor);
  }

  async listTickets(query: ListQueryDto, actor: AuthenticatedActor) {
    const branchIds = query.branchId
      ? [branchScope(actor, query.branchId)]
      : actor.branchIds;
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const where: Prisma.CustomerAffairsTicketWhereInput = {
      ...createdDateFilter(query),
      branchId: { in: branchIds },
      ...(query.sourceSite
        ? { siteOrigin: { site: { code: query.sourceSite } } }
        : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(query.overdueOnly
        ? {
            status: { in: ACTIVE_TICKET_STATUSES },
            nextActionAt: { lt: new Date() },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              {
                trackingNumber: { contains: query.search, mode: 'insensitive' },
              },
              { subject: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const result = await this.repository.listTickets(where, page, pageSize);
    return {
      data: result.data.map((row) => this.presentTicket(row)),
      meta: { total: result.total, page, pageSize },
    };
  }

  async getTicket(id: string, actor: AuthenticatedActor) {
    return { data: this.presentTicket(await this.requireTicket(id, actor)) };
  }

  async createTicket(
    input: CustomerAffairsTicketInput,
    actor: AuthenticatedActor,
    requestedBranch: string | undefined,
    idempotencyValue: string | undefined,
    traceId?: string,
    siteOrigin?: { siteId: string; externalId: string },
    workbenchAssignment?: {
      unitId: string;
      recipientId: string;
      fingerprint: string;
      draft?: WorkbenchPolicyDraft;
      advanceAmountRial?: string;
      leave?: WorkbenchLeaveInputV1;
      mission?: WorkbenchMissionV1;
    },
  ) {
    const branchId = branchScope(actor, requestedBranch);
    if (
      !workbenchAssignment &&
      ['WORKBENCH_ADVANCE', 'WORKBENCH_CORRECTION'].includes(input.category)
    )
      throw new BadRequestException();
    const key = requiredIdempotencyKey(idempotencyValue);
    const hash =
      workbenchAssignment?.fingerprint ??
      fingerprint(siteOrigin ? { input, siteOrigin } : input);
    if (siteOrigin) {
      const existing = await this.repository.findSiteTicket(
        siteOrigin.siteId,
        siteOrigin.externalId,
      );
      if (existing) {
        if (existing.fingerprint !== hash) throw conflict();
        return this.getTicket(existing.ticketId, actor);
      }
    }
    const prior = await this.repository.findTicketCommand(actor.userId, key);
    if (prior) {
      if (prior.requestFingerprint !== hash) throw conflict();
      return this.getTicket(prior.resultEntityId, actor);
    }
    await this.assertCustomer(input.customerId, actor, traceId);
    await this.validateReferences(input, actor);
    this.validateTicket(input);
    const owner = input.customerOwnerUserId ?? actor.userId;
    const now = new Date();
    const configuredSla: {
      value: CustomerAffairsSlaSetting;
      version: number;
    } = this.settings
      ? await this.settings.json<CustomerAffairsSlaSetting>(
          'affairs',
          'sla',
          { branchId },
          {},
        )
      : { value: {}, version: 0 };
    const configuredUrgent = positiveNumber(
      configuredSla.value.urgent,
      SLA_MINUTES.URGENT!.first,
    );
    const configuredNormal = positiveNumber(
      configuredSla.value.normal,
      SLA_MINUTES.NORMAL!.first,
    );
    const configuredResolutionHours = positiveNumber(
      configuredSla.value.resolution,
      SLA_MINUTES.URGENT!.resolution / 60,
    );
    const fallbackPolicy = SLA_MINUTES[input.priority] ?? SLA_MINUTES.NORMAL!;
    const policy =
      input.priority === 'URGENT' || input.priority === 'CRITICAL'
        ? {
            first: configuredUrgent,
            resolution: configuredResolutionHours * 60,
          }
        : input.priority === 'NORMAL'
          ? { first: configuredNormal, resolution: fallbackPolicy.resolution }
          : fallbackPolicy;
    const trackingNumber = `CA-T-${now.getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;
    try {
      const id = await this.repository.transaction(
        async (tx) => {
          if (
            input.category === 'WORKBENCH_CORRECTION' &&
            !workbenchAssignment?.draft?.correction
          )
            throw new BadRequestException(
              'تاریخ و ساعت اصلاحی را در فرم جدید وارد کنید.',
            );
          const workPolicy = workbenchAssignment?.draft
            ? await planRequest(
                this.policyServices(),
                tx,
                actor,
                branchId,
                workbenchAssignment.draft,
              )
            : undefined;
          const assignment = workPolicy
            ? workPolicy.assignment
            : workbenchAssignment
              ? await this.requestDirectory!.resolve(
                  tx,
                  actor,
                  branchId,
                  workbenchAssignment.unitId,
                  workbenchAssignment.recipientId,
                )
              : null;
          if (!workPolicy && workbenchAssignment?.leave)
            await this.hr!.validateWorkbenchLeaveSubmission(
              tx,
              branchId,
              actor.userId,
              workbenchAssignment.leave,
              actor,
            );
          if (
            workbenchAssignment?.leave &&
            Date.now() >= leaveSubmissionCutoff(workbenchAssignment.leave)
          )
            throw new BadRequestException(
              'مهلت ثبت این مرخصی پایان یافته است.',
            );
          const row = await tx.customerAffairsTicket.create({
            data: {
              ...this.ticketData(input),
              ...(assignment
                ? {
                    executionOwnerUserId: assignment.recipient.id,
                    executionUnit: assignment.unit.name.slice(0, 80),
                    nextAction: `بررسی توسط ${assignment.recipient.displayName}`,
                  }
                : {}),
              branchId,
              trackingNumber,
              customerOwnerUserId: owner,
              slaPolicyVersion:
                configuredSla.version > 0
                  ? `${SLA_POLICY_VERSION}:settings-${configuredSla.version}`
                  : SLA_POLICY_VERSION,
              firstResponseDueAt: new Date(
                now.getTime() + policy.first * 60_000,
              ),
              resolutionDueAt: new Date(
                now.getTime() + policy.resolution * 60_000,
              ),
              createdByUserId: actor.userId,
              updatedByUserId: actor.userId,
            },
          });

          if (workPolicy)
            await tx.customerAffairsTimeline.create({
              data: {
                ticketId: row.id,
                type: 'WORKBENCH_POLICY',
                summary: JSON.stringify(workPolicy.plan),
                actorUserId: actor.userId,
                documentVersionIds: [],
              },
            });
          if (workbenchAssignment?.advanceAmountRial)
            await tx.customerAffairsTimeline.create({
              data: {
                ticketId: row.id,
                type: 'WORKBENCH_ADVANCE',
                summary: workbenchAssignment.advanceAmountRial,
                outcome: 'IRR',
                actorUserId: actor.userId,
                documentVersionIds: [],
              },
            });
          if (workbenchAssignment?.mission)
            await tx.customerAffairsTimeline.create({
              data: {
                ticketId: row.id,
                type: 'WORKBENCH_MISSION',
                summary: JSON.stringify(workbenchAssignment.mission),
                actorUserId: actor.userId,
                documentVersionIds: [],
              },
            });
          if (workbenchAssignment?.leave)
            await tx.customerAffairsTimeline.create({
              data: {
                ticketId: row.id,
                type: 'WORKBENCH_LEAVE',
                summary: JSON.stringify(workbenchAssignment.leave),
                actorUserId: actor.userId,
                documentVersionIds: [],
              },
            });
          if (!workPolicy && workbenchAssignment?.leave?.substituteUserId)
            await tx.customerAffairsTimeline.create({
              data: {
                ticketId: row.id,
                type: 'WORKBENCH_SUBSTITUTE',
                outcome: 'PENDING',
                summary: workbenchAssignment.leave.substituteUserId,
                actorUserId: actor.userId,
                deliveryKey: `leave-substitute:${row.id}:${workbenchAssignment.leave.substituteUserId}`,
                documentVersionIds: [],
              },
            });
          if (siteOrigin)
            await tx.customerAffairsSiteTicket.create({
              data: { ...siteOrigin, ticketId: row.id, fingerprint: hash },
            });
          await tx.customerAffairsTimeline.create({
            data: {
              ticketId: row.id,
              type: 'STATUS_CHANGE',
              outcome: 'NEW',
              summary: 'تیکت ثبت شد.',
              actorUserId: actor.userId,
              documentVersionIds: [],
            },
          });
          await tx.customerAffairsCommand.create({
            data: {
              actorUserId: actor.userId,
              scope: 'ticket.create',
              idempotencyKey: key,
              requestFingerprint: hash,
              resultEntityId: row.id,
            },
          });
          await this.notifications.createWithinTransaction(tx, {
            recipientUserIds: [
              owner,
              ...(!workPolicy && workbenchAssignment?.leave?.substituteUserId
                ? [workbenchAssignment.leave.substituteUserId]
                : []),
              ...(row.executionOwnerUserId ? [row.executionOwnerUserId] : []),
            ],
            actorUserId: actor.userId,
            sourceModule: 'customer-affairs',
            eventType: 'ticket.assigned',
            title: input.category.startsWith('WORKBENCH_')
              ? 'درخواست جدید میزکار'
              : 'تیکت جدید',
            message: `${trackingNumber} به شما تخصیص یافت.`,
            entityType: 'customer-affairs-ticket',
            entityId: row.id,
            href: input.category.startsWith('WORKBENCH_')
              ? `/workbench?tab=requests&request=${row.id}`
              : `/customer-affairs?view=tickets&ticket=${row.id}`,
          });
          await tx.customerAffairsAuditEvent.create({
            data: {
              branchId,
              actorUserId: actor.userId,
              entityType: 'TICKET',
              entityId: row.id,
              action: 'CREATE',
              traceId: traceId ?? null,
              version: row.version,
              afterSnapshot: json({
                trackingNumber,
                status: row.status,
                owner,
              }),
            },
          });
          return row.id;
        },
        workbenchAssignment?.draft ? { timeout: 30000 } : undefined,
      );
      return this.getTicket(id, actor);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // The site identity survives rotation of its bound IAM account.
        if (siteOrigin) {
          const origin = await this.repository.findSiteTicket(
            siteOrigin.siteId,
            siteOrigin.externalId,
          );
          if (origin) {
            if (origin.fingerprint !== hash) throw conflict();
            return this.getTicket(origin.ticketId, actor);
          }
        }
        const replay = await this.repository.findTicketCommand(
          actor.userId,
          key,
        );
        if (replay) {
          if (replay.requestFingerprint !== hash) throw conflict();
          return {
            ...(await this.getTicket(replay.resultEntityId, actor)),
            meta: { idempotentReplay: true },
          };
        }
      }
      throw error;
    }
  }

  async updateTicket(
    id: string,
    input: CustomerAffairsTicketInput,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    const current = await this.requireTicket(id, actor);
    const expectedVersion = input.expectedVersion;
    if (!expectedVersion)
      throw new BadRequestException('expectedVersion الزامی است.');
    await this.assertCustomer(input.customerId, actor, traceId);
    await this.validateReferences(input, actor);
    this.validateTicket(input);
    await this.repository.transaction(async (tx) => {
      const changed = await tx.customerAffairsTicket.updateMany({
        where: { id, version: expectedVersion },
        data: {
          ...this.ticketData(input),
          customerOwnerUserId:
            input.customerOwnerUserId ?? current.customerOwnerUserId,
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (!changed.count) throw conflict();
      const row = await tx.customerAffairsTicket.findUniqueOrThrow({
        where: { id },
      });
      const recipients = new Set<string>();
      if (row.customerOwnerUserId !== current.customerOwnerUserId)
        recipients.add(row.customerOwnerUserId);
      if (
        row.executionOwnerUserId &&
        row.executionOwnerUserId !== current.executionOwnerUserId
      )
        recipients.add(row.executionOwnerUserId);
      if (recipients.size)
        await this.notifications.createWithinTransaction(tx, {
          recipientUserIds: [...recipients],
          actorUserId: actor.userId,
          sourceModule: 'customer-affairs',
          eventType: 'ticket.assigned',
          title: 'تخصیص رسیدگی تیکت',
          message: `${row.trackingNumber} برای پیگیری به شما تخصیص یافت.`,
          entityType: 'customer-affairs-ticket',
          entityId: id,
          href: `/customer-affairs?view=tickets&ticket=${id}`,
        });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.branchId,
          actorUserId: actor.userId,
          entityType: 'TICKET',
          entityId: id,
          action: 'UPDATE',
          traceId: traceId ?? null,
          version: row.version,
          beforeSnapshot: json({ version: current.version }),
          afterSnapshot: json({ version: row.version }),
        },
      });
    });
    return this.getTicket(id, actor);
  }

  async addTicketTimeline(
    id: string,
    input: CustomerAffairsTimelineInput,
    actor: AuthenticatedActor,
  ) {
    const ticket = await this.requireTicket(id, actor);
    this.validateTimeline(input);
    const now = new Date();
    const firstResponse =
      input.type === 'MESSAGE' &&
      input.customerVisible === true &&
      input.deliveryStatus === 'DELIVERED' &&
      !ticket.firstRespondedAt;
    const row = await this.repository.transaction(async (tx) => {
      const timeline = await tx.customerAffairsTimeline.create({
        data: this.timelineData(input, actor.userId, { ticketId: id }),
      });
      if (firstResponse)
        await tx.customerAffairsTicket.update({
          where: { id },
          data: {
            firstRespondedAt: now,
            firstResponseBreachedAt:
              now > ticket.firstResponseDueAt ? now : null,
            updatedByUserId: actor.userId,
            version: { increment: 1 },
          },
        });
      return timeline;
    });
    return { data: presentTimeline(row) };
  }

  async transitionTicket(
    id: string,
    input: TicketTransitionDto,
    actor: AuthenticatedActor,
  ) {
    const current = await this.requireTicket(id, actor);
    if (!canTransitionTicket(current.status as never, input.status as never))
      throw new BadRequestException({
        code: 'TICKET_TRANSITION_INVALID',
        message: 'تغییر وضعیت مجاز نیست.',
      });
    await this.repository.transaction(async (tx) => {
      const changed = await tx.customerAffairsTicket.updateMany({
        where: { id, version: input.expectedVersion },
        data: {
          status: input.status,
          ...resolutionPausePatch(current, input.status, new Date()),
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (!changed.count) throw conflict();
      const updated = await tx.customerAffairsTicket.findUniqueOrThrow({
        where: { id },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          ticketId: id,
          type: 'STATUS_CHANGE',
          outcome: input.status,
          summary: input.reason,
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.branchId,
          actorUserId: actor.userId,
          entityType: 'TICKET',
          entityId: id,
          action: 'TRANSITION',
          reason: input.reason ?? '',
          version: updated.version,
          beforeSnapshot: json({ status: current.status }),
          afterSnapshot: json({ status: updated.status }),
        },
      });
    });
    return this.getTicket(id, actor);
  }

  async createReferral(
    id: string,
    input: ReferralDto,
    actor: AuthenticatedActor,
    idempotencyValue?: string,
  ) {
    const ticket = await this.requireTicket(id, actor);
    const key = requiredIdempotencyKey(idempotencyValue);
    const hash = fingerprint(input);
    if (!input.assignedUserId && !input.destinationUnit)
      throw new BadRequestException('کاربر یا واحد مقصد الزامی است.');
    let row: NonNullable<
      Awaited<ReturnType<CustomerAffairsRepository['findReferralByKey']>>
    >;
    try {
      row = await this.repository.transaction(async (tx) => {
        const prior = await tx.customerAffairsReferral.findUnique({
          where: {
            ticketId_idempotencyKey: { ticketId: id, idempotencyKey: key },
          },
        });
        if (prior) {
          if (prior.requestFingerprint !== hash) throw conflict();
          return prior;
        }
        const referral = await tx.customerAffairsReferral.create({
          data: {
            ticketId: id,
            destinationModule: input.destinationModule,
            destinationUnit: input.destinationUnit ?? null,
            assignedUserId: input.assignedUserId ?? null,
            title: input.title,
            description: input.description,
            dueAt: new Date(input.dueAt),
            idempotencyKey: key,
            requestFingerprint: hash,
            createdByUserId: actor.userId,
          },
        });
        await tx.customerAffairsTimeline.create({
          data: {
            ticketId: id,
            type: 'REFERRAL',
            outcome: input.destinationModule,
            summary: input.title,
            actorUserId: actor.userId,
            documentVersionIds: [],
          },
        });
        if (referral.assignedUserId)
          await this.notifications.createWithinTransaction(tx, {
            recipientUserIds: [referral.assignedUserId],
            actorUserId: actor.userId,
            sourceModule: 'customer-affairs',
            eventType: 'ticket.referred',
            title: input.title,
            message: `${ticket.trackingNumber}: ${input.description}`,
            entityType: 'customer-affairs-referral',
            entityId: referral.id,
            href: `/workbench?customerAffairsReferral=${referral.id}`,
          });
        await tx.customerAffairsAuditEvent.create({
          data: {
            branchId: ticket.branchId,
            actorUserId: actor.userId,
            entityType: 'REFERRAL',
            entityId: referral.id,
            action: 'CREATE',
            version: 1,
            afterSnapshot: json({
              destinationModule: referral.destinationModule,
              dueAt: referral.dueAt,
            }),
          },
        });
        return referral;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const replay = await this.repository.findReferralByKey(id, key);
        if (replay) {
          if (replay.requestFingerprint !== hash) throw conflict();
          row = replay;
        } else throw error;
      } else throw error;
    }
    return {
      data: {
        id: row.id,
        ticketId: row.ticketId,
        destinationModule: row.destinationModule,
        destinationUnit: row.destinationUnit,
        assignedUserId: row.assignedUserId,
        title: row.title,
        description: row.description,
        status: row.status,
        responseSummary: row.responseSummary,
        dueAt: row.dueAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
    };
  }

  async workbench(actor: AuthenticatedActor) {
    const rows = await this.repository.workbenchReferrals(
      actor.userId,
      actor.branchIds,
    );
    return {
      data: rows.map((row) => ({
        id: row.id,
        ticketId: row.ticketId,
        trackingNumber: row.ticket.trackingNumber,
        ticketSubject: row.ticket.subject,
        title: row.title,
        destinationModule: row.destinationModule,
        destinationUnit: row.destinationUnit,
        status: row.status,
        dueAt: row.dueAt.toISOString(),
      })),
    };
  }

  async respondReferral(
    id: string,
    input: ReferralResponseDto,
    actor: AuthenticatedActor,
  ) {
    const row = await this.repository.transaction(async (tx) => {
      const current = await tx.customerAffairsReferral.findUnique({
        where: { id },
        include: { ticket: true },
      });
      if (!current || !actor.branchIds.includes(current.ticket.branchId))
        throw new NotFoundException('ارجاع پیدا نشد.');
      if (
        current.assignedUserId &&
        current.assignedUserId !== actor.userId &&
        !actor.permissions.includes('customer_affairs.ticket.assign')
      )
        throw new ForbiddenException(
          'این ارجاع به کاربر دیگری تخصیص یافته است.',
        );
      if (
        current.status === input.status &&
        current.responseSummary === input.responseSummary
      )
        return current;
      if (['DONE', 'CANCELLED'].includes(current.status)) throw conflict();
      const response = await tx.customerAffairsReferral.updateMany({
        where: {
          id,
          status: current.status,
          responseSummary: current.responseSummary,
        },
        data: {
          status: input.status,
          responseSummary: input.responseSummary,
          respondedByUserId: actor.userId,
        },
      });
      if (!response.count) throw conflict();
      const updated = await tx.customerAffairsReferral.findUniqueOrThrow({
        where: { id },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          ticketId: current.ticketId,
          type: 'REFERRAL',
          outcome: input.status,
          summary: input.responseSummary,
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await this.notifications.createWithinTransaction(tx, {
        recipientUserIds: [current.ticket.customerOwnerUserId],
        actorUserId: actor.userId,
        sourceModule: 'customer-affairs',
        eventType: 'referral.responded',
        title: `پاسخ ارجاع ${current.ticket.trackingNumber}`,
        message: input.responseSummary,
        entityType: 'customer-affairs-referral',
        entityId: id,
        href: `/customer-affairs?view=tickets&ticket=${current.ticketId}`,
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.ticket.branchId,
          actorUserId: actor.userId,
          entityType: 'REFERRAL',
          entityId: id,
          action: input.status,
          reason: input.responseSummary,
          version: 1,
          beforeSnapshot: json({ status: current.status }),
          afterSnapshot: json({ status: input.status }),
        },
      });
      return updated;
    });
    return {
      data: {
        ...row,
        dueAt: row.dueAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
    };
  }

  async ticketAction(
    id: string,
    action: 'ESCALATE' | 'RESOLVE' | 'CLOSE' | 'REOPEN',
    input: TicketActionDto,
    actor: AuthenticatedActor,
  ) {
    const current = await this.requireTicket(id, actor);
    let target = current.status;
    if (action === 'ESCALATE') target = current.status;
    if (action === 'RESOLVE') target = 'RESOLVED';
    if (action === 'CLOSE') target = 'CLOSED';
    if (action === 'REOPEN') target = 'REOPENED';
    if (
      action !== 'ESCALATE' &&
      !canTransitionTicket(current.status as never, target as never)
    )
      throw new BadRequestException({
        code: 'TICKET_TRANSITION_INVALID',
        message: 'تغییر وضعیت مجاز نیست.',
      });
    if (
      (action === 'RESOLVE' || action === 'CLOSE') &&
      !input.resolutionOutcome?.trim()
    )
      throw new BadRequestException('نتیجه رسیدگی الزامی است.');
    if (action === 'CLOSE' && !isOptionalOperationReason(input.closeReason))
      throw new BadRequestException('دلیل بستن الزامی است.');
    const now = new Date();
    await this.repository.transaction(async (tx) => {
      const data: Prisma.CustomerAffairsTicketUncheckedUpdateManyInput = {
        updatedByUserId: actor.userId,
        version: { increment: 1 },
      };
      if (action === 'ESCALATE')
        data.escalationLevel =
          input.level ?? Math.min(3, (current.escalationLevel ?? 0) + 1);
      if (action === 'RESOLVE') {
        const pause = resolutionPausePatch(current, 'RESOLVED', now);
        Object.assign(data, pause);
        data.status = 'RESOLVED';
        data.resolvedAt = now;
        data.resolutionOutcome = input.resolutionOutcome ?? null;
        data.resolutionBreachedAt =
          current.resolutionBreachedAt ??
          (now > (pause.resolutionDueAt ?? current.resolutionDueAt)
            ? now
            : null);
      }
      if (action === 'CLOSE') {
        data.status = 'CLOSED';
        data.closedAt = now;
        data.closeReason = input.closeReason ?? null;
        data.resolutionOutcome = input.resolutionOutcome ?? null;
      }
      if (action === 'REOPEN') {
        data.status = 'REOPENED';
        data.closedAt = null;
        data.resolvedAt = null;
        data.reopenCount = { increment: 1 };
        data.nextAction = 'بازبینی علت بازگشایی';
        data.nextActionAt = new Date(now.getTime() + 60 * 60_000);
      }
      const changed = await tx.customerAffairsTicket.updateMany({
        where: { id, version: input.expectedVersion },
        data,
      });
      if (!changed.count) throw conflict();
      const updated = await tx.customerAffairsTicket.findUniqueOrThrow({
        where: { id },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          ticketId: id,
          type: action === 'ESCALATE' ? 'ESCALATION' : 'STATUS_CHANGE',
          outcome:
            action === 'ESCALATE' ? String(data.escalationLevel) : target,
          summary: input.reason,
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      if (action === 'ESCALATE')
        await this.notifications.createWithinTransaction(tx, {
          recipientUserIds: [current.customerOwnerUserId],
          actorUserId: actor.userId,
          sourceModule: 'customer-affairs',
          eventType: 'ticket.escalated',
          title: 'تصعید تیکت',
          message: `${current.trackingNumber}: ${input.reason}`,
          entityType: 'customer-affairs-ticket',
          entityId: id,
          href: `/customer-affairs?view=tickets&ticket=${id}`,
        });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.branchId,
          actorUserId: actor.userId,
          entityType: 'TICKET',
          entityId: id,
          action,
          reason: input.reason ?? '',
          version: updated.version,
          beforeSnapshot: json({
            status: current.status,
            reopenCount: current.reopenCount,
          }),
          afterSnapshot: json({
            status: updated.status,
            reopenCount: updated.reopenCount,
            escalationLevel: updated.escalationLevel,
          }),
        },
      });
    });
    return this.getTicket(id, actor);
  }

  async createSatisfactionInvitation(id: string, actor: AuthenticatedActor) {
    const ticket = await this.requireTicket(id, actor);
    const token = randomBytes(32).toString('base64url');
    const invitationReference = fingerprint(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000);
    const row = await this.repository.transaction(async (tx) => {
      const existing = await tx.customerAffairsSatisfaction.findUnique({
        where: { ticketId: id },
      });
      if (existing?.score !== null && existing?.score !== undefined)
        throw new ConflictException({
          code: 'SATISFACTION_ALREADY_SUBMITTED',
          message: 'رضایت این تیکت قبلاً ثبت شده است.',
        });
      const survey = await tx.customerAffairsSatisfaction.upsert({
        where: { ticketId: id },
        update: { invitationReference, expiresAt },
        create: { ticketId: id, invitationReference, expiresAt },
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: ticket.branchId,
          actorUserId: actor.userId,
          entityType: 'TICKET',
          entityId: id,
          action: 'SATISFACTION_INVITATION_CREATED',
          version: ticket.version,
          afterSnapshot: json({ expiresAt }),
        },
      });
      return survey;
    });
    return {
      data: {
        token,
        expiresAt: row.expiresAt.toISOString(),
      },
    };
  }

  async submitSatisfaction(token: string, input: SatisfactionDto) {
    if (token.length < 32 || token.length > 160)
      throw new BadRequestException({
        code: 'SATISFACTION_INVITATION_INVALID',
        message: 'دعوت‌نامه رضایت‌سنجی معتبر نیست یا منقضی شده است.',
      });
    const invitationReference = fingerprint(token);
    const now = new Date();
    const survey = await this.repository.transaction(async (tx) => {
      const current = await tx.customerAffairsSatisfaction.findUnique({
        where: { invitationReference },
        include: { ticket: true },
      });
      if (!current || current.expiresAt < now)
        throw new BadRequestException({
          code: 'SATISFACTION_INVITATION_INVALID',
          message: 'دعوت‌نامه رضایت‌سنجی معتبر نیست یا منقضی شده است.',
        });
      const claimed = await tx.customerAffairsSatisfaction.updateMany({
        where: {
          id: current.id,
          invitationReference,
          score: null,
          expiresAt: { gte: now },
        },
        data: {
          score: input.score,
          comment: input.comment ?? null,
          submittedByCustomer: true,
          submittedAt: now,
        },
      });
      if (claimed.count !== 1)
        throw new ConflictException({
          code: 'SATISFACTION_ALREADY_SUBMITTED',
          message: 'پاسخ این رضایت‌سنجی قبلاً ثبت شده است.',
        });
      if (input.score <= 2) {
        const existing = await tx.customerAffairsCorrectiveAction.findFirst({
          where: { satisfactionId: current.id },
        });
        if (!existing) {
          const action = await tx.customerAffairsCorrectiveAction.create({
            data: {
              ticketId: current.ticketId,
              satisfactionId: current.id,
              title: 'پیگیری رضایت پایین مشتری',
              ownerUserId: current.ticket.customerOwnerUserId,
              dueAt: new Date(Date.now() + 24 * 60 * 60_000),
            },
          });
          await this.notifications.createWithinTransaction(tx, {
            recipientUserIds: [current.ticket.customerOwnerUserId],
            actorUserId: null,
            sourceModule: 'customer-affairs',
            eventType: 'corrective-action.created',
            title: 'اقدام اصلاحی رضایت پایین',
            message: `${current.ticket.trackingNumber} نیازمند پیگیری سرپرست است.`,
            entityType: 'customer-affairs-corrective-action',
            entityId: action.id,
            href: `/customer-affairs?view=tickets&ticket=${current.ticketId}`,
          });
        }
      }
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: current.ticket.branchId,
          actorUserId: null,
          entityType: 'TICKET',
          entityId: current.ticketId,
          action: 'SATISFACTION_SUBMITTED_BY_CUSTOMER',
          reason: 'PUBLIC_SURVEY_RESPONSE',
          version: current.ticket.version,
          afterSnapshot: json({ score: input.score, submittedAt: now }),
        },
      });
      return { score: input.score, submittedAt: now };
    });
    return {
      data: {
        score: survey.score,
        submittedAt: survey.submittedAt.toISOString(),
      },
    };
  }

  async updateCorrectiveAction(
    id: string,
    input: CorrectiveActionDto,
    actor: AuthenticatedActor,
  ) {
    const row = await this.repository.transaction(async (tx) => {
      const current = await tx.customerAffairsCorrectiveAction.findUnique({
        where: { id },
        include: { ticket: true },
      });
      if (!current || !actor.branchIds.includes(current.ticket.branchId))
        throw new NotFoundException('اقدام اصلاحی پیدا نشد.');
      const changed = await tx.customerAffairsCorrectiveAction.updateMany({
        where: { id, version: input.expectedVersion },
        data: {
          status: input.status,
          result: input.result,
          effectivenessReview: input.effectivenessReview ?? null,
          version: { increment: 1 },
        },
      });
      if (!changed.count) throw conflict();
      return tx.customerAffairsCorrectiveAction.findUniqueOrThrow({
        where: { id },
      });
    });
    return {
      data: {
        ...row,
        dueAt: row.dueAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
    };
  }

  private async requireLead(
    id: string,
    actor: AuthenticatedActor,
  ): Promise<CustomerAffairsLeadRow> {
    const row = await this.repository.findLead(id);
    if (!row) throw new NotFoundException('سرنخ پیدا نشد.');
    assertRowBranch(actor, row.branchId);
    return row;
  }

  private async requireTicket(
    id: string,
    actor: AuthenticatedActor,
  ): Promise<CustomerAffairsTicketRow> {
    const row = await this.repository.findTicket(id);
    if (!row || row.category === 'CALL_CENTER_REQUEST')
      throw new NotFoundException('تیکت پیدا نشد.');
    assertRowBranch(actor, row.branchId);
    return row;
  }

  private async presentLead(
    row: CustomerAffairsLeadRow,
    actor: AuthenticatedActor,
  ): Promise<
    CustomerAffairsLeadView & {
      timeline: ReturnType<typeof presentTimeline>[];
      handoffs: ReturnType<CustomerAffairsService['presentHandoff']>[];
    }
  > {
    const duplicateWarnings = row.contactFingerprint
      ? await this.repository.duplicateLeads(
          actor.branchIds,
          row.contactFingerprint,
          row.id,
        )
      : [];
    return {
      ...leadInput(row),
      id: row.id,
      trackingNumber: row.trackingNumber,
      branchId: row.branchId,
      stage: row.stage as CustomerAffairsLeadStage,
      qualification: row.qualification as Record<string, unknown> | null,
      lostReason: row.lostReason,
      lostNote: row.lostNote,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      duplicateWarnings,
      timeline: row.timeline.map(presentTimeline),
      handoffs: row.handoffs.map((item) => this.presentHandoff(item)),
    };
  }

  private presentTicket(
    row: CustomerAffairsTicketRow,
  ): CustomerAffairsTicketView & {
    timeline: ReturnType<typeof presentTimeline>[];
    referrals: unknown[];
    satisfactions: unknown[];
    correctiveActions: unknown[];
  } {
    return {
      ...ticketInput(row),
      sourceSite: row.siteOrigin
        ? {
            code: row.siteOrigin.site.code,
            domain: row.siteOrigin.site.domain,
            externalId: row.siteOrigin.externalId,
          }
        : null,
      id: row.id,
      trackingNumber: row.trackingNumber,
      branchId: row.branchId,
      status: row.status as CustomerAffairsTicketView['status'],
      slaPolicyVersion: row.slaPolicyVersion,
      firstResponseDueAt: row.firstResponseDueAt.toISOString(),
      resolutionDueAt: row.resolutionDueAt.toISOString(),
      firstRespondedAt: row.firstRespondedAt?.toISOString() ?? null,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      pausedAt: row.pausedAt?.toISOString() ?? null,
      pausedMinutes: row.pausedMinutes,
      firstResponseBreachedAt:
        row.firstResponseBreachedAt?.toISOString() ?? null,
      resolutionBreachedAt: row.resolutionBreachedAt?.toISOString() ?? null,
      escalationLevel: row.escalationLevel,
      resolutionOutcome: row.resolutionOutcome,
      closeReason: row.closeReason,
      closedAt: row.closedAt?.toISOString() ?? null,
      reopenCount: row.reopenCount,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      timeline: row.timeline.map(presentTimeline),
      referrals: row.referrals.map((item) => ({
        id: item.id,
        ticketId: item.ticketId,
        destinationModule: item.destinationModule,
        destinationUnit: item.destinationUnit,
        assignedUserId: item.assignedUserId,
        title: item.title,
        description: item.description,
        status: item.status,
        responseSummary: item.responseSummary,
        dueAt: item.dueAt.toISOString(),
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
      satisfactions: row.satisfactions.map((item) => ({
        id: item.id,
        score: item.score,
        comment: item.comment,
        submittedByCustomer: item.submittedByCustomer,
        submittedAt: item.submittedAt?.toISOString() ?? null,
        createdAt: item.createdAt.toISOString(),
      })),
      correctiveActions: row.correctiveActions.map((item) => ({
        ...item,
        dueAt: item.dueAt.toISOString(),
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
    };
  }

  private presentHandoff(row: CustomerAffairsLeadRow['handoffs'][number]) {
    return {
      id: row.id,
      leadId: row.leadId,
      packageVersion: row.packageVersion,
      status: row.status,
      salesContractId: row.salesContractId,
      responseReason: row.responseReason,
      createdAt: row.createdAt.toISOString(),
      respondedAt: row.respondedAt?.toISOString() ?? null,
    };
  }

  private async assertCustomer(
    id: string | null | undefined,
    actor: AuthenticatedActor,
    traceId?: string,
  ) {
    if (id) await this.customers.detail(id, actor, traceId);
  }

  private validateLead(input: CustomerAffairsLeadInput): void {
    const start = cleanDate(input.travelStart, 'تاریخ شروع');
    const end = cleanDate(input.travelEnd, 'تاریخ پایان');
    if (start && end && end < start)
      throw new BadRequestException('پایان سفر پیش از شروع است.');
    if (input.passengerComposition) {
      const total =
        input.passengerComposition.adults +
        input.passengerComposition.children +
        input.passengerComposition.infants;
      if (total !== input.passengerCount)
        throw new BadRequestException('ترکیب مسافران با تعداد کل یکسان نیست.');
    }
    const minimum = input.budget?.minimum ? Number(input.budget.minimum) : null;
    const maximum = input.budget?.maximum ? Number(input.budget.maximum) : null;
    if (minimum !== null && maximum !== null && maximum < minimum)
      throw new BadRequestException('حداکثر بودجه از حداقل کمتر است.');
    if ((minimum !== null || maximum !== null) && !input.budget?.currencyCode)
      throw new BadRequestException('واحد پول بودجه الزامی است.');
  }

  private leadData(input: CustomerAffairsLeadInput) {
    return {
      title: input.title.trim(),
      sourceReference: input.sourceReference.trim(),
      inboundChannel: input.inboundChannel,
      contactOccurredAt: new Date(input.contactOccurredAt),
      travelNeed: input.travelNeed.trim(),
      originReference: input.originReference?.trim() || null,
      destinationReference: input.destinationReference?.trim() || null,
      travelStart: cleanDate(input.travelStart, 'تاریخ شروع'),
      travelEnd: cleanDate(input.travelEnd, 'تاریخ پایان'),
      datePrecision: input.datePrecision ?? 'UNKNOWN',
      dateFlexibility: input.dateFlexibility?.trim() || null,
      passengerCount: input.passengerCount,
      passengerComposition: json(
        input.passengerComposition ?? {
          adults: input.passengerCount,
          children: 0,
          infants: 0,
        },
      ),
      requestedServices: json(input.requestedServices ?? []),
      budgetMinimum: input.budget?.minimum
        ? new Prisma.Decimal(input.budget.minimum)
        : null,
      budgetMaximum: input.budget?.maximum
        ? new Prisma.Decimal(input.budget.maximum)
        : null,
      currencyCode: input.budget?.currencyCode?.toUpperCase() || null,
      budgetBasis: input.budget?.basis ?? null,
      budgetUnknownReason: input.budget?.unknownReason?.trim() || null,
      specialPreferences: input.specialPreferences?.trim() || null,
      contactFingerprint: input.contactFingerprint ?? null,
      customerId: input.customerId ?? null,
      priority: input.priority,
      assigneeUserId: input.assigneeUserId ?? null,
      queueCode: input.queueCode?.trim() || null,
      nextAction: input.nextAction.trim(),
      nextActionAt: new Date(input.nextActionAt),
    };
  }

  private validateTicket(input: CustomerAffairsTicketInput): void {
    if (input.category === 'CALL_CENTER_REQUEST')
      throw new BadRequestException(
        'درخواست کال سنتر باید از پنل کال سنتر ثبت شود.',
      );
    if (
      new Date(input.nextActionAt).getTime() <=
      new Date(input.contactOccurredAt).getTime()
    )
      throw new BadRequestException(
        'موعد اقدام بعدی باید پس از زمان تماس باشد.',
      );
  }

  private ticketData(input: CustomerAffairsTicketInput) {
    return {
      subject: input.subject.trim(),
      description: input.description.trim(),
      channel: input.channel,
      contactOccurredAt: new Date(input.contactOccurredAt),
      category: input.category,
      serviceType: input.serviceType?.trim() || null,
      impact: input.impact,
      urgency: input.urgency,
      priority: input.priority,
      customerId: input.customerId ?? null,
      executionOwnerUserId: input.executionOwnerUserId ?? null,
      executionUnit: input.executionUnit?.trim() || null,
      references: json(input.references ?? []),
      nextAction: input.nextAction.trim(),
      nextActionAt: new Date(input.nextActionAt),
    };
  }

  private validateTimeline(input: CustomerAffairsTimelineInput): void {
    if (input.type === 'NOTE' && input.customerVisible)
      throw new BadRequestException({
        code: 'INTERNAL_NOTE_CANNOT_BE_SENT',
        message: 'یادداشت داخلی قابل ارسال به مشتری نیست.',
      });
    if (input.deliveryStatus === 'DELIVERED' && !input.recipientReference)
      throw new BadRequestException({
        code: 'DELIVERY_RECIPIENT_REQUIRED',
        message: 'تحویل بدون گیرنده معتبر ثبت نمی‌شود.',
      });
  }

  private timelineData(
    input: CustomerAffairsTimelineInput,
    actorUserId: string,
    parent: { leadId: string } | { ticketId: string },
  ): Prisma.CustomerAffairsTimelineUncheckedCreateInput {
    return {
      ...parent,
      type: input.type,
      outcome: input.outcome?.trim() || null,
      summary: input.summary.trim(),
      customerVisible:
        input.type === 'NOTE' ? false : (input.customerVisible ?? false),
      channel: input.channel?.trim() || null,
      recipientReference: input.recipientReference?.trim() || null,
      templateVersion: input.templateVersion?.trim() || null,
      deliveryStatus: input.deliveryStatus ?? null,
      deliveryKey: input.deliveryKey?.trim() || null,
      documentVersionIds: input.documentVersionIds ?? [],
      actorUserId,
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
    };
  }

  private async validateReferences(
    input: CustomerAffairsTicketInput,
    actor: AuthenticatedActor,
  ): Promise<void> {
    const seen = new Set<string>();
    for (const reference of input.references ?? []) {
      const key = `${reference.type}:${reference.id}`;
      if (seen.has(key))
        throw new BadRequestException({
          code: 'DUPLICATE_REFERENCE',
          message: 'مرجع تکراری است.',
        });
      seen.add(key);
      if (reference.type === 'SALES_CONTRACT') {
        await this.sales.detail(reference.id, actor);
        continue;
      }
      if (reference.type === 'RESERVATION') {
        if (!actor.permissions.includes('reservations.read'))
          throw new ForbiddenException({
            code: 'REFERENCE_FORBIDDEN',
            message: 'مجوز مشاهده مرجع رزرواسیون وجود ندارد.',
          });
        await this.reservations.purchaseContext(reference.id, actor.branchIds);
        continue;
      }
      if (
        reference.type === 'TICKET_DOCUMENT' ||
        reference.type === 'VOUCHER_DOCUMENT'
      ) {
        await this.documents.detail(reference.id, actor, {});
        continue;
      }
      throw new BadRequestException({
        code: 'REFERENCE_ADAPTER_UNAVAILABLE',
        message: 'برای این نوع مرجع، اعتبارسنج عمومی و امن فعال نیست.',
      });
    }
  }

  private policyServices() {
    return {
      hr: this.hr!,
      directory: this.requestDirectory!,
      notifications: this.notifications,
    };
  }
  async previewWorkPolicy(
    draft: WorkbenchPolicyDraft,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const branchId = await this.requestDirectory!.requestBranch(
      actor,
      branchScope(actor, requestedBranch),
    );
    return {
      data: await this.repository.transaction((tx) =>
        this.hr!.workPolicyPreview(tx, branchId, actor, draft),
      ),
    };
  }
  async cancelWorkPolicy(
    id: string,
    version: number,
    reason: string,
    actor: AuthenticatedActor,
  ) {
    return this.repository.transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM customer_affairs_tickets WHERE id=${id}::uuid FOR UPDATE`;
        const row = await tx.customerAffairsTicket.findFirst({
          where: {
            id,
            branchId: { in: actor.branchIds },
            category: { startsWith: 'WORKBENCH_' },
          },
          include: { timeline: true },
        });
        if (!row) throw new NotFoundException();
        return cancelPolicy(
          this.policyServices(),
          tx,
          row,
          actor,
          version,
          reason,
        );
      },
      { timeout: 60000 },
    );
  }
  async createWorkbenchRequest(
    input: WorkbenchRequestInputV1,
    actor: AuthenticatedActor,
    requestedBranch: string | undefined,
    idempotencyValue: string | undefined,
    traceId?: string,
  ) {
    const requested = branchScope(actor, requestedBranch);
    const branchId =
      actor.branchIds.length > 1
        ? await this.requestDirectory!.requestBranch(actor, requested)
        : requested;

    const kind =
      input.requestKind === 'other'
        ? undefined
        : (input.requestKind ??
          (input.subject.trim() === 'درخواست اصلاح تردد'
            ? 'correction'
            : input.subject.trim() === 'درخواست مساعده'
              ? 'advance'
              : undefined));
    if (
      kind === 'advance'
        ? !/^[1-9]\d{0,17}$/.test(input.advanceAmountRial ?? '')
        : input.advanceAmountRial != null
    )
      throw new BadRequestException(
        'مبلغ مساعده را به ریال و به صورت عدد صحیح مثبت وارد کنید.',
      );
    if (
      [input.mission, input.leave, input.requestKind ?? kind].filter(Boolean)
        .length > 1
    )
      throw new BadRequestException('نوع درخواست را مشخص کنید.');
    if (kind === 'correction' && !input.correction)
      throw new BadRequestException('حداقل یک ساعت ورود یا خروج وارد کنید.');
    if (input.correction && kind !== 'correction')
      throw new BadRequestException('نوع اصلاح تردد را مشخص کنید.');
    if (input.leave?.half)
      input = {
        ...input,
        leave: {
          ...input.leave,
          mode: 'ساعتی',
          ...halfDayHours(input.leave.from, input.leave.half),
        },
      };
    if (input.leave && input.leave.mode === 'روزانه')
      input = {
        ...input,
        leave: { ...input.leave, startTime: undefined, endTime: undefined },
      };
    const draft: WorkbenchPolicyDraft | undefined =
      input.leave || input.mission || input.correction
        ? {
            leave: input.leave,
            mission: input.mission,
            correction: input.correction,
          }
        : undefined;
    if (input.mission) {
      const mission = input.mission;
      const start = new Date(`${mission.from}T${mission.startTime}:00+03:30`);
      const end = new Date(`${mission.to}T${mission.endTime}:00+03:30`);
      if (
        mission.finance ||
        ![mission.from, mission.to].every(
          (date) =>
            /^\d{4}-\d{2}-\d{2}$/.test(date) &&
            Number.isFinite(Date.parse(date)) &&
            new Date(date).toISOString().slice(0, 10) === date,
        ) ||
        ![mission.startTime, mission.endTime].every((time) =>
          /^([01]\d|2[0-3]):[0-5]\d$/.test(time),
        ) ||
        !Number.isFinite(start.getTime()) ||
        !Number.isFinite(end.getTime()) ||
        end <= start ||
        start.toISOString().slice(0, 10) > mission.to
      )
        throw new BadRequestException('بازه مأموریت معتبر نیست.');
    }
    if (!draft && kind) {
      const route = await this.requestDirectory!.missionRecipient(
        actor,
        branchId,
      );
      input = {
        ...input,
        organizationUnitId: route.unitId,
        executionOwnerUserId: route.recipientId,
      };
    }
    if (draft) {
      const first = (
        await this.requestDirectory!.workPolicyChain(
          actor,
          branchId,
          actor.userId,
          input.leave?.substituteUserId,
        )
      )[0]!;
      const route = { unitId: first.unitId, recipientId: first.userId };
      input = {
        ...input,
        organizationUnitId: route.unitId,
        executionOwnerUserId: route.recipientId,
      };
    }

    if (input.executionOwnerUserId === actor.userId)
      throw new BadRequestException('رسیدگی به درخواست خود مجاز نیست.');
    if (!input.organizationUnitId || !input.executionOwnerUserId)
      throw new BadRequestException('واحد مقصد و کاربر گیرنده را انتخاب کنید.');
    if (
      input.subject.trim().length < 3 ||
      (!input.leave &&
        kind !== 'advance' &&
        input.description.trim().length < 3)
    )
      throw new BadRequestException(
        'عنوان و شرح درخواست باید حداقل ۳ نویسه داشته باشند.',
      );
    const leaveSummary = input.leave
      ? `\n\nمرخصی ${input.leave.mode}\nاز ${new Date(input.leave.from).toLocaleDateString('fa-IR', { timeZone: 'UTC' })} تا ${new Date(input.leave.to).toLocaleDateString('fa-IR', { timeZone: 'UTC' })}\n${input.leave.startTime ?? ''} ${input.leave.endTime ?? ''}${input.leave.reason && input.leave.reason !== input.description ? '\n' + input.leave.reason : ''}`
      : '';
    const correctionSummary = input.correction
      ? '\n' +
        [
          input.correction.date,
          input.correction.arrival ? 'ورود ' + input.correction.arrival : '',
          input.correction.departure
            ? 'خروج ' + input.correction.departure
            : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : '';
    const description = `${kind === 'advance' && input.description.trim().length < 3 ? 'درخواست مساعده\n' : ''}${input.description.trim()}${correctionSummary}${leaveSummary}${input.reference?.trim() ? `\n\nمرجع پرونده: ${input.reference.trim()}` : ''}`;
    if (description.length > 2000)
      throw new BadRequestException(
        'شرح درخواست همراه مرجع پرونده حداکثر ۲۰۰۰ نویسه است.',
      );
    if (input.leave) validateWorkbenchLeave(input.leave);
    const now = new Date();
    return this.createTicket(
      {
        subject: input.subject.trim(),
        description,
        priority: input.priority,
        channel: 'CHAT',
        contactOccurredAt: now.toISOString(),
        category:
          kind === 'advance'
            ? 'WORKBENCH_ADVANCE'
            : kind === 'correction'
              ? 'WORKBENCH_CORRECTION'
              : 'WORKBENCH_INTERNAL',
        serviceType: 'INTERNAL_REQUEST',
        impact: input.priority === 'NORMAL' ? 'NORMAL' : 'HIGH',
        urgency:
          input.priority === 'URGENT'
            ? 'HIGH'
            : input.priority === 'HIGH'
              ? 'NORMAL'
              : 'LOW',
        references: [],
        nextAction: 'بررسی درخواست',
        nextActionAt: new Date(now.getTime() + 86400000).toISOString(),
      },
      actor,
      branchId,
      idempotencyValue,
      traceId,
      undefined,
      {
        unitId: input.organizationUnitId,
        recipientId: input.executionOwnerUserId,
        fingerprint: fingerprint(input),
        ...(draft ? { draft } : {}),
        ...(input.advanceAmountRial && {
          advanceAmountRial: input.advanceAmountRial,
        }),
        ...(input.leave ? { leave: input.leave } : {}),
        ...(input.mission ? { mission: input.mission } : {}),
      },
    );
  }
  async workbenchRequestOptions(
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const branchId = await this.requestDirectory!.requestBranch(
      actor,
      branchScope(actor, requestedBranch),
    );
    return {
      data: {
        requestBranchId: branchId,
        policyRoute: await this.requestDirectory!.workPolicyChain?.(
          actor,
          branchId,
          actor.userId,
        )
          .then(([first]) =>
            first
              ? {
                  unitId: first.unitId,
                  recipientId: first.userId,
                  stage: first.stage,
                }
              : undefined,
          )
          .catch(() => undefined),
        ...(await this.requestDirectory!.options(actor, branchId)),
        missionRoute: await this.requestDirectory!.missionRecipient(
          actor,
          branchId,
        ).catch(() => undefined),
        leaveRoute: await this.requestDirectory!.leaveRoute(
          actor,
          branchId,
        ).catch(() => undefined),
        substituteUsers: this.hr
          ? (await this.hr.leaveOptions(branchId, actor)).users
          : [],
      },
    };
  }
  async updateMissionFinance(
    id: string,
    body: unknown,
    actor: AuthenticatedActor,
  ) {
    const input = body as {
      version?: number;
      finance?: WorkbenchMissionV1['finance'];
    };
    const finance = input?.finance;
    if (
      !finance ||
      typeof finance.referToPetty !== 'boolean' ||
      ![finance.amount, finance.fee].every(
        (v) => typeof v === 'string' && /^\d{1,16}$/.test(v),
      ) ||
      ![finance.title, finance.costCenter, finance.description].every(
        (v) => typeof v === 'string' && v.length <= 500,
      ) ||
      !Array.isArray(finance.attachmentIds) ||
      finance.attachmentIds.length > 5 ||
      finance.attachmentIds.some(
        (v) => typeof v !== 'string' || !/^[0-9a-f-]{36}$/i.test(v),
      )
    )
      throw new BadRequestException('اطلاعات مالی مأموریت معتبر نیست.');
    return this.repository.transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customer_affairs_tickets WHERE id=${id}::uuid FOR UPDATE`;
      const row = await tx.customerAffairsTicket.findFirst({
        where: {
          id,
          createdByUserId: actor.userId,
          branchId: { in: actor.branchIds },
          category: { startsWith: 'WORKBENCH_' },
        },
        include: { timeline: true },
      });
      const event = row?.timeline.find((e) => e.type === 'WORKBENCH_MISSION');
      if (!row || !event) throw new NotFoundException();
      if (
        row.timeline.some((e) => e.type === 'WORKBENCH_POLICY') &&
        !row.timeline.some((e) => e.type === 'WORKBENCH_APPLIED')
      )
        throw new ConflictException(
          'ثبت هزینه نیازمند تأیید نهایی مأموریت است.',
        );
      const savedMission = JSON.parse(event.summary) as WorkbenchMissionV1;
      if (
        row.timeline.some((e) => e.type === 'MISSION_FINANCE_SUBMITTED') &&
        JSON.stringify(savedMission.finance) === JSON.stringify(finance)
      )
        return { data: { id } };
      if (row.version !== input.version || row.status === 'CANCELLED')
        throw conflict();
      const mission = JSON.parse(event.summary) as WorkbenchMissionV1;
      if (Date.now() <= Date.parse(`${mission.to}T${mission.endTime}:00+03:30`))
        throw new ConflictException(
          'ثبت هزینه فقط پس از پایان مأموریت مجاز است.',
        );
      if (row.timeline.some((e) => e.type === 'MISSION_FINANCE_SUBMITTED'))
        throw new ConflictException('اطلاعات مالی مأموریت قبلاً ثبت شده است.');
      await this.documents.assertLeaveEvidence(
        finance.attachmentIds,
        row.branchId,
        actor.userId,
        'MissionEvidence',
      );
      const route = await this.requestDirectory!.missionRecipient(
        actor,
        row.branchId,
      );
      await tx.customerAffairsTimeline.update({
        where: { id: event.id },
        data: { summary: JSON.stringify({ ...mission, finance }) },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          ticketId: id,
          type: 'MISSION_FINANCE_SUBMITTED',
          summary: 'ثبت هزینه مأموریت',
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await tx.customerAffairsTicket.update({
        where: { id },
        data: {
          executionUnit:
            (
              await this.requestDirectory!.options(actor, row.branchId)
            ).units.find((unit) => unit.id === route.unitId)?.name ??
            row.executionUnit,
          executionOwnerUserId: route.recipientId,
          status: 'IN_PROGRESS',
          resolutionOutcome: null,
          version: { increment: 1 },
          updatedByUserId: actor.userId,
        },
      });
      await this.notifications.createWithinTransaction(tx, {
        recipientUserIds: [route.recipientId],
        actorUserId: actor.userId,
        sourceModule: 'customer-affairs',
        eventType: 'ticket.updated',
        title: row.subject,
        message: 'هزینه مأموریت ثبت شد.',
        entityType: 'customer-affairs-ticket',
        entityId: id,
        href: '/hr?section=requests',
      });
      await tx.customerAffairsAuditEvent.create({
        data: {
          branchId: row.branchId,
          actorUserId: actor.userId,
          entityType: 'TICKET',
          entityId: id,
          action: 'MISSION_FINANCE_SUBMITTED',
          version: row.version + 1,
          afterSnapshot: json({ finance }),
        },
      });
      return { data: { id } };
    });
  }
  async missionEvidence(
    id: string,
    documentId: string,
    actor: AuthenticatedActor,
  ) {
    const row = await this.repository.findTicket(id);
    if (!row || !actor.branchIds.includes(row.branchId))
      throw new NotFoundException();
    const event = row.timeline.find((e) => e.type === 'WORKBENCH_MISSION');
    const mission = event
      ? (JSON.parse(event.summary) as WorkbenchMissionV1)
      : undefined;
    if (!mission?.finance?.attachmentIds.includes(documentId))
      throw new NotFoundException();
    const finance =
      actor.permissions.some((p) => p.startsWith('finance.')) &&
      (await this.hrConnections!.readFinanceInbox(actor)).some(
        (item) => item.sourceId === id,
      );
    if (
      row.createdByUserId !== actor.userId &&
      !actor.permissions.includes('hr.manage') &&
      !finance
    )
      throw new ForbiddenException();
    return this.documents.downloadLeaveEvidence(
      documentId,
      row.branchId,
      actor,
      'MissionEvidence',
    );
  }

  removeWorkbenchRequest(id: string, actor: AuthenticatedActor) {
    return this.repository.removeWorkbenchRequest(
      id,
      actor.userId,
      actor.branchIds,
    );
  }

  async countOwnWorkbenchRequests(
    actor: AuthenticatedActor,
    from: string,
    to: string,
  ) {
    const start = new Date(from);
    const end = new Date(to);
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || start >= end)
      throw new BadRequestException('بازهٔ تاریخ درخواست معتبر نیست.');
    return {
      total: await this.repository.countOwnWorkbenchRequests(
        actor.userId,
        actor.branchIds,
        start,
        end,
      ),
    };
  }

  async workbenchRequests(
    actor: AuthenticatedActor,
    own?: { trackingNumber?: string; removed?: boolean },
    dates?: { createdFrom?: string; createdBefore?: string },
  ) {
    if (own && !canViewScreen(actor.permissions, 'workbench.tab.requests'))
      throw new ForbiddenException('WORKBENCH_REQUESTS_RESTRICTED');
    const dateFilter = createdDateFilter(dates ?? {});
    const createdAt =
      'createdAt' in dateFilter ? dateFilter.createdAt : undefined;
    const rows = createdAt
      ? await this.repository.workbenchRequests(
          actor.userId,
          actor.branchIds,
          own,
          createdAt,
        )
      : own
        ? await this.repository.workbenchRequests(
            actor.userId,
            actor.branchIds,
            own,
          )
        : await this.repository.workbenchRequests(
            actor.userId,
            actor.branchIds,
          );
    const participants = rows.slice(0, 100);
    const employees =
      (await this.hr?.workbenchParticipantTitles?.(
        actor,
        participants.flatMap((row) =>
          [row.createdByUserId, row.executionOwnerUserId].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      )) ?? [];
    const jobTitle = (userId: string | null, branchId: string) => {
      const matches = employees.filter(
        (employee) => employee.userId === userId,
      );
      const local = matches.filter(
        (employee) => employee.branchId === branchId,
      );
      const titles = [
        ...new Set(
          (local.length ? local : matches)
            .map((employee) =>
              [employee.grade, employee.unit].filter(Boolean).join(' '),
            )
            .filter(Boolean),
        ),
      ];
      return titles.length === 1 ? titles[0] : undefined;
    };
    return {
      ...(own && { meta: { ownership: 'mine', hasMore: rows.length > 100 } }),
      data: [
        ...participants.map((row): WorkbenchRequestItemV1 => {
          const amount = row.timeline?.find(
            (e) => e.type === 'WORKBENCH_ADVANCE',
          )?.summary;
          const policy = policyView(row.timeline);
          const revision =
            row.createdByUserId === actor.userId &&
            workbenchReviewStatus(row) === 'NEEDS_REVISION'
              ? row.timeline
                  ?.filter(
                    (event) =>
                      [
                        'WORKBENCH_HR_REVIEW',
                        'WORKBENCH_RECIPIENT_REVIEW',
                        'WORKBENCH_EXPENSE_DECISION',
                      ].includes(event.type) &&
                      event.outcome === 'NEEDS_REVISION',
                  )
                  .sort(
                    (a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
                  )[0]
                  ?.summary.trim()
              : undefined;
          const senderJobTitle = jobTitle(row.createdByUserId, row.branchId);
          const recipientJobTitle = jobTitle(
            row.executionOwnerUserId,
            row.branchId,
          );
          return {
            id: row.id,
            version: row.version,
            policy,
            ...(revision &&
              revision !== 'NEEDS_REVISION' && { revisionNote: revision }),
            canWithdraw: canWithdrawRequest(row, actor.userId),
            substituteStatus: row.timeline?.find(
              (e) => e.type === 'WORKBENCH_SUBSTITUTE',
            )?.outcome as 'PENDING' | 'APPROVED' | 'REJECTED' | undefined,
            substituteReview: row.timeline?.some(
              (e) =>
                e.type === 'WORKBENCH_SUBSTITUTE' && e.summary === actor.userId,
            ),
            createdAt: row.createdAt?.toISOString(),
            ...(amount && {
              financePaid:
                row.timeline?.some(
                  (e) =>
                    e.type === 'WORKBENCH_ADVANCE_FINANCE' &&
                    e.summary === actor.userId,
                ) &&
                row.timeline?.some(
                  (e) =>
                    e.type === 'WORKBENCH_ADVANCE_PAID' ||
                    (e.type === 'WORKBENCH_ADVANCE_FINANCE' &&
                      e.outcome === 'PAID'),
                ),
              financeAwaitingPayment:
                row.timeline?.some(
                  (e) =>
                    e.type === 'WORKBENCH_ADVANCE_FINANCE' &&
                    e.summary === actor.userId &&
                    e.outcome === 'FORWARDED',
                ) &&
                !row.timeline?.some(
                  (e) =>
                    e.type === 'WORKBENCH_ADVANCE_PAID' ||
                    (e.type === 'WORKBENCH_ADVANCE_FINANCE' &&
                      e.outcome === 'PAID'),
                ) &&
                row.status === 'RESOLVED',
            }),
            financeForwarded: row.timeline?.some(
              (e) => e.type === 'WORKBENCH_ADVANCE_FINANCE',
            ),
            ...(amount && { advanceAmountRial: amount }),
            recipientReview:
              row.executionOwnerUserId === actor.userId &&
              row.createdByUserId !== actor.userId &&
              ([
                'WORKBENCH_INTERNAL',
                'WORKBENCH_ADVANCE',
                'WORKBENCH_CORRECTION',
              ].includes(row.category) ||
                row.timeline?.some((e) =>
                  ['WORKBENCH_LEAVE', 'WORKBENCH_MISSION'].includes(e.type),
                )),
            branchId: row.branchId,
            mission: row.timeline?.find((e) => e.type === 'WORKBENCH_MISSION')
              ? (JSON.parse(
                  row.timeline.find((e) => e.type === 'WORKBENCH_MISSION')!
                    .summary,
                ) as WorkbenchMissionV1)
              : undefined,
            progress: policy
              ? {
                  managerApproved: policy.stages.some(
                    (s) => s.stage === 'manager' && s.status === 'APPROVED',
                  ),
                  hrApproved: policy.stages.some(
                    (s) =>
                      (s.stage === 'hr' || s.stage === 'executive') &&
                      s.status === 'APPROVED',
                  ),
                  completed: !!policy.applied && !policy.cancelledAt,
                }
              : {
                  managerApproved:
                    row.timeline?.some(
                      (e) =>
                        e.type === 'WORKBENCH_RECIPIENT_REVIEW' &&
                        e.outcome === 'APPROVED',
                    ) ?? false,
                  hrApproved:
                    row.timeline?.some(
                      (e) =>
                        e.type === 'WORKBENCH_HR_REVIEW' &&
                        e.outcome === 'APPROVED',
                    ) ?? false,
                  completed: workbenchReviewStatus(row) === 'APPROVED',
                },
            trackingNumber: row.trackingNumber,
            subject: row.subject,
            description: row.description,
            leave: row.timeline?.find((e) => e.type === 'WORKBENCH_LEAVE')
              ? (JSON.parse(
                  row.timeline.find((e) => e.type === 'WORKBENCH_LEAVE')!
                    .summary,
                ) as WorkbenchLeaveInputV1)
              : undefined,
            destinationUnit: row.executionUnit,
            status:
              row.status === 'NEW' &&
              row.timeline?.some(
                (e) =>
                  e.type === 'WORKBENCH_SUBSTITUTE' && e.outcome === 'REJECTED',
              )
                ? 'REJECTED'
                : workbenchReviewStatus(row),
            priority: row.priority,
            nextActionAt: row.nextActionAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
            direction: policy
              ? row.createdByUserId === actor.userId
                ? 'outgoing'
                : 'incoming'
              : row.timeline?.some(
                    (e) =>
                      e.type === 'WORKBENCH_RECIPIENT_REVIEW' &&
                      e.outcome === 'APPROVED' &&
                      e.actorUserId === actor.userId,
                  )
                ? 'outgoing'
                : row.createdByUserId === actor.userId
                  ? row.executionOwnerUserId === actor.userId
                    ? 'self'
                    : 'outgoing'
                  : 'incoming',
            senderName: row.createdBy?.displayName ?? '',
            recipientName: row.executionOwner?.displayName ?? null,
            ...(senderJobTitle && { senderJobTitle }),
            ...(recipientJobTitle && { recipientJobTitle }),
          };
        }),
        ...(!own && this.hr
          ? await this.hr.leaveSubstituteRequests(actor)
          : []),
        ...(!own && this.hrConnections
          ? await this.hrConnections.inboxForwardedToUser(actor)
          : []),
      ].filter((row) => {
        if (!createdAt) return true;
        const registered = row.createdAt ? Date.parse(row.createdAt) : NaN;
        return (
          Number.isFinite(registered) &&
          (!createdAt.gte || registered >= +createdAt.gte) &&
          (!createdAt.lt || registered < +createdAt.lt)
        );
      }),
    };
  }
  async hrWorkbenchRequests(actor: AuthenticatedActor, id?: string) {
    const authorizedBranches: string[] = [];
    for (const branchId of actor.branchIds) {
      const recipients =
        await this.hrDirectory.workbenchFeedbackRecipientUserIds(
          branchId,
          this.workbenchUnitTerms('منابع انسانی'),
        );
      if (
        actor.permissions.includes('hr.read') ||
        actor.permissions.includes('hr.manage') ||
        recipients.includes(actor.userId)
      )
        authorizedBranches.push(branchId);
    }
    const rows = authorizedBranches.length
      ? await this.repository.hrWorkbenchRequests(
          authorizedBranches,
          actor.userId,
          ...(id ? ([id] as const) : []),
        )
      : [];
    return {
      data: rows.map((row) => ({
        id: row.id,
        version: row.version,
        policy: policyView(row.timeline),
        recipientReview: row.executionOwnerUserId === actor.userId,
        substituteStatus: row.timeline.find(
          (e) => e.type === 'WORKBENCH_SUBSTITUTE',
        )?.outcome,
        mission: row.timeline.find((e) => e.type === 'WORKBENCH_MISSION')
          ? (JSON.parse(
              row.timeline.find((e) => e.type === 'WORKBENCH_MISSION')!.summary,
            ) as WorkbenchMissionV1)
          : undefined,
        createdAt: row.createdAt.toISOString(),
        senderName: row.createdBy?.displayName ?? '',
        senderId: row.createdByUserId,
        branchId: row.branchId,
        leave: row.timeline.find((event) => event.type === 'WORKBENCH_LEAVE')
          ? (JSON.parse(
              row.timeline.find((event) => event.type === 'WORKBENCH_LEAVE')!
                .summary,
            ) as WorkbenchLeaveInputV1)
          : null,
        trackingNumber: row.trackingNumber,
        subject: row.subject,
        description: [
          row.description,
          ...row.timeline
            .filter((e) => e.type === 'WORKBENCH_ADVANCE')
            .map(
              (e) =>
                'مبلغ مساعده: ' +
                e.summary.replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
                ' ریال',
            ),
        ].join('\n'),
        destinationUnit: row.executionUnit,
        status:
          row.status === 'IN_PROGRESS' &&
          !row.resolutionOutcome &&
          row.timeline.some(
            (e) =>
              e.type === 'WORKBENCH_RECIPIENT_REVIEW' &&
              e.outcome === 'APPROVED',
          )
            ? 'NEW'
            : workbenchReviewStatus(row),
        priority: row.priority,
        nextActionAt: row.nextActionAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
    };
  }
  private async hrInboxSource(
    id: string,
    source: unknown,
    actor: AuthenticatedActor,
  ): Promise<HrInboxSource> {
    if (
      !actor.permissions.includes('hr.read') &&
      !actor.permissions.includes('hr.manage')
    )
      throw new ForbiddenException(
        'مجوز مشاهده کارتابل منابع انسانی وجود ندارد.',
      );
    if (source === 'workbench') {
      const [row] = (await this.hrWorkbenchRequests(actor, id)).data;
      if (row)
        return {
          id,
          branchId: row.branchId,
          version: row.version,
          code: row.trackingNumber,
          title: row.subject,
          description: row.description,
          mission: row.mission,
          native: false,
        };
    } else if (source === 'hr') {
      const row = await this.hr!.getRecord(id, actor);
      const definition = getHrResource(row.section, row.tab);
      if (definition?.approval && !row.code.startsWith('WB-'))
        return {
          id,
          branchId: row.branchId,
          version: row.version,
          code: row.code,
          native: true,
          title:
            row.values[row.columns.indexOf('عنوان درخواست')]?.trim() ||
            row.data.requestSubtype ||
            `درخواست ${row.code}`,
        };
    } else throw new BadRequestException('نوع درخواست مبنا معتبر نیست.');
    throw new NotFoundException('درخواست مبنا در کارتابل پیدا نشد.');
  }

  async hrInboxSeen(actor: AuthenticatedActor) {
    return { data: await this.hrConnections!.inboxSeen(actor) };
  }

  async markHrInboxSeen(
    id: string,
    source: unknown,
    actor: AuthenticatedActor,
  ) {
    await this.hrConnections!.markInboxSeen(
      await this.hrInboxSource(id, source, actor),
      actor,
    );
    return { data: { id } };
  }

  async hrInboxForwardRecipients(
    id: string,
    source: unknown,
    actor: AuthenticatedActor,
  ) {
    return {
      data: await this.hrConnections!.inboxForwardRecipients(
        await this.hrInboxSource(id, source, actor),
        actor,
      ),
    };
  }

  async forwardHrInboxRequest(
    id: string,
    body: unknown,
    key: unknown,
    actor: AuthenticatedActor,
  ) {
    const source = await this.hrInboxSource(
      id,
      (body as { source?: unknown } | null)?.source,
      actor,
    );
    return {
      data: await this.hrConnections!.forwardInbox(source, body, key, actor),
    };
  }

  async reviewHrWorkbenchRequest(
    id: string,
    input: {
      version: number;
      status: string;
      overrideSubstitute?: boolean;
      reason?: string;
    },
    actor: AuthenticatedActor,
  ) {
    const result = await this.repository.transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM customer_affairs_tickets WHERE id=${id}::uuid FOR UPDATE`;
        const row = await tx.customerAffairsTicket.findFirst({
          where: {
            id,
            branchId: { in: actor.branchIds },
            category: { startsWith: 'WORKBENCH_' },
          },
          include: { timeline: true },
        });
        if (!row) throw new NotFoundException();
        if (
          row.timeline.some((e) => e.type === 'WORKBENCH_POLICY') &&
          !row.timeline.some((e) => e.type === 'MISSION_FINANCE_SUBMITTED')
        )
          return decidePolicy(this.policyServices(), tx, row, actor, input);
        const isLeave = row.timeline.some(
          (event) => event.type === 'WORKBENCH_LEAVE',
        );
        if (
          (isLeave ||
            ['WORKBENCH_ADVANCE', 'WORKBENCH_CORRECTION'].includes(
              row.category,
            ) ||
            row.timeline.some((e) => e.type === 'WORKBENCH_MISSION')) &&
          (row.executionOwnerUserId !== actor.userId ||
            row.createdByUserId === actor.userId)
        )
          throw new ForbiddenException();
        const manualRequest =
          row.category === 'WORKBENCH_INTERNAL' &&
          !isLeave &&
          !row.timeline.some((e) => e.type === 'WORKBENCH_MISSION');
        const finalLeaveReviewer =
          isLeave &&
          (await this.requestDirectory!.isFinalLeaveReviewer(
            row.branchId,
            actor.userId,
            tx,
            row.createdByUserId,
          ));
        const automatic = [
          'WORKBENCH_ADVANCE',
          'WORKBENCH_CORRECTION',
        ].includes(row.category);
        if (
          isLeave
            ? !finalLeaveReviewer
            : !automatic &&
              (manualRequest || !isHrRequestUnit(row.executionUnit))
        ) {
          if (
            row.executionOwnerUserId !== actor.userId ||
            row.createdByUserId === actor.userId
          )
            throw new ForbiddenException();
          const leaveEvent = row.timeline.find(
            (e) => e.type === 'WORKBENCH_LEAVE',
          );
          const mission = row.timeline.some(
            (e) => e.type === 'WORKBENCH_MISSION',
          );
          if (
            (!leaveEvent && !mission && !manualRequest) ||
            row.version !== input.version ||
            !['APPROVED', 'REJECTED', 'NEEDS_REVISION'].includes(
              input.status,
            ) ||
            ['RESOLVED', 'CANCELLED', 'CLOSED'].includes(row.status)
          )
            throw conflict();
          const hrRoute =
            input.status === 'APPROVED' && !mission && !manualRequest
              ? await this.requestDirectory!.hrLeaveRecipient(
                  actor,
                  row.branchId,
                )
              : undefined;
          const recipients = hrRoute ? [hrRoute.recipientId] : [];
          if (
            input.status === 'APPROVED' &&
            !mission &&
            !manualRequest &&
            !recipients.length
          )
            throw new ConflictException(
              'گیرنده منابع انسانی در این شعبه تعریف نشده است.',
            );
          await tx.customerAffairsTicket.update({
            where: { id },
            data: {
              ...(input.status === 'APPROVED' && !mission && !manualRequest
                ? {
                    executionUnit: hrRoute ? 'منابع انسانی' : row.executionUnit,
                    executionOwnerUserId: recipients[0]!,
                    status: 'NEW',
                    resolutionOutcome: null,
                  }
                : {
                    status:
                      input.status === 'APPROVED'
                        ? 'RESOLVED'
                        : input.status === 'REJECTED'
                          ? 'CANCELLED'
                          : 'WAITING_CUSTOMER',
                    resolutionOutcome: `WORKBENCH_HR:${input.status}`,
                  }),
              version: { increment: 1 },
              updatedByUserId: actor.userId,
            },
          });
          await tx.customerAffairsAuditEvent.create({
            data: {
              branchId: row.branchId,
              actorUserId: actor.userId,
              entityType: 'TICKET',
              entityId: id,
              action: 'RECIPIENT_REVIEW',
              version: row.version + 1,
              beforeSnapshot: json({
                status: row.status,
                executionUnit: row.executionUnit,
              }),
              afterSnapshot: json({
                decision: input.status,
                executionUnit:
                  input.status === 'APPROVED' && !mission && !manualRequest
                    ? 'منابع انسانی'
                    : row.executionUnit,
              }),
            },
          });
          await tx.customerAffairsTimeline.create({
            data: {
              ticketId: id,
              type: 'WORKBENCH_RECIPIENT_REVIEW',
              outcome: input.status,
              summary:
                input.status === 'NEEDS_REVISION'
                  ? input.reason?.trim() || ''
                  : input.status,
              actorUserId: actor.userId,
              documentVersionIds: [],
            },
          });
          await this.notifications.createWithinTransaction(tx, {
            recipientUserIds:
              input.status === 'APPROVED' && !mission && !manualRequest
                ? recipients
                : [row.createdByUserId],
            actorUserId: actor.userId,
            sourceModule: 'customer-affairs',
            eventType: 'ticket.updated',
            title: row.subject,
            message: row.subject,
            entityType: 'customer-affairs-ticket',
            entityId: id,
            href:
              input.status === 'APPROVED' && !mission && !manualRequest
                ? '/hr?section=requests'
                : '/workbench?tab=requests',
          });
          return {
            branchId: row.branchId,
            leave: undefined,
            senderId: row.createdByUserId,
          };
        }
        if (
          !actor.permissions.includes('hr.manage') ||
          !actor.permissions.includes('hr.approve')
        )
          throw new ForbiddenException('مجوز رسیدگی منابع انسانی لازم است.');
        if (row.createdByUserId === actor.userId)
          throw new ForbiddenException('رسیدگی به درخواست خود مجاز نیست.');
        const event = row.timeline.find(
          (item) => item.type === 'WORKBENCH_LEAVE',
        );
        const leave = event
          ? (JSON.parse(event.summary) as WorkbenchLeaveInputV1)
          : undefined;
        if (workbenchReviewStatus(row) === input.status)
          return {
            branchId: row.branchId,
            leave,
            senderId: row.createdByUserId,
          };
        if (
          row.version !== input.version ||
          ['RESOLVED', 'CANCELLED', 'CLOSED'].includes(row.status) ||
          ['APPROVED', 'REJECTED', 'EXPIRED'].includes(
            workbenchReviewStatus(row),
          )
        )
          throw conflict();
        if (!['APPROVED', 'REJECTED', 'NEEDS_REVISION'].includes(input.status))
          throw new BadRequestException();
        if (
          input.status === 'APPROVED' &&
          leave?.substituteUserId &&
          !row.timeline.some(
            (e) =>
              e.type === 'WORKBENCH_SUBSTITUTE' &&
              e.summary === leave.substituteUserId &&
              e.outcome === 'APPROVED',
          )
        ) {
          if (!(await this.iam?.isNimaNaderi(actor.userId)))
            throw new ConflictException(
              'ابتدا جانشین باید درخواست را تأیید کند.',
            );
          if (input.overrideSubstitute !== true)
            throw new ConflictException('SUBSTITUTE_CONFIRM_REQUIRED');
        }
        const expense =
          row.timeline.some((e) => e.type === 'WORKBENCH_POLICY') &&
          row.timeline.some((e) => e.type === 'MISSION_FINANCE_SUBMITTED');
        if (expense && input.status === 'REJECTED' && !input.reason?.trim())
          throw new BadRequestException('برای رد درخواست، دلیل را بنویسید.');
        const finance =
          input.status === 'APPROVED' && row.category === 'WORKBENCH_ADVANCE'
            ? await this.requestDirectory!.advanceFinanceRecipient(
                tx,
                actor,
                row.branchId,
              )
            : undefined;
        if (
          input.status === 'APPROVED' &&
          row.category === 'WORKBENCH_CORRECTION'
        ) {
          await this.hr!.approveWorkbenchCorrection(
            tx,
            row.branchId,
            row.createdByUserId,
            row.id,
            row.description,
            actor,
          );
        }
        if (input.status === 'APPROVED' && leave) {
          validateWorkbenchLeave(leave);
          await this.hr!.approveWorkbenchLeave(
            tx,
            row.id,
            row.branchId,
            row.createdByUserId,
            leave,
            actor,
          );
        }
        await tx.customerAffairsTicket.update({
          where: { id },
          data: {
            status:
              input.status === 'APPROVED'
                ? 'RESOLVED'
                : input.status === 'REJECTED'
                  ? 'CANCELLED'
                  : 'WAITING_CUSTOMER',
            resolutionOutcome: `WORKBENCH_HR:${input.status}`,
            ...(input.status === 'APPROVED' ? { resolvedAt: new Date() } : {}),
            version: { increment: 1 },
            updatedByUserId: actor.userId,
          },
        });
        await tx.customerAffairsTimeline.create({
          data: {
            ticketId: id,
            type: expense
              ? 'WORKBENCH_EXPENSE_DECISION'
              : 'WORKBENCH_HR_REVIEW',
            outcome: input.status,
            summary:
              expense || input.status === 'NEEDS_REVISION'
                ? input.reason?.trim() || ''
                : input.status,
            actorUserId: actor.userId,
            documentVersionIds: [],
          },
        });
        await tx.customerAffairsAuditEvent.create({
          data: {
            branchId: row.branchId,
            actorUserId: actor.userId,
            entityType: 'TICKET',
            entityId: id,
            action: 'HR_REVIEW',
            version: row.version + 1,
            beforeSnapshot: json({ status: row.status }),
            afterSnapshot: json({
              status: input.status,
              overrideSubstitute: input.overrideSubstitute === true,
            }),
          },
        });

        if (finance) {
          await tx.customerAffairsTimeline.create({
            data: {
              ticketId: id,
              type: 'WORKBENCH_ADVANCE_FINANCE',
              summary: finance.recipient.id,
              actorUserId: actor.userId,
              outcome: 'FORWARDED',
              documentVersionIds: [],
              deliveryKey: 'advance-finance:' + id,
            },
          });
          await this.notifications.createWithinTransaction(tx, {
            recipientUserIds: [finance.recipient.id],
            actorUserId: actor.userId,
            sourceModule: 'customer-affairs',
            eventType: 'ticket.updated',
            title: 'مساعده تأییدشده برای اقدام مالی',
            message:
              'درخواست مساعده پس از تأیید نهایی برای رسیدگی مالی به شما ارجاع شد.',
            entityType: 'customer-affairs-ticket',
            entityId: id,
            href: '/workbench?tab=requests&request=' + id,
          });
        }
        await this.notifications.createWithinTransaction(tx, {
          recipientUserIds: [row.createdByUserId],
          actorUserId: actor.userId,
          sourceModule: 'customer-affairs',
          eventType: 'ticket.updated',
          title: 'نتیجه رسیدگی درخواست',
          message: row.subject,
          entityType: 'customer-affairs-ticket',
          entityId: id,
          href: `/workbench?tab=requests&request=${id}`,
        });
        return { branchId: row.branchId, leave, senderId: row.createdByUserId };
      },
      { timeout: 60000 },
    );
    if (input.status === 'APPROVED' && result.leave)
      await this.hr!.reconcileWorkbenchLeave(
        result.branchId,
        result.leave,
        actor,
        result.senderId,
      );
    return { data: { id, status: input.status } };
  }
  async reviewLeaveSubstitute(
    id: string,
    input: {
      version: number;
      status: string;
      overrideSubstitute?: boolean;
      reason?: string;
    },
    actor: AuthenticatedActor,
  ) {
    if (!['APPROVED', 'REJECTED'].includes(input.status))
      throw new BadRequestException();
    await this.repository.transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customer_affairs_tickets WHERE id=${id}::uuid FOR UPDATE`;
      const row = await tx.customerAffairsTicket.findFirst({
        where: {
          id,
          branchId: { in: actor.branchIds },
          category: { startsWith: 'WORKBENCH_' },
        },
        include: { timeline: true },
      });
      const invite = row?.timeline.find(
        (e) => e.type === 'WORKBENCH_SUBSTITUTE' && e.summary === actor.userId,
      );
      if (!row || !invite || row.createdByUserId === actor.userId)
        throw new NotFoundException();
      if (invite.outcome === input.status) return;
      if (
        row.version !== input.version ||
        invite.outcome !== 'PENDING' ||
        ['RESOLVED', 'CANCELLED', 'CLOSED'].includes(row.status) ||
        ['APPROVED', 'REJECTED', 'EXPIRED'].includes(workbenchReviewStatus(row))
      )
        throw conflict();
      await tx.customerAffairsTimeline.update({
        where: { id: invite.id },
        data: { outcome: input.status },
      });
      await tx.customerAffairsTimeline.create({
        data: {
          ticketId: id,
          type: 'WORKBENCH_SUBSTITUTE_REVIEW',
          summary: input.status,
          outcome: input.status,
          actorUserId: actor.userId,
          documentVersionIds: [],
        },
      });
      await tx.customerAffairsTicket.update({
        where: { id },
        data: {
          version: { increment: 1 },
          updatedByUserId: actor.userId,
          ...(input.status === 'REJECTED'
            ? {
                status: 'CANCELLED' as const,
                resolutionOutcome: 'WORKBENCH_HR:REJECTED',
                resolvedAt: new Date(),
              }
            : {}),
        },
      });
      await this.notifications.createWithinTransaction(tx, {
        recipientUserIds: [
          row.createdByUserId,
          ...(row.executionOwnerUserId ? [row.executionOwnerUserId] : []),
        ],
        actorUserId: actor.userId,
        sourceModule: 'customer-affairs',
        eventType: 'ticket.updated',
        title: 'پاسخ جانشین مرخصی',
        message: row.subject,
        entityType: 'customer-affairs-ticket',
        entityId: id,
        href: `/workbench?tab=requests&request=${id}`,
      });
    });
    return { data: { id, status: input.status } };
  }
  async hrLeaveEvidence(
    id: string,
    documentId: string,
    actor: AuthenticatedActor,
  ) {
    if (!actor.permissions.includes('hr.manage'))
      throw new ForbiddenException();
    const row = (await this.hrWorkbenchRequests(actor)).data.find(
      (r) => r.id === id,
    );
    if (!row?.leave?.attachmentIds?.includes(documentId))
      throw new NotFoundException();
    return this.documents.downloadLeaveEvidence(
      documentId,
      row.branchId,
      actor,
    );
  }
  async removeHrWorkbenchRequest(id: string, actor: AuthenticatedActor) {
    if (!actor.permissions.includes('hr.manage'))
      throw new ForbiddenException();
    const rows = await this.hrWorkbenchRequests(actor);
    const row = rows.data.find((item) => item.id === id);
    if (!row) throw new NotFoundException();
    if (row.policy && ['NEW', 'IN_PROGRESS'].includes(row.status))
      throw new ConflictException(
        'درخواست در حال بررسی است. ابتدا درخواست را لغو یا تعیین تکلیف کنید.',
      );
    return this.repository.removeHrWorkbenchRequest(id, actor.userId);
  }

  private workbenchUnitTerms(unit: string | null | undefined): string[] {
    const normalized = unit?.trim() ?? '';
    const terms: Readonly<Record<string, string[]>> = {
      مالی: ['مالی', 'حسابداری', 'خزانه'],
      رزرواسیون: ['رزرواسیون', 'رزرو'],
      فروش: ['فروش'],
      ویزا: ['ویزا'],
      'منابع انسانی': ['منابع انسانی', 'سرمایه انسانی', 'اداری'],
      مدیریت: ['مدیریت', 'مدیر'],
    };
    return terms[normalized] ?? (normalized ? [normalized] : []);
  }
}
