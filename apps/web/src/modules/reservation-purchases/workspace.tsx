'use client';
import { PurchaseDestination } from '@/modules/ticket-purchases/purchase-destination';
import { currencySymbol } from '@/lib/currency-symbol';
import { PurchaseFilterControls } from './filters';
import { useDisplayLanguage } from '@/i18n/locale-context';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Building2,
  Bus,
  Layers3,
  Plane,
  ShieldCheck,
  RefreshCw,
  Search,
  ClipboardList,
  CheckCircle2,
  Clock3,
  CircleHelp,
} from 'lucide-react';
import type {
  ReservationIntakeV1,
  SalesServiceInput,
  TicketPurchaseInboxItemV1,
} from '@nora/contracts';
import { canViewRoute, salesContractFlights } from '@nora/contracts';
import Link from '@/components/access-link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { Alert, Badge, Card, PageHeader } from '@/components/ui/surfaces';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/overlays';
import { formatSalesMoney } from '@/components/ui/money-input';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { TicketPurchaseWorkspace } from '@/modules/ticket-purchases/workspace';
import { ticketPurchaseApi } from '@/modules/ticket-purchases/api';
import { ReservationPurchaseDialog } from '@/modules/reservations/components/reservation-hotel-purchase';
import {
  purchaseFilters,
  writePurchaseFilters,
  purchaseDateFields,
  purchaseCategories,
  purchaseCategory,
  purchaseServiceLabel,
  contractPurchaseServices,
  servicePurchase,
  flightPurchase,
  type PurchaseCategory,
} from './model';
import { loadPurchaseInbox, type PurchaseInbox } from './api';

const icons = [Layers3, Building2, Plane, Plane, Bus, ShieldCheck];
type Selection = {
  id: string;
  kind: PurchaseCategory;
  serviceClientKey?: string;
};
export function ReservationPurchaseWorkspace() {
  return (
    <Suspense fallback={<p>در حال دریافت خریدها…</p>}>
      <PurchaseHubBoundary />
    </Suspense>
  );
}
function PurchaseHubBoundary() {
  const query = useSearchParams();
  const permissions = useAccessPermissions();
  const canReadFlights =
    !!permissions &&
    permissions.some((p) =>
      [
        'procurement.read.own',
        'procurement.read.unit',
        'procurement.read.all',
        'procurement.quote.manage',
      ].includes(p),
    ) &&
    canViewRoute(permissions, '/purchases');
  if (query?.get('flightView') === 'registered') {
    if (!permissions) return <p>در حال دریافت خریدها…</p>;
    if (!canReadFlights)
      return <Alert title="مجوز مشاهده کارتابل خرید وجود ندارد." />;
  }
  return (
    <PurchaseHub
      key={`${query?.toString()}:${permissions?.join('|')}`}
      canReadFlights={canReadFlights}
    />
  );
}
function PurchaseHub({ canReadFlights }: { canReadFlights: boolean }) {
  const query = useSearchParams();
  const router = useRouter();
  const permissions = useAccessPermissions();
  const canRead =
    !!permissions?.includes('reservations.read') &&
    canViewRoute(permissions, '/reservations');
  const language = useDisplayLanguage();
  const filters = purchaseFilters(query);
  const filterKey = JSON.stringify(filters);
  const dateLabel = purchaseDateFields.find(
    ([key]) => key === filters.dateBy,
  )![1];
  const registeredView = query?.get('flightView') === 'registered';
  const kind = registeredView
    ? 'FLIGHT'
    : purchaseCategory(query?.get('kind') ?? null);
  const filter = query?.get('contractNumber') ?? '';
  const reservationId = query?.get('reservationId');
  const [search, setSearch] = useState(filter);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    response?: PurchaseInbox;
    error?: string;
  }>();
  const [selection, setSelection] = useState<Selection | null>(() =>
    reservationId && canRead ? { id: reservationId, kind: 'ALL' } : null,
  );
  const [flights, setFlights] = useState<{
    revision: number;
    data?: TicketPurchaseInboxItemV1[];
    error?: string;
  }>();
  const lookupKey = JSON.stringify([kind, page, filter, revision, filterKey]);
  const result = loaded?.key === lookupKey ? loaded.response : undefined;
  const error = loaded?.key === lookupKey ? (loaded.error ?? '') : '';
  const loading = canRead && loaded?.key !== lookupKey;
  const flightItems = flights?.revision === revision ? flights.data : undefined;
  const flightError =
    flights?.revision === revision ? (flights.error ?? '') : '';
  const focusedOffer = query?.get('offerId') ?? undefined;
  useEffect(() => {
    if (focusedOffer)
      document
        .getElementById('flight-purchase-inbox')
        ?.scrollIntoView({ behavior: 'smooth' });
  }, [focusedOffer]);
  useEffect(() => {
    if (!canRead) return;
    const controller = new AbortController();
    loadPurchaseInbox(
      kind,
      page,
      filter,
      controller.signal,
      JSON.parse(filterKey),
    )
      .then((value) => {
        if (!controller.signal.aborted)
          setLoaded({ key: lookupKey, response: value });
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setLoaded({
            key: lookupKey,
            error:
              reason instanceof Error
                ? reason.message
                : 'دریافت خریدهای رزرواسیون ناموفق بود.',
          });
      });
    return () => controller.abort();
  }, [canRead, kind, page, filter, lookupKey, filterKey]);
  useEffect(() => {
    let live = true;
    if (canReadFlights && !registeredView)
      ticketPurchaseApi
        .list()
        .then((value) => {
          if (live) setFlights({ revision, data: value.data });
        })
        .catch((reason) => {
          if (live)
            setFlights({
              revision,
              error:
                reason instanceof Error
                  ? reason.message
                  : 'دریافت خرید پرواز ناموفق بود.',
            });
        });
    return () => {
      live = false;
    };
  }, [canReadFlights, revision, registeredView]);
  function navigate(
    nextKind: PurchaseCategory,
    nextFilter = filter,
    nextOfferId?: string,
  ) {
    const next = new URLSearchParams();
    writePurchaseFilters(next, filters);
    if (nextKind !== 'ALL') next.set('kind', nextKind);
    if (nextFilter) next.set('contractNumber', nextFilter);
    if (nextOfferId) next.set('offerId', nextOfferId);
    setPage(1);
    setSelection(null);
    router.replace('/ticket-purchases' + (next.size ? '?' + next : ''));
  }
  function open(request: ReservationIntakeV1, service: SalesServiceInput) {
    setSelection({
      id: request.id,
      kind: service.kind as PurchaseCategory,
      serviceClientKey: service.clientKey,
    });
  }
  function close() {
    setSelection(null);
    if (reservationId) {
      const next = new URLSearchParams(query?.toString());
      next.delete('reservationId');
      router.replace('/ticket-purchases' + (next.size ? '?' + next : ''));
    }
  }
  const displayRows = result?.meta.services
    ? result.meta.services.flatMap((row) => {
        const request = result.data.find((r) => r.id === row.id);
        const service =
          request &&
          contractPurchaseServices(request)
            .map((s) => ({ ...s }))
            .find((s) => s.clientKey === row.clientKey);
        if (
          service?.kind === 'TRANSFER' &&
          (row.coveredServiceClientKeys?.length ?? 0) > 1
        )
          service.titleSnapshot = 'ترانسفر رفت‌وبرگشت';
        return request && service ? [{ request, service, row }] : [];
      })
    : (result?.data.flatMap((request) =>
        contractPurchaseServices(request)
          .filter(
            (service) =>
              kind === 'ALL' ||
              service.kind === (kind === 'FLOATING' ? 'FLIGHT' : kind),
          )
          .map((service) => ({ request, service, row: undefined })),
      ) ?? []);
  const formatDate = (value: string | null | undefined) =>
    value && Number.isFinite(Date.parse(value))
      ? new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'fa-IR', {
          timeZone: 'UTC',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(value))
      : '—';
  return (
    <section className="min-w-0 space-y-4">
      <PageHeader
        title="خرید و تأمین"
        actions={
          <Button variant="outline" onClick={() => setRevision((v) => v + 1)}>
            <RefreshCw className="size-4" />
            به‌روزرسانی خریدها
          </Button>
        }
      />
      {canRead && (
        <section aria-label="داشبورد خرید خدمات" className="space-y-2">
          <h2 className="sr-only">داشبورد خرید خدمات</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {(
              [
                [
                  ClipboardList,
                  'کل خریدهای خدمات',
                  'total',
                  'border-s-primary',
                ],
                [
                  Clock3,
                  'در انتظار ثبت خرید',
                  'unregistered',
                  'border-s-amber-500',
                ],
                [
                  CheckCircle2,
                  'خریدهای ثبت‌شده',
                  'registered',
                  'border-s-emerald-500',
                ],
                [
                  CircleHelp,
                  'وضعیت نامشخص',
                  'unknown',
                  'border-s-muted-foreground',
                ],
              ] as const
            ).map(([Icon, label, key, tone]) => (
              <Card
                key={key}
                className={`${tone} min-w-0 border-s-4 bg-surface p-3 sm:p-4`}
              >
                <Icon
                  className="float-end size-5 text-muted-foreground"
                  aria-hidden="true"
                />
                <p className="text-xs font-medium text-muted-foreground">
                  {label}
                </p>
                <strong
                  className="mt-1 block text-2xl tabular-nums"
                  aria-label={label}
                >
                  {result?.meta.summary && !loading && !error
                    ? result.meta.summary[key].toLocaleString(
                        language === 'en' ? 'en-GB' : 'fa-IR',
                      )
                    : '—'}
                </strong>
              </Card>
            ))}
          </div>
        </section>
      )}
      <div className="grid min-w-0 gap-4 xl:grid-cols-[12.5rem_minmax(0,1fr)]">
        <nav
          aria-label="دسته‌های خرید خدمات"
          className="self-start rounded-xl border bg-surface p-3"
        >
          <h2 className="mb-2 text-xs font-semibold text-muted-foreground">
            دسته‌های خرید خدمات
          </h2>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 xl:grid-cols-1">
            {purchaseCategories.map(([value, label], index) => {
              const Icon = icons[index]!;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={kind === value}
                  onClick={() => navigate(value)}
                  className={`flex min-w-0 items-center gap-2 rounded-lg px-3 py-2.5 text-start text-sm font-medium transition hover:bg-muted ${kind === value ? 'bg-primary/10 font-bold text-primary' : 'text-muted-foreground'}`}
                >
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          {canReadFlights && (kind === 'FLIGHT' || kind === 'ALL') && (
            <div className="mt-3 grid gap-1 border-t pt-3 sm:grid-cols-2 xl:grid-cols-1">
              <Link
                href="/ticket-purchases?kind=FLIGHT#flight-purchase-inbox"
                aria-current={
                  kind === 'FLIGHT' && !registeredView ? 'page' : undefined
                }
                className={`rounded-lg px-3 py-2.5 text-sm hover:bg-muted ${kind === 'FLIGHT' && !registeredView ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground'}`}
              >
                خرید پرواز و قیمت صندلی
              </Link>
              <Link
                href="/ticket-purchases?kind=FLIGHT&flightView=registered"
                aria-current={registeredView ? 'page' : undefined}
                className={`rounded-lg px-3 py-2.5 text-sm hover:bg-muted ${registeredView ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground'}`}
              >
                قیمت‌های ثبت‌شده خرید پرواز
              </Link>
            </div>
          )}
        </nav>
        <div className="min-w-0 space-y-4">
          {canRead && kind !== 'FLIGHT' && (
            <Card className="overflow-hidden p-0">
              <form
                className="flex flex-wrap gap-3 border-b p-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  navigate(kind, search.trim());
                }}
              >
                <Input
                  aria-label="جست‌وجوی شماره قرارداد خرید"
                  placeholder="شماره قرارداد"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  maxLength={100}
                  className="max-w-sm"
                />
                <Button variant="outline" type="submit">
                  <Search className="size-4" />
                  جست‌وجو
                </Button>
                {filter && (
                  <Button
                    variant="ghost"
                    type="button"
                    onClick={() => navigate(kind, '')}
                  >
                    پاک‌کردن جست‌وجو
                  </Button>
                )}
              </form>
              <PurchaseFilterControls
                value={filters}
                onChange={(value) => {
                  const next = new URLSearchParams(query?.toString());
                  writePurchaseFilters(next, value);
                  next.delete('reservationId');
                  next.delete('offerId');
                  router.replace('/ticket-purchases?' + next);
                }}
              />
              {error && <Alert tone="error" title={error} />}
              {loading ? (
                <p role="status" className="p-6">
                  در حال دریافت خریدها…
                </p>
              ) : !error && !result?.data.length ? (
                <p className="p-6">قراردادی در این دسته پیدا نشد.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-start text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        {[
                          'شماره قرارداد',
                          'خدمت قرارداد',
                          'مقصد',
                          'وضعیت خرید',
                          dateLabel,
                          'کارگزار و مبلغ خرید',
                          'عملیات',
                        ].map((label) => (
                          <th key={label} className="p-4 text-start">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {displayRows.map(({ request, service, row }) => {
                        const insuranceCost =
                          service.kind === 'INSURANCE'
                            ? request.insurancePurchaseCosts?.find(
                                (cost) =>
                                  cost.serviceClientKey === service.clientKey,
                              )
                            : undefined;
                        const purchase =
                          service.kind === 'INSURANCE'
                            ? undefined
                            : servicePurchase(request, service.clientKey);
                        const flight =
                          service.kind === 'FLIGHT'
                            ? flightPurchase(
                                request,
                                service,
                                flightItems ?? [],
                              )
                            : undefined;
                        const legacy =
                          service.kind === 'HOTEL' && !purchase
                            ? request.hotelPurchases
                            : undefined;
                        const known = row
                          ? row.status !== 'UNKNOWN'
                          : service.kind !== 'FLIGHT' || !!flightItems;
                        const registered =
                          service.kind === 'INSURANCE'
                            ? !!insuranceCost?.complete
                            : row
                              ? row.status === 'REGISTERED'
                              : !!purchase ||
                                !!legacy?.length ||
                                !!flight?.cost;
                        return (
                          <tr
                            key={`${request.id}:${service.clientKey}`}
                            className="border-t align-top"
                          >
                            <td className="p-4 font-bold">
                              <Link
                                href={`/reservations?contractNumber=${encodeURIComponent(request.snapshot.contractNumber)}`}
                              >
                                {request.snapshot.contractNumber}
                              </Link>
                            </td>
                            <td className="p-4">
                              {kind !== 'TRANSFER' && (
                                <Badge>
                                  {purchaseServiceLabel(request, service)}
                                </Badge>
                              )}
                              <p
                                className={
                                  kind === 'TRANSFER'
                                    ? 'whitespace-nowrap'
                                    : 'mt-2'
                                }
                              >
                                {service.kind === 'TRANSFER'
                                  ? service.titleSnapshot.replace(
                                      /^ترانسفر\s*/,
                                      '',
                                    )
                                  : service.titleSnapshot}
                              </p>
                            </td>
                            <td className="p-4">
                              <PurchaseDestination
                                id={
                                  salesContractFlights(
                                    request.snapshot.serviceSelections,
                                    request.snapshot.ticketSelections ?? [],
                                  ).find(
                                    (t) =>
                                      t.serviceClientKey === service.clientKey,
                                  )?.destinationId ??
                                  request.snapshot.hotelSelection?.cityId
                                }
                              />
                            </td>
                            <td className="p-4">
                              <Badge
                                className={
                                  registered
                                    ? 'whitespace-nowrap bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                                    : 'whitespace-nowrap bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                                }
                              >
                                {registered
                                  ? 'خرید ثبت‌شده'
                                  : known
                                    ? 'ثبت نشده'
                                    : 'وضعیت خرید پرواز در دسترس نیست'}
                              </Badge>
                              {purchase?.finance && (
                                <p className="mt-2 text-xs">
                                  {purchase.finance.status === 'PAID'
                                    ? 'تسویه‌شده'
                                    : purchase.finance.status === 'REJECTED'
                                      ? 'نیازمند اصلاح خرید'
                                      : 'در انتظار تسویه مالی'}
                                </p>
                              )}
                            </td>
                            <td className="p-4">
                              <bdi>{formatDate(row?.sortAt)}</bdi>
                            </td>
                            <td className="p-4">
                              {service.kind === 'INSURANCE' ? (
                                insuranceCost?.prices.length ? (
                                  insuranceCost.prices.map((price) => (
                                    <p key={price.currencyCode}>
                                      <bdi>
                                        {formatSalesMoney(price.amount)}{' '}
                                        {currencySymbol(price.currencyCode)}
                                      </bdi>
                                    </p>
                                  ))
                                ) : (
                                  'در انتظار دریافت هزینه از API بیمه'
                                )
                              ) : purchase ? (
                                <>
                                  <p>{purchase.supplierName}</p>
                                  <p>
                                    <bdi>
                                      {formatSalesMoney(purchase.amount)}{' '}
                                      {currencySymbol(
                                        purchase.currencyCode ?? '',
                                      )}
                                    </bdi>
                                  </p>
                                </>
                              ) : flight?.cost ? (
                                <>
                                  <p>
                                    {flight.request.supplierDisplaySnapshot}
                                  </p>
                                  <p>
                                    {flight.cost.unitCost
                                      ? 'قیمت هر صندلی'
                                      : 'کل خرید پرواز'}
                                    :{' '}
                                    <bdi>
                                      {formatSalesMoney(
                                        flight.cost.unitCost ??
                                          flight.cost.invoiceAmount,
                                      )}{' '}
                                      {currencySymbol(
                                        flight.cost.currencyCode ?? '',
                                      )}
                                    </bdi>
                                  </p>
                                </>
                              ) : legacy?.length ? (
                                legacy.map((cost) => (
                                  <p key={cost.id}>
                                    خرید قدیمی هتل:{' '}
                                    <bdi>
                                      {formatSalesMoney(cost.amount)}{' '}
                                      {currencySymbol(cost.currencyCode ?? '')}
                                    </bdi>
                                  </p>
                                ))
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="p-4">
                              <Button
                                variant="outline"
                                className="whitespace-nowrap"
                                disabled={
                                  service.kind === 'INSURANCE'
                                    ? false
                                    : service.kind === 'FLIGHT'
                                      ? !canReadFlights
                                      : !result?.meta.canRecord
                                }
                                onClick={() => open(request, service)}
                              >
                                {service.kind === 'INSURANCE'
                                  ? 'مشاهده'
                                  : registered
                                    ? 'مشاهده و اصلاح خرید'
                                    : 'ثبت'}
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <nav
                aria-label="صفحه‌بندی خریدهای قرارداد"
                className="flex items-center justify-between border-t p-4"
              >
                <Button
                  variant="outline"
                  disabled={page === 1 || loading}
                  onClick={() => setPage((p) => p - 1)}
                >
                  قبلی
                </Button>
                <span>صفحه {page}</span>
                <Button
                  variant="outline"
                  disabled={!result?.meta.hasMore || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  بعدی
                </Button>
              </nav>
            </Card>
          )}
          {!canRead && permissions && !registeredView && (
            <Alert title="برای مشاهده خریدهای قرارداد، دسترسی مشاهده رزرواسیون لازم است." />
          )}
          {flightError && <Alert tone="error" title={flightError} />}
          {(kind === 'ALL' || kind === 'FLIGHT') && canReadFlights && (
            <section
              id="flight-purchase-inbox"
              className="min-w-0 scroll-mt-24"
            >
              <TicketPurchaseWorkspace
                key={registeredView ? 'registered' : (focusedOffer ?? 'all')}
                registered={registeredView}
                initialOfferId={registeredView ? undefined : focusedOffer}
                filters={registeredView ? undefined : filters}
                onSaved={() => setRevision((v) => v + 1)}
              />
            </section>
          )}
        </div>
      </div>
      <Dialog
        open={!!selection}
        onOpenChange={(value) => {
          if (!value) close();
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
          <DialogTitle>خرید خدمات قرارداد</DialogTitle>
          <DialogDescription>
            ثبت و اصلاح خرید با اطلاعات رزرواسیون
          </DialogDescription>
          {selection && (
            <ReservationPurchaseDialog
              id={selection.id}
              category={
                selection.kind === 'FLOATING' ? 'FLIGHT' : selection.kind
              }
              serviceClientKey={selection.serviceClientKey}
              readOnly={
                selection.kind !== 'INSURANCE' && !result?.meta.canRecord
              }
              onSaved={() => {
                close();
                setRevision((v) => v + 1);
                window.dispatchEvent(new Event('reservation-workflow-changed'));
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
