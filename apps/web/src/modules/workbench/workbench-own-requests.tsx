'use client';
import {
  RequestStatus,
  RequestFields,
  RequestProgress,
} from './request-progress';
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
import { requestActionDeadline } from './leave-deadline';
import { useRequestPeople } from './request-people';
import { workbenchDate } from './model';
import ui from './workbench.module.css';
import { WorkbenchSelect } from './workbench-select';
import { workbenchRequestStatusLabel } from './workbench-request-status';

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
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [rows, setRows] = useState<WorkbenchRequest[]>([]);
  const [selected, setSelected] = useState<WorkbenchRequest | null>(null);
  const personLabel = useRequestPeople(rows);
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
      void loadRequests()
        .then(({ data: loaded }) => {
          const data = loaded;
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
  }, [refresh, requestedId, loadRequests]);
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
        <div className={ui.requestStatus}>
          <WorkbenchSelect
            label="فیلتر وضعیت درخواست‌ها"
            value={status}
            onValueChange={setStatus}
            options={[
              { value: 'all', label: 'همه وضعیت‌ها' },
              ...Array.from(new Set(rows.map((r) => r.status))).map(
                (value) => ({
                  value,
                  label: workbenchRequestStatusLabel(value),
                }),
              ),
            ]}
          />
        </div>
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
            className="overflow-hidden min-w-0 flex flex-col justify-between p-0 shadow-sm transition hover:border-primary/40 hover:shadow-md"
            key={row.id}
          >
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
                    <FileText className="size-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="mt-1 break-words text-base font-bold">
                      {row.subject}
                    </h3>
                  </div>
                </div>
                <RequestStatus row={row} />
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge>
                  {row.direction === 'incoming'
                    ? 'دریافتی'
                    : row.direction === 'self'
                      ? 'برای خودم'
                      : 'ارسالی'}
                </Badge>
                <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
                  <UserRound className="size-3" aria-hidden="true" />
                  از: {personLabel(row, 'sender')}{' '}
                  <span aria-hidden="true" className="mx-1">
                    ←
                  </span>{' '}
                  به: {personLabel(row, 'recipient')}
                </span>
              </div>
              <p className="line-clamp-2 text-sm leading-6 text-muted-foreground">
                {leaveDescription(row.description, row.leave, false) ||
                  'شرحی برای این درخواست ثبت نشده است.'}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 rounded-xl bg-muted/70 px-3 py-2 text-muted-foreground">
                  <Building2
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  {row.destinationUnit ?? 'واحد مقصد'}
                </span>
                <span className="flex items-center gap-2 px-2">
                  <Clock3 className="size-4 text-primary" />
                  {row.leave ? 'مهلت اعتبار درخواست' : 'موعد اقدام'}:{' '}
                  {workbenchDate(requestActionDeadline(row))}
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
                    <div className="mt-2">
                      <RequestStatus row={selected} />
                    </div>
                  </div>
                </div>
              </div>
              <div className="space-y-4 p-4 sm:p-6">
                {error ? <Alert tone="error" title={error} /> : null}

                <RequestFields row={selected} />
                {selected.recipientReview &&
                !['APPROVED', 'REJECTED', 'EXPIRED'].includes(
                  selected.status,
                ) ? (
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
                            ? 'تأیید درخواست'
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
                    selected.substituteStatus === 'PENDING' &&
                    selected.status !== 'EXPIRED' ? (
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
                      {personLabel(selected, 'sender')}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">گیرنده</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {personLabel(selected, 'recipient')}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">واحد مقصد</dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      {selected.destinationUnit ?? 'تعیین نشده'}
                    </dd>
                  </div>
                  <div className="rounded-xl bg-muted/60 p-3">
                    <dt className="text-xs">
                      {selected.leave ? 'مهلت اعتبار درخواست' : 'موعد اقدام'}
                    </dt>
                    <dd className="mt-1 font-semibold text-foreground">
                      <time dateTime={requestActionDeadline(selected)}>
                        {workbenchDate(requestActionDeadline(selected))}
                      </time>
                      {selected.leave && (
                        <span className="mt-1 block text-xs font-normal text-muted-foreground">
                          به وقت تهران
                        </span>
                      )}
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
                {selected.leave && <RequestProgress row={selected} />}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
