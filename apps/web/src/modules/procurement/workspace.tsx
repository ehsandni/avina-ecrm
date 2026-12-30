'use client';
import { isOptionalOperationReason } from '@nora/contracts';

import { uiConfirm } from '@/i18n/dialogs';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSearchParams } from 'next/navigation';
import {
  BadgeCheck,
  Building2,
  ClipboardList,
  Clock3,
  Package,
  ReceiptText,
  RotateCcw,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ProcurementPermission,
  ProcurementRequestV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { FormField, Textarea } from '@/components/ui/form-controls';
import { Alert, Badge, Card, Skeleton } from '@/components/ui/surfaces';
import { procurementApi, commandAttempt, type Bootstrap } from './api';
import { DraftForm } from './draft-form';
import { statusLabels } from './model';
import { InternalSections } from './internal-sections';
import { PurchaseOrdersSection } from './orders-section';
import { DocumentLinks, recordData } from './record-details';
import { ProcurementExportPanel } from './export-panel';
import { formatProcurementDate } from './presentation';
import type { ProcurementListRow } from './sample-requests';
import { cn } from '@/lib/utils';
import { PettyFundCard } from './petty-fund-card';
import {
  PettyRegistrationForm,
  PettyRegistrations,
} from './petty-registrations';
import {
  usePageBreadcrumbs,
  type PageBreadcrumb,
} from '@/components/layout/page-breadcrumbs';

const groups = [
  'میزکار خرید',
  'درخواست‌های خرید',
  'تأییدهای من',
  'تأمین‌کنندگان',
  'استعلام‌ها و پیشنهادها',
  'سفارش‌های خرید',
  'دریافت، پذیرش و مغایرت',
  'فاکتورها و ارتباط مالی',
  'ثبت‌ها',
] as const;
const areaTone = {
  8: {
    icon: ReceiptText,
    border: 'border-violet-300/70 dark:border-violet-400/25',
    glow: 'from-violet-400/20 dark:from-violet-400/12',
    badge:
      'bg-violet-100 text-violet-700 dark:bg-violet-400/20 dark:text-violet-300',
  },
  1: {
    icon: ClipboardList,
    border: 'border-blue-300/70 dark:border-blue-400/25',
    glow: 'from-blue-400/20 dark:from-blue-400/12',
    badge: 'bg-blue-100 text-blue-700 dark:bg-blue-400/20 dark:text-blue-300',
  },
  3: {
    icon: Building2,
    border: 'border-cyan-300/70 dark:border-cyan-400/25',
    glow: 'from-cyan-400/20 dark:from-cyan-400/12',
    badge: 'bg-cyan-100 text-cyan-700 dark:bg-cyan-400/20 dark:text-cyan-300',
  },
  5: {
    icon: Package,
    border: 'border-sky-300/70 dark:border-sky-400/25',
    glow: 'from-sky-400/20 dark:from-sky-400/12',
    badge: 'bg-sky-100 text-sky-700 dark:bg-sky-400/20 dark:text-sky-300',
  },
  7: {
    icon: ReceiptText,
    border: 'border-rose-300/70 dark:border-rose-400/25',
    glow: 'from-rose-400/20 dark:from-rose-400/12',
    badge: 'bg-rose-100 text-rose-700 dark:bg-rose-400/20 dark:text-rose-300',
  },
} as const;
const sectionKeys = [
  'home',
  'requests',
  'approvals',
  'suppliers',
  'quotes',
  'orders',
  'receipts',
  'invoices',
  'registrations',
] as const;
function sectionIndex(value: string | null): number {
  const index = sectionKeys.findIndex((key) => key === value);
  return index < 0 || index === 7 || index === 5 ? 0 : index;
}
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'دریافت اطلاعات ناموفق بود.';
export function ProcurementWorkspace() {
  const bootstrap = useQuery({
    queryKey: ['procurement', 'bootstrap'],
    queryFn: procurementApi.bootstrap,
    retry: false,
  });
  return (
    <section
      dir="rtl"
      className="space-y-6 bg-background font-sans text-foreground"
    >
      {bootstrap.isPending ? (
        <div role="status" aria-label="در حال دریافت دسترسی‌ها">
          <Skeleton className="h-72" />
        </div>
      ) : bootstrap.isError ? (
        <Alert
          tone="error"
          title="دسترسی به خرید برقرار نشد"
          description={errorText(bootstrap.error)}
        >
          <Button
            className="mt-3"
            variant="outline"
            onClick={() => void bootstrap.refetch()}
          >
            تلاش دوباره
          </Button>
        </Alert>
      ) : (
        <Suspense fallback={<Skeleton className="h-72" />}>
          <WorkspaceContent bootstrap={bootstrap.data} />
        </Suspense>
      )}
    </section>
  );
}
function WorkspaceContent({ bootstrap }: { bootstrap: Bootstrap }) {
  const params = useSearchParams();
  const requestFromUrl = params.get('request');
  return (
    <WorkspaceState
      bootstrap={bootstrap}
      initialRequestId={requestFromUrl}
      initialSection={params.get('section')}
    />
  );
}
function WorkspaceState({
  bootstrap,
  initialRequestId,
  initialSection,
}: {
  bootstrap: Bootstrap;
  initialRequestId: string | null;
  initialSection: string | null;
}) {
  const client = useQueryClient();
  const [group, setGroup] = useState(() => sectionIndex(initialSection));
  const [status] = useState('');
  const [search] = useState('');
  const [createdFrom] = useState('');
  const [createdTo] = useState('');
  const [querySearch, setQuerySearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(initialRequestId);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [registrationBranch, setRegistrationBranch] = useState(
    bootstrap.defaultBranchId ?? bootstrap.branches[0]?.id ?? '',
  );
  const can = (permission: ProcurementPermission) =>
    bootstrap.permissions.includes(permission);
  useEffect(() => {
    const restoreAddress = () => {
      const params = new URLSearchParams(window.location.search);
      setGroup(sectionIndex(params.get('section')));
      setSelectedId(params.get('request'));
      setCreating(false);
      setEditing(false);
      setPage(1);
    };
    window.addEventListener('popstate', restoreAddress);
    return () => window.removeEventListener('popstate', restoreAddress);
  }, []);
  const updateAddress = useCallback(
    (section: number, requestId: string | null) => {
      const url = new URL(window.location.href);
      url.searchParams.set('section', sectionKeys[section] ?? 'home');
      if (requestId) url.searchParams.set('request', requestId);
      else url.searchParams.delete('request');
      const next = `${url.pathname}${url.search}${url.hash}`;
      if (
        next !==
        `${window.location.pathname}${window.location.search}${window.location.hash}`
      )
        window.history.pushState(window.history.state, '', next);
    },
    [],
  );
  const navigateGroup = useCallback(
    (index: number) => {
      if (index === 5) index = 0;
      setGroup(index);
      setPage(1);
      setSelectedId(null);
      setCreating(false);
      setEditing(false);
      updateAddress(index, null);
    },
    [updateAddress],
  );
  function openRequest(id: string) {
    setSelectedId(id);
    updateAddress(group, id);
  }
  const closeRequest = useCallback(() => {
    setSelectedId(null);
    updateAddress(group, null);
  }, [group, updateAddress]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuerySearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const queryQueue = 'own';
  const list = useQuery({
    queryKey: [
      'procurement',
      'requests',
      page,
      querySearch,
      status,
      queryQueue,
      createdFrom,
      createdTo,
    ],
    queryFn: () =>
      procurementApi.list(
        new URLSearchParams({
          page: String(page),
          search: querySearch,
          status,
          queue: queryQueue,
          createdFrom,
          createdTo,
        }),
      ),
    enabled: group === 0,
    retry: false,
  });
  const detail = useQuery({
    queryKey: ['procurement', 'request', selectedId],
    queryFn: () => procurementApi.get(selectedId!),
    enabled: !!selectedId,
    retry: false,
  });
  const detailTitle = detail.data?.draft.title || 'پیش‌نویس بدون عنوان';
  const breadcrumbs = useMemo<readonly PageBreadcrumb[]>(() => {
    const items: PageBreadcrumb[] = [
      {
        key: 'purchases',
        title: 'تنخواه',
        ...(group > 0 || selectedId
          ? { onSelect: () => navigateGroup(0) }
          : {}),
      },
    ];
    if (group > 0)
      items.push({
        key: sectionKeys[group] ?? 'home',
        title: groups[group] ?? groups[0],
        ...(selectedId ? { onSelect: closeRequest } : {}),
      });
    if (selectedId && detail.data)
      items.push({
        key: `request-${selectedId}`,
        title: detailTitle,
      });
    return items;
  }, [
    group,
    selectedId,
    detail.data,
    detailTitle,
    navigateGroup,
    closeRequest,
  ]);
  usePageBreadcrumbs('/purchases', breadcrumbs);
  const rows: ProcurementListRow[] = list.data?.items ?? [];
  function saved(request: ProcurementRequestV1 & { deleted?: boolean }) {
    if (request.deleted) {
      closeRequest();
      void client.invalidateQueries({ queryKey: ['procurement'] });
      return;
    }
    if (request.status === 'APPROVED' && detail.data?.status === 'IN_REVIEW') {
      void client.invalidateQueries({ queryKey: ['procurement'] });
      navigateGroup(5);
      return;
    }
    setCreating(false);
    setEditing(false);
    openRequest(request.id);
    void client.invalidateQueries({ queryKey: ['procurement', 'petty-fund'] });
    client.setQueryData(['procurement', 'request', request.id], request);
    void client.invalidateQueries({ queryKey: ['procurement', 'requests'] });
    void client.invalidateQueries({
      queryKey: ['procurement', 'section-list'],
    });
    void client.invalidateQueries({
      queryKey: ['procurement', 'operation-options'],
    });
  }
  async function removeRequest(request: ProcurementRequestV1) {
    await procurementApi.remove(request);
    if (selectedId === request.id) closeRequest();
    setEditing(false);
    await Promise.all([
      client.invalidateQueries({ queryKey: ['procurement', 'requests'] }),
      client.invalidateQueries({ queryKey: ['procurement', 'section-list'] }),
      client.invalidateQueries({
        queryKey: ['procurement', 'request', request.id],
      }),
      client.invalidateQueries({
        queryKey: ['procurement', 'operation-options'],
      }),
    ]);
  }
  if (creating || (editing && detail.data))
    return (
      <div
        className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4 sm:p-8"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setCreating(false);
            setEditing(false);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setCreating(false);
            setEditing(false);
          }
        }}
        role="presentation"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label="فرم درخواست خرید"
          className="mx-auto max-w-5xl"
        >
          <DraftForm
            key={creating ? 'new' : detail.data!.id}
            bootstrap={bootstrap}
            {...(!creating && detail.data ? { request: detail.data } : {})}
            onSaved={saved}
            onClose={() => {
              setCreating(false);
              setEditing(false);
            }}
          />
        </div>
      </div>
    );
  if (group === 8)
    return (
      <PettyRegistrations
        bootstrap={bootstrap}
        onBack={() => navigateGroup(0)}
        selectedBranchId={registrationBranch}
        onBranchChange={setRegistrationBranch}
      />
    );
  if (group === 5) return <PurchaseOrdersSection bootstrap={bootstrap} />;
  if (group > 0)
    return (
      <InternalSections
        key={group}
        group={group as 1 | 2 | 3 | 4 | 5 | 6 | 7}
        bootstrap={bootstrap}
        selectedId={selectedId}
        {...(detail.data ? { request: detail.data } : {})}
        detailPending={detail.isPending}
        detailError={detail.isError ? detail.error : null}
        onRetryDetail={() => void detail.refetch()}
        onOpen={openRequest}
        onClose={closeRequest}
        onCreate={() => setCreating(true)}
        onSaved={saved}
        onDelete={removeRequest}
      />
    );
  return (
    <div className="space-y-5">
      {registering && (
        <PettyRegistrationForm
          branchId={registrationBranch}
          onClose={() => setRegistering(false)}
          onSaved={() => setRegistering(false)}
        />
      )}
      {selectedId ? (
        <div className="space-y-4">
          <Button variant="outline" onClick={closeRequest}>
            بازگشت به میزکار
          </Button>
          {detail.isPending ? (
            <Skeleton className="h-72" />
          ) : detail.isError ? (
            <Alert
              tone="error"
              title="پرونده دریافت نشد"
              description={errorText(detail.error)}
            >
              <Button variant="outline" onClick={() => void detail.refetch()}>
                تلاش دوباره
              </Button>
            </Alert>
          ) : detail.data ? (
            <RequestDetail
              key={detail.data.id}
              request={detail.data}
              bootstrap={bootstrap}
              onEdit={() => setEditing(true)}
              onChanged={saved}
              initialKind="quotations"
            />
          ) : null}
        </div>
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-black sm:text-3xl">تنخواه</h1>
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <ProcurementExportPanel
                bootstrap={bootstrap}
                kind="REQUESTS"
                compact
                query={{ status, search: querySearch, queue: queryQueue }}
              />
              {can('procurement.request.create') && (
                <>
                  <Button onClick={() => setCreating(true)}>
                    درخواست خرید جدید
                  </Button>
                  <Button onClick={() => setRegistering(true)}>ثبت جدید</Button>
                </>
              )}
            </div>
          </header>
          <div
            data-erp-metrics="procurement"
            className="grid gap-3 sm:grid-cols-3"
          >
            {(
              [
                [
                  'در انتظار بررسی',
                  rows.filter(
                    (row) =>
                      row.status === 'SUBMITTED' || row.status === 'IN_REVIEW',
                  ).length,
                  Clock3,
                  'border-blue-300/70 dark:border-blue-400/25',
                  'from-blue-400/20 dark:from-blue-400/12',
                  'bg-blue-100 text-blue-700 dark:bg-blue-400/20 dark:text-blue-300',
                ],
                [
                  'در مسیر تأمین',
                  rows.filter(
                    (row) =>
                      row.status === 'APPROVED' || row.status === 'SOURCING',
                  ).length,
                  BadgeCheck,
                  'border-emerald-300/70 dark:border-emerald-400/25',
                  'from-emerald-400/20 dark:from-emerald-400/12',
                  'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300',
                ],
                [
                  'نیازمند اصلاح',
                  rows.filter((row) => row.status === 'CHANGES_REQUESTED')
                    .length,
                  RotateCcw,
                  'border-amber-300/70 dark:border-amber-400/25',
                  'from-amber-400/20 dark:from-amber-400/12',
                  'bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-300',
                ],
              ] as const
            ).map(([label, count, Icon, border, glow, badge]) => (
              <Card
                key={label}
                className={cn('relative overflow-hidden p-5', border)}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b to-transparent',
                    glow,
                  )}
                />
                <div className="relative flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-foreground">
                    {label}
                  </p>
                  <span
                    className={cn(
                      'grid size-10 place-items-center rounded-xl',
                      badge,
                    )}
                  >
                    <Icon aria-hidden="true" className="size-5" />
                  </span>
                </div>
                <p className="relative mt-3 text-2xl font-black">
                  {list.isPending ? '—' : count.toLocaleString('fa-IR')}
                </p>
              </Card>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {([1, 3, 8] as const).map((index) => {
              const tone = areaTone[index];
              const Icon = tone.icon;
              return (
                <button
                  key={sectionKeys[index]}
                  type="button"
                  onClick={() => navigateGroup(index)}
                  className={cn(
                    'group relative min-h-40 overflow-hidden rounded-2xl border bg-surface p-5 text-right shadow-sm transition duration-200 hover:-translate-y-1 hover:border-primary/40 hover:shadow-[var(--shadow-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    tone.border,
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b to-transparent',
                      tone.glow,
                    )}
                  />
                  <span className="relative flex items-center gap-3">
                    <span
                      className={cn(
                        'grid size-12 place-items-center rounded-2xl transition-transform group-hover:scale-105',
                        tone.badge,
                      )}
                    >
                      <Icon aria-hidden="true" className="size-6" />
                    </span>
                    <span className="text-sm font-black">{groups[index]}</span>
                  </span>
                  <span className="relative mt-8 block border-t border-border/70 pt-3 text-xs font-semibold text-primary">
                    ورود به بخش ←
                  </span>
                </button>
              );
            })}
            <PettyFundCard
              bootstrap={bootstrap}
              onBranchChange={setRegistrationBranch}
              selectedBranchId={registrationBranch}
            />
          </div>
          <PettyRegistrations
            bootstrap={bootstrap}
            onBack={() => setGroup(0)}
            embedded
            selectedBranchId={registrationBranch}
            onBranchChange={setRegistrationBranch}
          />
        </>
      )}
    </div>
  );
}
export function RequestDetail({
  request,
  bootstrap,
  onEdit,
  onChanged,
}: {
  request: ProcurementRequestV1;
  bootstrap: Bootstrap;
  onEdit: () => void;
  onChanged: (request: ProcurementRequestV1) => void;
  initialKind: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const identity = useRef<ReturnType<typeof commandAttempt> | null>(null);
  const can = (permission: ProcurementPermission) =>
    bootstrap.permissions.includes(permission);
  async function command(body: Record<string, unknown>) {
    setBusy(true);
    setError('');
    identity.current = commandAttempt(identity.current, request, body);
    try {
      const result = await procurementApi.command(
        identity.current.request,
        body,
        identity.current.key,
      );
      onChanged(result);
      setReason('');
      identity.current = null;
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }
  const editable = !['CANCELLED', 'CLOSED', 'REJECTED'].includes(
    request.status,
  );
  return (
    <div className="space-y-5">
      <Card className="overflow-hidden border-primary/15 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 ref={heading} tabIndex={-1} className="text-xl font-bold">
              {request.draft.title || 'پیش‌نویس بدون عنوان'}
            </h2>
          </div>
          <Badge>{statusLabels[request.status]}</Badge>
        </div>
        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {[
            [
              'برآورد',
              `${request.draft.estimatedAmount ?? 'نامشخص'} ${request.draft.currencyCode ?? ''}`,
            ],
            ['واحد', request.draft.unitId ?? 'ثبت نشده'],
            ['دسته', request.draft.category || 'ثبت نشده'],
            [
              'فوریت',
              request.draft.urgent
                ? `اضطراری: ${request.draft.urgencyReason}`
                : 'عادی',
            ],
            ['شرح نیاز', request.draft.needReason || 'ثبت نشده'],
            ['تحویل', request.draft.deliveryLocation || 'ثبت نشده'],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-xl border border-border bg-muted/20 p-3"
            >
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="mt-1 break-words leading-6">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-2">
          {request.draft.items.map((item) => (
            <p className="rounded-lg bg-muted/40 p-3 text-sm" key={item.id}>
              {item.kind === 'GOODS' ? 'کالا' : 'خدمت'} · {item.description} ·{' '}
              {item.quantity} {item.unit}
            </p>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          مدارک: {request.draft.documents.length.toLocaleString('fa-IR')} ·{' '}
          {request.draft.notes}
        </p>
        <DocumentLinks documents={request.draft.documents} />
        {error && (
          <Alert tone="error" title="عملیات انجام نشد" description={error} />
        )}
        <fieldset
          disabled={busy}
          className="mt-5 space-y-4 rounded-xl border border-primary/15 bg-primary/5 p-4"
        >
          <legend className="mb-3 font-semibold">اقدامات پرونده</legend>
          <FormField id="proc-action-reason" label="دلیل لغو">
            <Textarea
              id="proc-action-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </FormField>
          <div className="flex flex-wrap gap-2">
            {editable && can('procurement.request.update') && (
              <Button variant="outline" onClick={onEdit}>
                ویرایش درخواست
              </Button>
            )}
            {!['CANCELLED', 'CLOSED', 'REJECTED'].includes(request.status) &&
              can('procurement.request.cancel') && (
                <Button
                  variant="outline"
                  disabled={!isOptionalOperationReason(reason)}
                  onClick={() => {
                    if (uiConfirm('درخواست با دلیل واردشده لغو شود؟'))
                      void command({ action: 'CANCEL', reason });
                  }}
                >
                  لغو درخواست
                </Button>
              )}
          </div>
        </fieldset>
      </Card>
    </div>
  );
}
export function QuotationComparison({
  records,
}: {
  records: Record<string, unknown>[];
}) {
  const currencies = new Set(records.map((row) => String(row.currencyCode)));
  return (
    <div className="space-y-3">
      {currencies.size > 1 && (
        <Alert
          tone="warning"
          title="پیشنهادها ارز متفاوت دارند"
          description="بدون تصویر نرخ ارز معتبر، تبدیل و رتبه‌بندی بین ارزها انجام نمی‌شود. مبالغ با ارز اصلی نمایش داده می‌شوند."
        />
      )}
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[760px] text-right text-sm">
          <caption className="p-3 text-start font-semibold">
            مقایسه پیشنهادهای این صفحه
          </caption>
          <thead className="border-y border-border bg-muted/40">
            <tr>
              {[
                'تأمین‌کننده',
                'مبلغ و ارز',
                'وضعیت و اعتبار',
                'کیفیت',
                'موعد تحویل',
                'ضمانت',
                'شرایط پرداخت',
              ].map((label) => (
                <th key={label} scope="col" className="p-3 font-semibold">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {records.map((record) => {
              const data = recordData(record);
              return (
                <tr
                  key={String(record.id)}
                  className="border-b border-border last:border-0"
                >
                  <td className="max-w-40 break-all p-3">
                    {String(data.supplierName ?? data.supplierId)}
                  </td>
                  <td className="p-3" dir="ltr">
                    {String(data.totalAmount ?? '—')}{' '}
                    {String(data.currencyCode ?? '')}
                  </td>
                  <td className="p-3">
                    {String(data.status ?? '—')}
                    <br />
                    {data.validUntil
                      ? formatProcurementDate(data.validUntil)
                      : 'اعتبار ثبت نشده'}
                  </td>
                  <td className="p-3">
                    {String(data.qualityNote ?? 'ثبت نشده')}
                  </td>
                  <td className="p-3">
                    {data.deliveryAt
                      ? formatProcurementDate(data.deliveryAt)
                      : 'ثبت نشده'}
                  </td>
                  <td className="p-3">{String(data.warranty ?? 'ثبت نشده')}</td>
                  <td className="p-3">
                    {String(data.paymentTerms ?? 'ثبت نشده')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
