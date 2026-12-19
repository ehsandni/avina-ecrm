'use client';
import { MissionDetails, MissionFinanceEditor } from './mission-fields';
import { leaveDescription } from '@/modules/workbench/leave-description';
import { hrRequest } from '@/modules/hr/hr-api';

import {
  Building2,
  ClipboardCheck,
  Clock3,
  FileText,
  RefreshCw,
  Search,
  Plus,
  Trash,
  UserRound,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import {
  Alert,
  Badge,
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
import { workbenchDate } from './model';
import ui from './workbench.module.css';
import { workbenchRequestPriorityLabel } from './workbench-request-priority';
import {
  shouldShowWorkbenchRequestStatus,
  workbenchApprovalProgressLabel,
  workbenchRequestStatusLabel,
} from './workbench-request-status';

type WorkbenchRequest = Awaited<
  ReturnType<typeof customerAffairsApi.workbenchRequests>
>['data'][number];

export function WorkbenchOwnRequests({
  onNewRequest,
}: {
  onNewRequest?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [rows, setRows] = useState<WorkbenchRequest[]>([]);
  const [selected, setSelected] = useState<WorkbenchRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const removed = useRef(new Set<string>());
  const reviewLock = useRef(false);
  const [reviewing, setReviewing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [mode, setMode] = useState<'all' | 'incoming' | 'outgoing'>('outgoing');
  const params = useSearchParams();
  const requestedId = params.get('request');
  const openedRequest = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    const load = () => {
      void customerAffairsApi
        .workbenchRequests()
        .then(({ data }) => {
          if (active) {
            setRows(data.filter((row) => !removed.current.has(row.id)));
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
          if (active) setLoading(false);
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
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh, requestedId]);
  if (loading) return <Skeleton className="h-32" />;
  const visibleRows = rows.filter(
    (row) =>
      (mode === 'all' || row.direction === mode || row.direction === 'self') &&
      (status === 'all' || row.status === status) &&
      [
        row.subject,
        row.trackingNumber,
        row.senderName,
        row.recipientName,
        row.destinationUnit,
      ]
        .join(' ')
        .toLocaleLowerCase('fa')
        .includes(query.trim().toLocaleLowerCase('fa')),
  );
  return (
    <section
      className={ui.requestsPanel}
      aria-labelledby="workbench-own-requests-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold" id="workbench-own-requests-title">
            کارتابل درخواست‌ها
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            درخواست‌های دریافتی را بررسی و وضعیت درخواست‌های ارسالی را پیگیری
            کنید.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onNewRequest && (
            <Button onClick={onNewRequest}>
              <Plus className="size-4" aria-hidden="true" />
              درخواست جدید
            </Button>
          )}
          <Badge>{visibleRows.length.toLocaleString('fa-IR')} مورد</Badge>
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
            onClick={() => setMode(value)}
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
        <label className={ui.requestStatus}>
          وضعیت
          <select
            aria-label="فیلتر وضعیت درخواست‌ها"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="all">همه وضعیت‌ها</option>
            {Array.from(new Set(rows.map((r) => r.status))).map((value) => (
              <option key={value} value={value}>
                {workbenchRequestStatusLabel(value)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? (
        <Alert
          tone="error"
          title="درخواست‌های من دریافت نشدند"
          description={error}
        />
      ) : null}
      {!error && !visibleRows.length ? (
        <EmptyState
          icon={ClipboardCheck}
          title={
            query || status !== 'all'
              ? 'درخواستی با این فیلترها پیدا نشد'
              : mode === 'outgoing'
                ? 'هنوز درخواستی ثبت نکرده‌اید'
                : 'درخواستی در این فهرست نیست'
          }
          description={
            query || status !== 'all'
              ? 'عبارت جست‌وجو یا وضعیت را تغییر دهید.'
              : 'با «درخواست جدید» موضوع را ثبت کنید و وضعیت رسیدگی را همین‌جا ببینید.'
          }
          action={
            query || status !== 'all' ? (
              <Button
                variant="outline"
                onClick={() => {
                  setQuery('');
                  setStatus('all');
                }}
              >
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
            className="overflow-hidden min-w-0 flex flex-col justify-between p-0 shadow-none"
            key={row.id}
          >
            <div className="space-y-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
                    <FileText className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs text-muted-foreground">
                      {row.trackingNumber}
                    </p>
                    <h3 className="mt-1 break-words font-bold">
                      {row.subject}
                    </h3>
                  </div>
                </div>
                {shouldShowWorkbenchRequestStatus(
                  row.status,
                  row.id === rows[0]?.id,
                ) ? (
                  <Badge>{workbenchRequestStatusLabel(row.status)}</Badge>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge>
                  {row.direction === 'incoming'
                    ? 'دریافتی'
                    : row.direction === 'self'
                      ? 'برای خودم'
                      : 'ارسالی'}
                </Badge>
                <span className="flex items-center gap-1 text-muted-foreground">
                  <UserRound className="size-3" aria-hidden="true" />
                  از: {row.senderName || 'ثبت‌کننده'} · به:{' '}
                  {row.recipientName || row.destinationUnit || 'واحد مقصد'}
                </span>
              </div>
              <p className="max-h-12 overflow-hidden text-sm leading-6 text-muted-foreground">
                {row.description || 'شرحی برای این درخواست ثبت نشده است.'}
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <span className="flex items-center gap-2 rounded-xl bg-muted/70 px-3 py-2 text-muted-foreground">
                  <Building2
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  {row.destinationUnit ?? 'واحد مقصد'}
                </span>
                <span className="flex items-center gap-2 rounded-xl bg-violet-50 px-3 py-2 font-semibold text-violet-800 dark:bg-violet-950/40 dark:text-violet-100">
                  <Clock3 className="size-4" aria-hidden="true" />
                  فوریت: {workbenchRequestPriorityLabel(row.priority)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/50 px-5 py-3 text-xs text-muted-foreground">
              <Button
                size="sm"
                variant="ghost"
                disabled={removing !== null || row.source === 'hr'}
                aria-label={`حذف درخواست ${row.subject}`}
                onClick={async () => {
                  setRemoving(row.id);
                  try {
                    await customerAffairsApi.removeWorkbenchRequest(row.id);
                    removed.current.add(row.id);
                    setRows((current) =>
                      current.filter((item) => item.id !== row.id),
                    );
                    if (selected?.id === row.id) setSelected(null);
                    setError('');
                  } catch (reason) {
                    setError(
                      reason instanceof Error
                        ? reason.message
                        : 'حذف درخواست انجام نشد.',
                    );
                  } finally {
                    setRemoving(null);
                  }
                }}
              >
                <Trash className="size-4" aria-hidden="true" />
              </Button>
              <span>موعد اقدام: {workbenchDate(row.nextActionAt)}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelected(row)}
              >
                جزئیات درخواست
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => !open && setSelected(null)}
      >
        <DialogContent
          dir="rtl"
          className="max-w-xl overflow-hidden p-0 [&>button]:text-white [&>button:hover]:bg-white/15 [&>button:focus-visible]:ring-white"
        >
          {selected ? (
            <div className="text-sm">
              <div className="bg-gradient-to-l from-blue-700 via-blue-600 to-violet-600 p-6 pe-14 text-white">
                <div className="flex items-start gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/25">
                    <FileText className="size-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <DialogTitle className="truncate text-xl font-black">
                      {selected.subject}
                    </DialogTitle>
                    <DialogDescription className="mt-1 truncate text-white">
                      {selected.trackingNumber}
                    </DialogDescription>
                  </div>
                </div>
              </div>
              <div className="space-y-5 p-6">
                {error ? <Alert tone="error" title={error} /> : null}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    {selected.direction === 'incoming'
                      ? 'درخواست دریافتی در میزکار شما'
                      : 'درخواست ارسالی از میزکار شما'}
                  </span>
                  {shouldShowWorkbenchRequestStatus(
                    selected.status,
                    selected.id === rows[0]?.id,
                  ) ? (
                    <Badge>
                      {workbenchRequestStatusLabel(selected.status)}
                    </Badge>
                  ) : null}
                </div>
                <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
                  <dt className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
                    <FileText
                      className="size-4 text-primary"
                      aria-hidden="true"
                    />
                    شرح درخواست
                  </dt>
                  <dd className="mt-3 whitespace-pre-wrap break-words leading-7 text-foreground">
                    {leaveDescription(selected.description, selected.leave) ||
                      'شرحی برای این درخواست ثبت نشده است.'}
                  </dd>
                </div>
                {selected.recipientReview &&
                !['APPROVED', 'REJECTED'].includes(selected.status) ? (
                  <div className="flex gap-2">
                    {(['APPROVED', 'REJECTED', 'NEEDS_REVISION'] as const).map(
                      (status) => (
                        <Button
                          key={status}
                          disabled={reviewing}
                          onClick={async () => {
                            if (reviewLock.current) return;
                            reviewLock.current = true;
                            setReviewing(true);
                            try {
                              await customerAffairsApi.reviewHrWorkbenchRequest(
                                selected.id,
                                selected.version!,
                                status,
                              );
                              setSelected(null);
                              setRefresh((v) => v + 1);
                            } catch (e) {
                              setError(
                                e instanceof Error
                                  ? e.message
                                  : 'ثبت نتیجه انجام نشد.',
                              );
                            } finally {
                              reviewLock.current = false;
                              setReviewing(false);
                            }
                          }}
                        >
                          {status === 'APPROVED'
                            ? 'تأیید و ارسال به منابع انسانی'
                            : status === 'REJECTED'
                              ? 'رد'
                              : 'نیازمند اصلاح'}
                        </Button>
                      ),
                    )}
                  </div>
                ) : null}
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
                    selected.substituteStatus === 'PENDING' ? (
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
                      {selected.senderName || 'ثبت‌کننده'}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">گیرنده</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {selected.recipientName || 'واحد مقصد'}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">واحد مقصد</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {selected.destinationUnit ?? 'تعیین نشده'}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-violet-50 p-3 dark:bg-violet-950/40">
                    <dt className="text-xs">فوریت</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {workbenchRequestPriorityLabel(selected.priority)}
                    </dd>
                  </div>
                  <div className="col-span-2 rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">موعد اقدام</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {workbenchDate(selected.nextActionAt)}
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
                {selected.leave && (
                  <ol
                    aria-label="روند درخواست مرخصی"
                    className="mt-6 flex w-full items-start"
                    dir="rtl"
                  >
                    {[
                      'اعلام درخواست',
                      'تأیید مدیر واحد',
                      'تأیید منابع انسانی',
                      'تأیید',
                    ].map((label, index) => {
                      const done = [
                        true,
                        selected.progress?.managerApproved ?? false,
                        selected.progress?.hrApproved ?? false,
                        selected.progress?.completed ?? false,
                      ];
                      return (
                        <li
                          key={label}
                          className="relative flex min-w-0 flex-1 flex-col items-center gap-2 text-center text-xs"
                        >
                          {index < 3 && (
                            <span
                              aria-hidden="true"
                              className={`absolute top-2 right-1/2 h-0.5 w-full ${done[index] && done[index + 1] ? 'bg-emerald-500' : 'bg-border'}`}
                            />
                          )}
                          <span
                            aria-hidden="true"
                            className={`relative z-10 size-4 rounded-full border-2 ${done[index] ? 'border-emerald-600 bg-emerald-500' : 'border-muted-foreground bg-background'}`}
                          />
                          <span>{label}</span>
                          <span className="sr-only">
                            {workbenchApprovalProgressLabel(done[index])}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
