'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Globe2,
  CheckCircle2,
  History,
  Settings2,
  MessagesSquare,
  Inbox,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Textarea } from '@/components/ui/form-controls';
import { Alert, EmptyState, Skeleton } from '@/components/ui/surfaces';
import {
  chatCommand,
  seoApi,
  type SeoJob,
  type SeoSite,
  type TechnicalKind,
} from '../api/seo';
import { IntegrationsApiError } from '../api/client';
import { commerceWebsites } from '../site-publication-model';
import { ProviderWorkspace } from './seo-provider-workspace';
import { SeoJobCard, states, type Request } from './seo-job-card';

function message(error: unknown) {
  return error instanceof Error ? error.message : 'دریافت اطلاعات ناموفق بود.';
}
const lostAccess = (error: unknown) =>
  error instanceof IntegrationsApiError && [401, 403].includes(error.status);
export function SeoWorkspace({ onBack }: { onBack: () => void }) {
  const [sites, setSites] = useState<SeoSite[] | null>(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const control = new AbortController();
    seoApi
      .sites(control.signal)
      .then((result) => {
        if (control.signal.aborted) return;
        setSites(result.sites);
        setError('');
        setSelected((current) =>
          result.sites.some((s) => s.site === current)
            ? current
            : (result.sites[0]?.site ?? ''),
        );
      })
      .catch((e) => {
        if (control.signal.aborted) return;
        if (lostAccess(e)) {
          setSites([]);
          setSelected('');
        }
        setError(message(e));
      });
    return () => control.abort();
  }, [refresh]);
  const active = sites?.find((s) => s.site === selected);
  return (
    <main className="grid gap-5" dir="rtl">
      <header className="grid gap-5 rounded-3xl bg-teal-950 px-6 py-6 text-white sm:px-9">
        <Button
          className="justify-self-start !border-white/30 !bg-transparent !text-white"
          variant="outline"
          type="button"
          onClick={onBack}
        >
          بازگشت به یکپارچه‌سازی‌ها
        </Button>
        <h1 className="text-3xl font-bold">مدیریت سئو</h1>
      </header>
      {error && (
        <Alert title={error} tone="error">
          <Button type="button" onClick={() => setRefresh((i) => i + 1)}>
            تلاش دوباره
          </Button>
        </Alert>
      )}
      {sites === null && !error && <Skeleton className="h-28" />}
      {sites?.length === 0 && (
        <EmptyState
          title="سایت در دسترس نیست"
          description="اتصال سئو و دسترسی شعبه را بررسی کنید."
        />
      )}
      {sites && sites.length > 0 && (
        <div
          role="group"
          aria-label="انتخاب سایت برای مدیریت"
          className="grid gap-2 sm:grid-cols-3"
        >
          {sites.map((brand) => (
            <button
              type="button"
              key={brand.site}
              aria-pressed={brand.site === selected}
              onClick={() => setSelected(brand.site)}
              className="flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-surface p-4 text-start aria-pressed:border-teal-600 aria-pressed:ring-1 aria-pressed:ring-teal-600"
            >
              <Globe2 size={22} aria-hidden="true" />
              <span className="grid min-w-0 flex-1">
                <strong>{brand.name}</strong>
                <bdi className="truncate text-sm opacity-70">
                  {commerceWebsites
                    .find((w) => w.code === brand.site)
                    ?.url.replace(/^https?:\/\//, '')}
                </bdi>
              </span>
              {brand.site === selected && (
                <CheckCircle2 size={18} aria-hidden="true" />
              )}
            </button>
          ))}
        </div>
      )}
      {active && (
        <SiteChat
          key={active.site}
          site={active}
          refreshSites={() => setRefresh((i) => i + 1)}
        />
      )}
    </main>
  );
}

function ConnectionReadiness({
  site,
  refresh,
}: {
  site: SeoSite;
  refresh: () => void;
}) {
  const ready = site.readiness;
  const settings = ready
    ? [
        { name: 'رابط محتوای سایت', configured: ready.adapterConfigured },
        { name: 'سرویس تولید محتوا', configured: ready.modelConfigured },
        {
          name: 'دارایی و اعتبارنامهٔ سرچ کنسول',
          configured: ready.searchConfigured,
        },
        {
          name: 'دارایی و اعتبارنامهٔ GA4',
          configured: ready.analyticsConfigured,
        },
      ]
    : [];
  const issueCount =
    settings.filter((s) => !s.configured).length +
    (ready && !ready.catalogCurrent ? 1 : 0);
  return (
    <details className="rounded-xl border border-border p-3">
      <summary>
        وضعیت اتصال {site.name}
        {issueCount > 0
          ? ' · ' + issueCount.toLocaleString('fa-IR') + ' مورد نیازمند بررسی'
          : ''}
      </summary>
      <div className="mt-3 grid gap-2 text-sm">
        {ready ? (
          <>
            <dl className="grid gap-1">
              {settings.map((setting) => (
                <div key={setting.name} className="flex flex-wrap gap-2">
                  <dt>{setting.name}</dt>
                  <dd>
                    {setting.configured ? 'پیکربندی شده' : 'پیکربندی ناقص'}
                  </dd>
                </div>
              ))}
            </dl>
            <strong>آخرین تحویل ثبت‌شده در روبی</strong>
            <p>
              {ready.catalogCurrent
                ? 'تحویل آخرین نسخه ثبت شده است.'
                : ready.deliveredAt
                  ? 'تحویل نسخهٔ جاری تأیید نشده است.'
                  : 'رسید تحویل هنوز ثبت نشده است.'}
            </p>
            {ready.deliveredAt && ready.deliveredRevision && (
              <p>
                نسخهٔ تحویل‌شده · <bdi>{ready.deliveredRevision}</bdi>
              </p>
            )}
            {ready.deliveredAt && (
              <p>
                زمان تحویل ·{' '}
                <time dateTime={ready.deliveredAt}>
                  {new Date(ready.deliveredAt).toLocaleString('fa-IR')}
                </time>
              </p>
            )}
          </>
        ) : (
          <p>وضعیت پیکربندی و رسید تحویل در دسترس نیست.</p>
        )}
        <Button
          className="justify-self-start"
          variant="outline"
          type="button"
          onClick={refresh}
        >
          بازخوانی وضعیت اتصال
        </Button>
      </div>
    </details>
  );
}

export function recentSeoTasks(jobs: SeoJob[], state: string) {
  return jobs.slice(0, 10).filter((job) => !state || job.state === state);
}

export function SiteChat({
  site,
  refreshSites,
}: {
  site: SeoSite;
  refreshSites: () => void;
}) {
  const [jobs, setJobs] = useState<SeoJob[] | null>(null);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const [status, setStatus] = useState('');
  const [submittedJobId, setSubmittedJobId] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [prompt, setPrompt] = useState('');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState<TechnicalKind>('robots_sitemap');
  const [sourceId, setSourceId] = useState('');
  const [panel, setPanel] = useState<
    'desk' | 'review' | 'history' | 'settings'
  >('desk');
  const [filter, setFilter] = useState('');
  const composer = useRef<HTMLTextAreaElement>(null);
  const lock = useRef(false);
  const retry = useRef<{ input: string; id: string } | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const control = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      let delay = 15000;
      try {
        const { jobs: rows } = await seoApi.jobs(site.site, control.signal);
        if (control.signal.aborted) return;
        setJobs(rows);
        setReadError('');
        if (rows.some((j) => ['queued', 'running'].includes(j.state)))
          delay = 3000;
      } catch (e) {
        if (control.signal.aborted) return;
        if (lostAccess(e)) {
          setJobs([]);
          setSubmittedJobId('');
          setSourceId('');
          setPrompt('');
          retry.current = null;
        }
        setReadError(message(e));
      }
      if (!control.signal.aborted) timer = setTimeout(() => void read(), delay);
    }
    void read();
    return () => {
      control.abort();
      clearTimeout(timer);
    };
  }, [site.site, tick]);
  const can = (cap: string) => site.capabilities.includes(cap);
  const domain = commerceWebsites.find((w) => w.code === site.site)?.url;
  const filteredJobs = jobs && recentSeoTasks(jobs, filter);
  const submittedJob = jobs?.find((job) => job.id === submittedJobId);
  const source = jobs?.find((j) => j.id === sourceId && j.result?.reviewable);
  async function submit(input: Request) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError('');
    setStatus('');
    const fingerprint = JSON.stringify(input);
    if (retry.current?.input !== fingerprint)
      retry.current = { input: fingerprint, id: crypto.randomUUID() };
    try {
      const { id } = await seoApi.enqueue(site.site, {
        ...input,
        requestId: retry.current.id,
      });
      if (!mounted.current) return false;
      retry.current = null;
      setSubmittedJobId(id);
      setTick((i) => i + 1);
      setStatus('درخواست برای ' + site.name + ' ثبت شد.');
      return true;
    } catch (e) {
      if (mounted.current) setError(message(e));
      return false;
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function togglePause() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await seoApi.pause(site.site, !site.paused);
      if (mounted.current) {
        refreshSites();
        setStatus('تنظیم نوشتن ذخیره شد.');
      }
    } catch (e) {
      if (mounted.current) setError(message(e));
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function choose(job: SeoJob) {
    setSourceId(job.id);
    setPanel('desk');
    requestAnimationFrame(() => composer.current?.focus());
  }
  const fieldClass = 'min-h-11 rounded-xl border border-input bg-surface px-3';
  return (
    <div className="grid gap-4">
      <nav
        aria-label="مدیریت سئو"
        className="flex flex-wrap gap-1 border-b border-border pb-2"
      >
        {(
          [
            { id: 'desk', label: 'میز کار', Icon: MessagesSquare },
            { id: 'review', label: 'صف بازبینی', Icon: Inbox },
            { id: 'history', label: 'تاریخچهٔ گفت‌وگو', Icon: History },
            { id: 'settings', label: 'ابزارهای سایت', Icon: Settings2 },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={panel === id}
            onClick={() => setPanel(id)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold aria-pressed:bg-teal-950 aria-pressed:text-white"
          >
            <Icon size={16} aria-hidden="true" />
            {label}
            {id === 'review' && jobs && (
              <span>
                {jobs
                  .filter((j) => j.state === 'review')
                  .length.toLocaleString('fa-IR')}
              </span>
            )}
          </button>
        ))}
      </nav>
      {error && <Alert title={error} tone="error" />}
      <p role="status" className="text-sm empty:hidden">
        {status}
      </p>
      <div hidden={panel !== 'desk'}>
        <div className="grid gap-4">
          {site.providerWorkflows && (
            <ProviderWorkspace
              key={site.site}
              site={site}
              busy={busy}
              submit={submit}
              selectJob={choose}
              refreshKey={
                jobs
                  ?.filter((j) => j.action === 'toolkit')
                  .slice(0, 12)
                  .map((j) => j.id + j.state)
                  .join('|') || ''
              }
            />
          )}
          <form
            className="grid gap-3 rounded-3xl border border-border border-s-4 border-s-teal-600 bg-surface p-5 sm:p-7"
            onSubmit={async (e) => {
              e.preventDefault();
              const text = prompt.trim();
              if (!text || busy) return;
              try {
                if (await submit(chatCommand(text, site, sourceId, jobs))) {
                  setPrompt('');
                  setSourceId('');
                }
              } catch (err) {
                setError(message(err));
              }
            }}
          >
            {sourceId && (
              <div className="flex items-center gap-2 text-sm">
                <span>
                  در پاسخ به:{' '}
                  {String(source?.result?.item?.data.title ?? 'نسخهٔ قبلی')}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setSourceId('')}
                >
                  پاک‌کردن زمینه
                </Button>
              </div>
            )}
            <FormField id="seo-chat" label={'پیام به دستیار ' + site.name}>
              <Textarea
                id="seo-chat"
                ref={composer}
                value={prompt}
                maxLength={4000}
                disabled={busy}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="درخواست یا سؤال خود را بنویسید."
              />
            </FormField>
            <Button
              type="submit"
              className="justify-self-start"
              disabled={busy || !prompt.trim()}
            >
              ارسال پیام
            </Button>
            {can('draft') && !sourceId && (
              <Button
                type="button"
                className="justify-self-start"
                variant="outline"
                disabled={busy || site.paused || !prompt.trim()}
                onClick={async () => {
                  if (
                    await submit({ action: 'compose', message: prompt.trim() })
                  )
                    setPrompt('');
                }}
              >
                تحقیق و تهیه پیش‌نویس از روی موضوع
              </Button>
            )}
          </form>
          {submittedJobId && (
            <section aria-label="نتیجهٔ درخواست ثبت‌شده">
              <h2 className="mb-2 font-semibold">نتیجهٔ درخواست ثبت‌شده</h2>
              {submittedJob ? (
                <SeoJobCard
                  job={submittedJob}
                  site={site}
                  busy={busy}
                  select={choose}
                  submit={(v) => void submit(v)}
                />
              ) : readError ? (
                <Alert tone="error" title={readError} />
              ) : (
                <p role="status">در حال دریافت وضعیت درخواست…</p>
              )}
            </section>
          )}
        </div>
      </div>
      <div hidden={panel !== 'settings'}>
        <section className="grid gap-4 rounded-3xl border border-border bg-surface p-5">
          {' '}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>
              {site.name}{' '}
              {domain && (
                <>
                  · <bdi>{new URL(domain).hostname}</bdi>{' '}
                </>
              )}
              · {site.paused ? 'نوشتن متوقف است' : 'نوشتن فعال است'}
            </strong>
            {can('manage') && (
              <Button
                variant="outline"
                type="button"
                disabled={busy}
                onClick={() => void togglePause()}
              >
                {site.paused ? 'فعال‌سازی نوشتن' : 'توقف نوشتن این سایت'}
              </Button>
            )}
          </div>
          <ConnectionReadiness site={site} refresh={refreshSites} />
          <details className="rounded-xl border border-border p-3">
            <summary>ابزارهای سایت</summary>
            <div className="mt-3 grid gap-3">
              <div className="flex flex-wrap gap-2">
                {can('read') && (
                  <Button
                    variant="outline"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void submit({
                        action: 'audit',
                        message: 'بررسی صفحات و لینک‌های سایت',
                      })
                    }
                  >
                    بررسی صفحات
                  </Button>
                )}
                <Button
                  variant="outline"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void submit({
                      action: 'report',
                      message: 'گزارش عملکرد سایت',
                    })
                  }
                >
                  گزارش سرچ کنسول و آنالیتیکس
                </Button>
              </div>
              <FormField id="seo-url" label="آدرس صفحه برای بررسی">
                <Input
                  dir="ltr"
                  id="seo-url"
                  type="url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </FormField>
              <Button
                variant="outline"
                className="justify-self-start"
                type="button"
                disabled={busy || !url.trim()}
                onClick={() =>
                  void submit({
                    action: 'inspect',
                    url: url.trim(),
                    message: 'بررسی ایندکس این آدرس در گوگل',
                  })
                }
              >
                بررسی ایندکس
              </Button>
              {can('manage') && (
                <div className="flex flex-wrap items-end gap-2">
                  <FormField id="seo-technical" label="نوع اصلاح فنی">
                    <select
                      id="seo-technical"
                      className={fieldClass}
                      value={kind}
                      onChange={(e) => setKind(e.target.value as TechnicalKind)}
                    >
                      <option value="robots_sitemap">
                        معرفی نقشه در robots.txt
                      </option>
                      <option value="article_canonical">آدرس مرجع مقاله</option>
                      {site.site === 'jahan-bastan' && (
                        <option value="sitemap_completeness">
                          کامل‌بودن نقشهٔ سایت
                        </option>
                      )}
                    </select>
                  </FormField>
                  <Button
                    variant="outline"
                    type="button"
                    disabled={
                      busy || (kind !== 'robots_sitemap' && !url.trim())
                    }
                    onClick={() =>
                      void submit({
                        action: 'technical',
                        kind,
                        ...(url.trim() ? { url: url.trim() } : {}),
                        message: 'تهیهٔ پیشنهاد تغییر فنی',
                      })
                    }
                  >
                    تهیهٔ پیشنهاد فنی
                  </Button>
                </div>
              )}
            </div>
          </details>
        </section>
      </div>
      {panel === 'review' && (
        <section className="grid gap-3">
          <h2 className="text-xl font-bold">صف بازبینی</h2>
          {readError && <Alert tone="error" title={readError} />}
          {jobs === null && !readError && <Skeleton className="h-24" />}
          {jobs && !jobs.some((j) => j.state === 'review') && (
            <p>کاری در انتظار بازبینی نیست.</p>
          )}
          {jobs
            ?.filter((j) => j.state === 'review')
            .map((job) => (
              <SeoJobCard
                key={job.id}
                site={site}
                job={job}
                busy={busy}
                select={choose}
                submit={(v) => void submit(v)}
              />
            ))}{' '}
        </section>
      )}
      {panel === 'history' && (
        <section
          aria-label="تاریخچهٔ گفت‌وگو"
          className="grid gap-3 rounded-xl border border-border p-4"
        >
          <h3 className="font-semibold">تاریخچهٔ گفت‌وگو</h3>
          {!!jobs?.length && (
            <FormField id="seo-status" label="فیلتر وضعیت کارها">
              <select
                id="seo-status"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                }}
                className={fieldClass}
              >
                <option value="">همهٔ کارها</option>
                {Object.entries(states).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {readError && <Alert tone="error" title={readError} />}
          {jobs === null && !readError && <Skeleton className="h-24" />}
          {jobs && jobs.length === 0 && (
            <p>هنوز گفت‌وگویی برای این سایت ثبت نشده است.</p>
          )}
          {!!jobs?.length && filteredJobs?.length === 0 && (
            <p>کاری با این وضعیت پیدا نشد.</p>
          )}
          {filteredJobs?.map((job) => (
            <details
              key={job.id}
              className="rounded-xl border border-border bg-surface p-3"
            >
              <summary className="cursor-pointer break-words py-2">
                {job.message || 'عملیات مدیریت سئو'} ·{' '}
                {states[job.state] ?? job.state}
              </summary>
              <SeoJobCard
                key={job.id}
                site={site}
                job={job}
                busy={busy}
                select={choose}
                submit={(v) => void submit(v)}
              />
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
