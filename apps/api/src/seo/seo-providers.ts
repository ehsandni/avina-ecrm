import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { AuthenticatedActor } from '@nora/contracts';
import { createHash } from 'node:crypto';
import {
  authorize,
  commerceSites,
  config,
  inventory,
  publicUrl,
  type CommerceSite,
  type Job,
} from './seo-domain';
import { analyticsReadToken, googleInspect, googleReport } from './seo-google';
import type { SeoJobs } from './seo-jobs';

export const workflowNames = {
  monitor: 'پایش ورودی و ایندکس',
  keywords: 'تحقیق کلمات',
  competitors: 'تحلیل رقبا',
  technical: 'ممیزی فنی',
  calendar: 'تقویم و بریف محتوا',
  preflight: 'کنترل کیفیت انتشار',
  refresh: 'فرصت‌های بازنویسی',
  links: 'لینک‌های داخلی',
  outreach: 'پیگیری لینک‌های خارجی',
  monthly: 'گزارش ماهانه',
} as const;
export type Workflow = keyof typeof workflowNames;
export function workflow(value: unknown): Workflow {
  if (typeof value !== 'string' || !Object.hasOwn(workflowNames, value))
    throw new BadRequestException('کار سئو نامعتبر است.');
  return value as Workflow;
}

export function providerOrigin() {
  const url = new URL(process.env.SEO_TOOLS_URL || 'http://127.0.0.1:4311');
  if (
    url.username ||
    url.password ||
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', 'seo-tools'].includes(url.hostname)
      ))
  )
    throw new Error('PROVIDER_ORIGIN_INVALID');
  return url.origin;
}
export async function callRunner(
  endpoint: 'run' | 'run-evidence' | 'compose' | 'configuration',
  body: unknown,
) {
  const token = process.env.SEO_TOOLS_TOKEN;
  if (!token || token.length < 32) throw new Error('SEO_TOOLS_NOT_CONFIGURED');
  const response = await fetch(new URL('/' + endpoint, providerOrigin()), {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(endpoint === 'configuration' ? 2000 : 181000),
    headers: {
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('SEO_TOOLS_HTTP_' + response.status);
  }
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2 * 1024 * 1024) throw new Error('SEO_TOOLS_OVERSIZE');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function monthlyWindows(at: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(at);
  const year = Number(parts.find((p) => p.type === 'year')!.value);
  const month = Number(parts.find((p) => p.type === 'month')!.value) - 1;
  return [1, 2].map((n) => ({
    startDate: new Date(Date.UTC(year, month - n, 1))
      .toISOString()
      .slice(0, 10),
    endDate: new Date(Date.UTC(year, month - n + 1, 0))
      .toISOString()
      .slice(0, 10),
  }));
}

interface SourceRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}
interface Entry {
  provider: string;
  title: string;
  detail: string;
  url?: string;
  data?: Record<string, unknown>;
}
interface Check {
  provider: string;
  status: string;
  at: string;
  count?: number;
  reason?: string;
}
type ToolOutput = {
  usage?: { provider: string; usd: number }[];
  kind: Workflow;
  rows: Entry[];
  providers: Check[];
  checkedAt: string;
};
const allowedProviders = new Set([
  'CrawlSEO',
  'OpenSERP',
  'OpenSEO',
  'SEO Machine',
  'SquirrelScan',
  'BeyondSEO',
  'Google Analytics MCP',
  'Search Console',
  'Rubi',
]);

function decodeOutput(raw: ToolOutput, kind: Workflow) {
  if (
    raw?.kind !== kind ||
    !Array.isArray(raw.rows) ||
    raw.rows.length > 200 ||
    !Array.isArray(raw.providers) ||
    raw.providers.length > 16 ||
    !Number.isFinite(Date.parse(raw.checkedAt))
  )
    throw new Error('PROVIDER_OUTPUT_INVALID');
  for (const r of raw.rows) {
    if (
      !allowedProviders.has(r.provider) ||
      typeof r.title !== 'string' ||
      typeof r.detail !== 'string' ||
      (r.url && (!URL.canParse(r.url) || new URL(r.url).protocol !== 'https:'))
    )
      throw new Error('PROVIDER_OUTPUT_INVALID');
  }
  for (const p of raw.providers)
    if (
      !allowedProviders.has(p.provider) ||
      !['observed', 'not_configured', 'unavailable'].includes(p.status) ||
      !Number.isFinite(Date.parse(p.at))
    )
      throw new Error('PROVIDER_OUTPUT_INVALID');
  if (
    raw.usage &&
    (!Array.isArray(raw.usage) ||
      raw.usage.length > 10 ||
      raw.usage.some(
        (u) =>
          !allowedProviders.has(u.provider) ||
          !Number.isFinite(u.usd) ||
          u.usd < 0,
      ))
  )
    throw new Error('PROVIDER_OUTPUT_INVALID');
  return raw;
}

export async function executeWorkflow(jobs: SeoJobs, job: Job) {
  const cfg = config(job.site),
    kind = workflow(job.payload.kind);
  if (cfg.providerWorkflows !== true) throw new Error('SEO_TOOLS_DISABLED');
  const windows = monthlyWindows(
    new Date(job.created_at),
    cfg.timeZone || 'Asia/Tehran',
  );
  let saved = job.plan?.providers as
    { output: ToolOutput; report?: Record<string, unknown> } | undefined;
  if (!saved) {
    const report =
      kind === 'monthly'
        ? await googleReport(job.site, undefined, windows)
        : undefined;
    if (report?.retryAt && job.attempt < 5)
      return { ...report, verified: false };
    const historical =
      report ||
      (
        await jobs.db.seoJob.findFirst({
          where: {
            site: job.site,
            branch_id: job.branch_id,
            action: 'report',
            state: 'done',
          },
          orderBy: { created_at: 'desc' },
          select: { result: true },
        })
      )?.result;
    const metrics = historical as {
      periods?: {
        startDate: string;
        endDate: string;
        search?: {
          status?: string;
          queryStatus?: string;
          queries?: SourceRow[];
          pages?: SourceRow[];
        };
      }[];
    } | null;
    const search = metrics?.periods?.[0]?.search;
    const before = new Map(
      (metrics?.periods?.[1]?.search?.queries ?? []).map((q) => [
        JSON.stringify(q.keys),
        q.clicks,
      ]),
    );
    const queries = (search?.queries ?? []).slice(0, 100).map((q) => ({
      url: q.keys[0],
      term: q.keys[1],
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: q.ctr,
      position: q.position,
      previousClicks: before.get(JSON.stringify(q.keys)) ?? null,
    }));
    let catalogAvailable = true;
    const items = [
      'keywords',
      'competitors',
      'calendar',
      'links',
      'outreach',
      'refresh',
    ].includes(kind)
      ? await inventory(job.site).catch(() => {
          catalogAvailable = false;
          return [];
        })
      : [];
    const pages = items
      .filter((x) => x.data.state === 'published')
      .slice(0, 50)
      .map((x) => ({
        url: x.url,
        title: x.data.title,
        summary: String(x.data.summary || '').slice(0, 400),
      }));
    const url = publicUrl(
      job.site,
      String(job.payload.url || commerceSites[job.site].origin),
    );
    let endpoint: 'run' | 'run-evidence' = 'run';
    if (['keywords', 'calendar', 'links', 'outreach'].includes(kind)) {
      try {
        await jobs.reserve(job, 'model', cfg.dailyModelLimit ?? 15);
      } catch (error) {
        if (
          kind === 'calendar' ||
          !(error instanceof Error) ||
          error.message !== 'MODEL_BUDGET_EXHAUSTED'
        )
          throw error;
        endpoint = 'run-evidence';
      }
    }
    const analyticsBearer =
      kind === 'monthly' && cfg.ga4PropertyId
        ? await analyticsReadToken(job.site).catch(() => undefined)
        : undefined;
    const output = decodeOutput(
      await callRunner(endpoint, {
        site: job.site,
        brand: {
          nss: 'نیایش سیر سحر',
          ghestiroo: 'قسطی‌رو',
          'jahan-bastan': 'جهان باستان',
        }[job.site],
        kind,
        pages,
        queries,
        ...(kind === 'preflight' && job.payload.stage === 'draft'
          ? { editorial: job.payload.editorial }
          : {}),
        searchStatus: search?.status,
        searchQueryStatus: search?.queryStatus,
        searchPageCount: search?.pages?.length,
        ...(['monitor', 'refresh'].includes(kind)
          ? {
              searchPages: (search?.pages ?? []).slice(0, 100),
              previousSearchPages:
                metrics?.periods?.[1]?.search?.status === 'observed'
                  ? (metrics.periods[1].search.pages ?? []).slice(0, 100)
                  : [],
            }
          : {}),
        searchPeriod: metrics?.periods?.[0]?.endDate,
        url,
        stage: job.payload.stage,
        topic: job.payload.topic,
        periods: windows,
        period:
          kind === 'calendar'
            ? new Intl.DateTimeFormat('en-CA', {
                timeZone: cfg.timeZone || 'Asia/Tehran',
                year: 'numeric',
                month: '2-digit',
              }).format(new Date(job.created_at))
            : windows[0]!.startDate,
        keyEvent: cfg.keyEvent,
        ga4PropertyId: cfg.ga4PropertyId,
        analyticsBearer,
      }),
      kind,
    );
    if (report) {
      const priorities = await jobs.db.$queryRaw<
        { title: string; url: string | null; kind: string; id: string }[]
      >`SELECT DISTINCT ON (o.kind) o.id,o.title,o.url,o.kind FROM seo_observations o JOIN seo_jobs j ON o.job_id=j.id
          WHERE j.site=${job.site} AND j.branch_id=${job.branch_id}::uuid AND o.state<>'done' AND NOT (o.data ? 'check')
          AND o.kind IN ('refresh','technical','links','calendar','keywords') AND o.observed_at < ${job.created_at}
          ORDER BY o.kind,o.observed_at DESC,o.id`;
      const steps: Entry[] = priorities.slice(0, 3).map((p) => ({
        provider: 'Rubi',
        title: workflowNames[p.kind as Workflow],
        detail: p.title,
        ...(p.url ? { url: p.url } : {}),
        data: { observationId: p.id, kind: p.kind },
      }));
      const fallback: Array<[string, string]> = [
        [
          'ارزیابی ورودی ارگانیک',
          'تغییر کلیک و نشست دو ماه را برای صفحات ورودی همین برند بررسی کنید.',
        ],
        [
          'پیگیری صفحات',
          'صفحات دارای افت را در گردش‌کار بازنویسی و ممیزی فنی بررسی کنید.',
        ],
        [
          'بررسی تبدیل',
          'ثبت رویداد موفق را با تیم فروش و تنظیم Property همین برند تطبیق دهید.',
        ],
      ];
      for (const [title, detail] of fallback.slice(0, 3 - steps.length))
        steps.push({
          provider: 'Rubi',
          title,
          detail,
          data: { period: windows[0], recommendation: true },
        });
      output.rows.push(...steps);
    }
    if (kind === 'monitor' || kind === 'outreach') {
      const inspection = await googleInspect(job.site, url);
      if (
        inspection.status === 'observed' &&
        Array.isArray(inspection.referringUrls)
      ) {
        output.rows.push({
          provider: 'Search Console',
          title:
            kind === 'monitor'
              ? 'وضعیت ایندکس این صفحه'
              : 'صفحات ارجاع‌دهنده در گوگل',
          detail:
            kind === 'monitor'
              ? inspection.reply
              : new Intl.ListFormat('fa').format(inspection.referringUrls) ||
                'گوگل برای این آدرس، صفحهٔ ارجاع‌دهندهٔ خارجی گزارش نکرد.',
          url,
          data: {
            source: 'URL Inspection',
            inspectedAt: inspection.checkedAt,
            indexed: inspection.indexed,
            externalReferringUrls: inspection.referringUrls,
            coverage: inspection.coverage,
          },
        });
      }
    }
    if (!catalogAvailable)
      output.providers.push({
        provider: 'Rubi',
        status: 'unavailable',
        at: output.checkedAt,
        reason: 'CATALOG_UNAVAILABLE',
      });
    if (kind === 'preflight' && job.payload.editorial) {
      const e = job.payload.editorial as Record<string, unknown>;
      const missing = ['title', 'body', 'metaTitle', 'metaDescription'].filter(
        (k) => !String(e[k] ?? '').trim(),
      );
      output.rows.unshift({
        provider: 'Rubi',
        title: 'کنترل نسخهٔ پیش‌نویس',
        detail: missing.length
          ? 'فیلدهای خالی: ' + missing.join('، ')
          : 'عنوان، متن و متادیتا در نسخهٔ ثبت‌شده وجود دارد.',
        url,
        data: { version: job.payload.version, missing },
      });
      output.providers.push({
        provider: 'Rubi',
        status: 'observed',
        at: output.checkedAt,
        count: 1,
      });
    }
    saved = { output, ...(report ? { report } : {}) };
    await jobs.checkpoint(job, { ...job.plan, providers: saved });
  }
  const { output, report } = saved;
  const rows: Entry[] = [
    ...output.rows,
    ...output.providers.map((p) => ({
      provider: p.provider,
      title: p.provider,
      detail: p.reason || p.status,
      data: { check: p.status, at: p.at, count: p.count },
    })),
  ];
  const day = new Date(job.created_at).toISOString().slice(0, 10);
  const week = new Date(
    Math.floor((Date.parse(day) + 3 * 86400000) / 604800000) * 604800000 -
      3 * 86400000,
  )
    .toISOString()
    .slice(0, 10);
  const bucket =
    kind === 'monthly' || kind === 'calendar'
      ? windows[0]!.endDate
      : kind === 'preflight'
        ? job.payload.parentJobId || day
        : kind === 'monitor'
          ? day
          : week;
  const digest = (parts: unknown[]) =>
    createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  const records = new Map<string, unknown>();
  for (const r of rows) {
    const key = digest([r.provider, r.title, r.detail, r.url, r.data]);
    const scope = r.data?.check
      ? digest([job.id, key])
      : digest([
          job.site,
          job.branch_id,
          kind,
          bucket,
          r.provider,
          r.url,
          r.data?.query,
          r.data?.target,
          r.data?.rule,
          r.title,
          r.data?.rule ? r.detail : undefined,
        ]);
    records.set(scope, { ...r, key, scope });
  }
  await jobs.db
    .$executeRaw`INSERT INTO seo_observations(job_id,record_key,scope_key,kind,provider,title,detail,url,data,observed_at)
    SELECT j.id,r.key,r.scope,${kind},r.provider,r.title,r.detail,r.url,COALESCE(r.data,'{}'::jsonb),${new Date(output.checkedAt)}
    FROM seo_jobs j CROSS JOIN jsonb_to_recordset(${JSON.stringify([...records.values()])}::jsonb)
    AS r(key text,scope text,provider text,title text,detail text,url text,data jsonb)
    WHERE j.id=${job.id}::uuid AND j.state='running' AND j.attempt=${job.attempt}
    ON CONFLICT(scope_key) DO UPDATE SET job_id=excluded.job_id,record_key=excluded.record_key,
      detail=excluded.detail,data=excluded.data,observed_at=excluded.observed_at
    WHERE excluded.observed_at>=seo_observations.observed_at`;
  if (kind === 'monitor') {
    // Drop bulky replay material only after the new provider job is terminal and 90 days old.
    // Findings, assignments, source dates, and editorial version receipts remain available.
    const cutoff = new Date(+job.created_at - 90 * 86400000);
    await jobs.db
      .$executeRaw`UPDATE seo_jobs SET plan=plan-'providers' WHERE site=${job.site} AND branch_id=${job.branch_id}::uuid
      AND action='toolkit' AND state IN ('done','unverified','attention') AND plan ? 'providers' AND created_at<${cutoff}`;
    await jobs.db
      .$executeRaw`UPDATE seo_observations o SET data=o.data-'response' FROM seo_jobs j
      WHERE j.id=o.job_id AND j.site=${job.site} AND j.branch_id=${job.branch_id}::uuid AND o.observed_at<${cutoff}
      AND o.data ? 'response'`;
  }
  const complete =
    output.providers.length > 0 &&
    output.providers.every((p) => p.status === 'observed');
  return {
    ...report,
    reply: workflowNames[kind],
    providerWorkflow: kind,
    providerChecks: output.providers,
    providerUsage: output.usage ?? [],
    parentJobId: job.payload.parentJobId,
    observationCount: output.rows.length,
    checkedAt: output.checkedAt,
    verified: complete && report?.complete !== false,
  };
}

export async function listObservations(
  jobs: SeoJobs,
  actor: AuthenticatedActor,
  site: CommerceSite,
  rawKind?: string,
) {
  const cfg = authorize(actor, site, 'read'),
    kind = rawKind ? workflow(rawKind) : null;
  const rows = await jobs.db
    .$queryRaw`SELECT o.id,o.job_id,o.kind,o.provider,o.title,o.detail,o.url,o.data,o.observed_at,o.state,o.owner_id,o.due_date
    FROM seo_observations o JOIN seo_jobs j ON j.id=o.job_id
    WHERE j.site=${site} AND j.branch_id=${cfg.branchId}::uuid AND (${kind}::text IS NULL OR o.kind=${kind})
      AND NOT (o.data ? 'check') ORDER BY o.observed_at DESC,o.id LIMIT 120`;
  const health = await jobs.db
    .$queryRaw`SELECT DISTINCT ON (o.provider) o.provider,o.data->>'check' AS status,o.detail,o.observed_at,
    max(o.observed_at) FILTER(WHERE o.data->>'check'='observed') OVER (PARTITION BY o.provider) AS last_success
    FROM seo_observations o JOIN seo_jobs j ON j.id=o.job_id
    WHERE j.site=${site} AND j.branch_id=${cfg.branchId}::uuid AND o.data ? 'check'
    ORDER BY o.provider,o.observed_at DESC, (o.data->>'check'='observed') ASC,o.id`;
  const settings =
    cfg.providerWorkflows === true
      ? await callRunner('configuration', {
          site,
          ga4PropertyId: cfg.ga4PropertyId,
        }).catch(() => null)
      : null;
  const configurations = [...allowedProviders]
    .filter((p) => p !== 'Rubi' && p !== 'Search Console')
    .map((provider) => ({
      provider,
      configured:
        typeof settings?.[provider] === 'boolean'
          ? Boolean(settings[provider])
          : null,
    }));
  return { rows, health, configurations };
}

export async function trackObservation(
  jobs: SeoJobs,
  actor: AuthenticatedActor,
  site: CommerceSite,
  id: string,
  state: unknown,
  due: unknown,
) {
  const cfg = authorize(actor, site, 'draft');
  if (
    !['open', 'in_progress', 'done'].includes(String(state)) ||
    (due != null &&
      (typeof due !== 'string' ||
        !/^\d{4}-\d\d-\d\d$/.test(due) ||
        !Number.isFinite(Date.parse(due)) ||
        new Date(due).toISOString().slice(0, 10) !== due))
  )
    throw new BadRequestException();
  const count = await jobs.db
    .$executeRaw`UPDATE seo_observations o SET state=${String(state)},owner_id=${actor.userId}::uuid,
    due_date=${due == null ? null : String(due)}::date FROM seo_jobs j WHERE o.id=${id}::uuid AND j.id=o.job_id
    AND j.site=${site} AND j.branch_id=${cfg.branchId}::uuid AND NOT (o.data ? 'check')`;
  if (!count) throw new NotFoundException();
  return { id };
}
