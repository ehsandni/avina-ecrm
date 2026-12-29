'use client';
import { ChevronDown, Clock3 } from 'lucide-react';
import { useState, useEffect } from 'react';
import {
  type WorkbenchPolicyDraft,
  type WorkbenchPolicyPreview,
  type WorkbenchCorrectionV2,
  type HrLeaveBank,
  type WorkbenchPolicyView,
} from '@nora/contracts';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';
import { hrRequest } from '@/modules/hr/hr-api';

export const monthsFa = [
  'انتقالی',
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];
export const durationFa = (minutes: number) => {
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  return [
    h || !m ? h.toLocaleString('fa-IR') + ' ساعت' : '',
    m ? m.toLocaleString('fa-IR') + ' دقیقه' : '',
  ]
    .filter(Boolean)
    .join(' و ');
};
export function usePolicyPreview(
  branch: string | undefined,
  draft: WorkbenchPolicyDraft | undefined,
  employeeId?: string,
) {
  const [response, setResponse] = useState<{
    key: string;
    value?: WorkbenchPolicyPreview;
    error?: string;
  }>();
  const json = JSON.stringify(draft);
  const key = branch + '|' + (employeeId ?? '') + '|' + json;
  useEffect(() => {
    if (!branch || !json) return;
    let active = true;
    const timer = setTimeout(() => {
      const body = JSON.parse(json) as WorkbenchPolicyDraft;
      const task = employeeId
        ? hrRequest<WorkbenchPolicyPreview>('/work-policy/preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ employeeId, draft: body }),
          })
        : customerAffairsApi
            .previewWorkPolicy(body, branch)
            .then((r) => r.data);
      void task
        .then((value) => {
          if (active) setResponse({ key, value });
        })
        .catch((error: unknown) => {
          if (active)
            setResponse({
              key,
              error:
                error instanceof Error
                  ? error.message
                  : 'بررسی درخواست انجام نشد.',
            });
        });
    }, 260);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [branch, json, employeeId, key]);
  return {
    loading: !!branch && !!json && response?.key !== key,
    preview: response?.key === key ? response.value : undefined,
    issue: response?.key === key ? response.error : undefined,
  };
}
export function readyPreview(
  draft: WorkbenchPolicyDraft,
  manual = false,
): WorkbenchPolicyDraft | undefined {
  const { leave, correction, mission } = draft;
  if (leave) {
    if (
      !leave.from ||
      !leave.to ||
      (leave.mode === 'ساعتی' && (!leave.startTime || !leave.endTime))
    )
      return manual ? undefined : {};
    return {
      leave: {
        from: leave.from,
        to: leave.to,
        mode: leave.mode,
        half: leave.half,
        startTime: leave.startTime,
        endTime: leave.endTime,
        leaveType: leave.leaveType,
        reason: '',
      },
    };
  }
  if (correction?.date) return { correction: { date: correction.date } };
  if (
    mission?.from &&
    mission.to &&
    mission.destination.trim() &&
    mission.startTime &&
    mission.endTime
  )
    return { mission };
  return undefined;
}

export function BankSummary({
  bank,
  expanded = false,
}: {
  bank: HrLeaveBank;
  expanded?: boolean;
}) {
  const current = bank.months[bank.month - 1]!;
  const hourly = bank.hourly;
  const fa = (n: number) => n.toLocaleString('fa-IR');
  const info: [string, number][] = [
    ['سهمیه ماه', current.quota],
    ['مصرف این ماه', current.taken],
    ['مانده تا پایان سال', bank.confirmedAvailable ?? bank.available],
    ['آزاد تا پایان سال پس از رزرو', bank.available],
    ['در انتظار تأیید', bank.reserved],
    ['سهمیه سال', bank.annual],
    ['مصرف سال', bank.used],
    ['انتقالی آزاد از سال قبل', bank.carryRemaining],
    ['سهمیه آزاد ماه‌های آینده', bank.future],
    ['ذخیره غیرقابل استفاده ماه‌های گذشته', bank.frozen],
  ];
  const content = (
    <div className="space-y-3 p-3">
      <div className="grid gap-2 font-semibold sm:grid-cols-2">
        <span className="rounded-lg bg-emerald-50 p-3 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
          آزاد از سهمیه این ماه · {durationFa(current.remaining)}
        </span>
        <span className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          در انتظار تأیید · {durationFa(current.reserved)}
        </span>
      </div>
      {hourly && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-primary/15 bg-primary/5 px-3 py-2 text-xs leading-6">
          <div className="flex w-full flex-wrap items-center gap-2 font-semibold text-primary">
            <Clock3 className="size-4" aria-hidden />
            مرخصی ساعتی
            <span className="ms-auto rounded-full bg-surface px-2 text-primary">
              {fa(hourly.remaining)} از {fa(hourly.limit)} نوبت آزاد
            </span>
          </div>
          <span>
            حداکثر {durationFa(hourly.maxMinutes)} در هر نوبت از بانک مشترک
            ماهانه
          </span>
          <span className="font-semibold text-foreground">
            {fa(hourly.used)} نوبت تأییدشده · {fa(hourly.reserved)} نوبت رزروشده
          </span>
        </div>
      )}
      <dl className="grid gap-2 sm:grid-cols-2">
        {info.map(([label, amount], index) => (
          <div
            key={label}
            className={
              'flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ' +
              (index === 2 || index === 3
                ? 'bg-primary/5 text-primary font-bold'
                : 'bg-muted/40')
            }
          >
            <dt className="text-xs">{label}</dt>
            <dd className="shrink-0 font-medium">{durationFa(amount)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
  if (expanded)
    return (
      <div className="text-sm">
        <div className="flex flex-wrap gap-2 px-3 pt-2">
          {' '}
          <span className="font-semibold">
            بانک مرخصی · {monthsFa[bank.month]}{' '}
            {bank.year.toLocaleString('fa-IR', { useGrouping: false })}
          </span>
          <span className="ms-auto font-bold text-primary">
            مانده ماه {durationFa(current.remaining + current.reserved)}
          </span>
        </div>
        {content}
      </div>
    );
  return (
    <details
      className="group col-span-full overflow-hidden rounded-xl border border-border bg-surface text-sm"
      aria-label="بانک مرخصی استحقاقی"
    >
      <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-2 rounded-xl bg-primary/5 px-3 py-2 focus-visible:ring-2 focus-visible:ring-ring">
        <span className="font-semibold">
          بانک مرخصی · {monthsFa[bank.month]}{' '}
          {bank.year.toLocaleString('fa-IR', { useGrouping: false })}
        </span>
        <span className="ms-auto font-bold text-primary">
          مانده ماه {durationFa(current.remaining + current.reserved)}
        </span>
        <ChevronDown aria-hidden className="size-4 group-open:rotate-180" />
      </summary>
      <div className="border-t">{content}</div>{' '}
    </details>
  );
}
export function BorrowNotice({
  preview,
  agreed,
  onAgree,
}: {
  preview: WorkbenchPolicyPreview;
  agreed: boolean;
  onAgree: (key: string | undefined) => void;
}) {
  const borrowed = preview.allocations?.filter((a) => a.source > a.month) ?? [];
  if (!preview.bank || !preview.borrowKey || !borrowed.length) return null;
  const amount = borrowed.reduce((n, a) => n + a.minutes, 0);
  return (
    <div className="col-span-full space-y-3 rounded-xl border border-amber-400/50 bg-amber-100/20 p-3 text-sm leading-7">
      <p role="status">
        {preview.bank.reserved > 0 && (
          <>
            برای درخواست‌های در انتظار تأیید،{' '}
            {durationFa(preview.bank.reserved)} رزرو شده است. می‌توانید منتظر
            نتیجه بمانید، درخواست قبلی را لغو کنید یا مدت را کاهش دهید.{' '}
          </>
        )}
        مدت درخواست از مانده مرخصی این ماه و سهمیه انتقالی بیشتر است. از{' '}
        {durationFa(preview.bank.future)} سهمیه باقی‌مانده ماه‌های آینده،{' '}
        {durationFa(amount)} کسر می‌شود. در نتیجه، مرخصی قابل استفاده در این
        ماه‌ها کاهش می‌یابد.
      </p>
      <ul className="space-y-1">
        {borrowed.map((a) => (
          <li key={a.month + '-' + a.source}>
            {monthsFa[a.source]} · برداشت {durationFa(a.minutes)} · مانده{' '}
            {durationFa(
              preview.bank!.months[a.source - 1]!.remaining -
                (preview.allocations ?? [])
                  .filter((i) => i.source === a.source)
                  .reduce((n, i) => n + i.minutes, 0),
            )}
          </li>
        ))}
      </ul>
      <label className="flex items-start gap-2 font-semibold">
        <input
          required
          type="checkbox"
          className="mt-1.5 size-4"
          checked={agreed}
          onChange={(e) =>
            onAgree(e.target.checked ? preview.borrowKey : undefined)
          }
        />
        برداشت از سهمیه ماه‌های آینده را تأیید می‌کنم.
      </label>
    </div>
  );
}

export function CorrectionFields({
  dateLimits,
  value,
  onChange,
  preview,
  disabled,
}: {
  dateLimits?: { minimumDate: string; maximumDate: string };
  value: WorkbenchCorrectionV2;
  onChange: (c: WorkbenchCorrectionV2) => void;
  preview: WorkbenchPolicyPreview | undefined;
  disabled?: boolean;
}) {
  const original = preview?.original;
  return (
    <fieldset
      disabled={disabled}
      className="col-span-full grid gap-4 rounded-xl border p-4 sm:grid-cols-2"
    >
      <legend className="px-2 text-sm font-bold">اصلاح تردد</legend>
      <label className="col-span-full grid gap-2 text-sm">
        تاریخ تردد *
        <DatePicker
          {...dateLimits}
          value={value.date}
          onChange={(date) => onChange({ date: date ?? '' })}
        />
      </label>
      {original && (
        <p
          role="status"
          className="col-span-full text-sm text-muted-foreground"
        >
          تردد ثبت‌شده · ورود <bdi>{original.arrival ?? '—'}</bdi> · خروج{' '}
          <bdi>{original.departure ?? '—'}</bdi>
        </p>
      )}
      <label className="grid gap-2 text-sm">
        اصلاح ساعت ورود
        <Input
          type="time"
          value={value.arrival ?? ''}
          onChange={(e) =>
            onChange({ ...value, arrival: e.target.value || undefined })
          }
        />
      </label>
      <label className="grid gap-2 text-sm">
        اصلاح ساعت خروج
        <Input
          type="time"
          value={value.departure ?? ''}
          onChange={(e) =>
            onChange({ ...value, departure: e.target.value || undefined })
          }
        />
      </label>
      <p className="col-span-full text-xs leading-6 text-muted-foreground">
        حداقل یکی از ساعت‌ها را وارد کنید. ساعت خالی بدون تغییر می‌ماند.
      </p>
    </fieldset>
  );
}

export function PolicyHistory({ view }: { view: WorkbenchPolicyView }) {
  const labels = {
    substitute: 'جانشین',
    manager: 'مدیر واحد',
    hr: 'مدیر منابع انسانی',
    executive: 'مدیر ارشد',
  };
  const states = {
    APPROVED: 'تأیید شد',
    WAITING: 'در انتظار مرحله قبل',
    CURRENT: 'در انتظار بررسی',
    REJECTED: 'رد شد',
    NEEDS_REVISION: 'نیازمند اصلاح',
    CANCELLED: 'متوقف شد',
  };
  const date = (at: string) =>
    new Date(at).toLocaleString('fa-IR', {
      timeZone: 'Asia/Tehran',
      dateStyle: 'short',
      timeStyle: 'short',
    });
  return (
    <section className="space-y-3 rounded-xl border p-3 text-sm">
      <strong>روند درخواست</strong>
      <div>ثبت درخواست · {date(view.createdAt)}</div>
      <ol className="space-y-3">
        {view.stages.map((s) => (
          <li
            key={s.stage}
            className="border-s-2 ps-3"
            aria-current={s.status === 'CURRENT' ? 'step' : undefined}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {labels[s.stage]} · {s.reviewer}
              </span>
              <strong className={s.status === 'CURRENT' ? 'text-primary' : ''}>
                {states[s.status]}
              </strong>
            </div>
            {s.at && (
              <time className="text-xs text-muted-foreground" dateTime={s.at}>
                {date(s.at)}
              </time>
            )}
            {s.reason && <p className="mt-1 whitespace-pre-wrap">{s.reason}</p>}
          </li>
        ))}
      </ol>
      {view.expenseDecision && (
        <div className="space-y-1 border-t pt-2">
          <p>
            هزینه مأموریت · {states[view.expenseDecision.status]} ·{' '}
            {date(view.expenseDecision.at)}
          </p>
          {view.expenseDecision.reason && (
            <p className="whitespace-pre-wrap">{view.expenseDecision.reason}</p>
          )}
        </div>
      )}
      {view.cancelledAt ? (
        <p>
          لغو شد · {date(view.cancelledAt)} · {view.cancellation}
        </p>
      ) : view.applied ? (
        <p className="border-t pt-2 leading-7">{view.applied}</p>
      ) : view.stages.some((s) => s.status === 'CURRENT') ? (
        <p>ثبت در کارکرد در انتظار تأیید نهایی است.</p>
      ) : null}
    </section>
  );
}

export function CancelPolicy({
  id,
  version,
  onDone,
  expanded = false,
}: {
  expanded?: boolean;
  id: string;
  version: number;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <details
      open={expanded || undefined}
      className="space-y-3 rounded-xl border p-3 text-sm"
    >
      <summary
        className={
          expanded ? 'hidden' : 'cursor-pointer font-semibold text-destructive'
        }
      >
        لغو درخواست
      </summary>
      <p>
        با لغو، بررسی متوقف و هرگونه رزرو مرخصی آزاد می‌شود. سابقه درخواست باقی
        می‌ماند.
      </p>
      <label className="grid gap-1">
        دلیل لغو *
        <Input
          value={reason}
          maxLength={500}
          disabled={busy}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        className="rounded-lg bg-destructive px-4 py-2 text-white disabled:opacity-50"
        disabled={busy || !reason.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            await customerAffairsApi.cancelWorkPolicy(
              id,
              version,
              reason.trim(),
            );
            onDone();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'لغو درخواست انجام نشد.');
          } finally {
            setBusy(false);
          }
        }}
      >
        تأیید لغو درخواست
      </button>
    </details>
  );
}
