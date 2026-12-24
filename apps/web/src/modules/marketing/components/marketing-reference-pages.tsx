'use client';
import type { ToastTone } from '@/components/ui/toast';
import { MarketingSectionMetrics } from './marketing-section-metrics';

import {
  AlertTriangle,
  BadgePercent,
  BarChart3,
  BellRing,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Copy,
  Download,
  Eye,
  FileText,
  Filter,
  Link2,
  Mail,
  Megaphone,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Power,
  Route,
  Save,
  Search,
  Send,
  ShoppingCart,
  Target,
  Trash2,
  Upload,
  UserRound,
  UsersRound,
  WandSparkles,
  X,
  type LucideIcon,
} from 'lucide-react';
import type {
  DocumentDetailV1,
  MarketingLeadActivity,
  DocumentOptionsResponseV1,
} from '@nora/contracts';
import { useEffect, useMemo, useState } from 'react';
import { marketingApi } from '../api/records-client';

import { MarketingContentLibrary } from './marketing-content-library';
import { MarketingPromotionsPanel } from './marketing-promotions-panel';
import { MarketingActionButton as Button } from './marketing-action-button';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Checkbox,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui/form-controls';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/overlays';
import {
  Badge,
  Card,
  EmptyState,
  FilterBar,
  PaginationShell,
} from '@/components/ui/surfaces';
import { cn } from '@/lib/utils';
import {
  documentsApi,
  DocumentsApiError,
} from '@/modules/documents/api/client';
import { campaignStatusLabels, type CampaignPreview } from '../model/marketing';
import {
  appendMarketingConfidentialCode,
  marketingDocumentCodeError,
} from '../model/document-upload';
import {
  marketingSectionTabs,
  type MarketingPreviewItem,
} from '../model/reference-data';
import { downloadRowsAsExcel } from '../utils/excel-export';
import {
  OfferAudienceTargetSelector,
  type OfferAudienceTargetKind,
  type OfferAudienceTargetReference,
} from './offer-audience-target-selector';
import {
  DurableAutomationBuilder,
  DurableContentPanel,
  DurableIntakesPanel,
  DurableMessagesPanel,
  DurableSegmentsPanel,
  DurableSourceChart,
  MarketingDirectoryPanel,
} from './marketing-durable-panels';

type DetailSection = MarketingPreviewItem['section'];
type NoticeHandler = (message: string, tone?: ToastTone) => void;

interface PreviewRow {
  id: `preview-${string}`;
  cells: readonly string[];
  statusIndex?: number;
  occurredAt?: string;
}

interface MetricDefinition {
  label: string;
  value: string;
  icon: LucideIcon;
  detail?: string;
  tone?: 'blue' | 'emerald' | 'amber' | 'violet' | 'rose';
}

const metricTones: Record<NonNullable<MetricDefinition['tone']>, string> = {
  blue: 'bg-blue-50 text-blue-700 dark:bg-blue-950/45 dark:text-blue-200',
  emerald:
    'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/45 dark:text-emerald-200',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/45 dark:text-amber-200',
  violet:
    'bg-violet-50 text-violet-700 dark:bg-violet-950/45 dark:text-violet-200',
  rose: 'bg-rose-50 text-rose-700 dark:bg-rose-950/45 dark:text-rose-200',
};

function statusClass(value: string) {
  if (
    [
      'فعال',
      'سالم',
      'مجاز',
      'منتشرشده',
      'پایان‌یافته',
      'قطعی',
      'رفع‌شده',
    ].includes(value)
  ) {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200';
  }
  if (
    [
      'در انتظار تأیید',
      'درحال پیگیری',
      'زمان‌بندی‌شده',
      'در انتظار',
      'نیازمند اقدام',
      'درحال تلاش',
    ].includes(value)
  ) {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200';
  }
  if (['لغو', 'عدم ارسال', 'مسدود', 'ناموفق', 'منقضی'].includes(value)) {
    return 'bg-destructive/10 text-destructive';
  }
  return 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200';
}

function MetricGrid({ metrics }: { metrics: readonly MetricDefinition[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map(({ label, value, icon: Icon, detail, tone = 'blue' }) => (
        <Card className="flex min-h-24 items-center gap-4 p-4" key={label}>
          <span
            className={cn(
              'grid size-12 shrink-0 place-items-center rounded-full',
              metricTones[tone],
            )}
          >
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-black">{value}</p>
            {detail ? (
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                {detail}
              </p>
            ) : null}
          </div>
        </Card>
      ))}
    </div>
  );
}

function SimpleSelect({
  ariaLabel,
  options,
  value,
  onChange,
}: {
  ariaLabel: string;
  options: readonly (readonly [string, string])[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select onValueChange={onChange} value={value}>
      <SelectTrigger aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([optionValue, label]) => (
          <SelectItem key={optionValue} value={optionValue}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Panel({
  title,
  description,
  actions,
  children,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('overflow-hidden', className)}>
      <header className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-black">{title}</h3>
          {description ? (
            <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </header>
      {children}
    </Card>
  );
}

export function PreviewTable({
  title,
  columns,
  rows,
  totalLabel,
  section,
  tab,
  onOpen,
  onNotice,
  headerActions,
  searchable = true,
  actions = true,
  exportable = true,
}: {
  title: string;
  columns: readonly string[];
  rows: readonly PreviewRow[];
  totalLabel: string;
  section: DetailSection;
  tab: string;
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
  headerActions?: React.ReactNode;
  searchable?: boolean;
  actions?: boolean;
  exportable?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [disabledRows, setDisabledRows] = useState<Set<string>>(
    () => new Set(),
  );
  const [editedTitles, setEditedTitles] = useState<Record<string, string>>({});
  const [editingRow, setEditingRow] = useState<PreviewRow | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [deletedRows, setDeletedRows] = useState<Set<string>>(() => new Set());
  const [deletingRow, setDeletingRow] = useState<PreviewRow | null>(null);
  const deletable =
    section === 'offers' && (tab === 'discounts' || tab === 'specials');
  const statuses = useMemo(
    () =>
      Array.from(
        new Set(
          rows.flatMap((row) =>
            row.statusIndex === undefined ? [] : [row.cells[row.statusIndex]],
          ),
        ),
      ).filter(Boolean) as string[],
    [rows],
  );
  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('fa-IR');
    return rows.filter((row, index) => {
      const occurredAt =
        row.occurredAt ??
        `2026-${index < 3 ? '09' : '08'}-${String(index < 3 ? 5 - index * 2 : 30 - index).padStart(2, '0')}`;
      return (
        !deletedRows.has(row.id) &&
        (!needle ||
          [editedTitles[row.id] ?? row.cells[0], ...row.cells.slice(1)]
            .join(' ')
            .toLocaleLowerCase('fa-IR')
            .includes(needle)) &&
        (status === 'all' ||
          (row.statusIndex !== undefined &&
            row.cells[row.statusIndex] === status)) &&
        (!startDate || occurredAt >= startDate) &&
        (!endDate || occurredAt <= endDate)
      );
    });
  }, [deletedRows, editedTitles, endDate, rows, search, startDate, status]);
  const pageSize = 3;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visibleRows = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const openRow = (row: PreviewRow) =>
    onOpen({
      id: row.id,
      section,
      tab,
      title: row.cells[0] ?? title,
      description: row.cells.slice(1).join(' · '),
      status:
        row.statusIndex === undefined
          ? 'داده آزمایشی'
          : (row.cells[row.statusIndex] ?? 'داده آزمایشی'),
      meta: `نمونه ${title}`,
      updatedAt: '2026-09-03T08:30:00.000Z',
    });
  return (
    <Panel
      actions={
        headerActions || (rows.length && exportable) ? (
          <div className="flex flex-wrap items-center gap-2">
            {headerActions}
            {rows.length && exportable ? (
              <Button
                onClick={() => {
                  try {
                    downloadRowsAsExcel({
                      filename: title,
                      sheetName: title,
                      columns,
                      rows: filtered.map((row) => [
                        editedTitles[row.id] ?? row.cells[0] ?? '',
                        ...row.cells.slice(1),
                      ]),
                    });
                    onNotice('دانلود فایل در مرورگر آغاز شد.');
                  } catch {
                    onNotice('فایل دریافت نشد. دوباره تلاش کنید.', 'error');
                  }
                }}
                size="sm"
                variant="outline"
              >
                <Download aria-hidden="true" className="size-4" /> خروجی اکسل
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
      title={title}
    >
      {searchable ? (
        <FilterBar className="m-4 grid items-end gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_12rem_12rem_12rem_auto]">
          <FormField id={`${section}-${tab}-search`} label="جست‌وجو">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="absolute end-3 top-3.5 size-4 text-muted-foreground"
              />
              <Input
                className="pe-10"
                id={`${section}-${tab}-search`}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="جست‌وجو در داده‌های آزمایشی"
                value={search}
              />
            </div>
          </FormField>
          <FormField id={`${section}-${tab}-status`} label="وضعیت">
            <SimpleSelect
              ariaLabel="فیلتر وضعیت"
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={[
                ['all', 'همه وضعیت‌ها'],
                ...statuses.map((item) => [item, item] as const),
              ]}
              value={status}
            />
          </FormField>
          <FormField id={`${section}-${tab}-start`} label="از تاریخ">
            <DatePicker
              id={`${section}-${tab}-start`}
              onChange={(value) => {
                setStartDate(value);
                setPage(1);
              }}
              placeholder="همه تاریخ‌ها"
              value={startDate}
            />
          </FormField>
          <FormField id={`${section}-${tab}-end`} label="تا تاریخ">
            <DatePicker
              id={`${section}-${tab}-end`}
              onChange={(value) => {
                setEndDate(value);
                setPage(1);
              }}
              placeholder="همه تاریخ‌ها"
              value={endDate}
            />
          </FormField>
          <Button
            onClick={() => {
              setSearch('');
              setStatus('all');
              setStartDate('');
              setEndDate('');
              setPage(1);
              onNotice(`فیلترهای ${title} پاک شد.`, 'info');
            }}
            variant="outline"
          >
            <Filter aria-hidden="true" className="size-4" />
            پاک‌کردن فیلتر
          </Button>
        </FilterBar>
      ) : null}
      {visibleRows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[64rem] text-right text-sm" dir="rtl">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                {columns.map((column) => (
                  <th className="p-4 text-start" key={column}>
                    {column}
                  </th>
                ))}
                {actions ? <th className="p-4 text-start">عملیات</th> : null}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr
                  className={cn(
                    'border-t border-border transition hover:bg-muted/30',
                    disabledRows.has(row.id) && 'opacity-55',
                  )}
                  key={row.id}
                >
                  {row.cells.map((cell, index) => (
                    <td className="p-4" key={`${row.id}-${columns[index]}`}>
                      {index === row.statusIndex ? (
                        <Badge className={statusClass(cell)}>{cell}</Badge>
                      ) : index === 0 ? (
                        (editedTitles[row.id] ?? cell)
                      ) : (
                        cell
                      )}
                    </td>
                  ))}
                  {actions ? (
                    <td className="p-4">
                      <div className="flex gap-1">
                        <Button
                          aria-label={`مشاهده ${row.cells[0]}`}
                          onClick={() => openRow(row)}
                          size="icon"
                          variant="outline"
                        >
                          <Eye aria-hidden="true" className="size-4" />
                        </Button>
                        <Button
                          aria-label={`ویرایش ${row.cells[0]}`}
                          onClick={() => {
                            setEditingRow(row);
                            setEditingTitle(
                              editedTitles[row.id] ?? row.cells[0] ?? '',
                            );
                          }}
                          size="icon"
                          variant="outline"
                        >
                          <Pencil aria-hidden="true" className="size-4" />
                        </Button>
                        <Button
                          aria-label={
                            disabledRows.has(row.id)
                              ? `فعال‌سازی ${row.cells[0]}`
                              : `غیرفعال‌سازی ${row.cells[0]}`
                          }
                          className={cn(
                            disabledRows.has(row.id)
                              ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                              : 'border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive',
                          )}
                          onClick={() => {
                            const isDisabled = disabledRows.has(row.id);
                            setDisabledRows((current) => {
                              const next = new Set(current);
                              if (next.has(row.id)) next.delete(row.id);
                              else next.add(row.id);
                              return next;
                            });
                            onNotice(
                              isDisabled
                                ? `«${row.cells[0]}» فعال شد.`
                                : `«${row.cells[0]}» غیرفعال شد.`,
                            );
                          }}
                          size="icon"
                          title={
                            disabledRows.has(row.id)
                              ? 'فعال‌سازی'
                              : 'غیرفعال‌سازی'
                          }
                          variant="outline"
                        >
                          <Power aria-hidden="true" className="size-4" />
                        </Button>
                        {deletable ? (
                          <Button
                            aria-label={`حذف ${row.cells[0]}`}
                            title="حذف"
                            size="icon"
                            variant="outline"
                            className="border-destructive/35 bg-white text-destructive hover:bg-white hover:text-destructive"
                            onClick={() => setDeletingRow(row)}
                          >
                            <Trash2 aria-hidden="true" className="size-4" />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-4">
          <EmptyState
            description="عبارت جست‌وجو یا وضعیت را تغییر دهید."
            title="رکوردی پیدا نشد"
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-4">
        <PaginationShell currentPage={currentPage} totalLabel={totalLabel} />
        <div className="flex gap-2">
          <Button
            aria-label="صفحه قبل"
            disabled={currentPage === 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            size="sm"
            variant="outline"
          >
            قبلی
          </Button>
          <Button
            aria-label="صفحه بعد"
            disabled={currentPage === pages}
            onClick={() => setPage((value) => Math.min(pages, value + 1))}
            size="sm"
            variant="outline"
          >
            بعدی
          </Button>
        </div>
      </div>
      <Dialog
        open={Boolean(editingRow)}
        onOpenChange={(open) => {
          if (!open) setEditingRow(null);
        }}
      >
        <DialogContent className="max-w-xl text-right" dir="rtl">
          <DialogTitle>ویرایش {title}</DialogTitle>
          <DialogDescription>
            عنوان رکورد را ویرایش کنید؛ تغییر در همین فضای کاری اعمال می‌شود.
          </DialogDescription>
          <form
            className="mt-5 grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!editingRow || editingTitle.trim().length < 2) return;
              setEditedTitles((current) => ({
                ...current,
                [editingRow.id]: editingTitle.trim(),
              }));
              onNotice(`«${editingTitle.trim()}» ویرایش شد.`);
              setEditingRow(null);
            }}
          >
            <FormField
              id={`${section}-${tab}-edit-title`}
              label="عنوان"
              required
            >
              <Input
                autoFocus
                id={`${section}-${tab}-edit-title`}
                minLength={2}
                onChange={(event) => setEditingTitle(event.target.value)}
                required
                value={editingTitle}
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button
                onClick={() => setEditingRow(null)}
                type="button"
                variant="outline"
              >
                انصراف
              </Button>
              <Button type="submit">
                <Save aria-hidden="true" className="size-4" /> ذخیره تغییرات
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(deletingRow)}
        onOpenChange={(open) => {
          if (!open) setDeletingRow(null);
        }}
      >
        <DialogContent dir="rtl" className="max-w-lg text-right">
          <DialogTitle>حذف</DialogTitle>
          <DialogDescription>
            {editedTitles[deletingRow?.id ?? ''] ?? deletingRow?.cells[0]}
          </DialogDescription>
          <p className="mt-4 text-sm text-muted-foreground">
            حذف فقط در همین نمایش اعمال می‌شود و با بارگذاری مجدد بازمی‌گردد.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              size="icon"
              variant="outline"
              title="انصراف"
              aria-label="انصراف"
              onClick={() => setDeletingRow(null)}
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
            <Button
              size="icon"
              variant={deletable ? 'outline' : 'destructive'}
              className={
                deletable
                  ? 'border-destructive/35 bg-white text-destructive hover:bg-white hover:text-destructive'
                  : undefined
              }
              title="تأیید حذف"
              aria-label="تأیید حذف"
              onClick={() => {
                if (!deletingRow) return;
                setDeletedRows(
                  (current) => new Set([...current, deletingRow.id]),
                );
                setPage(1);
                setDeletingRow(null);
              }}
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

function ProgressRows({
  rows,
}: {
  rows: readonly (readonly [string, number, string])[];
}) {
  return (
    <div className="grid gap-4 p-5">
      {rows.map(([label, percent, value]) => (
        <div
          className="grid gap-2 sm:grid-cols-[11rem_1fr_8rem] sm:items-center"
          key={label}
        >
          <span className="font-bold">{label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-muted">
            <span
              className="block h-full rounded-full bg-gradient-to-l from-primary to-cyan-400"
              style={{ width: `${Math.min(percent, 100)}%` }}
            />
          </span>
          <span className="text-xs text-muted-foreground">{value}</span>
        </div>
      ))}
    </div>
  );
}

export function MarketingDashboardReference({
  onOpen,
  onNotice,
}: {
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
}) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [source, setSource] = useState('all');
  const [filters, setFilters] = useState({
    startDate: '',
    endDate: '',
    source: 'all',
  });
  const [activity, setActivity] = useState<MarketingLeadActivity[] | null>(
    null,
  );
  const [activityError, setActivityError] = useState(false);
  useEffect(() => {
    let active = true;
    void marketingApi.leadActivity().then(
      ({ data }) => {
        if (active) setActivity(data);
      },
      () => {
        if (active) setActivityError(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
  }).format(new Date());
  const start =
    filters.startDate ||
    new Date(Date.parse(today) - 29 * 86400000).toISOString().slice(0, 10);
  const end = filters.endDate || today;
  const points = new Map<string, { leads: number; customers: number }>();
  let leads = 0,
    orders = 0,
    convertedLeads = 0,
    customers = 0;
  for (const point of activity ?? []) {
    if (
      point.date < start ||
      point.date > end ||
      (filters.source !== 'all' && point.source !== filters.source)
    )
      continue;
    leads += point.leads;
    orders += point.orders;
    convertedLeads += point.convertedLeads;
    customers += point.customers;
    const total = points.get(point.date) ?? { leads: 0, customers: 0 };
    total.leads += point.leads;
    total.customers += point.customers;
    points.set(point.date, total);
  }
  const chart = [...points].sort(([a], [b]) => a.localeCompare(b));
  const span = Math.max(86400000, Date.parse(end) - Date.parse(start));
  const peak = chart.reduce(
    (max, [, point]) => Math.max(max, point.leads, point.customers),
    1,
  );
  const count = (value: number) =>
    activity ? value.toLocaleString('fa-IR') : '—';
  const topCampaigns: readonly PreviewRow[] = [];
  return (
    <section className="grid gap-5 text-right" dir="rtl">
      <FilterBar className="grid items-end gap-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_12rem_12rem_auto]">
        <FormField id="dashboard-reference-start" label="از تاریخ">
          <DatePicker
            id="dashboard-reference-start"
            onChange={setStartDate}
            value={startDate}
          />
        </FormField>
        <FormField id="dashboard-reference-end" label="تا تاریخ">
          <DatePicker
            id="dashboard-reference-end"
            onChange={setEndDate}
            value={endDate}
          />
        </FormField>
        <FormField id="dashboard-reference-source" label="منبع آشنایی">
          <SimpleSelect
            ariaLabel="منبع آشنایی"
            onChange={setSource}
            options={[
              ['all', 'همه منابع'],
              ...[...new Set(activity?.map((point) => point.source))]
                .sort()
                .map((value) => [value, value] as const),
            ]}
            value={source}
          />
        </FormField>
        <Button
          disabled={!!startDate && !!endDate && startDate > endDate}
          onClick={() => setFilters({ startDate, endDate, source })}
        >
          <Filter aria-hidden="true" className="size-4" />
          اعمال فیلتر
        </Button>
      </FilterBar>
      <MetricGrid
        metrics={[
          {
            label: 'کمپین فعال',
            value: '—',
            icon: Megaphone,
            detail: '',
          },
          {
            label: 'بودجه مصرف‌شده',
            value: '—',
            icon: CircleDollarSign,
            detail: '',
            tone: 'amber',
          },
          {
            label: 'سرنخ جدید',
            value: count(leads),
            icon: UsersRound,
            detail: '',
            tone: 'violet',
          },
          {
            label: 'مشتری جدید',
            value: count(customers),
            icon: UserRound,
            detail: '',
            tone: 'emerald',
          },
          {
            label: 'نرخ تبدیل',
            value:
              activity && leads
                ? (convertedLeads / leads).toLocaleString('fa-IR', {
                    style: 'percent',
                    maximumFractionDigits: 1,
                  })
                : '—',
            icon: Target,
            detail: '',
          },
        ]}
      />
      {activityError && <p role="alert">دریافت آمار سرنخ‌ها انجام نشد.</p>}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="روند سرنخ و مشتری جدید">
          <div className="p-5">
            <div className="mb-4 flex flex-wrap gap-5 text-xs font-bold">
              <span className="text-blue-600">سرنخ جدید</span>
              <span className="text-emerald-700">مشتری جدید</span>
            </div>
            <svg
              aria-label="روند سرنخ و مشتری جدید"
              className="h-52 w-full"
              role="img"
              viewBox="0 0 700 220"
            >
              <path
                className="fill-none stroke-border"
                d="M20 30H680M20 80H680M20 130H680M20 180H680"
              />
              {chart.map(([date, point]) => {
                const x =
                  24 + ((Date.parse(date) - Date.parse(start)) / span) * 645;
                return (
                  <g key={date}>
                    <title>
                      {date} · {point.leads} / {point.customers}
                    </title>
                    <rect
                      x={x - 4}
                      y={180 - (150 * point.leads) / peak}
                      width="7"
                      height={(150 * point.leads) / peak}
                      fill="#2563eb"
                    />
                    <rect
                      x={x + 4}
                      y={180 - (150 * point.customers) / peak}
                      width="7"
                      height={(150 * point.customers) / peak}
                      fill="#059669"
                    />
                  </g>
                );
              })}
              <text x="20" y="205" className="fill-muted-foreground text-xs">
                {start}
              </text>
              <text
                x="680"
                y="205"
                textAnchor="end"
                className="fill-muted-foreground text-xs"
              >
                {end}
              </text>
            </svg>
          </div>
        </Panel>
        <Panel title="قیف تبدیل">
          <div className="grid justify-items-center gap-2 p-5 text-center text-sm font-bold">
            {[
              ['بازدید —', 'w-full'],
              ['مخاطب —', 'w-5/6'],
              [`سرنخ ${count(leads)}`, 'w-2/3'],
              [`سفارش ${count(orders)}`, 'w-1/2'],
              [`مشتری جدید ${count(customers)}`, 'w-1/3'],
            ].map(([label, width], index) => (
              <div
                className={cn(
                  'rounded-lg px-3 py-2.5',
                  width,
                  index === 4
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-blue-100 text-blue-800',
                )}
                key={label}
              >
                {label}
              </div>
            ))}
          </div>
        </Panel>
        <div className="xl:col-span-2">
          <PreviewTable
            actions={false}
            columns={['کمپین', 'کانال', 'هزینه', 'سرنخ', 'فروش', 'وضعیت']}
            onNotice={onNotice}
            onOpen={onOpen}
            exportable={false}
            rows={topCampaigns}
            searchable={false}
            section="campaigns"
            tab="dashboard"
            title="کمپین‌های برتر"
            totalLabel="—"
          />
        </div>
        <Panel title="هشدارهای مهم">
          <div className="min-h-40 p-4 text-muted-foreground">—</div>
        </Panel>
      </div>
    </section>
  );
}

const segmentFieldOptions = [
  ['city', 'شهر'],
  ['favorite-destination', 'مقصد موردعلاقه'],
  ['last-purchase', 'آخرین خرید'],
  ['customer-type', 'نوع مشتری'],
  ['trip-count', 'تعداد سفر'],
  ['preferred-channel', 'کانال ترجیحی'],
  ['lead-score', 'امتیاز سرنخ'],
] as const;

const segmentOperatorOptions = [
  ['equals', 'برابر است با'],
  ['not-equals', 'برابر نیست با'],
  ['one-of', 'یکی از'],
  ['not-one-of', 'هیچ‌کدام از'],
  ['greater-than', 'بیشتر از'],
  ['less-than', 'کمتر از'],
] as const;

const segmentValueOptions: Record<
  string,
  readonly (readonly [string, string])[]
> = {
  city: [
    ['tehran', 'تهران'],
    ['mashhad', 'مشهد'],
    ['shiraz', 'شیراز'],
    ['isfahan', 'اصفهان'],
    ['tabriz', 'تبریز'],
  ],
  'favorite-destination': [
    ['europe', 'اروپا'],
    ['istanbul', 'استانبول'],
    ['dubai', 'دبی'],
    ['kish', 'کیش'],
    ['mashhad', 'مشهد'],
  ],
  'last-purchase': [
    ['one-month', '۱ ماه'],
    ['three-months', '۳ ماه'],
    ['six-months', '۶ ماه'],
    ['twelve-months', '۱۲ ماه'],
  ],
  'customer-type': [
    ['active', 'فعال'],
    ['vip', 'VIP'],
    ['corporate', 'سازمانی'],
    ['inactive', 'غیرفعال'],
  ],
  'trip-count': [
    ['one', '۱ سفر'],
    ['two', '۲ سفر'],
    ['three', '۳ سفر'],
    ['five-plus', '۵ سفر یا بیشتر'],
  ],
  'preferred-channel': [
    ['sms', 'پیامک'],
    ['email', 'ایمیل'],
    ['whatsapp', 'واتساپ'],
    ['push', 'پوش'],
  ],
  'lead-score': [
    ['twenty', '۲۰'],
    ['forty', '۴۰'],
    ['sixty', '۶۰'],
    ['eighty', '۸۰'],
  ],
};

interface SegmentRule {
  field: string;
  operator: string;
  value: string;
}

function SegmentBuilder({
  onNotice,
  onCreate,
}: {
  onNotice: NoticeHandler;
  onCreate: (row: PreviewRow) => void;
}) {
  const [rules, setRules] = useState<SegmentRule[]>([
    { field: 'city', operator: 'equals', value: 'tehran' },
    {
      field: 'favorite-destination',
      operator: 'one-of',
      value: 'europe',
    },
    { field: 'last-purchase', operator: 'greater-than', value: 'six-months' },
  ]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [segmentName, setSegmentName] = useState('');
  const [segmentType, setSegmentType] = useState('dynamic');
  const [segmentOwner, setSegmentOwner] = useState('marketing');
  const [segmentStatus, setSegmentStatus] = useState('active');
  const updateRule = (index: number, patch: Partial<SegmentRule>) =>
    setRules((items) =>
      items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    );
  return (
    <>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        <Panel
          actions={
            <>
              <Button onClick={() => setDialogOpen(true)} size="sm">
                <Plus aria-hidden="true" className="size-4" /> سگمنت جدید
              </Button>
              <Button
                onClick={() =>
                  onNotice(
                    'پیش‌نمایش سگمنت با ۴٬۲۸۰ عضو نمایش داده شد.',
                    'info',
                  )
                }
                size="sm"
                variant="outline"
              >
                پیش‌نمایش
              </Button>
              <Button
                disabled={!rules.length}
                onClick={() => onNotice('قواعد سگمنت ذخیره شدند.')}
                size="sm"
              >
                ذخیره سگمنت
              </Button>
            </>
          }
          title="سازنده سگمنت پویا"
        >
          <div className="grid gap-3 p-5">
            <strong>همه شرایط زیر برقرار باشد (AND)</strong>
            {rules.map((rule, index) => (
              <div
                className="grid gap-2 rounded-xl border border-border bg-muted/25 p-3 md:grid-cols-[1fr_1fr_1fr_auto]"
                key={`${rule.field}-${index}`}
              >
                <SimpleSelect
                  ariaLabel={`فیلد شرط ${index + 1}`}
                  onChange={(field) => {
                    const values = segmentValueOptions[field] ?? [];
                    updateRule(index, {
                      field,
                      value: values[0]?.[0] ?? '',
                    });
                  }}
                  options={segmentFieldOptions}
                  value={rule.field}
                />
                <SimpleSelect
                  ariaLabel={`عملگر شرط ${index + 1}`}
                  onChange={(operator) => updateRule(index, { operator })}
                  options={segmentOperatorOptions}
                  value={rule.operator}
                />
                <SimpleSelect
                  ariaLabel={`مقدار شرط ${index + 1}`}
                  onChange={(value) => updateRule(index, { value })}
                  options={segmentValueOptions[rule.field] ?? []}
                  value={rule.value}
                />
                <Button
                  aria-label={`حذف شرط ${index + 1}`}
                  onClick={() =>
                    setRules((items) =>
                      items.filter((_, itemIndex) => itemIndex !== index),
                    )
                  }
                  size="icon"
                  variant="outline"
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              className="justify-self-start"
              onClick={() =>
                setRules((items) => [
                  ...items,
                  {
                    field: 'customer-type',
                    operator: 'equals',
                    value: 'active',
                  },
                ])
              }
              size="sm"
              variant="outline"
            >
              <Plus aria-hidden="true" className="size-4" /> افزودن شرط
            </Button>
          </div>
        </Panel>
        <Card className="grid place-items-center bg-gradient-to-br from-blue-50 to-cyan-50 p-6 text-center dark:from-blue-950/45 dark:to-cyan-950/35">
          <div>
            <span className="text-sm text-muted-foreground">اعضای برآوردی</span>
            <strong className="mt-2 block text-4xl font-black text-primary">
              ۴٬۲۸۰
            </strong>
            <small className="mt-2 block text-muted-foreground">
              بروزرسانی امروز ۱۰:۲۰
            </small>
            <div className="my-4 border-t border-border" />
            <p className="leading-7">
              ۳٬۹۴۰ مشتری
              <br />
              ۳۴۰ سرنخ
              <br />
              ۱۲۶ مورد محدودیت ارسال
            </p>
          </div>
        </Card>
      </div>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl text-right" dir="rtl">
          <DialogTitle>سگمنت جدید</DialogTitle>
          <DialogDescription>
            مشخصات سگمنت را وارد کنید؛ قواعد آن در سازنده بالای فهرست قابل تنظیم
            است.
          </DialogDescription>
          <form
            className="mt-5 grid gap-4 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (segmentName.trim().length < 3) {
                onNotice('نام سگمنت باید حداقل ۳ نویسه باشد.', 'warning');
                return;
              }
              const typeLabel = segmentType === 'dynamic' ? 'پویا' : 'دستی';
              const ownerLabel =
                segmentOwner === 'marketing'
                  ? 'تیم مارکتینگ'
                  : segmentOwner === 'sales'
                    ? 'تیم فروش'
                    : 'سیستم';
              const statusLabel =
                segmentStatus === 'active' ? 'فعال' : 'پیش‌نویس';
              onCreate({
                id: `preview-segment-${Date.now()}`,
                cells: [
                  segmentName.trim(),
                  typeLabel,
                  '۰',
                  '۰',
                  'اکنون',
                  ownerLabel,
                  statusLabel,
                ],
                occurredAt: '2026-09-05',
                statusIndex: 6,
              });
              onNotice(`سگمنت «${segmentName.trim()}» ایجاد شد.`);
              setDialogOpen(false);
              setSegmentName('');
            }}
          >
            <FormField id="new-segment-name" label="نام سگمنت" required>
              <Input
                autoFocus
                id="new-segment-name"
                onChange={(event) => setSegmentName(event.target.value)}
                placeholder="مثلاً مشتریان سفرهای پاییزی"
                value={segmentName}
              />
            </FormField>
            <FormField id="new-segment-type" label="نوع سگمنت" required>
              <SimpleSelect
                ariaLabel="نوع سگمنت جدید"
                onChange={setSegmentType}
                options={[
                  ['dynamic', 'پویا'],
                  ['manual', 'دستی'],
                ]}
                value={segmentType}
              />
            </FormField>
            <FormField id="new-segment-owner" label="مالک" required>
              <SimpleSelect
                ariaLabel="مالک سگمنت جدید"
                onChange={setSegmentOwner}
                options={[
                  ['marketing', 'تیم مارکتینگ'],
                  ['sales', 'تیم فروش'],
                  ['system', 'سیستم'],
                ]}
                value={segmentOwner}
              />
            </FormField>
            <FormField id="new-segment-status" label="وضعیت" required>
              <SimpleSelect
                ariaLabel="وضعیت سگمنت جدید"
                onChange={setSegmentStatus}
                options={[
                  ['active', 'فعال'],
                  ['draft', 'پیش‌نویس'],
                ]}
                value={segmentStatus}
              />
            </FormField>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button
                onClick={() => setDialogOpen(false)}
                type="button"
                variant="outline"
              >
                انصراف
              </Button>
              <Button type="submit">
                <Save aria-hidden="true" className="size-4" /> ذخیره سگمنت
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

const segmentRows: readonly PreviewRow[] = [
  {
    id: 'preview-segment-europe',
    cells: [
      'علاقه‌مندان اروپا',
      'پویا',
      '۱۲٬۸۴۰',
      '۳',
      'امروز ۱۰:۲۰',
      'مریم احمدی',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-segment-vip',
    cells: [
      'مشتریان VIP',
      'پویا',
      '۲٬۴۸۰',
      '۲',
      'امروز ۰۹:۱۰',
      'سیستم',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-segment-exhibition',
    cells: [
      'بازدیدکنندگان نمایشگاه',
      'دستی',
      '۸۴۰',
      '۱',
      'دیروز',
      'علی رضایی',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-segment-inactive',
    cells: [
      'بدون خرید در ۱۲ ماه',
      'پویا',
      '۶٬۲۲۰',
      '۰',
      'امروز ۰۸:۴۰',
      'سیستم',
      'فعال',
    ],
    statusIndex: 6,
  },
];

interface ScoringRule {
  id: string;
  label: string;
  score: number;
  polarity: 'positive' | 'negative';
  active: boolean;
}

const initialScoringRules: readonly ScoringRule[] = [
  {
    id: 'form-completed',
    label: 'تکمیل فرم درخواست سفر',
    score: 20,
    polarity: 'positive',
    active: true,
  },
  {
    id: 'price-viewed',
    label: 'بازدید صفحه قیمت بیش از ۲ بار',
    score: 12,
    polarity: 'positive',
    active: true,
  },
  {
    id: 'email-opened',
    label: 'بازکردن ایمیل کمپین',
    score: 5,
    polarity: 'positive',
    active: true,
  },
  {
    id: 'short-link-clicked',
    label: 'کلیک روی لینک کوتاه',
    score: 8,
    polarity: 'positive',
    active: true,
  },
  {
    id: 'no-response',
    label: 'عدم پاسخ در ۳ پیگیری',
    score: 15,
    polarity: 'negative',
    active: true,
  },
  {
    id: 'channel-unsubscribed',
    label: 'لغو رضایت کانال',
    score: 30,
    polarity: 'negative',
    active: true,
  },
  {
    id: 'invalid-phone',
    label: 'شماره تماس نامعتبر',
    score: 50,
    polarity: 'negative',
    active: true,
  },
  {
    id: 'inactive-90-days',
    label: 'بدون تعامل در ۹۰ روز',
    score: 20,
    polarity: 'negative',
    active: true,
  },
];

function LeadScoringPage({ onNotice }: { onNotice: NoticeHandler }) {
  const [rules, setRules] = useState<ScoringRule[]>(() => [
    ...initialScoringRules,
  ]);
  const [editor, setEditor] = useState<{
    open: boolean;
    id?: string;
    label: string;
    score: string;
    polarity: ScoringRule['polarity'];
  }>({ open: false, label: '', score: '10', polarity: 'positive' });
  const openEditor = (polarity: ScoringRule['polarity'], rule?: ScoringRule) =>
    setEditor({
      open: true,
      ...(rule ? { id: rule.id } : {}),
      label: rule?.label ?? '',
      score: String(rule?.score ?? 10),
      polarity,
    });
  const scoringGroups = [
    ['positive', 'قواعد امتیاز مثبت'],
    ['negative', 'قواعد امتیاز منفی'],
  ] as const;
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        {scoringGroups.map(([polarity, title]) => (
          <Panel
            actions={
              <Button
                onClick={() => openEditor(polarity)}
                size="sm"
                variant="outline"
              >
                <Plus aria-hidden="true" className="size-4" /> قانون جدید
              </Button>
            }
            key={polarity}
            title={title}
          >
            <div className="grid gap-3 p-4">
              {rules
                .filter((rule) => rule.polarity === polarity)
                .map((rule) => (
                  <div
                    className={cn(
                      'flex items-center justify-between gap-3 rounded-xl border border-border p-4 transition',
                      !rule.active && 'opacity-55',
                    )}
                    key={rule.id}
                  >
                    <button
                      className="min-w-0 flex-1 text-right"
                      onClick={() => openEditor(polarity, rule)}
                      type="button"
                    >
                      <span className="font-bold">{rule.label}</span>
                      <strong
                        className={cn(
                          'me-3 whitespace-nowrap',
                          polarity === 'negative'
                            ? 'text-destructive'
                            : 'text-emerald-700',
                        )}
                      >
                        {polarity === 'negative' ? '−' : '+'}
                        {rule.score.toLocaleString('fa-IR')} امتیاز
                      </strong>
                    </button>
                    <div className="flex gap-1">
                      <Button
                        aria-label={`ویرایش قانون ${rule.label}`}
                        onClick={() => openEditor(polarity, rule)}
                        size="icon"
                        variant="outline"
                      >
                        <Pencil aria-hidden="true" className="size-4" />
                      </Button>
                      <Button
                        aria-label={
                          rule.active
                            ? `غیرفعال‌سازی قانون ${rule.label}`
                            : `فعال‌سازی قانون ${rule.label}`
                        }
                        className={cn(
                          rule.active
                            ? 'border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive'
                            : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50',
                        )}
                        onClick={() => {
                          setRules((items) =>
                            items.map((item) =>
                              item.id === rule.id
                                ? { ...item, active: !item.active }
                                : item,
                            ),
                          );
                          onNotice(
                            rule.active
                              ? `قانون «${rule.label}» غیرفعال شد.`
                              : `قانون «${rule.label}» فعال شد.`,
                          );
                        }}
                        size="icon"
                        variant="outline"
                      >
                        <Power aria-hidden="true" className="size-4" />
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
          </Panel>
        ))}
      </div>
      <Dialog
        open={editor.open}
        onOpenChange={(open) => setEditor((current) => ({ ...current, open }))}
      >
        <DialogContent className="max-w-xl text-right" dir="rtl">
          <DialogTitle>{editor.id ? 'ویرایش قانون' : 'قانون جدید'}</DialogTitle>
          <DialogDescription>
            شرط و میزان امتیاز را مشخص کنید؛ تغییر بلافاصله در فهرست اعمال
            می‌شود.
          </DialogDescription>
          <form
            className="mt-5 grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const score = Number(editor.score);
              if (
                editor.label.trim().length < 3 ||
                !Number.isFinite(score) ||
                score <= 0
              ) {
                onNotice(
                  'عنوان قانون و امتیاز مثبت معتبر وارد کنید.',
                  'warning',
                );
                return;
              }
              if (editor.id) {
                setRules((items) =>
                  items.map((item) =>
                    item.id === editor.id
                      ? {
                          ...item,
                          label: editor.label.trim(),
                          score,
                          polarity: editor.polarity,
                        }
                      : item,
                  ),
                );
              } else {
                setRules((items) => [
                  ...items,
                  {
                    id: `rule-${Date.now()}`,
                    label: editor.label.trim(),
                    score,
                    polarity: editor.polarity,
                    active: true,
                  },
                ]);
              }
              onNotice(
                editor.id
                  ? 'قانون امتیازدهی ویرایش شد.'
                  : 'قانون امتیازدهی ایجاد شد.',
              );
              setEditor((current) => ({ ...current, open: false }));
            }}
          >
            <FormField id="scoring-rule-label" label="شرط قانون" required>
              <Input
                autoFocus
                id="scoring-rule-label"
                onChange={(event) =>
                  setEditor((current) => ({
                    ...current,
                    label: event.target.value,
                  }))
                }
                placeholder="مثلاً مشاهده صفحه پیشنهاد"
                value={editor.label}
              />
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="scoring-rule-polarity" label="نوع امتیاز" required>
                <SimpleSelect
                  ariaLabel="نوع امتیاز قانون"
                  onChange={(value) =>
                    setEditor((current) => ({
                      ...current,
                      polarity: value as ScoringRule['polarity'],
                    }))
                  }
                  options={[
                    ['positive', 'مثبت'],
                    ['negative', 'منفی'],
                  ]}
                  value={editor.polarity}
                />
              </FormField>
              <FormField id="scoring-rule-score" label="مقدار امتیاز" required>
                <Input
                  dir="ltr"
                  id="scoring-rule-score"
                  min="1"
                  onChange={(event) =>
                    setEditor((current) => ({
                      ...current,
                      score: event.target.value,
                    }))
                  }
                  type="number"
                  value={editor.score}
                />
              </FormField>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                onClick={() =>
                  setEditor((current) => ({ ...current, open: false }))
                }
                type="button"
                variant="outline"
              >
                انصراف
              </Button>
              <Button type="submit">
                <Save aria-hidden="true" className="size-4" /> ذخیره قانون
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

type AudienceInputKind = 'campaign-audience' | 'source';

function AudienceInputDialog({
  kind,
  open,
  onOpenChange,
  onCreate,
  onNotice,
}: {
  kind: AudienceInputKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (row: PreviewRow) => void;
  onNotice: NoticeHandler;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState(
    kind === 'campaign-audience' ? 'segment' : 'search',
  );
  const [campaign, setCampaign] = useState('europe');
  const [source, setSource] = useState('customers');
  const [memberCount, setMemberCount] = useState('1000');
  const [utmSource, setUtmSource] = useState('google');
  const [utmMedium, setUtmMedium] = useState('cpc');
  const [attributionWindow, setAttributionWindow] = useState('30');
  const [status, setStatus] = useState('active');
  const isCampaignAudience = kind === 'campaign-audience';
  const campaignLabels: Record<string, string> = {
    europe: 'جشنواره تابستان اروپا',
    istanbul: 'پرواز استانبول',
    dubai: 'هتل‌های دبی',
    corporate: 'کمپین سازمانی پاییز',
  };
  const statusLabel = status === 'active' ? 'فعال' : 'پیش‌نویس';

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-3xl text-right" dir="rtl">
        <DialogTitle>
          {isCampaignAudience ? 'افزودن مخاطبان کمپین' : 'افزودن منبع ورود'}
        </DialogTitle>
        <form
          className="mt-5 grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim().length < 3) {
              onNotice('نام باید حداقل ۳ نویسه باشد.', 'warning');
              return;
            }
            if (isCampaignAudience) {
              const count = Number(memberCount);
              if (!Number.isFinite(count) || count < 1) {
                onNotice('تعداد برآوردی مخاطبان را درست وارد کنید.', 'warning');
                return;
              }
              const typeLabels: Record<string, string> = {
                segment: 'سگمنت پویا',
                corporate: 'سازمانی',
                partner: 'آژانس همکار',
              };
              const sourceLabels: Record<string, string> = {
                customers: 'مشتریان',
                organizations: 'مشتریان سازمانی',
                marketing: 'سگمنت مارکتینگ',
              };
              onCreate({
                id: `preview-campaign-audience-${Date.now()}`,
                cells: [
                  name.trim(),
                  typeLabels[type] ?? type,
                  campaignLabels[campaign] ?? campaign,
                  count.toLocaleString('fa-IR'),
                  sourceLabels[source] ?? source,
                  'اکنون',
                  statusLabel,
                ],
                occurredAt: '2026-09-05',
                statusIndex: 6,
              });
              onNotice(`گروه مخاطبان «${name.trim()}» به کمپین افزوده شد.`);
            } else {
              if (utmSource.trim().length < 2 || utmMedium.trim().length < 2) {
                onNotice('منبع و رسانه رهگیری را کامل وارد کنید.', 'warning');
                return;
              }
              const typeLabels: Record<string, string> = {
                search: 'جست‌وجوی پولی',
                social: 'شبکه اجتماعی',
                referral: 'معرفی',
                event: 'رویداد و نمایشگاه',
                direct: 'ورود مستقیم',
              };
              onCreate({
                id: `preview-source-${Date.now()}`,
                cells: [
                  name.trim(),
                  typeLabels[type] ?? type,
                  utmSource.trim(),
                  utmMedium.trim(),
                  campaignLabels[campaign] ?? campaign,
                  `${Number(attributionWindow).toLocaleString('fa-IR')} روز`,
                  statusLabel,
                ],
                occurredAt: '2026-09-05',
                statusIndex: 6,
              });
              onNotice(`منبع ورود «${name.trim()}» افزوده شد.`);
            }
            onOpenChange(false);
          }}
        >
          <FormField
            id={`${kind}-name`}
            label={isCampaignAudience ? 'نام گروه مخاطبان' : 'نام منبع'}
            required
          >
            <Input
              autoFocus
              id={`${kind}-name`}
              minLength={3}
              onChange={(event) => setName(event.target.value)}
              placeholder={
                isCampaignAudience
                  ? 'مثلاً علاقه‌مندان سفر پاییزی'
                  : 'مثلاً تبلیغات جست‌وجوی پاییز'
              }
              required
              value={name}
            />
          </FormField>
          <FormField
            id={`${kind}-type`}
            label={isCampaignAudience ? 'نوع مخاطب' : 'نوع کانال'}
            required
          >
            <SimpleSelect
              ariaLabel={isCampaignAudience ? 'نوع مخاطب' : 'نوع کانال ورودی'}
              onChange={setType}
              options={
                isCampaignAudience
                  ? [
                      ['segment', 'سگمنت پویا'],
                      ['corporate', 'مخاطب سازمانی'],
                      ['partner', 'آژانس همکار'],
                    ]
                  : [
                      ['search', 'جست‌وجوی پولی'],
                      ['social', 'شبکه اجتماعی'],
                      ['referral', 'معرفی'],
                      ['event', 'رویداد و نمایشگاه'],
                      ['direct', 'ورود مستقیم'],
                    ]
              }
              value={type}
            />
          </FormField>
          <FormField id={`${kind}-campaign`} label="کمپین مرتبط" required>
            <SimpleSelect
              ariaLabel="کمپین مرتبط"
              onChange={setCampaign}
              options={[
                ['europe', 'جشنواره تابستان اروپا'],
                ['istanbul', 'پرواز استانبول'],
                ['dubai', 'هتل‌های دبی'],
                ['corporate', 'کمپین سازمانی پاییز'],
              ]}
              value={campaign}
            />
          </FormField>
          {isCampaignAudience ? (
            <>
              <FormField
                id="campaign-audience-source"
                label="منبع داده"
                required
              >
                <SimpleSelect
                  ariaLabel="منبع داده مخاطبان"
                  onChange={setSource}
                  options={[
                    ['customers', 'مشتریان'],
                    ['organizations', 'مشتریان سازمانی'],
                    ['marketing', 'سگمنت مارکتینگ'],
                  ]}
                  value={source}
                />
              </FormField>
              <FormField
                id="campaign-audience-count"
                label="تعداد برآوردی"
                required
              >
                <Input
                  dir="ltr"
                  id="campaign-audience-count"
                  min="1"
                  onChange={(event) => setMemberCount(event.target.value)}
                  required
                  type="number"
                  value={memberCount}
                />
              </FormField>
            </>
          ) : (
            <>
              <FormField id="source-utm-source" label="منبع رهگیری" required>
                <Input
                  dir="ltr"
                  id="source-utm-source"
                  onChange={(event) => setUtmSource(event.target.value)}
                  required
                  value={utmSource}
                />
              </FormField>
              <FormField id="source-utm-medium" label="رسانه رهگیری" required>
                <Input
                  dir="ltr"
                  id="source-utm-medium"
                  onChange={(event) => setUtmMedium(event.target.value)}
                  required
                  value={utmMedium}
                />
              </FormField>
              <FormField
                id="source-attribution-window"
                label="پنجره انتساب (روز)"
                required
              >
                <Input
                  dir="ltr"
                  id="source-attribution-window"
                  min="1"
                  onChange={(event) => setAttributionWindow(event.target.value)}
                  required
                  type="number"
                  value={attributionWindow}
                />
              </FormField>
            </>
          )}
          <FormField id={`${kind}-status`} label="وضعیت" required>
            <SimpleSelect
              ariaLabel="وضعیت رکورد"
              onChange={setStatus}
              options={[
                ['active', 'فعال'],
                ['draft', 'پیش‌نویس'],
              ]}
              value={status}
            />
          </FormField>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              انصراف
            </Button>
            <Button type="submit">
              <Save aria-hidden="true" className="size-4" /> ذخیره
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const sourceRows: readonly PreviewRow[] = [
  {
    id: 'preview-source-google',
    cells: [
      'جست‌وجوی گوگل اروپا',
      'جست‌وجوی پولی',
      'google',
      'cpc',
      'جشنواره تابستان اروپا',
      '۳۰ روز',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-source-instagram',
    cells: [
      'اینستاگرام هتل دبی',
      'شبکه اجتماعی',
      'instagram',
      'social',
      'هتل‌های دبی',
      '۱۴ روز',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-source-exhibition',
    cells: [
      'نمایشگاه گردشگری',
      'رویداد و نمایشگاه',
      'tourism-expo',
      'offline',
      'کمپین سازمانی پاییز',
      '۶۰ روز',
      'فعال',
    ],
    statusIndex: 6,
  },
];

function AudiencePage({
  tab,
  onOpen,
  onNotice,
}: {
  tab: string;
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
}) {
  const [createdSegments, setCreatedSegments] = useState<PreviewRow[]>([]);
  const [createdCampaignAudiences, setCreatedCampaignAudiences] = useState<
    PreviewRow[]
  >([]);
  const [createdSources, setCreatedSources] = useState<PreviewRow[]>([]);
  const [inputKind, setInputKind] = useState<AudienceInputKind | null>(null);
  if (tab === 'segments') {
    return (
      <div className="grid gap-5">
        <SegmentBuilder
          onCreate={(row) => setCreatedSegments((items) => [row, ...items])}
          onNotice={onNotice}
        />
        <PreviewTable
          columns={[
            'نام سگمنت',
            'نوع',
            'تعداد اعضا',
            'کمپین فعال',
            'آخرین بروزرسانی',
            'مالک',
            'وضعیت',
          ]}
          onNotice={onNotice}
          onOpen={onOpen}
          rows={[...createdSegments, ...segmentRows]}
          section="audiences"
          tab={tab}
          title="فهرست سگمنت‌ها"
          totalLabel="۴ نمونه از ۳۴ سگمنت"
        />
      </div>
    );
  }
  if (tab === 'leads') {
    return (
      <div className="grid gap-5">
        <MetricGrid
          metrics={[
            { label: 'سرنخ جدید', value: '۱٬۸۴۲', icon: Target },
            {
              label: 'بدون پیگیری',
              value: '۲۱۸',
              icon: AlertTriangle,
              tone: 'rose',
            },
            {
              label: 'واجد شرایط',
              value: '۷۴۲',
              icon: CheckCircle2,
              tone: 'emerald',
            },
            {
              label: 'تبدیل‌شده',
              value: '۳۲۸',
              icon: BarChart3,
              tone: 'violet',
            },
          ]}
        />
        <PreviewTable
          columns={[
            'نام',
            'تلفن',
            'منبع ورود',
            'کمپین',
            'امتیاز',
            'وضعیت',
            'کارشناس فروش',
            'آخرین پیگیری',
          ]}
          onNotice={onNotice}
          onOpen={onOpen}
          rows={[
            {
              id: 'preview-lead-sara',
              cells: [
                'سارا محمدی',
                '۰۹۱۲•••۴۲۱۸',
                'فرم اروپا',
                'تابستان اروپا',
                '۸۷',
                'واجد شرایط',
                'علی رضایی',
                'امروز ۱۰:۱۲',
              ],
              statusIndex: 5,
            },
            {
              id: 'preview-lead-reza',
              cells: [
                'رضا کریمی',
                '۰۹۳۵•••۸۲۴۰',
                'تبلیغ گوگل',
                'پرواز استانبول',
                '۷۲',
                'درحال پیگیری',
                'مینا موسوی',
                'دیروز ۱۶:۴۰',
              ],
              statusIndex: 5,
            },
            {
              id: 'preview-lead-maryam',
              cells: [
                'مریم شریفی',
                '۰۹۱۰•••۱۲۹۴',
                'صفحه فرود',
                'هتل دبی',
                '۴۸',
                'جدید',
                'تخصیص‌نیافته',
                '۲ روز پیش',
              ],
              statusIndex: 5,
            },
          ]}
          section="audiences"
          tab={tab}
          title="سرنخ‌های مارکتینگ"
          totalLabel="۳ نمونه از ۱٬۸۴۲ سرنخ"
        />
      </div>
    );
  }
  if (tab === 'scoring') {
    return <LeadScoringPage onNotice={onNotice} />;
  }
  if (tab === 'sources') {
    return (
      <div className="grid gap-5">
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="منابع ورود سرنخ" description="۳۰ روز اخیر">
            <ProgressRows
              rows={[
                ['جستجوی گوگل', 86, '۳۴٪'],
                ['کمپین پیامک', 62, '۲۵٪'],
                ['شبکه اجتماعی', 48, '۱۹٪'],
                ['معرفی', 31, '۱۲٪'],
              ]}
            />
          </Panel>
          <Panel title="اولین و آخرین منبع">
            <dl className="p-5">
              {[
                ['سرنخ‌های چندمنبعی', '۳۸٪'],
                ['تغییر منبع تا تبدیل', '۲۱٪'],
                ['میانگین نقاط تماس', '۳.۴'],
                ['منبع بدون UTM', '۶٪'],
              ].map(([label, value]) => (
                <div
                  className="flex justify-between border-b border-dashed border-border py-3 last:border-0"
                  key={label}
                >
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-black">{value}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
        <PreviewTable
          columns={[
            'نام منبع',
            'نوع کانال',
            'UTM Source',
            'UTM Medium',
            'کمپین پیش‌فرض',
            'پنجره انتساب',
            'وضعیت',
          ]}
          headerActions={
            <Button onClick={() => setInputKind('source')} size="sm">
              <Plus aria-hidden="true" className="size-4" /> افزودن منبع ورود
            </Button>
          }
          onNotice={onNotice}
          onOpen={onOpen}
          rows={[...createdSources, ...sourceRows]}
          section="audiences"
          tab={tab}
          title="فهرست منابع ورود"
          totalLabel="۳ نمونه مرجع"
        />
        {inputKind === 'source' ? (
          <AudienceInputDialog
            kind="source"
            onCreate={(row) => setCreatedSources((items) => [row, ...items])}
            onNotice={onNotice}
            onOpenChange={(open) => {
              if (!open) setInputKind(null);
            }}
            open
          />
        ) : null}
      </div>
    );
  }
  return (
    <>
      <PreviewTable
        columns={[
          'نام',
          'نوع',
          'کمپین / سازمان',
          'تعداد',
          'منبع',
          'آخرین تغییر',
          'وضعیت',
        ]}
        headerActions={
          <Button onClick={() => setInputKind('campaign-audience')} size="sm">
            <Plus aria-hidden="true" className="size-4" /> افزودن مخاطبان کمپین
          </Button>
        }
        onNotice={onNotice}
        onOpen={onOpen}
        rows={[
          ...createdCampaignAudiences,
          {
            id: 'preview-campaign-audience-agencies',
            cells: [
              'گروه آژانس‌های همکار',
              'آژانس‌ها',
              'کمپین سازمانی پاییز',
              '۳۴۲',
              'آژانس‌ها و سازمان‌ها',
              'امروز',
              'فعال',
            ],
            statusIndex: 6,
          },
          {
            id: 'preview-campaign-audience-pars',
            cells: [
              'کارکنان شرکت پارس',
              'سازمانی',
              'پیشنهاد سفر شرکتی',
              '۱٬۲۸۰',
              'مشتریان سازمانی',
              'دیروز',
              'فعال',
            ],
            statusIndex: 6,
          },
          {
            id: 'preview-campaign-audience-europe',
            cells: [
              'مشتریان تور اروپا',
              'مشتریان',
              'تابستان اروپا',
              '۱۲٬۸۴۰',
              'مشتریان',
              'امروز',
              'فعال',
            ],
            statusIndex: 6,
          },
        ]}
        section="audiences"
        tab={tab}
        title="مخاطبان کمپین‌ها"
        totalLabel="۳ نمونه از ۱۸ گروه"
      />
      {inputKind === 'campaign-audience' ? (
        <AudienceInputDialog
          kind="campaign-audience"
          onCreate={(row) =>
            setCreatedCampaignAudiences((items) => [row, ...items])
          }
          onNotice={onNotice}
          onOpenChange={(open) => {
            if (!open) setInputKind(null);
          }}
          open
        />
      ) : null}
    </>
  );
}

function CommunicationChannelOption({
  checked,
  id,
  icon: Icon,
  label,
  onChange,
}: {
  checked: boolean;
  id: string;
  icon: LucideIcon;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3 transition hover:bg-muted/30">
      <Icon aria-hidden="true" className="size-5 text-primary" />
      <Checkbox
        aria-label={label}
        checked={checked}
        id={id}
        onCheckedChange={(value) => onChange(value === true)}
      />
      <label className="cursor-pointer font-bold" htmlFor={id}>
        {label}
      </label>
    </div>
  );
}

function MessageComposer({ onNotice }: { onNotice: NoticeHandler }) {
  const [message, setMessage] = useState(
    'تا ۳۱ شهریور، سفر اروپا را با نرخ ویژه رزرو کنید. مشاهده پیشنهادها: {{short_link}}',
  );
  const [campaign, setCampaign] = useState('europe');
  const [audience, setAudience] = useState('europe-fans');
  const [template, setTemplate] = useState('wave-2');
  const [sendMode, setSendMode] = useState('now');
  const [scheduledDate, setScheduledDate] = useState('2026-09-12');
  const [channels, setChannels] = useState({
    sms: true,
    email: false,
    whatsapp: false,
    push: false,
  });
  const toggleChannel = (key: keyof typeof channels, value: boolean) =>
    setChannels((current) => ({ ...current, [key]: value }));
  const selectedChannelCount = Object.values(channels).filter(Boolean).length;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <Card className="p-5">
        <h3 className="text-lg font-black">ارسال پیام</h3>
        <form
          className="mt-5 grid gap-4 md:grid-cols-2"
          id="marketing-message-composer"
          onSubmit={(event) => {
            event.preventDefault();
            if (!selectedChannelCount) {
              onNotice('حداقل یک کانال برای ارسال انتخاب کنید.', 'warning');
              return;
            }
            if (!message.trim()) {
              onNotice('متن پیام را وارد کنید.', 'warning');
              return;
            }
            if (sendMode === 'scheduled' && !scheduledDate) {
              onNotice('تاریخ ارسال را انتخاب کنید.', 'warning');
              return;
            }
            onNotice(
              sendMode === 'scheduled'
                ? `پیام برای تاریخ ${scheduledDate} زمان‌بندی شد.`
                : 'نیت ارسال پیام ثبت شد.',
            );
          }}
        >
          <FormField id="message-campaign" label="کمپین" required>
            <SimpleSelect
              ariaLabel="انتخاب کمپین پیام"
              onChange={setCampaign}
              options={[
                ['europe', 'جشنواره تابستان اروپا'],
                ['istanbul', 'پرواز استانبول شهریور'],
                ['dubai', 'هتل‌های دبی پاییز'],
              ]}
              value={campaign}
            />
          </FormField>
          <FormField id="message-audience" label="مخاطبان" required>
            <SimpleSelect
              ariaLabel="انتخاب مخاطبان پیام"
              onChange={setAudience}
              options={[
                ['europe-fans', 'علاقه‌مندان اروپا · ۱۲٬۸۴۰'],
                ['vip', 'مشتریان VIP · ۲٬۴۸۰'],
                ['inactive', 'مشتریان غیرفعال · ۶٬۳۲۰'],
              ]}
              value={audience}
            />
          </FormField>
          <div className="grid gap-2 md:col-span-2">
            <span className="text-sm font-bold">کانال‌ها</span>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              <CommunicationChannelOption
                checked={channels.sms}
                id="communication-channel-sms"
                icon={Phone}
                label="پیامک"
                onChange={(value) => toggleChannel('sms', value)}
              />
              <CommunicationChannelOption
                checked={channels.email}
                id="communication-channel-email"
                icon={Mail}
                label="ایمیل"
                onChange={(value) => toggleChannel('email', value)}
              />
              <CommunicationChannelOption
                checked={channels.whatsapp}
                id="communication-channel-whatsapp"
                icon={MessageCircle}
                label="واتساپ"
                onChange={(value) => toggleChannel('whatsapp', value)}
              />
              <CommunicationChannelOption
                checked={channels.push}
                id="communication-channel-push"
                icon={BellRing}
                label="پوش"
                onChange={(value) => toggleChannel('push', value)}
              />
            </div>
          </div>
          <FormField id="message-template" label="قالب پیام" required>
            <SimpleSelect
              ariaLabel="انتخاب قالب پیام"
              onChange={setTemplate}
              options={[
                ['wave-2', 'اروپا — موج دوم'],
                ['flight-reminder', 'یادآوری پرواز'],
                ['hotel-offer', 'پیشنهاد هتل دبی'],
              ]}
              value={template}
            />
          </FormField>
          <FormField id="message-mode" label="روش ارسال" required>
            <SimpleSelect
              ariaLabel="روش ارسال"
              onChange={setSendMode}
              options={[
                ['now', 'ارسال فوری'],
                ['scheduled', 'زمان‌بندی'],
              ]}
              value={sendMode}
            />
          </FormField>
          {sendMode === 'scheduled' ? (
            <FormField id="message-date" label="تاریخ ارسال" required>
              <DatePicker
                id="message-date"
                onChange={setScheduledDate}
                value={scheduledDate}
              />
            </FormField>
          ) : null}
          <div className="md:col-span-2">
            <FormField id="message-body" label="متن پیام" required>
              <Textarea
                id="message-body"
                onChange={(event) => setMessage(event.target.value)}
                rows={6}
                value={message}
              />
            </FormField>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-border pt-4 md:col-span-2">
            <Button
              onClick={() => onNotice('پیش‌نویس پیام ذخیره شد.')}
              type="button"
              variant="outline"
            >
              <Save aria-hidden="true" className="size-4" /> ذخیره پیش‌نویس
            </Button>
            <Button
              onClick={() => onNotice('پیش‌نمایش پیام بروزرسانی شد.', 'info')}
              type="button"
              variant="outline"
            >
              <Eye aria-hidden="true" className="size-4" /> پیش‌نمایش
            </Button>
          </div>
        </form>
      </Card>
      <Card className="bg-slate-100 p-5 dark:bg-slate-950">
        <p className="text-center text-sm text-muted-foreground">
          پیش‌نمایش پیام
        </p>
        <div className="mt-5 rounded-2xl rounded-br-sm bg-emerald-100 p-4 text-sm leading-7 text-emerald-950 shadow-sm dark:bg-emerald-950 dark:text-emerald-100">
          <strong>نیایش سیر</strong>
          <p className="mt-2 whitespace-pre-wrap">
            {message.replace('{{short_link}}', 'nys.ir/eu25')}
          </p>
          <small className="mt-2 block text-emerald-700 dark:text-emerald-300">
            {selectedChannelCount.toLocaleString('fa-IR')} کانال انتخاب‌شده
          </small>
        </div>
      </Card>
    </div>
  );
}

const scheduledCommunicationRows: readonly PreviewRow[] = [
  {
    id: 'preview-communication-scheduled-europe',
    cells: [
      'یادآوری جشنواره اروپا',
      'جشنواره تابستان اروپا',
      'پیامک',
      '۱۲٬۸۴۰',
      '۱۴۰۵/۰۶/۱۴ · ۱۰:۰۰',
      'اروپا — موج دوم',
      'زمان‌بندی‌شده',
    ],
    occurredAt: '2026-09-05',
    statusIndex: 6,
  },
  {
    id: 'preview-communication-scheduled-dubai',
    cells: [
      'پیشنهاد اقامت دبی',
      'هتل‌های دبی پاییز',
      'ایمیل',
      '۸٬۲۱۰',
      '۱۴۰۵/۰۶/۱۶ · ۱۲:۳۰',
      'پیشنهاد هتل دبی',
      'زمان‌بندی‌شده',
    ],
    occurredAt: '2026-09-07',
    statusIndex: 6,
  },
  {
    id: 'preview-communication-scheduled-retention',
    cells: [
      'بازگشت مشتری غیرفعال',
      'فعال‌سازی مجدد',
      'پوش',
      '۶٬۳۲۰',
      '۱۴۰۵/۰۶/۲۰ · ۱۸:۰۰',
      'بازگشت دوباره',
      'در انتظار تأیید',
    ],
    occurredAt: '2026-09-11',
    statusIndex: 6,
  },
];

const communicationHistoryRows: readonly PreviewRow[] = [
  {
    id: 'preview-communication-history-europe',
    cells: [
      'موج اول جشنواره اروپا',
      'پیامک',
      '۲۲٬۴۸۰',
      '۲۱٬۹۸۴',
      '۴۹۶',
      '۱٬۸۴۲',
      '۱۴۰۵/۰۶/۰۵ · ۱۰:۰۰',
      'پایان‌یافته',
    ],
    occurredAt: '2026-08-27',
    statusIndex: 7,
  },
  {
    id: 'preview-communication-history-istanbul',
    cells: [
      'یادآوری پرواز استانبول',
      'پوش',
      '۹٬۸۴۰',
      '۹٬۶۸۲',
      '۱۵۸',
      '۸۶۴',
      '۱۴۰۵/۰۶/۰۴ · ۱۸:۳۰',
      'پایان‌یافته',
    ],
    occurredAt: '2026-08-26',
    statusIndex: 7,
  },
  {
    id: 'preview-communication-history-survey',
    cells: [
      'نظرسنجی پس از سفر',
      'ایمیل',
      '۴٬۲۴۰',
      '۴٬۰۸۸',
      '۱۵۲',
      '۵۱۲',
      '۱۴۰۵/۰۶/۰۲ · ۰۹:۱۵',
      'پایان‌یافته',
    ],
    occurredAt: '2026-08-24',
    statusIndex: 7,
  },
];

const communicationTemplateRows: readonly PreviewRow[] = [
  {
    id: 'preview-template-europe',
    cells: [
      'اروپا — موج دوم',
      'پیامک',
      'تا ۳۱ شهریور، سفر اروپا...',
      'نسخه ۳',
      'امروز',
      'تأییدشده',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-template-flight',
    cells: [
      'یادآوری پرواز',
      'پوش',
      'زمان پرواز شما نزدیک است...',
      'نسخه ۲',
      'دیروز',
      'تأییدشده',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-template-dubai',
    cells: [
      'پیشنهاد هتل دبی',
      'ایمیل',
      'اقامت ویژه در دبی',
      'نسخه ۴',
      '۳ روز پیش',
      'داخلی',
      'فعال',
    ],
    statusIndex: 6,
  },
];

function CommunicationsPage({
  tab,
  onOpen,
  onNotice,
}: {
  tab: string;
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
}) {
  if (tab === 'send') return <MessageComposer onNotice={onNotice} />;
  if (tab === 'templates') {
    return (
      <div className="grid gap-5">
        <MetricGrid
          metrics={[
            { label: 'همه قالب‌ها', value: '۶۸', icon: FileText },
            {
              label: 'تأییدشده',
              value: '۵۲',
              icon: CheckCircle2,
              tone: 'emerald',
            },
            {
              label: 'در انتظار تأیید',
              value: '۹',
              icon: Clock3,
              tone: 'amber',
            },
            { label: 'منقضی', value: '۷', icon: AlertTriangle, tone: 'rose' },
          ]}
        />
        <PreviewTable
          columns={[
            'نام قالب',
            'کانال',
            'موضوع / آغاز متن',
            'نسخه',
            'آخرین استفاده',
            'تأیید محتوا',
            'وضعیت',
          ]}
          onNotice={onNotice}
          onOpen={onOpen}
          rows={communicationTemplateRows}
          section="communications"
          tab={tab}
          title="قالب‌های پیام"
          totalLabel="۳ نمونه از ۶۸ قالب"
        />
      </div>
    );
  }
  const isScheduled = tab === 'scheduled';
  return (
    <div className="grid gap-5">
      <MetricGrid
        metrics={
          isScheduled
            ? [
                { label: 'در صف ارسال', value: '۱۷', icon: Clock3 },
                {
                  label: 'تأییدشده',
                  value: '۱۲',
                  icon: CheckCircle2,
                  tone: 'emerald',
                },
                {
                  label: 'در انتظار تأیید',
                  value: '۵',
                  icon: AlertTriangle,
                  tone: 'amber',
                },
                { label: 'کانال فعال', value: '۳', icon: Send, tone: 'violet' },
              ]
            : [
                { label: 'کل ارسال', value: '۱٫۲۸ میلیون', icon: Send },
                {
                  label: 'تحویل‌شده',
                  value: '۱٫۱۸ میلیون',
                  icon: CheckCircle2,
                  tone: 'emerald',
                },
                { label: 'کلیک', value: '۸۴٬۲۱۰', icon: Mail, tone: 'violet' },
                {
                  label: 'ناموفق',
                  value: '۳۱ هزار',
                  icon: AlertTriangle,
                  tone: 'rose',
                },
              ]
        }
      />
      <PreviewTable
        columns={
          isScheduled
            ? [
                'عنوان ارسال',
                'کمپین',
                'کانال',
                'مخاطبان',
                'زمان ارسال',
                'قالب',
                'وضعیت',
              ]
            : [
                'عنوان ارسال',
                'کانال',
                'مخاطبان',
                'تحویل‌شده',
                'ناموفق',
                'کلیک',
                'زمان',
                'وضعیت',
              ]
        }
        onNotice={onNotice}
        onOpen={onOpen}
        rows={
          isScheduled ? scheduledCommunicationRows : communicationHistoryRows
        }
        section="communications"
        tab={tab}
        title={isScheduled ? 'ارسال‌های زمان‌بندی‌شده' : 'تاریخچه ارسال‌ها'}
        totalLabel={isScheduled ? '۳ نمونه از ۱۷ ارسال' : '۳ نمونه از ۴۲ ارسال'}
      />
    </div>
  );
}

const contentTableRows = {
  forms: [
    {
      id: 'preview-form-europe',
      cells: [
        'درخواست مشاوره اروپا',
        'ثبت‌نام',
        'تابستان اروپا',
        'صفحه اروپا',
        '۱٬۸۴۲',
        '۶۸٪',
        'امروز ۱۰:۲۴',
        'منتشرشده',
      ],
      statusIndex: 7,
    },
    {
      id: 'preview-form-istanbul',
      cells: [
        'نظرسنجی سفر استانبول',
        'نظرسنجی',
        'پرواز استانبول',
        '—',
        '۶۴۸',
        '۵۴٪',
        'دیروز ۲۱:۱۰',
        'منتشرشده',
      ],
      statusIndex: 7,
    },
    {
      id: 'preview-form-nowruz',
      cells: [
        'پیش‌ثبت‌نام نوروز',
        'ثبت‌نام',
        'نوروز ۱۴۰۶',
        'نوروز زودهنگام',
        '۰',
        '—',
        '—',
        'پیش‌نویس',
      ],
      statusIndex: 7,
    },
  ],
  landing: [
    {
      id: 'preview-landing-europe',
      cells: [
        'تابستان اروپا',
        'travel.niyayesh.ir/europe',
        'تابستان اروپا',
        'درخواست مشاوره اروپا',
        '۳۸٬۴۲۰',
        '۴.۸٪',
        'امروز ۰۸:۰۰',
        'منتشرشده',
      ],
      statusIndex: 7,
    },
    {
      id: 'preview-landing-istanbul',
      cells: [
        'پرواز استانبول',
        'niyayesh.ir/istanbul',
        'پرواز استانبول',
        'فرم تماس سریع',
        '۲۴٬۸۸۰',
        '۳.۹٪',
        'دیروز',
        'منتشرشده',
      ],
      statusIndex: 7,
    },
    {
      id: 'preview-landing-nowruz',
      cells: [
        'نوروز ۱۴۰۶',
        'travel.niyayesh.ir/nowruz',
        'نوروز ۱۴۰۶',
        'پیش‌ثبت‌نام نوروز',
        '۰',
        '—',
        '—',
        'پیش‌نویس',
      ],
      statusIndex: 7,
    },
  ],
  links: [
    {
      id: 'preview-link-europe',
      cells: [
        'صفحه اروپا - پیامک',
        '/europe-summer',
        'sms / campaign',
        'nys.ir/eu25',
        'دانلود',
        '۱۸٬۴۲۰',
        '۱٬۲۸۴',
        'تابستان اروپا',
        'فعال',
      ],
      statusIndex: 8,
    },
    {
      id: 'preview-link-istanbul',
      cells: [
        'استانبول - پوش',
        '/istanbul-flight',
        'push / notification',
        'nys.ir/is25',
        'دانلود',
        '۹٬۸۴۰',
        '۴۸۶',
        'پرواز استانبول',
        'فعال',
      ],
      statusIndex: 8,
    },
    {
      id: 'preview-link-dubai',
      cells: [
        'هتل دبی - اینستاگرام',
        '/dubai-hotels',
        'instagram / social',
        'nys.ir/dbh',
        'دانلود',
        '۱۲٬۲۲۰',
        '۵۴۲',
        'هتل‌های دبی',
        'فعال',
      ],
      statusIndex: 8,
    },
  ],
} satisfies Record<string, readonly PreviewRow[]>;

const marketingAssetKinds = [
  ['campaign-banner', 'بنر کمپین'],
  ['brochure', 'بروشور'],
  ['catalog', 'کاتالوگ'],
  ['video', 'ویدئوی تبلیغاتی'],
  ['audio', 'فایل صوتی'],
  ['email-template', 'قالب ایمیل'],
  ['message-template', 'قالب پیام'],
  ['landing-asset', 'دارایی صفحه فرود'],
  ['brand-identity', 'لوگو و هویت بصری'],
  ['media-plan', 'برنامه رسانه‌ای'],
] as const;

const marketingBranches = [
  ['niyayesh-seir-sahar', 'نیایش سیر سحر'],
  ['jahan-bastan', 'جهان باستان'],
] as const;

export function MarketingAssetUploadDialog({
  open,
  options,
  submitting,
  error,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  options: DocumentOptionsResponseV1['data'];
  submitting: boolean;
  error: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (form: FormData) => Promise<boolean>;
}) {
  const brandTypes = options.documentTypes.filter(
    (type) => type.domain === 'BRAND',
  );
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [confidentialAccessCode, setConfidentialAccessCode] = useState('');
  const [assetKind, setAssetKind] = useState<string>(marketingAssetKinds[0][0]);
  const [marketingBranch, setMarketingBranch] = useState<string>(
    marketingBranches[0][0],
  );
  const documentTypeId =
    brandTypes.find((type) => type.code === 'BRAND_ASSET_TEMPLATE')?.id ??
    brandTypes[0]?.id ??
    '';
  const [categoryId, setCategoryId] = useState(
    options.categories.find((category) => category.code === 'BRAND_ASSETS')
      ?.id ??
      options.categories[0]?.id ??
      '',
  );
  const [ownerUserId, setOwnerUserId] = useState(
    options.currentUserId || options.owners[0]?.id || '',
  );
  const [validationError, setValidationError] = useState('');
  const selectedType = brandTypes.find((type) => type.id === documentTypeId);
  const selectedAssetKind = marketingAssetKinds.find(
    ([value]) => value === assetKind,
  );
  const selectedMarketingBranch = marketingBranches.find(
    ([value]) => value === marketingBranch,
  );
  const branchIndex = marketingBranches.findIndex(
    ([value]) => value === marketingBranch,
  );
  const branchId =
    options.branches[branchIndex]?.id ?? options.branches[0]?.id ?? '';

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className="max-h-[92dvh] max-w-3xl overflow-y-auto text-right"
        dir="rtl"
      >
        <DialogTitle>بارگذاری فایل محتوای مارکتینگ</DialogTitle>
        <DialogDescription>
          فایل پس از ثبت در کتابخانه محتوا، در «اسناد و فایل‌ها» نیز با دسته
          دارایی‌های برند ذخیره می‌شود.
        </DialogDescription>
        <form
          className="mt-5 grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!file) {
              setValidationError('ابتدا فایل را انتخاب کنید.');
              return;
            }
            if (title.trim().length < 2) {
              setValidationError('عنوان فایل را کامل وارد کنید.');
              return;
            }
            if (!documentTypeId || !categoryId || !branchId || !ownerUserId) {
              setValidationError('نوع سند، دسته‌بندی، شعبه و مالک الزامی است.');
              return;
            }
            const codeError = marketingDocumentCodeError(
              confidentialAccessCode,
            );
            if (codeError) {
              setValidationError(codeError);
              return;
            }
            const form = new FormData();
            form.set('file', file);
            form.set('title', title.trim());
            if (description.trim()) form.set('description', description.trim());
            form.set('documentTypeId', documentTypeId);
            form.set('categoryId', categoryId);
            form.set('branchId', branchId);
            form.set('ownerUserId', ownerUserId);
            appendMarketingConfidentialCode(form, confidentialAccessCode);
            form.set('sourceModule', 'marketing');
            form.set('sourceEntityType', 'content-asset');
            form.set(
              'sourceEntityId',
              `marketing-asset-${file.lastModified}-${file.size}`,
            );
            form.set(
              'sourceDisplayLabel',
              `${selectedAssetKind?.[1] ?? 'دارایی مارکتینگ'} «${title.trim()}» — ${selectedMarketingBranch?.[1] ?? 'مارکتینگ'}`,
            );
            form.set(
              'versionNote',
              `ثبت از کتابخانه محتوای مارکتینگ برای ${selectedMarketingBranch?.[1] ?? 'شعبه مارکتینگ'}`,
            );
            void onSubmit(form);
          }}
        >
          <div className="sm:col-span-2">
            <FormField id="marketing-asset-file" label="فایل" required>
              <Input
                accept={selectedType?.allowedMimeTypes.join(',')}
                id="marketing-asset-file"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setValidationError('');
                }}
                required
                type="file"
              />
            </FormField>
          </div>
          <FormField id="marketing-asset-title" label="عنوان محتوا" required>
            <Input
              autoFocus
              id="marketing-asset-title"
              onChange={(event) => {
                setTitle(event.target.value);
                setValidationError('');
              }}
              required
              value={title}
            />
          </FormField>
          <FormField id="marketing-asset-type" label="نوع سند" required>
            <SimpleSelect
              ariaLabel="نوع سند محتوای مارکتینگ"
              onChange={setAssetKind}
              options={marketingAssetKinds}
              value={assetKind}
            />
          </FormField>
          <FormField id="marketing-asset-category" label="دسته‌بندی" required>
            <SimpleSelect
              ariaLabel="دسته‌بندی سند مارکتینگ"
              onChange={setCategoryId}
              options={options.categories.map(
                (category) => [category.id, category.name] as const,
              )}
              value={categoryId}
            />
          </FormField>
          <FormField id="marketing-asset-branch" label="شعبه" required>
            <SimpleSelect
              ariaLabel="شعبه مالک فایل مارکتینگ"
              onChange={setMarketingBranch}
              options={marketingBranches}
              value={marketingBranch}
            />
          </FormField>
          <FormField id="marketing-asset-owner" label="مالک فایل" required>
            <SimpleSelect
              ariaLabel="مالک فایل مارکتینگ"
              onChange={setOwnerUserId}
              options={options.owners.map(
                (owner) => [owner.id, owner.displayName] as const,
              )}
              value={ownerUserId}
            />
          </FormField>
          <FormField
            description="سیاست اسناد تعیین می‌کند کد لازم است یا خیر. در صورت درخواست اسناد، کد ۶ رقمی وارد کنید؛ برای سند غیرمحرمانه خالی بگذارید."
            id="marketing-asset-confidential-code"
            label="کد محرمانگی"
          >
            <Input
              autoComplete="new-password"
              id="marketing-asset-confidential-code"
              inputMode="numeric"
              maxLength={6}
              onChange={(event) => {
                setConfidentialAccessCode(
                  event.target.value.replace(/\D/gu, '').slice(0, 6),
                );
                setValidationError('');
              }}
              pattern="[0-9]{6}"
              type="password"
              value={confidentialAccessCode}
            />
          </FormField>
          <div className="sm:col-span-2">
            <FormField id="marketing-asset-description" label="توضیحات">
              <Textarea
                id="marketing-asset-description"
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                value={description}
              />
            </FormField>
          </div>
          {validationError || error ? (
            <p
              className="text-sm font-bold text-destructive sm:col-span-2"
              role="alert"
            >
              {validationError || error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button
              aria-label="انصراف از بارگذاری"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              size="icon"
              title="انصراف از بارگذاری"
              type="button"
              variant="outline"
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
            <Button
              aria-label={
                submitting ? 'در حال بارگذاری…' : 'ثبت در محتوا و اسناد'
              }
              title={submitting ? 'در حال بارگذاری…' : 'ثبت در محتوا و اسناد'}
              size="icon"
              disabled={submitting || !file}
              type="submit"
            >
              <Upload aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ContentPage({
  tab,
  onOpen,
  onNotice,
}: {
  tab: string;
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
}) {
  const [libraryRevision, setLibraryRevision] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [documentOptions, setDocumentOptions] = useState<
    DocumentOptionsResponseV1['data'] | null
  >(null);

  const openUpload = async () => {
    setLoadingOptions(true);
    setUploadError('');
    try {
      const response = await documentsApi.options();
      const hasBrandType = response.data.documentTypes.some(
        (type) => type.domain === 'BRAND',
      );
      if (!hasBrandType) {
        throw new DocumentsApiError(
          'نوع سند دارایی برند در دسترسی فعلی شما موجود نیست.',
          403,
        );
      }
      setDocumentOptions(response.data);
      setUploadOpen(true);
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : 'گزینه‌های بارگذاری اسناد دریافت نشد.';
      setUploadError(message);
      onNotice(message, 'error');
    } finally {
      setLoadingOptions(false);
    }
  };

  const uploadAsset = async (form: FormData): Promise<boolean> => {
    setUploading(true);
    setUploadError('');
    try {
      const response = await documentsApi.upload(form);
      const document: DocumentDetailV1 = response.data;
      setLibraryRevision((current) => current + 1);
      setUploadOpen(false);
      onNotice(
        `«${document.title}» بارگذاری شد و در بخش اسناد و فایل‌ها نیز ثبت شد.`,
      );
      return true;
    } catch (caught) {
      setUploadError(
        caught instanceof Error ? caught.message : 'بارگذاری فایل ناموفق بود.',
      );
      return false;
    } finally {
      setUploading(false);
    }
  };

  if (tab === 'library') {
    return (
      <>
        <MarketingContentLibrary
          revision={libraryRevision}
          adding={loadingOptions}
          onAdd={() => void openUpload()}
          onNotice={onNotice}
        />
        {uploadOpen && documentOptions ? (
          <MarketingAssetUploadDialog
            error={uploadError}
            key={`${documentOptions.currentUserId}-${uploadOpen ? 'open' : 'closed'}`}
            onOpenChange={(open) => {
              setUploadOpen(open);
              if (!open) setUploadError('');
            }}
            onSubmit={uploadAsset}
            open
            options={documentOptions}
            submitting={uploading}
          />
        ) : null}
      </>
    );
  }
  const config =
    tab === 'forms'
      ? {
          title: 'فرم‌ها',
          columns: [
            'نام فرم',
            'نوع',
            'کمپین',
            'صفحه فرود',
            'تعداد پاسخ',
            'نرخ تکمیل',
            'آخرین پاسخ',
            'وضعیت',
          ],
          total: '۳ نمونه از ۱۸ فرم',
        }
      : tab === 'landing'
        ? {
            title: 'صفحات فرود',
            columns: [
              'عنوان',
              'دامنه / سایت',
              'کمپین',
              'فرم متصل',
              'بازدید',
              'تبدیل',
              'آخرین انتشار',
              'وضعیت',
            ],
            total: '۳ نمونه از ۱۲ صفحه',
          }
        : {
            title: 'UTM، لینک کوتاه و QR Code',
            columns: [
              'عنوان',
              'نشانی مقصد',
              'UTM Source / Medium',
              'لینک کوتاه',
              'QR',
              'کلیک',
              'تبدیل',
              'کمپین',
              'وضعیت',
            ],
            total: '۳ نمونه از ۱۴۲ لینک',
          };
  return (
    <div className="grid gap-5">
      {tab === 'links' ? (
        <MetricGrid
          metrics={[
            { label: 'لینک فعال', value: '۱۴۲', icon: Link2 },
            {
              label: 'کلیک ۳۰ روز',
              value: '۸۶٬۴۲۰',
              icon: Target,
              tone: 'violet',
            },
            {
              label: 'نرخ تبدیل',
              value: '۴.۷٪',
              icon: BarChart3,
              tone: 'emerald',
            },
            {
              label: 'لینک منقضی',
              value: '۸',
              icon: AlertTriangle,
              tone: 'rose',
            },
          ]}
        />
      ) : null}
      <PreviewTable
        columns={config.columns}
        onNotice={onNotice}
        onOpen={onOpen}
        rows={contentTableRows[tab as keyof typeof contentTableRows] ?? []}
        section="content"
        tab={tab}
        title={config.title}
        totalLabel={config.total}
      />
    </div>
  );
}

const discountRows: readonly PreviewRow[] = [
  {
    id: 'preview-discount-europe10',
    cells: [
      'EUROPE10',
      'تخفیف اروپا',
      'درصدی',
      '۱۰٪',
      'تور و هتل اروپا',
      '۵۰ میلیون',
      '۵٬۰۰۰',
      '۳٬۸۴۲',
      'تا ۳۱ شهریور',
      'تابستان اروپا',
      'فعال',
    ],
    statusIndex: 10,
  },
  {
    id: 'preview-discount-ist5m',
    cells: [
      'IST5M',
      'پرواز استانبول',
      'مبلغی',
      '۵ میلیون',
      'پرواز استانبول',
      '۳۰ میلیون',
      '۲٬۰۰۰',
      '۱٬۲۸۴',
      'تا ۲۵ شهریور',
      'پرواز استانبول',
      'فعال',
    ],
    statusIndex: 10,
  },
  {
    id: 'preview-discount-vipdubai',
    cells: [
      'VIPDUBAI',
      'ویژه VIP',
      'درصدی',
      '۱۲٪',
      'هتل دبی',
      '۸۰ میلیون',
      '۵۰۰',
      '۳۴۸',
      'تا ۱۵ مهر',
      'هتل‌های دبی',
      'فعال',
    ],
    statusIndex: 10,
  },
];

const discountUsageRows: readonly PreviewRow[] = [
  {
    id: 'preview-discount-usage-europe10',
    cells: [
      'EUROPE10',
      '۳٬۸۴۲ بار',
      '۱۸.۶ میلیارد',
      '۱.۹ میلیارد',
      '۴۸.۴ میلیون',
      'امروز ۱۰:۱۸',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-discount-usage-ist5m',
    cells: [
      'IST5M',
      '۱٬۲۸۴ بار',
      '۷.۲ میلیارد',
      '۶۴۲ میلیون',
      '۵۶.۱ میلیون',
      'امروز ۰۹:۴۰',
      'فعال',
    ],
    statusIndex: 6,
  },
  {
    id: 'preview-discount-usage-vipdubai',
    cells: [
      'VIPDUBAI',
      '۳۴۸ بار',
      '۳.۸ میلیارد',
      '۴۵۶ میلیون',
      '۱۰۹ میلیون',
      'دیروز ۱۷:۲۵',
      'فعال',
    ],
    statusIndex: 6,
  },
];

export function OffersPage({
  tab,
  onOpen,
  onNotice,
  onCreate,
}: {
  tab: string;
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
  onCreate: () => void;
}) {
  if (tab === 'specials') {
    return (
      <PreviewTable
        columns={[
          'عنوان',
          'خدمت',
          'مقصد / تأمین‌کننده',
          'قیمت اصلی',
          'قیمت ویژه',
          'ظرفیت',
          'سایت',
          'بازه اعتبار',
          'حداقل خرید',
          'سقف هر مشتری',
          'ترکیب‌پذیری',
          'کمپین',
          'وضعیت',
        ]}
        headerActions={
          <Button onClick={onCreate} size="sm">
            <Plus aria-hidden="true" className="size-4" /> افزودن پیشنهاد ویژه
          </Button>
        }
        onNotice={onNotice}
        onOpen={onOpen}
        rows={[
          {
            id: 'preview-special-paris',
            cells: [
              'تور پاریس ۷ شب',
              'تور',
              'فرانسه',
              '۱۴۸ میلیون',
              '۱۲۹ میلیون',
              '۲۴',
              'هر دو سایت',
              '۱ تا ۳۱ شهریور',
              '۵۰ میلیون',
              '۱ بار',
              'غیرقابل ترکیب',
              'تابستان اروپا',
              'فعال',
            ],
            statusIndex: 12,
          },
          {
            id: 'preview-special-dubai',
            cells: [
              'هتل دبی ۴ شب',
              'هتل',
              'دبی / Atlantis',
              '۹۲ میلیون',
              '۷۸ میلیون',
              '۱۸',
              'سایت اصلی',
              '۱۵ شهریور تا ۱۵ مهر',
              '۴۰ میلیون',
              '۲ بار',
              'قابل ترکیب با امتیاز',
              'هتل‌های دبی',
              'فعال',
            ],
            statusIndex: 12,
          },
          {
            id: 'preview-special-istanbul',
            cells: [
              'پرواز استانبول',
              'پرواز',
              'ترکیش',
              '۴۸ میلیون',
              '۴۲ میلیون',
              '۶۰',
              'سایت دوم',
              '۵ تا ۲۵ شهریور',
              '۳۰ میلیون',
              '۱ بار',
              'غیرقابل ترکیب',
              'پرواز استانبول',
              'فعال',
            ],
            statusIndex: 12,
          },
        ]}
        section="offers"
        tab={tab}
        title="پیشنهادهای ویژه"
        totalLabel="۳ نمونه از ۲۸ پیشنهاد"
      />
    );
  }
  const config =
    tab === 'usage'
      ? {
          title: 'استفاده از تخفیف‌ها',
          columns: [
            'کد',
            'تعداد استفاده',
            'فروش حاصل',
            'ارزش تخفیف',
            'میانگین سبد',
            'آخرین استفاده',
            'وضعیت',
          ],
          rows: discountUsageRows,
          total: '۳ نمونه از ۶٬۸۴۰ استفاده',
        }
      : {
          title: 'کدهای تخفیف',
          columns: [
            'کد',
            'عنوان',
            'نوع',
            'مقدار',
            'خدمت / مقصد',
            'حداقل خرید',
            'سقف استفاده',
            'مصرف‌شده',
            'اعتبار',
            'کمپین',
            'وضعیت',
          ],
          rows: discountRows,
          total: '۳ نمونه از ۳۸ کد',
        };
  return (
    <div className="grid gap-5">
      <MetricGrid
        metrics={[
          { label: 'کد فعال', value: '۳۸', icon: BadgePercent },
          {
            label: 'استفاده ۳۰ روز',
            value: '۶٬۸۴۰',
            icon: WandSparkles,
            tone: 'violet',
          },
          {
            label: 'ارزش تخفیف',
            value: '۲.۴ میلیارد',
            icon: CircleDollarSign,
            tone: 'amber',
          },
          {
            label: 'درحال انقضا',
            value: '۶',
            icon: AlertTriangle,
            tone: 'rose',
          },
        ]}
      />
      <PreviewTable
        columns={config.columns}
        headerActions={
          tab === 'discounts' ? (
            <Button onClick={onCreate} size="sm">
              <Plus aria-hidden="true" className="size-4" /> افزودن کد تخفیف
            </Button>
          ) : undefined
        }
        onNotice={onNotice}
        onOpen={onOpen}
        rows={config.rows}
        section="offers"
        tab={tab}
        title={config.title}
        totalLabel={config.total}
      />
    </div>
  );
}

const journeyRows: readonly PreviewRow[] = [
  {
    id: 'preview-journey-europe',
    cells: [
      'پیگیری سرنخ اروپا',
      'ثبت فرم اروپا',
      '۱٬۲۸۴',
      '۳٬۸۴۰',
      '۷۸٪',
      '۲ دقیقه پیش',
      'مریم احمدی',
      'فعال',
    ],
    statusIndex: 7,
  },
  {
    id: 'preview-journey-cart',
    cells: [
      'سبد خرید رهاشده',
      'عدم تکمیل رزرو',
      '۶۴۸',
      '۱٬۹۲۰',
      '۶۲٪',
      '۵ دقیقه پیش',
      'سیستم',
      'فعال',
    ],
    statusIndex: 7,
  },
  {
    id: 'preview-journey-istanbul',
    cells: [
      'پس از سفر استانبول',
      'پایان رزرو',
      '۳۲۸',
      '۸۴۰',
      '۸۸٪',
      '۱۰ دقیقه پیش',
      'علی رضایی',
      'فعال',
    ],
    statusIndex: 7,
  },
  {
    id: 'preview-journey-return',
    cells: [
      'بازگشت مشتری غیرفعال',
      'بدون خرید ۱۲ ماه',
      '۲٬۴۸۰',
      '۴٬۲۰۰',
      '۴۱٪',
      'دیروز',
      'سمیرا نادری',
      'متوقف',
    ],
    statusIndex: 7,
  },
];

const journeyRunRows: readonly PreviewRow[] = [
  {
    id: 'preview-journey-run-europe-1204',
    cells: [
      'RUN-1204',
      'پیگیری سرنخ اروپا',
      'ثبت فرم اروپا',
      'مرحله ۳ از ۴',
      '۲ دقیقه پیش',
      'موفق',
    ],
    statusIndex: 5,
  },
  {
    id: 'preview-journey-run-cart-882',
    cells: [
      'RUN-0882',
      'سبد خرید رهاشده',
      'عدم تکمیل رزرو',
      'مرحله ۲ از ۵',
      '۵ دقیقه پیش',
      'درحال تلاش',
    ],
    statusIndex: 5,
  },
  {
    id: 'preview-journey-run-survey-431',
    cells: [
      'RUN-0431',
      'پس از سفر استانبول',
      'پایان رزرو',
      'مرحله ۴ از ۴',
      '۱۰ دقیقه پیش',
      'پایان‌یافته',
    ],
    statusIndex: 5,
  },
];

const journeyHistoryRows: readonly PreviewRow[] = [
  {
    id: 'preview-journey-history-published',
    cells: [
      'انتشار نسخه ۸',
      'پیگیری سرنخ اروپا',
      'مریم احمدی',
      'امروز ۱۰:۱۲',
      '۴ مرحله',
      'موفق',
    ],
    statusIndex: 5,
  },
  {
    id: 'preview-journey-history-paused',
    cells: [
      'توقف خودکار',
      'بازگشت مشتری غیرفعال',
      'سیستم',
      'دیروز ۱۸:۴۰',
      'عبور خطا از آستانه',
      'نیازمند اقدام',
    ],
    statusIndex: 5,
  },
  {
    id: 'preview-journey-history-edited',
    cells: [
      'ویرایش شرط',
      'سبد خرید رهاشده',
      'علی رضایی',
      '۲ روز پیش',
      'تأخیر ۲۴ ساعته',
      'ثبت‌شده',
    ],
    statusIndex: 5,
  },
];

interface JourneyScenario {
  id: string;
  title: string;
  meta: string;
  trigger: string;
  audience: string;
  channel: string;
  goal: string;
  owner: string;
  status: string;
  schedule?: string;
  description?: string;
  icon: LucideIcon;
}

const journeyScenarios: readonly JourneyScenario[] = [
  {
    id: 'scenario-welcome',
    title: 'خوش‌آمدگویی سرنخ جدید',
    meta: '۳ مرحله · پیامک و ایمیل',
    trigger: 'ایجاد سرنخ جدید',
    audience: 'سرنخ‌های واجد شرایط',
    channel: 'پیامک و ایمیل',
    goal: 'پیگیری و تبدیل سرنخ',
    owner: 'مریم احمدی',
    status: 'فعال',
    icon: Target,
  },
  {
    id: 'scenario-reservation',
    title: 'رهاکردن فرم رزرو',
    meta: '۵ مرحله · پوش و تماس',
    trigger: 'عدم تکمیل رزرو',
    audience: 'بازدیدکنندگان صفحه رزرو',
    channel: 'پوش و تماس',
    goal: 'تکمیل رزرو',
    owner: 'علی رضایی',
    status: 'فعال',
    icon: ShoppingCart,
  },
  {
    id: 'scenario-post-trip',
    title: 'پیگیری پس از سفر',
    meta: '۴ مرحله · ایمیل و نظرسنجی',
    trigger: 'پایان سفر',
    audience: 'مسافران بازگشته',
    channel: 'ایمیل',
    goal: 'وفادارسازی',
    owner: 'سمیرا نادری',
    status: 'فعال',
    icon: Mail,
  },
  {
    id: 'scenario-reactivation',
    title: 'فعال‌سازی مشتری غیرفعال',
    meta: '۶ مرحله · چندکاناله',
    trigger: '۱۲ ماه بدون خرید',
    audience: 'مشتریان غیرفعال',
    channel: 'چندکاناله',
    goal: 'بازگشت مشتری',
    owner: 'سمیرا نادری',
    status: 'پیش‌نویس',
    icon: UsersRound,
  },
  {
    id: 'scenario-visa',
    title: 'یادآوری انقضای ویزا',
    meta: '۳ مرحله · پیامک',
    trigger: '۳۰ روز مانده به انقضا',
    audience: 'دارندگان ویزا',
    channel: 'پیامک',
    goal: 'تمدید خدمت',
    owner: 'مریم احمدی',
    status: 'فعال',
    icon: CalendarDays,
  },
  {
    id: 'scenario-birthday',
    title: 'تبریک تولد مشتری VIP',
    meta: '۲ مرحله · پیشنهاد ویژه',
    trigger: 'تاریخ تولد',
    audience: 'مشتریان VIP',
    channel: 'پیامک',
    goal: 'وفادارسازی',
    owner: 'علی رضایی',
    status: 'فعال',
    icon: BadgePercent,
  },
];

function ScenarioFormDialog({
  open,
  onOpenChange,
  onCreate,
  onNotice,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (scenario: JourneyScenario) => void;
  onNotice: NoticeHandler;
}) {
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('lead-created');
  const [audience, setAudience] = useState('qualified-leads');
  const [channel, setChannel] = useState('sms');
  const [goal, setGoal] = useState('lead-conversion');
  const [firstAction, setFirstAction] = useState('welcome-message');
  const [delay, setDelay] = useState('1');
  const [delayUnit, setDelayUnit] = useState('hour');
  const [owner, setOwner] = useState('maryam');
  const [status, setStatus] = useState('draft');
  const [startDate, setStartDate] = useState('2026-09-05');
  const [endDate, setEndDate] = useState('2026-12-29');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const triggerLabels: Record<string, string> = {
    'lead-created': 'ایجاد سرنخ جدید',
    'form-submitted': 'ثبت فرم جذب',
    'reservation-incomplete': 'عدم تکمیل رزرو',
    'trip-completed': 'پایان سفر',
    'date-reached': 'رسیدن تاریخ مشخص',
    'customer-inactive': 'غیرفعال‌شدن مشتری',
  };
  const audienceLabels: Record<string, string> = {
    'qualified-leads': 'سرنخ‌های واجد شرایط',
    europe: 'علاقه‌مندان تور اروپا',
    vip: 'مشتریان VIP',
    inactive: 'مشتریان غیرفعال',
    corporate: 'مشتریان سازمانی',
  };
  const channelLabels: Record<string, string> = {
    sms: 'پیامک',
    email: 'ایمیل',
    push: 'پوش',
    whatsapp: 'واتساپ',
  };
  const goalLabels: Record<string, string> = {
    'lead-conversion': 'پیگیری و تبدیل سرنخ',
    reservation: 'تکمیل رزرو',
    retention: 'وفادارسازی',
    reactivation: 'بازگشت مشتری',
    'post-trip': 'پیگیری پس از سفر',
  };
  const firstActionLabels: Record<string, string> = {
    'welcome-message': 'ارسال پیام خوش‌آمدگویی',
    'reservation-reminder': 'یادآوری تکمیل رزرو',
    'sales-assignment': 'تخصیص به کارشناس فروش',
    'special-offer': 'ارسال پیشنهاد ویژه',
    survey: 'ارسال نظرسنجی',
  };
  const ownerLabels: Record<string, string> = {
    maryam: 'مریم احمدی',
    ali: 'علی رضایی',
    samira: 'سمیرا نادری',
  };
  const delayUnitLabels: Record<string, string> = {
    minute: 'دقیقه',
    hour: 'ساعت',
    day: 'روز',
  };

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className="max-h-[92dvh] max-w-4xl overflow-y-auto text-right"
        dir="rtl"
      >
        <DialogTitle>سناریو جدید</DialogTitle>
        <DialogDescription>
          رویداد شروع، مخاطب، اقدام نخست و بازه اجرای سناریو را مشخص کنید.
        </DialogDescription>
        <form
          className="mt-5 grid gap-4 sm:grid-cols-2"
          id="marketing-scenario-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim().length < 3) {
              setError('نام سناریو باید حداقل ۳ نویسه باشد.');
              return;
            }
            const numericDelay = Number(delay);
            if (!Number.isFinite(numericDelay) || numericDelay < 0) {
              setError('مقدار تأخیر را درست وارد کنید.');
              return;
            }
            if (startDate > endDate) {
              setError('تاریخ پایان باید پس از تاریخ شروع باشد.');
              return;
            }
            const scenario: JourneyScenario = {
              id: `scenario-created-${Date.now()}`,
              title: name.trim(),
              meta: `${channelLabels[channel] ?? channel} · ${firstActionLabels[firstAction] ?? firstAction} · تأخیر ${numericDelay.toLocaleString('fa-IR')} ${delayUnitLabels[delayUnit] ?? delayUnit}`,
              trigger: triggerLabels[trigger] ?? trigger,
              audience: audienceLabels[audience] ?? audience,
              channel: channelLabels[channel] ?? channel,
              goal: goalLabels[goal] ?? goal,
              owner: ownerLabels[owner] ?? owner,
              status: status === 'active' ? 'فعال' : 'پیش‌نویس',
              schedule: `${startDate} تا ${endDate}`,
              ...(description.trim()
                ? { description: description.trim() }
                : {}),
              icon: Route,
            };
            onCreate(scenario);
            onNotice(`سناریوی «${scenario.title}» ساخته شد.`);
            onOpenChange(false);
          }}
        >
          <FormField id="scenario-name" label="نام سناریو" required>
            <Input
              autoFocus
              id="scenario-name"
              minLength={3}
              onChange={(event) => {
                setName(event.target.value);
                setError('');
              }}
              placeholder="مثلاً پیگیری درخواست ویزای اروپا"
              required
              value={name}
            />
          </FormField>
          <FormField id="scenario-trigger" label="رویداد شروع" required>
            <SimpleSelect
              ariaLabel="رویداد شروع سناریو"
              onChange={setTrigger}
              options={[
                ['lead-created', 'ایجاد سرنخ جدید'],
                ['form-submitted', 'ثبت فرم جذب'],
                ['reservation-incomplete', 'عدم تکمیل رزرو'],
                ['trip-completed', 'پایان سفر'],
                ['date-reached', 'رسیدن تاریخ مشخص'],
                ['customer-inactive', 'غیرفعال‌شدن مشتری'],
              ]}
              value={trigger}
            />
          </FormField>
          <FormField id="scenario-audience" label="مخاطب هدف" required>
            <SimpleSelect
              ariaLabel="مخاطب هدف سناریو"
              onChange={setAudience}
              options={[
                ['qualified-leads', 'سرنخ‌های واجد شرایط'],
                ['europe', 'علاقه‌مندان تور اروپا'],
                ['vip', 'مشتریان VIP'],
                ['inactive', 'مشتریان غیرفعال'],
                ['corporate', 'مشتریان سازمانی'],
              ]}
              value={audience}
            />
          </FormField>
          <FormField id="scenario-channel" label="کانال اصلی" required>
            <SimpleSelect
              ariaLabel="کانال اصلی سناریو"
              onChange={setChannel}
              options={[
                ['sms', 'پیامک'],
                ['email', 'ایمیل'],
                ['push', 'پوش'],
                ['whatsapp', 'واتساپ'],
              ]}
              value={channel}
            />
          </FormField>
          <FormField id="scenario-goal" label="هدف سناریو" required>
            <SimpleSelect
              ariaLabel="هدف سناریو"
              onChange={setGoal}
              options={[
                ['lead-conversion', 'پیگیری و تبدیل سرنخ'],
                ['reservation', 'تکمیل رزرو'],
                ['retention', 'وفادارسازی'],
                ['reactivation', 'بازگشت مشتری'],
                ['post-trip', 'پیگیری پس از سفر'],
              ]}
              value={goal}
            />
          </FormField>
          <FormField id="scenario-first-action" label="اقدام نخست" required>
            <SimpleSelect
              ariaLabel="اقدام نخست سناریو"
              onChange={setFirstAction}
              options={[
                ['welcome-message', 'ارسال پیام خوش‌آمدگویی'],
                ['reservation-reminder', 'یادآوری تکمیل رزرو'],
                ['sales-assignment', 'تخصیص به کارشناس فروش'],
                ['special-offer', 'ارسال پیشنهاد ویژه'],
                ['survey', 'ارسال نظرسنجی'],
              ]}
              value={firstAction}
            />
          </FormField>
          <FormField id="scenario-delay" label="تأخیر اجرای اقدام" required>
            <div className="grid grid-cols-[1fr_1fr] gap-2">
              <Input
                dir="ltr"
                id="scenario-delay"
                min="0"
                onChange={(event) => setDelay(event.target.value)}
                required
                type="number"
                value={delay}
              />
              <SimpleSelect
                ariaLabel="واحد تأخیر سناریو"
                onChange={setDelayUnit}
                options={[
                  ['minute', 'دقیقه'],
                  ['hour', 'ساعت'],
                  ['day', 'روز'],
                ]}
                value={delayUnit}
              />
            </div>
          </FormField>
          <FormField id="scenario-owner" label="مالک" required>
            <SimpleSelect
              ariaLabel="مالک سناریو"
              onChange={setOwner}
              options={[
                ['maryam', 'مریم احمدی'],
                ['ali', 'علی رضایی'],
                ['samira', 'سمیرا نادری'],
              ]}
              value={owner}
            />
          </FormField>
          <FormField id="scenario-status" label="وضعیت" required>
            <SimpleSelect
              ariaLabel="وضعیت سناریو"
              onChange={setStatus}
              options={[
                ['draft', 'پیش‌نویس'],
                ['active', 'فعال'],
              ]}
              value={status}
            />
          </FormField>
          <FormField id="scenario-start" label="از تاریخ" required>
            <DatePicker
              id="scenario-start"
              onChange={setStartDate}
              value={startDate}
            />
          </FormField>
          <FormField id="scenario-end" label="تا تاریخ" required>
            <DatePicker
              id="scenario-end"
              onChange={setEndDate}
              value={endDate}
            />
          </FormField>
          <div className="sm:col-span-2">
            <FormField id="scenario-description" label="توضیحات">
              <Textarea
                id="scenario-description"
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                value={description}
              />
            </FormField>
          </div>
          {error ? (
            <p
              className="text-sm font-bold text-destructive sm:col-span-2"
              role="alert"
            >
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              انصراف
            </Button>
            <Button type="submit">
              <Save aria-hidden="true" className="size-4" /> ذخیره سناریو
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function JourneyBuilder({ onNotice }: { onNotice: NoticeHandler }) {
  const initialAutomation = {
    name: 'پیگیری سرنخ اروپا',
    trigger: 'form-submitted',
    audience: 'europe-leads',
    owner: 'maryam',
    status: 'draft',
    startDate: '2026-09-05',
    endDate: '2026-12-29',
  };
  const [automation, setAutomation] = useState(initialAutomation);
  const [automationDraft, setAutomationDraft] = useState(initialAutomation);
  const [editOpen, setEditOpen] = useState(false);
  const [stepOpen, setStepOpen] = useState(false);
  const [stepTitle, setStepTitle] = useState('');
  const [stepType, setStepType] = useState('send');
  const [stepAction, setStepAction] = useState('sms');
  const [stepDelay, setStepDelay] = useState('1');
  const [stepDelayUnit, setStepDelayUnit] = useState('hour');
  const [stepCondition, setStepCondition] = useState('');
  const [stepError, setStepError] = useState('');
  const [steps, setSteps] = useState<
    Array<{ id: string; title: string; detail: string; type: string }>
  >([]);
  const automationTriggerLabels: Record<string, string> = {
    'form-submitted': 'ثبت فرم درخواست اروپا',
    'lead-created': 'ایجاد سرنخ جدید',
    'reservation-incomplete': 'عدم تکمیل رزرو',
    'trip-completed': 'پایان سفر',
    'customer-inactive': 'غیرفعال‌شدن مشتری',
  };
  const stepTypeLabels: Record<string, string> = {
    send: 'ارسال پیام',
    wait: 'انتظار',
    condition: 'شرط',
    assign: 'تخصیص کارشناس',
    task: 'ایجاد کار',
    webhook: 'وب‌هوک',
  };
  const stepActionLabels: Record<string, string> = {
    sms: 'پیامک',
    email: 'ایمیل',
    push: 'پوش',
    whatsapp: 'واتساپ',
    sales: 'تیم فروش',
    support: 'تیم پشتیبانی',
  };

  return (
    <>
      <Panel
        actions={
          <>
            <Button
              onClick={() => {
                setAutomationDraft(automation);
                setEditOpen(true);
              }}
              variant="outline"
            >
              <Pencil aria-hidden="true" className="size-4" /> ویرایش اتوماسیون
            </Button>
            <Button
              onClick={() => onNotice('پیش‌نویس سفر مشتری ذخیره شد.')}
              variant="outline"
            >
              <Save aria-hidden="true" className="size-4" /> ذخیره پیش‌نویس
            </Button>
            <Button
              onClick={() =>
                onNotice(
                  'اتوماسیون آزمایشی فعال شد؛ پیام واقعی ارسال نمی‌شود.',
                  'info',
                )
              }
            >
              <Power aria-hidden="true" className="size-4" /> فعال‌سازی
            </Button>
          </>
        }
        description={`${automationTriggerLabels[automation.trigger]} · ${automation.status === 'active' ? 'فعال' : 'پیش‌نویس'}`}
        title={automation.name}
      >
        <div className="min-h-[32rem] overflow-x-auto bg-[radial-gradient(circle,_hsl(var(--border))_1px,_transparent_1px)] bg-[size:20px_20px] p-8">
          <div className="mx-auto grid min-w-[48rem] max-w-5xl grid-cols-[1fr_5rem_1fr_5rem_1fr] items-center gap-3">
            <button
              className="rounded-2xl border border-emerald-300 bg-surface p-5 text-start shadow-sm"
              onClick={() => {
                setAutomationDraft(automation);
                setEditOpen(true);
              }}
              type="button"
            >
              <strong>شروع</strong>
              <p className="mt-2 text-sm text-muted-foreground">
                {automationTriggerLabels[automation.trigger]}
              </p>
              <Badge className="mt-3 bg-emerald-100 text-emerald-800">
                رویداد شروع
              </Badge>
            </button>
            <div className="h-0.5 bg-border" />
            <button
              className="rounded-2xl border border-amber-300 bg-surface p-5 text-start shadow-sm"
              onClick={() => onNotice('تنظیمات شرط امتیاز باز شد.', 'info')}
              type="button"
            >
              <strong>شرط</strong>
              <p className="mt-2 text-sm text-muted-foreground">
                امتیاز سرنخ بیشتر از ۶۰؟
              </p>
              <Badge className="mt-3 bg-amber-100 text-amber-800">
                شاخه تصمیم
              </Badge>
            </button>
            <div className="h-0.5 bg-border" />
            <div className="grid gap-5">
              <button
                className="rounded-2xl border border-blue-300 bg-surface p-5 text-start shadow-sm"
                onClick={() => onNotice('اقدام مسیر بله باز شد.', 'info')}
                type="button"
              >
                <strong>اگر بله</strong>
                <p className="mt-2 text-sm text-muted-foreground">
                  ارسال پیامک + تخصیص فروش
                </p>
                <Badge className="mt-3">اقدام</Badge>
              </button>
              <button
                className="rounded-2xl border border-violet-300 bg-surface p-5 text-start shadow-sm"
                onClick={() => onNotice('اقدام مسیر خیر باز شد.', 'info')}
                type="button"
              >
                <strong>اگر خیر</strong>
                <p className="mt-2 text-sm text-muted-foreground">
                  ارسال ایمیل آموزشی پس از ۲۴ ساعت
                </p>
                <Badge className="mt-3 bg-violet-100 text-violet-800">
                  تأخیر
                </Badge>
              </button>
            </div>
          </div>
          {steps.length ? (
            <div className="mx-auto mt-8 grid min-w-[48rem] max-w-5xl gap-3 md:grid-cols-2 xl:grid-cols-3">
              {steps.map((step, index) => (
                <Card
                  className="border-primary/25 bg-surface p-4"
                  key={step.id}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <small className="text-primary">
                        مرحله {(index + 4).toLocaleString('fa-IR')}
                      </small>
                      <h4 className="mt-1 font-black">{step.title}</h4>
                    </div>
                    <Badge>{step.type}</Badge>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">
                    {step.detail}
                  </p>
                </Card>
              ))}
            </div>
          ) : null}
          <Button
            className="mt-8"
            onClick={() => {
              setStepError('');
              setStepOpen(true);
            }}
            variant="outline"
          >
            <Plus aria-hidden="true" className="size-4" /> افزودن مرحله
          </Button>
        </div>
      </Panel>

      <Dialog onOpenChange={setEditOpen} open={editOpen}>
        <DialogContent className="max-w-3xl text-right" dir="rtl">
          <DialogTitle>ویرایش اتوماسیون</DialogTitle>
          <DialogDescription>
            مشخصات، رویداد شروع و بازه اجرای سفر مشتری را ویرایش کنید.
          </DialogDescription>
          <form
            className="mt-5 grid gap-4 sm:grid-cols-2"
            id="journey-automation-edit-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (automationDraft.name.trim().length < 3) return;
              if (automationDraft.startDate > automationDraft.endDate) return;
              setAutomation(automationDraft);
              setEditOpen(false);
              onNotice(`اتوماسیون «${automationDraft.name.trim()}» ویرایش شد.`);
            }}
          >
            <FormField
              id="journey-automation-name"
              label="نام اتوماسیون"
              required
            >
              <Input
                autoFocus
                id="journey-automation-name"
                minLength={3}
                onChange={(event) =>
                  setAutomationDraft((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                required
                value={automationDraft.name}
              />
            </FormField>
            <FormField
              id="journey-automation-trigger"
              label="رویداد شروع"
              required
            >
              <SimpleSelect
                ariaLabel="رویداد شروع اتوماسیون"
                onChange={(trigger) =>
                  setAutomationDraft((current) => ({ ...current, trigger }))
                }
                options={[
                  ['form-submitted', 'ثبت فرم درخواست اروپا'],
                  ['lead-created', 'ایجاد سرنخ جدید'],
                  ['reservation-incomplete', 'عدم تکمیل رزرو'],
                  ['trip-completed', 'پایان سفر'],
                  ['customer-inactive', 'غیرفعال‌شدن مشتری'],
                ]}
                value={automationDraft.trigger}
              />
            </FormField>
            <FormField
              id="journey-automation-audience"
              label="مخاطب هدف"
              required
            >
              <SimpleSelect
                ariaLabel="مخاطب هدف اتوماسیون"
                onChange={(audience) =>
                  setAutomationDraft((current) => ({ ...current, audience }))
                }
                options={[
                  ['europe-leads', 'سرنخ‌های اروپا'],
                  ['vip', 'مشتریان VIP'],
                  ['inactive', 'مشتریان غیرفعال'],
                  ['corporate', 'مشتریان سازمانی'],
                ]}
                value={automationDraft.audience}
              />
            </FormField>
            <FormField id="journey-automation-owner" label="مالک" required>
              <SimpleSelect
                ariaLabel="مالک اتوماسیون"
                onChange={(owner) =>
                  setAutomationDraft((current) => ({ ...current, owner }))
                }
                options={[
                  ['maryam', 'مریم احمدی'],
                  ['ali', 'علی رضایی'],
                  ['samira', 'سمیرا نادری'],
                ]}
                value={automationDraft.owner}
              />
            </FormField>
            <FormField id="journey-automation-status" label="وضعیت" required>
              <SimpleSelect
                ariaLabel="وضعیت اتوماسیون"
                onChange={(status) =>
                  setAutomationDraft((current) => ({ ...current, status }))
                }
                options={[
                  ['draft', 'پیش‌نویس'],
                  ['active', 'فعال'],
                  ['paused', 'متوقف'],
                ]}
                value={automationDraft.status}
              />
            </FormField>
            <FormField id="journey-automation-start" label="از تاریخ" required>
              <DatePicker
                id="journey-automation-start"
                onChange={(startDate) =>
                  setAutomationDraft((current) => ({ ...current, startDate }))
                }
                value={automationDraft.startDate}
              />
            </FormField>
            <FormField id="journey-automation-end" label="تا تاریخ" required>
              <DatePicker
                id="journey-automation-end"
                onChange={(endDate) =>
                  setAutomationDraft((current) => ({ ...current, endDate }))
                }
                value={automationDraft.endDate}
              />
            </FormField>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button
                onClick={() => setEditOpen(false)}
                type="button"
                variant="outline"
              >
                انصراف
              </Button>
              <Button type="submit">
                <Save aria-hidden="true" className="size-4" /> ذخیره تغییرات
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog onOpenChange={setStepOpen} open={stepOpen}>
        <DialogContent className="max-w-3xl text-right" dir="rtl">
          <DialogTitle>افزودن مرحله</DialogTitle>
          <DialogDescription>
            نوع مرحله، اقدام و زمان اجرای آن را به جریان اتوماسیون اضافه کنید.
          </DialogDescription>
          <form
            className="mt-5 grid gap-4 sm:grid-cols-2"
            id="journey-step-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (stepTitle.trim().length < 3) {
                setStepError('عنوان مرحله باید حداقل ۳ نویسه باشد.');
                return;
              }
              const numericDelay = Number(stepDelay);
              if (!Number.isFinite(numericDelay) || numericDelay < 0) {
                setStepError('مقدار تأخیر را درست وارد کنید.');
                return;
              }
              const delayLabels: Record<string, string> = {
                minute: 'دقیقه',
                hour: 'ساعت',
                day: 'روز',
              };
              setSteps((items) => [
                ...items,
                {
                  id: `journey-step-${Date.now()}`,
                  title: stepTitle.trim(),
                  type: stepTypeLabels[stepType] ?? stepType,
                  detail: `${stepActionLabels[stepAction] ?? stepAction} · پس از ${numericDelay.toLocaleString('fa-IR')} ${delayLabels[stepDelayUnit] ?? stepDelayUnit}${stepCondition.trim() ? ` · ${stepCondition.trim()}` : ''}`,
                },
              ]);
              setStepOpen(false);
              setStepTitle('');
              setStepCondition('');
              onNotice(`مرحله «${stepTitle.trim()}» به اتوماسیون افزوده شد.`);
            }}
          >
            <FormField id="journey-step-title" label="عنوان مرحله" required>
              <Input
                autoFocus
                id="journey-step-title"
                minLength={3}
                onChange={(event) => {
                  setStepTitle(event.target.value);
                  setStepError('');
                }}
                placeholder="مثلاً ارسال یادآوری رزرو"
                required
                value={stepTitle}
              />
            </FormField>
            <FormField id="journey-step-type" label="نوع مرحله" required>
              <SimpleSelect
                ariaLabel="نوع مرحله اتوماسیون"
                onChange={setStepType}
                options={[
                  ['send', 'ارسال پیام'],
                  ['wait', 'انتظار'],
                  ['condition', 'شرط'],
                  ['assign', 'تخصیص کارشناس'],
                  ['task', 'ایجاد کار'],
                  ['webhook', 'وب‌هوک'],
                ]}
                value={stepType}
              />
            </FormField>
            <FormField id="journey-step-action" label="اقدام یا مقصد" required>
              <SimpleSelect
                ariaLabel="اقدام مرحله اتوماسیون"
                onChange={setStepAction}
                options={[
                  ['sms', 'پیامک'],
                  ['email', 'ایمیل'],
                  ['push', 'پوش'],
                  ['whatsapp', 'واتساپ'],
                  ['sales', 'تیم فروش'],
                  ['support', 'تیم پشتیبانی'],
                ]}
                value={stepAction}
              />
            </FormField>
            <FormField id="journey-step-delay" label="تأخیر اجرا" required>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  dir="ltr"
                  id="journey-step-delay"
                  min="0"
                  onChange={(event) => setStepDelay(event.target.value)}
                  required
                  type="number"
                  value={stepDelay}
                />
                <SimpleSelect
                  ariaLabel="واحد تأخیر مرحله"
                  onChange={setStepDelayUnit}
                  options={[
                    ['minute', 'دقیقه'],
                    ['hour', 'ساعت'],
                    ['day', 'روز'],
                  ]}
                  value={stepDelayUnit}
                />
              </div>
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="journey-step-condition" label="شرط اجرا">
                <Textarea
                  id="journey-step-condition"
                  onChange={(event) => setStepCondition(event.target.value)}
                  placeholder="مثلاً فقط برای سرنخ‌هایی با امتیاز بیشتر از ۶۰"
                  rows={3}
                  value={stepCondition}
                />
              </FormField>
            </div>
            {stepError ? (
              <p
                className="text-sm font-bold text-destructive sm:col-span-2"
                role="alert"
              >
                {stepError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button
                onClick={() => setStepOpen(false)}
                type="button"
                variant="outline"
              >
                انصراف
              </Button>
              <Button type="submit">
                <Plus aria-hidden="true" className="size-4" /> ایجاد مرحله
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function JourneysPage({
  tab,
  onOpen,
  onNotice,
  onUseScenario,
}: {
  tab: string;
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
  onUseScenario: (title: string) => void;
}) {
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [createdScenarios, setCreatedScenarios] = useState<JourneyScenario[]>(
    [],
  );
  if (tab === 'builder') return <JourneyBuilder onNotice={onNotice} />;
  if (tab === 'scenarios') {
    return (
      <>
        <Panel
          actions={
            <Button onClick={() => setScenarioOpen(true)}>
              <Plus aria-hidden="true" className="size-4" /> سناریو جدید
            </Button>
          }
          title="سناریوهای آماده"
        >
          <div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
            {[...createdScenarios, ...journeyScenarios].map((scenario) => {
              const ScenarioIcon = scenario.icon;
              return (
                <Card className="p-5" key={scenario.id}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                      <ScenarioIcon aria-hidden="true" className="size-6" />
                    </span>
                    <Badge className={statusClass(scenario.status)}>
                      {scenario.status}
                    </Badge>
                  </div>
                  <h3 className="mt-4 font-black">{scenario.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {scenario.meta}
                  </p>
                  <dl className="mt-4 grid gap-2 border-t border-border pt-3 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">رویداد شروع</dt>
                      <dd>{scenario.trigger}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">مخاطب</dt>
                      <dd>{scenario.audience}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">هدف</dt>
                      <dd>{scenario.goal}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">مالک</dt>
                      <dd>{scenario.owner}</dd>
                    </div>
                    {scenario.schedule ? (
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">بازه اجرا</dt>
                        <dd dir="ltr">{scenario.schedule}</dd>
                      </div>
                    ) : null}
                  </dl>
                  {scenario.description ? (
                    <p className="mt-3 text-xs text-muted-foreground">
                      {scenario.description}
                    </p>
                  ) : null}
                  <div className="mt-4 flex gap-2">
                    <Button
                      onClick={() => onUseScenario(scenario.title)}
                      size="sm"
                    >
                      استفاده از سناریو
                    </Button>
                    <Button
                      aria-label={`غیرفعال‌سازی سناریوی ${scenario.title}`}
                      className="border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={() =>
                        onNotice(`سناریوی «${scenario.title}» غیرفعال شد.`)
                      }
                      size="icon"
                      title="غیرفعال‌سازی"
                      variant="outline"
                    >
                      <Power aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </Panel>
        <ScenarioFormDialog
          onCreate={(scenario) =>
            setCreatedScenarios((items) => [scenario, ...items])
          }
          onNotice={onNotice}
          onOpenChange={setScenarioOpen}
          open={scenarioOpen}
        />
      </>
    );
  }
  const config =
    tab === 'runs'
      ? {
          title: 'اجرای اتوماسیون‌ها',
          columns: [
            'شناسه اجرا',
            'سفر مشتری',
            'رویداد شروع',
            'مرحله فعلی',
            'آخرین تغییر',
            'وضعیت',
          ],
          rows: journeyRunRows,
          total: '۳ نمونه از ۲٬۴۵۶ اجرا',
        }
      : tab === 'history'
        ? {
            title: 'تاریخچه اجرا',
            columns: ['رویداد', 'سفر مشتری', 'عامل', 'زمان', 'جزئیات', 'وضعیت'],
            rows: journeyHistoryRows,
            total: '۳ نمونه از ۸۴ رویداد',
          }
        : {
            title: 'همه سفرهای مشتری',
            columns: [
              'نام سفر',
              'رویداد شروع',
              'مخاطب فعال',
              'ورودی ۳۰ روز',
              'نرخ تکمیل',
              'آخرین اجرا',
              'مالک',
              'وضعیت',
            ],
            rows: journeyRows,
            total: '۴ نمونه از ۱۸ سفر',
          };
  return (
    <div className="grid gap-5">
      <MetricGrid
        metrics={[
          { label: 'اتوماسیون فعال', value: '۱۸', icon: Route },
          {
            label: 'ورودی امروز',
            value: '۴٬۸۲۰',
            icon: UsersRound,
            tone: 'violet',
          },
          {
            label: 'اقدام موفق',
            value: '۹۴٪',
            icon: CheckCircle2,
            tone: 'emerald',
          },
          {
            label: 'خطای اجرا',
            value: '۲۸',
            icon: AlertTriangle,
            tone: 'rose',
          },
        ]}
      />
      <PreviewTable
        columns={config.columns}
        onNotice={onNotice}
        onOpen={onOpen}
        rows={config.rows}
        section="journeys"
        tab={tab}
        title={config.title}
        totalLabel={config.total}
      />
    </div>
  );
}

function Toggle({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      aria-checked={checked}
      aria-label={label}
      className={cn(
        'relative h-7 w-12 rounded-full transition focus-visible:ring-2 focus-visible:ring-ring',
        checked ? 'bg-primary' : 'bg-muted-foreground/35',
      )}
      onClick={() => onChange(!checked)}
      role="switch"
      type="button"
    >
      <span
        className={cn(
          'absolute top-1 size-5 rounded-full bg-white shadow transition-all',
          checked ? 'start-6' : 'start-1',
        )}
      />
    </button>
  );
}

function ChannelSettings({ onNotice }: { onNotice: NoticeHandler }) {
  const services = [
    ['sms', 'پنل پیامک', 'کاوه‌نگار · خط ۱۰۰۰۸۴۲۱', true, 'سالم'],
    ['email', 'سرویس ایمیل', 'SendGrid · ایمیل سازمانی مارکتینگ', true, 'سالم'],
    [
      'whatsapp',
      'واتساپ',
      'Meta Business · در انتظار تأیید',
      false,
      'نیازمند اقدام',
    ],
    ['push', 'پوش‌نوتیفیکیشن', 'Firebase · هر دو سایت', true, 'سالم'],
    ['internal', 'اعلان داخل سایت', 'Nora Notification Service', true, 'سالم'],
  ] as const;
  const [enabled, setEnabled] = useState<Record<string, boolean>>(
    Object.fromEntries(services.map(([id, , , initial]) => [id, initial])),
  );
  return (
    <Panel
      actions={
        <Button
          onClick={() =>
            onNotice(
              'فرم اتصال سرویس باز شد؛ Credential دریافت نمی‌شود.',
              'info',
            )
          }
        >
          <Plus aria-hidden="true" className="size-4" /> اتصال سرویس
        </Button>
      }
      title="کانال‌ها و سرویس‌ها"
    >
      <div className="grid gap-3 p-5">
        {services.map(([id, title, description, , status]) => (
          <div
            className="grid gap-3 rounded-xl border border-border p-4 md:grid-cols-[1fr_10rem_auto] md:items-center"
            key={id}
          >
            <div>
              <strong>{title}</strong>
              <small className="mt-1 block text-muted-foreground">
                {description}
              </small>
            </div>
            <Badge className={statusClass(status)}>{status}</Badge>
            <Toggle
              checked={enabled[id] ?? false}
              label={`فعال‌سازی ${title}`}
              onChange={(value) => {
                setEnabled((current) => ({ ...current, [id]: value }));
                onNotice(`${title} ${value ? 'فعال' : 'غیرفعال'} شد.`);
              }}
            />
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function MarketingSettingsPage({
  tab,
  onOpen,
  onNotice,
}: {
  tab: string;
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
}) {
  if (tab === 'channels') return <ChannelSettings onNotice={onNotice} />;
  if (tab === 'sites') {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        {(
          [
            [
              'سایت اصلی',
              'niyayesh.ir',
              'GTM-NYS001',
              '۸ فرم',
              '۶ صفحه',
              '۱۴ رویداد',
            ],
            [
              'سایت دوم',
              'travel.niyayesh.ir',
              'GTM-NYS002',
              '۸ فرم',
              '۶ صفحه',
              '۱۴ رویداد',
            ],
          ] as const
        ).map(([title, domain, key, forms, landings, events]) => (
          <Panel
            actions={
              <Badge className="bg-emerald-100 text-emerald-800">فعال</Badge>
            }
            key={title}
            title={title}
          >
            <dl className="p-5">
              {[
                ['دامنه', domain],
                ['کلید رهگیری', key],
                ['فرم متصل', forms],
                ['صفحه فرود', landings],
                ['رویدادهای فعال', events],
              ].map(([label, value]) => (
                <div
                  className="flex justify-between border-b border-dashed border-border py-3 last:border-0"
                  key={label}
                >
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-bold">{value}</dd>
                </div>
              ))}
              <Button
                className="mt-4"
                onClick={() =>
                  onNotice(`تنظیمات ${title} برای ویرایش باز شد.`, 'info')
                }
                variant="outline"
              >
                <Pencil aria-hidden="true" className="size-4" /> ویرایش تنظیمات
              </Button>
            </dl>
          </Panel>
        ))}
      </div>
    );
  }
  if (tab === 'roles') {
    return (
      <PreviewTable
        columns={[
          'نقش',
          'کاربران',
          'کمپین',
          'مخاطبان حساس',
          'ارسال',
          'بودجه',
          'تأیید',
          'گزارش',
          'تنظیمات',
        ]}
        onNotice={onNotice}
        onOpen={onOpen}
        rows={[
          {
            id: 'preview-role-manager',
            cells: [
              'مدیر مارکتینگ',
              '۳',
              'کامل',
              'مشاهده محدود',
              'کامل',
              'کامل',
              'تأیید',
              'کامل',
              'مدیریت',
            ],
          },
          {
            id: 'preview-role-specialist',
            cells: [
              'کارشناس مارکتینگ',
              '۱۲',
              'ایجاد و ویرایش',
              'ماسک‌شده',
              'با تأیید',
              'مشاهده',
              'درخواست',
              'مشاهده',
              'بدون دسترسی',
            ],
          },
          {
            id: 'preview-role-content',
            cells: [
              'تولیدکننده محتوا',
              '۶',
              'مشاهده',
              'بدون دسترسی',
              'بدون دسترسی',
              'بدون دسترسی',
              'درخواست محتوا',
              'مشاهده',
              'بدون دسترسی',
            ],
          },
          {
            id: 'preview-role-analyst',
            cells: [
              'تحلیلگر گزارش',
              '۴',
              'فقط مشاهده',
              'تجمیعی',
              'بدون دسترسی',
              'مشاهده',
              'بدون دسترسی',
              'کامل',
              'بدون دسترسی',
            ],
          },
        ]}
        section="settings"
        tab={tab}
        title="نقش‌ها و دسترسی‌های مارکتینگ"
        totalLabel="۴ نمونه از ۶ نقش"
      />
    );
  }
  if (tab === 'alerts') {
    return (
      <PreviewTable
        columns={[
          'عنوان',
          'شرط فعال‌شدن',
          'دریافت‌کنندگان',
          'کانال اعلان',
          'اولویت',
          'آخرین رخداد',
          'وضعیت',
        ]}
        onNotice={onNotice}
        onOpen={onOpen}
        rows={[
          {
            id: 'preview-alert-budget',
            cells: [
              'پایان بودجه',
              'مصرف بیشتر از ۸۵٪',
              'مدیر کمپین، مالی',
              'اعلان داخل سیستم، ایمیل',
              'زیاد',
              'امروز ۰۹:۳۰',
              'فعال',
            ],
            statusIndex: 6,
          },
          {
            id: 'preview-alert-errors',
            cells: [
              'خطای ارسال بالا',
              'خطای بیشتر از ۵٪',
              'مدیر مارکتینگ، فنی',
              'اعلان، پیامک',
              'بحرانی',
              'دیروز ۱۸:۱۰',
              'فعال',
            ],
            statusIndex: 6,
          },
          {
            id: 'preview-alert-coupon',
            cells: [
              'کد تخفیف درحال انقضا',
              'کمتر از ۷ روز',
              'مالک کمپین',
              'ایمیل',
              'متوسط',
              '۲ روز پیش',
              'فعال',
            ],
            statusIndex: 6,
          },
          {
            id: 'preview-alert-lead',
            cells: [
              'سرنخ بدون پیگیری',
              'بیشتر از ۴۸ ساعت',
              'مدیر فروش',
              'اعلان',
              'زیاد',
              'امروز ۱۰:۰۰',
              'فعال',
            ],
            statusIndex: 6,
          },
        ]}
        section="settings"
        tab={tab}
        title="قواعد اعلان و هشدار"
        totalLabel="۴ نمونه از ۱۸ هشدار"
      />
    );
  }
  if (tab === 'logs') {
    return (
      <div className="grid gap-5">
        <MetricGrid
          metrics={[
            {
              label: 'خطای ارسال ۲۴ ساعت',
              value: '۳۱۸',
              icon: AlertTriangle,
              tone: 'rose',
            },
            { label: 'اتصال ناسالم', value: '۱', icon: Link2, tone: 'amber' },
            { label: 'Event ناموفق', value: '۲۸', icon: Route, tone: 'rose' },
            {
              label: 'تلاش مجدد موفق',
              value: '۹۲٪',
              icon: CheckCircle2,
              tone: 'emerald',
            },
          ]}
        />
        <PreviewTable
          actions={false}
          columns={[
            'زمان',
            'نوع',
            'سرویس / Job',
            'شرح عمومی',
            'تلاش مجدد',
            'کاربر / Actor',
            'Correlation ID',
            'وضعیت',
          ]}
          onNotice={onNotice}
          onOpen={onOpen}
          rows={[
            {
              id: 'preview-log-sms',
              cells: [
                'امروز ۱۰:۲۴',
                'ارسال',
                'SMS Worker',
                'عدم پاسخ سرویس‌دهنده',
                '۳ از ۵',
                'system',
                'cor-88f21',
                'درحال تلاش',
              ],
              statusIndex: 7,
            },
            {
              id: 'preview-log-event',
              cells: [
                'امروز ۰۹:۵۸',
                'Event',
                'LeadCreated Handler',
                'Timeout در پردازش',
                'موفق',
                'system',
                'cor-88e94',
                'رفع‌شده',
              ],
              statusIndex: 7,
            },
            {
              id: 'preview-log-whatsapp',
              cells: [
                'دیروز ۲۲:۱۰',
                'اتصال',
                'WhatsApp',
                'Token نیازمند تمدید',
                '—',
                'admin',
                'cor-87d12',
                'نیازمند اقدام',
              ],
              statusIndex: 7,
            },
          ]}
          searchable={false}
          section="settings"
          tab={tab}
          title="لاگ‌ها و خطاهای عملیاتی · فقط مدیر سیستم"
          totalLabel="۳ نمونه از ۴۷ رخداد"
        />
      </div>
    );
  }
  const settings = [
    ['منطقه زمانی گزارش‌ها', 'Asia/Tehran'],
    ['مدل انتساب پیش‌فرض', 'Last Click'],
    ['دوره نگهداری داده تحلیلی', '۲۴ ماه'],
    ['حد تأیید بودجه مدیر مارکتینگ', '۲ میلیارد تومان'],
    ['نمایش جزئیات فنی خطا', 'فقط کاربران فنی'],
  ] as const;
  return (
    <Panel
      actions={
        <Button
          onClick={() =>
            onNotice('تغییرات تنظیمات عمومی در Preview ذخیره شد.', 'info')
          }
        >
          <Save aria-hidden="true" className="size-4" /> ذخیره تغییرات
        </Button>
      }
      title="تنظیمات عمومی مارکتینگ"
    >
      <div className="grid gap-3 p-5">
        {settings.map(([label, value]) => (
          <div
            className="grid gap-3 rounded-xl border border-border p-4 md:grid-cols-[1fr_15rem_auto] md:items-center"
            key={label}
          >
            <div>
              <strong>{label}</strong>
              <small className="mt-1 block text-muted-foreground">
                قابل تغییر توسط مدیر مجاز
              </small>
            </div>
            <SimpleSelect
              ariaLabel={label}
              onChange={() => undefined}
              options={[[value, value]]}
              value={value}
            />
            <Button
              onClick={() => onNotice(`ویرایش «${label}» فعال شد.`, 'info')}
              size="sm"
              variant="outline"
            >
              ویرایش
            </Button>
          </div>
        ))}
      </div>
    </Panel>
  );
}

type SectionFormKind = 'content' | 'offer' | 'journey' | 'template';

const sectionFormDefinitions: Record<
  SectionFormKind,
  {
    title: string;
    nameLabel: string;
    types: readonly (readonly [string, string])[];
    hasDateRange: boolean;
  }
> = {
  content: {
    title: 'محتوای جدید',
    nameLabel: 'عنوان محتوا',
    types: [
      ['campaign-banner', 'بنر کمپین'],
      ['brochure', 'بروشور'],
      ['catalog', 'کاتالوگ'],
      ['video', 'ویدئوی تبلیغاتی'],
      ['audio', 'فایل صوتی'],
      ['email-template', 'قالب ایمیل'],
      ['message-template', 'قالب پیام'],
      ['landing', 'صفحه فرود'],
      ['form', 'فرم جذب'],
      ['brand-identity', 'لوگو و هویت بصری'],
      ['media-plan', 'برنامه رسانه‌ای'],
    ],
    hasDateRange: true,
  },
  offer: {
    title: 'پیشنهاد جدید',
    nameLabel: 'عنوان پیشنهاد',
    types: [
      ['discount-percent', 'تخفیف درصدی'],
      ['discount-amount', 'تخفیف مبلغی'],
      ['bundle', 'بسته ویژه'],
      ['coupon', 'کد تخفیف'],
    ],
    hasDateRange: true,
  },
  journey: {
    title: 'اتوماسیون جدید',
    nameLabel: 'نام سفر مشتری',
    types: [
      ['lead', 'پیگیری سرنخ'],
      ['cart', 'سبد خرید رهاشده'],
      ['post-trip', 'پس از سفر'],
      ['reactivation', 'فعال‌سازی مجدد'],
    ],
    hasDateRange: true,
  },
  template: {
    title: 'قالب پیام جدید',
    nameLabel: 'نام قالب',
    types: [
      ['sms', 'پیامک'],
      ['email', 'ایمیل'],
      ['whatsapp', 'واتساپ'],
      ['push', 'پوش'],
    ],
    hasDateRange: false,
  },
};

function SectionEntityFormDialog({
  kind,
  tab,
  open,
  onOpenChange,
  onSaved,
}: {
  kind: SectionFormKind;
  tab: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (name: string, target?: OfferAudienceTargetReference | null) => void;
}) {
  const definition = sectionFormDefinitions[kind];
  const isOffer = kind === 'offer';
  const isContent = kind === 'content';
  const isTemplate = kind === 'template';
  const isDiscountCode = isOffer && tab === 'discounts';
  const entityTypes: readonly (readonly [string, string])[] = isOffer
    ? isDiscountCode
      ? [
          ['discount-percent', 'تخفیف درصدی'],
          ['discount-amount', 'تخفیف مبلغی'],
        ]
      : [
          ['tour', 'تور ویژه'],
          ['flight', 'پرواز ویژه'],
          ['hotel', 'هتل ویژه'],
          ['bundle', 'بسته ترکیبی'],
        ]
    : definition.types;
  const [name, setName] = useState('');
  const [type, setType] = useState(entityTypes[0]?.[0] ?? '');
  const [status, setStatus] = useState('draft');
  const [startDate, setStartDate] = useState('2026-09-05');
  const [endDate, setEndDate] = useState('2026-10-05');
  const [description, setDescription] = useState('');
  const [branch, setBranch] = useState<string>(marketingBranches[0][0]);
  const [couponCode, setCouponCode] = useState('');
  const [offerValue, setOfferValue] = useState('10');
  const [applicableService, setApplicableService] = useState('all');
  const [minimumPurchase, setMinimumPurchase] = useState('0');
  const [totalUsageLimit, setTotalUsageLimit] = useState('1000');
  const [perCustomerLimit, setPerCustomerLimit] = useState('1');
  const [combinability, setCombinability] = useState('exclusive');
  const [offerAudienceKind, setOfferAudienceKind] =
    useState<OfferAudienceTargetKind>('none');
  const [offerAudienceTarget, setOfferAudienceTarget] =
    useState<OfferAudienceTargetReference | null>(null);
  const [validationError, setValidationError] = useState('');
  const dialogTitle = isDiscountCode
    ? 'افزودن کد تخفیف'
    : isOffer && tab === 'specials'
      ? 'افزودن پیشنهاد ویژه'
      : definition.title;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[92dvh] max-w-2xl overflow-y-auto text-right"
        dir="rtl"
      >
        <DialogTitle>{dialogTitle}</DialogTitle>
        {!isDiscountCode ? (
          <DialogDescription>
            اطلاعات لازم را وارد کنید و برای افزودن به فضای کاری ذخیره کنید.
          </DialogDescription>
        ) : null}
        <form
          className="mt-5 grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim().length < 3) return;
            if (isTemplate && description.trim().length < 3) return;
            if (isDiscountCode && couponCode.trim().length < 3) return;
            if (
              isOffer &&
              offerAudienceKind !== 'none' &&
              !offerAudienceTarget
            ) {
              setValidationError(
                offerAudienceKind === 'customer'
                  ? 'یک مشتری را به‌عنوان مخاطب هدف انتخاب کنید.'
                  : 'یک آژانس را به‌عنوان مخاطب هدف انتخاب کنید.',
              );
              return;
            }
            if (
              isOffer &&
              [offerValue, minimumPurchase, totalUsageLimit, perCustomerLimit]
                .map(Number)
                .some((value) => !Number.isFinite(value) || value < 0)
            )
              return;
            if (isOffer) onSaved(name.trim(), offerAudienceTarget);
            else onSaved(name.trim());
            onOpenChange(false);
            setName('');
            setDescription('');
          }}
        >
          <FormField
            id={`${kind}-entity-name`}
            label={definition.nameLabel}
            required
          >
            <Input
              autoFocus
              id={`${kind}-entity-name`}
              minLength={3}
              onChange={(event) => setName(event.target.value)}
              placeholder={`${definition.nameLabel} را وارد کنید`}
              required
              value={name}
            />
          </FormField>
          <FormField
            id={`${kind}-entity-type`}
            label={isContent ? 'نوع سند' : 'نوع'}
            required
          >
            <SimpleSelect
              ariaLabel={`نوع ${definition.title}`}
              onChange={setType}
              options={entityTypes}
              value={type}
            />
          </FormField>
          {isContent ? (
            <FormField id="content-entity-branch" label="شعبه" required>
              <SimpleSelect
                ariaLabel="شعبه محتوای مارکتینگ"
                onChange={setBranch}
                options={marketingBranches}
                value={branch}
              />
            </FormField>
          ) : null}
          {!isDiscountCode ? (
            <FormField id={`${kind}-entity-status`} label="وضعیت" required>
              <SimpleSelect
                ariaLabel={`وضعیت ${definition.title}`}
                onChange={setStatus}
                options={[
                  ['draft', 'پیش‌نویس'],
                  ['active', 'فعال'],
                  ['review', 'در انتظار تأیید'],
                ]}
                value={status}
              />
            </FormField>
          ) : null}
          {isOffer ? (
            <>
              <OfferAudienceTargetSelector
                kind={offerAudienceKind}
                onChange={(target) => {
                  setOfferAudienceTarget(target);
                  setValidationError('');
                }}
                onKindChange={(targetKind) => {
                  setOfferAudienceKind(targetKind);
                  setValidationError('');
                }}
                value={offerAudienceTarget}
              />
              {isDiscountCode ? (
                <FormField id="offer-coupon-code" label="کد تخفیف" required>
                  <Input
                    dir="ltr"
                    id="offer-coupon-code"
                    minLength={3}
                    onChange={(event) =>
                      setCouponCode(event.target.value.toUpperCase())
                    }
                    placeholder="مثلاً AUTUMN10"
                    required
                    value={couponCode}
                  />
                </FormField>
              ) : null}
              <FormField
                id="offer-value"
                label={isDiscountCode ? 'مقدار تخفیف' : 'قیمت ویژه'}
                required
              >
                <Input
                  dir="ltr"
                  id="offer-value"
                  min="0"
                  onChange={(event) => setOfferValue(event.target.value)}
                  required
                  type="number"
                  value={offerValue}
                />
              </FormField>
              <FormField id="offer-service" label="خدمت قابل استفاده" required>
                <SimpleSelect
                  ariaLabel="خدمت قابل استفاده پیشنهاد"
                  onChange={setApplicableService}
                  options={[
                    ['all', 'همه خدمات'],
                    ['tour', 'تور'],
                    ['flight', 'پرواز'],
                    ['hotel', 'هتل'],
                    ['visa', 'ویزا'],
                  ]}
                  value={applicableService}
                />
              </FormField>
              <FormField
                id="offer-minimum-purchase"
                label="حداقل مبلغ خرید"
                required
              >
                <Input
                  dir="ltr"
                  id="offer-minimum-purchase"
                  min="0"
                  onChange={(event) => setMinimumPurchase(event.target.value)}
                  required
                  type="number"
                  value={minimumPurchase}
                />
              </FormField>
              <FormField
                id="offer-total-limit"
                label={isDiscountCode ? 'سقف کل استفاده' : 'ظرفیت کل پیشنهاد'}
                required
              >
                <Input
                  dir="ltr"
                  id="offer-total-limit"
                  min="1"
                  onChange={(event) => setTotalUsageLimit(event.target.value)}
                  required
                  type="number"
                  value={totalUsageLimit}
                />
              </FormField>
              <FormField
                id="offer-customer-limit"
                label="سقف استفاده هر مشتری"
                required
              >
                <Input
                  dir="ltr"
                  id="offer-customer-limit"
                  min="1"
                  onChange={(event) => setPerCustomerLimit(event.target.value)}
                  required
                  type="number"
                  value={perCustomerLimit}
                />
              </FormField>
              <FormField id="offer-combinability" label="ترکیب‌پذیری" required>
                <SimpleSelect
                  ariaLabel="قاعده ترکیب پیشنهاد"
                  onChange={setCombinability}
                  options={[
                    ['exclusive', 'غیرقابل ترکیب'],
                    ['points', 'قابل ترکیب با امتیاز'],
                    ['offers', 'قابل ترکیب با پیشنهاد دیگر'],
                  ]}
                  value={combinability}
                />
              </FormField>
              {isDiscountCode ? (
                <FormField id={`${kind}-entity-status`} label="وضعیت" required>
                  <SimpleSelect
                    ariaLabel={`وضعیت ${definition.title}`}
                    onChange={setStatus}
                    options={[
                      ['draft', 'پیش‌نویس'],
                      ['active', 'فعال'],
                      ['review', 'در انتظار تأیید'],
                    ]}
                    value={status}
                  />
                </FormField>
              ) : null}
            </>
          ) : null}
          {validationError ? (
            <p
              className="text-sm font-bold text-destructive sm:col-span-2"
              role="alert"
            >
              {validationError}
            </p>
          ) : null}
          {definition.hasDateRange ? (
            <>
              <FormField id={`${kind}-entity-start`} label="از تاریخ" required>
                <DatePicker
                  id={`${kind}-entity-start`}
                  onChange={setStartDate}
                  value={startDate}
                />
              </FormField>
              <FormField id={`${kind}-entity-end`} label="تا تاریخ" required>
                <DatePicker
                  id={`${kind}-entity-end`}
                  onChange={setEndDate}
                  value={endDate}
                />
              </FormField>
            </>
          ) : null}
          <div className="sm:col-span-2">
            <FormField
              id={`${kind}-entity-description`}
              label={isTemplate ? 'متن قالب' : 'توضیحات'}
              required={isTemplate}
            >
              <Textarea
                id={`${kind}-entity-description`}
                minLength={isTemplate ? 3 : undefined}
                onChange={(event) => setDescription(event.target.value)}
                required={isTemplate}
                rows={4}
                value={description}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button
              onClick={() => onOpenChange(false)}
              type="button"
              variant="outline"
            >
              انصراف
            </Button>
            <Button type="submit">
              <Save aria-hidden="true" className="size-4" /> ذخیره
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type PrimarySectionAction =
  | { label: string; behavior: 'builder' }
  | { label: string; behavior: 'form'; formKind: SectionFormKind }
  | { label: string; behavior: 'submit'; formId: string };

function getPrimarySectionAction(
  section: DetailSection,
  tab: string,
): PrimarySectionAction | null {
  if (section === 'journeys' && tab === 'all') {
    return { label: 'ساخت اتوماسیون', behavior: 'builder' };
  }
  return null;
}

export function MarketingReferenceSection({
  section,
  onOpen,
  onNotice,
}: {
  section: DetailSection;
  onOpen: (item: MarketingPreviewItem) => void;
  onNotice: NoticeHandler;
}) {
  const tabs = marketingSectionTabs[section];
  const [tab, setTab] = useState(tabs.at(0)?.[0] ?? '');
  const [formKind, setFormKind] = useState<SectionFormKind | null>(null);
  const primaryAction = getPrimarySectionAction(section, tab);
  const metricSection =
    section === 'audiences' && tab === 'leads' ? 'leads' : section;
  const runPrimaryAction = () => {
    if (!primaryAction) return;
    if (primaryAction.behavior === 'submit') return;
    if (primaryAction.behavior === 'builder') {
      setTab('builder');
      onNotice('سازنده سفر مشتری باز شد.', 'info');
      return;
    }
    if (primaryAction.behavior === 'form') {
      setFormKind(primaryAction.formKind);
    }
  };
  return (
    <>
      <Tabs className="text-right" dir="rtl" onValueChange={setTab} value={tab}>
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <TabsList
            aria-label={`زیر‌بخش‌های ${section}`}
            className="flex h-auto w-full flex-wrap justify-start gap-1 bg-blue-50 p-2 dark:bg-blue-950/40 xl:w-auto"
          >
            {tabs.map(([key, label]) => (
              <TabsTrigger key={key} value={key}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          {primaryAction?.behavior === 'submit' ? (
            <Button form={primaryAction.formId} type="submit">
              <Send aria-hidden="true" className="size-4" />
              {primaryAction.label}
            </Button>
          ) : primaryAction ? (
            <Button onClick={runPrimaryAction}>
              <Plus aria-hidden="true" className="size-4" />
              {primaryAction.label}
            </Button>
          ) : null}
        </div>
        {metricSection !== 'settings' ? (
          <div className="mt-4">
            <MarketingSectionMetrics
              key={metricSection}
              section={metricSection}
            />
          </div>
        ) : null}
        {tabs.map(([key, , description]) => (
          <TabsContent className="mt-5" key={key} value={key}>
            {section !== 'audiences' &&
            section !== 'leads' &&
            section !== 'content' &&
            description ? (
              <p className="mb-4 text-sm text-muted-foreground">
                {description}
              </p>
            ) : null}
            {section === 'audiences' && key === 'segments' ? (
              <DurableSegmentsPanel onNotice={onNotice} />
            ) : (section === 'leads' || section === 'audiences') &&
              key === 'leads' ? (
              <DurableIntakesPanel mode="leads" onNotice={onNotice} />
            ) : section === 'leads' && key === 'scoring' ? (
              <DurableIntakesPanel mode="scoring" onNotice={onNotice} />
            ) : section === 'audiences' && key === 'sources' ? (
              <DurableSourceChart onNotice={onNotice} />
            ) : section === 'audiences' && key === 'campaign-audience' ? (
              <MarketingDirectoryPanel kind="AUDIENCE" onNotice={onNotice} />
            ) : section === 'audiences' ? (
              <AudiencePage onNotice={onNotice} onOpen={onOpen} tab={key} />
            ) : null}
            {section === 'communications' && key === 'send' ? (
              <DurableMessagesPanel onNotice={onNotice} scheduled={false} />
            ) : section === 'communications' ? (
              <CommunicationsPage
                onNotice={onNotice}
                onOpen={onOpen}
                tab={key}
              />
            ) : null}
            {section === 'content' &&
            ['forms', 'landing', 'links'].includes(key) ? (
              <DurableContentPanel
                onNotice={onNotice}
                tab={key as 'forms' | 'landing' | 'links'}
              />
            ) : section === 'content' ? (
              <ContentPage onNotice={onNotice} onOpen={onOpen} tab={key} />
            ) : null}
            {section === 'offers' ? (
              <MarketingPromotionsPanel
                adding={formKind === 'offer'}
                onAdd={() => setFormKind('offer')}
                onClose={() => setFormKind(null)}
                onNotice={onNotice}
                tab={key}
              />
            ) : null}
            {section === 'journeys' && key === 'builder' ? (
              <DurableAutomationBuilder onNotice={onNotice} />
            ) : section === 'journeys' ? (
              <JourneysPage
                onNotice={onNotice}
                onOpen={onOpen}
                onUseScenario={(title) => {
                  setTab('builder');
                  onNotice(`سناریوی «${title}» در سازنده بارگذاری شد.`, 'info');
                }}
                tab={key}
              />
            ) : null}
            {section === 'settings' ? (
              <MarketingSettingsPage
                onNotice={onNotice}
                onOpen={onOpen}
                tab={key}
              />
            ) : null}
          </TabsContent>
        ))}
      </Tabs>
      {formKind && formKind !== 'offer' ? (
        <SectionEntityFormDialog
          key={formKind}
          kind={formKind}
          tab={tab}
          onOpenChange={(open) => {
            if (!open) setFormKind(null);
          }}
          onSaved={(name) => onNotice(`«${name}» ذخیره شد.`)}
          open
        />
      ) : null}
    </>
  );
}

const campaignDetailTabs = [
  ['overview', 'نمای کلی'],
  ['audience', 'مخاطبان'],
  ['channels', 'محتوا و کانال‌ها'],
  ['budget', 'بودجه'],
  ['links', 'لینک‌ها و UTM'],
  ['leads', 'سرنخ‌ها'],
  ['sales', 'فروش'],
  ['activity', 'فعالیت‌ها'],
] as const;

export function CampaignDetailReference({
  campaign,
  onNotice,
}: {
  campaign: CampaignPreview;
  onNotice: NoticeHandler;
}) {
  const [tab, setTab] = useState('overview');
  const noopOpen = () => undefined;
  const status = campaignStatusLabels[campaign.status];
  return (
    <div className="grid gap-5 text-right" dir="rtl">
      <Card className="flex flex-col gap-4 bg-gradient-to-l from-blue-50 to-surface p-5 dark:from-blue-950/40 lg:flex-row lg:items-center">
        <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Megaphone aria-hidden="true" className="size-8" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-xl font-black">{campaign.name}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="font-mono" dir="ltr">
              {campaign.internalCode}
            </span>{' '}
            · {campaign.campaignType} · ۱ تا ۳۱ شهریور ۱۴۰۵
          </p>
        </div>
        <Badge className={statusClass(status)}>{status}</Badge>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() =>
              onNotice('یک کپی آزمایشی از کمپین ساخته شد.', 'info')
            }
            size="sm"
            variant="outline"
          >
            <Copy aria-hidden="true" className="size-4" /> کپی کمپین
          </Button>
        </div>
      </Card>
      <Tabs dir="rtl" onValueChange={setTab} value={tab}>
        <TabsList
          aria-label="صفحات جزئیات کمپین"
          className="flex h-auto w-full flex-wrap justify-start gap-1 bg-blue-50 p-2 dark:bg-blue-950/40"
        >
          {campaignDetailTabs.map(([key, label]) => (
            <TabsTrigger key={key} value={key}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent className="mt-5" value="overview">
          <div className="grid gap-4 xl:grid-cols-3">
            <Panel className="xl:col-span-2" title="هدف و برنامه اجرا">
              <dl className="grid gap-x-8 p-5 md:grid-cols-2">
                {[
                  ['نوع کمپین', campaign.campaignType],
                  ['سایت', 'هر دو سایت'],
                  ['خدمت', 'تور و پرواز اروپا'],
                  ['مسئول', 'مریم احمدی'],
                  ['شروع', '۱۴۰۵/۰۶/۰۱'],
                  ['پایان', '۱۴۰۵/۰۶/۳۱'],
                  ['هدف فروش', '۸ میلیارد تومان'],
                  ['بودجه مصوب', '۳.۲ میلیارد تومان'],
                ].map(([label, value]) => (
                  <div
                    className="flex justify-between border-b border-dashed border-border py-3"
                    key={label}
                  >
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-bold">{value}</dd>
                  </div>
                ))}
              </dl>
            </Panel>
            <Panel title="پیشرفت هدف">
              <div className="grid place-items-center p-5 text-center">
                <div className="grid size-32 place-items-center rounded-full bg-[conic-gradient(hsl(var(--primary))_0_72%,hsl(var(--muted))_72%)]">
                  <span className="grid size-24 place-items-center rounded-full bg-surface text-2xl font-black">
                    ۷۲٪
                  </span>
                </div>
                <p className="mt-4 text-sm text-muted-foreground">
                  ۵.۸ از ۸ میلیارد فروش خالص
                </p>
              </div>
            </Panel>
          </div>
        </TabsContent>
        <TabsContent className="mt-5" value="audience">
          <div className="grid gap-5">
            <MetricGrid
              metrics={[
                { label: 'کل مخاطبان', value: '۲۴٬۸۶۰', icon: UsersRound },
                {
                  label: 'یکتا',
                  value: '۲۳٬۴۱۲',
                  icon: UserRound,
                  tone: 'emerald',
                },
                {
                  label: 'تکراری حذف‌شده',
                  value: '۱٬۴۴۸',
                  icon: Filter,
                  tone: 'amber',
                },
                { label: 'لغو عضویت', value: '۳۸۶', icon: Power, tone: 'rose' },
              ]}
            />
            <PreviewTable
              actions={false}
              columns={[
                'سگمنت',
                'نوع',
                'قانون',
                'تعداد',
                'آخرین بروزرسانی',
                'وضعیت',
              ]}
              onNotice={onNotice}
              onOpen={noopOpen}
              rows={[
                {
                  id: 'preview-detail-segment-europe',
                  cells: [
                    'علاقه‌مندان اروپا',
                    'پویا',
                    'مقصد موردعلاقه = اروپا',
                    '۱۲٬۸۴۰',
                    'امروز ۰۹:۲۰',
                    'فعال',
                  ],
                  statusIndex: 5,
                },
                {
                  id: 'preview-detail-segment-vip',
                  cells: [
                    'مشتریان VIP',
                    'پویا',
                    'سطح مشتری = VIP',
                    '۲٬۴۸۰',
                    'امروز ۰۹:۲۰',
                    'فعال',
                  ],
                  statusIndex: 5,
                },
                {
                  id: 'preview-detail-segment-page',
                  cells: [
                    'بازدیدکنندگان صفحه اروپا',
                    'پویا',
                    'رویداد سایت در ۳۰ روز',
                    '۹٬۵۴۰',
                    'امروز ۰۹:۲۰',
                    'فعال',
                  ],
                  statusIndex: 5,
                },
              ]}
              searchable={false}
              section="audiences"
              tab="campaign-detail-audience"
              title="سگمنت‌های انتخاب‌شده"
              totalLabel="۳ سگمنت"
            />
          </div>
        </TabsContent>
        <TabsContent className="mt-5" value="channels">
          <div className="grid gap-5">
            <div className="grid gap-4 md:grid-cols-3">
              {[
                ['پیامک', '۳ ارسال', 'آخرین: امروز ۱۰:۰۰', Phone],
                ['ایمیل', '۲ ارسال', 'آخرین: دیروز ۱۸:۳۰', Mail],
                ['پوش‌نوتیفیکیشن', '۴ ارسال', 'آخرین: ۲ ساعت پیش', BellRing],
              ].map(([label, count, last, Icon]) => {
                const ChannelIcon = Icon as LucideIcon;
                return (
                  <Card className="p-5" key={label as string}>
                    <ChannelIcon
                      aria-hidden="true"
                      className="size-6 text-primary"
                    />
                    <h3 className="mt-3 font-black">{label as string}</h3>
                    <strong className="mt-2 block">{count as string}</strong>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {last as string}
                    </p>
                    <Button
                      className="mt-4"
                      onClick={() =>
                        onNotice(`برنامه ${label} باز شد.`, 'info')
                      }
                      size="sm"
                      variant="outline"
                    >
                      مشاهده برنامه
                    </Button>
                  </Card>
                );
              })}
            </div>
            <PreviewTable
              actions={false}
              columns={['زمان', 'کانال', 'قالب', 'مخاطب', 'وضعیت']}
              onNotice={onNotice}
              onOpen={noopOpen}
              rows={[
                {
                  id: 'preview-detail-send-sms',
                  cells: [
                    '۱۴۰۵/۰۶/۱۸ · ۱۰:۰۰',
                    'پیامک',
                    'اروپا - موج دوم',
                    '۲۲٬۴۸۰',
                    'ارسال‌شده',
                  ],
                  statusIndex: 4,
                },
                {
                  id: 'preview-detail-send-email',
                  cells: [
                    '۱۴۰۵/۰۶/۲۰ · ۱۸:۳۰',
                    'ایمیل',
                    'هتل‌های منتخب اروپا',
                    '۱۸٬۲۱۰',
                    'زمان‌بندی‌شده',
                  ],
                  statusIndex: 4,
                },
                {
                  id: 'preview-detail-send-push',
                  cells: [
                    '۱۴۰۵/۰۶/۲۲ · ۱۲:۰۰',
                    'پوش',
                    'یادآوری پایان جشنواره',
                    '۹٬۸۴۰',
                    'پیش‌نویس',
                  ],
                  statusIndex: 4,
                },
              ]}
              searchable={false}
              section="campaigns"
              tab="campaign-detail-channels"
              title="برنامه زمان‌بندی ارسال"
              totalLabel="۳ نمونه از ۸ ارسال"
            />
          </div>
        </TabsContent>
        <TabsContent className="mt-5" value="budget">
          <div className="grid gap-5">
            <MetricGrid
              metrics={[
                {
                  label: 'بودجه مصوب',
                  value: '۳.۲ میلیارد',
                  icon: CircleDollarSign,
                },
                {
                  label: 'هزینه واقعی',
                  value: '۲.۱ میلیارد',
                  icon: CheckCircle2,
                  tone: 'emerald',
                },
                {
                  label: 'تعهد باز',
                  value: '۴۲۰ میلیون',
                  icon: Clock3,
                  tone: 'amber',
                },
                {
                  label: 'مانده',
                  value: '۶۸۰ میلیون',
                  icon: CircleDollarSign,
                  tone: 'violet',
                },
              ]}
            />
            <PreviewTable
              actions={false}
              columns={[
                'نوع هزینه',
                'تأمین‌کننده',
                'مبلغ برآوردی',
                'مبلغ قطعی',
                'تاریخ',
                'سند مالی',
                'وضعیت',
              ]}
              onNotice={onNotice}
              onOpen={noopOpen}
              rows={[
                {
                  id: 'preview-detail-cost-sms',
                  cells: [
                    'پیامک',
                    'کاوه‌نگار',
                    '۴۵۰ میلیون',
                    '۴۲۰ میلیون',
                    '۱۴۰۵/۰۶/۱۰',
                    'FIN-8821',
                    'قطعی',
                  ],
                  statusIndex: 6,
                },
                {
                  id: 'preview-detail-cost-ads',
                  cells: [
                    'تبلیغ کلیکی',
                    'گوگل ادز',
                    '۹۰۰ میلیون',
                    '۸۸۰ میلیون',
                    '۱۴۰۵/۰۶/۱۲',
                    'FIN-8848',
                    'قطعی',
                  ],
                  statusIndex: 6,
                },
                {
                  id: 'preview-detail-cost-content',
                  cells: [
                    'تولید محتوا',
                    'تیم داخلی',
                    '۲۸۰ میلیون',
                    '—',
                    '۱۴۰۵/۰۶/۲۵',
                    '—',
                    'در انتظار',
                  ],
                  statusIndex: 6,
                },
              ]}
              searchable={false}
              section="campaigns"
              tab="campaign-detail-budget"
              title="ریز هزینه‌های کمپین"
              totalLabel="۳ نمونه از ۸ هزینه"
            />
          </div>
        </TabsContent>
        <TabsContent className="mt-5" value="links">
          <PreviewTable
            actions={false}
            columns={[
              'عنوان',
              'صفحه مقصد',
              'منبع / رسانه',
              'لینک کوتاه',
              'کلیک',
              'تبدیل',
              'QR',
              'وضعیت',
            ]}
            onNotice={onNotice}
            onOpen={noopOpen}
            rows={[
              {
                id: 'preview-detail-link-main',
                cells: [
                  'صفحه اصلی اروپا',
                  '/europe-summer',
                  'sms / campaign',
                  'nys.ir/eu25',
                  '۱۸٬۴۲۰',
                  '۱٬۲۸۴',
                  'دانلود',
                  'فعال',
                ],
                statusIndex: 7,
              },
              {
                id: 'preview-detail-link-hotels',
                cells: [
                  'هتل‌های اروپا',
                  '/hotels/europe',
                  'email / campaign',
                  'nys.ir/euh',
                  '۹٬۸۶۰',
                  '۷۴۲',
                  'دانلود',
                  'فعال',
                ],
                statusIndex: 7,
              },
              {
                id: 'preview-detail-link-flights',
                cells: [
                  'پروازهای ویژه',
                  '/flight/europe',
                  'push / campaign',
                  'nys.ir/euf',
                  '۶٬۲۲۰',
                  '۴۸۶',
                  'دانلود',
                  'فعال',
                ],
                statusIndex: 7,
              },
            ]}
            searchable={false}
            section="content"
            tab="campaign-detail-links"
            title="لینک‌ها، UTM و QR Code"
            totalLabel="۳ نمونه از ۶ لینک"
          />
        </TabsContent>
        <TabsContent className="mt-5" value="leads">
          <div className="grid gap-5">
            <MetricGrid
              metrics={[
                { label: 'سرنخ جدید', value: '۱٬۴۸۲', icon: Target },
                {
                  label: 'پیگیری‌شده',
                  value: '۱٬۱۲۴',
                  icon: Phone,
                  tone: 'emerald',
                },
                {
                  label: 'واجد شرایط',
                  value: '۶۴۸',
                  icon: CheckCircle2,
                  tone: 'violet',
                },
                {
                  label: 'بدون پیگیری',
                  value: '۱۲۸',
                  icon: AlertTriangle,
                  tone: 'rose',
                },
              ]}
            />
            <PreviewTable
              actions={false}
              columns={[
                'نام',
                'تماس',
                'منبع',
                'امتیاز',
                'وضعیت پیگیری',
                'کارشناس',
                'آخرین اقدام',
              ]}
              onNotice={onNotice}
              onOpen={noopOpen}
              rows={[
                {
                  id: 'preview-detail-lead-sara',
                  cells: [
                    'سارا محمدی',
                    '۰۹۱۲•••۴۲۱۸',
                    'صفحه فرود / پیامک',
                    '۸۷',
                    'واجد شرایط',
                    'علی رضایی',
                    'امروز ۱۰:۱۲',
                  ],
                  statusIndex: 4,
                },
                {
                  id: 'preview-detail-lead-reza',
                  cells: [
                    'رضا کریمی',
                    '۰۹۳۵•••۸۲۴۰',
                    'فرم اروپا / ایمیل',
                    '۷۲',
                    'درحال پیگیری',
                    'مینا موسوی',
                    'دیروز ۱۶:۴۰',
                  ],
                  statusIndex: 4,
                },
                {
                  id: 'preview-detail-lead-maryam',
                  cells: [
                    'مریم شریفی',
                    '۰۹۱۰•••۱۲۹۴',
                    'لینک کوتاه / پوش',
                    '۴۸',
                    'جدید',
                    'تخصیص‌نیافته',
                    '۲ روز پیش',
                  ],
                  statusIndex: 4,
                },
              ]}
              searchable={false}
              section="audiences"
              tab="campaign-detail-leads"
              title="سرنخ‌های کمپین"
              totalLabel="۳ نمونه از ۱٬۴۸۲ سرنخ"
            />
          </div>
        </TabsContent>
        <TabsContent className="mt-5" value="sales">
          <div className="grid gap-5">
            <MetricGrid
              metrics={[
                { label: 'سفارش', value: '۴۲۸', icon: ShoppingCart },
                {
                  label: 'رزرو موفق',
                  value: '۳۵۲',
                  icon: CheckCircle2,
                  tone: 'emerald',
                },
                {
                  label: 'فروش ناخالص',
                  value: '۶.۴ میلیارد',
                  icon: CircleDollarSign,
                  tone: 'violet',
                },
                {
                  label: 'فروش خالص',
                  value: '۵.۸ میلیارد',
                  icon: BarChart3,
                  tone: 'emerald',
                },
              ]}
            />
            <PreviewTable
              actions={false}
              columns={[
                'شماره سفارش',
                'مشتری',
                'خدمت',
                'مبلغ ناخالص',
                'تخفیف',
                'لغو / استرداد',
                'فروش خالص',
                'منبع انتساب',
                'تاریخ',
              ]}
              onNotice={onNotice}
              onOpen={noopOpen}
              rows={[
                {
                  id: 'preview-detail-sale-98214',
                  cells: [
                    'ORD-98214',
                    'سارا محمدی',
                    'تور فرانسه',
                    '۸۲ میلیون',
                    '۴ میلیون',
                    '۰',
                    '۷۸ میلیون',
                    'last-click',
                    'امروز ۱۲:۲۰',
                  ],
                },
                {
                  id: 'preview-detail-sale-98187',
                  cells: [
                    'ORD-98187',
                    'رضا کریمی',
                    'پرواز استانبول',
                    '۴۶ میلیون',
                    '۲ میلیون',
                    '۰',
                    '۴۴ میلیون',
                    'first-click',
                    'امروز ۱۰:۴۰',
                  ],
                },
                {
                  id: 'preview-detail-sale-98042',
                  cells: [
                    'ORD-98042',
                    'مریم شریفی',
                    'هتل دبی',
                    '۱۲۴ میلیون',
                    '۶ میلیون',
                    '۱۸ میلیون',
                    '۱۰۰ میلیون',
                    'last-click',
                    'دیروز ۱۹:۱۰',
                  ],
                },
              ]}
              searchable={false}
              section="campaigns"
              tab="campaign-detail-sales"
              title="فروش منتسب به کمپین"
              totalLabel="۳ نمونه از ۳۵۲ فروش"
            />
          </div>
        </TabsContent>
        <TabsContent className="mt-5" value="activity">
          <Panel title="تاریخچه فعالیت‌ها">
            <div className="grid gap-3 p-5">
              {[
                ['بودجه کمپین تأیید شد', 'علی رضایی', 'امروز ۱۰:۲۸'],
                ['ارسال پیامک موج دوم انجام شد', 'سیستم', 'امروز ۱۰:۰۵'],
                ['سگمنت مخاطبان بروزرسانی شد', 'سیستم', 'امروز ۰۹:۲۰'],
                ['قالب ایمیل ویرایش شد', 'مریم احمدی', 'دیروز ۱۸:۱۲'],
                ['کمپین فعال شد', 'حسین موسوی', '۱۴۰۵/۰۶/۰۱'],
              ].map(([title, actor, date]) => (
                <button
                  className="flex items-center gap-3 rounded-xl border border-border p-4 text-start hover:bg-muted/30"
                  key={title}
                  onClick={() =>
                    onNotice(`جزئیات فعالیت «${title}» باز شد.`, 'info')
                  }
                  type="button"
                >
                  <Clock3 aria-hidden="true" className="size-5 text-primary" />
                  <span>
                    <strong className="block">{title}</strong>
                    <small className="text-muted-foreground">
                      {actor} · {date}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          </Panel>
        </TabsContent>
      </Tabs>
    </div>
  );
}
