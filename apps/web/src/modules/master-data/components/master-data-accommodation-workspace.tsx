'use client';
import hotelList from './hotel-directory.module.css';
import { HotelImageStrip } from './hotel-images';
import { HotelPublicationAction } from '../../integrations/components/hotel-publication';
import { HotelProfileInformation } from './hotel-profile-information';
import { useMasterDataColumnFilters } from './master-data-column-filters';
import {
  MasterDataDateRangeFilter,
  useMasterDataDateRange,
} from './master-data-date-range-filter';

import type {
  MasterAccommodationSummary,
  MasterDataRecord,
  MasterDataResource,
  MasterDataStatus,
} from '@nora/contracts';
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Database,
  Eye,
  FilePenLine,
  FileSpreadsheet,
  Hotel,
  ImageIcon,
  Layers3,
  Link2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TableProperties,
  Upload,
  UtensilsCrossed,
} from 'lucide-react';
import Link from '@/i18n/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMasterDataResourceAccess } from '@/modules/iam/access-context';

import { Button, buttonVariants } from '@/components/ui/button';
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
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  PaginationShell,
  Skeleton,
} from '@/components/ui/surfaces';
import {
  masterDataApi,
  MasterDataApiError,
  type MasterDataLogoChange,
} from '../api/client';
import { MasterDataDeleteButton } from './master-data-delete-button';
import { MasterDataFilterActions } from './master-data-filter-actions';
import { MasterDataFilterBar } from './master-data-filter-bar';
import { getMasterDataDefinition } from '../model/catalog';
import { masterDataComplementKpi } from '../model/kpi-complement';
import {
  HotelImportPanel,
  type HotelImportCompleted,
} from './hotel-import-panel';
import {
  MasterDataLiveForm,
  type MasterDataFormMode,
} from './master-data-live-form';
import {
  MasterDataKpiGrid,
  type MasterDataKpiItem,
} from './master-data-kpi-grid';
import { MasterDataProfileDialog } from './master-data-profile-dialog';
import {
  MasterDataDetailItem,
  MasterDataDetailSection,
  MasterDataProfileIdentity,
} from './master-data-profile-details';
import { MasterDataLogoCell } from './master-data-logo-cell';

type AccommodationTab =
  'hotels' | 'chains' | 'meals' | 'facilities' | 'import' | 'combined';
type RequestState = 'loading' | 'ready' | 'error' | 'forbidden';

const tabs = [
  { id: 'hotels', label: 'هتل‌ها', icon: Hotel },
  { id: 'chains', label: 'زنجیره هتل', icon: Link2 },
  { id: 'meals', label: 'وعده و سرویس', icon: UtensilsCrossed },
  { id: 'facilities', label: 'امکانات', icon: Sparkles },
  { id: 'import', label: 'ورود گروهی Excel', icon: Upload },
  { id: 'combined', label: 'هتل ترکیبی', icon: Layers3 },
] as const;

const copy: Record<
  AccommodationTab,
  { title: string; description: string; action: string }
> = {
  hotels: {
    title: 'هتل‌ها',
    description: 'مدیریت مشخصات مرجع، موقعیت، تصاویر و فروش‌پذیری عمومی هتل‌ها',
    action: 'افزودن هتل',
  },
  chains: {
    title: 'زنجیره هتل',
    description: 'گروه‌بندی هتل‌های یک برند با کشور مبدأ و اطلاعات مرجع',
    action: 'افزودن زنجیره',
  },
  meals: {
    title: 'وعده غذایی و سرویس',
    description: 'کاتالوگ مستقل Meal Plan و Service Code با وعده‌های شامل‌شده',
    action: 'افزودن سرویس',
  },
  facilities: {
    title: 'امکانات هتل',
    description:
      'کاتالوگ مستقل امکانات، دسته‌بندی، آیکن و ارتباط چندبه‌چند با هتل',
    action: 'افزودن امکان',
  },
  import: {
    title: 'ورود گروهی هتل از Excel',
    description:
      'Import کنترل‌شده براساس Template رسمی، Mapping، Validation و جلوگیری از ثبت دوباره',
    action: 'Import جدید',
  },
  combined: {
    title: 'هتل ترکیبی',
    description:
      'رکورد نمایشی فروش متشکل از چند هتل واقعی با اولویت و شرایط استفاده',
    action: 'افزودن هتل ترکیبی',
  },
};

const emptySummary: MasterAccommodationSummary = {
  hotels: { total: 0, saleable: 0, countries: 0, cities: 0, incomplete: 0 },
  chains: { total: 0, active: 0, memberHotels: 0, incomplete: 0 },
  roomTypes: {
    total: 0,
    active: 0,
    standardCapacity: 0,
    pendingDomainApproval: 0,
  },
  mealServices: { total: 0, active: 0, mealPlans: 0, needsReview: 0 },
  facilities: { total: 0, active: 0, categories: 0, missingIcon: 0 },
  compositeHotels: {
    total: 0,
    active: 0,
    uniqueMemberHotels: 0,
    needsReview: 0,
  },
};

export function hotelKpiItems(
  summary: MasterAccommodationSummary,
  summaryLoaded: boolean,
): readonly MasterDataKpiItem[] {
  const chainMemberHotels = summary.chains.memberHotels;
  const chainMemberValue =
    summaryLoaded &&
    typeof chainMemberHotels === 'number' &&
    Number.isSafeInteger(chainMemberHotels) &&
    chainMemberHotels >= 0
      ? chainMemberHotels
      : '—';

  return [
    {
      label: 'کل هتل‌ها',
      value: summary.hotels.total,
      icon: Hotel,
      tone: 'sky',
    },
    {
      label: 'فروش‌پذیر',
      value: summary.hotels.saleable,
      icon: CheckCircle2,
      tone: 'emerald',
    },
    {
      label: 'کشورها / شهرها',
      value: `${summary.hotels.countries.toLocaleString('fa-IR')} / ${summary.hotels.cities.toLocaleString('fa-IR')}`,
      icon: MapPin,
      tone: 'violet',
    },
    {
      label: 'هتل‌های زنجیره‌ای',
      value: chainMemberValue,
      icon: Link2,
      tone: 'amber',
      hint: 'در کل اطلاعات پایه',
    },
  ];
}

function resourceFor(tab: AccommodationTab): MasterDataResource {
  if (tab === 'chains') return 'hotel-chains';
  if (tab === 'meals') return 'meal-services';
  if (tab === 'facilities') return 'facilities';
  if (tab === 'combined') return 'composite-hotels';
  return 'hotels';
}

function attribute(record: MasterDataRecord, key: string, fallback = '—') {
  const value = record.attributes[key];
  return value === null || value === undefined || value === ''
    ? fallback
    : String(value);
}

function chips(value: string) {
  const values = value.split(',').filter(Boolean);
  return values.length ? (
    <div className="flex max-w-72 flex-wrap gap-1.5">
      {values.slice(0, 4).map((item) => (
        <Badge className="bg-primary/8 text-primary" key={item}>
          {item}
        </Badge>
      ))}
      {values.length > 4 ? <Badge>+{values.length - 4}</Badge> : null}
    </div>
  ) : (
    <span className="text-muted-foreground">—</span>
  );
}

function StatusBadge({
  record,
  saleable = false,
}: {
  record: MasterDataRecord;
  saleable?: boolean;
}) {
  const active = record.status === 'active';
  const underReview =
    record.resource === 'meal-services' &&
    record.attributes.isUnderReview === true;
  const isSaleable =
    attribute(record, 'isSaleableReference', 'true') === 'true';
  return (
    <Badge
      className={
        underReview
          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
          : active && (!saleable || isSaleable)
            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            : active
              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : 'bg-muted text-muted-foreground'
      }
    >
      {underReview
        ? 'در حال بررسی'
        : !active
          ? 'غیرفعال'
          : saleable
            ? isSaleable
              ? 'فروش‌پذیر'
              : 'در حال بررسی'
            : 'فعال'}
    </Badge>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <MasterDataDetailItem label={label} value={value} />;
}

export function MasterDataAccommodationWorkspace() {
  const canUseResource = useMasterDataResourceAccess();
  const visibleTabs = useMemo(
    () => tabs.filter((item) => canUseResource(resourceFor(item.id))),
    [canUseResource],
  );
  const [tab, setTab] = useState<AccommodationTab>('hotels');
  const [records, setRecords] = useState<readonly MasterDataRecord[]>([]);
  const [summary, setSummary] =
    useState<MasterAccommodationSummary>(emptySummary);
  const summaryRequestRef = useRef(0);
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  const [requestState, setRequestState] = useState<RequestState>('loading');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<
    'all' | MasterDataStatus | 'under_review'
  >('active');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [countries, setCountries] = useState<readonly MasterDataRecord[]>([]);
  const [cities, setCities] = useState<readonly MasterDataRecord[]>([]);
  const [facilityCategories, setFacilityCategories] = useState<
    readonly string[]
  >([]);
  const [countryFilter, setCountryFilter] = useState('all');
  const [cityFilter, setCityFilter] = useState('all');
  const [starFilter, setStarFilter] = useState('all');
  const [mealCategoryFilter, setMealCategoryFilter] = useState('all');
  const [facilityCategoryFilter, setFacilityCategoryFilter] = useState('all');
  const [selected, setSelected] = useState<MasterDataRecord>();
  const [profileOpen, setProfileOpen] = useState(false);
  const [formMode, setFormMode] = useState<MasterDataFormMode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const fallback = visibleTabs[0];
    if (fallback && !visibleTabs.some((item) => item.id === tab)) {
      const frame = window.requestAnimationFrame(() => setTab(fallback.id));
      return () => window.cancelAnimationFrame(frame);
    }
  }, [tab, visibleTabs]);
  const current = copy[tab];
  const resource = resourceFor(tab);
  const resourceAllowed = visibleTabs.some((item) => item.id === tab);
  const definition = getMasterDataDefinition(resource);

  useEffect(() => {
    if (resourceAllowed) return;
    const frame = window.requestAnimationFrame(() => {
      setFormMode(null);
      setSelected(undefined);
      setProfileOpen(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [resourceAllowed]);
  const visibleCities = useMemo(
    () =>
      countryFilter === 'all'
        ? cities
        : cities.filter(
            (city) => attribute(city, 'countryId', '') === countryFilter,
          ),
    [cities, countryFilter],
  );
  const scopedFilters = useMemo(
    () => ({
      ...((tab === 'hotels' || tab === 'chains') && countryFilter !== 'all'
        ? { countryId: countryFilter }
        : {}),
      ...((tab === 'hotels' || tab === 'combined') && cityFilter !== 'all'
        ? { cityId: cityFilter }
        : {}),
      ...(tab === 'hotels' && starFilter !== 'all'
        ? { starRating: Number(starFilter) }
        : {}),
      ...(tab === 'meals' && mealCategoryFilter !== 'all'
        ? {
            mealServiceCategory: mealCategoryFilter as 'MEAL_PLAN' | 'SERVICE',
          }
        : {}),
      ...(tab === 'meals' && status !== 'all'
        ? { mealServiceStatus: status }
        : {}),
      ...(tab === 'facilities' && facilityCategoryFilter !== 'all'
        ? { facilityCategory: facilityCategoryFilter }
        : {}),
    }),
    [
      cityFilter,
      countryFilter,
      facilityCategoryFilter,
      mealCategoryFilter,
      status,
      starFilter,
      tab,
    ],
  );

  const loadSummary = useCallback(async () => {
    const requestId = ++summaryRequestRef.current;
    setSummaryLoaded(false);
    try {
      const response = await masterDataApi.accommodationSummary();
      if (requestId !== summaryRequestRef.current) return;
      setSummary(response.data);
      setSummaryLoaded(true);
    } catch {
      if (requestId !== summaryRequestRef.current) return;
      setSummary(emptySummary);
      setSummaryLoaded(false);
    }
  }, []);

  const { columnFilters, columnFilterControls, resetColumnFilters } =
    useMasterDataColumnFilters(resource, () => setPage(1));
  const {
    filters: dateFilters,
    props: dateRangeProps,
    reset: resetDateRange,
  } = useMasterDataDateRange(() => setPage(1));

  const load = useCallback(async () => {
    if (!resourceAllowed) {
      setRecords([]);
      setRequestState('forbidden');
      return;
    }
    if (tab === 'import') {
      setRequestState('ready');
      return;
    }
    setRequestState('loading');
    try {
      const response = await masterDataApi.list(resource, {
        ...columnFilters,
        ...dateFilters,
        search,
        status: tab === 'meals' || status === 'under_review' ? 'all' : status,
        sortBy: 'name',
        sortDirection: 'asc',
        page,
        pageSize: 25,
        ...scopedFilters,
      });
      setRecords(response.data);
      setTotal(response.meta.total);
      setRequestState('ready');
    } catch (error) {
      setRecords([]);
      setRequestState(
        error instanceof MasterDataApiError && error.status === 403
          ? 'forbidden'
          : 'error',
      );
    }
  }, [
    columnFilters,
    dateFilters,
    page,
    resource,
    resourceAllowed,
    scopedFilters,
    search,
    status,
    tab,
  ]);

  useEffect(() => {
    let cancelled = false;
    async function loadOptions(optionResource: MasterDataResource) {
      const rows: MasterDataRecord[] = [];
      for (let optionPage = 1; ; optionPage += 1) {
        const response = await masterDataApi.list(optionResource, {
          search: '',
          status: 'active',
          sortBy: 'name',
          sortDirection: 'asc',
          page: optionPage,
          pageSize: 100,
        });
        rows.push(...response.data);
        if (rows.length >= response.meta.total) return rows;
      }
    }
    void Promise.all([
      loadOptions('countries'),
      loadOptions('cities'),
      loadOptions('facilities'),
    ])
      .then(([countryRows, cityRows, facilityRows]) => {
        if (cancelled) return;
        setCountries(countryRows);
        setCities(cityRows);
        setFacilityCategories(
          [
            ...new Set(
              facilityRows
                .map((record) => attribute(record, 'category', ''))
                .filter(Boolean),
            ),
          ].sort((left, right) => left.localeCompare(right, 'fa')),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadSummary(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSummary]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 200);
    return () => window.clearTimeout(timer);
  }, [load]);

  const kpis = useMemo<readonly MasterDataKpiItem[]>(() => {
    if (tab === 'hotels') return hotelKpiItems(summary, summaryLoaded);
    if (tab === 'chains')
      return [
        {
          label: 'کل زنجیره‌ها',
          value: summary.chains.total,
          icon: Link2,
          tone: 'sky',
        },
        {
          label: 'زنجیره فعال',
          value: summary.chains.active,
          icon: CheckCircle2,
          tone: 'emerald',
        },
        {
          label: 'هتل‌های عضو',
          value: summary.chains.memberHotels,
          icon: Hotel,
          tone: 'violet',
        },
        {
          label: 'زنجیره غیرفعال',
          value: masterDataComplementKpi(
            summary.chains.total,
            summary.chains.active,
            summaryLoaded ? 'ready' : 'loading',
          ),
          icon: CircleAlert,
          tone: 'amber',
        },
      ];
    if (tab === 'meals')
      return [
        {
          label: 'کدهای سرویس',
          value: summary.mealServices.total,
          icon: UtensilsCrossed,
          tone: 'sky',
        },
        {
          label: 'فعال',
          value: summary.mealServices.active,
          icon: CheckCircle2,
          tone: 'emerald',
        },
        {
          label: 'Meal Plan',
          value: summary.mealServices.mealPlans,
          icon: Layers3,
          tone: 'violet',
        },
        {
          label: 'سرویس‌ها',
          value: masterDataComplementKpi(
            summary.mealServices.total,
            summary.mealServices.mealPlans,
            summaryLoaded ? 'ready' : 'loading',
          ),
          icon: CircleAlert,
          tone: 'amber',
        },
      ];
    if (tab === 'facilities')
      return [
        {
          label: 'کل امکانات',
          value: summary.facilities.total,
          icon: Sparkles,
          tone: 'sky',
        },
        {
          label: 'امکان فعال',
          value: summary.facilities.active,
          icon: CheckCircle2,
          tone: 'emerald',
        },
        {
          label: 'دسته‌ها',
          value: summary.facilities.categories,
          icon: Layers3,
          tone: 'violet',
        },
        {
          label: 'فاقد آیکن',
          value: summary.facilities.missingIcon,
          icon: ImageIcon,
          tone: 'amber',
        },
      ];
    if (tab === 'combined')
      return [
        {
          label: 'هتل‌های ترکیبی',
          value: summary.compositeHotels.total,
          icon: Layers3,
          tone: 'sky',
        },
        {
          label: 'فعال',
          value: summary.compositeHotels.active,
          icon: CheckCircle2,
          tone: 'emerald',
        },
        {
          label: 'هتل عضو یکتا',
          value: summary.compositeHotels.uniqueMemberHotels,
          icon: Hotel,
          tone: 'violet',
        },
        {
          label: 'هتل ترکیبی غیرفعال',
          value: masterDataComplementKpi(
            summary.compositeHotels.total,
            summary.compositeHotels.active,
            summaryLoaded ? 'ready' : 'loading',
          ),
          icon: CircleAlert,
          tone: 'amber',
        },
      ];
    return [];
  }, [summary, summaryLoaded, tab]);

  function changeTab(next: AccommodationTab) {
    if (!visibleTabs.some((item) => item.id === next)) return;
    setTab(next);
    setSearch('');
    resetColumnFilters();
    setStatus('active');
    setPage(1);
    setCountryFilter('all');
    setCityFilter('all');
    setStarFilter('all');
    setMealCategoryFilter('all');
    setFacilityCategoryFilter('all');
    setSelected(undefined);
    setProfileOpen(false);
    setNotice(null);
    setFormMode(null);
  }

  function selectProfile(record: MasterDataRecord) {
    setSelected(record);
    setProfileOpen(true);
  }

  function handleHotelImportCompleted({
    result,
    countryId,
    cityId,
  }: HotelImportCompleted) {
    setSearch('');
    resetColumnFilters();
    resetDateRange();
    setStatus('all');
    setCountryFilter(countryId);
    setCityFilter(cityId);
    setStarFilter('all');
    setPage(1);
    setSelected(undefined);
    setProfileOpen(false);
    setFormMode(null);
    setNotice(
      `ثبت Excel کامل شد: ${result.counts.created.toLocaleString('fa-IR')} هتل جدید، ${result.counts.updated.toLocaleString('fa-IR')} به‌روزرسانی و ${result.counts.skipped.toLocaleString('fa-IR')} مورد رد شد. فهرست مقصد نمایش داده شده است.`,
    );
    setTab('hotels');
    void loadSummary();
  }

  async function persist(
    values: Record<string, string>,
    logoChange?: MasterDataLogoChange,
  ) {
    try {
      const result = await masterDataApi.persistWithLogo({
        resource,
        values,
        title:
          `${definition.singularLabel} ${values.name ?? selected?.name ?? ''}`.trim(),
        ...(formMode === 'edit' && selected ? { existing: selected } : {}),
        ...(logoChange ? { logoChange } : {}),
      });
      setSelected(result.data);
      setNotice(
        result.warning ??
          (resource === 'meal-services'
            ? 'وعده و سرویس ثبت شد.'
            : `${definition.singularLabel} با ثبت Audit و نسخه جدید ${formMode === 'edit' ? 'ویرایش' : 'ثبت'} شد.`),
      );
      setFormMode(null);
      await Promise.all([load(), loadSummary()]);
    } catch (error) {
      throw new Error(
        error instanceof Error ? error.message : 'ذخیره اطلاعات ناموفق بود.',
      );
    }
  }

  async function afterDelete() {
    setSelected(undefined);
    setFormMode(null);
    setProfileOpen(false);
    setNotice('رکورد با موفقیت حذف شد.');
    if (records.length === 1 && page > 1) setPage(page - 1);
    else await load();
    await loadSummary();
  }

  async function downloadExcel() {
    if (tab === 'import') return;
    setExporting(true);
    try {
      const response = await masterDataApi.downloadExcel({
        resource,
        format: 'xlsx',
        filters: {
          ...columnFilters,
          ...dateFilters,
          search,
          status: tab === 'meals' || status === 'under_review' ? 'all' : status,
          sortBy: 'name',
          sortDirection: 'asc',
          ...scopedFilters,
        },
        columns:
          resource === 'meal-services'
            ? [
                ...new Set([
                  'code',
                  ...definition.fields.map((field) => field.key),
                  'status',
                ]),
              ]
            : definition.fields.map((field) => field.key),
        locale: 'fa-IR',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      downloadFile(response.blob, response.fileName);
      setNotice('خروجی Excel فیلترشده دریافت شد.');
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : 'خروجی Excel ناموفق بود.',
      );
    } finally {
      setExporting(false);
    }
  }

  function actions(record: MasterDataRecord) {
    return (
      <div className="flex flex-wrap justify-center gap-2">
        {record.resource === 'hotels' && (
          <HotelPublicationAction id={record.id} name={record.name} />
        )}
        <Button
          aria-label={`مشاهده ${record.name}`}
          onClick={() => {
            if (record.resource === 'hotels') selectProfile(record);
            else {
              setSelected(record);
              setFormMode('view');
            }
          }}
          size="icon"
          title={`مشاهده ${record.name}`}
          variant="outline"
        >
          <Eye aria-hidden="true" className="size-4" />
        </Button>
        <Button
          aria-label={`ویرایش ${record.name}`}
          onClick={() => {
            setSelected(record);
            setFormMode('edit');
          }}
          size="icon"
          title={`ویرایش ${record.name}`}
          variant="outline"
        >
          <FilePenLine aria-hidden="true" className="size-4" />
        </Button>
        <MasterDataDeleteButton record={record} onDeleted={afterDelete} />
      </div>
    );
  }

  function contextualFilters() {
    const countrySelect =
      tab === 'hotels' || tab === 'chains' ? (
        <FormField label={tab === 'chains' ? 'کشور مبدأ' : 'کشور'}>
          <Select
            onValueChange={(value) => {
              setCountryFilter(value);
              if (
                cityFilter !== 'all' &&
                !cities.some(
                  (city) =>
                    city.id === cityFilter &&
                    attribute(city, 'countryId', '') === value,
                )
              )
                setCityFilter('all');
              setPage(1);
            }}
            value={countryFilter}
          >
            <SelectTrigger aria-label="فیلتر کشور">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه کشورها</SelectItem>
              {countries.map((country) => (
                <SelectItem key={country.id} value={country.id}>
                  {country.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      ) : null;

    const citySelect =
      tab === 'hotels' || tab === 'combined' ? (
        <FormField label="شهر">
          <Select
            onValueChange={(value) => {
              setCityFilter(value);
              setPage(1);
            }}
            value={cityFilter}
          >
            <SelectTrigger aria-label="فیلتر شهر">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه شهرها</SelectItem>
              {visibleCities.map((city) => (
                <SelectItem key={city.id} value={city.id}>
                  {city.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      ) : null;

    if (tab === 'hotels')
      return (
        <>
          {countrySelect}
          {citySelect}
          <FormField label="درجه">
            <Select
              onValueChange={(value) => {
                setStarFilter(value);
                setPage(1);
              }}
              value={starFilter}
            >
              <SelectTrigger aria-label="فیلتر درجه هتل">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه درجات</SelectItem>
                {[5, 4, 3, 2, 1].map((rating) => (
                  <SelectItem key={rating} value={String(rating)}>
                    {rating.toLocaleString('fa-IR')} ستاره
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </>
      );
    if (tab === 'chains') return countrySelect;
    if (tab === 'combined') return citySelect;
    if (tab === 'meals')
      return (
        <FormField label="دسته">
          <Select
            onValueChange={(value) => {
              setMealCategoryFilter(value);
              setPage(1);
            }}
            value={mealCategoryFilter}
          >
            <SelectTrigger aria-label="فیلتر دسته سرویس">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه دسته‌ها</SelectItem>
              <SelectItem value="MEAL_PLAN">Meal Plan</SelectItem>
              <SelectItem value="SERVICE">Service</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      );
    if (tab === 'facilities')
      return (
        <FormField label="دسته">
          <Select
            onValueChange={(value) => {
              setFacilityCategoryFilter(value);
              setPage(1);
            }}
            value={facilityCategoryFilter}
          >
            <SelectTrigger aria-label="فیلتر دسته امکانات">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">همه دسته‌ها</SelectItem>
              {facilityCategories.map((category) => (
                <SelectItem key={category} value={category}>
                  {category}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      );
    return null;
  }

  function table() {
    const headers =
      tab === 'hotels'
        ? [
            'کد',
            'لوگو',
            'هتل',
            'کشور / شهر / منطقه',
            'زنجیره',
            'درجه',
            'فروش‌پذیری',
            'عملیات',
          ]
        : tab === 'chains'
          ? [
              'کد',
              'لوگو',
              'نام فارسی',
              'نام انگلیسی',
              'کشور مبدأ',
              'وب‌سایت',
              'تعداد هتل عضو',
              'وضعیت',
              'عملیات',
            ]
          : tab === 'meals'
            ? [
                'کد سرویس',
                'لوگو',
                'عنوان فارسی',
                'عنوان انگلیسی',
                'دسته',
                'وعده‌های شامل‌شده',
                'تعداد هتل مرتبط',
                'وضعیت',
                'عملیات',
              ]
            : [
                'کد',
                'لوگو',
                'آیکن',
                'عنوان فارسی',
                'عنوان انگلیسی',
                'دسته',
                'تعداد هتل مرتبط',
                'ترتیب نمایش',
                'وضعیت',
                'عملیات',
              ];
    return (
      <Card
        className={tab === 'hotels' ? hotelList.directory : 'overflow-x-auto'}
      >
        <div className="border-b border-border p-4 text-lg font-black">
          فهرست {current.title}
        </div>
        <table
          aria-label={`فهرست ${current.title}`}
          className={
            tab === 'hotels' ? hotelList.table : 'w-full min-w-[76rem] text-sm'
          }
        >
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              {headers.map((header) => (
                <th
                  className={
                    header === 'عملیات' ? 'p-4 text-center' : 'p-4 text-start'
                  }
                  key={header}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {records.map((record) => (
              <tr className="border-t border-border" key={record.id}>
                <td className="p-4 font-mono" dir="ltr">
                  {tab === 'hotels'
                    ? attribute(record, 'identificationCode')
                    : record.code}
                </td>
                <MasterDataLogoCell record={record} />
                {tab === 'hotels' ? (
                  <>
                    <td className="p-4">
                      <button
                        className="text-start font-bold text-foreground hover:text-primary focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => selectProfile(record)}
                        type="button"
                      >
                        {record.name}
                      </button>
                      {attribute(record, 'englishName', '')
                        .trim()
                        .toUpperCase() !== record.name.trim().toUpperCase() && (
                        <small
                          className="block text-muted-foreground"
                          dir="auto"
                        >
                          {attribute(record, 'englishName', '')}
                        </small>
                      )}
                    </td>
                    <td className="p-4">
                      {attribute(record, 'countryName')} ·{' '}
                      {attribute(record, 'cityName')} ·{' '}
                      {attribute(record, 'regionName')}
                    </td>
                    <td className="p-4">
                      {attribute(record, 'chainName', 'مستقل')}
                    </td>
                    <td className="p-4 text-amber-500">
                      {'★'.repeat(Number(attribute(record, 'starRating', '0')))}
                    </td>
                    <td className="p-4">
                      <StatusBadge record={record} saleable />
                    </td>
                  </>
                ) : tab === 'chains' ? (
                  <>
                    <td className="p-4 font-semibold">{record.name}</td>
                    <td className="p-4" dir="ltr">
                      {attribute(record, 'englishName')}
                    </td>
                    <td className="p-4">{attribute(record, 'countryName')}</td>
                    <td className="p-4" dir="ltr">
                      {attribute(record, 'website')}
                    </td>
                    <td className="p-4">
                      {Number(
                        attribute(record, 'hotelCount', '0'),
                      ).toLocaleString('fa-IR')}
                    </td>
                    <td className="p-4">
                      <StatusBadge record={record} />
                    </td>
                  </>
                ) : tab === 'meals' ? (
                  <>
                    <td className="p-4 font-semibold">{record.name}</td>
                    <td className="p-4" dir="ltr">
                      {attribute(record, 'englishName')}
                    </td>
                    <td className="p-4">
                      <Badge>
                        {attribute(record, 'category') === 'MEAL_PLAN'
                          ? 'Meal Plan'
                          : 'Service'}
                      </Badge>
                    </td>
                    <td className="p-4">
                      {chips(attribute(record, 'includedMeals', ''))}
                    </td>
                    <td className="p-4">
                      {Number(
                        attribute(record, 'hotelCount', '0'),
                      ).toLocaleString('fa-IR')}
                    </td>
                    <td className="p-4">
                      <StatusBadge record={record} />
                    </td>
                  </>
                ) : (
                  <>
                    <td className="p-4">
                      <Sparkles className="size-5 text-primary" />
                    </td>
                    <td className="p-4 font-semibold">{record.name}</td>
                    <td className="p-4" dir="ltr">
                      {attribute(record, 'englishName')}
                    </td>
                    <td className="p-4">{attribute(record, 'category')}</td>
                    <td className="p-4">
                      {Number(
                        attribute(record, 'hotelCount', '0'),
                      ).toLocaleString('fa-IR')}
                    </td>
                    <td className="p-4">
                      {attribute(record, 'displayOrder', '0')}
                    </td>
                    <td className="p-4">
                      <StatusBadge record={record} />
                    </td>
                  </>
                )}
                <td className="p-4 text-center">{actions(record)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    );
  }

  function profile() {
    if (!selected)
      return (
        <EmptyState
          description="برای مشاهده پروفایل ابتدا یک هتل ثبت یا انتخاب کنید."
          icon={Hotel}
          title="هتلی وجود ندارد"
        />
      );
    const stars = '★'.repeat(Number(attribute(selected, 'starRating', '0')));
    return (
      <div className="space-y-4">
        <MasterDataProfileIdentity
          eyebrow="پروفایل هتل"
          record={selected}
          title={selected.name}
        />
        <Button
          permission="master_data.update"
          variant="outline"
          onClick={() => {
            setProfileOpen(false);
            setFormMode('edit');
          }}
        >
          <FilePenLine aria-hidden="true" className="size-4" />
          ویرایش اطلاعات هتل
        </Button>
        <HotelProfileInformation record={selected} />
        <MasterDataDetailSection title="خلاصه هتل">
          <MasterDataDetailItem label="درجه" value={stars || '—'} />
          <MasterDataDetailItem
            label="موقعیت"
            value={`${attribute(selected, 'countryName')}، ${attribute(selected, 'cityName')}، ${attribute(selected, 'regionName')}`}
          />
          <MasterDataDetailItem
            label="زنجیره"
            value={attribute(selected, 'chainName', 'مستقل')}
          />
          <MasterDataDetailItem
            label="وضعیت فروش"
            value={<StatusBadge record={selected} saleable />}
          />
          <MasterDataDetailItem
            label="امکانات"
            value={attribute(selected, 'facilityNames', '')
              .split(',')
              .filter(Boolean)
              .length.toLocaleString('fa-IR')}
          />
          <MasterDataDetailItem
            label="نسخه"
            value={selected.version.toLocaleString('fa-IR')}
          />
          <MasterDataDetailItem label="Documents" value="—" />
        </MasterDataDetailSection>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <h3 className="mb-4 flex items-center gap-2 font-black">
              <Hotel className="size-5" /> مشخصات پایه
            </h3>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label="درجه" value={stars || '—'} />
              <Detail label="نام فارسی" value={selected.name} />
              <Detail
                label="نام انگلیسی"
                value={attribute(selected, 'englishName')}
              />
              <MasterDataDetailItem
                label="کد شناسایی"
                value={
                  <span
                    dir="auto"
                    className="inline-block max-w-full break-all rounded-lg bg-primary/5 px-3 py-2 font-mono text-sm text-primary"
                  >
                    {attribute(selected, 'identificationCode')}
                  </span>
                }
              />
              <Detail
                label="زنجیره"
                value={attribute(selected, 'chainName', 'مستقل')}
              />
              <Detail label="وب‌سایت" value={attribute(selected, 'website')} />
            </dl>
          </Card>
          <Card className="p-5">
            <h3 className="mb-4 flex items-center gap-2 font-black">
              <MapPin className="size-5" /> موقعیت و آدرس
            </h3>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail
                label="شهر / منطقه"
                value={`${attribute(selected, 'cityName')} · ${attribute(selected, 'regionName')}`}
              />
              <Detail label="آدرس" value={attribute(selected, 'address')} />
            </dl>
          </Card>
          <Card className="p-5">
            <h3 className="mb-4 flex items-center gap-2 font-black">
              <Clock3 className="size-5" /> زمان و سرویس
            </h3>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail
                label="ساعت ورود"
                value={attribute(selected, 'checkInTime')}
              />
              <Detail
                label="ساعت خروج"
                value={attribute(selected, 'checkOutTime')}
              />
              <Detail
                label="وعده و سرویس"
                value={attribute(selected, 'mealServiceNames')}
              />
              <Detail
                label="نوع‌های اتاق"
                value={attribute(selected, 'roomTypeNames')}
              />
              <Detail
                label="امکانات هتل"
                value={attribute(selected, 'facilityNames')}
              />
            </dl>
          </Card>
          <Card className="p-5">
            <h3 className="mb-4 flex items-center gap-2 font-black">
              <ImageIcon className="size-5" /> تصاویر هتل
            </h3>
            <HotelImageStrip
              main={String(selected.attributes.sourceMainImage ?? '')}
              gallery={String(selected.attributes.sourceGalleryImages ?? '')}
            />
          </Card>
        </div>
      </div>
    );
  }

  function combined() {
    return (
      <div className="space-y-4">
        {records.map((record) => {
          const names = attribute(record, 'memberHotelNames', '')
            .split(',')
            .filter(Boolean);
          const cities = attribute(record, 'memberCityNames', '').split(',');
          const ids = attribute(record, 'memberHotelIds', '').split(',');
          // Structured projection preserves commas in actual hotel/city names.
          try {
            const members: unknown = JSON.parse(
              attribute(record, 'memberHotels', '[]'),
            );
            if (Array.isArray(members) && members.length) {
              names.splice(
                0,
                names.length,
                ...members.map(
                  (member: { hotelName: string }) => member.hotelName,
                ),
              );
              cities.splice(
                0,
                cities.length,
                ...members.map(
                  (member: { cityName: string }) => member.cityName,
                ),
              );
            }
          } catch {
            /* Read-only fallback for older API projections. */
          }
          return (
            <Card className="overflow-hidden" key={record.id}>
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5">
                <div>
                  <h3 className="text-lg font-black">{record.name}</h3>
                  <p className="text-sm text-muted-foreground" dir="ltr">
                    {record.code}
                  </p>
                </div>
                <div className="flex gap-2">
                  <StatusBadge record={record} />
                  {actions(record)}
                </div>
              </header>
              <div className="overflow-x-auto px-5 pb-5">
                <table
                  aria-label="اقامت‌های هتل ترکیبی"
                  className="w-full min-w-[44rem] text-sm"
                >
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      {['ترتیب اقامت', 'هتل عضو', 'شهر / منطقه'].map((head) => (
                        <th className="p-3 text-start" key={head}>
                          {head}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {names.map((name, index) => (
                      <tr
                        className="border-t border-border"
                        key={`${record.id}-${ids[index]}`}
                      >
                        <td className="p-3">
                          <Badge>{(index + 1).toLocaleString('fa-IR')}</Badge>
                        </td>
                        <td className="p-3 font-semibold">{name}</td>
                        <td className="p-3">{cities[index] || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })}
      </div>
    );
  }

  const content =
    requestState === 'loading' ? (
      <div aria-label="در حال بارگذاری" className="space-y-3">
        {[0, 1, 2].map((item) => (
          <Skeleton className="h-20 w-full" key={item} />
        ))}
      </div>
    ) : requestState === 'forbidden' ? (
      <EmptyState
        description="مجوز master_data.read برای این بخش لازم است."
        icon={ShieldCheck}
        title="دسترسی وجود ندارد"
      />
    ) : requestState === 'error' ? (
      <ErrorState
        action={
          <Button onClick={() => void load()} size="sm" variant="outline">
            <RefreshCw className="size-4" /> تلاش دوباره
          </Button>
        }
        description="دریافت داده‌های اقامت از Backend ناموفق بود."
        title="خطا در دریافت اطلاعات"
      />
    ) : tab === 'import' ? (
      <div id="accommodation-import-panel">
        <HotelImportPanel onImported={handleHotelImportCompleted} />
      </div>
    ) : tab === 'combined' && records.length ? (
      combined()
    ) : records.length ? (
      table()
    ) : (
      <EmptyState
        action={
          <Button onClick={() => setFormMode('create')}>
            {current.action}
          </Button>
        }
        description="با فیلتر فعلی رکوردی پیدا نشد."
        icon={Database}
        title={`${current.title} خالی است`}
      />
    );

  const showFilters = tab !== 'import';

  if (!resourceAllowed) {
    return (
      <Alert description="دسترسی این بخش محدود شده است." title="دسترسی محدود" />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        actions={
          <>
            <Link
              className={`${buttonVariants({ variant: 'primary' })} !text-white hover:!text-white ms-auto`}
              href="/master-data/accommodation/hotel-rates"
            >
              <TableProperties className="size-4" /> قیمت‌گذاری هتل‌ها
            </Link>
            <Link
              className={buttonVariants({ variant: 'outline' })}
              href="/master-data"
            >
              <ArrowRight className="size-4" /> همه بخش‌ها
            </Link>
          </>
        }
        title={current.title}
      />
      <div className="flex w-full flex-wrap justify-end gap-2">
        <Button
          disabled={tab === 'import'}
          loading={exporting}
          onClick={() => void downloadExcel()}
          variant="outline"
        >
          <FileSpreadsheet className="size-4" /> خروجی اکسل
        </Button>
        <Button
          onClick={() => {
            if (tab === 'import') {
              document
                .getElementById('accommodation-import-panel')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              return;
            }
            setSelected(undefined);
            setFormMode('create');
          }}
        >
          <Plus className="size-4" /> {current.action}
        </Button>
      </div>
      {notice ? <Alert description={notice} title="نتیجه عملیات" /> : null}
      <Card className="overflow-x-auto p-2">
        <nav
          aria-label="زیرمجموعه‌های اقامت و هتل"
          className="flex min-w-max gap-1"
        >
          {visibleTabs.map((item) => {
            const Icon = item.icon;
            return (
              <button
                aria-current={tab === item.id ? 'page' : undefined}
                className="flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-background aria-[current=page]:text-primary aria-[current=page]:shadow-sm"
                key={item.id}
                onClick={() => changeTab(item.id)}
                type="button"
              >
                <Icon className="size-4" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </Card>
      {kpis.length ? (
        <MasterDataKpiGrid items={kpis} label={`شاخص‌های ${current.title}`} />
      ) : null}
      {showFilters ? (
        <MasterDataFilterBar>
          {columnFilterControls}
          <MasterDataDateRangeFilter
            idPrefix="accommodation-created"
            {...dateRangeProps}
          />
          <FormField id="accommodation-search" label="جستجو">
            <div className="relative">
              <Search className="absolute end-3 top-3.5 size-4 text-muted-foreground" />
              <Input
                className="pe-10"
                id="accommodation-search"
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder={`جستجو در ${current.title}`}
                value={search}
              />
            </div>
          </FormField>
          {contextualFilters()}
          <FormField label="وضعیت">
            <Select
              onValueChange={(value) => {
                setStatus(value as typeof status);
                setPage(1);
              }}
              value={status}
            >
              <SelectTrigger aria-label="فیلتر وضعیت">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه وضعیت‌ها</SelectItem>
                <SelectItem value="active">فعال</SelectItem>
                <SelectItem value="inactive">غیرفعال</SelectItem>
                {tab === 'meals' ? (
                  <SelectItem value="under_review">در حال بررسی</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </FormField>
          <MasterDataFilterActions
            onClear={() => {
              setSearch('');
              resetColumnFilters();
              resetDateRange();
              setStatus('active');
              setCountryFilter('all');
              setCityFilter('all');
              setStarFilter('all');
              setMealCategoryFilter('all');
              setFacilityCategoryFilter('all');
              setPage(1);
            }}
            onRefresh={() => void Promise.all([load(), loadSummary()])}
          />
        </MasterDataFilterBar>
      ) : null}
      {content}
      {showFilters ? (
        <div className="flex items-center justify-between gap-3">
          <PaginationShell
            currentPage={page}
            totalLabel={`${total.toLocaleString('fa-IR')} رکورد`}
          />
          <div className="flex gap-2">
            <Button
              disabled={page === 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              size="sm"
              variant="outline"
            >
              قبلی
            </Button>
            <Button
              disabled={page * 25 >= total}
              onClick={() => setPage((value) => value + 1)}
              size="sm"
              variant="outline"
            >
              بعدی
            </Button>
          </div>
        </div>
      ) : null}
      {formMode ? (
        <MasterDataLiveForm
          definition={definition}
          key={`${resource}-${formMode}-${selected?.id ?? 'new'}`}
          mode={formMode}
          onOpenChange={(open) => {
            if (!open) setFormMode(null);
          }}
          onPersist={persist}
          open
          {...(selected && formMode !== 'create' ? { record: selected } : {})}
        />
      ) : null}
      {selected?.resource === 'hotels' ? (
        <MasterDataProfileDialog
          onOpenChange={setProfileOpen}
          open={profileOpen}
          title="پروفایل هتل"
        >
          {profile()}
        </MasterDataProfileDialog>
      ) : null}
    </div>
  );
}
import { downloadFile } from '../api/download-file';
