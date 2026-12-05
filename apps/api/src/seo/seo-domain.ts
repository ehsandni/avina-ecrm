import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { canViewScreen, type AuthenticatedActor } from '@nora/contracts';
import {
  commerceSites,
  isDeliverySite,
  type CommerceSite,
} from '../site-commerce/commerce-sites';
export { commerceSites, type CommerceSite };
export const capabilities = [
  'read',
  'draft',
  'publish',
  'rollback',
  'manage',
] as const;
export type Capability = (typeof capabilities)[number];
export type Action =
  | 'toolkit'
  | 'chat'
  | 'audit'
  | 'resolveLink'
  | 'compose'
  | 'inspect'
  | 'report'
  | 'publish'
  | 'rollback'
  | 'refresh'
  | 'technical'
  | 'approveTechnical'
  | 'verifyTechnical';
export interface Item {
  resourceId: string;
  version: string;
  url: string;
  data: Record<string, unknown> & {
    title?: string;
    body?: string;
    slug?: string;
    state?: string;
    kind?: string;
    summary?: string;
  };
}
export interface Job {
  id: string;
  site: CommerceSite;
  branch_id: string;
  owner_id: string | null;
  session_id: string | null;
  action: Action;
  message: string;
  request_key: string;
  payload: Record<string, unknown>;
  state: string;
  plan: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: string | null;
  attempt: number;
  created_at: Date;
}
export function config(site: string) {
  if (!isDeliverySite(site))
    throw new BadRequestException('سایت ناشناخته است.');
  const settings = JSON.parse(process.env.SEO_SITES_JSON || '{}')[site];
  const binding = JSON.parse(process.env.SITE_COMMERCE_BINDINGS || '{}')[site];
  if (
    settings?.enabled !== true ||
    typeof binding?.branchId !== 'string' ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(binding.branchId)
  )
    throw new ServiceUnavailableException('اتصال سئو فعال نیست.');
  return {
    ...settings,
    branchId: binding.branchId,
    origin: commerceSites[site].origin,
  };
}
export function authorize(
  actor: AuthenticatedActor,
  site: string,
  cap: Capability,
) {
  const cfg = config(site);
  const permissions: readonly string[] = actor.permissions;
  if (
    !actor.branchIds.includes(cfg.branchId) ||
    (cfg.allowedUserIds !== undefined &&
      (!Array.isArray(cfg.allowedUserIds) ||
        !cfg.allowedUserIds.includes(actor.userId))) ||
    !canViewScreen(permissions, 'integrations.home') ||
    !permissions.includes('seo.read') ||
    !permissions.includes('seo.' + cap)
  )
    throw new ForbiddenException();
  return cfg;
}
export function permission(action: Action): Capability {
  if (action === 'technical' || action === 'approveTechnical') return 'manage';
  if (action === 'publish' || action === 'rollback') return action;
  if (['compose', 'refresh', 'resolveLink', 'toolkit'].includes(action))
    return 'draft';
  return 'read';
}
export function writeWindowOpen(site: CommerceSite, at = new Date()) {
  const range: unknown = config(site).writeHoursUtc;
  if (range === undefined) return true;
  if (
    !Array.isArray(range) ||
    range.length !== 2 ||
    range.some((h) => !Number.isInteger(h) || h < 0 || h > 24) ||
    range[0] === range[1]
  )
    return false;
  const hour = at.getUTCHours();
  return range[0] < range[1]
    ? hour >= range[0] && hour < range[1]
    : hour >= range[0] || hour < range[1];
}
export function publicUrl(site: CommerceSite, raw: string) {
  const origin = commerceSites[site].origin;
  const target = new URL(raw, origin);
  const path = decodeURIComponent(target.pathname);
  const publicSection =
    /^\/(?:$|(?:articles|tours|destinations|hotels|visas|guide|travel-guide|installments|services|flights|trains|buses|contact|faq)(?:\/|$)|(?:home|about|contactus|terms|privacy|payment-rules)\/?$|sitemap\.xml$|robots\.txt$)/.test(
      path,
    );
  const publicTicket = site === 'nss' && /^\/tickets\/[^/]+\/?$/.test(path);
  if (
    target.origin !== origin ||
    target.username ||
    target.password ||
    target.search ||
    target.hash ||
    !(publicSection || publicTicket) ||
    (site === 'ghestiroo' && /^\/privacy\/?$/.test(path)) ||
    /\/(?:account|admin|checkout|reservation|resume|application|api|passengers?|booking|payment|select|login|dashboard|preview)(?:\/|$)/i.test(
      path,
    )
  )
    throw new BadRequestException('آدرس عمومی این برند لازم است.');
  return target.href;
}
export async function adapter<T>(
  site: CommerceSite,
  op: string,
  body: Record<string, unknown>,
) {
  const cfg = config(site);
  const base = new URL(cfg.adapterBase || cfg.origin);
  if (
    base.protocol !== 'https:' &&
    !(
      base.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(base.hostname)
    )
  )
    throw new Error('SEO_ADAPTER_ORIGIN');
  const token =
    process.env['SEO_' + site.toUpperCase().replace(/-/g, '_') + '_TOKEN'];
  if (!token || token.length < 32) throw new Error('SEO_ADAPTER_TOKEN');
  const r = await fetch(base.href.replace(/\/$/, '') + '/api/v1/seo/' + op, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(18000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token,
    },
    body: JSON.stringify({ ...body, site }),
  });
  if (!r.ok) {
    await r.body?.cancel();
    throw new Error('SITE_' + r.status);
  }
  return (await r.json()) as T;
}
export async function inventory(site: CommerceSite) {
  const result: Item[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  const max = Math.min(
    5000,
    Math.max(1, Number(config(site).crawlLimit) || 250),
  );
  do {
    const page = await adapter<{ items: Item[]; nextCursor?: string }>(
      site,
      'inventory',
      { data: { cursor, limit: Math.min(50, max - result.length) } },
    );
    result.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) throw new Error('INVENTORY_CURSOR');
    if (cursor) seen.add(cursor);
  } while (cursor && result.length < max);
  return result.slice(0, max);
}
