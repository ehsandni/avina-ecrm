'use client';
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

export function BankSummary({ bank }: { bank: HrLeaveBank }) {
  const current = bank.months[bank.month - 1]!;
  const info: [string, number][] = [
    ['سهمیه سال', bank.annual],
    ['مصرف سال', bank.used],
    ['ذخیره غیرقابل استفاده ماه‌های گذشته', bank.frozen],
    ['سهمیه ماه', current.quota],
    ['مرخصی این ماه', current.taken],
    ['مانده ماه', current.remaining],
    ['مانده انتقالی از سال قبل', bank.carryRemaining],
    ['مانده ماه‌های آینده', bank.future],
    ['در انتظار تأیید', bank.reserved],
  ];
  return (
    <section
      className="col-span-full rounded-xl border bg-muted/30 p-3 text-sm"
      aria-label="بانک مرخصی استحقاقی"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>
          بانک مرخصی · {monthsFa[bank.month]}{' '}
          {bank.year.toLocaleString('fa-IR', { useGrouping: false })}
        </strong>
        <span className="font-semibold text-primary">
          قابل استفاده تا پایان سال {durationFa(bank.available)}
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {info.map(([label, amount]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs leading-5 text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-medium">{durationFa(amount)}</dd>
          </div>
        ))}
      </dl>
    </section>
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
  value,
  onChange,
  preview,
  disabled,
}: {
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
}: {
  id: string;
  version: number;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <details className="space-y-3 rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer font-semibold text-destructive">
        لغو درخواست
      </summary>
      <p>با لغو درخواست، اثر آن از کارکرد و بانک مرخصی برداشته می‌شود.</p>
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
