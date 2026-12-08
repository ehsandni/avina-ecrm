'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Search,
  Users,
  CalendarDays,
  RefreshCw,
  Activity,
  Wrench,
  ListChecks,
  Link2,
  Mail,
  ChartColumn,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { FormField, Input } from '@/components/ui/form-controls';
import {
  seoApi,
  workflowLabels,
  type Workflow,
  type SeoSite,
  type SeoJob,
  type ObservationList,
  type SeoObservation,
  type ObservationState,
} from '../api/seo';
import { SeoJobCard, providerStatus, type Request } from './seo-job-card';

const stateLabels = {
  open: 'باز',
  in_progress: 'در حال پیگیری',
  done: 'تکمیل شده',
};
const groups: Array<[string, Workflow[]]> = [
  ['فرصت‌ها و تقویم', ['keywords', 'competitors', 'calendar', 'refresh']],
  ['مشکلات فنی', ['monitor', 'technical', 'preflight']],
  ['لینک‌ها', ['links', 'outreach']],
  ['گزارش', ['monthly']],
];
const icons = {
  keywords: Search,
  competitors: Users,
  calendar: CalendarDays,
  refresh: RefreshCw,
  monitor: Activity,
  technical: Wrench,
  preflight: ListChecks,
  links: Link2,
  outreach: Mail,
  monthly: ChartColumn,
};
const field = 'min-h-11 rounded-xl border border-input bg-surface px-3';
const dateFormat = new Intl.DateTimeFormat('fa-IR', {
  dateStyle: 'short',
  timeStyle: 'medium',
});
const date = (s: string) => {
  const value = new Date(s);
  return Number.isNaN(value.getTime()) ? '' : dateFormat.format(value);
};
const findingsPageSize = 15;
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : 'دریافت اطلاعات ناموفق بود.';

function Finding({
  row,
  site,
  onSave,
  onJob,
  submit,
}: {
  row: SeoObservation;
  site: SeoSite;
  onSave: () => void;
  onJob: () => void;
  submit: (v: Request) => Promise<boolean>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState(row.state);
  const [due, setDue] = useState(row.due_date?.slice(0, 10) || '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setPending(true);
    setError('');
    try {
      await seoApi.track(site.site, row.id, state, due || null);
      onSave();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <details
      className="rounded-xl border border-border p-3"
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary>
        {row.title} · {row.provider} · {stateLabels[row.state]}
      </summary>
      {expanded && (
        <>
          <p className="my-2 whitespace-pre-wrap break-words">{row.detail}</p>
          <p className="text-sm">
            {date(row.observed_at)}{' '}
            {row.due_date && ' · موعد ' + row.due_date.slice(0, 10)}{' '}
            {row.owner_id && (
              <>
                {' '}
                · مسئول <bdi>{row.owner_id}</bdi>
              </>
            )}
          </p>
          {row.url && (
            <a
              className="break-all underline"
              href={row.url}
              target="_blank"
              rel="noreferrer"
            >
              <bdi>{row.url}</bdi>
            </a>
          )}
          {Object.keys(row.data).length > 0 && (
            <details>
              <summary>شواهد و مقادیر ثبت‌شده</summary>
              <pre dir="auto" className="whitespace-pre-wrap break-all text-sm">
                {JSON.stringify(row.data, null, 2)}
              </pre>
            </details>
          )}
          <Button type="button" variant="outline" onClick={onJob}>
            مشاهدهٔ کار مبدأ
          </Button>
          {site.capabilities.includes('draft') && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label>
                وضعیت{' '}
                <select
                  className={field}
                  value={state}
                  onChange={(e) => setState(e.target.value as ObservationState)}
                >
                  {Object.entries(stateLabels).map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <FormField label="موعد">
                <DatePicker aria-label="موعد" value={due} onChange={setDue} />
              </FormField>
              <Button
                type="button"
                disabled={pending}
                onClick={() => void save()}
              >
                ثبت پیگیری به نام من
              </Button>
              {['calendar', 'refresh'].includes(row.kind) && !site.paused && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    void submit({
                      action: 'compose',
                      message: (row.title + '\n' + row.detail).slice(0, 3000),
                      ...(row.kind === 'refresh' && row.url
                        ? { url: row.url }
                        : {}),
                    })
                  }
                >
                  تهیهٔ پیش‌نویس از این مورد
                </Button>
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </details>
  );
}
export function ProviderWorkspace({
  site,
  busy,
  submit,
  selectJob,
  refreshKey,
}: {
  site: SeoSite;
  busy: boolean;
  submit: (v: Request) => Promise<boolean>;
  selectJob: (j: SeoJob) => void;
  refreshKey: string;
}) {
  const [kind, setKind] = useState<Workflow>('keywords'),
    [topic, setTopic] = useState(''),
    [url, setUrl] = useState('');
  const [result, setResult] = useState<ObservationList | null>(null),
    [error, setError] = useState('');
  const [revision, setRevision] = useState(0),
    [originJob, setOriginJob] = useState<SeoJob | null>(null);
  const [findingsOpen, setFindingsOpen] = useState(false);
  const [visibleFindings, setVisibleFindings] = useState(findingsPageSize);
  const sourceRequest = useRef<AbortController | null>(null);
  useEffect(() => () => sourceRequest.current?.abort(), []);
  useEffect(() => {
    const c = new AbortController();
    seoApi
      .observations(site.site, kind, c.signal)
      .then((data) => {
        if (!c.signal.aborted) {
          setResult(data);
          setError('');
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setResult(null);
          setError(errorText(e));
        }
      });
    return () => c.abort();
  }, [site.site, kind, revision, refreshKey]);
  function choose(v: Workflow) {
    if (v === kind) return;
    setKind(v);
    setFindingsOpen(false);
    setVisibleFindings(findingsPageSize);
    setError('');
    setResult(null);
    setOriginJob(null);
    sourceRequest.current?.abort();
  }
  async function show(id: string) {
    sourceRequest.current?.abort();
    const c = new AbortController();
    sourceRequest.current = c;
    try {
      const job = await seoApi.observationJob(site.site, id, c.signal);
      if (!c.signal.aborted) setOriginJob(job);
    } catch (e) {
      if (!c.signal.aborted) setError(errorText(e));
    }
  }
  return (
    <section
      aria-label="گردش‌کارهای سئو"
      className="grid gap-5 rounded-3xl border border-border bg-surface p-5 sm:p-7"
    >
      <h3 className="font-semibold">گردش‌کارهای سئو</h3>
      <div
        role="group"
        aria-label="نوع کار"
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
      >
        {groups.flatMap(([, items]) =>
          items.map((k) => {
            const Icon = icons[k];
            return (
              <Button
                className="!h-auto min-h-20 !flex-col gap-2 !whitespace-normal rounded-xl py-3 aria-pressed:!bg-teal-950 aria-pressed:!text-white"
                key={k}
                type="button"
                variant={kind === k ? 'primary' : 'outline'}
                aria-pressed={kind === k}
                onClick={() => choose(k)}
              >
                <Icon size={18} aria-hidden="true" />
                {workflowLabels[k]}
              </Button>
            );
          }),
        )}
      </div>
      {site.capabilities.includes('draft') && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit({
              action: 'toolkit',
              kind,
              message: topic.trim(),
              ...(url.trim() ? { url: url.trim() } : {}),
            });
          }}
        >
          <label>
            عبارت یا موضوع اختیاری{' '}
            <Input
              maxLength={120}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </label>
          <label>
            صفحهٔ اختیاری همین برند{' '}
            <Input
              dir="ltr"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={busy}>
            اجرای {workflowLabels[kind]}
          </Button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <details>
            <summary>وضعیت اتصال ابزارها</summary>
            <ul>
              {result.configurations?.map((c) => (
                <li key={c.provider}>
                  {c.provider} ·
                  {c.configured === null
                    ? ' وضعیت تنظیمات در دسترس نیست'
                    : c.configured
                      ? ' پیکربندی شده'
                      : ' نیازمند تنظیم'}
                </li>
              ))}
            </ul>
            {!result.health.length && (
              <p>هنوز اتصالی برای این برند آزمایش نشده است.</p>
            )}
            <ul>
              {result.health.map((h) => (
                <li key={h.provider}>
                  {h.provider} · {providerStatus[h.status] || h.status}
                  {h.status !== 'observed' && (
                    <>
                      {' '}
                      · <bdi>{h.detail}</bdi>
                    </>
                  )}{' '}
                  · بررسی {date(h.observed_at)} · آخرین پاسخ موفق{' '}
                  {h.last_success ? date(h.last_success) : 'ثبت نشده'}
                </li>
              ))}
            </ul>
          </details>
          <details onToggle={(e) => setFindingsOpen(e.currentTarget.open)}>
            <summary>
              یافته‌های این کار ({result.rows.length.toLocaleString('fa-IR')})
            </summary>
            {findingsOpen && result.rows.length === 0 && (
              <p>یافته‌ای برای این کار ثبت نشده است.</p>
            )}
            {findingsOpen &&
              result.rows
                .slice(0, visibleFindings)
                .map((row) => (
                  <Finding
                    key={row.id + row.state + row.due_date}
                    row={row}
                    site={site}
                    submit={submit}
                    onJob={() => void show(row.job_id)}
                    onSave={() => setRevision((n) => n + 1)}
                  />
                ))}
            {findingsOpen && visibleFindings < result.rows.length && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setVisibleFindings((n) => n + findingsPageSize)}
              >
                نمایش یافته‌های بیشتر
              </Button>
            )}
          </details>
        </>
      )}
      {originJob && (
        <SeoJobCard
          site={site}
          job={originJob}
          busy={busy}
          submit={(v) => void submit(v)}
          select={selectJob}
        />
      )}
    </section>
  );
}
