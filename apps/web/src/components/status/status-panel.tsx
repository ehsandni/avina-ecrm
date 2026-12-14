'use client';

import { skipToken, useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  Monitor,
  RefreshCw,
  Server,
  type LucideIcon,
} from 'lucide-react';
import Link from '@/i18n/link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/surfaces';
import { getHealthEndpoint } from '@/lib/environment';
import { faMessages } from '@/messages/fa';
import { checkApi } from './status-check';

const tone = {
  ready: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  pending: 'bg-amber-500/10 text-amber-800 dark:text-amber-300',
  error: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
};

const status = faMessages.status;

function ServiceRow({
  icon: Icon,
  name,
  detail,
  label,
  state,
}: {
  icon: LucideIcon;
  name: string;
  detail: string;
  label: string;
  state: keyof typeof tone;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-bold">{name}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
      </div>
      <span
        className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${tone[state]}`}
      >
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
        {label}
      </span>
    </div>
  );
}

export function StatusPanel() {
  const endpoint = getHealthEndpoint();
  const query = useQuery({
    queryKey: ['api-health', endpoint],
    queryFn: endpoint ? ({ signal }) => checkApi(endpoint, signal) : skipToken,
    retry: false,
    networkMode: 'always',
  });
  const result = query.data;
  const checking = Boolean(endpoint) && (query.isFetching || query.isPending);
  const ready = result?.kind === 'ready';
  const state = checking || !endpoint ? 'pending' : ready ? 'ready' : 'error';
  const SummaryIcon =
    state === 'ready'
      ? CircleCheck
      : state === 'error'
        ? CircleAlert
        : Activity;
  const apiLabel = !endpoint
    ? 'تنظیم نشده'
    : checking
      ? status.checking
      : ready
        ? status.operational
        : result?.kind === 'http-error'
          ? 'خطای API'
          : result?.kind === 'unexpected-response'
            ? 'پاسخ نامعتبر'
            : status.offline;
  const detail = !endpoint
    ? status.notConfigured
    : checking
      ? 'در انتظار نتیجهٔ بررسی API'
      : result?.kind === 'ready'
        ? 'سرویس API پاسخ معتبر داد.'
        : result?.kind === 'timeout'
          ? 'مهلت دریافت پاسخ از API تمام شد.'
          : result?.kind === 'http-error'
            ? 'سرویس API با خطا پاسخ داد.'
            : result?.kind === 'unexpected-response'
              ? 'پاسخ API قابل تأیید نبود.'
              : 'ارتباط با API برقرار نشد.';
  const lastChecked = result
    ? new Intl.DateTimeFormat('fa-IR', {
        dateStyle: 'medium',
        timeStyle: 'medium',
        timeZone: 'Asia/Tehran',
        hourCycle: 'h23',
      }).format(new Date(result.checkedAt))
    : status.neverChecked;

  return (
    <main
      id="main-content"
      className="mx-auto min-h-screen max-w-4xl px-4 py-8 sm:px-8 sm:py-14"
    >
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight sm:text-3xl">
            {status.title}
          </h1>
          <Link
            className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
            href="/workbench"
          >
            بازگشت به میزکار
            <ArrowUpRight
              aria-hidden="true"
              className="size-3.5 rtl:-scale-x-100"
            />
          </Link>
        </div>
        <Button
          onClick={() => void query.refetch()}
          disabled={!endpoint || checking}
          variant="outline"
        >
          <RefreshCw
            aria-hidden="true"
            className={
              checking
                ? 'size-4 animate-spin motion-reduce:animate-none'
                : 'size-4'
            }
          />
          بررسی مجدد
        </Button>
      </header>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/40 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3" role="status">
            <span
              className={`grid size-11 shrink-0 place-items-center rounded-xl ${tone[state]}`}
            >
              <SummaryIcon aria-hidden="true" className="size-6" />
            </span>
            <p className="font-bold">
              {!endpoint
                ? 'بررسی API در دسترس نیست'
                : checking
                  ? 'در حال بررسی سرویس‌ها'
                  : ready
                    ? 'وب و API در دسترس‌اند'
                    : 'دسترسی به API تأیید نشد'}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock3 aria-hidden="true" className="size-4" />
            <span>{status.lastChecked}</span>
            {result ? (
              <time dateTime={result.checkedAt}>{lastChecked}</time>
            ) : (
              <span>{lastChecked}</span>
            )}
          </div>
        </div>
        <div className="divide-y">
          <ServiceRow
            icon={Monitor}
            name="رابط وب"
            detail="این صفحه در مرورگر بارگذاری شد."
            state="ready"
            label={status.operational}
          />
          <ServiceRow
            icon={Server}
            name="سرویس API"
            detail={detail}
            state={state}
            label={apiLabel}
          />
        </div>
      </Card>

      {endpoint && (
        <details className="mt-4 rounded-xl border bg-surface px-4 py-3 text-sm sm:px-6">
          <summary className="cursor-pointer font-semibold">
            جزئیات بررسی API
          </summary>
          <dl className="mt-3 grid gap-x-4 gap-y-2 border-t pt-3 sm:grid-cols-[9rem_1fr]">
            <dt>نشانی بررسی</dt>
            <dd
              dir="ltr"
              className="break-all font-mono text-xs text-muted-foreground"
            >
              {endpoint}
            </dd>
            {result && 'status' in result && (
              <>
                <dt>کد پاسخ</dt>
                <dd dir="ltr" className="text-muted-foreground">
                  {result.status}
                </dd>
                <dt>زمان پاسخ</dt>
                <dd dir="ltr" className="text-muted-foreground">
                  {result.elapsedMs} ms
                </dd>
              </>
            )}
          </dl>
        </details>
      )}
    </main>
  );
}
