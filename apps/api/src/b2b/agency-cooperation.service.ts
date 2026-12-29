import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AgencyCooperation,
  AgencyDirectoryPage,
  AgencyGrade,
  AgencyRule,
  AuthenticatedActor,
} from '@nora/contracts';
import { agencyGrades } from '@nora/contracts';
import type { Prisma } from '@nora/database';
import * as Joi from 'joi';
import { DatabaseService } from '../database/database.service';
import { LegalEntitiesService } from '../legal-entities/legal-entities.service';
import { MasterOrganizationDirectory } from '../master-data/master-organization-directory';
import { agencyRuleView } from './agency-commission.public';
import {
  agencyConflict,
  agencyStaffScope,
  agencyVersion,
  assertAgencyVersion,
  auditAgency,
  rials,
  uuid,
  validateAgency,
} from './agency-operations';

const companySelect = {
  where: { enabled: true },
  select: { companyId: true },
} as const;
const overview = {
  companies: companySelect,
  _count: { select: { signs: true } },
} as const;
type Overview = Prisma.B2bCooperationGetPayload<{ include: typeof overview }>;
function view(
  organizationId: string,
  row?: Overview | null,
): AgencyCooperation {
  return {
    organizationId,
    grade: (row?.grade ?? 'NORMAL') as AgencyGrade,
    companyIds: row?.companies.map((c) => c.companyId) ?? [],
    usernameBase: row?.usernameBase ?? null,
    version: row?.version ?? 0,
    accountCount: row?._count.signs ?? 0,
  };
}

const isoDate = Joi.string()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .allow(null)
  .required();
function dateValue(value: string | null) {
  if (value === null) return null;
  const day = new Date(value + 'T00:00:00.000Z');
  if (
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== value
  )
    throw new BadRequestException('تاریخ معتبر نیست.');
  return day;
}
export function normalizeRule(input: Omit<AgencyRule, 'id'>) {
  validateAgency(input, {
    grade: Joi.string().valid('SILVER', 'GOLD', 'CUSTOM').required(),
    organizationId: uuid.allow(null).required(),
    enabled: Joi.boolean().required(),
    version: agencyVersion.required(),
    adult: rials.required(),
    childWithBed: rials.required(),
    childNoBed: rials.required(),
    infant: rials.required(),
    destinationId: uuid.allow(null).required(),
    tourId: uuid.allow(null).required(),
    validFrom: isoDate,
    validTo: isoDate,
    departureFrom: isoDate,
    departureTo: isoDate,
  });
  if (
    (input.grade === 'CUSTOM') !== Boolean(input.organizationId) ||
    (input.validFrom && input.validTo && input.validTo < input.validFrom) ||
    (input.departureFrom &&
      input.departureTo &&
      input.departureTo < input.departureFrom)
  )
    throw new BadRequestException('دامنه گرید یا بازه زمانی معتبر نیست.');
  return {
    grade: input.grade,
    organizationId: input.organizationId,
    enabled: input.enabled,
    adult: input.adult,
    childWithBed: input.childWithBed,
    childNoBed: input.childNoBed,
    infant: input.infant,
    destinationId: input.destinationId,
    tourId: input.tourId,
    validFrom: dateValue(input.validFrom),
    validTo: dateValue(input.validTo),
    departureFrom: dateValue(input.departureFrom),
    departureTo: dateValue(input.departureTo),
  };
}

@Injectable()
export class AgencyCooperationService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(MasterOrganizationDirectory)
    private readonly organizations: MasterOrganizationDirectory,
    @Inject(LegalEntitiesService)
    private readonly entities: LegalEntitiesService,
  ) {}
  async active(id: string) {
    const org = await this.organizations.agencyReference(id);
    if (!org?.isActive) throw new NotFoundException('آژانس فعال یافت نشد.');
    return org;
  }
  async directory(
    ids: string[],
    branch: string,
    actor: AuthenticatedActor,
  ): Promise<AgencyDirectoryPage> {
    agencyStaffScope(actor, branch);
    validateAgency(
      { ids },
      { ids: Joi.array().items(uuid).max(100).unique().required() },
    );
    const [existing, companies, pending] = await Promise.all([
      this.db.client.b2bCooperation.findMany({
        where: { organizationId: { in: ids } },
        include: overview,
      }),
      this.entities.selectable(actor),
      this.db.client.b2bAgencyRequest.count({
        where: { status: 'PENDING', branchId: { in: actor.branchIds } },
      }),
    ]);
    return {
      agencies: ids.map((id) =>
        view(
          id,
          existing.find((r) => r.organizationId === id),
        ),
      ),
      companies: companies.data.map(({ id, code, persianName }) => ({
        id,
        code,
        persianName,
      })),
      pending,
    };
  }
  async save(
    organizationId: string,
    input: Omit<AgencyCooperation, 'organizationId' | 'accountCount'>,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch, true);
    validateAgency(
      input,
      {
        grade: Joi.string()
          .valid(...agencyGrades)
          .required(),
        companyIds: Joi.array().items(uuid).unique().required(),
        usernameBase: Joi.string()
          .pattern(/^[a-z][a-z0-9._-]{0,38}[a-z_-]$/)
          .allow(null)
          .required(),
        version: agencyVersion.required(),
      },
      'گرید، شرکت‌ها و نام پایه را بررسی کنید. نام پایه باید با حرف لاتین شروع شود و به عدد ختم نشود.',
    );
    await this.active(organizationId);
    const companies = await this.entities.selectable(actor);
    if (input.companyIds.some((id) => !companies.data.some((c) => c.id === id)))
      throw new BadRequestException('شرکت غیرفعال یا ناشناخته است.');
    return this.db.client
      .$transaction(async (tx) => {
        const before = await tx.b2bCooperation.findUnique({
          where: { organizationId },
          include: overview,
        });
        assertAgencyVersion((before?.version ?? 0) === input.version);
        if (before?.nextNumber && before.usernameBase !== input.usernameBase)
          throw new BadRequestException(
            'بعد از صدور اولین ساین، نام پایه ثابت می‌ماند.',
          );
        const data = { grade: input.grade, usernameBase: input.usernameBase };
        if (before)
          assertAgencyVersion(
            (
              await tx.b2bCooperation.updateMany({
                where: { organizationId, version: input.version },
                data: { ...data, version: { increment: 1 } },
              })
            ).count === 1,
          );
        else
          await tx.b2bCooperation.create({ data: { organizationId, ...data } });
        const removed = await tx.b2bCompanyAccess.updateMany({
          where: {
            organizationId,
            enabled: true,
            companyId: { notIn: input.companyIds },
          },
          data: { enabled: false },
        });
        if (removed.count)
          await tx.b2bAgencySession.deleteMany({
            where: { sign: { organizationId } },
          });
        for (const companyId of input.companyIds)
          await tx.b2bCompanyAccess.upsert({
            where: { organizationId_companyId: { organizationId, companyId } },
            update: { enabled: true },
            create: { organizationId, companyId },
          });
        const after = view(
          organizationId,
          await tx.b2bCooperation.findUniqueOrThrow({
            where: { organizationId },
            include: overview,
          }),
        );
        await auditAgency(
          tx,
          actor,
          branch,
          'cooperation.updated',
          organizationId,
          after,
          view(organizationId, before),
        );
        return after;
      })
      .catch(agencyConflict);
  }
  async rules(
    organizationId: string | undefined,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch);
    if (organizationId)
      validateAgency({ organizationId }, { organizationId: uuid.required() });
    return (
      await this.db.client.b2bCommissionRule.findMany({
        where: { organizationId: organizationId || null },
        orderBy: [{ enabled: 'desc' }, { updatedAt: 'desc' }],
      })
    ).map(agencyRuleView);
  }
  async saveRule(
    id: string | undefined,
    input: Omit<AgencyRule, 'id'>,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch, true);
    const data = normalizeRule(input);
    if (data.organizationId) await this.active(data.organizationId);
    return this.db.client
      .$transaction(async (tx) => {
        const before = id
          ? await tx.b2bCommissionRule.findUnique({ where: { id } })
          : null;
        assertAgencyVersion(
          id
            ? before?.version === input.version &&
                before.grade === data.grade &&
                before.organizationId === data.organizationId
            : input.version === 0,
        );
        if (id)
          assertAgencyVersion(
            (
              await tx.b2bCommissionRule.updateMany({
                where: { id, version: input.version },
                data: { ...data, version: { increment: 1 } },
              })
            ).count === 1,
          );
        const after = agencyRuleView(
          id
            ? await tx.b2bCommissionRule.findUniqueOrThrow({ where: { id } })
            : await tx.b2bCommissionRule.create({ data }),
        );
        await auditAgency(
          tx,
          actor,
          branch,
          'commission.configured',
          after.id,
          after,
          before ? agencyRuleView(before) : null,
        );
        return after;
      })
      .catch(agencyConflict);
  }
}
