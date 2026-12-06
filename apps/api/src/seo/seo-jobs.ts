import { isDeepStrictEqual } from 'node:util';
import { authoredDraft, privateEditorialRevision } from './seo-authored';
import { workflow } from './seo-providers';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { DatabaseService } from '../database/database.service';
import { deliverySites } from '../site-commerce/commerce-sites';
import { catalogDeliveryReceipt } from '../site-commerce/catalog-delivery-receipt';
import {
  authorize,
  capabilities,
  config,
  permission,
  publicUrl,
  type Action,
  type CommerceSite,
  type Item,
  type Job,
} from './seo-domain';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(value: unknown) {
  if (typeof value !== 'string' || !uuidPattern.test(value))
    throw new BadRequestException('شناسهٔ کار نامعتبر است.');
  return value;
}
export interface Command {
  action: Action;
  requestId: string;
  article?: unknown;
  message?: string;
  sourceJobId?: string;
  expectedVersion?: string;
  url?: string;
  fromUrl?: string;
  toUrl?: string;
  kind?: string;
  resourceId?: string;
}
@Injectable()
export class SeoJobs {
  constructor(@Inject(DatabaseService) readonly database: DatabaseService) {}
  onModuleInit() {
    const raw = process.env.SEO_SITES_JSON;
    if (!raw) return;
    const log = new Logger(SeoJobs.name);
    try {
      for (const [site, settings] of Object.entries(JSON.parse(raw))) {
        if (!(settings as { enabled?: boolean } | null)?.enabled) continue;
        try {
          config(site);
        } catch {
          log.error(
            'SEO site has invalid configuration or branch binding: ' + site,
          );
          continue;
        }
        const key = 'SEO_' + site.toUpperCase().replace(/-/g, '_') + '_TOKEN';
        if ((process.env[key]?.length ?? 0) < 32)
          log.error('SEO adapter credential missing for ' + site);
      }
    } catch {
      log.error(
        'SEO_SITES_JSON is invalid. The SEO integration is unavailable.',
      );
    }
  }
  get db() {
    return this.database.client;
  }
  async sites(actor: AuthenticatedActor) {
    const sites = [];
    for (const site of deliverySites) {
      try {
        authorize(actor, site, 'read');
      } catch {
        continue;
      }
      const cfg = config(site);
      const receipt = await catalogDeliveryReceipt(this.db, site);
      const bound = receipt?.branchId === cfg.branchId ? receipt : null;
      const prefix = 'SEO_' + site.toUpperCase().replace(/-/g, '_');
      const google = Boolean(
        process.env[prefix + '_GOOGLE_SERVICE_ACCOUNT_JSON'] ||
        process.env.SEO_GOOGLE_SERVICE_ACCOUNT_JSON,
      );
      sites.push({
        site,
        name: {
          'jahan-bastan': 'جهان باستان',
          nss: 'نیایش سیر سحر',
          ghestiroo: 'قسطی‌رو',
        }[site],
        capabilities: capabilities.filter((c) =>
          actor.permissions.includes(
            ('seo.' + c) as (typeof actor.permissions)[number],
          ),
        ),
        paused: await this.paused(site),
        providerWorkflows: cfg.providerWorkflows === true,
        readiness: {
          adapterConfigured:
            (process.env[prefix + '_TOKEN']?.length ?? 0) >= 32,
          modelConfigured:
            ((cfg.writer === 'seo-machine'
              ? process.env.SEO_TOOLS_TOKEN
              : process.env.SEO_MODEL_TOKEN
            )?.length ?? 0) >= 32,
          searchConfigured:
            google &&
            [
              'sc-domain:' + new URL(cfg.origin).hostname,
              cfg.origin + '/',
            ].includes(cfg.searchConsoleProperty),
          analyticsConfigured:
            google && /^\d+$/.test(String(cfg.ga4PropertyId ?? '')),
          catalogCurrent: Boolean(
            bound &&
            bound.deliveredAt &&
            bound.deliveredRevision === bound.revision &&
            bound.deliveredRevision > 0n,
          ),
          deliveredRevision: bound?.deliveredRevision?.toString() ?? null,
          deliveredAt: bound?.deliveredAt?.toISOString() ?? null,
        },
      });
    }
    return { sites };
  }
  async paused(site: CommerceSite) {
    const cfg = config(site);
    const c = await this.db.seoControl.findUnique({ where: { site } });
    return (
      cfg.allowWrites !== true ||
      Boolean(c && c.branch_id === cfg.branchId && c.paused)
    );
  }
  async settings(
    actor: AuthenticatedActor,
    site: CommerceSite,
    paused: unknown,
  ) {
    const cfg = authorize(actor, site, 'manage');
    if (typeof paused !== 'boolean') throw new BadRequestException();
    if (!paused && cfg.allowWrites !== true)
      throw new ForbiddenException('نوشتن در پیکربندی این سایت فعال نیست.');
    return this.db.seoControl.upsert({
      where: { site },
      create: { site, branch_id: cfg.branchId, paused },
      update: { branch_id: cfg.branchId, paused },
    });
  }
  async history(actor: AuthenticatedActor, site: CommerceSite) {
    const cfg = authorize(actor, site, 'read');
    const jobs = await this.db.seoJob.findMany({
      where: { site, branch_id: cfg.branchId },
      orderBy: { created_at: 'desc' },
      take: 100,
      select: {
        id: true,
        action: true,
        message: true,
        state: true,
        result: true,
        error: true,
        created_at: true,
        updated_at: true,
      },
    });
    if (cfg.providerWorkflows !== true || !jobs.length) return { jobs };
    const checks = await this.db.seoJob.findMany({
      where: {
        site,
        branch_id: cfg.branchId,
        request_key: { in: jobs.map((j) => 'qa:' + j.id) },
      },
      select: {
        id: true,
        request_key: true,
        state: true,
        result: true,
        error: true,
      },
    });
    const byParent = new Map(checks.map((c) => [c.request_key.slice(3), c]));
    return { jobs: jobs.map((j) => ({ ...j, qa: byParent.get(j.id) })) };
  }
  async load(id: string) {
    const [job] = await this.db.$queryRaw<
      Job[]
    >`SELECT * FROM seo_jobs WHERE id=${uuid(id)}::uuid`;
    if (!job) throw new NotFoundException();
    return job;
  }
  async source(job: {
    site: CommerceSite;
    branch_id: string;
    payload: Record<string, unknown>;
  }) {
    const source = await this.load(uuid(job.payload.sourceJobId));
    if (source.site !== job.site || source.branch_id !== job.branch_id)
      throw new NotFoundException();
    let item = source.result?.item as Item | undefined;
    if (
      job.payload.resourceId &&
      source.result &&
      Array.isArray(source.result.repairs)
    ) {
      const repair = source.result.repairs.find(
        (r) =>
          r.resourceId === job.payload.resourceId &&
          r.newVersion === job.payload.expectedVersion,
      );
      if (!repair) throw new ConflictException();
      item = {
        resourceId: repair.resourceId,
        version: repair.newVersion,
        url: repair.url,
        data: {},
      };
      source.result = { ...source.result, changeId: repair.requestId };
    }
    if (!item || item.version !== job.payload.expectedVersion)
      throw new ConflictException('نسخهٔ انتخاب‌شده تغییر کرده است.');
    return { source, item };
  }
  async enqueue(actor: AuthenticatedActor, site: CommerceSite, input: Command) {
    if (
      !input ||
      ![
        'toolkit',
        'chat',
        'audit',
        'resolveLink',
        'compose',
        'inspect',
        'report',
        'publish',
        'rollback',
        'technical',
        'approveTechnical',
        'verifyTechnical',
      ].includes(input.action)
    )
      throw new BadRequestException();
    const cfg = authorize(actor, site, permission(input.action));
    const request = uuid(input.requestId);
    if (
      input.message !== undefined &&
      (typeof input.message !== 'string' || input.message.length > 4000)
    )
      throw new BadRequestException();
    if (input.action === 'chat' && !input.message?.trim())
      throw new BadRequestException();
    const payload: Record<string, unknown> = {};
    if (input.action === 'toolkit') {
      if (cfg.providerWorkflows !== true)
        throw new BadRequestException('ابزارهای این سایت فعال نیستند.');
      payload.kind = workflow(input.kind);
      if (input.message?.trim())
        payload.topic = input.message.trim().slice(0, 120);
      if (input.sourceJobId || input.resourceId)
        throw new BadRequestException();
    }
    if (input.article !== undefined) {
      if (
        input.action !== 'compose' ||
        input.resourceId ||
        input.url ||
        Boolean(input.sourceJobId) !== Boolean(input.expectedVersion)
      )
        throw new BadRequestException();
      payload.article = authoredDraft(input.article);
    }
    if (input.kind) payload.kind = String(input.kind);
    if (input.resourceId) payload.resourceId = String(input.resourceId);
    if (input.url) {
      if (typeof input.url !== 'string' || input.url.length > 2000)
        throw new BadRequestException();
      payload.url = ['toolkit', 'compose'].includes(input.action)
        ? publicUrl(site, input.url)
        : input.url;
    }
    if (input.action === 'resolveLink') {
      if (
        !input.sourceJobId ||
        !input.url ||
        !input.fromUrl ||
        !input.toUrl ||
        typeof input.fromUrl !== 'string' ||
        typeof input.toUrl !== 'string' ||
        Math.max(input.fromUrl.length, input.toUrl.length) > 2000
      )
        throw new BadRequestException();
      payload.url = publicUrl(site, input.url);
      payload.fromUrl = publicUrl(site, input.fromUrl);
      payload.toUrl = publicUrl(site, input.toUrl);
    }
    if (input.sourceJobId) {
      payload.sourceJobId = uuid(input.sourceJobId);
      payload.expectedVersion = String(input.expectedVersion ?? '');
      if (
        input.action === 'approveTechnical' ||
        input.action === 'verifyTechnical'
      ) {
        const src = await this.load(uuid(input.sourceJobId));
        const technical = src.result?.technical as
          { baseSha?: string } | undefined;
        if (
          src.site !== site ||
          src.branch_id !== cfg.branchId ||
          !technical ||
          technical.baseSha !== input.expectedVersion
        )
          throw new ConflictException('نسخهٔ تغییر فنی در دسترس نیست.');
        if (input.action === 'verifyTechnical' && !src.result?.pr)
          throw new BadRequestException();
      } else if (input.action === 'resolveLink') {
        const src = await this.load(uuid(input.sourceJobId));
        if (
          src.site !== site ||
          src.branch_id !== cfg.branchId ||
          !Array.isArray(src.result?.findings)
        )
          throw new BadRequestException();
      } else {
        const { source, item } = await this.source({
          site,
          branch_id: cfg.branchId,
          payload,
        });
        if (input.article !== undefined)
          privateEditorialRevision(
            source.state,
            source.result?.reviewable,
            item,
          );
      }
    }
    const approval = input.action === 'publish' || input.action === 'rollback';
    if (approval) {
      if (!payload.sourceJobId) throw new BadRequestException();
      const { source } = await this.source({
        site,
        branch_id: cfg.branchId,
        payload,
      });
      if (input.action === 'publish' && source.result?.reviewable !== true)
        throw new ConflictException('پیش‌نویس تأییدپذیر لازم است.');
      if (input.action === 'rollback' && !source.result?.changeId)
        throw new ConflictException('این تغییر قابل بازگردانی نیست.');
      if (await this.paused(site))
        throw new ForbiddenException('نوشتن متوقف است.');
    }
    if (
      ['approveTechnical', 'verifyTechnical'].includes(input.action) &&
      !input.sourceJobId
    )
      throw new BadRequestException();
    const key =
      approval || input.action === 'approveTechnical'
        ? [
            input.action,
            input.sourceJobId,
            input.resourceId ?? '',
            input.expectedVersion,
          ].join(':')
        : actor.userId + ':' + request;
    const id = await this.insert(
      site,
      cfg.branchId,
      key,
      input.action,
      input.message ?? '',
      payload,
      actor,
    );
    if (approval || input.action === 'approveTechnical') {
      // Reconfirm the same immutable proposal with a currently authorized session.
      // Its operation ID and persisted receipt survive a previous operator losing access.
      await this.db
        .$executeRaw`UPDATE seo_jobs SET owner_id=${actor.userId}::uuid,session_id=${actor.sessionId}::uuid,
        state='queued',available_at=now(),updated_at=now(),error=null WHERE id=${id}::uuid AND state='attention'
        AND error IN ('AUTHORITY_CHANGED','WRITES_PAUSED','SEO_OPERATION_FAILED','SITE_503','SITE_502','SITE_500','SITE_401','SITE_403','SEO_ADAPTER_TOKEN','SEO_ADAPTER_ORIGIN','MODEL_NOT_CONFIGURED')`;
    } else {
      const prior = await this.load(id);
      if (
        prior.action !== input.action ||
        !isDeepStrictEqual(prior.payload.article, payload.article) ||
        prior.message !== (input.message ?? '') ||
        [
          'sourceJobId',
          'expectedVersion',
          'url',
          'kind',
          'resourceId',
          'fromUrl',
          'toUrl',
        ].some((k) => prior.payload[k] !== payload[k])
      )
        throw new ConflictException(
          'این کلید قبلاً برای درخواست دیگری استفاده شده است.',
        );
    }
    return { id };
  }
  async insert(
    site: CommerceSite,
    branch: string,
    key: string,
    action: Action,
    message: string,
    payload: Record<string, unknown>,
    actor?: AuthenticatedActor,
  ) {
    const id = randomUUID();
    const [row] = await this.db.$queryRaw<
      { id: string }[]
    >`INSERT INTO seo_jobs (id, site, branch_id, owner_id, session_id, action, message, request_key, payload)
    VALUES (${id}::uuid,${site},${branch}::uuid,${actor?.userId ?? null}::uuid,${actor?.sessionId ?? null}::uuid,${action},${message},${key},${JSON.stringify(payload)}::jsonb)
    ON CONFLICT(site,branch_id,request_key) DO UPDATE SET request_key=EXCLUDED.request_key RETURNING id`;
    return row!.id;
  }
  async pending() {
    return this.db.$queryRaw<
      { id: string }[]
    >`SELECT id FROM seo_jobs WHERE (state='queued' AND available_at<=now()) OR (state='running' AND lease_until<now()) ORDER BY created_at LIMIT 50`;
  }
  async claim(id: string) {
    const [job] = await this.db.$queryRaw<
      Job[]
    >`UPDATE seo_jobs SET state='running',attempt=attempt+1,lease_until=now()+ interval '12 minutes',updated_at=now()
    WHERE id=${uuid(id)}::uuid AND ((state='queued' AND available_at<=now()) OR (state='running' AND lease_until<now())) RETURNING *`;
    return job;
  }
  async checkpoint(job: Job, plan: Record<string, unknown>) {
    const updated = await this.db
      .$executeRaw`UPDATE seo_jobs SET plan=${JSON.stringify(plan)}::jsonb,lease_until=now()+interval '12 minutes',updated_at=now()
    WHERE id=${job.id}::uuid AND state='running' AND attempt=${job.attempt}`;
    if (!updated)
      throw new ConflictException('اجرای کار به پردازش دیگری منتقل شده است.');
    job.plan = plan;
  }
  async renew(job: Job) {
    const updated = await this.db
      .$executeRaw`UPDATE seo_jobs SET lease_until=now()+ interval '12 minutes' WHERE id=${job.id}::uuid AND state='running' AND attempt=${job.attempt}`;
    if (!updated) throw new Error('JOB_LEASE_LOST');
  }
  async reserve(job: Job, kind: 'model' | 'publish', configured: unknown) {
    const limit = Number(configured);
    if (!Number.isSafeInteger(limit) || limit < 0)
      throw new Error('INVALID_DAILY_LIMIT');
    await this.db.$transaction(async (tx) => {
      const key = job.site + ':' + kind;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      const day = new Date().toISOString().slice(0, 10);
      const attempt = kind === 'model' ? job.attempt : 0;
      const same = await tx.$queryRaw<
        { found: number }[]
      >`SELECT 1 AS found FROM seo_usage WHERE job_id=${job.id}::uuid AND day=${day}::date AND kind=${kind} AND attempt=${attempt}`;
      if (same.length) return;
      const [row] = await tx.$queryRaw<
        { total: number }[]
      >`SELECT count(*)::int AS total FROM seo_usage WHERE day=${day}::date AND site=${job.site} AND kind=${kind}`;
      if (row!.total >= limit)
        throw new Error(
          kind === 'model' ? 'MODEL_BUDGET_EXHAUSTED' : 'PUBLISH_LIMIT_REACHED',
        );
      await tx.$executeRaw`INSERT INTO seo_usage(job_id,day,kind,attempt,site) VALUES(${job.id}::uuid,${day}::date,${kind},${attempt},${job.site})`;
    });
  }
  async finish(
    job: Job,
    state: string,
    result: Record<string, unknown>,
    error: string | null = null,
    retryAfterMs = 0,
  ) {
    await this.db
      .$executeRaw`UPDATE seo_jobs SET state=${state},result=${JSON.stringify(result)}::jsonb,error=${error},updated_at=now(),lease_until=null,
    available_at=now()+interval '1 second' * ${Math.max(Math.min(job.attempt, 10) * 60, Math.ceil(retryAfterMs / 1000))} WHERE id=${job.id}::uuid AND state='running' AND attempt=${job.attempt}`;
  }
}
