import { randomBytes, createHash } from 'node:crypto';
import { hash, verify } from 'argon2';
import {
  Injectable,
  Inject,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  agencySignRoles,
  type AuthenticatedActor,
  type AgencySign,
  type AgencySignRole,
} from '@nora/contracts';
import type { Prisma } from '@nora/database';
import * as Joi from 'joi';
import { DatabaseService } from '../database/database.service';
import { passwordPolicyErrors } from '../iam/password-policy';
import {
  commerceSites,
  deliverySites,
  isDeliverySite,
} from '../site-commerce/commerce-sites';
import {
  siteBinding,
  siteContractIssuer,
} from '../site-commerce/site-commerce.policy';
import { AgencyCooperationService } from './agency-cooperation.service';
import {
  agencyConflict,
  agencyStaffScope,
  agencyVersion,
  asMobile,
  assertAgencyVersion,
  auditAgency,
  mobile,
  shortName,
  validateAgency,
  type AgencyTx,
} from './agency-operations';

export type SignInput = {
  fullName: string;
  mobile: string;
  role: AgencySignRole;
};
export type SignChange = {
  version: number;
  action: 'ACTIVATE' | 'PASSWORD' | 'DISABLE' | 'ENABLE';
  password?: string;
};
type Sign = Prisma.B2bAgencySignGetPayload<Record<string, never>>;
const randomToken = () => randomBytes(32).toString('base64url');
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const validToken = (token: unknown): token is string =>
  typeof token === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(token);
const activation = () => ({
  token: randomToken(),
  until: new Date(Date.now() + 15 * 60 * 1000),
});
const authError = () =>
  new UnauthorizedException(
    'مشخصات ورود معتبر نیست یا دسترسی این شرکت فعال نشده است.',
  );
async function strongHash(value: string | undefined) {
  if (
    typeof value !== 'string' ||
    value.length > 200 ||
    passwordPolicyErrors(value).length
  )
    throw new BadRequestException(
      'رمز باید ۱۰ تا ۲۰۰ نویسه و شامل حرف کوچک و بزرگ لاتین، عدد و نشانه باشد.',
    );
  return hash(value, {
    type: 2,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}
export function signView(row: Sign): AgencySign {
  return {
    id: row.id,
    username: row.username,
    mobile: row.mobile,
    fullName: row.fullName,
    role: row.role as AgencySignRole,
    active: row.active,
    activated: !!row.passwordHash,
    version: row.version,
  };
}
function signedSite(site: string, actor: AuthenticatedActor) {
  if (!isDeliverySite(site)) throw new ForbiddenException();
  const binding = siteBinding(site, actor);
  return { branchId: binding.branchId, issuer: siteContractIssuer(site) };
}
function available(site: string, actor: AuthenticatedActor) {
  const { issuer } = signedSite(site, actor);
  return {
    active: true,
    cooperation: {
      organization: {
        isActive: true,
        roles: { some: { roleCode: 'AGENCY' as const } },
      },
      companies: {
        some: { enabled: true, company: { code: issuer, isActive: true } },
      },
    },
  };
}
async function activationView(
  tx: AgencyTx,
  row: Sign,
  init: ReturnType<typeof activation>,
) {
  const allowed = await tx.b2bCompanyAccess.findMany({
    where: {
      organizationId: row.organizationId,
      enabled: true,
      company: { isActive: true },
    },
    select: { company: { select: { code: true } } },
  });
  const sites = deliverySites.filter((site) =>
    allowed.some((a) => a.company.code === siteContractIssuer(site)),
  );
  if (!sites.length)
    throw new BadRequestException(
      'ابتدا دسترسی حداقل یک شرکت دارای سایت را فعال کنید.',
    );
  return {
    sign: signView(row),
    expiresAt: init.until.toISOString(),
    links: sites.map((site) => ({
      site,
      url: commerceSites[site].origin + '/agency-sales#activate=' + init.token,
    })),
  };
}

@Injectable()
export class AgencySignService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AgencyCooperationService)
    private readonly cooperation: AgencyCooperationService,
  ) {}
  async list(
    organizationId: string,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch, true);
    const rows = await this.db.client.b2bAgencySign.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(signView);
  }
  async issue(
    tx: AgencyTx,
    organizationId: string,
    input: SignInput,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch, true);
    validateAgency(
      input,
      {
        fullName: shortName.required(),
        mobile: mobile.required(),
        role: Joi.string()
          .valid(...agencySignRoles)
          .required(),
      },
      'نام، نقش یا شماره موبایل معتبر نیست.',
    );
    const ready = await tx.b2bCooperation.updateMany({
      where: {
        organizationId,
        usernameBase: { not: null },
        organization: {
          isActive: true,
          roles: { some: { roleCode: 'AGENCY' } },
        },
      },
      data: { nextNumber: { increment: 1 }, version: { increment: 1 } },
    });
    if (!ready.count)
      throw new BadRequestException(
        'پیش از صدور ساین، نام پایه و شرکت‌های آژانس را ذخیره کنید.',
      );
    const { usernameBase, nextNumber } =
      await tx.b2bCooperation.findUniqueOrThrow({ where: { organizationId } });
    if (nextNumber === 1 && input.role !== 'MANAGER')
      throw new BadRequestException('اولین ساین برای مدیر آژانس است.');
    const init = activation();
    const row = await tx.b2bAgencySign.create({
      data: {
        organizationId,
        ...input,
        username: String(usernameBase) + (nextNumber - 1),
        activationDigest: digest(init.token),
        activationUntil: init.until,
      },
    });
    await auditAgency(tx, actor, branch, 'sign.created', row.id, {
      organizationId,
      username: row.username,
      role: row.role,
    });
    return activationView(tx, row, init);
  }
  async create(
    organizationId: string,
    input: SignInput,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch, true);
    await this.cooperation.active(organizationId);
    return this.db.client
      .$transaction((tx) =>
        this.issue(tx, organizationId, input, branch, actor),
      )
      .catch(agencyConflict);
  }
  async change(
    organizationId: string,
    id: string,
    input: SignChange,
    branch: string,
    actor: AuthenticatedActor,
  ) {
    agencyStaffScope(actor, branch, true);
    validateAgency(input, {
      version: agencyVersion.min(1).required(),
      action: Joi.string()
        .valid('ACTIVATE', 'PASSWORD', 'DISABLE', 'ENABLE')
        .required(),
      password: Joi.when('action', {
        is: 'PASSWORD',
        then: Joi.string().max(200).required(),
        otherwise: Joi.forbidden(),
      }),
    });
    if (input.action !== 'DISABLE')
      await this.cooperation.active(organizationId);
    const init = input.action === 'ACTIVATE' ? activation() : null;
    const passwordHash =
      input.action === 'PASSWORD' ? await strongHash(input.password) : null;
    return this.db.client.$transaction(async (tx) => {
      const changes = await tx.b2bAgencySign.updateMany({
        where: { organizationId, id, version: input.version },
        data: {
          activationDigest: init ? digest(init.token) : null,
          activationUntil: init?.until ?? null,
          failedAttempts: 0,
          lockedUntil: null,
          version: { increment: 1 },
          ...(input.action === 'ENABLE' || input.action === 'DISABLE'
            ? { active: input.action === 'ENABLE' }
            : { passwordHash }),
        },
      });
      assertAgencyVersion(changes.count === 1);
      await tx.b2bAgencySession.deleteMany({ where: { signId: id } });
      const row = await tx.b2bAgencySign.findUniqueOrThrow({ where: { id } });
      await auditAgency(
        tx,
        actor,
        branch,
        'sign.' + input.action.toLowerCase(),
        id,
        { organizationId, username: row.username },
      );
      return init
        ? activationView(tx, row, init)
        : { sign: signView(row), links: [] };
    });
  }
  async activate(
    site: string,
    input: { token: string; password: string },
    actor: AuthenticatedActor,
  ) {
    const where = available(site, actor);
    if (!validToken(input?.token)) throw authError();
    const activationDigest = digest(input.token);
    if (
      !(await this.db.client.b2bAgencySign.findFirst({
        where: {
          ...where,
          activationDigest,
          activationUntil: { gt: new Date() },
        },
        select: { id: true },
      }))
    )
      throw new BadRequestException(
        'لینک فعال‌سازی معتبر نیست یا منقضی شده است.',
      );
    const passwordHash = await strongHash(input.password);
    const result = await this.db.client.b2bAgencySign.updateMany({
      where: {
        ...where,
        activationDigest,
        activationUntil: { gt: new Date() },
      },
      data: {
        passwordHash,
        activationDigest: null,
        activationUntil: null,
        failedAttempts: 0,
        lockedUntil: null,
        version: { increment: 1 },
      },
    });
    if (!result.count)
      throw new ConflictException('لینک منقضی یا استفاده شده است.');
    return { activated: true };
  }
  async login(
    site: string,
    input: { identity: string; password: string },
    actor: AuthenticatedActor,
  ) {
    const where = available(site, actor);
    validateAgency(input, {
      identity: Joi.string().max(80).required(),
      password: Joi.string().max(200).required(),
    });
    const login = input.identity.trim().toLowerCase();
    const row = await this.db.client.b2bAgencySign.findFirst({
      where: {
        ...where,
        OR: [{ username: login }, { mobile: asMobile(login) }],
      },
    });
    if (!row?.passwordHash || (row.lockedUntil && row.lockedUntil > new Date()))
      throw authError();
    if (!(await verify(row.passwordHash, input.password).catch(() => false))) {
      await this.db.client.$transaction(async (tx) => {
        const failed = await tx.b2bAgencySign.updateMany({
          where: { id: row.id, version: row.version },
          data: { failedAttempts: { increment: 1 } },
        });
        if (failed.count)
          await tx.b2bAgencySign.updateMany({
            where: {
              id: row.id,
              version: row.version,
              failedAttempts: { gte: 5 },
            },
            data: {
              lockedUntil: new Date(Date.now() + 15 * 60 * 1000),
              failedAttempts: 0,
            },
          });
      });
      throw authError();
    }
    const token = randomToken(),
      expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
    await this.db.client.$transaction(async (tx) => {
      const check = await tx.b2bAgencySign.updateMany({
        where: {
          ...where,
          id: row.id,
          version: row.version,
          OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
        },
        data: { failedAttempts: 0, lockedUntil: null },
      });
      if (!check.count) throw authError();
      await tx.b2bAgencySession.deleteMany({
        where: { signId: row.id, expiresAt: { lte: new Date() } },
      });
      await tx.b2bAgencySession.create({
        data: { signId: row.id, site, digest: digest(token), expiresAt },
      });
    });
    return { token, expiresAt: expiresAt.toISOString() };
  }
  async current(site: string, token: string, actor: AuthenticatedActor) {
    const { branchId, issuer } = signedSite(site, actor);
    if (!validToken(token)) throw authError();
    const session = await this.db.client.b2bAgencySession.findFirst({
      where: {
        site,
        digest: digest(token),
        expiresAt: { gt: new Date() },
        sign: available(site, actor),
      },
      select: {
        sign: {
          select: {
            id: true,
            fullName: true,
            role: true,
            username: true,
            organizationId: true,
            mobile: true,
            cooperation: {
              select: {
                organization: {
                  select: { displayName: true, legalName: true },
                },
                companies: {
                  where: {
                    enabled: true,
                    company: { code: issuer, isActive: true },
                  },
                  select: { companyId: true },
                },
              },
            },
          },
        },
      },
    });
    const sign = session?.sign,
      companyId = sign?.cooperation.companies[0]?.companyId;
    if (!sign || !companyId) throw authError();
    return {
      signId: sign.id,
      organizationId: sign.organizationId,
      companyId,
      branchId,
      site,
      role: sign.role,
      agencyName:
        sign.cooperation.organization.displayName ||
        sign.cooperation.organization.legalName,
      fullName: sign.fullName,
      mobile: sign.mobile,
      username: sign.username,
    };
  }
  async logout(site: string, token: string, actor: AuthenticatedActor) {
    signedSite(site, actor);
    if (validToken(token))
      await this.db.client.b2bAgencySession.deleteMany({
        where: { site, digest: digest(token) },
      });
    return { ok: true };
  }
}
export type AgencyPrincipal = Awaited<ReturnType<AgencySignService['current']>>;
