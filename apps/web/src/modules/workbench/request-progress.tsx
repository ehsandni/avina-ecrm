import type { WorkbenchRequestItemV1 as Row } from '@nora/contracts';
import {
  Check,
  Clock3,
  CircleDashed,
  X,
  PencilLine,
  ListChecks,
} from 'lucide-react';
import { formatSalesMoney } from '@/components/ui/money-input';
import { leaveDescription } from './leave-description';
import { workbenchRequestStatusLabel } from './workbench-request-status';

const styles = {
  done: 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
  waiting: 'bg-amber-500/10 text-amber-900 dark:text-amber-300',
  stop: 'bg-red-500/10 text-red-800 dark:text-red-300',
  revision: 'bg-orange-500/10 text-orange-800 dark:text-orange-300',
  other: 'bg-primary/10 text-primary',
  later: 'bg-muted text-muted-foreground',
};
const icons = {
  done: Check,
  waiting: Clock3,
  stop: X,
  revision: PencilLine,
  other: ListChecks,
  later: CircleDashed,
};
export function requestStage(
  row: Pick<
    Row,
    | 'status'
    | 'progress'
    | 'policy'
    | 'destinationUnit'
    | 'leave'
    | 'mission'
    | 'financeForwarded'
    | 'financeAwaitingPayment'
    | 'financePaid'
    | 'advanceAmountRial'
    | 'substituteStatus'
  > & { subject?: string },
): { tone: keyof typeof styles; label: string } {
  if (row.financePaid) return { tone: 'done', label: 'پرداخت شده' };
  if (row.financeAwaitingPayment)
    return { tone: 'waiting', label: 'در انتظار پرداخت' };
  if (
    row.policy?.kind === 'mission' &&
    row.policy.applied &&
    row.mission?.finance
  ) {
    switch (row.status) {
      case 'IN_PROGRESS':
        return { tone: 'waiting', label: 'در انتظار بررسی هزینه مأموریت' };
      case 'APPROVED':
        return { tone: 'done', label: 'هزینه مأموریت تأیید شد' };
      case 'REJECTED':
        return { tone: 'stop', label: 'هزینه مأموریت رد شد' };
      case 'NEEDS_REVISION':
        return { tone: 'revision', label: 'هزینه مأموریت نیاز به اصلاح دارد' };
    }
  }
  switch (row.status) {
    case 'CANCELLED':
    case 'EXPIRED':
      return { tone: 'stop', label: workbenchRequestStatusLabel(row.status) };
    case 'REJECTED':
      return { tone: 'stop', label: 'درخواست رد شد' };
    case 'NEEDS_REVISION':
      return { tone: 'revision', label: 'در انتظار اصلاح درخواست' };
    case 'APPROVED':
      return {
        tone: 'done',
        label: row.financeForwarded
          ? 'تأیید نهایی و ارجاع به مالی'
          : 'تأیید نهایی شد',
      };
    case 'DONE':
    case 'CLOSED':
      return { tone: 'done', label: workbenchRequestStatusLabel(row.status) };
    case 'NEW': {
      const current = row.policy?.stages.find((s) => s.status === 'CURRENT');
      if (current)
        return {
          tone: 'waiting',
          label:
            'در انتظار تأیید ' +
            {
              substitute: 'جانشین',
              manager: 'مدیر واحد',
              hr: 'مدیر منابع انسانی',
              executive: 'مدیر ارشد',
            }[current.stage],
        };
      const automatic =
        row.leave ||
        row.mission ||
        row.advanceAmountRial ||
        row.subject === 'درخواست اصلاح تردد';
      const action = automatic ? 'در انتظار تأیید' : 'در انتظار بررسی';
      const unit = row.destinationUnit?.trim();
      const reviewer = automatic
        ? unit?.includes('منابع انسانی') ||
          unit?.includes('سرمایه انسانی') ||
          (row.progress?.managerApproved && !row.progress.hrApproved)
          ? 'مدیر منابع انسانی'
          : unit?.includes('عامل') || unit === 'مدیریت'
            ? 'مدیرعامل'
            : unit
              ? 'مدیر ' + unit
              : ''
        : unit;
      return {
        tone: 'waiting',
        label: reviewer ? action + ' ' + reviewer : action,
      };
    }
    default:
      return { tone: 'other', label: workbenchRequestStatusLabel(row.status) };
  }
}
export function RequestStatus({
  row,
  compact = false,
}: {
  row: Row;
  compact?: boolean;
}) {
  const { tone, label } = requestStage(row);
  const Icon = icons[tone];
  return (
    <span
      className={
        'inline-flex max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold leading-5 break-words ' +
        styles[tone]
      }
    >
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span>
        <span className={compact ? 'sr-only' : 'font-normal'}>وضعیت · </span>
        {label}
      </span>
    </span>
  );
}
export const requestCalendarDate = (v: string) =>
  new Date(v + 'T00:00:00Z').toLocaleDateString('fa-IR', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
export function RequestFields({ row }: { row: Row }) {
  const l = row.leave;
  const fields = l
    ? ([
        ['مدت مرخصی', l.mode],
        ['جانشین احتمالی', l.substitute || 'بدون جانشین'],
        [
          l.mode === 'ساعتی' ? 'تاریخ مرخصی' : 'از تاریخ',
          requestCalendarDate(l.from),
        ],
        [
          'تا تاریخ',
          l.mode === 'روزانه' ? requestCalendarDate(l.to) : undefined,
        ],
        ['ساعت شروع', l.startTime],
        ['ساعت پایان', l.endTime],
        ['نوع مرخصی', l.leaveType, true],
        [
          'دلیل مرخصی',
          l.reason !== leaveDescription(row.description, l, false).trim()
            ? l.reason
            : undefined,
          true,
        ],
      ] as const)
    : [];
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="col-span-full rounded-xl border border-border p-4">
        <dt className="text-xs font-bold text-muted-foreground">شرح درخواست</dt>
        <dd className="mt-1 whitespace-pre-wrap break-words leading-7">
          {leaveDescription(row.description, l, false) ||
            'شرحی برای این درخواست ثبت نشده است.'}
        </dd>
      </div>
      {row.advanceAmountRial && (
        <div className="col-span-full rounded-xl border p-3">
          <dt className="text-xs text-muted-foreground">مبلغ مساعده</dt>
          <dd className="mt-1 font-bold">
            <bdi dir="ltr">{formatSalesMoney(row.advanceAmountRial)}</bdi> ریال
          </dd>
        </div>
      )}
      {fields.map(([name, value, wide]) =>
        value ? (
          <div
            key={name}
            className={
              (wide ? 'col-span-full ' : '') +
              'min-w-0 rounded-xl border border-border px-3 py-2'
            }
          >
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd className="mt-1 break-words font-semibold">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}
export function RequestProgress({ row }: { row: Row }) {
  const stage = requestStage(row);
  const steps: { label: string; tone: keyof typeof styles }[] = [
    { label: 'ثبت درخواست', tone: 'done' },
  ];
  if (row.progress?.managerApproved)
    steps.push({ label: 'تأیید مدیر واحد', tone: 'done' });
  if (row.progress?.hrApproved)
    steps.push({ label: 'تأیید منابع انسانی', tone: 'done' });
  steps.push(stage);
  if (stage.tone === 'waiting')
    steps.push({ label: 'نتیجه نهایی', tone: 'later' });
  return (
    <section className="rounded-2xl border border-border p-4">
      <h3 className="mb-4 flex items-center gap-2 font-bold">
        <ListChecks className="size-5 text-primary" />
        روند بررسی درخواست
      </h3>
      <ol aria-label="روند بررسی درخواست" className="grid gap-1">
        {steps.map(({ tone, label }, i) => {
          const Icon = icons[tone];
          const current = tone !== 'done' && tone !== 'later';
          return (
            <li
              key={label}
              aria-current={current ? 'step' : undefined}
              className={
                'relative flex items-center gap-3 rounded-xl px-2 py-2 ' +
                (current ? styles[tone] : '')
              }
            >
              {i < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute start-[1.375rem] top-[calc(50%+1rem)] h-5 border-s-2 border-border"
                />
              )}
              <span
                className={
                  'grid size-8 shrink-0 place-items-center rounded-full ' +
                  styles[tone]
                }
              >
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 break-words font-semibold">{label}</span>
              <small className="ms-auto shrink-0">
                {tone === 'done'
                  ? 'انجام‌شده'
                  : tone === 'later'
                    ? 'در پیش'
                    : tone === 'stop'
                      ? 'پایان بررسی'
                      : 'مرحله فعلی'}
              </small>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
