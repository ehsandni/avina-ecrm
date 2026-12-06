import { privateEditorialRevision } from './seo-authored';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { IamService } from '../iam/iam.service';
import { deliverySites } from '../site-commerce/commerce-sites';
import { catalogDeliveryReceipt } from '../site-commerce/catalog-delivery-receipt';
import { stableFingerprint } from '../site-commerce/site-commerce.policy';
import { SeoJobs } from './seo-jobs';
import {
  callRunner,
  executeWorkflow,
  monthlyWindows,
  workflowNames,
  type Workflow,
} from './seo-providers';
import {
  adapter,
  authorize,
  config,
  inventory,
  permission,
  publicUrl,
  writeWindowOpen,
  type Job,
  type Item,
  type Action,
  type CommerceSite,
} from './seo-domain';
import {
  auditSite,
  inspectionPool,
  verifyPublished,
  prepareLinkProposal,
  assertLinkTarget,
} from './seo-audit';
import { googleInspect, googleReport, ensureSitemap } from './seo-google';
import {
  prepareTechnical,
  submitTechnical,
  verifyTechnical,
  type TechnicalPlan,
  type TechnicalPr,
} from './seo-technical';

type Result = Record<string, unknown>;
type Generation = {
  action: 'reply' | 'compose' | 'audit' | 'report';
  reply: string;
  targetResourceId?: string;
  sources?: string[];
} & Record<string, unknown>;
const dayMs = 86400000;
function contextItems(ctx: Record<string, unknown> | null): Item[] {
  if (Array.isArray(ctx?.items)) return ctx.items as Item[];
  const data = ctx?.data as Record<string, unknown> | undefined;
  if (!Array.isArray(data?.products)) return [];
  return data.products
    .filter((p) => typeof p.url === 'string' && typeof p.id === 'string')
    .map((p) => ({
      url: p.url,
      resourceId: p.id,
      version: String(ctx?.version),
      data: {
        kind: 'tour',
        title: p.title,
        summary: p.summary,
        state: 'published',
        salesStopped: p.salesStopped,
        startsOn: p.startsOn,
        endsOn: p.endsOn,
        receivedAt: data.receivedAt,
        revision: String(ctx?.version),
      },
    }));
}
function publicRecord(i: Item) {
  return {
    resourceId: i.resourceId,
    version: i.version,
    url: i.url,
    data: {
      kind: i.data.kind,
      title: i.data.title,
      slug: i.data.slug,
      summary: i.data.summary?.slice(0, 320),
      state: i.data.state,
      sourceTitle: i.data.sourceTitle,
      salesStopped: i.data.salesStopped,
      startsOn: i.data.startsOn,
      endsOn: i.data.endsOn,
      revision: i.data.revision,
      receivedAt: i.data.receivedAt,
    },
  };
}
async function catalogItems(
  site: CommerceSite,
  local: Record<string, unknown>,
  revision: string,
) {
  const items = contextItems(local);
  const data = local.data as Record<string, unknown> | undefined;
  let cursor = data?.nextCursor;
  const seen = new Set<string>();
  while (typeof cursor === 'string' && cursor) {
    if (seen.has(cursor)) throw new Error('CATALOG_CURSOR');
    seen.add(cursor);
    const page = await adapter<Record<string, unknown>>(site, 'context', {
      data: { cursor },
    });
    if (String(page.version) !== revision)
      throw new Error('CATALOG_NOT_CURRENT');
    items.push(...contextItems(page));
    cursor = (page.data as Record<string, unknown>)?.nextCursor;
  }
  return items;
}
export async function editorialContext(site: CommerceSite, offset: number) {
  const [catalog, pages] = await Promise.all([
    adapter<Record<string, unknown>>(site, 'context', { data: {} }),
    inventory(site),
  ]);
  const records = [
    ...(await catalogItems(site, catalog, String(catalog.version))),
    ...pages,
  ];
  const seen = new Set<string>();
  const items = [];
  for (const item of records) {
    if (item.data.state !== 'published' || !item.url) continue;
    let url: string;
    try {
      url = publicUrl(site, item.url);
    } catch {
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    items.push({ ...publicRecord(item), url });
  }
  return {
    site,
    revision: catalog.version,
    items: items.slice(offset, offset + 50),
    nextOffset: offset + 50 < items.length ? offset + 50 : null,
  };
}
function safeCode(err: unknown) {
  if (err instanceof HttpException && [401, 403].includes(err.getStatus()))
    return 'AUTHORITY_CHANGED';
  const msg = err instanceof Error ? err.message : '';
  return /^[A-Z][A-Z_\d: -]{1,80}$/.test(msg) ? msg : 'SEO_OPERATION_FAILED';
}

@Injectable()
export class SeoExecutor {
  constructor(
    @Inject(SeoJobs) private readonly jobs: SeoJobs,
    @Inject(IamService) private readonly iam: IamService,
  ) {}
  async schedule(at = new Date()) {
    const day = at.toISOString().slice(0, 10),
      week = new Date(
        Math.floor((+at + 3 * dayMs) / (7 * dayMs)) * 7 * dayMs - 3 * dayMs,
      )
        .toISOString()
        .slice(0, 10);
    for (const site of deliverySites) {
      let cfg;
      try {
        cfg = config(site);
      } catch {
        continue;
      }
      if (cfg.schedule !== true) continue;
      const paused = await this.jobs.paused(site);
      const receipt = await catalogDeliveryReceipt(this.jobs.db, site);
      if (
        receipt &&
        receipt.branchId === cfg.branchId &&
        receipt.deliveredRevision > 0n &&
        receipt.deliveredRevision === receipt.revision &&
        !paused
      ) {
        await this.jobs.insert(
          site,
          cfg.branchId,
          'catalog:' + receipt.deliveredRevision,
          'refresh',
          'بررسی تغییر کاتالوگ',
          { revision: String(receipt.deliveredRevision) },
        );
      }
      await this.jobs.insert(
        site,
        cfg.branchId,
        'daily:' + day,
        'audit',
        'پایش روزانهٔ صفحات',
        {},
      );
      await this.jobs.insert(
        site,
        cfg.branchId,
        'index:' + day,
        'inspect',
        'پیگیری ایندکس صفحات مهم',
        {},
      );
      await this.jobs.insert(
        site,
        cfg.branchId,
        'report:' + week,
        'report',
        'گزارش هفتگی عملکرد',
        {},
      );
      if (cfg.providerWorkflows === true) {
        const month = monthlyWindows(at, cfg.timeZone || 'Asia/Tehran')[0]!
          .endDate;
        const batch: Array<[Workflow, string]> = [
          ['monitor', day],
          ['keywords', week],
          ['competitors', week],
          ['technical', week],
          ['refresh', week],
          ['links', week],
          ['outreach', week],
          ['calendar', month],
          ['monthly', month],
        ];
        for (const [kind, period] of batch)
          await this.jobs.insert(
            site,
            cfg.branchId,
            ['tools', kind, period].join(':'),
            'toolkit',
            workflowNames[kind],
            { kind },
          );
      }
      if (!paused)
        await this.jobs.insert(
          site,
          cfg.branchId,
          'draft:' + week,
          'compose',
          'یک پیش‌نویس مرتبط با نیاز مخاطب این برند آماده کن. ابتدا پوشش فعلی را بسنج.',
          {},
        );
    }
  }
  async process(id: string) {
    const job = await this.jobs.claim(id);
    if (!job) return;
    const heartbeat = setInterval(
      () => void this.jobs.renew(job).catch(() => {}),
      45000,
    );
    heartbeat.unref();
    try {
      // A restarted worker must re-check the live actor, binding and current grant.
      const actor =
        job.owner_id && job.session_id
          ? await this.iam.authenticateSessionReferenceV1(
              job.owner_id,
              job.session_id,
              true,
            )
          : null;
      const cfg = actor
        ? authorize(
            actor,
            job.site,
            job.action === 'toolkit' &&
              job.payload.parentJobId &&
              job.payload.kind === 'preflight'
              ? 'read'
              : permission(job.action),
          )
        : config(job.site);
      if (
        cfg.branchId !== job.branch_id ||
        (!actor &&
          (!cfg.schedule ||
            ![
              'audit',
              'compose',
              'inspect',
              'report',
              'refresh',
              'toolkit',
            ].includes(job.action)))
      )
        throw new Error('AUTHORITY_CHANGED');
      const result = await this.execute(job, actor);
      const item = result.item as Item | undefined;
      if (
        cfg.providerWorkflows === true &&
        item?.url &&
        item.version &&
        (result.reviewable ||
          (job.action === 'publish' && result.verified === true))
      ) {
        const draft = Boolean(result.reviewable);
        const patch = (result.patch || {}) as Record<string, unknown>;
        const fields = { ...item.data, ...patch };
        const editorial = Object.fromEntries(
          ['title', 'body', 'metaTitle', 'metaDescription'].map((k) => [
            k,
            String(fields[k] || '')
              .trim()
              .slice(0, k === 'body' ? 20000 : 350),
          ]),
        );
        await this.jobs.insert(
          job.site,
          job.branch_id,
          'qa:' + job.id,
          'toolkit',
          workflowNames.preflight,
          {
            kind: 'preflight',
            parentJobId: job.id,
            stage: draft ? 'draft' : 'live',
            version: item.version,
            url: item.url,
            ...(draft ? { editorial } : {}),
          },
          actor ?? undefined,
        );
      }
      const state = result.reviewable
        ? 'review'
        : result.verified === false
          ? 'unverified'
          : 'done';
      const retryAt =
        typeof result.retryAt === 'string' ? Date.parse(result.retryAt) : NaN;
      if (Number.isFinite(retryAt) && job.attempt < 5)
        await this.jobs.finish(
          job,
          'queued',
          result,
          'GOOGLE_QUOTA',
          Math.max(60000, retryAt - Date.now()),
        );
      else if (
        result.verified === false &&
        ['publish', 'rollback'].includes(job.action) &&
        job.attempt < 3
      )
        await this.jobs.finish(
          job,
          'queued',
          result,
          'PUBLIC_VERIFICATION_PENDING',
        );
      else await this.jobs.finish(job, state, result);
    } catch (err) {
      const code = safeCode(err);
      if (
        !job.owner_id &&
        [
          'SITE_401',
          'SITE_403',
          'SITE_503',
          'SITE_502',
          'SITE_500',
          'SEO_ADAPTER_TOKEN',
          'SEO_ADAPTER_ORIGIN',
          'MODEL_NOT_CONFIGURED',
          'WRITES_PAUSED',
        ].includes(code)
      ) {
        await this.jobs.finish(
          job,
          'queued',
          { reply: 'کار پس از بازیابی اتصال یا فعال شدن نوشتن ادامه می‌یابد.' },
          code,
          30 * 60000,
        );
        return;
      }
      if (
        [
          'CATALOG_NOT_CURRENT',
          'CATALOG_OVERDUE',
          'OUTSIDE_WRITE_WINDOW',
          'PUBLISH_LIMIT_REACHED',
          'MODEL_BUDGET_EXHAUSTED',
        ].includes(code)
      ) {
        const now = new Date();
        const delay =
          code === 'PUBLISH_LIMIT_REACHED' || code === 'MODEL_BUDGET_EXHAUSTED'
            ? Date.UTC(
                now.getUTCFullYear(),
                now.getUTCMonth(),
                now.getUTCDate() + 1,
              ) - now.getTime()
            : 10 * 60000;
        await this.jobs.finish(
          job,
          'queued',
          {
            reply:
              'کار در صف باقی ماند و پس از رفع محدودیت دوباره بررسی می‌شود.',
          },
          code,
          delay,
        );
        return;
      }
      const transient =
        /SITE_(429|5\d\d)|UNAVAILABLE|MODEL_(429|5)|TIMEOUT|SEO_OPERATION_FAILED|QUOTA|CATALOG_NOT_CURRENT|CATALOG_OVERDUE/.test(
          code,
        ) && !(err instanceof HttpException && err.getStatus() < 500);
      const result: Result = {
        reply:
          code === 'SITE_409'
            ? 'نسخهٔ صفحه تغییر کرده است. پیش‌نمایش تازه بگیرید.'
            : 'کار تکمیل نشد. جزئیات اتصال و وضعیت نسخه را بررسی کنید.',
      };
      if (job.plan?.saved) {
        result.item = job.plan.saved;
        result.changeId = job.id;
        result.verified = false;
        result.reply =
          'تغییر در سایت ثبت شده و بررسی خروجی عمومی هنوز تکمیل نشده است.';
      }
      if (job.plan?.auditEvidence) result.evidence = job.plan.auditEvidence;
      await this.jobs.finish(
        job,
        transient && job.attempt < 3
          ? 'queued'
          : result.item
            ? 'unverified'
            : 'attention',
        result,
        code,
      );
    } finally {
      clearInterval(heartbeat);
    }
  }
  private async writable(
    job: Job,
    actor: AuthenticatedActor | null,
    action: Action,
  ) {
    await this.jobs.renew(job);
    if (actor) {
      const current = await this.iam.authenticateSessionReferenceV1(
        actor.userId,
        actor.sessionId,
        true,
      );
      const cfg = authorize(
        current,
        job.site,
        action === 'audit' ? 'draft' : permission(action),
      );
      if (cfg.branchId !== job.branch_id) throw new Error('AUTHORITY_CHANGED');
    } else if (
      config(job.site).schedule !== true ||
      config(job.site).branchId !== job.branch_id ||
      !['audit', 'compose', 'refresh'].includes(action)
    )
      throw new Error('AUTHORITY_CHANGED');
    if (await this.jobs.paused(job.site)) throw new Error('WRITES_PAUSED');
    if (action !== 'rollback' && !writeWindowOpen(job.site))
      throw new Error('OUTSIDE_WRITE_WINDOW');
  }
  private async catalog(job: Job) {
    const local = await adapter<Record<string, unknown>>(job.site, 'context', {
      data: {},
    });
    const rec = await catalogDeliveryReceipt(this.jobs.db, job.site);
    const revision = String(local.version ?? '');
    if (
      !rec ||
      rec.branchId !== job.branch_id ||
      !rec.deliveredAt ||
      rec.revision !== rec.deliveredRevision ||
      revision !== String(rec.deliveredRevision)
    )
      throw new Error('CATALOG_NOT_CURRENT');
    // Quiet catalogs can be current indefinitely. A brand may require a tighter delivery SLA.
    const maxHours = Number(config(job.site).catalogMaxAgeHours);
    if (
      maxHours > 0 &&
      Date.now() - rec.deliveredAt.getTime() > maxHours * 3600000
    )
      throw new Error('CATALOG_OVERDUE');
    return { revision, local };
  }
  private async execute(
    job: Job,
    actor: AuthenticatedActor | null,
  ): Promise<Result> {
    const { site } = job;
    switch (job.action) {
      case 'toolkit':
        return executeWorkflow(this.jobs, job);
      case 'resolveLink': {
        const source = await this.jobs.load(String(job.payload.sourceJobId));
        if (source.site !== site || source.branch_id !== job.branch_id)
          throw new Error('FINDING_CHANGED');
        const { revision } = await this.catalog(job);
        return {
          ...(await prepareLinkProposal(
            site,
            source.result?.findings,
            job.payload,
          )),
          revision,
        };
      }
      case 'audit':
      case 'refresh': {
        const autoFix =
          writeWindowOpen(site) &&
          !(await this.jobs.paused(site)) &&
          (!actor || actor.permissions.includes('seo.draft'));
        if (autoFix) await this.writable(job, actor, 'audit');
        const snapshot =
          job.action === 'refresh' ? await this.catalogDiff(job) : null;
        if (snapshot && !snapshot.urls.length)
          return {
            ...snapshot,
            reply: snapshot.baseline
              ? 'نسخهٔ پایهٔ محصولات ثبت شد.'
              : 'در مجموعهٔ پایش‌شده صفحهٔ ارجاع‌دهندهٔ متأثر پیدا نشد.',
          };
        const audit = await auditSite(site, job.id, {
          autoFix,
          ...(snapshot ? { onlyUrls: snapshot.urls } : {}),
          ...(job.plan?.auditEvidence
            ? { priorEvidence: job.plan.auditEvidence as Result }
            : {}),
          saveEvidence: async (e: Result) => {
            await this.jobs.checkpoint(job, { ...job.plan, auditEvidence: e });
            if (autoFix) await this.writable(job, actor, 'audit');
          },
        });
        return { ...audit, ...snapshot };
      }
      case 'technical':
        return {
          technical: await prepareTechnical(site, job.payload),
          reply: 'تغییر فنی برای بازبینی آماده شد.',
        };
      case 'approveTechnical':
      case 'verifyTechnical': {
        const source = await this.jobs.load(String(job.payload.sourceJobId));
        const technical = source.result?.technical as TechnicalPlan | undefined;
        if (
          source.site !== site ||
          source.branch_id !== job.branch_id ||
          !technical ||
          technical.baseSha !== job.payload.expectedVersion
        )
          throw new Error('TECHNICAL_PLAN_CHANGED');
        if (job.action === 'approveTechnical') {
          await this.writable(job, actor, 'approveTechnical');
          return {
            technical,
            pr: await submitTechnical(site, technical, job.id),
            reply: 'درخواست تغییر برای بررسی و استقرار در مخزن ثبت شد.',
          };
        }
        return {
          technical,
          pr: source.result?.pr,
          ...(await verifyTechnical(
            site,
            technical,
            source.result?.pr as TechnicalPr,
          )),
          reply: 'وضعیت بررسی کد و صفحهٔ عمومی خوانده شد.',
        };
      }
      case 'report': {
        const changes = await this.jobs.db.seoJob.findMany({
          where: {
            site,
            branch_id: job.branch_id,
            action: { in: ['publish', 'rollback', 'audit'] },
            state: { in: ['done', 'unverified'] },
          },
          orderBy: { created_at: 'desc' },
          take: 40,
          select: { result: true, created_at: true },
        });
        const changed = changes.flatMap((c) => {
          const r = c.result as Result | null;
          const item = r?.item as Item | undefined;
          const repairs = Array.isArray(r?.repairs)
            ? (r.repairs as { url: string; verified?: boolean }[])
            : [];
          return [
            ...(item?.url ? [item.url] : []),
            ...repairs.filter((v) => v.verified).map((v) => v.url),
          ].map((url) => ({ url, at: c.created_at.toISOString() }));
        });
        const report = await googleReport(
          site,
          changed.length ? [...new Set(changed.map((v) => v.url))] : undefined,
        );
        return {
          ...report,
          changed,
          scope: changed.length ? 'changed-pages' : 'site-baseline',
        };
      }
      case 'inspect': {
        let urls = job.plan?.urls as string[] | undefined;
        if (!urls) {
          if (job.payload.url)
            urls = [publicUrl(site, String(job.payload.url))];
          else {
            const pool = await inspectionPool(site);
            const size = Math.max(
              1,
              Math.min(
                pool.length,
                50,
                Number(config(site).googleInspectLimit) || 10,
              ),
            );
            const offset = pool.length
              ? (Math.floor(job.created_at.getTime() / dayMs) * size) %
                pool.length
              : 0;
            urls = [...pool.slice(offset), ...pool.slice(0, offset)].slice(
              0,
              size,
            );
          }
        }
        const observations = (job.plan?.observations ?? []) as Awaited<
          ReturnType<typeof googleInspect>
        >[];
        for (const url of urls.slice(observations.length)) {
          const obs = await googleInspect(site, url);
          if (obs.status === 'quota_limited') {
            await this.jobs.checkpoint(job, { urls, observations });
            return {
              reply: 'بازرسی پس از بازشدن سهمیه ادامه پیدا می‌کند.',
              observations: [...observations, obs],
              retryAt:
                ('retryAt' in obs && obs.retryAt) ||
                new Date(Date.now() + 3600000).toISOString(),
            };
          }
          observations.push(obs);
          await this.jobs.checkpoint(job, { urls, observations });
        }
        const sitemap =
          !actor && !(await this.jobs.paused(site)) && writeWindowOpen(site)
            ? await ensureSitemap(site)
            : null;
        return { reply: 'نتیجهٔ بازرسی آدرس‌ها', observations, sitemap };
      }
      case 'publish':
      case 'rollback':
        return this.apply(job, actor);
      default:
        return this.converse(job, actor);
    }
  }
  private async catalogDiff(job: Job) {
    const { revision, local } = await this.catalog(job);
    const all = await inventory(job.site);
    const items = [
      ...all.filter((i) => i.data.kind === 'tour'),
      ...(await catalogItems(job.site, local, revision)),
    ];
    const current = items.map((i) => ({
      id: i.resourceId,
      url: i.url,
      title: i.data.title,
      stopped: i.data.salesStopped,
      from: i.data.startsOn,
      to: i.data.endsOn,
    }));
    const previous = await this.jobs.db.seoJob.findFirst({
      where: {
        site: job.site,
        branch_id: job.branch_id,
        action: 'refresh',
        state: 'done',
        created_at: { lt: job.created_at },
      },
      orderBy: { created_at: 'desc' },
      select: { result: true },
    });
    const old = (previous?.result as { products?: typeof current } | null)
      ?.products;
    const prior = new Map((old ?? []).map((p) => [p.id, p]));
    const fresh = new Map(current.map((p) => [p.id, p]));
    const changed = old
      ? [
          ...current.filter(
            (p) =>
              stableFingerprint(prior.get(p.id) ?? {}) !== stableFingerprint(p),
          ),
          ...old.filter((p) => !fresh.has(p.id)),
        ]
      : [];
    const links = new Set(
      changed
        .filter((p) => p.url)
        .map((p) =>
          new URL(p.url, config(job.site).origin).pathname.replace(/\/$/, ''),
        ),
    );
    const urls = all
      .filter(
        (i) =>
          i.data.state === 'published' &&
          [...links].some(
            (path) =>
              path && (i.url.includes(path) || i.data.body?.includes(path)),
          ),
      )
      .map((i) => i.url);
    return {
      products: current,
      revision,
      baseline: !old,
      affected: changed,
      urls: [...new Set(urls)],
    };
  }
  private async apply(
    job: Job,
    actor: AuthenticatedActor | null,
  ): Promise<Result> {
    if (!actor) throw new Error('APPROVAL_REQUIRED');
    await this.writable(job, actor, job.action);
    const { source, item } = await this.jobs.source(job);
    let saved = job.plan?.saved as Item | undefined;
    if (!saved && job.plan?.applying) saved = await this.receipt(job);
    if (!saved) {
      const proposal = source.result?.patch as Result | undefined;
      if (job.action === 'publish') {
        if (typeof source.result?.linkTo === 'string')
          await assertLinkTarget(job.site, source.result.linkTo);
        const { revision } = await this.catalog(job);
        if (revision !== source.result?.revision)
          throw new Error('CATALOG_CHANGED_REVIEW_REQUIRED');
      }
      const op =
        job.action === 'rollback'
          ? 'rollback'
          : source.result?.mode === 'update'
            ? 'update'
            : 'publish';
      const data =
        op === 'rollback'
          ? { changeId: source.result?.changeId }
          : op === 'update'
            ? (proposal ?? {})
            : {};
      await this.writable(job, actor, job.action);
      if (job.action === 'publish')
        await this.jobs.reserve(
          job,
          'publish',
          config(job.site).dailyPublishLimit ?? 10,
        );
      await this.jobs.checkpoint(job, { applying: true });
      saved = await adapter<Item>(job.site, op, {
        requestId: job.id,
        resourceId: item.resourceId,
        expectedVersion: item.version,
        data,
      });
    }
    if (!job.plan?.saved) await this.jobs.checkpoint(job, { saved });
    if (saved.data.state === 'draft') {
      const response = await fetch(publicUrl(job.site, saved.url), {
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      });
      await response.body?.cancel();
      const verified = [404, 410].includes(response.status);
      return {
        item: saved,
        changeId: job.id,
        verified,
        reply: verified
          ? 'بازگشت به پیش‌نویس و خروج از دسترس عمومی بررسی شد.'
          : 'پیش‌نویس ذخیره شد؛ خروج از دسترس عمومی هنوز تأیید نشده است.',
      };
    }
    const verification = await verifyPublished(job.site, saved);
    if (verification.verified) {
      await this.jobs.insert(
        job.site,
        job.branch_id,
        'followup:' + job.id,
        'inspect',
        'بررسی وضعیت آدرس پس از تغییر',
        { url: saved.url },
        actor,
      );
    }
    const sitemap = verification.verified
      ? await ensureSitemap(job.site).catch(() => ({ status: 'pending' }))
      : null;
    return { item: saved, changeId: job.id, ...verification, sitemap };
  }
  private async receipt(job: Job): Promise<Item | undefined> {
    try {
      return await adapter<Item>(job.site, 'receipt', {
        requestId: job.id,
        data: {},
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'SITE_404') return;
      throw err;
    }
  }
  private async converse(
    job: Job,
    actor: AuthenticatedActor | null,
  ): Promise<Result> {
    const cfg = config(job.site);
    const source = job.payload.sourceJobId ? await this.jobs.source(job) : null;
    const items = job.payload.article ? [] : await inventory(job.site);
    let g = job.plan?.generation as Generation | undefined;
    if (source && job.payload.article)
      privateEditorialRevision(
        source.source.state,
        source.source.result?.reviewable,
        source.item,
      );
    if (!g && job.payload.article) {
      const draft = job.payload.article as Record<string, unknown>;
      const { revision } = await this.catalog(job);
      g = {
        ...draft,
        action: 'compose',
        kind: 'article',
        reply: 'Codex',
        sources: [],
      };
      await this.jobs.checkpoint(job, {
        generation: g,
        sourceRevision: revision,
      });
    }
    if (!g) {
      const history = await this.jobs.db.seoJob.findMany({
        where: {
          site: job.site,
          branch_id: job.branch_id,
          owner_id: job.owner_id,
          state: { in: ['done', 'review'] },
          created_at: { lt: job.created_at },
        },
        take: 5,
        orderBy: { created_at: 'desc' },
        select: { message: true, result: true },
      });
      const ctx = await adapter<Record<string, unknown>>(job.site, 'context', {
        data: {},
      }).catch((err) => {
        if (
          err instanceof Error &&
          ['SITE_404', 'SITE_503'].includes(err.message)
        )
          throw new Error('CATALOG_NOT_CURRENT');
        throw err;
      });
      const products = contextItems(ctx);
      const editable = new Set(items.map((i) => i.resourceId));
      const records = [
        ...products
          .filter((i) => i.url && i.data.state === 'published')
          .slice(0, 12),
        ...items.filter((i) => i.url && i.data.state === 'published'),
      ].slice(0, 35);
      const reports = await this.jobs.db.seoJob.findFirst({
        where: {
          site: job.site,
          branch_id: job.branch_id,
          action: 'report',
          state: 'done',
        },
        orderBy: { created_at: 'desc' },
      });
      const rows =
        (
          reports?.result as {
            periods?: { search?: { queries?: { keys?: string[] }[] } }[];
          } | null
        )?.periods?.[0]?.search?.queries ?? [];
      const queries = [
        ...new Set(
          rows
            .map((r) => r.keys?.[1])
            .filter((s): s is string => !!s && s.length < 500),
        ),
      ].slice(0, 25);
      let targetItem = source?.item;
      if (job.action === 'compose' && job.payload.url && !targetItem) {
        const requested = publicUrl(job.site, String(job.payload.url));
        const match = items.find(
          (i) =>
            i.data.state === 'published' &&
            i.url &&
            new URL(i.url, cfg.origin).href === requested,
        );
        if (!match) throw new Error('TARGET_NOT_EDITABLE');
        targetItem = await adapter<Item>(job.site, 'read', {
          resourceId: match.resourceId,
          data: {},
        });
      }
      const target = targetItem
        ? {
            ...publicRecord(targetItem),
            data: {
              ...publicRecord(targetItem).data,
              body: targetItem.data.body?.slice(0, 10000),
            },
          }
        : undefined;
      let message = job.message;
      if (!actor && job.action === 'compose' && cfg.writer === 'seo-machine') {
        const briefs = await this.jobs.db.seoObservation.findMany({
          where: {
            kind: 'calendar',
            state: { not: 'done' },
            provider: 'SEO Machine',
            job: { site: job.site, branch_id: job.branch_id },
            NOT: { title: 'SEO Machine' },
          },
          orderBy: [{ observed_at: 'desc' }, { id: 'asc' }],
          take: 8,
          select: { title: true, detail: true },
        });
        const pick = briefs.length
          ? briefs[Math.floor(+job.created_at / (7 * dayMs)) % briefs.length]
          : undefined;
        const topic = pick?.title || queries[0] || records[0]?.data.title;
        if (topic) message = topic + '\n' + (pick?.detail || job.message);
      }
      const requestBody = {
        site: job.site,
        message,
        research: job.action === 'compose',
        history: history.reverse().flatMap((h) => [
          { role: 'user', content: h.message.slice(0, 400) },
          {
            role: 'assistant',
            content: String((h.result as Result)?.reply ?? '').slice(0, 450),
          },
        ]),
        context: records.map((i) => ({
          ...publicRecord(i),
          resourceId: editable.has(i.resourceId) ? i.resourceId : undefined,
        })),
        target,
        queries,
      };
      await this.jobs.reserve(job, 'model', cfg.dailyModelLimit ?? 15);
      if (
        job.action === 'compose' &&
        (cfg.writer === 'seo-machine' ||
          (cfg.providerWorkflows === true &&
            job.payload.writer === 'seo-machine'))
      ) {
        g = (await callRunner('compose', requestBody)) as Generation;
      } else {
        const origin = new URL(
          process.env.SEO_MODEL_BASE_URL ||
            process.env.ASSISTANT_SERVICE_URL ||
            'http://127.0.0.1:4300',
        );
        const secret = process.env.SEO_MODEL_TOKEN;
        if (
          !secret ||
          secret.length < 32 ||
          (!['localhost', '127.0.0.1'].includes(origin.hostname) &&
            origin.protocol !== 'https:')
        )
          throw new Error('MODEL_NOT_CONFIGURED');
        const r = await fetch(new URL('/internal/seo/compose', origin), {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(190000),
          headers: {
            authorization: 'Bearer ' + secret,
            'content-type': 'application/json',
          },
          body: JSON.stringify(requestBody),
        });
        if (!r.ok) {
          const failure = (await r.json().catch(() => null)) as {
            error?: { code?: string };
          } | null;
          const code = failure?.error?.code;
          if (
            code === 'SEO_RESEARCH_NOT_CONFIGURED' ||
            code === 'SEO_RESEARCH_UNAVAILABLE'
          )
            throw new Error(code);
          throw new Error('MODEL_' + r.status);
        }
        g = (await r.json()) as Generation;
      }
      if (!['reply', 'compose', 'audit', 'report'].includes(g.action))
        throw new Error('MODEL_INVALID_OUTPUT');
      if (
        job.action === 'compose' &&
        g.action === 'compose' &&
        (!Array.isArray(g.researchSources) || g.researchSources.length < 2)
      )
        throw new Error('RESEARCH_EVIDENCE_MISSING');
      await this.jobs.checkpoint(job, {
        generation: g,
        sourceRevision: ctx?.version ?? null,
        ...(targetItem ? { targetVersion: targetItem.version } : {}),
      });
    }
    if (g.action === 'reply')
      return {
        reply: g.reply,
        ...(g.modelUsage ? { modelUsage: g.modelUsage } : {}),
      };
    if (g.action === 'report') return googleReport(job.site);
    if (g.action === 'audit') {
      return this.execute({ ...job, action: 'audit' }, actor);
    }
    await this.writable(job, actor, 'compose');
    if (job.plan?.draftCommand) {
      const cmd = job.plan.draftCommand as { op: string; body: Result };
      const saved =
        (job.plan.saved as Item | undefined) ?? (await this.receipt(job));
      if (saved) {
        await this.jobs.checkpoint(job, { ...job.plan, saved });
        return {
          reviewable: true,
          mode: 'publish',
          item: saved,
          before: job.plan.before ?? null,
          patch: cmd.body.data,
          sources: g.sources,
          ...(g.researchSources ? { researchSources: g.researchSources } : {}),
          ...(g.modelUsage ? { modelUsage: g.modelUsage } : {}),
          revision: job.plan.sourceRevision,
          reply: 'پیش‌نویس ذخیره شد و آمادهٔ بازبینی است.',
        };
      }
    }
    const { revision } = await this.catalog(job);
    if (revision !== job.plan?.sourceRevision)
      throw new Error('CATALOG_CHANGED_REVIEW_REQUIRED');
    if (job.plan?.draftCommand) {
      const cmd = job.plan.draftCommand as { op: string; body: Result };
      const saved =
        (job.plan.saved as Item | undefined) ??
        (await adapter<Item>(job.site, cmd.op, cmd.body));
      await this.jobs.checkpoint(job, { ...job.plan, saved });
      return {
        reviewable: true,
        mode: 'publish',
        item: saved,
        before: job.plan.before ?? null,
        patch: cmd.body.data,
        sources: g.sources,
        ...(g.researchSources ? { researchSources: g.researchSources } : {}),
        ...(g.modelUsage ? { modelUsage: g.modelUsage } : {}),
        revision,
        reply: 'پیش‌نویس ذخیره شد و آمادهٔ بازبینی است.',
      };
    }
    const old =
      source?.item ??
      (g.targetResourceId
        ? items.find((i) => i.resourceId === g!.targetResourceId)
        : undefined);
    if (g.targetResourceId && !old) throw new Error('TARGET_NOT_EDITABLE');
    const target = old
      ? await adapter<Item>(job.site, 'read', {
          resourceId: old.resourceId,
          data: {},
        })
      : null;
    const patch: Record<string, string> = {};
    for (const k of [
      'title',
      'body',
      'summary',
      'metaTitle',
      'metaDescription',
    ])
      if (typeof g[k] === 'string' && g[k]) patch[k] = g[k] as string;
    if (!patch.title || !patch.body || !patch.summary)
      throw new Error('MODEL_DRAFT_INCOMPLETE');
    if (
      target &&
      old &&
      (target.version !== old.version ||
        (job.plan?.targetVersion &&
          target.version !== job.plan.targetVersion)) &&
      !job.plan?.saved
    )
      throw new Error('SITE_409');
    // Reviews of live resources are immutable local proposals until publication is approved.
    if (target?.data.state === 'published' || target?.data.kind === 'tour') {
      if (target.data.kind === 'tour') {
        delete patch.metaTitle;
        delete patch.metaDescription;
      }
      return {
        reviewable: true,
        mode: 'update',
        item: { ...target, data: { ...target.data, ...patch } },
        before: target,
        patch,
        sources: g.sources,
        ...(g.researchSources ? { researchSources: g.researchSources } : {}),
        ...(g.modelUsage ? { modelUsage: g.modelUsage } : {}),
        revision,
        reply: 'تغییر پیشنهادی آمادهٔ بازبینی است.',
      };
    }
    let saved = job.plan?.saved as Item | undefined;
    if (!saved) {
      const cmd = {
        op: target ? 'update' : 'draft',
        body: target
          ? {
              requestId: job.id,
              resourceId: target.resourceId,
              expectedVersion: target.version,
              data: patch,
            }
          : {
              requestId: job.id,
              data: {
                ...patch,
                kind:
                  job.site === 'nss' && g.kind === 'guide'
                    ? 'guide'
                    : 'article',
                slug: String(g.slug || 'travel-' + job.id.slice(0, 12)),
              },
            },
      };
      await this.jobs.checkpoint(job, {
        ...job.plan,
        before: target,
        draftCommand: cmd,
      });
      saved = await adapter<Item>(job.site, cmd.op, cmd.body);
      await this.jobs.checkpoint(job, { ...job.plan, saved });
    }
    return {
      reviewable: true,
      mode: 'publish',
      item: saved,
      before: target,
      patch,
      sources: g.sources,
      ...(g.researchSources ? { researchSources: g.researchSources } : {}),
      ...(g.modelUsage ? { modelUsage: g.modelUsage } : {}),
      revision,
      reply: 'پیش‌نویس ذخیره شد و آمادهٔ بازبینی است.',
    };
  }
}
