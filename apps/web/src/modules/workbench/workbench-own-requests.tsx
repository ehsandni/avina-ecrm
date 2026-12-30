'use client';
import {
  RequestStatus,
  RequestFields,
  RequestProgress,
  requestCalendarDate,
} from './request-progress';
import { CancelPolicy, PolicyHistory } from './work-policy-fields';
import { MissionDetails, MissionFinanceEditor } from './mission-fields';
import { hrRequest } from '@/modules/hr/hr-api';

import {
  FilePenLine,
  CalendarDays,
  ClipboardCheck,
  FileText,
  Wallet,
  CalendarRange,
  BriefcaseBusiness,
  Clock3,
  CircleX,
  ArchiveRestore,
  RefreshCw,
  RotateCcw,
  Search,
  Plus,
  Trash,
  Check,
  X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import {
  Alert,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EmptyState,
  Skeleton,
} from '@/components/ui';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';
import { formatSalesMoney } from '@/components/ui/money-input';
import { requestPersonLabel } from './request-people';

import ui from './workbench.module.css';
import { WorkbenchSelect } from './workbench-select';
import { DatePicker } from '@/components/ui/date-picker';
import { tehranDay } from './calendar-model';
import {
  canReview,
  recordWorkbenchDecision,
  type WorkbenchDecision,
} from './workbench-request-decision';
import { requestStage } from './request-progress';

type WorkbenchRequest = Awaited<
  ReturnType<typeof customerAffairsApi.workbenchRequests>
>['data'][number];

export function WorkbenchOwnRequests({
  loadRequests = customerAffairsApi.workbenchRequests,
  onNewRequest,
}: {
  loadRequests?: typeof customerAffairsApi.workbenchRequests;
  onNewRequest?: () => void;
}) {
  const [archive, setArchive] = useState(false);
  const [withdraw, setWithdraw] = useState<WorkbenchRequest | null>(null);
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filtering, setFiltering] = useState(false);
  const rangeErrorId = useId();
  const invalidRange = Boolean(from && to && from > to);
  function changeDateRange(nextFrom: string, nextTo: string) {
    if (nextFrom === from && nextTo === to) return;
    setRows([]);
    setError('');
    setFiltering(!(nextFrom && nextTo && nextFrom > nextTo));
    setFrom(nextFrom);
    setTo(nextTo);
  }
  function clearFilters() {
    setQuery('');
    setStatus('all');
    changeDateRange('', '');
  }
  const [status, setStatus] = useState('all');
  const [rows, setRows] = useState<WorkbenchRequest[]>([]);
  const [selected, setSelected] = useState<WorkbenchRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const removed = useRef(new Set<string>());
  const reviewLock = useRef(false);
  const [reviewing, setReviewing] = useState(false);
  const [decision, setDecision] = useState<{
    row: WorkbenchRequest;
    status: WorkbenchDecision;
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const revisionInput = useRef<HTMLTextAreaElement>(null);
  const cancelDecision = useRef<HTMLButtonElement>(null);
  function chooseDecision(row: WorkbenchRequest, status: WorkbenchDecision) {
    setDecisionError('');
    setDecisionReason('');
    setDecision({ row, status });
  }
  async function confirmDecision() {
    if (!decision || reviewLock.current) return;
    const { row, status } = decision;
    reviewLock.current = true;
    setReviewing(true);
    setDecisionError('');
    try {
      if (status === 'DELETE') setRemoving(row.id);
      await recordWorkbenchDecision(row, status, decisionReason.trim());
      if (status === 'DELETE') {
        removed.current.add(row.id);
        setRows((current) => current.filter((item) => item.id !== row.id));
      }
      setDecision(null);
      setSelected(null);
      setRefresh((current) => current + 1);
    } catch (cause) {
      setDecisionError(
        cause instanceof Error ? cause.message : 'ثبت نتیجه انجام نشد.',
      );
    } finally {
      reviewLock.current = false;
      setReviewing(false);
      setRemoving(null);
    }
  }
  const [refresh, setRefresh] = useState(0);
  const [mode, setMode] = useState<'all' | 'incoming' | 'outgoing'>('outgoing');
  const params = useSearchParams();
  const requestedId = params.get('request');
  const openedRequest = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    if (invalidRange) return () => controller.abort();
    const load = () => {
      void loadRequests(controller.signal, archive, {
        createdFrom: from,
        createdTo: to,
      })
        .then(({ data: loaded }) => {
          const data = loaded;
          if (active) {
            setRows(
              archive
                ? data
                : data.filter((row) => !removed.current.has(row.id)),
            );
            setError('');
            setSelected((current) =>
              current
                ? (data.find((row) => row.id === current.id) ?? null)
                : null,
            );
            if (requestedId && openedRequest.current !== requestedId) {
              const request = data.find((row) => row.id === requestedId);
              if (request) {
                openedRequest.current = requestedId;
                setSelected(request);
              }
            }
          }
        })
        .catch((cause) => {
          if (active)
            setError(
              cause instanceof Error
                ? cause.message
                : 'درخواست‌ها دریافت نشدند.',
            );
        })
        .finally(() => {
          if (active) {
            setLoading(false);
            setFiltering(false);
          }
        });
    };
    load();
    const onFocus = () => load();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 30000);
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh, requestedId, loadRequests, archive, from, to, invalidRange]);
  if (loading) return <Skeleton className="h-32" />;
  const scoped = rows.filter(
    (row) =>
      archive ||
      mode === 'all' ||
      row.direction === mode ||
      row.direction === 'self',
  );
  const stages = [
    ...new Set(
      scoped
        .filter((row) => row.status !== 'EXPIRED')
        .map((row) => requestStage(row).label),
    ),
  ];
  if (status !== 'all' && !stages.includes(status)) stages.unshift(status);
  const activeStage = status;
  const hasFilters = Boolean(query || activeStage !== 'all' || from || to);
  const visibleRows = scoped
    .filter((row) => {
      if (!from && !to) return true;
      const registered = row.createdAt ? tehranDay(row.createdAt) : null;
      return Boolean(
        registered &&
        (!from || registered >= from) &&
        (!to || registered <= to),
      );
    })
    .filter(
      (row) =>
        (activeStage === 'all' || requestStage(row).label === activeStage) &&
        [
          row.subject,
          row.trackingNumber,
          row.senderName,
          row.senderJobTitle,
          row.recipientJobTitle,
          row.recipientName,
          row.destinationUnit,
        ]
          .join(' ')
          .toLocaleLowerCase('fa')
          .includes(query.trim().toLocaleLowerCase('fa')),
    )
    .sort(compareRequests);
  return (
    <section
      className={ui.requestsPanel}
      aria-labelledby="workbench-own-requests-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold" id="workbench-own-requests-title">
            {archive ? 'حذف‌شده‌های من' : 'کارتابل درخواست‌ها'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            درخواست‌های دریافتی را بررسی و وضعیت درخواست‌های ارسالی را پیگیری
            کنید.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {' '}
          <button
            type="button"
            aria-pressed={archive}
            className="inline-flex items-center gap-2 min-h-11 rounded-xl border border-border px-3 text-sm font-medium text-muted-foreground hover:bg-muted focus-visible:ring-2"
            onClick={() => {
              setArchive(!archive);
              setRows([]);
              setLoading(true);
              setMode('outgoing');
              setStatus('all');
              setQuery('');
              setFrom('');
              setTo('');
            }}
          >
            {archive ? <ArchiveRestore size={16} /> : <Trash size={16} />}{' '}
            {archive ? 'بازگشت به کارتابل' : 'حذف‌شده‌های من'}
          </button>
          {onNewRequest && (
            <Button onClick={onNewRequest}>
              <Plus className="size-4" aria-hidden="true" />
              درخواست جدید
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRefresh((value) => value + 1)}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            به‌روزرسانی
          </Button>
        </div>
      </div>
      {!archive && (
        <div
          className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl border bg-surface p-1"
          role="group"
          aria-label="فیلتر درخواست‌ها"
        >
          {(
            [
              ['outgoing', 'درخواست‌های من'],
              ['incoming', 'درخواست‌های ارجاع‌شده به من'],
              ['all', 'همه درخواست‌ها'],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              variant={mode === value ? 'primary' : 'ghost'}
              className="max-sm:px-2 max-sm:text-xs max-sm:min-h-11"
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value);
                setStatus('all');
              }}
            >
              {label}
              <span className={ui.requestCount}>
                {rows
                  .filter(
                    (r) =>
                      value === 'all' ||
                      r.direction === value ||
                      r.direction === 'self',
                  )
                  .length.toLocaleString('fa-IR')}
              </span>
            </Button>
          ))}
        </div>
      )}
      <div className={ui.requestTools}>
        <label className={ui.requestSearch}>
          <Search aria-hidden="true" />
          <input
            aria-label="جست‌وجوی درخواست‌ها"
            placeholder="عنوان، کد پیگیری یا نام همکار"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className={ui.requestStatus}>
          <WorkbenchSelect
            label="فیلتر وضعیت درخواست‌ها"
            value={activeStage}
            onValueChange={setStatus}
            options={[
              { value: 'all', label: 'همه وضعیت‌ها' },
              ...stages.map((value) => ({ value, label: value })),
            ]}
          />
        </div>
        <div
          className={ui.requestDates}
          role="group"
          aria-label="تاریخ ثبت درخواست"
        >
          <div className={ui.requestDate}>
            <span>از تاریخ</span>
            <DatePicker
              value={from}
              onChange={(value) => changeDateRange(value, to)}
              calendarDirection="rtl"
              aria-label="از تاریخ ثبت درخواست"
              aria-invalid={invalidRange}
              aria-describedby={invalidRange ? rangeErrorId : undefined}
            />
          </div>
          <div className={ui.requestDate}>
            <span>تا تاریخ</span>
            <DatePicker
              value={to}
              onChange={(value) => changeDateRange(from, value)}
              calendarDirection="rtl"
              aria-label="تا تاریخ ثبت درخواست"
              aria-invalid={invalidRange}
              aria-describedby={invalidRange ? rangeErrorId : undefined}
            />
          </div>
          {hasFilters && (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 w-11 shrink-0 p-0 text-muted-foreground"
              aria-label="پاک‌کردن فیلترها"
              title="پاک‌کردن فیلترها"
              onClick={clearFilters}
            >
              <RotateCcw className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      {invalidRange && (
        <p id={rangeErrorId} role="alert" className="text-sm text-destructive">
          تاریخ پایان باید برابر یا بعد از تاریخ شروع باشد.
        </p>
      )}
      {filtering && <Skeleton className="h-32" />}
      {error ? (
        <Alert
          tone="error"
          title="درخواست‌های من دریافت نشدند"
          description={error}
        />
      ) : null}
      {!error && !filtering && !invalidRange && !visibleRows.length ? (
        <EmptyState
          icon={ClipboardCheck}
          title={
            hasFilters
              ? 'درخواستی با این فیلترها پیدا نشد'
              : mode === 'outgoing'
                ? 'هنوز درخواستی ثبت نکرده‌اید'
                : 'درخواستی در این فهرست نیست'
          }
          description={
            hasFilters
              ? 'عبارت جست‌وجو، وضعیت یا بازهٔ تاریخ را تغییر دهید.'
              : 'با «درخواست جدید» موضوع را ثبت کنید و وضعیت رسیدگی را همین‌جا ببینید.'
          }
          action={
            hasFilters ? (
              <Button variant="outline" onClick={clearFilters}>
                پاک‌کردن فیلترها
              </Button>
            ) : onNewRequest ? (
              <Button variant="outline" onClick={onNewRequest}>
                ثبت درخواست جدید
              </Button>
            ) : undefined
          }
        />
      ) : null}
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,24rem),1fr))]">
        {visibleRows.map((row) => (
          <Card
            className="overflow-hidden min-w-0 flex flex-col justify-between p-0 shadow-sm transition hover:border-primary/40 hover:shadow-md"
            key={row.id}
          >
            <div className="space-y-4 p-5">
              <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1">
                <RequestIcon row={row} />
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <span className="shrink-0 py-1 text-xs font-medium leading-5 text-muted-foreground">
                    {row.direction === 'incoming'
                      ? 'دریافتی'
                      : row.direction === 'self'
                        ? 'برای خودم'
                        : 'ارسالی'}
                  </span>
                  <RequestStatus row={row} compact />
                </div>
                <h3 className="col-start-2 break-words text-base font-bold">
                  {row.subject}
                </h3>
              </div>
              <Registration row={row} />
              <RevisionNote row={row} compact />
              <dl className="grid gap-3 rounded-xl border border-border p-3">
                <div>
                  <dt className="text-xs text-muted-foreground">فرستنده</dt>
                  <dd className="mt-1 break-words text-sm font-semibold">
                    {requestPersonLabel(row, 'sender')}
                  </dd>
                </div>
                <div className="border-t border-border pt-3">
                  <dt className="text-xs text-muted-foreground">گیرنده</dt>
                  <dd className="mt-1 break-words text-sm font-semibold">
                    {requestPersonLabel(row, 'recipient')}
                  </dd>
                </div>
              </dl>
              {row.leave && (
                <div className="flex items-start gap-2 text-sm">
                  <CalendarDays
                    className="mt-0.5 size-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-xs text-muted-foreground">تاریخ مرخصی</p>
                    <p className="mt-1 font-medium">
                      {requestCalendarDate(row.leave.from)}
                      {row.leave.from !== row.leave.to &&
                        ' تا ' + requestCalendarDate(row.leave.to)}
                      {row.leave.mode === 'ساعتی' &&
                        row.leave.startTime &&
                        row.leave.endTime && (
                          <span className="block" dir="ltr">
                            {row.leave.startTime} – {row.leave.endTime}
                          </span>
                        )}
                    </p>
                  </div>
                </div>
              )}
              {row.advanceAmountRial && (
                <p className="text-sm font-bold">
                  مبلغ مساعده{' '}
                  <bdi dir="ltr">{formatSalesMoney(row.advanceAmountRial)}</bdi>{' '}
                  ریال
                </p>
              )}
            </div>
            <div
              dir="ltr"
              data-request-card-actions=""
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/50 px-4 py-3 text-xs"
            >
              <Button
                dir="rtl"
                size="sm"
                className="min-h-11 px-2.5 font-semibold"
                variant={canReview(row) ? 'outline' : 'primary'}
                onClick={() => setSelected(row)}
              >
                جزئیات درخواست
              </Button>
              {!archive && canReview(row) && (
                <>
                  <Button
                    dir="rtl"
                    size="sm"
                    className="min-h-11 px-2.5"
                    disabled={reviewing}
                    onClick={() => chooseDecision(row, 'APPROVED')}
                  >
                    <Check className="size-4" aria-hidden="true" />
                    تأیید
                  </Button>
                  <Button
                    dir="rtl"
                    size="sm"
                    variant="outline"
                    className="min-h-11 px-2.5 text-destructive"
                    disabled={reviewing}
                    onClick={() => chooseDecision(row, 'REJECTED')}
                  >
                    <X className="size-4" aria-hidden="true" />
                    رد
                  </Button>
                </>
              )}
              {!archive && row.canWithdraw && row.version && (
                <Button
                  dir="rtl"
                  size="sm"
                  variant="outline"
                  className="min-h-11 gap-2 border-amber-300 bg-amber-50 px-3 font-semibold text-amber-900 hover:border-amber-400 hover:bg-amber-100 focus-visible:ring-amber-600 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200 dark:hover:bg-amber-900"
                  onClick={() => setWithdraw(row)}
                >
                  <CircleX aria-hidden="true" className="size-4 shrink-0" />
                  لغو درخواست
                </Button>
              )}
              {!archive &&
                ['APPROVED', 'REJECTED', 'CANCELLED'].includes(row.status) && (
                  <Button
                    dir="rtl"
                    size="sm"
                    variant="destructive"
                    className="min-h-11 border-destructive/60 px-2.5 font-semibold disabled:opacity-70"
                    disabled={removing !== null || row.source === 'hr'}
                    title={
                      row.source === 'hr'
                        ? 'حذف این درخواست از این بخش امکان‌پذیر نیست.'
                        : undefined
                    }
                    onClick={() => chooseDecision(row, 'DELETE')}
                  >
                    <Trash className="size-4" aria-hidden="true" />
                    حذف درخواست
                  </Button>
                )}
              {row.direction === 'outgoing' &&
                row.policy?.applied &&
                !row.policy.cancelledAt &&
                row.status === 'APPROVED' && (
                  <p dir="rtl" className="w-full text-muted-foreground">
                    برای لغو درخواست تأییدشده با مدیر منابع انسانی تماس بگیرید.
                  </p>
                )}
            </div>
          </Card>
        ))}
      </div>
      <Dialog
        open={!!withdraw}
        onOpenChange={(open) => {
          if (!open) setWithdraw(null);
        }}
      >
        <DialogContent dir="rtl">
          <DialogTitle>لغو درخواست</DialogTitle>
          <DialogDescription>
            {withdraw?.subject} · {withdraw?.trackingNumber}
          </DialogDescription>
          {withdraw?.version && (
            <CancelPolicy
              expanded
              id={withdraw.id}
              version={withdraw.version}
              onDone={() => {
                setWithdraw(null);
                setRefresh((r) => r + 1);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => !open && setSelected(null)}
      >
        <DialogContent
          dir="rtl"
          className="max-w-2xl max-h-[88dvh] overflow-y-auto p-0"
        >
          {selected ? (
            <div className="text-sm">
              <div className="border-b bg-surface p-5 pe-14">
                <div className="flex items-start gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
                    <FileText className="size-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <DialogTitle className="truncate text-xl font-black">
                      {selected.subject}
                    </DialogTitle>
                    <DialogDescription className="mt-1 text-muted-foreground">
                      {selected.direction === 'incoming'
                        ? 'درخواست دریافتی در میزکار شما'
                        : 'درخواست ارسالی از میزکار شما'}
                    </DialogDescription>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <RequestStatus row={selected} />
                  {canReview(selected) && (
                    <div
                      dir="ltr"
                      className="grid w-full grid-cols-3 gap-1.5 sm:gap-3 [&_button]:h-auto [&_button]:min-h-11 [&_button]:gap-1 [&_button]:whitespace-normal [&_button]:px-1 [&_button]:text-xs sm:[&_button]:text-sm"
                      role="group"
                      aria-label="رسیدگی به درخواست"
                    >
                      <Button
                        dir="rtl"
                        size="sm"
                        className="min-h-11"
                        disabled={reviewing}
                        onClick={() => chooseDecision(selected, 'APPROVED')}
                      >
                        <Check className="size-4" aria-hidden="true" />
                        تأیید درخواست
                      </Button>
                      <Button
                        dir="rtl"
                        size="sm"
                        variant="outline"
                        className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
                        disabled={reviewing}
                        onClick={() =>
                          chooseDecision(selected, 'NEEDS_REVISION')
                        }
                      >
                        <FilePenLine className="size-4 shrink-0" aria-hidden />
                        نیازمند اصلاح
                      </Button>
                      <Button
                        dir="rtl"
                        size="sm"
                        variant="outline"
                        className="min-h-11 text-destructive"
                        disabled={reviewing}
                        onClick={() => chooseDecision(selected, 'REJECTED')}
                      >
                        <X className="size-4" aria-hidden="true" />
                        رد درخواست
                      </Button>
                    </div>
                  )}
                </div>
              </div>
              <div className="space-y-4 p-4 sm:p-6">
                <Registration row={selected} />
                {error ? <Alert tone="error" title={error} /> : null}

                <RequestFields row={selected} />
                {!selected.policy && <RevisionNote row={selected} />}
                {selected.substituteStatus ? (
                  <div className="space-y-3 rounded-xl border p-4">
                    <p>
                      جانشینی:{' '}
                      {selected.substituteStatus === 'APPROVED'
                        ? 'تأییدشده'
                        : selected.substituteStatus === 'REJECTED'
                          ? 'ردشده'
                          : 'در انتظار پاسخ'}
                    </p>
                    {selected.substituteReview &&
                    selected.substituteStatus === 'PENDING' &&
                    ![
                      'APPROVED',
                      'REJECTED',
                      'EXPIRED',
                      'CLOSED',
                      'CANCELLED',
                    ].includes(selected.status) ? (
                      <div className="flex gap-2">
                        {(['APPROVED', 'REJECTED'] as const).map((status) => (
                          <Button
                            key={status}
                            variant={
                              status === 'APPROVED' ? 'primary' : 'outline'
                            }
                            disabled={removing !== null}
                            onClick={async () => {
                              setRemoving(selected.id);
                              try {
                                if (selected.source === 'hr')
                                  await hrRequest(
                                    `/leave-substitutes/${selected.id}`,
                                    {
                                      method: 'PATCH',
                                      headers: {
                                        'content-type': 'application/json',
                                      },
                                      body: JSON.stringify({
                                        version: selected.version,
                                        status,
                                      }),
                                    },
                                  );
                                else
                                  await customerAffairsApi.reviewLeaveSubstitute(
                                    selected.id,
                                    selected.version!,
                                    status,
                                  );
                                setRefresh((r) => r + 1);
                                setSelected(null);
                              } catch (cause) {
                                setError(
                                  cause instanceof Error
                                    ? cause.message
                                    : 'ثبت پاسخ انجام نشد.',
                                );
                              } finally {
                                setRemoving(null);
                              }
                            }}
                          >
                            {status === 'APPROVED'
                              ? 'تأیید جانشینی'
                              : 'رد جانشینی'}
                          </Button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <dl className="grid grid-cols-2 gap-3 text-muted-foreground">
                  <div className="rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">فرستنده</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {requestPersonLabel(selected, 'sender')}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">گیرنده</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {requestPersonLabel(selected, 'recipient')}
                    </dd>
                  </div>
                  <div className="col-span-full rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">واحد مقصد</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {selected.destinationUnit ?? 'تعیین نشده'}
                    </dd>
                  </div>
                </dl>
                {selected.mission && (
                  <>
                    <MissionDetails
                      mission={selected.mission}
                      id={selected.id}
                    />
                    {selected.direction !== 'incoming' &&
                      (!selected.policy ||
                        (selected.policy.applied &&
                          !selected.policy.cancelledAt)) &&
                      selected.branchId &&
                      selected.version && (
                        <MissionFinanceEditor
                          mission={selected.mission}
                          id={selected.id}
                          version={selected.version}
                          branchId={selected.branchId}
                          onSaved={() => setRefresh((v) => v + 1)}
                        />
                      )}
                  </>
                )}
                {selected.policy ? (
                  <PolicyHistory view={selected.policy} />
                ) : (
                  selected.leave && <RequestProgress row={selected} />
                )}
                {selected.canWithdraw && selected.version && (
                  <CancelPolicy
                    id={selected.id}
                    version={selected.version}
                    onDone={() => {
                      setSelected(null);
                      setRefresh((r) => r + 1);
                    }}
                  />
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(decision)}
        onOpenChange={(open) => {
          if (!open && !reviewing) setDecision(null);
        }}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[90dvh] max-w-md overflow-y-auto p-0"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (decision?.status === 'NEEDS_REVISION')
              revisionInput.current?.focus();
            else cancelDecision.current?.focus();
          }}
        >
          {decision && (
            <>
              {decision.status === 'NEEDS_REVISION' ? (
                <div className="space-y-5 p-5 sm:p-6">
                  <div className="flex items-start gap-3 pe-6">
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      <FilePenLine className="size-5" aria-hidden />
                    </span>
                    <div>
                      <DialogTitle className="text-lg font-bold">
                        بازگرداندن برای اصلاح
                      </DialogTitle>
                      <p className="mt-1 break-words text-sm text-muted-foreground">
                        {decision.row.subject}
                      </p>
                    </div>
                  </div>
                  <DialogDescription className="text-sm leading-7">
                    درخواست به فرستنده برمی‌گردد. توضیح شما در «درخواست‌های من»
                    به او نمایش داده می‌شود.
                  </DialogDescription>
                  <label className="grid gap-2 text-sm">
                    <span className="font-semibold">
                      توضیحات اصلاح{' '}
                      <span className="font-normal text-muted-foreground">
                        (اختیاری)
                      </span>
                    </span>
                    <textarea
                      ref={revisionInput}
                      disabled={reviewing}
                      dir="auto"
                      maxLength={500}
                      rows={4}
                      value={decisionReason}
                      onChange={(e) => setDecisionReason(e.target.value)}
                      placeholder="کدام بخش درخواست باید اصلاح شود؟"
                      className="min-h-28 resize-y rounded-xl border border-input bg-surface px-3 py-2 leading-7 outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/25"
                    />
                    <span
                      dir="ltr"
                      aria-hidden
                      className="justify-self-end text-xs tabular-nums text-muted-foreground"
                    >
                      {decisionReason.length.toLocaleString('fa-IR')} / ۵۰۰
                    </span>
                  </label>
                  {decisionError && (
                    <Alert tone="error" title={decisionError} />
                  )}
                </div>
              ) : (
                <div className="space-y-3 p-6">
                  <div
                    className={
                      decision.status === 'DELETE' ||
                      decision.status === 'REJECTED'
                        ? 'grid size-11 place-items-center rounded-xl bg-destructive/10 text-destructive'
                        : 'grid size-11 place-items-center rounded-xl bg-primary/10 text-primary'
                    }
                  >
                    {decision.status === 'DELETE' ? (
                      <Trash className="size-5" aria-hidden="true" />
                    ) : decision.status === 'REJECTED' ? (
                      <X className="size-5" aria-hidden="true" />
                    ) : (
                      <Check className="size-5" aria-hidden="true" />
                    )}
                  </div>
                  <DialogTitle className="text-lg font-bold">
                    {decision.status === 'DELETE'
                      ? 'حذف این درخواست؟'
                      : decision.status === 'APPROVED'
                        ? 'تأیید این درخواست؟'
                        : decision.status === 'REJECTED'
                          ? 'رد این درخواست؟'
                          : 'بازگرداندن برای اصلاح؟'}
                  </DialogTitle>
                  <p className="break-words font-semibold">
                    {decision.row.subject}
                  </p>
                  <DialogDescription>
                    {decision.status === 'DELETE'
                      ? 'حذف فقط درخواست را از کارتابل شما پنهان می‌کند و آن را لغو نمی‌کند. درخواست‌های ارسالی در «حذف‌شده‌های من» قابل پیگیری هستند.'
                      : decision.status === 'APPROVED'
                        ? 'تأیید شما در گردش بررسی درخواست ثبت می‌شود. ادامه مراحل مطابق مسیر تعیین‌شده انجام خواهد شد.'
                        : decision.status === 'REJECTED'
                          ? 'نتیجه رد درخواست برای فرستنده ثبت و ارسال می‌شود.'
                          : 'درخواست با وضعیت نیازمند اصلاح به فرستنده بازگردانده می‌شود.'}
                  </DialogDescription>
                  {decision.row.policy && decision.status === 'REJECTED' && (
                    <label className="grid gap-2 text-sm">
                      دلیل تصمیم *
                      <textarea
                        className="rounded-lg border bg-background p-3"
                        required
                        maxLength={500}
                        value={decisionReason}
                        onChange={(e) => setDecisionReason(e.target.value)}
                      />
                    </label>
                  )}
                  {decisionError && (
                    <Alert tone="error" title={decisionError} />
                  )}
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-3 border-t bg-muted/30 px-6 py-4">
                <Button
                  ref={cancelDecision}
                  variant="outline"
                  disabled={reviewing}
                  onClick={() => setDecision(null)}
                >
                  انصراف
                </Button>
                <Button
                  variant={
                    decision.status === 'DELETE' ||
                    decision.status === 'REJECTED'
                      ? 'destructive'
                      : 'primary'
                  }
                  disabled={
                    reviewing ||
                    (!!decision.row.policy &&
                      decision.status === 'REJECTED' &&
                      !decisionReason.trim())
                  }
                  onClick={() => void confirmDecision()}
                >
                  {reviewing
                    ? 'در حال ثبت…'
                    : decision.status === 'DELETE'
                      ? 'بله، حذف درخواست'
                      : decision.status === 'APPROVED'
                        ? 'ثبت تأیید'
                        : decision.status === 'REJECTED'
                          ? 'ثبت رد درخواست'
                          : 'ارسال برای اصلاح'}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function RequestIcon({ row }: { row: WorkbenchRequest }) {
  const [Icon, color] = row.advanceAmountRial
    ? ([
        Wallet,
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
      ] as const)
    : row.leave || row.policy?.kind === 'leave'
      ? ([
          CalendarRange,
          'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300',
        ] as const)
      : row.mission || row.policy?.kind === 'mission'
        ? ([
            BriefcaseBusiness,
            'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300',
          ] as const)
        : row.policy?.kind === 'correction' ||
            row.subject.includes('اصلاح تردد')
          ? ([
              Clock3,
              'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300',
            ] as const)
          : ([
              FileText,
              'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
            ] as const);
  return (
    <span
      className={
        'row-span-2 grid size-11 shrink-0 place-items-center rounded-2xl ' +
        color
      }
    >
      <Icon className="size-5" aria-hidden />
    </span>
  );
}

function RevisionNote({
  row,
  compact = false,
}: {
  row: WorkbenchRequest;
  compact?: boolean;
}) {
  if (
    !row.revisionNote ||
    row.direction === 'incoming' ||
    row.status !== 'NEEDS_REVISION'
  )
    return null;
  return (
    <aside className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
      <h4 className="flex items-center gap-2 font-bold">
        <FilePenLine aria-hidden className="size-4" />
        توضیحات اصلاح
      </h4>
      <p
        dir="auto"
        className={
          'mt-1 whitespace-pre-wrap break-words leading-6 [overflow-wrap:anywhere] ' +
          (compact ? 'line-clamp-2' : '')
        }
      >
        {row.revisionNote}
      </p>
    </aside>
  );
}

export function compareRequests(a: WorkbenchRequest, b: WorkbenchRequest) {
  const rank = (row: WorkbenchRequest) =>
    row.financeAwaitingPayment ? 0 : row.financePaid ? 2 : 1;
  const priority = rank(a) - rank(b);
  if (priority) return priority;
  const stamp = (row: WorkbenchRequest) =>
    Date.parse(row.createdAt ?? row.policy?.createdAt ?? '') || 0;
  return (stamp(b) - stamp(a)) * (rank(a) === 1 ? 1 : -1);
}
function Registration({ row }: { row: WorkbenchRequest }) {
  const stamp = row.createdAt ?? row.policy?.createdAt;
  if (!stamp) return null;
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <CalendarDays className="size-4" aria-hidden />
      تاریخ ثبت درخواست
      <time className="ms-auto" dateTime={stamp}>
        {new Date(stamp).toLocaleString('fa-IR', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Tehran',
        })}
      </time>
    </div>
  );
}
