import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input } from '@/components/ui/form-controls';
import { commerceWebsites } from '../site-publication-model';
import type {
  JobResult,
  SearchMetricRow,
  SeoCommand,
  SeoJob,
  SeoSite,
} from '../api/seo';

export type Request = Omit<SeoCommand, 'requestId'>;
export const providerStatus: Record<string, string> = {
  observed: 'داده دریافت شد',
  not_configured: 'اتصال تنظیم نشده',
  unavailable: 'داده در دسترس نبود',
};
export const states: Record<string, string> = {
  queued: 'در صف',
  running: 'در حال اجرا',
  review: 'آمادهٔ بازبینی',
  done: 'انجام شد',
  attention: 'نیازمند رسیدگی',
  unverified: 'تأیید عمومی در انتظار',
};
const fields: Record<string, string> = {
  title: 'عنوان',
  summary: 'خلاصه',
  body: 'متن',
  metaTitle: 'عنوان سئو',
  metaDescription: 'توضیح سئو',
};
function websiteUrl(site: SeoSite, raw?: string) {
  if (!raw) return null;
  const origin = commerceWebsites.find((s) => s.code === site.site)?.url;
  if (!origin) return null;
  try {
    const u = new URL(raw, origin);
    return u.origin === origin && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
type LinkFinding = { url: string; issue: string; target?: string };

export function linkResolutionCommand(
  site: SeoSite,
  jobId: string,
  finding: LinkFinding,
  input: string,
): Request | null {
  const raw = input.trim();
  if (
    !site.capabilities.includes('draft') ||
    !finding.target ||
    !['broken_link', 'permanent_redirect'].includes(finding.issue) ||
    !/^(?:https:\/\/|\/(?!\/))/i.test(raw)
  )
    return null;
  const url = websiteUrl(site, raw);
  if (
    !url ||
    new URL(url).search ||
    new URL(url).hash ||
    url === websiteUrl(site, finding.target)
  )
    return null;
  return {
    action: 'resolveLink',
    message: 'پیش‌نمایش اصلاح لینک',
    sourceJobId: jobId,
    url: finding.url,
    fromUrl: finding.target,
    toUrl: url,
  };
}

function LinkResolution({
  site,
  jobId,
  finding,
  busy,
  submit,
}: {
  site: SeoSite;
  jobId: string;
  finding: LinkFinding;
  busy: boolean;
  submit: (v: Request) => void;
}) {
  const id = useId();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className="my-2 grid gap-2 rounded-lg border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const request = linkResolutionCommand(site, jobId, finding, input);
        if (!request) {
          setError('یک آدرس عمومی متفاوت از همین سایت وارد کنید.');
          return;
        }
        setError('');
        submit(request);
      }}
    >
      <FormField id={id} label="آدرس جایگزین در همین سایت" error={error}>
        <Input
          id={id}
          dir="ltr"
          inputMode="url"
          required
          maxLength={2000}
          aria-invalid={Boolean(error)}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError('');
          }}
        />
      </FormField>
      <Button
        className="justify-self-start"
        variant="outline"
        type="submit"
        disabled={busy || !input.trim()}
      >
        پیش‌نمایش اصلاح
      </Button>
    </form>
  );
}
function SiteLink({
  site,
  raw,
  label,
}: {
  site: SeoSite;
  raw: string;
  label?: string;
}) {
  const url = websiteUrl(site, raw);
  return url ? (
    <a
      className="break-all text-primary underline"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      {label ?? url}
    </a>
  ) : (
    <span className="break-all">{raw}</span>
  );
}
const fa = (value: number) => value.toLocaleString('fa-IR');
const date = (value: string) => new Date(value).toLocaleString('fa-IR');
const outcome = (status?: string) =>
  status === 'observed' ? 'ثبت شد' : 'تأیید نشده';

function SearchRows({
  site,
  rows,
  label,
}: {
  site: SeoSite;
  rows: SearchMetricRow[];
  label: string;
}) {
  const [shown, setShown] = useState(false);
  const [limit, setLimit] = useState(20);
  if (!rows.length) return null;
  return (
    <details onToggle={(e) => setShown(e.currentTarget.open)}>
      <summary>
        {label} ({fa(rows.length)})
      </summary>
      {shown && (
        <div className="grid gap-2 p-2">
          {rows.slice(0, limit).map((row, i) => (
            <div key={i}>
              <SiteLink site={site} raw={row.keys[0] ?? ''} />
              {row.keys[1] && <span> · {row.keys[1]}</span>}
              <p>
                کلیک {fa(row.clicks)} · نمایش {fa(row.impressions)}
                {row.ctr != null &&
                  ' · نرخ کلیک ' +
                    row.ctr.toLocaleString('fa-IR', {
                      style: 'percent',
                      maximumFractionDigits: 2,
                    })}
                {row.position != null &&
                  ' · میانگین جایگاه ' +
                    row.position.toLocaleString('fa-IR', {
                      maximumFractionDigits: 2,
                    })}
              </p>
            </div>
          ))}
          {rows.length > limit && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setLimit((n) => n + 20)}
            >
              نمایش بیشتر
            </Button>
          )}
        </div>
      )}
    </details>
  );
}

function MonthlyChange({
  periods,
}: {
  periods: NonNullable<JobResult['periods']>;
}) {
  if (periods.length !== 2) return null;
  const [current, previous] = periods.map((p) => ({
    clicks:
      p.search?.status === 'observed' && !p.search.limited
        ? p.search.pages?.reduce((n, r) => n + r.clicks, 0)
        : undefined,
    visits:
      p.analytics?.status === 'observed' && !p.analytics.sessions?.limited
        ? p.analytics.sessions?.rows.reduce((n, r) => n + r.value, 0)
        : undefined,
    events:
      p.analytics?.keyEvents?.status === 'observed' &&
      !p.analytics.keyEvents.limited
        ? p.analytics.keyEvents.rows?.reduce((n, r) => n + r.value, 0)
        : undefined,
  }));
  function delta(k: 'clicks' | 'visits' | 'events') {
    const a = current?.[k],
      b = previous?.[k];
    return typeof a === 'number' && typeof b === 'number'
      ? (a > b ? '+' : '') + fa(a - b)
      : 'نامشخص';
  }
  return (
    <p>
      تغییر نسبت به ماه قبل · کلیک <bdi>{delta('clicks')}</bdi> · نشست ارگانیک{' '}
      <bdi>{delta('visits')}</bdi> · رویداد موفق <bdi>{delta('events')}</bdi>
    </p>
  );
}
export function SeoJobCard({
  site,
  job,
  busy,
  submit,
  select,
}: {
  site: SeoSite;
  job: SeoJob;
  busy: boolean;
  submit: (v: Request) => void;
  select: (j: SeoJob) => void;
}) {
  const r = job.result;
  const item = r?.item;
  const allowed = (c: string) => site.capabilities.includes(c);
  const base = { sourceJobId: job.id, expectedVersion: item?.version ?? '' };
  const repairs = r?.repairs ?? Object.values(r?.evidence?.repairs ?? {});
  const plan = r?.technical;
  const searchProperty = r?.periods?.find(
    (p) => p.search?.queryStatus === 'unavailable',
  )?.search?.searchConsoleProperty;
  return (
    <article className="grid gap-3 rounded-xl border border-border bg-surface p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{job.message || 'عملیات مدیریت سئو'}</h3>
        <span className="text-xs text-muted-foreground">
          {date(job.created_at)} ·{' '}
          {r?.providerWorkflow && job.state === 'unverified'
            ? 'بخشی از داده‌ها در دسترس نیست'
            : (states[job.state] ?? job.state)}
        </span>
      </header>
      {r?.reply && <p className="whitespace-pre-line text-sm">{r.reply}</p>}
      {r?.modelUsage && (
        <p>
          هزینهٔ ثبت‌شدهٔ نویسنده · <bdi>{r.modelUsage.usd} USD</bdi>
        </p>
      )}
      {r?.providerUsage?.map((u) => (
        <p key={u.provider}>
          هزینهٔ ثبت‌شدهٔ {u.provider} · <bdi>{u.usd} USD</bdi>
        </p>
      ))}
      {job.qa && (
        <details>
          <summary>کنترل کیفیت این نسخه</summary>
          <p>
            {job.qa.state === 'unverified'
              ? 'بخشی از بررسی انجام نشد'
              : states[job.qa.state] || job.qa.state}{' '}
            · {job.qa.result?.observationCount ?? 0} یافته
          </p>
          <ul>
            {job.qa.result?.providerChecks?.map((check, i) => (
              <li key={i}>
                {check.provider} · {providerStatus[check.status]} {check.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      {r?.providerWorkflow && (
        <details>
          <summary>نتایج ابزارها · {r.observationCount ?? 0} مورد</summary>
          <ul>
            {r.providerChecks?.map((check, i) => (
              <li key={check.provider + i}>
                <bdi>{check.provider}</bdi> ·{' '}
                {providerStatus[check.status] || check.status}{' '}
                {check.reason && <bdi>({check.reason})</bdi>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {r?.checkedAt && (
        <p className="text-sm">آخرین بررسی · {date(r.checkedAt)}</p>
      )}
      {r?.retryAt && (
        <p className="text-sm">زمان تلاش بعدی · {date(r.retryAt)}</p>
      )}
      {r?.pageLimitReached && <p>خزش به سقف تعداد صفحات این نوبت رسید.</p>}
      {!!r?.inconclusiveLinks && (
        <p>لینک‌های بررسی‌نشده یا نامشخص · {fa(r.inconclusiveLinks)}</p>
      )}
      {r?.sitemap && (
        <p>
          {r.sitemap.reply} <SiteLink site={site} raw={r.sitemap.url} />
        </p>
      )}
      {job.error && (
        <p className="text-sm text-destructive">
          پیگیری خطا: <bdi>{job.error}</bdi>
        </p>
      )}
      {item && (
        <div className="grid gap-2 rounded-lg bg-muted/40 p-3">
          <strong>{String(item.data.title ?? item.resourceId)}</strong>
          {r?.reviewable && <p className="text-sm">پیش‌نمایش {site.name}</p>}
          {r?.verified === true && item.data.state === 'published' && (
            <SiteLink
              site={site}
              raw={item.url}
              label="باز کردن صفحهٔ تأییدشده"
            />
          )}
          {r?.verified === false && (
            <span className="text-sm">
              نتیجهٔ بررسی عمومی هنوز تأیید نشده است.
            </span>
          )}
          <details open={r?.reviewable === true}>
            <summary>متن و تغییرات</summary>
            <dl className="mt-2 grid gap-2">
              {Object.entries(fields)
                .filter(([f]) => typeof item.data[f] === 'string')
                .map(([f, label]) => (
                  <div key={f}>
                    <dt className="font-semibold">{label}</dt>
                    {r?.before &&
                      r.before.data[f] !== item.data[f] &&
                      typeof r.before.data[f] === 'string' && (
                        <dd className="whitespace-pre-wrap break-words text-muted-foreground">
                          پیش از تغییر: {String(r.before.data[f])}
                        </dd>
                      )}
                    <dd className="whitespace-pre-wrap break-words">
                      {String(item.data[f])}
                    </dd>
                  </div>
                ))}
            </dl>
          </details>
          <div className="flex flex-wrap gap-2">
            {r?.reviewable && (allowed('draft') || allowed('publish')) && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => select(job)}
              >
                ادامهٔ گفت‌وگو دربارهٔ این نسخه
              </Button>
            )}
            {r?.reviewable && allowed('publish') && (
              <Button
                type="button"
                disabled={busy || site.paused}
                onClick={() =>
                  submit({
                    ...base,
                    action: 'publish',
                    message: 'تأیید و انتشار نسخهٔ بازبینی‌شده',
                  })
                }
              >
                تأیید و انتشار برای {site.name}
              </Button>
            )}
            {r?.changeId && allowed('rollback') && (
              <Button
                type="button"
                variant="outline"
                disabled={busy || site.paused}
                onClick={() =>
                  submit({
                    ...base,
                    action: 'rollback',
                    message: 'بازگردانی تغییر منتخب',
                  })
                }
              >
                بازگردانی این تغییر
              </Button>
            )}
          </div>
        </div>
      )}
      {!!r?.researchSources?.length && (
        <section>
          <h4>منابع تحقیق مقاله</h4>
          <ul>
            {r.researchSources.map((ref) => (
              <li key={ref.id}>
                [{ref.id}]{' '}
                <a
                  href={ref.url.startsWith('https://') ? ref.url : undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  {ref.title}
                </a>
                {' · '}
                <bdi>{ref.publisher}</bdi>
                {' · '}
                <time dateTime={ref.checkedAt}>
                  {ref.checkedAt.slice(0, 10)}
                </time>
                <blockquote dir="auto">{ref.quote}</blockquote>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!r?.sources?.length && (
        <details>
          <summary>منابع نوشته</summary>
          <ul className="grid gap-1">
            {r.sources.map((s, i) => (
              <li key={i}>
                <SiteLink site={site} raw={s} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!r?.findings?.length && (
        <details>
          <summary>یافته‌ها ({fa(r.findings.length)})</summary>
          <ul>
            {r.findings.map((f, i) => (
              <li key={i}>
                <SiteLink site={site} raw={f.url} /> · <bdi>{f.issue}</bdi>
                {f.target && (
                  <>
                    {' '}
                    · <SiteLink site={site} raw={f.target} />
                  </>
                )}
                {allowed('draft') &&
                  f.target &&
                  ['broken_link', 'permanent_redirect'].includes(f.issue) &&
                  !repairs.some(
                    (repair) =>
                      repair.url === f.url &&
                      repair.newVersion &&
                      repair.replacements?.some(
                        (link) => link.from === f.target,
                      ),
                  ) && (
                    <LinkResolution
                      site={site}
                      jobId={job.id}
                      finding={f}
                      busy={busy}
                      submit={submit}
                    />
                  )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {!!repairs.length && (
        <details>
          <summary>اصلاحات انجام‌شده</summary>
          {repairs.map((repair) => (
            <div key={repair.resourceId} className="my-2 grid gap-1">
              <SiteLink site={site} raw={repair.url} />
              {repair.replacements?.map((link, i) => (
                <div key={i} className="break-all text-sm">
                  <del>{link.from}</del> ← {link.to}
                </div>
              ))}
              <span>
                {repair.verified
                  ? 'اصلاح روی سایت بررسی شد'
                  : 'تأیید عمومی در انتظار'}
              </span>
              {repair.newVersion && allowed('rollback') && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || site.paused}
                  onClick={() =>
                    submit({
                      action: 'rollback',
                      sourceJobId: job.id,
                      resourceId: repair.resourceId,
                      expectedVersion: repair.newVersion!,
                      message: 'بازگردانی اصلاح لینک',
                    })
                  }
                >
                  بازگردانی اصلاح این صفحه
                </Button>
              )}
            </div>
          ))}
        </details>
      )}
      {!!r?.observations?.length && (
        <ul className="grid gap-2">
          {r.observations.map((o, i) => (
            <li key={i}>
              <SiteLink site={site} raw={o.url} /> · {o.reply}{' '}
              {o.checkedAt && date(o.checkedAt)}
              {o.coverage && (
                <p>
                  پوشش گوگل · <bdi>{o.coverage}</bdi>
                </p>
              )}
              {o.lastCrawlTime && <p>آخرین خزش · {date(o.lastCrawlTime)}</p>}
              {o.googleCanonical && (
                <p>
                  آدرس مرجع گوگل ·{' '}
                  <SiteLink site={site} raw={o.googleCanonical} />
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {r?.periods && (
        <div className="text-sm">
          <p>منابع · Google Search Console و GA4</p>
          {searchProperty && (
            <p>
              جزئیات عبارت‌های جست‌وجو در{' '}
              <a
                className="text-primary underline"
                href={
                  'https://search.google.com/search-console/performance/search-analytics?resource_id=' +
                  encodeURIComponent(searchProperty)
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                گزارش عملکرد در سرچ کنسول
              </a>{' '}
              در دسترس است.
            </p>
          )}
          {r.providerWorkflow === 'monthly' && (
            <MonthlyChange periods={r.periods} />
          )}
          {r.sourceDelayDays !== undefined && (
            <p>فاصلهٔ انتهای بازه تا امروز · {fa(r.sourceDelayDays)} روز</p>
          )}
          {!!r.changed?.length && (
            <details>
              <summary>صفحات تغییرکرده</summary>
              <ul>
                {r.changed.map((change, i) => (
                  <li key={i}>
                    <SiteLink site={site} raw={change.url} /> ·{' '}
                    {date(change.at)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      {r?.periods?.map((p) => (
        <section
          key={p.startDate}
          className="rounded-lg border border-border p-3 text-sm"
        >
          <strong>
            <bdi>
              {p.startDate} – {p.endDate}
            </bdi>
          </strong>
          <p>
            کلیک و نمایش جست‌وجو:{' '}
            {p.search?.status === 'observed' && p.search.pages
              ? fa(p.search.pages.reduce((s, row) => s + row.clicks, 0)) +
                ' / ' +
                fa(p.search.pages.reduce((s, row) => s + row.impressions, 0))
              : outcome(p.search?.status)}
          </p>
          {p.search?.pages && (
            <SearchRows
              site={site}
              rows={p.search.pages}
              label="صفحات جست‌وجو"
            />
          )}
          {p.search?.queries && (
            <SearchRows
              site={site}
              rows={p.search.queries}
              label="عبارت‌های جست‌وجو"
            />
          )}
          {(p.search?.limited ||
            p.analytics?.sessions?.limited ||
            p.analytics?.keyEvents?.limited) && (
            <p>
              مجموع‌ها بر پایهٔ ردیف‌های دریافتی هستند. تعداد ردیف‌های این بازه
              به سقف گزارش رسیده است.
            </p>
          )}
          <p>
            نشست ورودی طبیعی:{' '}
            {p.analytics?.sessions?.rows
              ? fa(
                  p.analytics.sessions.rows.reduce(
                    (s, row) => s + row.value,
                    0,
                  ),
                )
              : outcome(p.analytics?.status)}
          </p>
          <p>
            رویداد کلیدی {p.analytics?.keyEvents?.event}:{' '}
            {p.analytics?.keyEvents?.status === 'observed' &&
            p.analytics.keyEvents.rows
              ? fa(
                  p.analytics.keyEvents.rows.reduce(
                    (s, row) => s + row.value,
                    0,
                  ),
                )
              : 'تأیید نشده'}
          </p>
        </section>
      ))}
      {plan && (
        <div className="grid gap-2">
          <details open>
            <summary>
              تغییر فنی پیشنهادی · <bdi>{plan.path}</bdi>
            </summary>
            <pre
              dir="ltr"
              className="max-h-80 overflow-auto rounded-lg bg-muted p-3 text-left text-xs"
            >
              {plan.diff}
            </pre>
          </details>
          {!r?.pr && allowed('manage') && (
            <Button
              type="button"
              disabled={busy || site.paused}
              onClick={() =>
                submit({
                  action: 'approveTechnical',
                  message: 'تأیید ایجاد درخواست تغییر فنی',
                  sourceJobId: job.id,
                  expectedVersion: plan.baseSha,
                })
              }
            >
              تأیید و ساخت درخواست تغییر
            </Button>
          )}
          {r?.pr && allowed('read') && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                submit({
                  action: 'verifyTechnical',
                  message: 'بررسی آزمون‌ها و نسخهٔ مستقر',
                  sourceJobId: job.id,
                  expectedVersion: plan.baseSha,
                })
              }
            >
              بررسی نتیجهٔ استقرار
            </Button>
          )}
        </div>
      )}
      {r?.pr?.url?.startsWith('https://github.com/') && (
        <a
          href={r.pr.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline"
        >
          مشاهدهٔ درخواست تغییر در مخزن
        </a>
      )}
      {r?.ci && (
        <p>
          وضعیت آزمون‌ها: <bdi>{r.ci}</bdi> ·{' '}
          {r.verified ? 'استقرار تأیید شد' : 'در انتظار تأیید استقرار'}
        </p>
      )}
    </article>
  );
}
