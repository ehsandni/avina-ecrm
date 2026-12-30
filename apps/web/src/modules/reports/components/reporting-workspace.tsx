'use client';
import { downloadFailed, downloadStarted } from '@/components/ui/file-feedback';
import { showToast } from '@/components/ui/toast';
import { useVisibleTab } from '@/components/ui/use-visible-tab';
import {
  isOutputFilterKey,
  reportFilterDisplayLabel,
  type ReportColumnFilter,
} from '../model/output-filters';
import {
  formatReportMoney,
  isReportMoneyColumn,
} from '../model/report-money-format';
import { currencySymbol } from '@/lib/currency-symbol';
import { useReportLiveRefresh } from '../model/use-report-live-refresh';
import resultTableStyles from './report-result-table.module.css';
import { ReportPrerequisites } from './report-prerequisites';
import { ReportHorizontalBars } from './report-horizontal-bars';
import {
  isReportChartMetric,
  reportChartGroups,
  reportChartMetric,
} from '../model/chart-data';

import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Building2,
  Bookmark,
  Check,
  ChevronDown,
  Clock3,
  Download,
  FileDown,
  FileText,
  Headset,
  History,
  Layers3,
  Megaphone,
  Plane,
  Play,
  RotateCcw,
  Save,
  ShoppingBag,
  Star,
  Ticket,
  TrendingUp,
  UserRound,
  Users,
  WalletCards,
  Search,
  Table2,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from '@/i18n/link';
import { ReportingOperationsView } from './reporting-operations-view';
import { useScreenAccess } from '@/modules/iam/access-context';
import { ReportSharingDialog } from './report-sharing-dialog';

import { Button } from '@/components/ui/button';
import * as ConnectionSelect from '@radix-ui/react-select';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { DatePicker } from '@/components/ui/date-picker';
import type { CalendarSystem } from '@/components/ui/date-picker.utils';
import {
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/form-controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from '@/components/ui/surfaces';
import {
  ReportingApiError,
  reportDateRangeUtc,
  reportSortApiColumn,
  reportingApi,
  type SalesByOrganizationPreviewInput,
  type SalesByOrganizationReportResult,
  type ReportingWorkspaceCounts,
  type ReportingSavedReportRecord,
} from '../model/client';
import {
  filterReportCatalog,
  reportCatalog,
  reportPriorityGroups,
  type ReportAvailability,
  type ReportDefinition,
} from '../model/reporting';

import {
  reportingFilterStateHref,
  reportingViewHref,
  type ReportingFilterUrlState,
  type ReportingView,
  type SavedReportFilter,
} from '../model/navigation';

type ExportFormat = 'XLSX' | 'PDF' | 'CSV';
export type ReportResultMode = 'table' | 'chart';
export type ReportChartType = 'horizontal-bar' | 'column' | 'pie';
type ReportSort = NonNullable<SalesByOrganizationPreviewInput['sort']>;
type ReportRunError = {
  kind: 'connection' | 'denied' | 'validation';
  message: string;
};

const darkSurfaceContentClass =
  '!text-white [&_*]:!text-white [&_svg]:!text-white';

const defaultReportSort: ReportSort = {
  column: 'amount',
  direction: 'DESC',
};

const reportTablePageSize = 5;
const reportChartPreviewSize = 100;

export function reportResultPageSize(mode: ReportResultMode): number {
  return mode === 'table' ? reportTablePageSize : reportChartPreviewSize;
}

const reportChartTypeLabels: Record<ReportChartType, string> = {
  'horizontal-bar': 'میله‌ای افقی',
  column: 'ستونی',
  pie: 'دایره‌ای',
};

const reportPieColors = [
  '#1d5fbd',
  '#14b8a6',
  '#f59e0b',
  '#8b5cf6',
  '#ef4444',
  '#0ea5e9',
  '#84cc16',
  '#ec4899',
] as const;

export function reportChartTypes(
  report: Pick<ReportDefinition, 'dimensions'>,
): readonly ReportChartType[] {
  return report.dimensions.length
    ? ['horizontal-bar', 'column', 'pie']
    : ['column', 'pie'];
}

const legalEntityLabels = {
  ALL: 'همه شرکت‌ها',
  NIYAYESH_SEIR_SAHAR: 'نیایش سیر سحر',
  JAHAN_BASTAN: 'جهان باستان',
  JAHAN_ACADEMIA: 'جهان آکادمیا',
  GHESATI_RO: 'قسطی رو',
} as const;

const legalEntityOptions: readonly ReportFilterOption[] = Object.entries(
  legalEntityLabels,
)
  .filter(([value]) => value !== 'ALL')
  .map(([value, label]) => ({ value, label }));

const currencyOptions: readonly ReportFilterOption[] = [
  { value: 'IRR', label: 'IRR' },
  { value: 'USD', label: 'USD' },
  { value: 'EUR', label: 'EUR' },
];

const salesStatusOptions: readonly ReportFilterOption[] = [
  { value: 'DRAFT', label: 'پیش‌نویس' },
  { value: 'PENDING_CONFIRMATION', label: 'در انتظار تأیید' },
  { value: 'CONFIRMED', label: 'تأییدشده' },
  { value: 'SENT_TO_RESERVATIONS', label: 'ارسال‌شده به رزرو' },
  { value: 'IN_PROGRESS', label: 'در حال انجام' },
  { value: 'COMPLETED', label: 'تکمیل‌شده' },
  { value: 'CANCELLED', label: 'لغوشده' },
];

const reportFilterApiKeys: Readonly<Record<string, string>> = {
  شعبه: 'branch',
  کارشناس: 'expert',
  وضعیت: 'status',
  سایت: 'site',
  'کانال فروش': 'salesChannel',
  'نوع خدمت': 'serviceType',
  مبدأ: 'origin',
  مقصد: 'destination',
  مسیر: 'route',
  ایرلاین: 'airline',
  Provider: 'provider',
  آژانس: 'agency',
  'نوع مشتری': 'customerType',
  'وضعیت صدور': 'issueStatus',
  'وضعیت Refund': 'reservationStatus',
  'منبع لید': 'leadSource',
};

export function reportFilterApiValues(
  values: Readonly<Record<string, string>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).flatMap(([label, value]) => {
      const key = isOutputFilterKey(label) ? label : reportFilterApiKeys[label];
      return key && value ? [[key, value]] : [];
    }),
  );
}

export function reportingLegalEntityLabel(value: string): string {
  return (
    legalEntityLabels[value as keyof typeof legalEntityLabels] ??
    'شرکت انتخاب‌شده'
  );
}

const allFilterLabels: Record<string, string> = {
  وضعیت: 'همه وضعیت‌ها',
  شعبه: 'همه شعبه‌ها',
  سایت: 'همه سایت‌ها',
  کارشناس: 'همه کارشناسان',
  'کانال فروش': 'همه کانال‌های فروش',
  'نوع خدمت': 'همه انواع خدمت',
  مبدأ: 'همه مبدأها',
  مقصد: 'همه مقصدها',
  مسیر: 'همه مسیرها',
  ایرلاین: 'همه ایرلاین‌ها',
  تأمین‌کننده: 'همه تأمین‌کنندگان',
  Provider: 'همه Providerها',
  'شماره قرارداد': 'همه قراردادها',
  'طرف حساب': 'همه طرف‌حساب‌ها',
  'وضعیت تسویه': 'همه وضعیت‌های تسویه',
  حساب: 'همه حساب‌ها',
  'روش پرداخت': 'همه روش‌های پرداخت',
  'جهت چک': 'همه جهت‌های چک',
  بانک: 'همه بانک‌ها',
  'وضعیت چک': 'همه وضعیت‌های چک',
  'نوع تراکنش': 'همه انواع تراکنش',
  'وضعیت صدور': 'همه وضعیت‌های صدور',
  عملیات: 'همه عملیات‌ها',
  'کد خطا': 'همه کدهای خطا',
  'علت لغو': 'همه علت‌های لغو',
  'وضعیت Refund': 'همه وضعیت‌های Refund',
  کمپین: 'همه کمپین‌ها',
  کانال: 'همه کانال‌ها',
  'دسته Ticket': 'همه دسته‌های Ticket',
  اولویت: 'همه اولویت‌ها',
  کارمند: 'همه کارکنان',
  واحد: 'همه واحدها',
  سمت: 'همه سمت‌ها',
  پرواز: 'همه پروازها',
  'وضعیت Manifest': 'همه وضعیت‌های Manifest',
  کاربر: 'همه کاربران',
  گزارش: 'همه گزارش‌ها',
  'نوع خروجی': 'همه انواع خروجی',
};

export function reportingAllFilterLabel(filter: string): string {
  return allFilterLabels[filter] ?? `همه ${filter}`;
}

interface ReportFilterOption {
  value: string;
  label: string;
}

function ReportSearchableSelect({
  allLabel,
  id,
  label,
  onValueChange,
  options,
  value,
}: {
  allLabel: string;
  id: string;
  label: string;
  onValueChange: (value: string) => void;
  options: readonly ReportFilterOption[];
  value: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((option) => option.value === value);
  const normalizedQuery = query.trim().toLocaleLowerCase('fa');
  const matchingOptions = options.filter((option) =>
    `${option.label} ${option.value}`
      .toLocaleLowerCase('fa')
      .includes(normalizedQuery),
  );

  const visibleOptions = matchingOptions;

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function closeOnOutside(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', closeOnOutside);
    return () => document.removeEventListener('mousedown', closeOnOutside);
  }, [open]);

  return (
    <FormField id={id} label={label}>
      <div className="relative" ref={rootRef}>
        <button
          aria-controls={`${id}-options`}
          aria-expanded={open}
          aria-haspopup="listbox"
          className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-input bg-surface px-3 text-sm outline-none transition hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring/30"
          id={id}
          onClick={() => {
            setOpen((current) => !current);
            setQuery('');
          }}
          type="button"
        >
          <span className="truncate">
            {selected?.label ??
              (value !== 'ALL'
                ? reportFilterDisplayLabel(value, label)
                : allLabel)}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
        </button>
        {open ? (
          <div className="absolute inset-x-0 top-[calc(100%+0.35rem)] z-[70] rounded-xl border border-border bg-popover p-2 shadow-xl">
            <div className="relative">
              <Search className="absolute end-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                aria-label={`جست‌وجو در ${label}`}
                className="h-9 pe-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder={`جست‌وجوی ${label}`}
                ref={searchRef}
                value={query}
              />
            </div>
            <div
              aria-label={`گزینه‌های ${label}`}
              className="mt-2 max-h-52 overflow-y-auto"
              id={`${id}-options`}
              role="listbox"
            >
              {[{ value: 'ALL', label: allLabel }, ...visibleOptions].map(
                (option) => (
                  <button
                    aria-selected={value === option.value}
                    className="flex min-h-9 w-full items-center justify-between rounded-lg px-3 py-2 text-start text-sm outline-none hover:bg-muted focus-visible:bg-muted"
                    key={option.value}
                    onClick={() => {
                      onValueChange(option.value);
                      setOpen(false);
                      setQuery('');
                    }}
                    role="option"
                    type="button"
                  >
                    <span className="truncate">{option.label}</span>
                    {value === option.value ? (
                      <Check
                        aria-hidden="true"
                        className="size-4 text-primary"
                      />
                    ) : null}
                  </button>
                ),
              )}
              {visibleOptions.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                  {normalizedQuery
                    ? 'گزینه‌ای پیدا نشد.'
                    : 'گزینه‌ای از منبع داده منتشر نشده است.'}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </FormField>
  );
}

export function reportingDateRangeError(
  fromDate: string,
  toDate: string,
): string {
  return fromDate && toDate && fromDate > toDate
    ? 'تاریخ شروع باید قبل از تاریخ پایان یا برابر با آن باشد.'
    : '';
}

export function ReportDateRangeFields({
  error,
  fromDate,
  onFromDateChange,
  onToDateChange,
  toDate,
}: {
  error: string;
  fromDate: string;
  onFromDateChange: (value: string) => void;
  onToDateChange: (value: string) => void;
  toDate: string;
}) {
  const [calendarSystem, setCalendarSystem] =
    useState<CalendarSystem>('persian');

  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="report-from-date" label="از تاریخ">
          <DatePicker
            aria-describedby={error ? 'report-date-range-error' : undefined}
            aria-invalid={Boolean(error)}
            calendarSystem={calendarSystem}
            id="report-from-date"
            gregorianEnglish
            onCalendarSystemChange={setCalendarSystem}
            onChange={onFromDateChange}
            placeholder="انتخاب تاریخ"
            value={fromDate}
          />
        </FormField>
        <FormField id="report-to-date" label="تا تاریخ">
          <DatePicker
            aria-describedby={error ? 'report-date-range-error' : undefined}
            aria-invalid={Boolean(error)}
            calendarSystem={calendarSystem}
            id="report-to-date"
            gregorianEnglish
            onCalendarSystemChange={setCalendarSystem}
            onChange={onToDateChange}
            placeholder="انتخاب تاریخ"
            value={toDate}
          />
        </FormField>
      </div>
      {error ? (
        <p
          className="text-xs font-medium text-destructive"
          id="report-date-range-error"
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface ReportingFilterSnapshotItem {
  active: boolean;
  label: string;
  value: string;
}

export function buildReportingFilterSnapshot({
  currency,
  filterValues,
  fromDate,
  legalEntity,
  report,
  toDate,
  columnFilters = [],
}: {
  columnFilters?: readonly ReportColumnFilter[];
  currency: string;
  filterValues: Readonly<Record<string, string>>;
  fromDate: string;
  legalEntity: string;
  report: ReportDefinition;
  toDate: string;
}): readonly ReportingFilterSnapshotItem[] {
  const dateValue =
    fromDate || toDate
      ? `${fromDate || 'ابتدای داده‌ها'} تا ${toDate || 'امروز'}`
      : 'همه تاریخ‌ها';
  const items: ReportingFilterSnapshotItem[] = [
    {
      active: Boolean(fromDate || toDate),
      label: 'بازه تاریخ',
      value: dateValue,
    },
    {
      active: legalEntity !== 'ALL',
      label: 'شرکت',
      value: reportingLegalEntityLabel(legalEntity),
    },
    {
      active: currency !== 'ALL',
      label: 'ارز',
      value: currency === 'ALL' ? 'همه ارزها (بدون جمع)' : currency,
    },
  ];

  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (
      !item.active &&
      item.label !== 'بازه تاریخ' &&
      !report.filters.includes(item.label)
    )
      items.splice(i, 1);
  }

  report.filters
    .filter((filter) => !['بازه تاریخ', 'شرکت', 'ارز'].includes(filter))
    .forEach((filter) => {
      const value = filterValues[filter]?.trim() || 'ALL';
      items.push({
        active: value !== 'ALL',
        label: filter,
        value: value === 'ALL' ? reportingAllFilterLabel(filter) : value,
      });
    });

  for (const filter of columnFilters) {
    const value = filterValues[filter.key];
    items.push({
      active: Boolean(value),
      label: filter.label,
      value: value
        ? reportFilterDisplayLabel(value, filter.label)
        : reportingAllFilterLabel(filter.label),
    });
  }
  if (filterValues.search)
    items.push({ active: true, label: 'جست‌وجو', value: filterValues.search });
  return items;
}

function initialReportingFilterValues(
  report: ReportDefinition,
  urlValues: Readonly<Record<string, string>>,
): Record<string, string> {
  const applicableUrlValues = Object.fromEntries(
    Object.entries(urlValues).filter(
      ([label]) => report.filters.includes(label) || isOutputFilterKey(label),
    ),
  );
  if (typeof window === 'undefined') return applicableUrlValues;

  try {
    const stored = window.sessionStorage.getItem(
      `reporting.filters.${report.code}`,
    );
    if (!stored) return applicableUrlValues;
    const parsed = JSON.parse(stored) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return applicableUrlValues;
    const safeValues = Object.fromEntries(
      Object.entries(parsed)
        .filter(
          ([key, value]) =>
            key.length <= 64 &&
            report.filters.includes(key) &&
            typeof value === 'string' &&
            value.length <= 160,
        )
        .slice(0, 12),
    ) as Record<string, string>;
    return { ...safeValues, ...applicableUrlValues };
  } catch {
    return applicableUrlValues;
  }
}

const workspaceViews: readonly {
  id: ReportingView;
  label: string;
  icon: LucideIcon;
}[] = [
  { id: 'catalog', label: 'کاتالوگ گزارش‌ها', icon: BarChart3 },
  { id: 'saved', label: 'گزارش‌های من', icon: Bookmark },
  { id: 'shared', label: 'اشتراک‌گذاری‌شده با من', icon: Users },
  { id: 'recent', label: 'اجراها', icon: History },
  { id: 'downloads', label: 'خروجی‌ها', icon: Download },
];

export function workspaceCountForView(
  view: ReportingView,
  counts: ReportingWorkspaceCounts | null,
): number | undefined {
  if (view === 'catalog') return reportCatalog.length;
  if (!counts) return undefined;
  if (view === 'saved') return counts.myReports;
  if (view === 'shared') return counts.sharedWithMe;
  if (view === 'recent') return counts.runs;
  return counts.exports;
}

type CreateReportExport = (
  reportCode: string,
  input: {
    format: ExportFormat;
    query: Record<string, unknown>;
  },
) => Promise<Record<string, unknown>>;

class ReportExportPending extends Error {}

export async function createAndDownloadReportExport({
  createExport = reportingApi.createExport,
  readStatus = reportingApi.exportStatus,
  wait = () => new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
  format,
  query,
  reportCode,
  startDownload = (url: string) => {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  },
}: {
  createExport?: CreateReportExport;
  readStatus?: typeof reportingApi.exportStatus;
  wait?: () => Promise<void>;
  format: ExportFormat;
  query: Record<string, unknown>;
  reportCode: string;
  startDownload?: (url: string) => void;
}): Promise<string> {
  const created = await createExport(reportCode, { format, query });
  const artifactId =
    typeof created.id === 'string' && created.id.trim() ? created.id : '';
  if (!artifactId) throw new Error('شناسه فایل خروجی از سرور دریافت نشد.');
  let state = created;
  for (
    let attempt = 0;
    attempt < 45 &&
    (state.status === 'QUEUED' || state.status === 'GENERATING');
    attempt++
  ) {
    await wait();
    state = await readStatus(artifactId);
  }
  if (state.status === 'QUEUED' || state.status === 'GENERATING')
    throw new ReportExportPending(
      'ساخت فایل ادامه دارد. وضعیت را در بخش دانلودها ببینید.',
    );
  if (state.status && state.status !== 'READY')
    throw new Error(
      typeof state.errorMessage === 'string'
        ? state.errorMessage
        : 'تولید خروجی ناموفق بود.',
    );
  startDownload(reportingApi.exportDownloadUrl(artifactId));
  return artifactId;
}

const reportCategoryIcons: Readonly<Record<string, LucideIcon>> = {
  'فروش و قراردادها': TrendingUp,
  'مالی و خزانه‌داری': WalletCards,
  'رزرواسیون و عملیات سفر': Plane,
  'مدیریت بلیت‌ها': Ticket,
  تنخواه: ShoppingBag,
  'امور مشتریان و SLA': Headset,
  'مشتریان B2B': Building2,
  مارکتینگ: Megaphone,
  'منابع انسانی': UserRound,
  'اسناد و انطباق': FileText,
  'گزارش‌های مدیریتی تجمیعی': Layers3,
};

export function ReportCategorySelectOption({ category }: { category: string }) {
  const CategoryIcon =
    category === 'all' ? Layers3 : (reportCategoryIcons[category] ?? FileText);
  return (
    <span className="flex w-full items-center gap-2 text-right" dir="rtl">
      <CategoryIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-foreground"
        strokeWidth={1.75}
      />
      <span className="min-w-0 flex-1 text-right">
        {category === 'all' ? 'همه دسته‌ها' : category}
      </span>
    </span>
  );
}

function ReportAvailabilitySelectOption({
  availability,
}: {
  availability: string;
}) {
  const Icon =
    availability === 'READY'
      ? Check
      : availability === 'PENDING_CONNECTION'
        ? Clock3
        : null;
  const label =
    availability === 'READY'
      ? 'قابل اجرای محدود'
      : availability === 'PENDING_CONNECTION'
        ? 'در انتظار منبع داده'
        : 'همه وضعیت‌های اتصال';
  return (
    <span className="flex w-full items-center gap-2 text-right" dir="rtl">
      {Icon ? (
        <Icon
          aria-hidden="true"
          className="size-4 shrink-0 text-foreground"
          strokeWidth={1.75}
        />
      ) : null}
      <span className="min-w-0 flex-1 text-right">{label}</span>
    </span>
  );
}

const reportCategoryColors: Readonly<Record<string, string>> = {
  'فروش و قراردادها':
    'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
  'مالی و خزانه‌داری':
    'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  'رزرواسیون و عملیات سفر':
    'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  'مدیریت بلیت‌ها':
    'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
  تنخواه:
    'bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300',
  'امور مشتریان و SLA':
    'bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300',
  'مشتریان B2B':
    'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
  مارکتینگ: 'bg-pink-50 text-pink-700 dark:bg-pink-950/40 dark:text-pink-300',
  'منابع انسانی':
    'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/40 dark:text-cyan-300',
  'اسناد و انطباق':
    'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  'گزارش‌های مدیریتی تجمیعی':
    'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
};

const catalogFavoriteFilterState = {
  catalogFavorite: true,
  fromDate: '',
  toDate: '',
  legalEntity: 'ALL',
  currency: 'ALL',
  filterValues: {},
} as const;

type CatalogFavoriteSavedRecord = ReportingSavedReportRecord & {
  isFavorite?: boolean;
  isSharedWithActor?: boolean;
};

export function catalogFavoriteIds(
  rows: readonly CatalogFavoriteSavedRecord[],
) {
  return Object.fromEntries(
    rows
      .filter(
        (row) =>
          row.isFavorite === true &&
          row.isSharedWithActor !== true &&
          row.filterState?.catalogFavorite === true &&
          reportCatalog.some((report) => report.code === row.reportCode),
      )
      .map((row) => [row.reportCode, row.id]),
  ) as Record<string, string>;
}

function catalogFavoriteErrorMessage(error: unknown) {
  if (error instanceof ReportingApiError && error.status >= 500)
    return 'ذخیره علاقه‌مندی‌ها در سرور در دسترس نیست؛ سرویس گزارش‌ها و پایگاه داده را بررسی کنید.';
  return error instanceof Error
    ? error.message
    : 'تغییر علاقه‌مندی ناموفق بود.';
}

function ReportCard({
  favoriteBusy,
  isFavorite,
  onToggleFavorite,
  onSelect,
  report,
  selected,
}: {
  favoriteBusy: boolean;
  isFavorite: boolean;
  onToggleFavorite: (report: ReportDefinition) => void;
  onSelect: (report: ReportDefinition) => void;
  report: ReportDefinition;
  selected: boolean;
}) {
  const connected = report.availability === 'READY';
  const CategoryIcon = reportCategoryIcons[report.category] ?? FileText;

  return (
    <Card
      className={
        selected
          ? 'flex h-full flex-col border-primary p-4 ring-1 ring-primary/25'
          : 'flex h-full flex-col p-4'
      }
    >
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              aria-label={report.category}
              className={`grid size-10 shrink-0 place-items-center rounded-xl ${reportCategoryColors[report.category] ?? 'bg-primary/10 text-primary'}`}
              title={report.category}
            >
              <CategoryIcon aria-hidden="true" className="size-5" />
            </span>
            <Badge className="font-medium">{report.category}</Badge>
            <Badge
              className={
                connected
                  ? 'bg-emerald-500/10 text-emerald-700'
                  : 'bg-amber-500/10 text-amber-700'
              }
              title={
                connected
                  ? 'اتصال فعلی فقط Scope مجاز کاربر و تفکیک ارز را پشتیبانی می‌کند.'
                  : 'Public Projection تأییدشده این گزارش هنوز منتشر نشده است.'
              }
            >
              {connected ? 'اتصال محدود قابل اجرا' : 'در انتظار منبع داده'}
            </Badge>
          </div>
          <button
            aria-label={`${isFavorite ? 'حذف از' : 'افزودن به'} گزارش‌های مورد علاقه من: ${report.title}`}
            aria-pressed={isFavorite}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition hover:bg-amber-50 hover:text-amber-600 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 dark:hover:bg-amber-950/30"
            disabled={favoriteBusy}
            onClick={() => onToggleFavorite(report)}
            title={
              isFavorite ? 'حذف از علاقه‌مندی‌ها' : 'افزودن به علاقه‌مندی‌ها'
            }
            type="button"
          >
            <Star
              aria-hidden="true"
              className={`size-5 ${isFavorite ? 'fill-amber-400 text-amber-500' : ''}`}
            />
          </button>
        </div>
        <h3 className="mt-2 text-sm font-bold">{report.title}</h3>
        <p className="mt-2 line-clamp-3 text-xs leading-5 text-muted-foreground">
          <span className="font-semibold text-foreground">خروجی: </span>
          {report.description}
        </p>
      </div>
      <Button
        aria-haspopup="dialog"
        className="mt-auto w-full"
        onClick={() => onSelect(report)}
        size="sm"
        type="button"
        variant="outline"
      >
        پیکربندی گزارش
      </Button>
    </Card>
  );
}

const reportSortLabels: Record<ReportSort['column'], string> = {
  amount: 'مبلغ فروش',
  branchId: 'شعبه',
  contractCount: 'تعداد قرارداد',
  currencyCode: 'ارز',
  ownerUserId: 'کارشناس',
  passengerCount: 'تعداد مسافر',
  ticketCount: 'تعداد بلیت',
  purchaseAmount: 'مبلغ خرید',
  grossProfit: 'سود ناخالص',
  refundAmount: 'مبلغ استرداد',
  settlementBalance: 'مانده تسویه',
  pendingReservationActions: 'اقدام رزرو در انتظار',
};

const descendingFirstColumns = new Set<ReportSort['column']>([
  'amount',
  'contractCount',
  'passengerCount',
  'ticketCount',
  'purchaseAmount',
  'grossProfit',
  'refundAmount',
  'settlementBalance',
  'pendingReservationActions',
]);

export function reportUsesPendingReservationActions(reportCode: string) {
  return reportCode === 'paid_not_issued';
}

export function nextReportSort(
  column: ReportSort['column'],
  current: ReportSort,
): ReportSort {
  return {
    column,
    direction:
      current.column === column
        ? current.direction === 'ASC'
          ? 'DESC'
          : 'ASC'
        : descendingFirstColumns.has(column)
          ? 'DESC'
          : 'ASC',
  };
}

function ResultSortHeader({
  column,
  label,
  onSortChange,
  sort,
}: {
  column: ReportSort['column'];
  label: string;
  onSortChange: (sort: ReportSort) => void;
  sort: ReportSort;
}) {
  const active = sort.column === column;
  const Icon = active
    ? sort.direction === 'ASC'
      ? ArrowUp
      : ArrowDown
    : ArrowUpDown;
  const ariaSort = active
    ? sort.direction === 'ASC'
      ? 'ascending'
      : 'descending'
    : 'none';

  return (
    <th aria-sort={ariaSort} className="p-1 text-center">
      <button
        aria-label={`مرتب‌سازی براساس ${label}${active ? `؛ ترتیب فعلی ${sort.direction === 'ASC' ? 'صعودی' : 'نزولی'}` : ''}`}
        className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 font-semibold transition hover:bg-primary/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        onClick={() => onSortChange(nextReportSort(column, sort))}
        type="button"
      >
        <span>{label}</span>
        <Icon
          aria-hidden="true"
          className={active ? 'size-4 text-primary' : 'size-4 opacity-55'}
        />
      </button>
    </th>
  );
}

export function reportingRunError(error: unknown): ReportRunError {
  if (
    error instanceof ReportingApiError &&
    (error.status === 401 || error.status === 403)
  ) {
    return { kind: 'denied', message: error.message };
  }
  return {
    kind: 'connection',
    message:
      error instanceof Error
        ? error.message
        : 'ارتباط گزارش‌ها با سرور برقرار نشد؛ دوباره تلاش کنید.',
  };
}

function formatReportTimestamp(value: string | null): string {
  if (!value) return 'نامشخص';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'نامشخص';
  return new Intl.DateTimeFormat('fa-IR', {
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
    timeZone: 'Asia/Tehran',
  }).format(date);
}

function reportAmountMagnitude(value: string): number {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.abs(amount) : 0;
}

export function ReportResultPanel({
  chartType,
  connected,
  error,
  mode,
  onChartTypeChange,
  onModeChange,
  onPageChange,
  onRetry,
  onSortChange,
  report,
  result,
  running,
  sort,
  started,
}: {
  chartType: ReportChartType;
  connected: boolean;
  error: ReportRunError | null;
  mode: ReportResultMode;
  onChartTypeChange: (chartType: ReportChartType) => void;
  onModeChange: (mode: ReportResultMode) => void;
  onPageChange: (page: number) => void;
  onRetry: () => void;
  onSortChange: (sort: ReportSort) => void;
  report: ReportDefinition;
  result: SalesByOrganizationReportResult | null;
  running: boolean;
  sort: ReportSort;
  started: boolean;
}) {
  const hasRows = Boolean(result?.rows.length);
  const [selectedMetric, setSelectedMetric] = useState<{
    reportCode: string;
    column: string;
  } | null>(null);
  const metricColumn = isReportChartMetric(result, sort.column)
    ? sort.column
    : selectedMetric?.reportCode === report.code
      ? selectedMetric.column
      : '';
  const chartMetric = useMemo(
    () => reportChartMetric(result, metricColumn, report.measures[0] ?? 'مبلغ'),
    [result, metricColumn, report.measures],
  );
  const chartGroups = useMemo(
    () => reportChartGroups(result, chartMetric),
    [result, chartMetric],
  );
  const [readinessAttempt, setReadinessAttempt] = useState(0);
  const readinessKey = report.code + ':' + readinessAttempt;
  const [readinessResponse, setReadinessResponse] = useState<{
    key: string;
    value: { reason: string; requirements: readonly string[] } | null;
    error: boolean;
  } | null>(null);
  const readiness =
    readinessResponse?.key === readinessKey ? readinessResponse.value : null;
  const readinessError =
    readinessResponse?.key === readinessKey && readinessResponse.error;
  useEffect(() => {
    let current = true;
    if (!connected)
      void reportingApi
        .readiness(report.code)
        .then((value) => {
          if (current)
            setReadinessResponse({
              key: readinessKey,
              value: value ?? { reason: report.description, requirements: [] },
              error: false,
            });
        })
        .catch(() => {
          if (current)
            setReadinessResponse({
              key: readinessKey,
              value: null,
              error: true,
            });
        });
    return () => {
      current = false;
    };
  }, [report.code, report.description, connected, readinessKey]);
  const incomplete = Boolean(
    result &&
    (!result.sourceDataAsOfUtc ||
      (result.dataLayout !== 'SOURCE_COLUMNS' && result.warnings.length)),
  );
  const chartRows = useMemo(
    () =>
      chartGroups.flatMap(({ row, values }) =>
        values.map((value) => ({
          ...row,
          grainId: row.grainId + ':' + value.currencyCode,
          amount: value.amount,
          currencyCode: value.currencyCode,
        })),
      ),
    [chartGroups],
  );
  const pieGroups = useMemo(() => {
    const rowsByCurrency = new Map<
      string,
      NonNullable<typeof result>['rows'][number][]
    >();
    for (const row of chartRows) {
      const rows = rowsByCurrency.get(row.currencyCode) ?? [];
      rows.push(row);
      rowsByCurrency.set(row.currencyCode, rows);
    }

    return Array.from(rowsByCurrency, ([currencyCode, rows]) => {
      const total = rows.reduce(
        (sum, row) => sum + reportAmountMagnitude(row.amount),
        0,
      );
      let cursor = 0;
      const segments = rows.map((row, index) => {
        const percentage = total
          ? (reportAmountMagnitude(row.amount) / total) * 100
          : 0;
        const start = cursor;
        cursor += percentage;
        return {
          color: reportPieColors[index % reportPieColors.length],
          end: cursor,
          percentage,
          row,
          start,
        };
      });

      return {
        currencyCode,
        gradient: total
          ? `conic-gradient(${segments
              .map(
                (segment) =>
                  `${segment.color} ${segment.start}% ${segment.end}%`,
              )
              .join(', ')})`
          : 'var(--muted)',
        segments,
      };
    });
  }, [chartRows]);
  const availableChartTypes = reportChartTypes(report);
  const detailColumns = useMemo(() => {
    const rows = result?.rows ?? [];
    return {
      passengerCount: rows.some(
        (row) => typeof row.passengerCount === 'number',
      ),
      ticketCount: rows.some((row) => typeof row.ticketCount === 'number'),
      purchaseAmount: rows.some(
        (row) => typeof row.purchaseAmount === 'string',
      ),
      grossProfit: rows.some((row) => typeof row.grossProfit === 'string'),
      refundAmount: rows.some((row) => typeof row.refundAmount === 'string'),
      settlementBalance: rows.some(
        (row) => typeof row.settlementBalance === 'string',
      ),
      pendingReservationActions: rows.some(
        (row) =>
          reportUsesPendingReservationActions(report.code) &&
          typeof row.pendingReservationActions === 'number',
      ),
    };
  }, [report.code, result]);

  return (
    <Card
      aria-busy={running}
      aria-live="polite"
      className="h-full min-h-[32rem] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-primary">نمای نتیجه</p>
          <h2 className="mt-1 font-black">{report.title}</h2>
          {result ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {result.total.toLocaleString('fa-IR')} نتیجه · آخرین دریافت{' '}
              {formatReportTimestamp(result.generatedAtUtc)}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2" aria-label="نوع نمایش گزارش">
          {(['table', 'chart'] as const).map((nextMode) => {
            const Icon = nextMode === 'table' ? Table2 : BarChart3;
            const active = mode === nextMode;
            return (
              <Button
                aria-pressed={active}
                className={active ? darkSurfaceContentClass : undefined}
                disabled={!hasRows || running}
                key={nextMode}
                onClick={() => onModeChange(nextMode)}
                size="sm"
                type="button"
                variant={active ? 'primary' : 'outline'}
              >
                <Icon className="size-4" />
                {nextMode === 'table' ? 'جدول' : 'نمودار'}
              </Button>
            );
          })}
        </div>
      </div>

      {!connected ? (
        <ReportPrerequisites
          readiness={readiness}
          error={readinessError}
          onRetry={() => setReadinessAttempt((value) => value + 1)}
        />
      ) : running ? (
        <div className="mt-5 space-y-4" role="status">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Clock3 className="size-4 animate-pulse text-primary" />
            در حال دریافت نتیجه از نمای تأییدشده…
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton className="h-24" key={index} />
            ))}
          </div>
          <Skeleton className="h-72" />
        </div>
      ) : error ? (
        <div className="mt-5">
          <ErrorState
            action={
              <Button onClick={onRetry} type="button">
                تلاش دوباره
              </Button>
            }
            description={error.message}
            title={
              error.kind === 'denied'
                ? 'دسترسی به این گزارش مجاز نیست'
                : error.kind === 'validation'
                  ? 'بازه تاریخ معتبر نیست'
                  : 'خطا در اتصال به سرور گزارش‌ها'
            }
          />
        </div>
      ) : !started ? (
        <div className="mt-5">
          <EmptyState
            description="فیلترهای موردنظر را تنظیم کنید و دکمه «نمایش نتیجه» را بزنید."
            title="گزارش هنوز اجرا نشده است"
          />
        </div>
      ) : result && !hasRows ? (
        <div className="mt-5">
          <EmptyState
            action={
              <Button onClick={onRetry} type="button" variant="outline">
                اجرای دوباره
              </Button>
            }
            description={[
              'در محدوده دسترسی و فیلترهای انتخاب‌شده رکوردی وجود ندارد.',
              ...result.warnings,
            ].join(' ')}
            title="نتیجه‌ای پیدا نشد"
          />
        </div>
      ) : result && hasRows ? (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge
              className={
                incomplete
                  ? 'bg-amber-500/10 text-amber-800'
                  : 'bg-emerald-500/10 text-emerald-700'
              }
            >
              {incomplete ? 'داده ناقص' : 'دریافت موفق'}
            </Badge>
            <span className="text-xs text-muted-foreground">
              تازگی منبع: {formatReportTimestamp(result.sourceDataAsOfUtc)}
            </span>
          </div>
          {incomplete || result.warnings.length ? (
            <div className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-6 text-amber-900">
              <AlertTriangle className="mt-1 size-4 shrink-0" />
              <p>
                {result.warnings.length
                  ? result.warnings.join('؛ ')
                  : 'زمان آخرین تغییر منبع در پاسخ موجود نیست؛ نتیجه با همین محدودیت نمایش داده می‌شود.'}
              </p>
            </div>
          ) : null}
          {mode === 'chart' ? (
            <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-muted/20 p-3">
              <FormField id="report-result-chart-type" label="نوع نمودار">
                <Select
                  disabled={running || !hasRows}
                  onValueChange={(value) =>
                    onChartTypeChange(value as ReportChartType)
                  }
                  value={chartType}
                >
                  <SelectTrigger
                    className="min-w-44"
                    id="report-result-chart-type"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableChartTypes.map((value) => (
                      <SelectItem key={value} value={value}>
                        {reportChartTypeLabels[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="report-result-sort" label="مرتب‌سازی براساس">
                <Select
                  disabled={running}
                  onValueChange={(value) => {
                    setSelectedMetric({
                      reportCode: report.code,
                      column: isReportChartMetric(result, value)
                        ? value
                        : chartMetric.key,
                    });
                    onSortChange({
                      column: value as ReportSort['column'],
                      direction: sort.direction,
                    });
                  }}
                  value={sort.column}
                >
                  <SelectTrigger className="min-w-48" id="report-result-sort">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(result.dataLayout === 'SOURCE_COLUMNS'
                      ? (result.columns ?? []).map(
                          (column): [string, string] => [
                            column.key,
                            column.label,
                          ],
                        )
                      : Object.entries(reportSortLabels)
                    )
                      .filter(
                        ([value]) =>
                          result.dataLayout === 'SOURCE_COLUMNS' ||
                          !result.columns ||
                          result.columns.some(
                            (column) =>
                              column.key ===
                              ({
                                amount: 'salesAmount',
                                branchId: 'primaryDimension',
                                ownerUserId: 'secondaryDimension',
                                contractCount: 'orderCount',
                              }[value] ?? value),
                          ),
                      )
                      .map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </FormField>
              <Button
                aria-label="تغییر جهت مرتب‌سازی"
                onClick={() =>
                  onSortChange({
                    ...sort,
                    direction: sort.direction === 'ASC' ? 'DESC' : 'ASC',
                  })
                }
                size="sm"
                type="button"
                variant="outline"
              >
                {sort.direction === 'ASC' ? 'صعودی' : 'نزولی'}
              </Button>
            </div>
          ) : null}

          {mode === 'table' && result.dataLayout === 'SOURCE_COLUMNS' ? (
            <div className="overflow-x-auto rounded-2xl border">
              <table className="w-full min-w-[42rem] text-center text-sm">
                <thead className="bg-muted/60 text-muted-foreground">
                  <tr>
                    {result.columns?.map((column) => (
                      <ResultSortHeader
                        key={column.key}
                        column={column.key}
                        label={column.label}
                        onSortChange={onSortChange}
                        sort={sort}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody className={resultTableStyles.dataCells}>
                  {result.rows.map((row) => (
                    <tr className="border-t" key={row.grainId}>
                      {result.columns?.map((column) => (
                        <td className="p-3 text-center" key={column.key}>
                          {isReportMoneyColumn(column)
                            ? formatReportMoney(
                                row.sourceValues?.[column.key] ?? '—',
                              )
                            : (row.sourceValues?.[column.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : mode === 'table' ? (
            <div className="overflow-x-auto rounded-2xl border">
              <table className="w-full min-w-[42rem] text-center text-sm">
                <thead className="bg-muted/60 text-muted-foreground">
                  <tr>
                    <ResultSortHeader
                      column="branchId"
                      label={
                        result?.columns?.find(
                          (column) => column.key === 'primaryDimension',
                        )?.label ??
                        report.dimensions[0] ??
                        'بُعد اصلی'
                      }
                      onSortChange={onSortChange}
                      sort={sort}
                    />
                    <ResultSortHeader
                      column="ownerUserId"
                      label={
                        result?.columns?.find(
                          (column) => column.key === 'secondaryDimension',
                        )?.label ??
                        report.dimensions[1] ??
                        'بُعد تکمیلی'
                      }
                      onSortChange={onSortChange}
                      sort={sort}
                    />
                    <ResultSortHeader
                      column="currencyCode"
                      label="ارز"
                      onSortChange={onSortChange}
                      sort={sort}
                    />
                    <ResultSortHeader
                      column="contractCount"
                      label={
                        result.columns?.find(
                          (column) => column.key === 'orderCount',
                        )?.label ?? 'تعداد'
                      }
                      onSortChange={onSortChange}
                      sort={sort}
                    />
                    <ResultSortHeader
                      column="amount"
                      label={
                        result.columns?.find(
                          (column) => column.key === 'salesAmount',
                        )?.label ??
                        report.measures[0] ??
                        'مبلغ'
                      }
                      onSortChange={onSortChange}
                      sort={sort}
                    />
                    {detailColumns.passengerCount ? (
                      <ResultSortHeader
                        column="passengerCount"
                        label="تعداد مسافر"
                        onSortChange={onSortChange}
                        sort={sort}
                      />
                    ) : null}
                    {detailColumns.ticketCount ? (
                      <ResultSortHeader
                        column="ticketCount"
                        label="تعداد بلیت"
                        onSortChange={onSortChange}
                        sort={sort}
                      />
                    ) : null}
                    {detailColumns.purchaseAmount ? (
                      <ResultSortHeader
                        column="purchaseAmount"
                        label="مبلغ خرید"
                        onSortChange={onSortChange}
                        sort={sort}
                      />
                    ) : null}
                    {detailColumns.grossProfit ? (
                      <ResultSortHeader
                        column="grossProfit"
                        label="سود ناخالص"
                        onSortChange={onSortChange}
                        sort={sort}
                      />
                    ) : null}
                    {detailColumns.refundAmount ? (
                      <ResultSortHeader
                        column="refundAmount"
                        label="مبلغ استرداد"
                        onSortChange={onSortChange}
                        sort={sort}
                      />
                    ) : null}
                    {detailColumns.settlementBalance ? (
                      <ResultSortHeader
                        column="settlementBalance"
                        label="مانده تسویه"
                        onSortChange={onSortChange}
                        sort={sort}
                      />
                    ) : null}
                    {detailColumns.pendingReservationActions ? (
                      <ResultSortHeader
                        column="pendingReservationActions"
                        label="اقدام رزرو در انتظار"
                        onSortChange={onSortChange}
                        sort={sort}
                      />
                    ) : null}
                  </tr>
                </thead>
                <tbody className={resultTableStyles.dataCells}>
                  {result.rows.map((row) => (
                    <tr className="border-t" key={row.grainId}>
                      <td
                        className="p-3 text-center font-mono text-xs"
                        dir="ltr"
                      >
                        {row.branchId}
                      </td>
                      <td
                        className="p-3 text-center font-mono text-xs"
                        dir="ltr"
                      >
                        {row.ownerUserId}
                      </td>
                      <td className="p-3 text-center" dir="ltr">
                        {currencySymbol(row.currencyCode ?? '')}
                      </td>
                      <td className="p-3 text-center" dir="ltr">
                        {row.contractCount.toLocaleString('fa-IR')}
                      </td>
                      <td className="p-3 text-center font-semibold" dir="ltr">
                        {formatReportMoney(row.amount)}
                      </td>
                      {detailColumns.passengerCount ? (
                        <td className="p-3 text-center" dir="ltr">
                          {row.passengerCount?.toLocaleString('fa-IR') ?? '—'}
                        </td>
                      ) : null}
                      {detailColumns.ticketCount ? (
                        <td className="p-3 text-center" dir="ltr">
                          {row.ticketCount?.toLocaleString('fa-IR') ?? '—'}
                        </td>
                      ) : null}
                      {detailColumns.purchaseAmount ? (
                        <td className="p-3 text-center font-semibold" dir="ltr">
                          {formatReportMoney(row.purchaseAmount ?? '—')}
                        </td>
                      ) : null}
                      {detailColumns.grossProfit ? (
                        <td className="p-3 text-center font-semibold" dir="ltr">
                          {formatReportMoney(row.grossProfit ?? '—')}
                        </td>
                      ) : null}
                      {detailColumns.refundAmount ? (
                        <td className="p-3 text-center font-semibold" dir="ltr">
                          {formatReportMoney(row.refundAmount ?? '—')}
                        </td>
                      ) : null}
                      {detailColumns.settlementBalance ? (
                        <td className="p-3 text-center font-semibold" dir="ltr">
                          {formatReportMoney(row.settlementBalance ?? '—')}
                        </td>
                      ) : null}
                      {detailColumns.pendingReservationActions ? (
                        <td className="p-3 text-center">
                          {typeof row.pendingReservationActions === 'number' ? (
                            <Badge
                              className={
                                row.pendingReservationActions > 0
                                  ? 'bg-amber-500/15 text-amber-900'
                                  : 'bg-muted text-muted-foreground'
                              }
                            >
                              {row.pendingReservationActions > 0
                                ? `${row.pendingReservationActions.toLocaleString('fa-IR')} مورد`
                                : 'ندارد'}
                            </Badge>
                          ) : (
                            '—'
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : chartType === 'horizontal-bar' ? (
            <ReportHorizontalBars
              groups={chartGroups}
              metric={chartMetric}
              dimensions={report.dimensions.slice(0, 2).join(' و ')}
            />
          ) : chartType === 'column' ? (
            <ReportHorizontalBars
              layout="column"
              groups={chartGroups}
              metric={chartMetric}
              dimensions={report.dimensions.slice(0, 2).join(' و ')}
            />
          ) : (
            <div
              aria-label={`نمودار دایره‌ای ${chartMetric.label} به تفکیک ${report.dimensions.slice(0, 2).join(' و ')}`}
              className="space-y-4 rounded-2xl border p-4"
              role="img"
            >
              <div>
                <h3 className="text-sm font-bold">
                  سهم {chartMetric.label} به تفکیک{' '}
                  {report.dimensions.slice(0, 2).join(' و ')}
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  {chartMetric.money
                    ? 'سهم هر بخش در هر ارز به‌صورت مستقل محاسبه شده است.'
                    : 'سهم هر بخش براساس معیار انتخاب‌شده محاسبه شده است.'}
                </p>
              </div>
              <div
                aria-label="داده‌های نمودار دایره‌ای؛ برای مشاهده موارد بیشتر اسکرول کنید"
                className="max-h-[32rem] overflow-auto overscroll-contain pe-2"
                tabIndex={0}
              >
                <div className="grid gap-5 lg:grid-cols-2">
                  {pieGroups.map((group) => (
                    <div
                      className="rounded-xl bg-muted/25 p-4"
                      key={group.currencyCode}
                    >
                      <div className="flex flex-col items-center text-center">
                        <div
                          aria-hidden="true"
                          className="size-44 rounded-full border-8 border-background shadow-sm"
                          style={{ background: group.gradient }}
                        />
                        <span
                          className="mt-2 block text-xs font-bold"
                          dir="ltr"
                        >
                          {chartMetric.money
                            ? currencySymbol(group.currencyCode ?? '')
                            : chartMetric.label}
                        </span>
                      </div>
                      <div className="mt-4 border-t border-border pt-4">
                        <p className="mb-2 text-xs font-semibold text-muted-foreground">
                          راهنمای رنگ‌های نمودار
                        </p>
                        <ul
                          aria-label={`راهنمای رنگ‌های نمودار ${group.currencyCode}`}
                          className="space-y-2 text-xs"
                        >
                          {group.segments.map((segment) => (
                            <li
                              className="flex items-center justify-between gap-3"
                              key={segment.row.grainId}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <span
                                  aria-hidden="true"
                                  className="size-3 shrink-0 rounded-sm"
                                  style={{ backgroundColor: segment.color }}
                                />
                                <span className="truncate">
                                  {segment.row.branchId} ·{' '}
                                  {segment.row.ownerUserId}
                                </span>
                              </span>
                              <span
                                className="shrink-0 font-semibold"
                                dir="ltr"
                              >
                                {segment.percentage.toLocaleString('fa-IR', {
                                  maximumFractionDigits: 1,
                                })}
                                ٪
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {mode === 'table' ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/35 px-3 py-2 text-xs">
              <span>
                صفحه {result.page.toLocaleString('fa-IR')} ·{' '}
                {result.total.toLocaleString('fa-IR')} نتیجه · ۵ رکورد در هر
                صفحه · سقف پیش‌نمایش{' '}
                {result.previewLimit.toLocaleString('fa-IR')}
              </span>
              <div className="flex gap-2">
                <Button
                  disabled={running || result.page <= 1}
                  onClick={() => onPageChange(result.page - 1)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  قبلی
                </Button>
                <Button
                  disabled={
                    running || result.page * result.pageSize >= result.total
                  }
                  onClick={() => onPageChange(result.page + 1)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  بعدی
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-muted/35 px-3 py-2 text-xs text-muted-foreground">
              نمودار قابل اسکرول است و تا{' '}
              {result.previewLimit.toLocaleString('fa-IR')} رکورد از محدودهٔ
              مجاز را نمایش می‌دهد.
            </div>
          )}
        </div>
      ) : (
        <div className="mt-5">
          <EmptyState
            description="برای دریافت داده‌های محدوده مجاز، دکمه «نمایش نتیجه» را دوباره انتخاب کنید."
            icon={WifiOff}
            title="نتیجه‌ای دریافت نشده است"
          />
        </div>
      )}
    </Card>
  );
}

export function ReportingWorkspace({
  configurationOnly = false,
  initialFilterState,
  onConfigurationOpenChange,
  view: requestedView = 'catalog',
  savedFilter = 'all',
}: {
  configurationOnly?: boolean;
  initialFilterState?: ReportingFilterUrlState;
  onConfigurationOpenChange?(open: boolean): void;
  view?: ReportingView;
  savedFilter?: SavedReportFilter;
}) {
  const screenAllowed = useScreenAccess();
  const visibleWorkspaceViews = workspaceViews.filter(({ id }) =>
    screenAllowed(`reports.view.${id}`),
  );
  const reportTabs = useVisibleTab<HTMLElement>();
  const view = visibleWorkspaceViews.some(({ id }) => id === requestedView)
    ? requestedView
    : (visibleWorkspaceViews[0]?.id ?? 'catalog');
  const initialReport =
    reportCatalog.find(
      (report) => report.code === initialFilterState?.reportCode,
    ) ?? reportCatalog[0]!;
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ReportDefinition>(initialReport);
  const [category, setCategory] = useState('all');
  const [availability, setAvailability] = useState<ReportAvailability | 'all'>(
    'all',
  );
  const [configurationOpen, setConfigurationOpen] = useState(
    Boolean(initialFilterState?.reportCode),
  );
  const [persistFilterState, setPersistFilterState] = useState(
    !configurationOnly && Boolean(initialFilterState?.reportCode),
  );
  const [exportState, setExportState] = useState<
    'idle' | 'generating' | 'queued' | 'ready' | 'error'
  >('idle');
  const [exportFeedback, setExportFeedback] = useState('');
  const [resultPreviewVisible, setResultPreviewVisible] = useState(false);
  const [resultMode, setResultMode] = useState<ReportResultMode>('table');
  const [resultChartType, setResultChartType] =
    useState<ReportChartType>('horizontal-bar');
  const [resultSort, setResultSort] = useState<ReportSort>(defaultReportSort);
  const [fromDate, setFromDate] = useState(initialFilterState?.fromDate ?? '');
  const [toDate, setToDate] = useState(initialFilterState?.toDate ?? '');
  const [currency, setCurrency] = useState(
    initialFilterState?.currency ?? 'ALL',
  );
  const [legalEntity, setLegalEntity] = useState(
    initialFilterState?.legalEntity ?? 'ALL',
  );
  const [reportFilterValues, setReportFilterValues] = useState<
    Record<string, string>
  >(() =>
    initialReportingFilterValues(
      initialReport,
      initialFilterState?.filterValues ?? {},
    ),
  );
  const [result, setResult] = useState<SalesByOrganizationReportResult | null>(
    null,
  );
  const [availableFilterOptions, setAvailableFilterOptions] = useState<{
    code: string;
    value: SalesByOrganizationReportResult['filterOptions'];
  } | null>(null);
  const [runError, setRunError] = useState<ReportRunError | null>(null);
  const [running, setRunning] = useState(false);
  const [runHistoryRevision, setRunHistoryRevision] = useState(0);
  const [saveFeedback, setSaveFeedback] = useState('');
  const [workspaceCounts, setWorkspaceCounts] =
    useState<ReportingWorkspaceCounts | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<Record<string, string>>({});
  const [favoritesLoading, setFavoritesLoading] = useState(true);
  const [favoriteBusyCode, setFavoriteBusyCode] = useState<string | null>(null);
  const [favoriteFeedback, setFavoriteFeedback] = useState('');
  const loadCatalogFavorites = useCallback(async () => {
    setFavoritesLoading(true);
    try {
      const rows =
        await reportingApi.listWorkspace<CatalogFavoriteSavedRecord>('saved');
      setFavoriteIds(catalogFavoriteIds(rows));
      setFavoriteFeedback('');
    } catch (error) {
      setFavoriteFeedback(catalogFavoriteErrorMessage(error));
    } finally {
      setFavoritesLoading(false);
    }
  }, []);
  const refreshWorkspaceCounts = useCallback(async () => {
    try {
      setWorkspaceCounts(await reportingApi.workspaceCounts());
    } catch {
      setWorkspaceCounts(null);
    }
  }, []);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      void refreshWorkspaceCounts();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [refreshWorkspaceCounts]);
  useEffect(() => {
    if (view !== 'catalog') return;
    const frame = window.requestAnimationFrame(() => {
      void loadCatalogFavorites();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loadCatalogFavorites, view]);
  const visible = useMemo(() => {
    const filtered = filterReportCatalog({
      availability,
      category,
      query,
    });
    return reportPriorityGroups.flatMap((group) =>
      group.reportCodes
        .map((code) => filtered.find((report) => report.code === code))
        .filter((report): report is ReportDefinition => report !== undefined),
    );
  }, [availability, category, query]);
  const categories = [
    ...new Set(reportCatalog.map((report) => report.category)),
  ];
  const favoriteReports = visible.filter((report) => favoriteIds[report.code]);
  const otherReports = visible.filter((report) => !favoriteIds[report.code]);
  const toggleCatalogFavorite = async (report: ReportDefinition) => {
    if (favoriteBusyCode) return;
    setFavoriteBusyCode(report.code);
    setFavoriteFeedback('');
    try {
      const existingId = favoriteIds[report.code];
      if (existingId) {
        await reportingApi.deleteSaved(existingId);
        setFavoriteIds((current) => {
          const next = { ...current };
          delete next[report.code];
          return next;
        });
        setFavoriteFeedback('گزارش از علاقه‌مندی‌ها حذف شد.');
      } else {
        const saved = await reportingApi.saveReport({
          reportCode: report.code,
          name: report.title,
          sharingScope: 'PERSONAL',
          isFavorite: true,
          filterState: { ...catalogFavoriteFilterState },
        });
        setFavoriteIds((current) => ({ ...current, [report.code]: saved.id }));
        setFavoriteFeedback('گزارش به علاقه‌مندی‌ها اضافه شد.');
      }
      await refreshWorkspaceCounts();
    } catch (error) {
      setFavoriteFeedback(catalogFavoriteErrorMessage(error));
    } finally {
      setFavoriteBusyCode(null);
    }
  };
  const connectedReportSelected = selected.availability === 'READY';
  const supportedConnectedFilterLabels = new Set(['شعبه', 'کارشناس', 'وضعیت']);
  const unsupportedConnectedFilters =
    selected.code === 'sales_by_organization' &&
    (legalEntity !== 'ALL' ||
      Object.entries(reportFilterValues).some(
        ([label, value]) =>
          value &&
          !isOutputFilterKey(label) &&
          !supportedConnectedFilterLabels.has(label),
      ));
  const producerFilterOptions =
    availableFilterOptions?.code === selected.code
      ? availableFilterOptions.value
      : result?.filterOptions;
  const outputFilters = useMemo(
    () =>
      (
        result?.filterOptions.columnFilters ??
        producerFilterOptions?.columnFilters ??
        []
      ).flatMap((filter) => {
        if (!selected.filters.includes(filter.label)) return [filter];
        return reportFilterValues[filter.key]
          ? [{ ...filter, label: 'ستون ' + filter.label }]
          : [];
      }),
    [result, producerFilterOptions, selected.filters, reportFilterValues],
  );
  const filterSnapshot = useMemo(
    () =>
      buildReportingFilterSnapshot({
        currency,
        filterValues: reportFilterValues,
        fromDate,
        legalEntity,
        report: selected,
        toDate,
        columnFilters: outputFilters,
      }),
    [
      currency,
      fromDate,
      legalEntity,
      reportFilterValues,
      selected,
      toDate,
      outputFilters,
    ],
  );
  const reportExportQuery = useMemo(
    () => ({
      filters: {
        ...reportDateRangeUtc(fromDate, toDate),
        ...(currency !== 'ALL' ? { currencyCode: currency } : {}),
        ...reportFilterApiValues(reportFilterValues),
      },
      ...(legalEntity !== 'ALL' ? { legalEntityId: legalEntity } : {}),
      page: 1,
      pageSize: 100,
      sort: {
        column: reportSortApiColumn(resultSort.column),
        direction: resultSort.direction,
      },
      timezone: 'Asia/Tehran',
    }),
    [currency, fromDate, legalEntity, reportFilterValues, resultSort, toDate],
  );
  const activeFilterCount = filterSnapshot.filter((item) => item.active).length;
  const dateRangeError = reportingDateRangeError(fromDate, toDate);

  function optionsForReportFilter(
    filter: string,
  ): readonly ReportFilterOption[] {
    if (filter === 'شعبه')
      return (producerFilterOptions?.branchIds ?? []).map((value) => ({
        value,
        label: producerFilterOptions?.labels?.[value] ?? value,
      }));
    if (filter === 'کارشناس')
      return (producerFilterOptions?.ownerUserIds ?? []).map((value) => ({
        value,
        label: producerFilterOptions?.labels?.[value] ?? value,
      }));
    if (filter === 'وضعیت') {
      const allowed = new Set(producerFilterOptions?.statuses ?? []);
      return producerFilterOptions
        ? [...allowed].map(
            (value) =>
              salesStatusOptions.find((option) => option.value === value) ?? {
                value,
                label: reportFilterDisplayLabel(value),
              },
          )
        : salesStatusOptions;
    }
    return [];
  }

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        `reporting.filters.${selected.code}`,
        JSON.stringify(
          Object.fromEntries(
            Object.entries(reportFilterValues).filter(
              ([key]) => !isOutputFilterKey(key),
            ),
          ),
        ),
      );
    } catch {
      // URL state still preserves non-identifying filter values.
    }
  }, [reportFilterValues, selected.code]);

  useEffect(() => {
    if (!configurationOpen || !connectedReportSelected) return;
    let current = true;
    void reportingApi
      .salesByOrganization({ reportCode: selected.code, pageSize: 1 })
      .then((preview) => {
        if (current)
          setAvailableFilterOptions({
            code: selected.code,
            value: preview.filterOptions,
          });
      })
      .catch(() => {
        // The explicit Run action presents authentication or connection errors.
      });
    return () => {
      current = false;
    };
  }, [configurationOpen, connectedReportSelected, selected.code]);

  useEffect(() => {
    if (
      configurationOnly ||
      !persistFilterState ||
      typeof window === 'undefined'
    )
      return;
    const nextHref = reportingFilterStateHref(window.location.href, {
      currency,
      filterValues: reportFilterValues,
      fromDate,
      legalEntity,
      reportCode: selected.code,
      toDate,
    });
    const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextHref !== currentHref)
      window.history.replaceState(window.history.state, '', nextHref);
  }, [
    configurationOnly,
    currency,
    fromDate,
    legalEntity,
    persistFilterState,
    reportFilterValues,
    selected.code,
    toDate,
  ]);

  function resetCatalogFilters() {
    setQuery('');
    setCategory('all');
    setAvailability('all');
  }

  function selectCatalogReport(nextReport: ReportDefinition) {
    setSelected(nextReport);
    setAvailableFilterOptions(null);
    setPersistFilterState(true);
    setResult(null);
    setRunError(null);
    setResultPreviewVisible(false);
    setResultMode('table');
    setResultChartType('horizontal-bar');
    setResultSort(defaultReportSort);
    setFromDate('');
    setToDate('');
    setCurrency('ALL');
    setLegalEntity('ALL');
    setReportFilterValues({});
    setConfigurationOpen(true);
  }

  function clearAllReportFilters() {
    setFromDate('');
    setToDate('');
    setCurrency('ALL');
    setLegalEntity('ALL');
    setReportFilterValues({});
    setResult(null);
    setResultPreviewVisible(false);
    setRunError(null);
  }

  function clearReportFilter(label: string) {
    if (label === 'بازه تاریخ') {
      setFromDate('');
      setToDate('');
    } else if (label === 'شرکت') {
      setLegalEntity('ALL');
    } else if (label === 'ارز') {
      setCurrency('ALL');
    } else {
      setReportFilterValues((current) => {
        const next = { ...current };
        delete next[
          outputFilters.find((filter) => filter.label === label)?.key ??
            (label === 'جست‌وجو' ? 'search' : label)
        ];
        return next;
      });
    }
    setResult(null);
    setResultPreviewVisible(false);
    setRunError(null);
  }

  const requestGeneration = useRef(0);
  useReportLiveRefresh(
    configurationOpen && resultPreviewVisible && connectedReportSelected,
    JSON.stringify([selected.code, reportExportQuery, resultMode]),
    (changed) => {
      if (changed || !running)
        void runReport(changed ? 1 : (result?.page ?? 1));
    },
    300,
  );

  async function runReport(
    page = 1,
    sort = resultSort,
    recordAction = false,
    mode = resultMode,
  ) {
    if (dateRangeError) {
      setRunError({ kind: 'validation', message: dateRangeError });
      return;
    }
    if (!connectedReportSelected) return;
    if (unsupportedConnectedFilters) {
      setRunError({
        kind: 'validation',
        message:
          'یکی از فیلترهای انتخاب‌شده هنوز در Public Projection این گزارش پشتیبانی نمی‌شود.',
      });
      return;
    }
    const generation = ++requestGeneration.current;
    setRunning(true);
    setRunError(null);
    setResult(null);
    setResultSort(sort);
    try {
      const preview = await reportingApi.salesByOrganization({
        reportCode: selected.code,
        recordAction,
        ...(currency === 'ALL' ? {} : { currencyCode: currency }),
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
        legalEntity,
        ...(selected.code === 'sales_by_organization' &&
        reportFilterValues['شعبه']
          ? { branchId: reportFilterValues['شعبه'] }
          : {}),
        ...(selected.code === 'sales_by_organization' &&
        reportFilterValues['کارشناس']
          ? { ownerUserId: reportFilterValues['کارشناس'] }
          : {}),
        ...(selected.code === 'sales_by_organization' &&
        reportFilterValues['وضعیت']
          ? { status: reportFilterValues['وضعیت'] }
          : {}),
        filterValues: reportFilterApiValues(reportFilterValues),
        page,
        pageSize: reportResultPageSize(mode),
        sort,
      });
      if (generation !== requestGeneration.current) return;
      setResult(preview);
    } catch (error) {
      if (generation === requestGeneration.current)
        setRunError(reportingRunError(error));
    } finally {
      if (generation === requestGeneration.current) setRunning(false);
      if (recordAction) {
        setRunHistoryRevision((current) => current + 1);
        void refreshWorkspaceCounts();
      }
    }
  }

  function changeResultMode(mode: ReportResultMode) {
    setResultMode(mode);
    if (resultPreviewVisible && connectedReportSelected) {
      void runReport(1, resultSort, false, mode);
    }
  }

  async function downloadReportExport() {
    if (dateRangeError) {
      setExportState('error');
      setExportFeedback(dateRangeError);
      return;
    }
    if (unsupportedConnectedFilters) {
      setExportState('error');
      setExportFeedback(
        'یکی از فیلترهای انتخاب‌شده هنوز برای خروجی این گزارش پشتیبانی نمی‌شود.',
      );
      return;
    }

    setExportState('generating');
    setExportFeedback('فایل در حال تولید است…');
    try {
      await createAndDownloadReportExport({
        format: 'XLSX',
        query: reportExportQuery,
        reportCode: selected.code,
      });
      setExportState('ready');
      setExportFeedback('فایل آماده شد و دانلود آن آغاز شد.');
      downloadStarted('خروجی اکسل گزارش');
    } catch (error) {
      if (error instanceof ReportExportPending) {
        showToast({
          key: 'خروجی اکسل گزارش',
          tone: 'info',
          title: 'گزارش در حال آماده‌سازی است',
          description: 'درخواست خروجی در صف پردازش قرار گرفت.',
        });
      } else {
        downloadFailed('خروجی اکسل گزارش', error);
      }
      setExportState(error instanceof ReportExportPending ? 'queued' : 'error');
      setExportFeedback(
        error instanceof Error ? error.message : 'تولید خروجی ناموفق بود.',
      );
    } finally {
      setRunHistoryRevision((current) => current + 1);
      void refreshWorkspaceCounts();
    }
  }

  if (!visibleWorkspaceViews.length)
    return <p role="status">نمای مجازی برای مشاهده گزارش‌ها وجود ندارد.</p>;
  return (
    <main data-erp-reports="" className="space-y-6" dir="rtl">
      {!configurationOnly ? (
        <>
          <PageHeader title="گزارش‌ها و خروجی‌های مدیریتی" />
          <nav
            ref={reportTabs}
            aria-label="نماهای گزارش"
            className="flex gap-2 overflow-x-auto pb-1"
          >
            {visibleWorkspaceViews.map(({ icon: Icon, id, label }) => {
              const count = workspaceCountForView(id, workspaceCounts);
              return (
                <Button
                  asChild
                  aria-current={view === id ? 'page' : undefined}
                  className={
                    view === id
                      ? `shrink-0 ${darkSurfaceContentClass}`
                      : 'shrink-0'
                  }
                  key={id}
                  variant={view === id ? 'primary' : 'outline'}
                >
                  <Link href={reportingViewHref(id)} scroll={false}>
                    <Icon aria-hidden="true" className="size-4" />
                    {label}
                    <span
                      className="rounded-md bg-current/10 px-1.5 text-xs tabular-nums"
                      aria-label={
                        count === undefined
                          ? `در حال دریافت تعداد ${label}`
                          : `${count.toLocaleString('fa-IR')} مورد در ${label}`
                      }
                      title={
                        count === undefined
                          ? 'در حال دریافت تعداد از سرور'
                          : `تعداد به‌روز ${label}`
                      }
                    >
                      {count === undefined
                        ? '…'
                        : count.toLocaleString('fa-IR')}
                    </span>
                  </Link>
                </Button>
              );
            })}
          </nav>
          {view === 'catalog' ? (
            <section>
              <div className="space-y-4">
                <Card className="p-4">
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(20rem,1fr)_repeat(2,minmax(13rem,auto))]">
                    <label className="relative md:col-span-2 xl:col-span-1">
                      <Search className="absolute end-3 top-3 size-4 text-muted-foreground" />
                      <Input
                        aria-label="جست‌وجوی گزارش"
                        className="pe-10"
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="جست‌وجو در عنوان یا دسته گزارش"
                        value={query}
                      />
                    </label>
                    <SearchCombobox
                      label="دپارتمان گزارش"
                      placeholder="جستوجو و انتخاب دپارتمان..."
                      optionLimit={categories.length + 1}
                      onValueChange={setCategory}
                      value={category}
                      options={['all', ...categories].map((item) => ({
                        value: item,
                        label: <ReportCategorySelectOption category={item} />,
                        searchText: item === 'all' ? 'همه دپارتمان‌ها' : item,
                      }))}
                    />
                    <ConnectionSelect.Root
                      dir="rtl"
                      onValueChange={(value) =>
                        setAvailability(value as ReportAvailability | 'all')
                      }
                      value={availability}
                    >
                      <ConnectionSelect.Trigger
                        aria-label="وضعیت اتصال گزارش"
                        className="flex h-11 w-full items-center gap-2 whitespace-nowrap rounded-xl border border-input bg-surface px-3 text-sm text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ConnectionSelect.Value />
                        <ConnectionSelect.Icon className="ms-auto">
                          <ChevronDown className="size-4" />
                        </ConnectionSelect.Icon>
                      </ConnectionSelect.Trigger>
                      <ConnectionSelect.Portal>
                        <ConnectionSelect.Content
                          position="popper"
                          sideOffset={4}
                          className="z-50 min-w-[var(--radix-select-trigger-width)] rounded-xl border bg-surface p-1 text-sm text-foreground shadow-lg"
                        >
                          <ConnectionSelect.Viewport>
                            {['all', 'READY', 'PENDING_CONNECTION'].map(
                              (item) => (
                                <ConnectionSelect.Item
                                  key={item}
                                  value={item}
                                  className="cursor-pointer rounded-lg px-3 py-2 text-right outline-none data-[highlighted]:bg-muted"
                                >
                                  <ConnectionSelect.ItemText>
                                    <ReportAvailabilitySelectOption
                                      availability={item}
                                    />
                                  </ConnectionSelect.ItemText>
                                </ConnectionSelect.Item>
                              ),
                            )}
                          </ConnectionSelect.Viewport>
                        </ConnectionSelect.Content>
                      </ConnectionSelect.Portal>
                    </ConnectionSelect.Root>
                  </div>
                  <div className="mt-3 text-xs text-muted-foreground">
                    <span aria-live="polite">
                      نمایش {visible.length.toLocaleString('fa-IR')} از{' '}
                      {reportCatalog.length.toLocaleString('fa-IR')} گزارش
                    </span>
                  </div>
                </Card>
                <section
                  aria-labelledby="catalog-favorites-title"
                  className="space-y-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Star
                      aria-hidden="true"
                      className="size-5 fill-amber-400 text-amber-500"
                    />
                    <h2
                      id="catalog-favorites-title"
                      className="text-lg font-bold"
                    >
                      گزارش‌های مورد علاقه من
                    </h2>
                    <Badge className="tabular-nums">
                      {favoriteReports.length.toLocaleString('fa-IR')}
                    </Badge>
                  </div>
                  {favoriteFeedback ? (
                    <p
                      aria-live="polite"
                      className="rounded-xl border border-border bg-surface px-3 py-2 text-xs"
                      role="status"
                    >
                      {favoriteFeedback}
                    </p>
                  ) : null}
                  {favoritesLoading ? (
                    <Skeleton className="h-24 w-full rounded-2xl" />
                  ) : favoriteReports.length ? (
                    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {favoriteReports.map((report) => (
                        <ReportCard
                          favoriteBusy={favoriteBusyCode !== null}
                          isFavorite
                          key={report.code}
                          onSelect={selectCatalogReport}
                          onToggleFavorite={(item) =>
                            void toggleCatalogFavorite(item)
                          }
                          report={report}
                          selected={selected.code === report.code}
                        />
                      ))}
                    </div>
                  ) : (
                    <Card className="border-dashed px-4 py-5 text-sm text-muted-foreground">
                      {Object.keys(favoriteIds).length
                        ? 'با جست‌وجو و فیلترهای فعلی، گزارشی از علاقه‌مندی‌ها نمایش داده نمی‌شود.'
                        : 'برای دسترسی سریع به گزارش‌های مهم، ستارهٔ کارت هر گزارش را انتخاب کنید.'}
                    </Card>
                  )}
                </section>
                <section className="space-y-3">
                  {otherReports.length ? (
                    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {otherReports.map((report) => (
                        <ReportCard
                          favoriteBusy={favoriteBusyCode !== null}
                          isFavorite={false}
                          key={report.code}
                          onSelect={selectCatalogReport}
                          onToggleFavorite={(item) =>
                            void toggleCatalogFavorite(item)
                          }
                          report={report}
                          selected={selected.code === report.code}
                        />
                      ))}
                    </div>
                  ) : visible.length ? (
                    <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                      همهٔ گزارش‌های مطابق فیلتر در علاقه‌مندی‌ها هستند.
                    </p>
                  ) : (
                    <EmptyState
                      action={
                        <Button
                          onClick={resetCatalogFilters}
                          type="button"
                          variant="outline"
                        >
                          پاک‌کردن جست‌وجو و فیلترها
                        </Button>
                      }
                      description="عبارت جست‌وجو یا فیلترهای دسته و اتصال را تغییر دهید."
                      title="گزارشی پیدا نشد"
                    />
                  )}
                </section>
              </div>
            </section>
          ) : (
            <Card
              className="space-y-4 p-6"
              aria-label={
                workspaceViews.find((item) => item.id === view)?.label
              }
            >
              <h2 className="text-lg font-bold">
                {workspaceViews.find((item) => item.id === view)?.label}
              </h2>
              <ReportingOperationsView
                onMutation={refreshWorkspaceCounts}
                mutationRevision={runHistoryRevision}
                view={view}
                savedFilter={savedFilter}
              />
            </Card>
          )}
        </>
      ) : null}
      <Dialog
        onOpenChange={(open) => {
          setConfigurationOpen(open);
          onConfigurationOpenChange?.(open);
        }}
        open={configurationOpen}
      >
        <DialogContent
          className="max-h-[calc(100vh-1rem)] max-w-6xl overflow-y-auto p-4 sm:p-6"
          dir="rtl"
        >
          <div>
            <DialogTitle className="pe-10 text-xl font-black">
              {selected.title}
            </DialogTitle>
            <DialogDescription className="mt-1 leading-7">
              {selected.description}
            </DialogDescription>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4 text-xs">
              <Badge
                className={
                  connectedReportSelected
                    ? 'bg-emerald-500/10 text-emerald-700'
                    : 'bg-amber-500/10 text-amber-700'
                }
              >
                {connectedReportSelected
                  ? 'اتصال محدود قابل اجرا'
                  : 'در انتظار منبع داده'}
              </Badge>
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Clock3 aria-hidden="true" className="size-3.5" />
                تازگی منبع:{' '}
                {connectedReportSelected ? 'نامشخص' : 'منبع منتشر نشده'}
              </span>
              {result ? (
                <span className="text-muted-foreground">
                  زمان دریافت نتیجه:{' '}
                  <span dir="ltr">{result.generatedAtUtc}</span>
                </span>
              ) : null}
            </div>
            <section
              aria-label="Filter Snapshot"
              className="mt-4 rounded-2xl border border-primary/15 bg-primary/[0.035] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Clock3 aria-hidden="true" className="size-4 text-primary" />
                  <div>
                    <h2 className="font-bold">خلاصه فیلترها</h2>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    className={
                      activeFilterCount
                        ? 'bg-primary/10 text-primary'
                        : 'bg-muted text-muted-foreground'
                    }
                  >
                    {activeFilterCount.toLocaleString('fa-IR')} فیلتر فعال
                  </Badge>
                  <Button
                    disabled={!activeFilterCount}
                    onClick={clearAllReportFilters}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <RotateCcw aria-hidden="true" className="size-3.5" />
                    پاک‌کردن همه
                  </Button>
                </div>
              </div>
              <dl className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {filterSnapshot.map((item) => (
                  <div
                    className={
                      item.active
                        ? 'rounded-xl border border-primary/30 bg-primary/5 px-3 py-2'
                        : 'rounded-xl border bg-surface px-3 py-2'
                    }
                    key={item.label}
                  >
                    <dt className="text-[11px] text-muted-foreground">
                      {item.label}
                    </dt>
                    <dd className="mt-1 flex min-w-0 items-center justify-between gap-2 text-xs font-semibold">
                      <span className="truncate" title={item.value}>
                        {item.value}
                      </span>
                      {item.active ? (
                        <button
                          aria-label={`حذف فیلتر ${item.label}`}
                          className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => clearReportFilter(item.label)}
                          title={`حذف فیلتر ${item.label}`}
                          type="button"
                        >
                          <X aria-hidden="true" className="size-3.5" />
                        </button>
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            <section
              aria-labelledby="report-workspace-filters"
              className="mt-5 border-t pt-4"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold" id="report-workspace-filters">
                  فیلترهای گزارش
                </h2>
              </div>
              <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(14rem,1fr)]">
                <ReportDateRangeFields
                  error={dateRangeError}
                  fromDate={fromDate}
                  onFromDateChange={setFromDate}
                  onToDateChange={setToDate}
                  toDate={toDate}
                />
                {selected.filters.includes('شرکت') ? (
                  <ReportSearchableSelect
                    allLabel="همه شرکت‌ها"
                    id="report-company"
                    label="شرکت"
                    onValueChange={setLegalEntity}
                    options={legalEntityOptions}
                    value={legalEntity}
                  />
                ) : null}
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {selected.filters.includes('ارز') ? (
                  <ReportSearchableSelect
                    allLabel="همه ارزها (بدون جمع)"
                    id="report-currency"
                    label="ارز"
                    onValueChange={setCurrency}
                    options={
                      connectedReportSelected && producerFilterOptions
                        ? producerFilterOptions.currencyCodes.map((value) => ({
                            value,
                            label: currencySymbol(value),
                          }))
                        : currencyOptions
                    }
                    value={currency}
                  />
                ) : null}
                {selected.filters
                  .filter(
                    (filter) => !['بازه تاریخ', 'شرکت', 'ارز'].includes(filter),
                  )
                  .map((filter, index) => (
                    <ReportSearchableSelect
                      allLabel={reportingAllFilterLabel(filter)}
                      id={`report-filter-${selected.code}-${index}`}
                      key={`${selected.code}-${filter}`}
                      label={filter}
                      onValueChange={(value) =>
                        setReportFilterValues((current) => {
                          const next = { ...current };
                          if (value && value !== 'ALL') next[filter] = value;
                          else delete next[filter];
                          return next;
                        })
                      }
                      options={optionsForReportFilter(filter)}
                      value={reportFilterValues[filter] ?? 'ALL'}
                    />
                  ))}
                {connectedReportSelected ? (
                  <>
                    {outputFilters.map((filter) => (
                      <ReportSearchableSelect
                        key={filter.key}
                        id={'report-output-' + filter.key}
                        label={filter.label}
                        allLabel={reportingAllFilterLabel(filter.label)}
                        options={filter.options.map((value) => ({
                          value,
                          label: reportFilterDisplayLabel(value, filter.label),
                        }))}
                        value={reportFilterValues[filter.key] ?? 'ALL'}
                        onValueChange={(value) =>
                          setReportFilterValues((current) => {
                            const next = { ...current };
                            if (value && value !== 'ALL')
                              next[filter.key] = value;
                            else delete next[filter.key];
                            return next;
                          })
                        }
                      />
                    ))}
                    <FormField id="report-output-search" label="جست‌وجو">
                      <Input
                        id="report-output-search"
                        maxLength={160}
                        value={reportFilterValues.search ?? ''}
                        onChange={(event) =>
                          setReportFilterValues((current) => ({
                            ...current,
                            search: event.target.value,
                          }))
                        }
                      />
                    </FormField>
                  </>
                ) : null}
              </div>
            </section>
            <div className="mt-5 grid gap-4 border-t pt-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
              <aside
                aria-label="عملیات گزارش"
                className="h-fit space-y-3 rounded-2xl border bg-muted/20 p-3"
              >
                <div>
                  <h2 className="text-sm font-bold">عملیات گزارش</h2>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    اجرا، ذخیره و خروجی در همین Workspace
                  </p>
                </div>
                <Button
                  className="w-full"
                  disabled={
                    running ||
                    !connectedReportSelected ||
                    Boolean(dateRangeError) ||
                    (connectedReportSelected && unsupportedConnectedFilters)
                  }
                  loading={running}
                  onClick={() => {
                    setResultPreviewVisible(true);
                    void runReport(1, resultSort, true);
                  }}
                  type="button"
                >
                  <Play aria-hidden="true" className="size-4" />
                  نمایش نتیجه
                </Button>
                <Button
                  className="w-full"
                  onClick={async () => {
                    try {
                      await reportingApi.saveReport({
                        reportCode: selected.code,
                        name: selected.title,
                        sharingScope: 'PERSONAL',
                        isFavorite: false,
                        recordAction: true,
                        filterState: {
                          fromDate,
                          toDate,
                          legalEntity,
                          currency,
                          filterValues: reportFilterValues,
                        },
                      });
                      setSaveFeedback('گزارش با تنظیمات فعلی ذخیره شد.');
                      setRunHistoryRevision((current) => current + 1);
                      await refreshWorkspaceCounts();
                    } catch (error) {
                      setSaveFeedback(
                        error instanceof Error
                          ? error.message
                          : 'ذخیره گزارش ناموفق بود.',
                      );
                    }
                  }}
                  type="button"
                  variant="outline"
                >
                  <Save aria-hidden="true" className="size-4" />
                  ذخیره گزارش
                </Button>
                <ReportSharingDialog
                  className="w-full"
                  filterState={{
                    fromDate,
                    toDate,
                    legalEntity,
                    currency,
                    filterValues: reportFilterValues,
                  }}
                  onShared={async () => {
                    setSaveFeedback(
                      'گزارش با تنظیمات فعلی ذخیره و برای دریافت‌کنندگان ارسال شد.',
                    );
                    await refreshWorkspaceCounts();
                  }}
                  reportCode={selected.code}
                  reportName={selected.title}
                />
                {saveFeedback ? (
                  <p
                    className="rounded-lg bg-primary/5 p-2 text-xs leading-5"
                    role="status"
                  >
                    {saveFeedback}
                  </p>
                ) : null}
                <Button
                  className="w-full"
                  disabled={exportState === 'generating'}
                  loading={exportState === 'generating'}
                  onClick={() => void downloadReportExport()}
                  type="button"
                  variant="outline"
                >
                  <FileDown className="size-4" />
                  {exportState === 'generating'
                    ? 'در حال تولید فایل…'
                    : exportState === 'error'
                      ? 'تلاش مجدد برای خروجی'
                      : 'دریافت خروجی اکسل'}
                </Button>
                {exportFeedback ? (
                  <p
                    className={
                      exportState === 'error'
                        ? 'rounded-lg bg-red-500/10 p-2 text-xs leading-5 text-red-800'
                        : exportState === 'ready'
                          ? 'rounded-lg bg-emerald-500/10 p-2 text-xs leading-5 text-emerald-800'
                          : 'rounded-lg bg-primary/5 p-2 text-xs leading-5 text-muted-foreground'
                    }
                    role="status"
                  >
                    {exportFeedback}
                  </p>
                ) : null}
                {connectedReportSelected && unsupportedConnectedFilters ? (
                  <p className="mt-3 rounded-xl bg-amber-500/10 p-3 text-xs leading-6 text-amber-800">
                    مالکیت شرکت یا یکی از ابعاد انتخاب‌شده هنوز در Public
                    Projection فروش منتشر نشده است. برای جلوگیری از خروجی
                    نادرست، آن فیلتر را روی «همه» بگذارید.
                  </p>
                ) : null}
              </aside>
              <section aria-label="محل نمایش نمایه نتیجه">
                <ReportResultPanel
                  chartType={resultChartType}
                  connected={connectedReportSelected}
                  error={runError}
                  mode={resultMode}
                  onChartTypeChange={setResultChartType}
                  onModeChange={changeResultMode}
                  onPageChange={(page) =>
                    void runReport(page, resultSort, false, 'table')
                  }
                  onRetry={() =>
                    void runReport(1, resultSort, false, resultMode)
                  }
                  onSortChange={(sort) =>
                    void runReport(1, sort, false, resultMode)
                  }
                  report={selected}
                  result={result}
                  running={running}
                  sort={resultSort}
                  started={resultPreviewVisible}
                />
              </section>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
