import type { TicketOfferV1 } from '@nora/contracts';
import {
  filterTicketRows,
  ticketPriceRows,
} from '@/modules/sales/model/ticket-price-rows';
import { commerceWebsites } from './site-publication-model';

export type TicketPublicationFilters = {
  originId: string;
  destinationId: string;
  tripType: string;
  from: string;
  to: string;
  query: string;
  fareFilter?: string;
};
export function visiblePublicationTicketRows(
  tickets: TicketOfferV1[],
  branchId: string,
  filters: TicketPublicationFilters,
  label: (offer: TicketOfferV1) => string,
) {
  const active = tickets.filter(
    (offer) => offer.branchId === branchId && offer.status === 'ACTIVE',
  );
  return filterTicketRows(ticketPriceRows(active), filters, label).filter(
    (row) =>
      (!row.returnOfferId || row.returning) &&
      (!row.returnOfferId || row.base || filters.tripType === 'ROUNDTRIP') &&
      (filters.fareFilter === 'PRICED'
        ? Number(row.base?.amount) > 0
        : filters.fareFilter === 'UNPRICED'
          ? !(Number(row.base?.amount) > 0)
          : true),
  );
}
export function matchingPublicationTicketRows(
  ...args: Parameters<typeof visiblePublicationTicketRows>
) {
  return visiblePublicationTicketRows(...args).filter(
    (row) => Number(row.base?.amount) > 0,
  );
}
export function matchingPublicationTickets(
  tickets: TicketOfferV1[],
  branchId: string,
  filters: TicketPublicationFilters,
  label: (offer: TicketOfferV1) => string,
) {
  const ids = new Set(
    matchingPublicationTicketRows(tickets, branchId, filters, label).map(
      (row) => row.offer.id,
    ),
  );
  return tickets.filter(
    (offer) =>
      offer.branchId === branchId &&
      offer.status === 'ACTIVE' &&
      ids.has(offer.id),
  );
}
export function completePublicationFilters(filters: TicketPublicationFilters) {
  const date = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  return Boolean(
    filters.originId &&
    filters.destinationId &&
    ['ONEWAY', 'ROUNDTRIP'].includes(filters.tripType) &&
    date(filters.from) &&
    date(filters.to) &&
    filters.from <= filters.to,
  );
}
export type BulkTicket = {
  id: string;
  title: string;
  refreshSites?: string[];
  returns?: readonly { id: string; title: string }[];
};

/** A paired fare requires its outbound commission before a return-only leg can be enabled. */
export function ticketPublicationPlan(tickets: readonly BulkTicket[]) {
  const legs = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const requiredBy = new Map<string, Set<string>>();
  for (const ticket of tickets) {
    for (const leg of ticket.returns ?? []) {
      if (legs.has(leg.id) && !requiredBy.has(leg.id)) continue;
      legs.set(leg.id, leg);
      const parents = requiredBy.get(leg.id) ?? new Set<string>();
      parents.add(ticket.id);
      requiredBy.set(leg.id, parents);
    }
  }
  return { legs: [...legs.values()], requiredBy };
}

export type TicketPublicationResult = {
  resourceId: string;
  site: string;
  status: 'saved' | 'already' | 'stopped' | 'failed';
  message?: string;
};
type Publication = {
  enabled: boolean;
  version: number;
  salesStopped?: boolean;
};
/** Sequential native CAS commands; no blind retries and no overwriting site settings. */
export async function publishTicketSelection(input: {
  branchId: string;
  resourceIds: string[];
  requiredBy?: ReadonlyMap<string, ReadonlySet<string>>;
  refreshSites?: ReadonlyMap<string, readonly string[]>;
  sites: string[];
  baseUrl: string;
  fetch: typeof fetch;
  signal: AbortSignal;
  onProgress?: (results: TicketPublicationResult[]) => void;
}) {
  const results: TicketPublicationResult[] = [];
  const sites = [...new Set(input.sites)];
  if (
    !input.branchId ||
    !sites.length ||
    sites.some((site) => !commerceWebsites.some((item) => item.code === site))
  )
    throw Error('انتخاب سایت معتبر نیست.');
  let sessionExpired = false;
  const deniedSites = new Set<string>();
  const activeBySite = new Map<string, Set<string>>();
  function checkAccess(site: string, status: number) {
    if (status === 401) sessionExpired = true;
    if (status === 403) deniedSites.add(site);
  }
  for (const resourceId of new Set(input.resourceIds)) {
    for (const site of sites) {
      if (input.signal.aborted) return results;
      let status: TicketPublicationResult['status'] = 'failed';
      let message: string | undefined;
      try {
        if (sessionExpired || deniedSites.has(site))
          throw Error('به‌علت خطای دسترسی اجرا نشد.');
        const parents = input.requiredBy?.get(resourceId);
        if (
          parents &&
          ![...parents].some((id) => activeBySite.get(site)?.has(id))
        )
          throw Error('پرواز رفت در این سایت فعال نشد.');
        const path = `${input.baseUrl}/sales/site-commerce/v1/${site}/publications/ticket/${encodeURIComponent(resourceId)}`;
        const response = await input.fetch(
          `${path}?${new URLSearchParams({ branchId: input.branchId })}`,
          {
            credentials: 'include',
            cache: 'no-store',
            signal: input.signal,
          },
        );
        checkAccess(site, response.status);
        const value = await response.json();
        if (input.signal.aborted) return results;
        if (!response.ok)
          throw Error(
            value.error?.message ?? value.message ?? 'وضعیت انتشار دریافت نشد.',
          );
        const stored: Publication = value.data ?? {
          enabled: false,
          version: 0,
        };
        if (
          !Number.isInteger(stored.version) ||
          stored.version < 0 ||
          typeof stored.enabled !== 'boolean'
        )
          throw Error('وضعیت انتشار دریافت نشد.');
        if (stored.salesStopped) status = 'stopped';
        else if (
          stored.enabled &&
          value.deliveryStatus !== 'error' &&
          !input.refreshSites?.get(resourceId)?.includes(site)
        )
          status = 'already';
        else {
          if (input.signal.aborted) return results;
          const saved = await input.fetch(path, {
            method: 'POST',
            credentials: 'include',
            signal: input.signal,
            headers: {
              'content-type': 'application/json',
              'x-nora-site-commerce': '1',
            },
            body: JSON.stringify({
              enabled: true,
              version: stored.version,
              branchId: input.branchId,
            }),
          });
          checkAccess(site, saved.status);
          const body = await saved.json();
          if (input.signal.aborted) return results;
          if (saved.status === 409 || saved.status === 412)
            throw Error(
              'وضعیت انتشار این پرواز تغییر کرده است. فهرست را دوباره دریافت کنید و انتخاب سایت را بررسی کنید.',
            );
          if (!saved.ok)
            throw Error(
              body.error?.message ?? body.message ?? 'ثبت انتشار ناموفق بود.',
            );
          if (body.data?.enabled !== true)
            throw Error('ثبت انتشار ناموفق بود.');
          status = 'saved';
        }
      } catch (cause) {
        if (input.signal.aborted) return results;
        message =
          cause instanceof Error ? cause.message : 'ثبت انتشار ناموفق بود.';
      }
      if (status === 'saved' || status === 'already') {
        const active = activeBySite.get(site) ?? new Set<string>();
        active.add(resourceId);
        activeBySite.set(site, active);
      }
      results.push({
        resourceId,
        site,
        status,
        ...(message ? { message } : {}),
      });
      input.onProgress?.([...results]);
    }
  }
  return results;
}
