'use client';
import { SiteRemovalButton } from './site-removal-button';
import { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import type {
  AuthenticatedActor,
  MasterDataRecord,
  BranchReference,
  TicketOfferV1,
  TourDepartureV1,
  TicketSalePriceTargetV1,
  FloatingTourWebsiteCandidate,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import {
  PastTourPublicationConfirmation,
  requiresPastTourConfirmation,
} from '@/modules/site-commerce/past-tour-publication-confirmation';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { Alert, Skeleton } from '@/components/ui/surfaces';
import { localizedFetch } from '@/i18n/localized-fetch';
import { useUiTranslation } from '@/i18n/locale-context';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { listReferences } from '@/modules/ticket-catalog/api/references';
import { SalesDatePicker } from '@/modules/sales/components/sales-date-picker';
import { ticketCabinLabel } from '@/modules/sales/model/ticket-price-rows';
import { toursApi } from '@/modules/ticket-catalog/api/tours';
import { pricingCityCountries } from '@/modules/sales/model/ticket-pricing-display';
import { integrationsApi } from '../api/client';
import { SiteTicketFacts } from './site-ticket-facts';
import { TicketBulkPublication } from './ticket-bulk-publication';
import { visiblePublicationTicketRows } from '../ticket-bulk-publication';
import styles from './site-management.module.css';
import { ProfilePublicationManager } from './hotel-publication';
import {
  canPublishWebsiteView,
  commerceWebsites,
  publicationViews,
  websiteDestinations,
  type CommerceWebsiteCode,
  type PublicationView,
} from '../site-publication-model';
import {
  websiteTourGroups,
  filterWebsiteTourGroups,
} from '../site-tour-groups';

async function siteReferences(resource: 'cities' | 'countries') {
  const rows: MasterDataRecord[] = [];
  for (let page = 1; page <= 100; page++) {
    const result = await listReferences(
      resource,
      '',
      page,
      undefined,
      {},
      'ticket-catalog',
    );
    rows.push(...result.data);
    if (page * result.meta.pageSize >= result.meta.total) break;
  }
  return rows;
}

type Presentation = {
  title: string;
  description: string;
  commissionPercent: string;
  previewOnly?: boolean;
  publishHotelProfiles?: boolean;
};
type Publication = {
  enabled: boolean;
  version: number;
  salesStopped?: boolean;
  presentation?: Presentation | null;
};
type DeliveryDetails = {
  deliveredAt: string | null;
  deliveredRevision: string;
  lastError: string | null;
};
export function WebsiteDestination({
  site,
  kind,
  resourceId,
  branchId,
  children,
  canPublish = true,
  periodKey = '',
  compact = false,
  missingReturns = false,
  onTicketSaved,
}: {
  site: (typeof websiteDestinations)[number];
  kind: 'tour' | 'ticket' | 'floating-tour';
  resourceId: string;
  branchId: string;
  children?: React.ReactNode;
  canPublish?: boolean;
  periodKey?: string;
  compact?: boolean;
  missingReturns?: boolean;
  onTicketSaved?: () => void;
}) {
  const [stored, setStored] = useState<Publication>();
  const [delivery, setDelivery] = useState<string>('unknown');
  const [receipt, setReceipt] = useState<DeliveryDetails | null>(null);
  const [salesStopped, setSalesStopped] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [pastConfirmation, setPastConfirmation] = useState<{
    enabled: boolean;
    selectionOnly: boolean;
  } | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [presentation, setPresentation] = useState<Presentation>({
    title: '',
    description: '',
    commissionPercent: '0',
  });
  const path = `${getPublicApiBaseUrl()}/sales/site-commerce/v1/${site.code}/publications/${kind}/${resourceId}`;
  useEffect(() => {
    const abort = new AbortController();
    void localizedFetch(
      `${path}?${new URLSearchParams({ branchId, ...(periodKey ? { periodKey } : {}) })}`,
      {
        credentials: 'include',
        cache: 'no-store',
        signal: abort.signal,
      },
    )
      .then(async (response) => {
        if (!response.ok) throw Error('وضعیت انتشار دریافت نشد.');
        return response.json();
      })
      .then((result) => {
        if (!abort.signal.aborted) {
          const value = result.data ?? { enabled: false, version: 0 };
          setDelivery(result.deliveryStatus ?? 'unknown');
          setReceipt(result.deliveryDetails ?? null);
          setSalesStopped(
            value.salesStopped === true &&
              value.presentation?.previewOnly !== true,
          );
          setStored(value);
          setSelected(value.enabled);
          setPresentation(
            value.presentation ?? {
              title: '',
              description: '',
              commissionPercent: '0',
            },
          );
        }
      })
      .catch((cause) => {
        if (!abort.signal.aborted) setError(cause.message);
      });
    return () => abort.abort();
  }, [path, branchId, periodKey, refresh]);
  useEffect(() => {
    if (delivery !== 'pending' && delivery !== 'error') return;
    const abort = new AbortController();
    const timer = window.setInterval(async () => {
      try {
        const query = new URLSearchParams({
          branchId,
          ...(periodKey ? { periodKey } : {}),
        });
        const response = await localizedFetch(`${path}?${query}`, {
          credentials: 'include',
          cache: 'no-store',
          signal: abort.signal,
        });
        if (response.ok) {
          const result = await response.json();
          if (!abort.signal.aborted)
            setDelivery(result.deliveryStatus ?? 'unknown');
          setReceipt(result.deliveryDetails ?? null);
        }
      } catch {
        // Retain the last observed state until the next refresh.
      }
    }, 30000);
    return () => {
      window.clearInterval(timer);
      abort.abort();
    };
  }, [delivery, path, branchId, periodKey]);
  async function save(
    enabled = selected,
    selectionOnly = false,
    confirmPastDeparture = false,
  ) {
    if (!stored || busy || saving.current || (enabled && !canPublish)) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await localizedFetch(path, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          'x-nora-site-commerce': '1',
        },
        body: JSON.stringify({
          enabled,
          version: stored.version,
          branchId,
          ...(confirmPastDeparture ? { confirmPastDeparture: true } : {}),
          ...(site.code === 'ghestiroo' && kind !== 'ticket' && !selectionOnly
            ? { salesStopped }
            : {}),
          ...(kind === 'floating-tour' ? { periodKey } : {}),
          ...(kind !== 'ticket'
            ? {
                presentation: selectionOnly
                  ? (stored.presentation ?? {
                      title: '',
                      description: '',
                      commissionPercent: '0',
                    })
                  : presentation,
              }
            : {}),
        }),
      });
      const result = await response.json();
      if (
        requiresPastTourConfirmation(response.status, result) &&
        !confirmPastDeparture
      ) {
        if (selectionOnly) setSelected(stored.enabled);
        setPastConfirmation({ enabled, selectionOnly });
        return;
      }
      if (kind === 'ticket' && !response.ok && response.status !== 409) {
        const reason = result.error?.message ?? result.message;
        throw Error(
          response.status === 403
            ? 'مجوز انتشار برای این سایت یا شعبه را ندارید.'
            : response.status === 401
              ? 'نشست شما پایان یافته است. دوباره وارد شوید.'
              : response.status >= 500
                ? 'سرویس انتشار پاسخ معتبر نداد. دوباره تلاش کنید.'
                : typeof reason === 'string' && reason
                  ? reason
                  : 'اطلاعات پرواز یا تنظیمات مقصد فروش معتبر نیست.',
        );
      }
      if (kind === 'ticket' && response.status === 409) {
        setRefresh((value) => value + 1);
        throw Error(
          'وضعیت انتشار این پرواز هم‌زمان تغییر کرد. اطلاعات دوباره دریافت شد؛ انتخاب سایت را بررسی کنید.',
        );
      }
      if (!response.ok)
        throw Error(
          result.error?.message ?? result.message ?? 'ثبت انتشار ناموفق بود.',
        );
      setStored(result.data);
      if (kind === 'ticket' && enabled) onTicketSaved?.();
      setRefresh((value) => value + 1);
      if (selectionOnly) setSelected(result.data.enabled);
    } catch (cause) {
      if (selectionOnly) setSelected(stored.enabled);
      if (
        kind === 'ticket' &&
        (cause instanceof TypeError || cause instanceof SyntaxError)
      ) {
        setError(
          'ارتباط با سرویس انتشار برقرار نشد. اتصال را بررسی و دوباره تلاش کنید.',
        );
        return;
      }
      setError(
        cause instanceof Error ? cause.message : 'ثبت انتشار ناموفق بود.',
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const unchanged =
    !stored ||
    (stored.enabled === selected &&
      (site.code !== 'ghestiroo' ||
        kind === 'ticket' ||
        salesStopped ===
          (stored.salesStopped === true &&
            stored.presentation?.previewOnly !== true)) &&
      JSON.stringify(
        stored.presentation ?? {
          title: '',
          description: '',
          commissionPercent: '0',
        },
      ) === JSON.stringify(presentation));
  const incomplete =
    kind === 'ticket' &&
    stored?.enabled &&
    !stored.salesStopped &&
    missingReturns;
  const status =
    kind === 'ticket' && !canPublish && !stored?.enabled
      ? 'قیمت ندارد'
      : !stored
        ? 'در حال دریافت وضعیت'
        : delivery === 'unconfigured'
          ? 'در انتظار اتصال'
          : delivery === 'error'
            ? 'خطا در ارسال کاتالوگ'
            : delivery === 'pending'
              ? 'در انتظار رسید کاتالوگ'
              : delivery !== 'accepted'
                ? 'وضعیت اتصال نامشخص'
                : stored.enabled
                  ? incomplete
                    ? 'ناقص'
                    : stored.presentation?.previewOnly
                      ? 'پیش‌نمایش تحویل شد'
                      : 'انتشار فعال'
                  : 'منتشر نشده';
  return (
    <div
      aria-busy={busy}
      data-selected={selected}
      data-editing={editing}
      className={
        compact
          ? styles.destination
          : `min-w-0 rounded-xl border p-2.5 text-sm transition-colors ${selected ? 'border-primary/40 bg-primary/5' : 'border-border bg-surface'} ${editing ? 'col-span-2 sm:col-span-4' : ''}`
      }
    >
      {pastConfirmation && (
        <PastTourPublicationConfirmation
          site={site.name}
          onCancel={() => setPastConfirmation(null)}
          onConfirm={() => {
            setPastConfirmation(null);
            void save(
              pastConfirmation.enabled,
              pastConfirmation.selectionOnly,
              true,
            );
          }}
        />
      )}
      <label
        className={
          compact
            ? styles.destinationHeader
            : 'flex min-h-6 cursor-pointer items-center gap-2 font-semibold text-primary'
        }
      >
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0 accent-primary"
          checked={selected}
          disabled={
            !stored ||
            busy ||
            (!canPublish && !stored.presentation?.previewOnly && !selected)
          }
          onChange={async (e) => {
            if (!stored || busy) return;
            const enabled = e.target.checked;
            if (enabled && !canPublish && !stored.presentation?.previewOnly)
              return;
            setSelected(enabled);
            await save(enabled, true);
          }}
        />
        <span className="min-w-0 break-words leading-5">{site.name}</span>
      </label>
      <div
        className={
          compact
            ? styles.destinationStatus
            : 'mt-1 flex min-h-7 items-center justify-between gap-1'
        }
      >
        <span className="flex min-w-0 items-center gap-1.5 text-[10px] leading-4 text-muted-foreground">
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${delivery !== 'accepted' || incomplete ? 'bg-amber-500' : stored?.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`}
          />
          {busy ? 'در حال ثبت…' : status}
          {site.code === 'ghestiroo' &&
            kind !== 'ticket' &&
            receipt?.deliveredAt && (
              <span
                title={new Date(receipt.deliveredAt).toLocaleString('fa-IR', {
                  timeZone: 'Asia/Tehran',
                })}
              >
                {' · نسخه '}
                {receipt.deliveredRevision}
              </span>
            )}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <SiteRemovalButton
            siteName={site.name}
            disabled={!stored?.enabled || busy}
            onRemove={() => void save(false, true)}
          />
          <Button
            type="button"
            variant="ghost"
            className={
              compact
                ? styles.editButton
                : 'h-7 min-h-0 w-7 shrink-0 p-1 text-muted-foreground hover:bg-primary/10 hover:text-primary'
            }
            aria-label={compact ? `ویرایش ${site.name}` : 'ویرایش'}
            title="ویرایش"
            aria-expanded={editing}
            disabled={!stored || busy}
            onClick={() => setEditing((v) => !v)}
          >
            <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      {incomplete && !editing && (
        <button
          type="button"
          disabled={busy || !canPublish}
          className="text-xs font-semibold text-primary underline"
          onClick={() => void save(true, true)}
        >
          به‌روزرسانی
        </button>
      )}
      {editing ? (
        <div
          className={
            compact
              ? 'mt-2 grid gap-3 border-t border-primary/10 pt-3'
              : 'mt-2 grid gap-3 border-t border-primary/10 pt-3 sm:grid-cols-3'
          }
        >
          {kind !== 'ticket' ? (
            <>
              {site.code === 'ghestiroo' && (
                <label>
                  <input
                    type="checkbox"
                    checked={salesStopped}
                    disabled={presentation.previewOnly === true}
                    onChange={(e) => setSalesStopped(e.target.checked)}
                  />{' '}
                  توقف فروش
                </label>
              )}
              {site.code === 'ghestiroo' && kind === 'tour' && (
                <label>
                  <input
                    type="checkbox"
                    checked={presentation.previewOnly === true}
                    onChange={(e) =>
                      setPresentation((value) => ({
                        ...value,
                        previewOnly: e.target.checked,
                      }))
                    }
                  />{' '}
                  پیش‌نمایش عمومی تور
                </label>
              )}
              {site.code === 'ghestiroo' && (
                <label>
                  <input
                    type="checkbox"
                    checked={presentation.publishHotelProfiles === true}
                    onChange={(e) =>
                      setPresentation((value) => ({
                        ...value,
                        publishHotelProfiles: e.target.checked,
                      }))
                    }
                  />{' '}
                  اجازه انتشار پروفایل هتل‌های این تور
                </label>
              )}
              <label>
                عنوان سایت
                <input
                  className="w-full rounded border border-border bg-surface p-2"
                  value={presentation.title}
                  maxLength={200}
                  onChange={(e) =>
                    setPresentation((v) => ({ ...v, title: e.target.value }))
                  }
                />
              </label>
              <label>
                توضیحات سایت
                <textarea
                  className="w-full rounded border border-border bg-surface p-2"
                  value={presentation.description}
                  maxLength={5000}
                  onChange={(e) =>
                    setPresentation((v) => ({
                      ...v,
                      description: e.target.value,
                    }))
                  }
                />
              </label>
              <label>
                درصد کمیسیون
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.0001"
                  className="w-full rounded border border-border bg-surface p-2"
                  value={presentation.commissionPercent}
                  onChange={(e) =>
                    setPresentation((v) => ({
                      ...v,
                      commissionPercent: e.target.value,
                    }))
                  }
                />
              </label>
            </>
          ) : (
            children
          )}
          {kind !== 'ticket' ? (
            <div className="sm:col-span-3">
              {' '}
              <Button
                type="button"
                variant="primary"
                className="h-8 min-h-0 px-3 py-0 text-xs"
                disabled={
                  unchanged ||
                  busy ||
                  (selected && !canPublish && !presentation.previewOnly)
                }
                onClick={() => void save()}
              >
                {busy ? 'در حال ثبت…' : 'ذخیره'}
              </Button>
            </div>
          ) : stored?.enabled && !stored.salesStopped ? (
            <Button
              type="button"
              disabled={busy}
              onClick={() => void save(true, true)}
            >
              به‌روزرسانی
            </Button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-xs text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
export function SiteManagement({
  actor,
  ticketLink,
  initialView,
  site,
}: {
  actor: AuthenticatedActor;
  ticketLink?: URLSearchParams | undefined;
  initialView?: PublicationView | undefined;
  site?: CommerceWebsiteCode | undefined;
}) {
  const t = useUiTranslation();
  const selectedSite = commerceWebsites.find(
    (website) => website.code === site,
  );
  const [tab, setTab] = useState<PublicationView>(
    initialView ??
      (ticketLink?.get('view') === 'hotels'
        ? 'hotels'
        : ticketLink
          ? 'tickets'
          : 'tours'),
  );
  const destinations = selectedSite ? [selectedSite] : websiteDestinations;
  const ticketDestinations = selectedSite ? [selectedSite] : commerceWebsites;
  const [branches, setBranches] = useState<BranchReference[]>([]);
  const [branchId, setBranchId] = useState(ticketLink?.get('branchId') ?? '');
  const [targets, setTargets] = useState<TicketSalePriceTargetV1[]>([]);
  const [tourId, setTourId] = useState('');
  const [tours, setTours] = useState<TourDepartureV1[]>([]);
  const [floatingTours, setFloatingTours] = useState<
    FloatingTourWebsiteCandidate[]
  >([]);
  const [tickets, setTickets] = useState<TicketOfferV1[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const branchScope = JSON.stringify([...actor.branchIds].sort());
  const previousScope = useRef(branchScope);
  const linkedOfferId = ticketLink?.get('offerId');
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState('');
  const [cities, setCities] = useState<Record<string, string>>({});
  const [cityCountries, setCityCountries] = useState<Record<string, string>>(
    {},
  );
  const [originId, setOriginId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [fareFilter, setFareFilter] = useState('');
  const [tripType, setTripType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const canManage = actor.permissions.includes('ticket_catalog.manage');
  const travelView = tab === 'tours' || tab === 'tickets';
  useEffect(() => {
    let active = true;
    const scopeChanged = previousScope.current !== branchScope;
    previousScope.current = branchScope;
    const allowedBranchIds = JSON.parse(branchScope) as string[];
    if (!canManage || !travelView) return;
    void Promise.resolve().then(() => {
      if (active) {
        if (scopeChanged) setLoading(true);
        setError('');
      }
    });
    void Promise.all([
      (async () => {
        const [cities, countries] = await Promise.all([
          siteReferences('cities'),
          siteReferences('countries'),
        ]);
        return { cities, countries };
      })(),
      integrationsApi.branches(),
      toursApi.departures(true, undefined, true),
      toursApi.managedOffers(),
      toursApi.salePriceTargets(),
      localizedFetch(
        `${getPublicApiBaseUrl()}/sales/pricing/tour-drafts/website-publication-candidates`,
        { credentials: 'include', cache: 'no-store' },
      ).then(async (response) => {
        if (!response.ok) throw Error('پکیج‌های منتشرشده دریافت نشد.');
        return response.json() as Promise<{ data: string[] }>;
      }),
      localizedFetch(
        `${getPublicApiBaseUrl()}/sales/pricing/floating-tours/website-candidates`,
        {
          credentials: 'include',
          cache: 'no-store',
        },
      ).then(async (response) => {
        if (!response.ok) throw Error('تورهای شناور دریافت نشد.');
        return response.json() as Promise<{
          data: FloatingTourWebsiteCandidate[];
        }>;
      }),
    ])
      .then(
        ([
          cityResult,
          branchResult,
          tourResult,
          ticketResult,
          targetResult,
          published,
          floating,
        ]) => {
          if (!active) return;
          const allowed = branchResult.filter((row) =>
            allowedBranchIds.includes(row.id),
          );
          setCities(
            Object.fromEntries(
              cityResult.cities.map((row) => [row.id, row.name]),
            ),
          );
          setCityCountries(
            pricingCityCountries(cityResult.cities, cityResult.countries),
          );
          setBranches(allowed);
          setBranchId((current) =>
            allowed.some((row) => row.id === current)
              ? current
              : (allowed[0]?.id ?? ''),
          );
          setTours(
            tourResult.data.filter((row) => published.data.includes(row.id)),
          );
          setTargets(targetResult.data);
          setTickets(ticketResult.data);
          setFloatingTours(floating.data);
        },
      )
      .catch((cause) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [branchScope, canManage, revision, travelView]);
  useEffect(() => {
    if (!loading && tab === 'tickets' && linkedOfferId) {
      document
        .getElementById('publication-' + linkedOfferId)
        ?.scrollIntoView?.({ block: 'center' });
    }
  }, [loading, tab, linkedOfferId]);
  if (!canPublishWebsiteView(actor.permissions, tab))
    return (
      <Alert
        title="دسترسی مجاز نیست"
        description="برای انتشار این بخش مجوز لازم است."
      />
    );
  const flightLabel = (offer: TicketOfferV1) =>
    `${cities[offer.originId] ?? offer.originId} → ${cities[offer.destinationId] ?? offer.destinationId} · ${offer.carrierName} · ${offer.serviceNumber} · ${ticketCabinLabel(offer.cabinClassCode)}`;
  const ticketFilters = {
    originId,
    destinationId,
    tripType,
    fareFilter,
    query: search,
    from,
    to,
  };
  const matchingRows = visiblePublicationTicketRows(
    tickets,
    branchId,
    ticketFilters,
    flightLabel,
  );
  const fareGroups = new Map<string, typeof matchingRows>();
  for (const match of matchingRows) {
    const group = fareGroups.get(match.offer.id) ?? [];
    group.push(match);
    fareGroups.set(match.offer.id, group);
  }
  const tourGroups = websiteTourGroups(tours, floatingTours, branchId);
  const visibleTours = filterWebsiteTourGroups(tourGroups, {
    tourId,
    cityId: destinationId,
    from,
    to,
    query: search,
  });
  const resources = tickets
    .filter((row) => fareGroups.has(row.id))
    .map((row) => ({
      id: row.id,
      title: flightLabel(row),
      offer: row,
      fares: fareGroups.get(row.id)!,
      returnOfferIds: fareGroups
        .get(row.id)!
        .flatMap((match) => (match.returnOfferId ? [match.returnOfferId] : [])),
      detail: `${new Date(row.departureAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })} — ${new Date(row.arrivalAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })} · مانده: ${row.remainingCapacity} · ظرفیت: ${row.totalCapacity} · ${(row.baseStandaloneSalePrice ?? row.standaloneSalePrice) ? `یک‌طرفه: ${(row.baseStandaloneSalePrice ?? row.standaloneSalePrice)!.amount} ${(row.baseStandaloneSalePrice ?? row.standaloneSalePrice)!.currencyCode}` : ''} ${(
        row.baseRoundTripSalePrices ??
        row.roundTripSalePrices ??
        []
      )
        .map((price) => {
          const returning = tickets.find(
            (ticket) => ticket.id === price.returnOfferId,
          );
          return `رفت‌وبرگشت: ${price.baseAmount ?? price.amount} ${price.currencyCode}${returning ? ` · ${flightLabel(returning)} · ${new Date(returning.departureAt).toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}` : ''}`;
        })
        .join(' / ')}`,
      kind: 'ticket' as const,
      canPublish: fareGroups
        .get(row.id)!
        .some((fare) => Number(fare.base?.amount) > 0),
    }));
  return (
    <fieldset disabled={bulkBusy} className="grid min-w-0 gap-4" dir="rtl">
      <header className={styles.publicationHeading} data-site={site}>
        <div>
          <p>
            {t('انتشار در سایت')}
            {selectedSite && <> · {t(selectedSite.name)}</>}
          </p>
          <h1>{t(publicationViews.find((view) => view.id === tab)!.label)}</h1>
        </div>
      </header>
      <nav
        aria-label={t('بخش‌های انتشار در سایت')}
        className={styles.publicationNav}
      >
        {publicationViews
          .filter(({ id }) => canPublishWebsiteView(actor.permissions, id))
          .map(({ id, label }) => (
            <Button
              key={id}
              type="button"
              variant={tab === id ? 'primary' : 'outline'}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              {t(label)}
            </Button>
          ))}
      </nav>
      {tab !== 'tours' && tab !== 'tickets' ? (
        <ProfilePublicationManager
          key={tab}
          resource={tab}
          site={site}
          selected={tab === 'hotels' ? ticketLink?.get('hotelId') : undefined}
        />
      ) : (
        <>
          <div className={styles.searchBar}>
            <NativeSearchSelect
              aria-label="شعبه مجاز"
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setTourId('');
                setDestinationId('');
              }}
            >
              {branches.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </NativeSearchSelect>
            <input
              className="min-w-0 rounded-lg border border-border bg-surface px-3 py-2"
              aria-label="جست‌وجو"
              placeholder="جست‌وجو"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setRevision((value) => value + 1)}
            >
              دریافت اطلاعات
            </Button>
          </div>
          {tab === 'tickets' ? (
            <div className={styles.filters}>
              {(
                [
                  {
                    label: 'مبدأ',
                    value: originId,
                    change: setOriginId,
                    field: 'originId',
                  },
                  {
                    label: 'مقصد',
                    value: destinationId,
                    change: setDestinationId,
                    field: 'destinationId',
                  },
                ] as const
              ).map((filter) => (
                <label key={filter.field}>
                  {filter.label}
                  <NativeSearchSelect
                    value={filter.value}
                    onChange={(e) => filter.change(e.target.value)}
                  >
                    <option value="">همه</option>
                    {[...new Set(tickets.map((row) => row[filter.field]))].map(
                      (id) => (
                        <option key={id} value={id}>
                          {cities[id] ?? id}
                        </option>
                      ),
                    )}
                  </NativeSearchSelect>
                </label>
              ))}
              <label>
                نوع بلیط
                <NativeSearchSelect
                  value={tripType}
                  onChange={(e) => setTripType(e.target.value)}
                >
                  <option value="">همه</option>
                  <option value="ONEWAY">یک‌طرفه</option>
                  <option value="ROUNDTRIP">رفت‌وبرگشت</option>
                </NativeSearchSelect>
              </label>
              <label>
                وضعیت قیمت
                <NativeSearchSelect
                  value={fareFilter}
                  onChange={(e) => setFareFilter(e.target.value)}
                >
                  <option value="">همه</option>
                  <option value="PRICED">قیمت‌دار</option>
                  <option value="UNPRICED">بدون قیمت</option>
                </NativeSearchSelect>
              </label>
              <label>
                از تاریخ
                <SalesDatePicker value={from} onChange={setFrom} />
              </label>
              <label>
                تا تاریخ
                <SalesDatePicker value={to} onChange={setTo} />
              </label>
              <Button
                variant="outline"
                onClick={() => {
                  setOriginId('');
                  setDestinationId('');
                  setTripType('');
                  setFareFilter('');
                  setFrom('');
                  setTo('');
                  setSearch('');
                }}
              >
                پاک‌کردن فیلترها
              </Button>
            </div>
          ) : null}
          {tab === 'tickets' ? (
            <TicketBulkPublication
              key={JSON.stringify([branchId, ticketFilters, site])}
              destinations={ticketDestinations}
              branchId={branchId}
              filters={ticketFilters}
              tickets={resources
                .filter((row) => row.canPublish)
                .map((row) => ({
                  id: row.id,
                  returns: row.returnOfferIds.flatMap((id) => {
                    const leg = tickets.find((ticket) => ticket.id === id);
                    return leg
                      ? [
                          {
                            id,
                            title:
                              flightLabel(leg) +
                              ' · ' +
                              new Date(leg.departureAt).toLocaleString(
                                'fa-IR',
                                {
                                  timeZone: 'Asia/Tehran',
                                },
                              ),
                          },
                        ]
                      : [];
                  }),
                  refreshSites: ticketDestinations
                    .filter((site) => {
                      const target = ticketSiteTarget(row.offer, targets, site);
                      const routes = [
                        ...(row.offer.baseStandaloneSalePrice ? [null] : []),
                        ...(row.offer.baseRoundTripSalePrices ?? []).map(
                          (p) => p.returnOfferId,
                        ),
                      ];
                      return routes.some(
                        (id) =>
                          !row.offer.saleCommissions?.some(
                            (c) =>
                              c.salePriceTargetId === target?.id &&
                              c.returnOfferId === id,
                          ),
                      );
                    })
                    .map((site) => site.code),
                  title:
                    row.title +
                    ' · ' +
                    new Date(row.offer.departureAt).toLocaleString('fa-IR', {
                      timeZone: 'Asia/Tehran',
                    }),
                }))}
              loading={loading || Boolean(error)}
              onBusy={setBulkBusy}
              onComplete={() => setRevision((value) => value + 1)}
            />
          ) : null}
          {tab === 'tours' ? (
            <>
              <NativeSearchSelect
                aria-label="انتخاب تور"
                value={tourId}
                onChange={(e) => setTourId(e.target.value)}
              >
                <option value="">همه تورها</option>
                {tourGroups.map((pack) => (
                  <option key={pack.id} value={pack.id}>
                    {pack.name}
                  </option>
                ))}
              </NativeSearchSelect>
              <div className={styles.tourFilters}>
                <label>
                  شهر مقصد
                  <NativeSearchSelect
                    aria-label="شهر مقصد تور"
                    value={destinationId}
                    onChange={(event) => setDestinationId(event.target.value)}
                  >
                    <option value="">همه شهرها</option>
                    {[
                      ...new Set(
                        tourGroups
                          .flatMap((group) => group.destinationIds)
                          .filter(Boolean),
                      ),
                    ].map((city) => (
                      <option key={city} value={city}>
                        {cities[city] ?? city}
                      </option>
                    ))}
                  </NativeSearchSelect>
                </label>
                <label>
                  از تاریخ
                  <SalesDatePicker
                    aria-label="تور از تاریخ"
                    value={from}
                    onChange={setFrom}
                  />
                </label>
                <label>
                  تا تاریخ
                  <SalesDatePicker
                    aria-label="تور تا تاریخ"
                    value={to}
                    onChange={setTo}
                  />
                </label>
                <Button
                  variant="outline"
                  onClick={() => {
                    setTourId('');
                    setDestinationId('');
                    setFrom('');
                    setTo('');
                    setSearch('');
                  }}
                >
                  پاک‌کردن فیلترها
                </Button>
              </div>
            </>
          ) : null}
          {error ? (
            <Alert title="عملیات کامل نشد" description={error} tone="error" />
          ) : loading ? (
            <Skeleton className="h-48" />
          ) : (
            <div
              className={tab === 'tickets' ? styles.ticketGrid : 'grid gap-4'}
            >
              {tab === 'tours'
                ? visibleTours.map((group) => (
                    <details
                      key={branchId + ':' + group.id}
                      className={styles.record}
                    >
                      <summary>
                        <span>{group.name}</span>
                        {group.kind === 'floating-tour' ? (
                          <strong className="shrink-0 rounded-full bg-primary/10 px-3 py-1 text-base font-bold text-primary">
                            {t('شناور')}
                          </strong>
                        ) : null}
                        <small>
                          {group.periods.length.toLocaleString('fa-IR')}{' '}
                          {t('دوره')}
                        </small>
                      </summary>
                      <div className="mt-4 grid gap-3">
                        {!group.periods.length ? (
                          <p>ابتدا قیمت فروش پکیج شناور را ثبت کنید.</p>
                        ) : null}
                        {group.periods.map((period) => (
                          <div
                            key={period.resourceId + ':' + period.key}
                            className="grid gap-3 rounded-xl border p-3 xl:grid-cols-[minmax(12rem,1fr)_3fr]"
                          >
                            <p className="text-sm leading-7" dir="auto">
                              {period.kind === 'floating-tour'
                                ? 'تور شناور · '
                                : ''}
                              {period.monthly
                                ? [
                                    'ویژه ماه',
                                    period.monthly.calendar === 'PERSIAN'
                                      ? 'شمسی'
                                      : 'میلادی',
                                    period.monthly.months.join(', '),
                                    period.nights,
                                  ].join(' · ')
                                : period.startsOn + ' — ' + period.endsOn}
                            </p>
                            <div className={styles.siteActions}>
                              {destinations.map((site) => (
                                <WebsiteDestination
                                  key={`${revision}:${site.code}`}
                                  site={site}
                                  kind={period.kind}
                                  resourceId={period.resourceId}
                                  periodKey={period.key}
                                  branchId={branchId}
                                  canPublish={period.canPublish}
                                />
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </details>
                  ))
                : null}
              {tab === 'tickets'
                ? resources
                    .filter((row) =>
                      (tab === 'tickets'
                        ? search
                        : `${row.title} ${row.detail}`
                      )
                        .toLocaleLowerCase()
                        .includes(search.toLocaleLowerCase()),
                    )
                    .map((row) => (
                      <article
                        id={`publication-${row.id}`}
                        key={`${revision}:${branchId}:${row.kind}:${row.id}`}
                        className={styles.resource}
                      >
                        <div
                          className={
                            row.kind === 'ticket'
                              ? styles.resourceHeader
                              : 'grid gap-4'
                          }
                        >
                          <div className="min-w-0 break-words">
                            <SiteTicketFacts
                              offer={row.offer}
                              returnOfferIds={row.returnOfferIds}
                              fares={row.fares}
                              tickets={tickets}
                              cities={cities}
                              cityCountries={cityCountries}
                            />
                          </div>
                          <div
                            className={
                              row.kind === 'ticket'
                                ? styles.destinations
                                : 'grid gap-2 sm:grid-cols-2 xl:grid-cols-4'
                            }
                          >
                            {ticketDestinations.map((site) => (
                              <WebsiteDestination
                                key={site.code}
                                site={site}
                                kind={row.kind}
                                resourceId={row.id}
                                branchId={branchId}
                                canPublish={row.canPublish}
                                missingReturns={row.returnOfferIds.some(
                                  (id) =>
                                    !row.offer.saleCommissions?.some(
                                      (c) =>
                                        c.returnOfferId === id &&
                                        c.salePriceTargetId ===
                                          ticketSiteTarget(
                                            row.offer,
                                            targets,
                                            site,
                                          )?.id,
                                    ),
                                )}
                                onTicketSaved={() =>
                                  setRevision((value) => value + 1)
                                }
                                compact={row.kind === 'ticket'}
                              >
                                {row.kind === 'ticket' ? (
                                  <TicketSiteCommission
                                    onSaved={() =>
                                      setRevision((value) => value + 1)
                                    }
                                    initialPair={
                                      row.id === ticketLink?.get('offerId')
                                        ? (ticketLink.get('returnOfferId') ??
                                          '')
                                        : ''
                                    }
                                    offer={tickets.find(
                                      (offer) => offer.id === row.id,
                                    )!}
                                    site={site}
                                    targets={targets}
                                  />
                                ) : null}
                              </WebsiteDestination>
                            ))}
                          </div>
                        </div>
                      </article>
                    ))
                : null}
              {(tab === 'tours' ? visibleTours.length : resources.length) ===
              0 ? (
                <p>مورد قابل انتشار وجود ندارد.</p>
              ) : null}
            </div>
          )}
        </>
      )}
    </fieldset>
  );
}

function TicketSiteCommission({
  onSaved,
  initialPair,
  offer,
  site,
  targets,
}: {
  onSaved: () => void;
  initialPair: string;
  offer: TicketOfferV1;
  site: (typeof websiteDestinations)[number];
  targets: TicketSalePriceTargetV1[];
}) {
  const initialTarget = ticketSiteTarget(offer, targets, site);
  const [target, setTarget] = useState(initialTarget);
  const [pair, setPair] = useState(
    (offer.baseRoundTripSalePrices ?? offer.roundTripSalePrices)?.some(
      (fare) => fare.returnOfferId === initialPair,
    )
      ? initialPair
      : '',
  );
  const [percent, setPercent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [commissions, setCommissions] = useState([
    ...(offer.saleCommissions ?? []),
  ]);
  const base = pair
    ? (offer.baseRoundTripSalePrices ?? offer.roundTripSalePrices)?.find(
        (p) => p.returnOfferId === pair,
      )
    : (offer.baseStandaloneSalePrice ?? offer.standaloneSalePrice);
  const current = commissions.find(
    (c) =>
      c.salePriceTargetId === target?.id && c.returnOfferId === (pair || null),
  );
  async function save() {
    if (!base || busy) return;
    const value = percent || current?.percent || '0';
    if (!/^\d{1,3}(\.\d{1,4})?$/.test(value) || Number(value) > 100)
      return setError('درصد کمیسیون معتبر نیست.');
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      const destination =
        target ??
        (
          await toursApi.createSalePriceTarget(
            {
              version: 1,
              branchId: offer.branchId,
              name: site.code === 'nss' ? 'نیایش سیر سحر' : site.name,
              code: site.code,
            },
            offer.branchId,
          )
        ).data;
      setTarget(destination);
      const result = await toursApi.updateSaleCommission(
        {
          offerId: offer.id,
          returnOfferId: pair || null,
          salePriceTargetId: destination.id,
          percent: value,
          expectedRevision: current?.revision ?? 0,
          expectedBaseRevision: base.revision,
        },
        crypto.randomUUID(),
      );
      setCommissions((rows) => [
        ...rows.filter(
          (c) =>
            !(
              c.salePriceTargetId === destination.id &&
              c.returnOfferId === (pair || null)
            ),
        ),
        {
          salePriceTargetId: destination.id,
          returnOfferId: pair || null,
          percent: value,
          revision: result.data.revision,
          amount: '',
          currencyCode: base.currencyCode,
        },
      ]);
      setSaved(true);
      onSaved();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'ثبت انتشار ناموفق بود.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-2">
      <NativeSearchSelect
        aria-label="نوع قیمت"
        value={pair}
        onChange={(e) => {
          setPair(e.target.value);
          setPercent('');
          setSaved(false);
        }}
      >
        <option value="">یک‌طرفه</option>
        {(offer.baseRoundTripSalePrices ?? offer.roundTripSalePrices ?? []).map(
          (p) => (
            <option key={p.returnOfferId} value={p.returnOfferId}>
              رفت‌وبرگشت · {p.returnOfferId.slice(0, 8)}
            </option>
          ),
        )}
      </NativeSearchSelect>
      <label>
        درصد کمیسیون
        <input
          type="number"
          min="0"
          max="100"
          step="0.0001"
          className="w-full rounded border border-border bg-surface p-2"
          value={percent || current?.percent || '0'}
          disabled={busy}
          onChange={(e) => setPercent(e.target.value)}
        />
      </label>
      <Button
        type="button"
        variant="outline"
        disabled={!base || busy}
        onClick={() => void save()}
      >
        ثبت کمیسیون
      </Button>
      {saved ? <p role="status">کمیسیون ذخیره شد.</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

function ticketSiteTarget(
  offer: TicketOfferV1,
  targets: TicketSalePriceTargetV1[],
  site: { code: string; name: string },
) {
  return targets.find(
    (t) =>
      t.branchId === offer.branchId &&
      t.isActive &&
      (t.code === site.code ||
        t.name === site.name ||
        (site.code === 'nss' && t.name === 'نیایش سیر سحر')),
  );
}
