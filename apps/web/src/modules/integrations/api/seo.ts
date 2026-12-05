import { request } from './client';
import type { CommerceWebsiteCode } from '../site-publication-model';

export interface SeoSite {
  site: CommerceWebsiteCode;
  name: string;
  capabilities: string[];
  paused: boolean;
  providerWorkflows?: boolean;
  readiness?: {
    adapterConfigured: boolean;
    modelConfigured: boolean;
    searchConfigured: boolean;
    analyticsConfigured: boolean;
    catalogCurrent: boolean;
    deliveredRevision: string | null;
    deliveredAt: string | null;
  };
}
export interface SeoItem {
  resourceId: string;
  version: string;
  url: string;
  data: Record<string, unknown>;
}
export interface Repair {
  resourceId: string;
  url: string;
  newVersion?: string;
  verified?: boolean;
  replacements?: Array<{ from: string; to: string }>;
}
export interface SearchMetricRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr?: number;
  position?: number;
}
export interface JobResult {
  checkedAt?: string;
  providerWorkflow?: Workflow;
  providerUsage?: { provider: string; usd: number }[];
  modelUsage?: { usd: number };
  providerChecks?: {
    provider: string;
    status: string;
    at: string;
    reason?: string;
  }[];
  observationCount?: number;
  sourceDelayDays?: number;
  changed?: Array<{ url: string; at: string }>;
  pageLimitReached?: boolean;
  inconclusiveLinks?: number;
  retryAt?: string;
  sitemap?: { url: string; reply?: string; checkedAt?: string };
  reply?: string;
  reviewable?: boolean;
  changeId?: string;
  verified?: boolean;
  item?: SeoItem;
  before?: SeoItem;
  researchSources?: Array<{
    id: number;
    title: string;
    url: string;
    publisher: string;
    quote: string;
    checkedAt: string;
  }>;
  sources?: string[];
  findings?: Array<{ issue: string; url: string; target?: string }>;
  repairs?: Repair[];
  evidence?: { repairs?: Record<string, Repair> };
  periods?: Array<{
    startDate: string;
    endDate: string;
    search?: {
      status: string;
      queryStatus?: string;
      searchConsoleProperty?: string;
      limited?: boolean;
      pages?: SearchMetricRow[];
      queries?: SearchMetricRow[];
    };
    analytics?: {
      status: string;
      sessions?: {
        rows: Array<{ url: string; value: number }>;
        limited?: boolean;
      };
      keyEvents?: {
        status: string;
        event?: string;
        limited?: boolean;
        rows?: Array<{ url: string; value: number }>;
      };
    };
  }>;
  observations?: Array<{
    url: string;
    reply?: string;
    checkedAt?: string;
    coverage?: string;
    lastCrawlTime?: string;
    googleCanonical?: string;
  }>;
  ci?: string;
  merged?: boolean;
  status?: string;
  technical?: { kind: string; diff: string; path: string; baseSha: string };
  pr?: { url?: string; html_url?: string; baseSha?: string; number?: number };
}
export function chatCommand(
  message: string,
  site: SeoSite,
  selectedId: string,
  jobs: SeoJob[] | null,
): Omit<SeoCommand, 'requestId'> {
  const source = jobs?.find(
    (job) =>
      job.id === selectedId &&
      job.result?.reviewable &&
      job.result.item?.version,
  );
  if (selectedId && !source)
    throw new Error(
      'نسخهٔ انتخاب‌شده دیگر در دسترس نیست. زمینهٔ گفت‌وگو را پاک کنید.',
    );
  const approve = message.trim() === 'منتشر کن';
  if (
    approve &&
    (!source || !site.capabilities.includes('publish') || site.paused)
  )
    throw new Error(
      'برای انتشار، نسخهٔ مورد نظر را انتخاب کنید و مجوز انتشار فعال داشته باشید.',
    );
  return {
    action: approve ? 'publish' : 'chat',
    message: message.trim(),
    ...(source?.result?.item
      ? { sourceJobId: source.id, expectedVersion: source.result.item.version }
      : {}),
  };
}
export interface SeoJob {
  id: string;
  action: string;
  message: string;
  state: string;
  created_at: string;
  qa?: {
    id: string;
    state: string;
    error?: string | null;
    result: JobResult | null;
  };
  result?: JobResult | null;
  error?: string | null;
}
export const workflowLabels = {
  monitor: 'پایش ورودی و ایندکس',
  keywords: 'تحقیق کلمات',
  competitors: 'تحلیل رقبا',
  technical: 'ممیزی فنی',
  calendar: 'تقویم و بریف محتوا',
  preflight: 'کنترل کیفیت انتشار',
  refresh: 'فرصت‌های بازنویسی',
  links: 'لینک‌های داخلی',
  outreach: 'پیگیری لینک‌های خارجی',
  monthly: 'گزارش ماهانه',
} as const;
export type Workflow = keyof typeof workflowLabels;
export type ObservationState = 'open' | 'in_progress' | 'done';
export interface SeoObservation {
  id: string;
  job_id: string;
  kind: Workflow;
  provider: string;
  title: string;
  detail: string;
  url: string | null;
  observed_at: string;
  owner_id: string | null;
  due_date: string | null;
  data: Record<string, unknown>;
  state: ObservationState;
}
export interface ObservationList {
  configurations?: { provider: string; configured: boolean | null }[];
  rows: SeoObservation[];
  health: {
    provider: string;
    status: string;
    detail: string;
    observed_at: string;
    last_success: string | null;
  }[];
}
export type TechnicalKind =
  'robots_sitemap' | 'article_canonical' | 'sitemap_completeness';
export interface SeoCommand {
  action:
    | 'compose'
    | 'chat'
    | 'audit'
    | 'toolkit'
    | 'resolveLink'
    | 'report'
    | 'inspect'
    | 'publish'
    | 'rollback'
    | 'technical'
    | 'approveTechnical'
    | 'verifyTechnical';
  message: string;
  requestId: string;
  sourceJobId?: string;
  expectedVersion?: string;
  url?: string;
  kind?: TechnicalKind | Workflow;
  resourceId?: string;
  fromUrl?: string;
  toUrl?: string;
}
const headers = { 'X-Rubi-Seo': '1' };
export const seoApi = {
  sites: (signal?: AbortSignal) =>
    request<{ sites: SeoSite[] }>('/seo/sites', signal ? { signal } : {}),
  jobs: (site: CommerceWebsiteCode, signal: AbortSignal) =>
    request<{ jobs: SeoJob[] }>(`/seo/${site}/jobs`, { signal }),
  observations: (
    site: CommerceWebsiteCode,
    kind: Workflow,
    signal: AbortSignal,
  ) =>
    request<ObservationList>('/seo/' + site + '/observations?kind=' + kind, {
      signal,
    }),
  track: (
    site: CommerceWebsiteCode,
    id: string,
    state: ObservationState,
    dueDate: string | null,
  ) =>
    request<{ id: string }>('/seo/' + site + '/observations/' + id, {
      method: 'POST',
      headers,
      body: JSON.stringify({ state, dueDate }),
    }),
  observationJob: (
    site: CommerceWebsiteCode,
    id: string,
    signal: AbortSignal,
  ) => request<SeoJob>('/seo/' + site + '/jobs/' + id, { signal }),
  enqueue: async (
    site: CommerceWebsiteCode,
    { action, ...args }: SeoCommand,
  ) => {
    const rpc = await request<{
      id?: string;
      error?: { message: string };
      result?: {
        isError?: boolean;
        content: Array<{ type: string; text: string }>;
      };
    }>(`/seo/${site}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: args.requestId,
        method: 'tools/call',
        params: { name: 'seo_' + action, arguments: args },
      }),
    });
    if (rpc.id !== args.requestId)
      throw new Error('شناسهٔ پاسخ دستیار با این درخواست همخوانی ندارد.');
    const content = rpc.result?.content.find(
      (part) => part.type === 'text',
    )?.text;
    if (rpc.error || rpc.result?.isError || !content)
      throw new Error(
        rpc.error?.message ?? content ?? 'ثبت درخواست دستیار ناموفق بود.',
      );
    const result = JSON.parse(content) as { id?: unknown } | null;
    if (typeof result?.id !== 'string' || !result.id)
      throw new Error('شناسهٔ کار از دستیار دریافت نشد.');
    return { id: result.id };
  },
  pause: (site: CommerceWebsiteCode, paused: boolean) =>
    request<unknown>(`/seo/${site}/settings`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ paused }),
    }),
};
