import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { Prisma } from '@nora/database';
import * as Joi from 'joi';
import { DatabaseService } from '../database/database.service';
import { isDeliverySite } from '../site-commerce/commerce-sites';
import {
  siteBinding,
  siteContractIssuer,
} from '../site-commerce/site-commerce.policy';
import {
  agencyStaffScope,
  assertAgencyVersion,
  auditAgency,
  mobile,
  shortName,
  uuid,
  validateAgency,
} from './agency-operations';
import { AgencySignService, type AgencyPrincipal } from './agency-sign.service';

export interface AgencyRequestInput {
  fullName: string;
  mobile: string;
  agencyName?: string;
  requestedRole?: 'SALES' | 'FINANCE';
  note: string;
}
export interface ResolveAgencyRequest {
  decision: 'APPROVED' | 'REJECTED';
  organizationId?: string;
}
@Injectable()
export class AgencyRequestsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AgencySignService) private readonly signs: AgencySignService,
  ) {}
  async open(
    site: string,
    input: AgencyRequestInput,
    actor: AuthenticatedActor,
    manager?: AgencyPrincipal,
  ) {
    const { branchId } = siteBinding(site, actor);
    if (
      !isDeliverySite(site) ||
      (manager && (manager.role !== 'MANAGER' || manager.site !== site))
    )
      throw new ForbiddenException();
    validateAgency(
      input,
      {
        fullName: shortName.required(),
        mobile: mobile.required(),
        agencyName: manager ? Joi.forbidden() : shortName.max(160).required(),
        requestedRole: manager
          ? Joi.string().valid('SALES', 'FINANCE').required()
          : Joi.forbidden(),
        note: Joi.string().trim().allow('').max(700).required(),
      },
      'مشخصات درخواست و شماره موبایل را بررسی کنید.',
    );
    try {
      await this.db.client.b2bAgencyRequest.create({
        data: {
          kind: manager ? 'STAFF' : 'JOIN',
          site,
          branchId,
          fullName: input.fullName,
          mobile: input.mobile,
          agencyName: manager?.agencyName ?? input.agencyName!,
          organizationId: manager?.organizationId ?? null,
          requesterId: manager?.signId ?? null,
          requestedRole: manager ? input.requestedRole! : 'MANAGER',
          note: input.note,
        },
      });
    } catch (error) {
      if (!(
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ))
        throw error;
    }
    return { received: true };
  }
  async list(branch: string, actor: AuthenticatedActor, status = 'PENDING') {
    agencyStaffScope(actor, branch, true);
    if (!['APPROVED', 'PENDING', 'REJECTED'].includes(status))
      throw new BadRequestException();
    return this.db.client.b2bAgencyRequest.findMany({
      where: { branchId: { in: actor.branchIds }, status },
      orderBy: { createdAt: status === 'PENDING' ? 'asc' : 'desc' },
      take: 200,
    });
  }
  async resolve(
    id: string,
    input: ResolveAgencyRequest,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch, true);
    validateAgency(input, {
      decision: Joi.string().valid('APPROVED', 'REJECTED').required(),
      organizationId: uuid,
    });
    return this.db.client.$transaction(async (tx) => {
      const row = await tx.b2bAgencyRequest.findFirst({
        where: { id, branchId: { in: actor.branchIds }, status: 'PENDING' },
      });
      if (!row)
        throw new NotFoundException('درخواست در انتظار بررسی پیدا نشد.');
      const organizationId = row.organizationId ?? input.organizationId;
      if (
        row.organizationId &&
        input.organizationId &&
        row.organizationId !== input.organizationId
      )
        throw new ForbiddenException();
      const approved = input.decision === 'APPROVED';
      if (approved && !organizationId)
        throw new BadRequestException(
          'پس از بررسی مدارک، پرونده آژانس را انتخاب کنید.',
        );
      assertAgencyVersion(
        (
          await tx.b2bAgencyRequest.updateMany({
            where: { id, status: 'PENDING' },
            data: {
              status: input.decision,
              resolvedAt: new Date(),
              ...(approved ? { organizationId: organizationId! } : {}),
            },
          })
        ).count === 1,
      );
      await auditAgency(
        tx,
        actor,
        row.branchId,
        'request.' + input.decision.toLowerCase(),
        id,
        { organizationId, site: row.site, kind: row.kind },
      );
      if (!approved) return { resolved: true };
      const allowed = await tx.b2bCompanyAccess.findFirst({
        where: {
          organizationId: organizationId!,
          enabled: true,
          company: { code: siteContractIssuer(row.site), isActive: true },
        },
      });
      if (!allowed)
        throw new BadRequestException(
          'ابتدا دسترسی شرکت درخواست‌دهنده را در پرونده آژانس فعال کنید.',
        );
      if (
        row.kind === 'STAFF' &&
        !(await tx.b2bAgencySign.findFirst({
          where: {
            id: row.requesterId!,
            active: true,
            role: 'MANAGER',
            organizationId: organizationId!,
          },
        }))
      )
        throw new ForbiddenException();
      const existing = await tx.b2bAgencySign.findUnique({
        where: { mobile: row.mobile },
      });
      if (existing) {
        if (
          existing.organizationId !== organizationId ||
          existing.role !== row.requestedRole ||
          !existing.active
        )
          throw new BadRequestException(
            'این موبایل قبلاً برای ساین دیگری ثبت شده است.',
          );
        return { resolved: true, existing: existing.username };
      }
      return this.signs.issue(
        tx,
        organizationId!,
        {
          fullName: row.fullName,
          mobile: row.mobile,
          role: row.requestedRole as 'MANAGER' | 'SALES' | 'FINANCE',
        },
        row.branchId,
        actor,
      );
    });
  }
}
