'use client';
import { dailyPackageHistoryStart } from '@nora/contracts';
import { useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  Image as Picture,
  Plane,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Alert, Button, Card, Skeleton } from '@/components/ui';
import { DatePicker } from '@/components/ui/date-picker';
import { tehranDay } from './calendar-model';
import { workbenchPersonalApi as api } from './workbench-personal-api';

const downloads = [
  ['excel', 'خروجی اکسل'],
  ['niyayesh', 'بنر نیایش'],
  ['jahan', 'بنر جهان باستان'],
  ['unbranded', 'بنر بدون لوگو'],
] as const;
const time = new Intl.DateTimeFormat('fa-IR', {
  timeZone: 'Asia/Tehran',
  hour: '2-digit',
  minute: '2-digit',
});
const day = new Intl.DateTimeFormat('fa-IR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Tehran',
});
type Row = Awaited<ReturnType<typeof api.releasedPackages>>['data'][number];

export function WorkbenchDailyPackages() {
  const [today, setToday] = useState(() => tehranDay(new Date())!);
  const [selected, setDate] = useState('');
  const minimum = dailyPackageHistoryStart(today);
  const date = selected && selected >= minimum ? selected : today;
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [job, setJob] = useState<{ row: Row; kind: string } | null>(null);
  useEffect(() => {
    let current = true;
    let serial = 0;
    async function load() {
      const index = ++serial;
      try {
        const response = await api.releasedPackages(date);
        if (current && index === serial) {
          setRows(response.data);
        }
      } catch {
        if (current && index === serial) {
          setRows([]);
          setError('دریافت پکیج‌ها انجام نشد. دوباره تلاش کنید.');
        }
      }
    }
    void load();
    const update = () => {
      if (!document.hidden) {
        const now = tehranDay(new Date())!;
        if (now !== today) setToday(now);
        else void load();
      }
    };
    const interval = setInterval(update, 60000);
    window.addEventListener('focus', update);
    return () => {
      current = false;
      clearInterval(interval);
      window.removeEventListener('focus', update);
    };
  }, [date, refresh, today]);
  useEffect(() => {
    if (!job) return;
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText =
      'position:fixed;left:-5000px;top:0;width:1500px;height:1100px;pointer-events:none';
    let current = true;
    const finish = (ok: boolean) => {
      if (!current) return;
      current = false;
      if (!ok)
        setError(
          'ساخت فایل انجام نشد. فهرست را به‌روز کنید و دوباره تلاش کنید.',
        );
      setJob(null);
    };
    const deliver = (blob: Blob) => {
      const extension =
        job.kind === 'excel'
          ? 'xlsx'
          : blob.type === 'application/zip'
            ? 'zip'
            : 'png';
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download =
        [job.row.title, job.row.startsOn, job.kind].filter(Boolean).join('-') +
        '.' +
        extension;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    };
    const receive = (e: MessageEvent) => {
      if (
        e.source === frame.contentWindow &&
        e.origin === location.origin &&
        e.data?.type === 'rubi-package-export'
      ) {
        if (
          !current ||
          !e.data.ok ||
          !(e.data.blob instanceof Blob) ||
          !e.data.blob.size
        )
          return finish(false);
        const blob: Blob = e.data.blob;
        deliver(blob);
        void api
          .saveReleasedFile(date, job.row.id, job.kind, blob)
          .catch(() => {
            if (current)
              setError('فایل دانلود شد ولی ذخیره روی سرور انجام نشد.');
          })
          .finally(() => finish(true));
      }
    };
    window.addEventListener('message', receive);
    const timeout = setTimeout(() => finish(false), 120000);
    async function loadFile(row: Row, kind: string) {
      const cached = await api
        .releasedFile(date, row.id, kind)
        .catch(() => null);
      if (!current) return;
      if (cached?.size) {
        deliver(cached);
        finish(true);
        return;
      }
      const data = await api.releasedOutput(date, row.id);
      if (!current) return;
      frame.onload = () =>
        frame.contentWindow?.postMessage(
          { type: 'daily-output', kind, data },
          location.origin,
        );
      frame.src = '/package-generator/index.html?v=daily-cache-v2';
      document.body.appendChild(frame);
    }
    void loadFile(job.row, job.kind).catch(() => finish(false));
    return () => {
      current = false;
      clearTimeout(timeout);
      window.removeEventListener('message', receive);
      frame.remove();
    };
  }, [job, date]);
  const visible = rows?.filter((r) =>
    r.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-center gap-3 p-4">
        <h2 className="text-lg font-bold">پکیج‌های روز</h2>
        <span className="rounded-lg bg-blue-50 px-3 py-1 text-xs text-blue-800">
          {visible?.length.toLocaleString('fa-IR') ?? '…'} پکیج منتشرشده
        </span>
        <label className="flex w-full items-center gap-2 rounded-lg border p-2 sm:ms-auto sm:w-56">
          <Search size={17} />
          <input
            aria-label="جست‌وجوی پکیج"
            className="min-w-0 flex-1 bg-transparent text-sm"
            placeholder="جست‌وجوی پکیج"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div
          className="flex items-center gap-2 text-sm"
          data-publication-date=""
        >
          <span className="whitespace-nowrap">
            {date === today ? 'همهٔ حرکت‌های پیش رو' : 'تاریخ انتشار'}
          </span>
          {date !== today && (
            <Button
              variant="outline"
              disabled={!!job}
              onClick={() => {
                setRows(null);
                setError('');
                setDate('');
              }}
            >
              امروز
            </Button>
          )}
          <div className="w-44">
            <DatePicker
              minimumDate={minimum}
              maximumDate={today}
              value={date}
              onChange={(v) => {
                if (v && v !== date && !job) {
                  setRows(null);
                  setError('');
                  setDate(v === today ? '' : v);
                }
              }}
            />
          </div>
        </div>
        <Button
          variant="outline"
          aria-label="به‌روزرسانی"
          onClick={() => {
            setError('');
            setRefresh((x) => x + 1);
          }}
        >
          <RefreshCw size={17} />
        </Button>
      </header>
      {error && <Alert tone="error" title="پکیج‌های روز" description={error} />}
      <div className="hidden border-y bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600 xl:grid xl:grid-cols-[minmax(0,1fr)_140px_90px_100px_minmax(410px,510px)]">
        <span>نام پکیج</span>
        <span>تاریخ حرکت</span>
        <span>مدت اقامت</span>
        <span>زمان انتشار</span>
        <span>دانلود فایل‌ها</span>
      </div>
      {!visible ? (
        <Skeleton className="h-20" />
      ) : visible.length === 0 && !error ? (
        <p className="p-8 text-center text-sm">
          {search
            ? 'پکیجی با این نام پیدا نشد.'
            : date === today
              ? 'پکیج معتبری برای حرکت‌های پیش رو وجود ندارد.'
              : 'در این تاریخ پکیجی منتشر نشده است.'}
        </p>
      ) : (
        visible.map((row) => (
          <div
            key={row.id}
            className="grid grid-cols-3 items-center gap-y-3 border-b px-4 py-4 text-sm xl:grid-cols-[minmax(0,1fr)_140px_90px_100px_minmax(410px,510px)]"
          >
            <strong className="col-span-3 flex items-center gap-2 pe-2 xl:col-span-1">
              <Plane
                className="shrink-0 rounded-lg bg-blue-50 p-2 text-blue-700"
                size={34}
              />
              {row.title}
            </strong>
            <span>
              {row.departureDates?.length
                ? row.departureDates
                    .map((d) => day.format(new Date(d)))
                    .join('، ')
                : row.startsOn
                  ? day.format(new Date(row.startsOn))
                  : 'شناور'}
            </span>
            <span>{row.nights.toLocaleString('fa-IR')} شب</span>
            <span>
              <span className="xl:hidden">انتشار </span>
              {day.format(new Date(row.publishedAt))} ·{' '}
              {time.format(new Date(row.publishedAt))}
            </span>
            <div className="col-span-3 flex flex-wrap gap-2 xl:col-span-1">
              {downloads
                .filter(([kind]) => kind !== 'unbranded' || row.antalyaBanner)
                .map(([kind, label]) => (
                  <button
                    type="button"
                    key={kind}
                    disabled={!!job}
                    className={
                      'flex items-center gap-1 rounded-lg border px-2 py-2 text-xs font-semibold hover:shadow-sm disabled:opacity-60 ' +
                      (kind === 'excel'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : kind === 'unbranded'
                          ? 'border-teal-900 bg-teal-950 text-amber-100'
                          : kind === 'jahan'
                            ? 'border-blue-200 text-blue-950'
                            : 'border-blue-200 bg-blue-50 text-blue-800')
                    }
                    onClick={() => {
                      setError('');
                      setJob({ kind, row });
                    }}
                  >
                    {kind === 'excel' ? (
                      <FileSpreadsheet size={16} />
                    ) : (
                      <Picture size={16} />
                    )}
                    {job?.row.id === row.id && job.kind === kind
                      ? 'در حال دریافت…'
                      : label}
                  </button>
                ))}
            </div>
          </div>
        ))
      )}
    </Card>
  );
}
