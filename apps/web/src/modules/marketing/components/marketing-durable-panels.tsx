'use client';
import type { ToastTone } from '@/components/ui/toast';

import { MARKETING_ASSET_PAGE_SIZE } from '@nora/contracts';
import type {
  AuthenticatedActor,
  CustomerAffairsMarketingIntakeViewV1,
  MarketingAssetKind,
  MarketingAssetViewV1,
  MarketingCampaignViewV1,
  MarketingAssetPageV1,
  MarketingSegmentPageQueryV1,
} from '@nora/contracts';
import {
  Calculator,
  ChevronLeft,
  ChevronRight,
  Eye,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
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
import { Badge, Card, EmptyState } from '@/components/ui/surfaces';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { marketingApi } from '../api/records-client';
import { campaignChannelLabels } from '../model/marketing';
import {
  AUTOMATION_NODE_SIZE,
  automationCanvasSize,
  automationDraftFromAsset,
  automationEdgeLines,
  automationInputFromDraft,
  automationNodePoint,
  automationPortPoint,
  contentDraftFromAsset,
  contentInputFromDraft,
  emptyContentDraft,
  emptyMessageFormState,
  scheduledMessagePayload,
  type AutomationDraft,
  type AutomationPort,
  type ContentDraft,
} from '../model/durable-records';

import { AudienceToolbar } from './audience-toolbar';
import {
  audienceMatches,
  audienceStatusLabels,
  audienceSourceLabel,
  audienceRuleLabels,
  audienceKindLabels,
} from '../model/audience-presentation';

type Notice = (message: string, tone?: ToastTone) => void;

function useMarketingData(
  kinds: MarketingAssetKind[],
  includeCampaigns = true,
  loadAssetPage?: () => Promise<MarketingAssetPageV1>,
) {
  const [actor, setActor] = useState<AuthenticatedActor | null>(null);
  const [campaigns, setCampaigns] = useState<MarketingCampaignViewV1[]>([]);
  const [assetResult, setAssetResult] = useState<
    MarketingAssetViewV1[] | MarketingAssetPageV1
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const key = kinds.join(',');
  const revision = useRef({ id: 0 });
  const load = useCallback(async () => {
    const request = ++revision.current.id;
    setLoading(true);
    setError('');
    try {
      const [access, campaignResponse, assetPageResponse, ...assetResponses] =
        await Promise.all([
          marketingApi.access(),
          includeCampaigns ? marketingApi.campaigns() : null,
          loadAssetPage?.(),
          ...(key ? key.split(',') : []).map((kind) =>
            marketingApi.assets(kind as MarketingAssetKind),
          ),
        ]);
      if (request !== revision.current.id) return;
      setActor(access);
      setCampaigns(campaignResponse?.data ?? []);
      setAssetResult(
        assetPageResponse ??
          assetResponses.flatMap((response) => response.data),
      );
    } catch (reason) {
      if (request !== revision.current.id) return;
      setError(
        reason instanceof Error ? reason.message : 'دریافت داده انجام نشد.',
      );
    } finally {
      if (request === revision.current.id) setLoading(false);
    }
  }, [key, includeCampaigns, loadAssetPage]);
  useEffect(() => {
    const requestState = revision.current;
    const timer = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(timer);
      requestState.id++;
    };
  }, [load]);
  return {
    actor,
    campaigns,
    assets: Array.isArray(assetResult) ? assetResult : assetResult.data,
    assetPage: Array.isArray(assetResult) ? null : assetResult,
    loading,
    error,
    load,
  };
}

function LoadState({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  if (loading)
    return (
      <Card className="p-6 text-center" role="status">
        در حال دریافت رکوردها…
      </Card>
    );
  if (!error) return null;
  return (
    <Card className="grid gap-3 p-6 text-center" role="alert">
      <p>{error}</p>
      <Button
        aria-label="تلاش دوباره"
        className="justify-self-center"
        onClick={onRetry}
        size="icon"
        title="تلاش دوباره"
        variant="outline"
      >
        <RefreshCw aria-hidden="true" className="size-4" />
      </Button>
    </Card>
  );
}

function AssetActions({
  item,
  onDelete,
  onEdit,
  onView,
}: {
  item: MarketingAssetViewV1;
  onDelete: () => void;
  onEdit: () => void;
  onView: () => void;
}) {
  return (
    <div className="flex gap-1">
      <Button
        aria-label={`مشاهده ${item.name}`}
        onClick={onView}
        size="icon"
        title="مشاهده"
        variant="outline"
      >
        <Eye aria-hidden="true" className="size-4" />
      </Button>
      <Button
        aria-label={`ویرایش ${item.name}`}
        onClick={onEdit}
        size="icon"
        title="ویرایش"
        variant="outline"
      >
        <Pencil aria-hidden="true" className="size-4" />
      </Button>
      <Button
        aria-label={`حذف ${item.name}`}
        onClick={onDelete}
        size="icon"
        title="حذف"
        variant="destructive"
      >
        <Trash2 aria-hidden="true" className="size-4" />
      </Button>
    </div>
  );
}

export function DurableSegmentsPanel({ onNotice }: { onNotice: Notice }) {
  const [name, setName] = useState('');
  const [rule, setRule] = useState('');
  const [editing, setEditing] = useState<MarketingAssetViewV1 | null>(null);
  const [viewing, setViewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const loadAssetPage = useCallback(
    () =>
      marketingApi.segmentPage({
        page,
        search,
        ...(statusFilter === 'all'
          ? {}
          : {
              status: statusFilter as NonNullable<
                MarketingSegmentPageQueryV1['status']
              >,
            }),
      }),
    [page, search, statusFilter],
  );
  const data = useMarketingData([], false, loadAssetPage);
  const [formError, setFormError] = useState('');
  const save = async () => {
    if (!data.actor?.branchIds[0] || name.trim().length < 2 || !rule.trim()) {
      setFormError('نام گروه و شرط را کامل وارد کنید.');
      return;
    }
    if (saving) return;
    setFormError('');
    setSaving(true);
    try {
      await marketingApi.saveAsset(
        {
          kind: 'SEGMENT',
          name: name.trim(),
          status: editing?.status ?? 'ACTIVE',
          payload: {
            rules: [
              { expression: rule.trim() },
              ...((editing?.payload.rules as unknown[] | undefined)?.slice(1) ??
                []),
            ],
          },
          ...(editing ? { expectedVersion: editing.version } : {}),
        },
        {
          ...(editing ? { id: editing.id } : {}),
          branchId: data.actor.branchIds[0],
        },
      );
      onNotice('سگمنت نام‌دار با قواعد نسخه‌دار ذخیره شد.');
      setEditorOpen(false);
      setName('');
      setRule('');
      setEditing(null);
      setViewing(false);
      await data.load();
    } catch (reason) {
      setFormError(
        reason instanceof Error ? reason.message : 'ذخیره گروه انجام نشد.',
      );
      onNotice(
        reason instanceof Error ? reason.message : 'ذخیره سگمنت انجام نشد.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="grid gap-4 text-right" dir="rtl">
      <LoadState
        error={data.error}
        loading={data.loading}
        onRetry={() => void data.load()}
      />
      <AudienceToolbar
        id="segments"
        search={search}
        onSearch={(value) => {
          setSearch(value);
          setPage(1);
        }}
        status={statusFilter}
        onStatus={(value) => {
          setStatusFilter(value);
          setPage(1);
        }}
        statuses={['ACTIVE', 'DRAFT', 'PAUSED', 'ARCHIVED'].map(
          (value) => [value, audienceStatusLabels[value]!] as const,
        )}
        disabled={data.loading || !!data.error}
        onAdd={() => {
          setName('');
          setRule('');
          setEditing(null);
          setViewing(false);
          setFormError('');
          setEditorOpen(true);
        }}
      />
      <Dialog
        open={editorOpen}
        onOpenChange={(open) => {
          if (!saving) setEditorOpen(open);
        }}
      >
        <DialogContent dir="rtl" className="max-w-2xl text-right">
          <DialogTitle>
            {viewing
              ? 'مشاهده گروه مخاطبان'
              : editing
                ? 'ویرایش گروه مخاطبان'
                : 'افزودن گروه مخاطبان'}
          </DialogTitle>
          <DialogDescription>
            مشخصات گروه و شرط دسته‌بندی مخاطبان
          </DialogDescription>
          <form
            className="grid gap-4 md:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <FormField
              id="durable-segment-name"
              label="نام گروه مخاطبان"
              required
            >
              <Input
                disabled={viewing || saving}
                id="durable-segment-name"
                required
                minLength={2}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </FormField>
            <FormField
              id="durable-segment-rule"
              label="شرط گروه مخاطبان"
              required
            >
              <Input
                disabled={viewing}
                id="durable-segment-rule"
                required
                placeholder="شرط عضویت در این گروه را وارد کنید"
                value={rule}
                onChange={(event) => setRule(event.target.value)}
              />
            </FormField>
            <div className="flex gap-2 md:col-span-2">
              {!viewing ? (
                <Button
                  aria-label={saving ? 'در حال ذخیره سگمنت' : 'ذخیره سگمنت'}
                  disabled={saving}
                  type="submit"
                  size="icon"
                  title="ذخیره سگمنت"
                >
                  <Save aria-hidden="true" className="size-4" />
                </Button>
              ) : null}
              {editing || viewing ? (
                <Button
                  type="button"
                  aria-label="بستن فرم سگمنت"
                  onClick={() => {
                    setEditorOpen(false);
                    setEditing(null);
                    setViewing(false);
                    setName('');
                    setRule('');
                  }}
                  size="icon"
                  title="بستن"
                  variant="outline"
                >
                  <X aria-hidden="true" className="size-4" />
                </Button>
              ) : null}
            </div>
            {formError ? (
              <p role="alert" className="text-destructive md:col-span-2">
                {formError}
              </p>
            ) : null}
          </form>
        </DialogContent>
      </Dialog>
      <AssetTable
        localized
        items={data.assetPage?.data ?? []}
        pagination={
          data.assetPage
            ? {
                page: data.assetPage.page,
                total: data.assetPage.total,
                onPageChange: setPage,
                disabled: data.loading || !!data.error,
              }
            : undefined
        }
        onDelete={async (item) => {
          if (!window.confirm(`گروه «${item.name}» حذف شود؟`)) return;
          try {
            await marketingApi.deleteAsset(item.id, item.version);
            await data.load();
            onNotice('سگمنت حذف شد.');
          } catch (reason) {
            onNotice(
              reason instanceof Error ? reason.message : 'حذف انجام نشد.',
              'error',
            );
          }
        }}
        onSelect={(item, mode) => {
          setEditorOpen(true);
          setFormError('');
          setEditing(mode === 'edit' ? item : null);
          setViewing(mode === 'view');
          setName(item.name);
          const rules = item.payload.rules as
            Array<{ expression?: string }> | undefined;
          setRule(rules?.[0]?.expression ?? '');
        }}
      />
    </section>
  );
}

type AssetPagination = {
  page: number;
  total: number;
  onPageChange: (page: number) => void;
  disabled: boolean;
};

function AssetTable({
  items,
  onDelete,
  onSelect,
  localized = false,
  pagination,
}: {
  localized?: boolean;
  pagination?: AssetPagination | undefined;
  items: MarketingAssetViewV1[];
  onDelete: (item: MarketingAssetViewV1) => void;
  onSelect: (item: MarketingAssetViewV1, mode: 'view' | 'edit') => void;
}) {
  if (!items.length)
    return (
      <EmptyState
        title="هنوز رکوردی ذخیره نشده است"
        description={
          localized
            ? 'از دکمه افزودن استفاده کنید یا فیلترها را تغییر دهید.'
            : 'فرم بالا را تکمیل و ذخیره کنید.'
        }
      />
    );
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-[44rem] text-sm">
        <thead className="bg-muted/50">
          <tr>
            <th className="p-3 text-start">نام</th>
            <th className="p-3 text-start">نوع</th>
            <th className="p-3 text-start">وضعیت</th>
            <th className="p-3 text-start">نسخه</th>
            <th className="p-3 text-start">عملیات</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr className="border-t border-border" key={item.id}>
              <td className="p-3 font-bold">{item.name}</td>
              <td className="p-3">
                {localized
                  ? (audienceKindLabels[item.kind] ?? 'مخاطب')
                  : item.kind}
              </td>
              <td className="p-3">
                <Badge>
                  {localized
                    ? (audienceStatusLabels[item.status] ?? 'نامشخص')
                    : item.status}
                </Badge>
              </td>
              <td className="p-3">{item.version.toLocaleString('fa-IR')}</td>
              <td className="p-3">
                <AssetActions
                  item={item}
                  onDelete={() => onDelete(item)}
                  onEdit={() => onSelect(item, 'edit')}
                  onView={() => onSelect(item, 'view')}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {pagination ? (
        <AssetPageControls pagination={pagination} label="گروه" />
      ) : null}
    </Card>
  );
}

function AssetPageControls({
  pagination,
  label,
}: {
  pagination: AssetPagination;
  label: string;
}) {
  return (
    <div className="flex items-center gap-3 border-t p-4">
      <span className="text-sm text-muted-foreground">
        {pagination.total.toLocaleString('fa-IR')} {label} · صفحه{' '}
        {pagination.page.toLocaleString('fa-IR')} از{' '}
        {Math.ceil(pagination.total / MARKETING_ASSET_PAGE_SIZE).toLocaleString(
          'fa-IR',
        )}
      </span>
      <Button
        size="icon"
        variant="outline"
        title="صفحه قبل"
        aria-label={`صفحه قبل ${label === 'گروه' ? 'گروه‌ها' : label}`}
        disabled={pagination.disabled || pagination.page <= 1}
        onClick={() => pagination.onPageChange(pagination.page - 1)}
      >
        <ChevronRight aria-hidden="true" className="size-4" />
      </Button>
      <Button
        size="icon"
        variant="outline"
        title="صفحه بعد"
        aria-label={`صفحه بعد ${label === 'گروه' ? 'گروه‌ها' : label}`}
        disabled={
          pagination.disabled ||
          pagination.page * MARKETING_ASSET_PAGE_SIZE >= pagination.total
        }
        onClick={() => pagination.onPageChange(pagination.page + 1)}
      >
        <ChevronLeft aria-hidden="true" className="size-4" />
      </Button>
    </div>
  );
}

const leadStages = { LEAD: 'سرنخ', ORDER: 'سفارش', SALE: 'فروش' } as const;

function LeadContactPhone({ id }: { id: string }) {
  const [value, setValue] = useState('در حال دریافت اطلاعات کامل تماس…');
  useEffect(() => {
    const controller = new AbortController();
    void marketingApi.intakePhone(id, controller.signal).then(
      ({ data }) => {
        if (!controller.signal.aborted) setValue(data.phone ?? '—');
      },
      () => {
        if (!controller.signal.aborted) setValue('دریافت اطلاعات انجام نشد.');
      },
    );
    return () => controller.abort();
  }, [id]);
  return <bdi dir="auto">{value}</bdi>;
}

export function DurableIntakesPanel({
  mode,
  onNotice,
}: {
  mode: 'leads' | 'scoring';
  onNotice: Notice;
}) {
  const data = useMarketingData(['SOURCE']);
  const [items, setItems] = useState<CustomerAffairsMarketingIntakeViewV1[]>(
    [],
  );
  const [error, setError] = useState('');
  const [phone, setPhone] = useState('');
  const [firstName, setFirstName] = useState('');
  const [entryDate, setEntryDate] = useState('');
  const [source, setSource] = useState('');
  const [campaignId, setCampaignId] = useState('none');
  const [lastFollowUpAt, setLastFollowUpAt] = useState('');
  const [ruleIds, setRuleIds] = useState<string[]>(['PHONE_VALID']);
  const [selected, setSelected] =
    useState<CustomerAffairsMarketingIntakeViewV1 | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [intakesLoading, setIntakesLoading] = useState(true);
  const [page, setPage] = useState(1);
  const visibleItems = items.filter(
    (item) =>
      (statusFilter === 'all' ||
        (mode === 'leads' ? (item.stage ?? 'LEAD') : item.status) ===
          statusFilter) &&
      (sourceFilter === 'all' || item.sourceCategory === sourceFilter) &&
      audienceMatches(search, [
        item.firstName,
        item.lastName,
        item.maskedPhone,
        item.firstName
          ? item.sourceCategory
          : audienceSourceLabel(item.sourceCategory),
        mode === 'leads'
          ? leadStages[item.stage ?? 'LEAD']
          : audienceStatusLabels[item.status],
        data.campaigns.find((campaign) => campaign.id === item.campaignId)
          ?.name,
      ]),
  );
  const sources = [
    ...new Set([
      ...data.assets.map((item) => item.name),
      ...items.map((item) => item.sourceCategory),
    ]),
  ].map(
    (value) =>
      [
        value,
        data.assets.some((item) => item.name === value)
          ? value
          : audienceSourceLabel(value),
      ] as const,
  );
  const totalPages = Math.max(1, Math.ceil(visibleItems.length / 25));
  const currentPage = Math.min(page, totalPages);
  const renderedItems = visibleItems.slice(
    (currentPage - 1) * 25,
    currentPage * 25,
  );
  const load = useCallback(async () => {
    setError('');
    setIntakesLoading(true);
    try {
      setItems((await marketingApi.intakes()).data);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'دریافت سرنخ‌ها انجام نشد.',
      );
    } finally {
      setIntakesLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  const toggleRule = (rule: string, checked: boolean) =>
    setRuleIds((current) =>
      checked
        ? [...new Set([...current, rule])]
        : current.filter((item) => item !== rule),
    );
  return (
    <section className="grid gap-4 text-right" dir="rtl">
      <LoadState
        error={data.error || error}
        loading={data.loading || intakesLoading}
        onRetry={() => {
          void data.load();
          void load();
        }}
      />
      {mode === 'leads' && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['همه مخاطبان', items.length],
            ...Object.entries(leadStages).map(
              ([stage, label]) =>
                [
                  label,
                  items.filter((item) => (item.stage ?? 'LEAD') === stage)
                    .length,
                ] as const,
            ),
          ].map(([label, count]) => (
            <Card key={label} className="p-4">
              <div className="text-sm text-muted-foreground">{label}</div>
              <strong className="text-2xl">
                {error || intakesLoading
                  ? '—'
                  : Number(count).toLocaleString('fa-IR')}
              </strong>
            </Card>
          ))}
        </div>
      )}
      <AudienceToolbar
        id={mode}
        search={search}
        onSearch={(value) => {
          setSearch(value);
          setPage(1);
        }}
        status={statusFilter}
        onStatus={(value) => {
          setStatusFilter(value);
          setPage(1);
        }}
        statuses={
          mode === 'leads'
            ? Object.entries(leadStages)
            : ['NEW', 'CONTACTED', 'QUALIFIED', 'NURTURE', 'LOST'].map(
                (value) => [value, audienceStatusLabels[value]!] as const,
              )
        }
        source={sourceFilter}
        onSource={(value) => {
          setSourceFilter(value);
          setPage(1);
        }}
        sources={sources}
        disabled={data.loading || intakesLoading || !!data.error || !!error}
        {...(mode === 'leads'
          ? {
              onAdd: () => {
                setPhone('');
                setFirstName('');
                setEntryDate('');
                setSource('');
                setCampaignId('none');
                setLastFollowUpAt('');
                setFormError('');
                setEditorOpen(true);
              },
            }
          : {})}
      />
      {mode === 'scoring' && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ['کل سرنخ‌ها', items.length],
            [
              'واجد شرایط',
              items.filter((item) => item.status === 'QUALIFIED').length,
            ],
            ['نتیجه فیلتر', visibleItems.length],
          ].map(([label, count]) => (
            <Card
              key={String(label)}
              className="border-t-2 border-t-primary/40 p-4"
            >
              <p className="text-sm text-muted-foreground">{label}</p>
              <strong className="text-2xl text-primary">
                {Number(count).toLocaleString('fa-IR')}
              </strong>
            </Card>
          ))}
        </div>
      )}
      {mode === 'leads' ? (
        <Dialog
          open={editorOpen}
          onOpenChange={(open) => {
            if (!busy) setEditorOpen(open);
          }}
        >
          <DialogContent
            dir="rtl"
            className="max-h-[85vh] max-w-3xl overflow-y-auto text-right"
          >
            <DialogTitle>افزودن سرنخ</DialogTitle>
            <DialogDescription>ثبت سرنخ و اتصال آن به کمپین</DialogDescription>
            <fieldset disabled={busy} className="grid gap-4 md:grid-cols-2">
              <FormField id="intake-first-name" label="عنوان" required>
                <Input
                  id="intake-first-name"
                  value={firstName}
                  maxLength={100}
                  onChange={(event) => setFirstName(event.target.value)}
                />
              </FormField>
              <FormField id="intake-date" label="تاریخ" required>
                <DatePicker
                  id="intake-date"
                  value={entryDate}
                  onChange={setEntryDate}
                />
              </FormField>
              <FormField id="intake-phone" label="تلفن" required>
                <Input
                  dir="ltr"
                  id="intake-phone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </FormField>
              <FormField id="intake-source" label="منبع ورود" required>
                <Select
                  value={source}
                  onValueChange={setSource}
                  disabled={busy}
                >
                  <SelectTrigger id="intake-source">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {data.assets
                      .filter(
                        (item) => item.branchId === data.actor?.branchIds[0],
                      )
                      .map((item) => [item.name, item.name] as const)
                      .map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="intake-campaign" label="کمپین">
                <Select value={campaignId} onValueChange={setCampaignId}>
                  <SelectTrigger id="intake-campaign">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">بدون کمپین</SelectItem>
                    {data.campaigns.map((campaign) => (
                      <SelectItem key={campaign.id} value={campaign.id}>
                        {campaign.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="intake-assignee" label="کارشناس فروش">
                <Input
                  dir="ltr"
                  id="intake-assignee"
                  readOnly
                  value="کاربر جاری"
                />
              </FormField>
              <FormField id="intake-follow-up" label="آخرین پیگیری">
                <DatePicker
                  id="intake-follow-up"
                  includeTime
                  value={lastFollowUpAt}
                  onChange={setLastFollowUpAt}
                />
              </FormField>
              <Button
                aria-label="ذخیره سرنخ جدید"
                className="justify-self-end md:col-span-2"
                disabled={busy}
                onClick={async () => {
                  if (busy) return;
                  if (!data.actor?.branchIds[0]) {
                    setFormError('دسترسی شعبه برای ثبت سرنخ موجود نیست.');
                    return;
                  }
                  if (
                    !firstName.trim() ||
                    !entryDate ||
                    !source ||
                    !phone.trim()
                  ) {
                    setFormError(
                      'عنوان، تلفن، تاریخ و منبع ورود را وارد کنید.',
                    );
                    return;
                  }
                  setBusy(true);
                  setFormError('');
                  try {
                    await marketingApi.createIntake(
                      {
                        firstName: firstName.trim(),
                        entryDate: new Date(
                          `${entryDate}T00:00:00+03:30`,
                        ).toISOString(),
                        phone,
                        sourceCategory: source,
                        campaignId: campaignId === 'none' ? null : campaignId,
                        status: 'NEW',
                        assigneeUserId: data.actor.userId,
                        lastFollowUpAt: lastFollowUpAt
                          ? new Date(lastFollowUpAt).toISOString()
                          : null,
                      },
                      data.actor.branchIds[0],
                    );
                    setPhone('');
                    setFirstName('');
                    setEntryDate('');
                    setEditorOpen(false);
                    await load();
                    onNotice('سرنخ ذخیره شد.');
                  } catch (reason) {
                    setFormError(
                      reason instanceof Error
                        ? reason.message
                        : 'ذخیره سرنخ انجام نشد.',
                    );
                    onNotice(
                      reason instanceof Error
                        ? reason.message
                        : 'ذخیره سرنخ انجام نشد.',
                      'error',
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
                size="icon"
                title="ذخیره سرنخ"
              >
                <Save aria-hidden="true" className="size-4" />
              </Button>
              <Button
                aria-label="پاک‌کردن فرم سرنخ"
                onClick={() => {
                  setPhone('');
                  setFirstName('');
                  setEntryDate('');
                  setSource('');
                  setCampaignId('none');
                  setLastFollowUpAt('');
                }}
                size="icon"
                title="پاک‌کردن فرم سرنخ"
                type="button"
                variant="outline"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
              {formError ? (
                <p role="alert" className="text-destructive md:col-span-2">
                  {formError}
                </p>
              ) : null}
            </fieldset>
          </DialogContent>
        </Dialog>
      ) : (
        <Card className="p-5">
          <p className="mb-4 text-sm text-muted-foreground">
            قواعد برقرار را انتخاب کنید؛ امتیاز فقط در سرور امور مشتریان محاسبه
            می‌شود.
          </p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {[
              'PHONE_VALID',
              'CAMPAIGN_ATTRIBUTED',
              'ASSIGNED',
              'FOLLOWED_UP',
              'STATUS_QUALIFIED',
            ].map((rule) => (
              <label
                className="flex items-center gap-2 rounded-lg border p-3"
                key={rule}
              >
                <Checkbox
                  disabled={busy}
                  checked={ruleIds.includes(rule)}
                  onCheckedChange={(value) => toggleRule(rule, value === true)}
                />
                {audienceRuleLabels[rule]}
              </label>
            ))}
          </div>
        </Card>
      )}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-right text-sm">
            <caption className="sr-only">فهرست سرنخ‌ها</caption>
            <thead className="bg-muted/50">
              <tr>
                {(mode === 'leads'
                  ? ['نام مخاطب', 'شماره تماس', 'منبع آشنایی', 'وضعیت']
                  : [
                      'تلفن محافظت‌شده',
                      'منبع ورود',
                      'کمپین',
                      'وضعیت',
                      'امتیاز',
                      'عملیات',
                    ]
                ).map((label) => (
                  <th scope="col" className="p-4" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {renderedItems.map((item) => (
                <tr key={item.id} className="border-t hover:bg-muted/30">
                  {mode === 'leads' ? (
                    <>
                      <td className="p-4">
                        <button
                          className="font-semibold hover:underline"
                          type="button"
                          onClick={() => setSelected(item)}
                        >
                          {[item.firstName, item.lastName]
                            .filter(Boolean)
                            .join(' ') || '—'}
                        </button>
                      </td>
                      <td className="p-4">
                        <span dir="ltr">{item.maskedPhone}</span>
                      </td>
                      <td className="p-4">
                        {item.firstName
                          ? item.sourceCategory
                          : audienceSourceLabel(item.sourceCategory)}
                      </td>
                      <td className="p-4">
                        <Badge>{leadStages[item.stage ?? 'LEAD']}</Badge>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="p-4 font-semibold">
                        <strong className="block">
                          {[item.firstName, item.lastName]
                            .filter(Boolean)
                            .join(' ')}
                        </strong>
                        <span dir="ltr">{item.maskedPhone}</span>
                        <small className="block">
                          {item.entryDate
                            ? new Date(item.entryDate).toLocaleDateString(
                                'fa-IR',
                                {
                                  timeZone: 'Asia/Tehran',
                                },
                              )
                            : '—'}
                        </small>
                      </td>
                      <td className="p-4">
                        {item.firstName
                          ? item.sourceCategory
                          : audienceSourceLabel(item.sourceCategory)}
                      </td>
                      <td className="p-4">
                        {data.campaigns.find(
                          (campaign) => campaign.id === item.campaignId,
                        )?.name ??
                          (item.campaignId ? 'کمپین متصل' : 'بدون کمپین')}
                      </td>
                      <td className="p-4">
                        <Badge>
                          {audienceStatusLabels[item.status] ?? 'نامشخص'}
                        </Badge>
                      </td>
                      <td className="p-4 font-semibold text-primary">
                        {item.score.toLocaleString('fa-IR')}
                      </td>
                      <td className="p-4">
                        <div className="flex gap-1">
                          <Button
                            size="icon"
                            variant="outline"
                            title="مشاهده"
                            aria-label={`مشاهده سرنخ ${item.maskedPhone}`}
                            onClick={() => setSelected(item)}
                          >
                            <Eye aria-hidden="true" className="size-4" />
                          </Button>
                          {
                            <Button
                              size="icon"
                              disabled={busy}
                              title="محاسبه امتیاز"
                              aria-label={`محاسبه امتیاز ${item.maskedPhone}`}
                              onClick={async () => {
                                if (busy) return;
                                setBusy(true);
                                try {
                                  await marketingApi.scoreIntake(
                                    item.id,
                                    ruleIds,
                                    item.version,
                                  );
                                  await load();
                                  onNotice('امتیاز سرور ذخیره شد.');
                                } catch (reason) {
                                  onNotice(
                                    reason instanceof Error
                                      ? reason.message
                                      : 'امتیازدهی انجام نشد.',
                                    'error',
                                  );
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              <Calculator
                                aria-hidden="true"
                                className="size-4"
                              />
                            </Button>
                          }
                        </div>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!intakesLoading && !visibleItems.length ? (
          <p className="p-8 text-center text-muted-foreground">
            مخاطبی مطابق فیلترها پیدا نشد.
          </p>
        ) : null}
        <div className="flex items-center gap-3 border-t p-4">
          <span className="text-sm text-muted-foreground">
            صفحه {currentPage.toLocaleString('fa-IR')} از{' '}
            {totalPages.toLocaleString('fa-IR')}
          </span>
          <Button
            size="icon"
            variant="outline"
            title="صفحه قبل"
            aria-label="صفحه قبل سرنخ‌ها"
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            title="صفحه بعد"
            aria-label="صفحه بعد سرنخ‌ها"
            disabled={currentPage >= totalPages}
            onClick={() => setPage(currentPage + 1)}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </Card>
      {selected ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <DialogContent
            dir="rtl"
            className="max-h-[85vh] max-w-3xl overflow-y-auto text-right"
          >
            <DialogTitle>جزئیات سرنخ</DialogTitle>
            <DialogDescription>اطلاعات تماس</DialogDescription>
            <div className="grid gap-3 md:grid-cols-3">
              {(
                [
                  ['نام', selected.firstName ?? '—'],
                  ['نام خانوادگی', selected.lastName ?? '—'],
                  ['تاریخ', selected.entryDate ?? '—'],
                  [
                    'تلفن',
                    data.actor?.permissions?.includes(
                      'customers.sensitive.read',
                    ) ? (
                      <LeadContactPhone key={selected.id} id={selected.id} />
                    ) : (
                      <bdi dir="ltr">{selected.maskedPhone}</bdi>
                    ),
                  ],
                  [
                    'منبع',
                    selected.firstName
                      ? selected.sourceCategory
                      : audienceSourceLabel(selected.sourceCategory),
                  ],
                  [
                    'وضعیت',
                    mode === 'leads'
                      ? leadStages[selected.stage ?? 'LEAD']
                      : (audienceStatusLabels[selected.status] ?? 'نامشخص'),
                  ],
                  [
                    'کمپین',
                    data.campaigns.find(
                      (campaign) => campaign.id === selected.campaignId,
                    )?.name ??
                      (selected.campaignId ? 'کمپین متصل' : 'بدون کمپین'),
                  ],
                  [
                    'کارشناس',
                    selected.assigneeUserId
                      ? 'کارشناس تعیین‌شده'
                      : 'تعیین نشده',
                  ],
                  ['آخرین پیگیری', selected.lastFollowUpAt ?? '—'],
                  ['امتیاز', String(selected.score)],
                  [
                    'قواعد امتیاز',
                    selected.scoreRuleIds
                      .map((rule) => audienceRuleLabels[rule] ?? 'قاعده دیگر')
                      .join('، ') || '—',
                  ],
                  ['ایجاد', selected.createdAt],
                  ['به‌روزرسانی', selected.updatedAt],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <small className="text-muted-foreground">{label}</small>
                  <p className="break-all font-bold">{value}</p>
                </div>
              ))}
              <Button
                aria-label="بستن جزئیات"
                onClick={() => setSelected(null)}
                size="icon"
                title="بستن"
                variant="outline"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  );
}

export function DurableSourceChart({ onNotice }: { onNotice: Notice }) {
  return <MarketingDirectoryPanel kind="SOURCE" onNotice={onNotice} />;
}

export function MarketingDirectoryPanel({
  kind,
  onNotice,
}: {
  kind: 'SOURCE' | 'AUDIENCE';
  onNotice: Notice;
}) {
  const [search, setSearch] = useState('');
  const [campaignFilter, setCampaignFilter] = useState('all');
  const [page, setPage] = useState(1);
  const isSource = kind === 'SOURCE';
  const loadDirectoryPage = useCallback(
    () =>
      marketingApi.directoryPage({
        kind,
        page,
        search,
        ...(campaignFilter !== 'all' && !isSource
          ? { campaignId: campaignFilter }
          : {}),
      }),
    [kind, page, search, campaignFilter, isSource],
  );
  const data = useMarketingData([], !isSource, loadDirectoryPage);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [campaignId, setCampaignId] = useState('none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [key, setKey] = useState('');
  const [deleting, setDeleting] = useState<MarketingAssetViewV1 | null>(null);
  const [audienceType, setAudienceType] = useState('segment');
  const [dataSource, setDataSource] = useState('customers');
  const [memberCount, setMemberCount] = useState('0');
  const [recordStatus, setRecordStatus] = useState('ACTIVE');
  const [editor, setEditor] = useState<{
    item: MarketingAssetViewV1;
    readOnly: boolean;
  } | null>(null);
  const beginEditor = (item: MarketingAssetViewV1, readOnly: boolean) => {
    setEditor({ item, readOnly });
    setName(item.name);
    setCampaignId(item.campaignId ?? 'none');
    setAudienceType(String(item.payload.audienceType ?? 'segment'));
    setDataSource(String(item.payload.dataSource ?? 'customers'));
    setMemberCount(String(item.payload.memberCount ?? '0'));
    setRecordStatus(item.status);
    setKey(crypto.randomUUID());
    setError('');
    setOpen(true);
  };
  const typeOptions = {
    segment: 'سگمنت پویا',
    corporate: 'مخاطب سازمانی',
    partner: 'آژانس همکار',
  };
  const sourceOptions = {
    customers: 'مشتریان',
    organizations: 'مشتریان سازمانی',
    marketing: 'سگمنت مارکتینگ',
  };
  const title = isSource ? 'منابع ورود' : 'مخاطبان کمپین';
  const items = data.assets;
  return (
    <section className="grid gap-4" dir="rtl">
      <LoadState
        error={data.error}
        loading={data.loading}
        onRetry={() => void data.load()}
      />
      <Card className="flex flex-wrap items-end gap-3 p-5">
        <div className="min-w-52 flex-1">
          <FormField id={`${kind}-search`} label="جست‌وجو">
            <Input
              id={`${kind}-search`}
              maxLength={240}
              value={search}
              onChange={(event) => {
                setPage(1);
                setSearch(event.target.value);
              }}
            />
          </FormField>
        </div>
        {!isSource ? (
          <FormField id="audience-campaign-filter" label="کمپین">
            <Select
              value={campaignFilter}
              onValueChange={(value) => {
                setPage(1);
                setCampaignFilter(value);
              }}
            >
              <SelectTrigger id="audience-campaign-filter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه کمپین‌ها</SelectItem>
                {data.campaigns.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : null}
        <Button
          size="icon"
          title="افزودن"
          aria-label={isSource ? 'افزودن منبع ورود' : 'افزودن مخاطبان کمپین'}
          disabled={data.loading || !data.actor?.branchIds[0]}
          onClick={() => {
            setEditor(null);
            setName('');
            setAudienceType('segment');
            setDataSource('customers');
            setMemberCount('0');
            setRecordStatus('ACTIVE');
            setCampaignId('none');
            setError('');
            setKey(crypto.randomUUID());
            setOpen(true);
          }}
        >
          <Plus aria-hidden="true" className="size-4" />
        </Button>
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full text-right text-sm">
          <thead>
            <tr className="border-b">
              <th className="p-4">نام</th>
              {!isSource ? <th className="p-4">کمپین</th> : null}
              {!isSource ? (
                <>
                  <th className="p-4">نوع</th>
                  <th className="p-4">تعداد برآوردی</th>
                  <th className="p-4">منبع داده</th>
                  <th className="p-4">وضعیت</th>
                </>
              ) : null}
              <th className="p-4">عملیات</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-b">
                <td className="p-4">{item.name}</td>
                {!isSource ? (
                  <td className="p-4">
                    {data.campaigns.find(
                      (campaign) => campaign.id === item.campaignId,
                    )?.name ?? 'بدون کمپین'}
                  </td>
                ) : null}
                {!isSource ? (
                  <>
                    <td className="p-4">
                      {typeOptions[
                        item.payload.audienceType as keyof typeof typeOptions
                      ] ?? '—'}
                    </td>
                    <td className="p-4">
                      {String(item.payload.memberCount ?? '—')}
                    </td>
                    <td className="p-4">
                      {sourceOptions[
                        item.payload.dataSource as keyof typeof sourceOptions
                      ] ?? '—'}
                    </td>
                    <td className="p-4">{audienceStatusLabels[item.status]}</td>
                  </>
                ) : null}
                <td className="p-4">
                  {!isSource ? (
                    <>
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label={`مشاهده ${item.name}`}
                        title="مشاهده"
                        disabled={busy}
                        onClick={() => beginEditor(item, true)}
                      >
                        <Eye aria-hidden="true" className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="outline"
                        aria-label={`ویرایش ${item.name}`}
                        title="ویرایش"
                        disabled={busy}
                        onClick={() => beginEditor(item, false)}
                      >
                        <Pencil aria-hidden="true" className="size-4" />
                      </Button>
                    </>
                  ) : null}
                  <Button
                    size="icon"
                    variant="outline"
                    className="text-destructive"
                    aria-label={`حذف ${item.name}`}
                    title="حذف"
                    disabled={busy}
                    onClick={() => {
                      setEditor(null);
                      setDeleting(item);
                      setError('');
                      setKey(crypto.randomUUID());
                    }}
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.loading && !items.length ? (
          <p className="p-8 text-center text-muted-foreground">
            رکوردی ثبت نشده است.
          </p>
        ) : null}
        {data.assetPage && data.assetPage.total > MARKETING_ASSET_PAGE_SIZE ? (
          <AssetPageControls
            label="رکورد"
            pagination={{
              page: data.assetPage.page,
              total: data.assetPage.total,
              disabled: data.loading || !!data.error,
              onPageChange: setPage,
            }}
          />
        ) : null}
      </Card>
      <Dialog
        open={open || !!deleting}
        onOpenChange={(value) => {
          if (!busy && !value) {
            setOpen(false);
            setDeleting(null);
          }
        }}
      >
        <DialogContent dir="rtl">
          <DialogTitle>{deleting ? 'حذف رکورد' : title}</DialogTitle>
          <DialogDescription>
            {deleting ? deleting.name : title}
          </DialogDescription>
          {deleting ? null : (
            <div className="grid gap-4">
              <FormField id={`${kind}-name`} label="نام" required>
                <Input
                  id={`${kind}-name`}
                  maxLength={isSource ? 80 : 200}
                  value={name}
                  disabled={busy || editor?.readOnly === true}
                  onChange={(event) => {
                    setName(event.target.value);
                    setKey(crypto.randomUUID());
                  }}
                />
              </FormField>
              {!isSource ? (
                <>
                  <FormField id="audience-type" label="نوع مخاطب">
                    <Select
                      value={audienceType}
                      disabled={busy || editor?.readOnly === true}
                      onValueChange={(value) => {
                        setAudienceType(value);
                        setKey(crypto.randomUUID());
                      }}
                    >
                      <SelectTrigger id="audience-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(typeOptions).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField id="audience-data-source" label="منبع داده">
                    <Select
                      value={dataSource}
                      disabled={busy || editor?.readOnly === true}
                      onValueChange={(value) => {
                        setDataSource(value);
                        setKey(crypto.randomUUID());
                      }}
                    >
                      <SelectTrigger id="audience-data-source">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(sourceOptions).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField id="audience-member-count" label="تعداد برآوردی">
                    <Input
                      id="audience-member-count"
                      disabled={busy || editor?.readOnly === true}
                      type="number"
                      min="0"
                      step="1"
                      value={memberCount}
                      onChange={(event) => {
                        setMemberCount(event.target.value);
                        setKey(crypto.randomUUID());
                      }}
                    />
                  </FormField>
                  <FormField id="audience-record-status" label="وضعیت">
                    <Select
                      value={recordStatus}
                      disabled={busy || editor?.readOnly === true}
                      onValueChange={(value) => {
                        setRecordStatus(value);
                        setKey(crypto.randomUUID());
                      }}
                    >
                      <SelectTrigger id="audience-record-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ACTIVE">فعال</SelectItem>
                        <SelectItem value="DRAFT">پیش‌نویس</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                </>
              ) : null}
              {!isSource ? (
                <FormField id="audience-campaign" label="کمپین">
                  <Select
                    value={campaignId}
                    disabled={busy || editor?.readOnly === true}
                    onValueChange={(value) => {
                      setCampaignId(value);
                      setKey(crypto.randomUUID());
                    }}
                  >
                    <SelectTrigger id="audience-campaign">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">بدون کمپین</SelectItem>
                      {data.campaigns.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              ) : null}
            </div>
          )}
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setDeleting(null);
              }}
            >
              انصراف
            </Button>
            {!editor?.readOnly ? (
              <Button
                disabled={busy || (!deleting && name.trim().length < 2)}
                onClick={async () => {
                  if (busy || !data.actor?.branchIds[0]) return;
                  setBusy(true);
                  setError('');
                  try {
                    if (deleting)
                      await marketingApi.deleteAsset(
                        deleting.id,
                        deleting.version,
                        key,
                      );
                    else
                      await marketingApi.saveAsset(
                        {
                          kind,
                          ...(editor
                            ? { expectedVersion: editor.item.version }
                            : {}),
                          name: name.trim(),
                          status: isSource ? 'ACTIVE' : recordStatus,
                          campaignId: campaignId === 'none' ? null : campaignId,
                          payload: isSource
                            ? {}
                            : { audienceType, dataSource, memberCount },
                        },
                        {
                          branchId: data.actor.branchIds[0],
                          key,
                          ...(editor ? { id: editor.item.id } : {}),
                        },
                      );
                    setOpen(false);
                    setDeleting(null);
                    await data.load();
                    onNotice('تغییرات ذخیره شد.');
                  } catch (reason) {
                    setError(
                      reason instanceof Error
                        ? reason.message
                        : 'ذخیره انجام نشد.',
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {deleting ? 'حذف' : 'ذخیره'}
              </Button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function DurableMessagesPanel({
  scheduled,
  onNotice,
}: {
  scheduled: boolean;
  onNotice: Notice;
}) {
  const data = useMarketingData(
    scheduled ? ['MESSAGE', 'SCHEDULE'] : ['MESSAGE', 'SEGMENT'],
  );
  const messages = data.assets.filter((item) => item.kind === 'MESSAGE');
  const segments = data.assets.filter((item) => item.kind === 'SEGMENT');
  const rows = data.assets.filter(
    (item) => item.kind === (scheduled ? 'SCHEDULE' : 'MESSAGE'),
  );
  const [editing, setEditing] = useState<MarketingAssetViewV1 | null>(null);
  const [viewing, setViewing] = useState(false);
  const [name, setName] = useState('');
  const [campaignId, setCampaignId] = useState('none');
  const [messageId, setMessageId] = useState('none');
  const [channels, setChannels] = useState<string[]>(['SMS']);
  const [scheduledChannel, setScheduledChannel] = useState('SMS');
  const [status, setStatus] = useState('DRAFT');
  const [audienceId, setAudienceId] = useState('none');
  const [body, setBody] = useState('');
  const [sendMode, setSendMode] = useState('NOW');
  const [sendAt, setSendAt] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const resetForm = () => {
    const empty = emptyMessageFormState();
    setEditing(null);
    setViewing(false);
    setName(empty.name);
    setCampaignId(empty.campaignId);
    setMessageId(empty.messageId);
    setChannels(empty.channels);
    setScheduledChannel(empty.scheduledChannel);
    setStatus(empty.status);
    setAudienceId(empty.audienceId);
    setBody(empty.body);
    setSendMode(empty.sendMode);
    setSendAt(empty.sendAt);
    setScheduledAt(empty.scheduledAt);
  };
  const fill = (item: MarketingAssetViewV1, mode: 'view' | 'edit') => {
    setEditing(mode === 'edit' ? item : null);
    setViewing(mode === 'view');
    setName(item.name);
    setCampaignId(item.campaignId ?? 'none');
    setMessageId(item.relatedAssetId ?? 'none');
    setChannels(
      Array.isArray(item.payload.channels)
        ? item.payload.channels.map(String)
        : [String(item.payload.channel ?? 'SMS')],
    );
    setScheduledChannel(String(item.payload.channel ?? 'SMS'));
    setStatus(item.status);
    setAudienceId(
      item.kind === 'MESSAGE' ? (item.relatedAssetId ?? 'none') : 'none',
    );
    setBody(String(item.payload.body ?? ''));
    setSendMode(String(item.payload.sendMode ?? 'NOW'));
    setSendAt(String(item.payload.sendAt ?? ''));
    setScheduledAt(item.scheduledAt ?? '');
  };
  const save = async () => {
    if (!data.actor?.branchIds[0]) return;
    try {
      await marketingApi.saveAsset(
        {
          kind: scheduled ? 'SCHEDULE' : 'MESSAGE',
          name,
          status,
          campaignId: campaignId === 'none' ? null : campaignId,
          relatedAssetId: scheduled
            ? messageId === 'none'
              ? null
              : messageId
            : audienceId === 'none'
              ? null
              : audienceId,
          scheduledAt: scheduled ? new Date(scheduledAt).toISOString() : null,
          payload: scheduled
            ? scheduledMessagePayload(scheduledChannel, status)
            : {
                channels,
                audience:
                  segments.find((item) => item.id === audienceId)?.name ?? '',
                body,
                sendMode,
                sendAt:
                  sendMode === 'SCHEDULED' && sendAt
                    ? new Date(sendAt).toISOString()
                    : null,
              },
          ...(editing ? { expectedVersion: editing.version } : {}),
        },
        {
          ...(editing ? { id: editing.id } : {}),
          branchId: data.actor.branchIds[0],
        },
      );
      resetForm();
      await data.load();
      onNotice(
        scheduled
          ? 'ارسال زمان‌بندی‌شده ذخیره شد؛ Provider متصل نیست.'
          : 'پیام به‌صورت رکورد داخلی ذخیره شد؛ ارسال خارجی انجام نشد.',
        'info',
      );
    } catch (reason) {
      onNotice(
        reason instanceof Error ? reason.message : 'ذخیره پیام انجام نشد.',
        'error',
      );
    }
  };
  return (
    <section className="grid gap-4">
      <LoadState
        error={data.error}
        loading={data.loading}
        onRetry={() => void data.load()}
      />
      <Card className="grid gap-4 p-5 md:grid-cols-2">
        <FormField
          id="message-record-name"
          label={scheduled ? 'عنوان ارسال' : 'نام پیام'}
          required
        >
          <Input
            disabled={viewing}
            id="message-record-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>
        {scheduled ? (
          <FormField
            id="message-record-template"
            label="پیام ذخیره‌شده"
            required
          >
            <Select
              disabled={viewing}
              value={messageId}
              onValueChange={setMessageId}
            >
              <SelectTrigger id="message-record-template">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">انتخاب کنید</SelectItem>
                {messages.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : null}
        <FormField id="message-record-campaign" label="کمپین">
          <Select
            disabled={viewing}
            value={campaignId}
            onValueChange={setCampaignId}
          >
            <SelectTrigger id="message-record-campaign">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">بدون کمپین</SelectItem>
              {data.campaigns.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        {scheduled ? (
          <FormField id="schedule-record-channel" label="کانال" required>
            <Select
              disabled={viewing}
              value={scheduledChannel}
              onValueChange={setScheduledChannel}
            >
              <SelectTrigger id="schedule-record-channel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(
                  ['SMS', 'EMAIL', 'WHATSAPP', 'PUSH_NOTIFICATION'] as const
                ).map((value) => (
                  <SelectItem key={value} value={value}>
                    {campaignChannelLabels[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        ) : (
          <fieldset className="grid gap-2" disabled={viewing}>
            <legend className="text-sm font-bold">کانال‌ها</legend>
            <div className="flex flex-wrap gap-3">
              {(['SMS', 'EMAIL', 'WHATSAPP', 'PUSH_NOTIFICATION'] as const).map(
                (value) => (
                  <label className="flex items-center gap-2" key={value}>
                    <Checkbox
                      checked={channels.includes(value)}
                      onCheckedChange={(checked) =>
                        setChannels((current) =>
                          checked
                            ? [...new Set([...current, value])]
                            : current.filter((channel) => channel !== value),
                        )
                      }
                    />
                    {campaignChannelLabels[value]}
                  </label>
                ),
              )}
            </div>
          </fieldset>
        )}
        {scheduled ? (
          <>
            <FormField id="message-record-time" label="زمان ارسال" required>
              <DatePicker
                id="message-record-time"
                includeTime
                readOnly={viewing}
                value={scheduledAt}
                onChange={setScheduledAt}
              />
            </FormField>
            <FormField id="message-record-status" label="وضعیت" required>
              <Select
                disabled={viewing}
                value={status}
                onValueChange={setStatus}
              >
                <SelectTrigger id="message-record-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['DRAFT', 'SCHEDULED', 'PAUSED', 'CANCELLED'].map(
                    (value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ),
                  )}
                </SelectContent>
              </Select>
            </FormField>
          </>
        ) : (
          <>
            <FormField
              id="message-record-audience"
              label="سگمنت مخاطب"
              required
            >
              <Select
                disabled={viewing}
                value={audienceId}
                onValueChange={setAudienceId}
              >
                <SelectTrigger id="message-record-audience">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">انتخاب کنید</SelectItem>
                  {segments.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="message-record-body" label="متن پیام" required>
              <Textarea
                disabled={viewing}
                id="message-record-body"
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </FormField>
            <FormField id="message-record-send-mode" label="روش ارسال" required>
              <Select
                disabled={viewing}
                value={sendMode}
                onValueChange={setSendMode}
              >
                <SelectTrigger id="message-record-send-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NOW">فوری</SelectItem>
                  <SelectItem value="SCHEDULED">زمان‌بندی‌شده</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            {sendMode === 'SCHEDULED' ? (
              <FormField
                id="message-record-send-at"
                label="زمان ارسال"
                required
              >
                <DatePicker
                  id="message-record-send-at"
                  includeTime
                  readOnly={viewing}
                  value={sendAt}
                  onChange={setSendAt}
                />
              </FormField>
            ) : null}
          </>
        )}
        <Button
          aria-label="پیام جدید"
          onClick={resetForm}
          size="icon"
          title="پیام جدید"
          type="button"
          variant="outline"
        >
          <Plus aria-hidden="true" className="size-4" />
        </Button>
        {!viewing ? (
          <div className="flex justify-end md:col-span-2" dir="rtl">
            <Button
              aria-label={scheduled ? 'ذخیره ارسال' : 'ذخیره پیام'}
              onClick={() => void save()}
              size="icon"
              title="ذخیره"
            >
              <Save aria-hidden="true" className="size-4" />
            </Button>
          </div>
        ) : null}
      </Card>
      <AssetTable
        items={rows}
        onDelete={async (item) => {
          try {
            await marketingApi.deleteAsset(item.id, item.version);
            await data.load();
            onNotice('رکورد حذف شد.');
          } catch (reason) {
            onNotice(
              reason instanceof Error ? reason.message : 'حذف انجام نشد.',
              'error',
            );
          }
        }}
        onSelect={fill}
      />
    </section>
  );
}

const CONTENT_KIND = {
  forms: 'FORM',
  landing: 'LANDING_PAGE',
  links: 'SHORT_LINK',
} as const;

export function DurableContentPanel({
  tab,
  onNotice,
}: {
  tab: keyof typeof CONTENT_KIND;
  onNotice: Notice;
}) {
  const kind = CONTENT_KIND[tab];
  const data = useMarketingData([
    kind,
    ...(kind === 'LANDING_PAGE'
      ? (['FORM'] as const)
      : kind === 'FORM'
        ? (['LANDING_PAGE'] as const)
        : []),
  ]);
  const rows = data.assets.filter((item) => item.kind === kind);
  const related = data.assets.filter((item) =>
    kind === 'FORM' ? item.kind === 'LANDING_PAGE' : item.kind === 'FORM',
  );
  const [editing, setEditing] = useState<MarketingAssetViewV1 | null>(null);
  const [viewing, setViewing] = useState(false);
  const newDraft = (): ContentDraft => ({
    ...emptyContentDraft(),
    metricThree: tab === 'landing' ? '' : '0',
  });
  const [draft, setDraft] = useState<ContentDraft>(newDraft);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [pendingDelete, setPendingDelete] =
    useState<MarketingAssetViewV1 | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const typeLabels: Record<string, string> = {
    REGISTRATION: 'ثبت‌نام',
    CONTACT: 'تماس',
    SURVEY: 'نظرسنجی',
    LEAD: 'جذب سرنخ',
  };
  const statusLabels: Record<string, string> = {
    DRAFT: 'پیش‌نویس',
    ACTIVE: 'فعال',
    PAUSED: 'متوقف',
    ARCHIVED: 'بایگانی‌شده',
  };
  const normalize = (value: string) =>
    value.replace(/ي/g, 'ی').replace(/ك/g, 'ک').toLocaleLowerCase().trim();
  const visibleRows = rows.filter((item) =>
    normalize(
      [
        item.name,
        item.payload.type ? typeLabels[String(item.payload.type)] : '',
        statusLabels[item.status],
        data.campaigns.find((campaign) => campaign.id === item.campaignId)
          ?.name,
        item.payload.domainUrl,
        item.payload.targetUrl,
      ].join(' '),
    ).includes(normalize(search)),
  );
  const labels: readonly [string, string, string, string] =
    tab === 'forms'
      ? ['صفحه فرود', 'نرخ تکمیل', 'تعداد پاسخ', '']
      : tab === 'landing'
        ? ['دامنه یا سایت HTTP(S)', 'بازدید', 'تبدیل', 'آخرین انتشار']
        : ['نشانی مقصد HTTP(S)', 'لینک کوتاه HTTP(S)', 'کلیک', 'تبدیل'];
  const updateDraft = <K extends keyof ContentDraft>(
    key: K,
    value: ContentDraft[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));
  const save = async () => {
    if (busy) return;
    if (!data.actor?.branchIds[0]) {
      setFormError('دسترسی شعبه برای ثبت محتوا موجود نیست.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      await marketingApi.saveAsset(contentInputFromDraft(tab, draft), {
        ...(editing ? { id: editing.id } : {}),
        branchId: data.actor.branchIds[0],
      });
      setEditing(null);
      setViewing(false);
      setDraft(newDraft());
      setOpen(false);
      await data.load();
      onNotice(
        'رکورد محتوا با نسخه پایدار ذخیره شد؛ انتشار وب‌سایت انجام نشد.',
        'info',
      );
    } catch (reason) {
      setFormError(
        reason instanceof Error ? reason.message : 'ذخیره محتوا انجام نشد.',
      );
      onNotice(
        reason instanceof Error ? reason.message : 'ذخیره محتوا انجام نشد.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };
  const fill = (item: MarketingAssetViewV1, mode: 'view' | 'edit') => {
    setEditing(mode === 'edit' ? item : null);
    setViewing(mode === 'view');
    setDraft(contentDraftFromAsset(item));
    setFormError('');
    setOpen(true);
  };
  return (
    <section className="grid gap-4 text-right" dir="rtl">
      <LoadState
        error={data.error}
        loading={data.loading}
        onRetry={() => void data.load()}
      />
      <Card className="flex flex-wrap items-end gap-4 p-5">
        <div className="min-w-60 flex-1">
          <FormField id="content-list-search" label="جست‌وجوی محتوا">
            <Input
              id="content-list-search"
              type="search"
              placeholder="نام، کمپین یا نشانی را جست‌وجو کنید"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </FormField>
        </div>
        <Button
          aria-label="افزودن محتوا"
          title="افزودن محتوا"
          size="icon"
          disabled={data.loading || !!data.error}
          onClick={() => {
            setEditing(null);
            setViewing(false);
            setDraft(newDraft());
            setFormError('');
            setOpen(true);
          }}
        >
          <Plus aria-hidden="true" className="size-4" />
        </Button>
      </Card>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[85vh] max-w-3xl overflow-y-auto text-right"
        >
          <DialogTitle>
            {viewing
              ? 'مشاهده محتوا'
              : editing
                ? 'ویرایش محتوا'
                : 'افزودن محتوا'}
          </DialogTitle>
          <DialogDescription>
            {tab === 'forms'
              ? 'فرم'
              : tab === 'landing'
                ? 'صفحه فرود'
                : 'لینک رهگیری'}
          </DialogDescription>
          <form
            className="grid gap-4 md:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <fieldset disabled={busy} className="contents">
              <FormField id="content-record-name" label="نام" required>
                <Input
                  disabled={viewing}
                  id="content-record-name"
                  required
                  minLength={2}
                  value={draft.name}
                  onChange={(event) => updateDraft('name', event.target.value)}
                />
              </FormField>
              {tab === 'forms' ? (
                <FormField id="content-record-type" label="نوع" required>
                  <Select
                    disabled={viewing}
                    value={draft.type}
                    onValueChange={(value) => updateDraft('type', value)}
                  >
                    <SelectTrigger id="content-record-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['REGISTRATION', 'CONTACT', 'SURVEY', 'LEAD'].map(
                        (value) => (
                          <SelectItem key={value} value={value}>
                            {typeLabels[value]}
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                </FormField>
              ) : null}
              <FormField id="content-record-campaign" label="کمپین">
                <Select
                  disabled={viewing}
                  value={draft.campaignId}
                  onValueChange={(value) => updateDraft('campaignId', value)}
                >
                  <SelectTrigger id="content-record-campaign">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">بدون کمپین</SelectItem>
                    {data.campaigns.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="content-record-status" label="وضعیت" required>
                <Select
                  disabled={viewing}
                  value={draft.status}
                  onValueChange={(value) => updateDraft('status', value)}
                >
                  <SelectTrigger id="content-record-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED'].map((value) => (
                      <SelectItem key={value} value={value}>
                        {statusLabels[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="content-record-primary" label={labels[0]} required>
                <Input
                  dir={tab === 'forms' ? 'rtl' : 'ltr'}
                  disabled={viewing}
                  id="content-record-primary"
                  required
                  value={draft.primary}
                  onChange={(event) =>
                    updateDraft('primary', event.target.value)
                  }
                />
              </FormField>
              <FormField
                id="content-record-secondary"
                label={labels[1]}
                required
              >
                <Input
                  disabled={viewing}
                  id="content-record-secondary"
                  required
                  dir={tab === 'forms' ? 'ltr' : undefined}
                  value={draft.metricOne}
                  onChange={(event) =>
                    updateDraft('metricOne', event.target.value)
                  }
                />
              </FormField>
              <FormField
                id="content-record-metric-two"
                label={labels[2]}
                required
              >
                <Input
                  disabled={viewing}
                  id="content-record-metric-two"
                  required
                  type="number"
                  min={0}
                  dir="ltr"
                  value={draft.metricTwo}
                  onChange={(event) =>
                    updateDraft('metricTwo', event.target.value)
                  }
                />
              </FormField>
              {labels[3] ? (
                <FormField
                  id="content-record-metric-three"
                  label={labels[3]}
                  required
                >
                  {tab === 'landing' ? (
                    <DatePicker
                      includeTime
                      withinDialog
                      required
                      readOnly={viewing}
                      id="content-record-metric-three"
                      value={draft.metricThree}
                      onChange={(value) => updateDraft('metricThree', value)}
                    />
                  ) : (
                    <Input
                      disabled={viewing}
                      id="content-record-metric-three"
                      dir="ltr"
                      value={draft.metricThree}
                      onChange={(event) =>
                        updateDraft('metricThree', event.target.value)
                      }
                    />
                  )}
                </FormField>
              ) : null}
              {tab === 'landing' || tab === 'forms' ? (
                <FormField
                  id="content-record-related"
                  label={tab === 'forms' ? 'صفحه فرود متصل' : 'فرم متصل'}
                >
                  <Select
                    disabled={viewing}
                    value={draft.relatedId}
                    onValueChange={(value) => updateDraft('relatedId', value)}
                  >
                    <SelectTrigger id="content-record-related">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">بدون رکورد متصل</SelectItem>
                      {related.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              ) : null}
              {tab === 'links' ? (
                <FormField id="content-record-expiry" label="تاریخ انقضا">
                  <DatePicker
                    id="content-record-expiry"
                    includeTime
                    readOnly={viewing}
                    value={draft.expiresAt}
                    onChange={(value) => updateDraft('expiresAt', value)}
                  />
                </FormField>
              ) : null}
              {!viewing ? (
                <Button
                  aria-label="ذخیره رکورد محتوا"
                  className="justify-self-end md:col-span-2"
                  disabled={busy}
                  type="submit"
                  size="icon"
                  title="ذخیره"
                >
                  <Save aria-hidden="true" className="size-4" />
                </Button>
              ) : null}
            </fieldset>
            {formError ? (
              <p role="alert" className="text-destructive md:col-span-2">
                {formError}
              </p>
            ) : null}
          </form>
        </DialogContent>
      </Dialog>
      <Card className="overflow-hidden">
        <div className="border-b p-4">
          {visibleRows.length.toLocaleString('fa-IR')} رکورد
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm">
            <caption className="sr-only">فهرست محتوای مارکتینگ</caption>
            <thead className="bg-muted/50">
              <tr>
                {[
                  'نام',
                  ...(tab === 'forms' ? ['نوع'] : []),
                  'کمپین',
                  labels[0],
                  labels[1],
                  labels[2],
                  'وضعیت',
                  'عملیات',
                ].map((label) => (
                  <th key={label} scope="col" className="p-4">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((item) => {
                const row = contentDraftFromAsset(item);
                return (
                  <tr key={item.id} className="border-t hover:bg-muted/30">
                    <td className="p-4 font-medium">{item.name}</td>
                    {tab === 'forms' ? (
                      <td className="p-4">{typeLabels[row.type] ?? 'سایر'}</td>
                    ) : null}
                    <td className="p-4">
                      {data.campaigns.find(
                        (campaign) => campaign.id === item.campaignId,
                      )?.name ?? 'بدون کمپین'}
                    </td>
                    <td
                      className="max-w-64 truncate p-4"
                      title={row.primary}
                      dir={tab === 'forms' ? 'rtl' : 'ltr'}
                    >
                      {row.primary || '—'}
                    </td>
                    <td className="p-4">{row.metricOne || '۰'}</td>
                    <td className="p-4">{row.metricTwo || '۰'}</td>
                    <td className="p-4">
                      {statusLabels[item.status] ?? 'نامشخص'}
                    </td>
                    <td className="p-4">
                      <AssetActions
                        item={item}
                        onView={() => fill(item, 'view')}
                        onEdit={() => fill(item, 'edit')}
                        onDelete={() => {
                          setPendingDelete(item);
                          setDeleteError('');
                        }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!data.loading && !visibleRows.length ? (
          <p className="p-8 text-center text-muted-foreground">
            {search
              ? 'رکوردی مطابق جست‌وجو پیدا نشد.'
              : 'هنوز محتوایی ثبت نشده است.'}
          </p>
        ) : null}
      </Card>
      <Dialog
        open={!!pendingDelete}
        onOpenChange={(value) => {
          if (!value && !deleting) setPendingDelete(null);
        }}
      >
        <DialogContent dir="rtl" className="text-right">
          <DialogTitle>حذف محتوا</DialogTitle>
          <DialogDescription>
            آیا «{pendingDelete?.name}» از فهرست محتوا حذف شود؟
          </DialogDescription>
          {deleteError ? (
            <p role="alert" className="text-destructive">
              {deleteError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              size="icon"
              variant="outline"
              title="انصراف"
              aria-label="انصراف از حذف محتوا"
              disabled={deleting}
              onClick={() => setPendingDelete(null)}
            >
              <X aria-hidden="true" className="size-4" />
            </Button>
            <Button
              size="icon"
              variant="destructive"
              title="تأیید حذف"
              aria-label="تأیید حذف محتوا"
              disabled={deleting}
              onClick={async () => {
                if (!pendingDelete || deleting) return;
                setDeleting(true);
                setDeleteError('');
                try {
                  await marketingApi.deleteAsset(
                    pendingDelete.id,
                    pendingDelete.version,
                  );
                  setPendingDelete(null);
                  await data.load();
                  onNotice('رکورد محتوا حذف شد.');
                } catch (reason) {
                  setDeleteError(
                    reason instanceof Error ? reason.message : 'حذف انجام نشد.',
                  );
                } finally {
                  setDeleting(false);
                }
              }}
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function AutomationGraphCanvas({
  draft,
  onPortSelect,
}: {
  draft: AutomationDraft;
  onPortSelect?: ((nodeId: string, port: AutomationPort) => void) | undefined;
}) {
  const edgeLines = automationEdgeLines(draft);
  const canvas = automationCanvasSize(draft.nodes.length);
  return (
    <div className="overflow-auto rounded-2xl border border-border bg-muted/20">
      <svg
        aria-label="اتصال‌های ذخیره‌شده گراف اتوماسیون"
        className="block w-full min-w-80"
        style={{ aspectRatio: `${canvas.width} / ${canvas.height}` }}
        role="group"
        viewBox={`0 0 ${canvas.width} ${canvas.height}`}
      >
        <defs>
          <marker
            id="marketing-automation-arrow"
            markerHeight="5"
            markerWidth="5"
            orient="auto"
            refX="4"
            refY="2.5"
            viewBox="0 0 5 5"
          >
            <path d="M 0 0 L 5 2.5 L 0 5 z" fill="currentColor" />
          </marker>
        </defs>
        {edgeLines.map((edge, index) => (
          <line
            data-source-port={edge.sourcePort}
            data-target-port={edge.targetPort}
            data-source={edge.source}
            data-target={edge.target}
            key={`${edge.source}-${edge.target}-${index}`}
            markerEnd="url(#marketing-automation-arrow)"
            stroke="currentColor"
            strokeWidth="2"
            x1={edge.sourcePoint.x}
            x2={edge.targetPoint.x}
            y1={edge.sourcePoint.y}
            y2={edge.targetPoint.y}
          />
        ))}
        {draft.nodes.map((node, index) => {
          const point = automationNodePoint(index, draft.nodes.length);
          return (
            <Fragment key={node.id}>
              <foreignObject
                data-node={node.id}
                x={point.x - AUTOMATION_NODE_SIZE.width / 2}
                y={point.y - AUTOMATION_NODE_SIZE.height / 2}
                width={AUTOMATION_NODE_SIZE.width}
                height={AUTOMATION_NODE_SIZE.height}
              >
                <div className="box-border size-full overflow-auto rounded-2xl border-2 border-primary/30 bg-surface p-4 text-center shadow-sm">
                  <strong>{node.title}</strong>
                  <small className="mt-2 block break-all font-mono text-[10px] text-muted-foreground">
                    {node.id}
                  </small>
                </div>
              </foreignObject>
              {(['top', 'right', 'bottom', 'left'] as const).map((port) => {
                const position = automationPortPoint(point, port);
                return (
                  <foreignObject
                    key={port}
                    data-node-port={`${node.id}:${port}`}
                    x={position.x - 12}
                    y={position.y - 12}
                    width={24}
                    height={24}
                  >
                    <button
                      aria-label={`درگاه ${port} ${node.title}`}
                      className="grid size-full place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                      disabled={!onPortSelect}
                      onClick={() => onPortSelect?.(node.id, port)}
                      title={`انتخاب درگاه ${port}`}
                      type="button"
                    >
                      <span
                        aria-hidden="true"
                        className="size-3 rounded-full bg-primary"
                      />
                    </button>
                  </foreignObject>
                );
              })}
            </Fragment>
          );
        })}
      </svg>
    </div>
  );
}

export function DurableAutomationBuilder({ onNotice }: { onNotice: Notice }) {
  const data = useMarketingData(['AUTOMATION'], false);
  const emptyAutomation = (): AutomationDraft => ({
    name: 'اتوماسیون جدید',
    nodes: [{ id: crypto.randomUUID(), title: 'شروع' }],
    edges: [],
  });
  const [draft, setDraft] = useState<AutomationDraft>(emptyAutomation);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [sourcePort, setSourcePort] = useState<AutomationPort>('right');
  const [targetPort, setTargetPort] = useState<AutomationPort>('left');
  const [viewing, setViewing] = useState(false);
  const addStage = () =>
    setDraft((current) => ({
      ...current,
      nodes: [
        ...current.nodes,
        {
          id: crypto.randomUUID(),
          title: `مرحله ${(current.nodes.length + 1).toLocaleString('fa-IR')}`,
        },
      ],
    }));
  return (
    <section className="grid gap-4">
      <LoadState
        error={data.error}
        loading={data.loading}
        onRetry={() => void data.load()}
      />
      <Card className="grid gap-4 p-5">
        <FormField id="automation-name" label="نام اتوماسیون">
          <Input
            id="automation-name"
            disabled={viewing}
            value={draft.name}
            onChange={(event) =>
              setDraft((current) => ({ ...current, name: event.target.value }))
            }
          />
        </FormField>
        <AutomationGraphCanvas
          draft={draft}
          onPortSelect={
            viewing
              ? undefined
              : (nodeId, port) => {
                  if (!source) {
                    setSource(nodeId);
                    setSourcePort(port);
                  } else {
                    setTarget(nodeId);
                    setTargetPort(port);
                  }
                }
          }
        />
        <div className="flex flex-wrap gap-2">
          <Button
            aria-label="افزودن مرحله"
            disabled={viewing}
            onClick={addStage}
            size="icon"
            title="افزودن مرحله"
            variant="outline"
          >
            <Plus aria-hidden="true" className="size-4" />
          </Button>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <FormField id="edge-source" label="گره مبدا">
            <Select value={source} onValueChange={setSource}>
              <SelectTrigger id="edge-source">
                <SelectValue placeholder="انتخاب" />
              </SelectTrigger>
              <SelectContent>
                {draft.nodes.map((node) => (
                  <SelectItem key={node.id} value={node.id}>
                    {node.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="edge-target" label="گره مقصد">
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger id="edge-target">
                <SelectValue placeholder="انتخاب" />
              </SelectTrigger>
              <SelectContent>
                {draft.nodes.map((node) => (
                  <SelectItem key={node.id} value={node.id}>
                    {node.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="edge-source-port" label="درگاه مبدا">
            <Select
              disabled={viewing}
              value={sourcePort}
              onValueChange={(value) => setSourcePort(value as AutomationPort)}
            >
              <SelectTrigger id="edge-source-port">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['top', 'right', 'bottom', 'left'] as const).map((port) => (
                  <SelectItem key={port} value={port}>
                    {port}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField id="edge-target-port" label="درگاه مقصد">
            <Select
              disabled={viewing}
              value={targetPort}
              onValueChange={(value) => setTargetPort(value as AutomationPort)}
            >
              <SelectTrigger id="edge-target-port">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['top', 'right', 'bottom', 'left'] as const).map((port) => (
                  <SelectItem key={port} value={port}>
                    {port}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </div>
        <Button
          aria-label="اتصال گره‌ها"
          disabled={viewing || !source || !target || source === target}
          onClick={() =>
            setDraft((current) => ({
              ...current,
              edges: [
                ...current.edges,
                { source, target, sourcePort, targetPort },
              ],
            }))
          }
          size="icon"
          title="اتصال گره‌ها"
        >
          <Link2 aria-hidden="true" className="size-4" />
        </Button>
        <p className="text-sm text-muted-foreground">
          {draft.edges.length.toLocaleString('fa-IR')} اتصال معتبر چهارسمتی
          تعریف شده است.
        </p>
        <ul className="grid gap-2 text-sm">
          {draft.edges.map((edge, index) => (
            <li
              className="rounded-lg border border-border p-2"
              key={`${edge.source}-${edge.target}-${index}`}
            >
              {draft.nodes.find((node) => node.id === edge.source)?.title ??
                edge.source}{' '}
              · {edge.sourcePort} → {edge.targetPort} ·{' '}
              {draft.nodes.find((node) => node.id === edge.target)?.title ??
                edge.target}
            </li>
          ))}
        </ul>
        <Button
          aria-label="ذخیره اتوماسیون"
          disabled={viewing}
          onClick={async () => {
            if (!data.actor?.branchIds[0]) return;
            try {
              const saved = await marketingApi.saveAsset(
                automationInputFromDraft(draft),
                {
                  ...(draft.id ? { id: draft.id } : {}),
                  branchId: data.actor.branchIds[0],
                },
              );
              setDraft(automationDraftFromAsset(saved.data));
              await data.load();
              onNotice(
                'گراف اتوماسیون ذخیره شد؛ هیچ اجرای خارجی انجام نشد.',
                'info',
              );
            } catch (reason) {
              onNotice(
                reason instanceof Error
                  ? reason.message
                  : 'ذخیره اتوماسیون انجام نشد.',
                'error',
              );
            }
          }}
          size="icon"
          title="ذخیره اتوماسیون"
        >
          <Save aria-hidden="true" className="size-4" />
        </Button>
      </Card>
      <Button
        aria-label="اتوماسیون جدید"
        className="justify-self-start"
        onClick={() => {
          setDraft(emptyAutomation());
          setViewing(false);
          setSource('');
          setTarget('');
        }}
        size="icon"
        title="اتوماسیون جدید"
        variant="outline"
      >
        <Plus aria-hidden="true" className="size-4" />
      </Button>
      <AssetTable
        items={data.assets}
        onDelete={async (item) => {
          try {
            await marketingApi.deleteAsset(item.id, item.version);
            await data.load();
          } catch (reason) {
            onNotice(
              reason instanceof Error ? reason.message : 'حذف انجام نشد.',
              'error',
            );
          }
        }}
        onSelect={(item, mode) => {
          setDraft(automationDraftFromAsset(item));
          setViewing(mode === 'view');
        }}
      />
    </section>
  );
}
