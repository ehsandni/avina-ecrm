'use client';
import { tourHotelCheckIn } from '@nora/contracts';
import { wholePrice } from '../model/whole-price';
import { periodLabel } from '../model/period-label';
import { PublishedCombinedHotelRates } from './published-combined-hotel-rates';
import { tourDepartureOptions } from '../model/tour-departure-options';
import { RegisteredCombinedHotelPrices } from './registered-combined-hotel-prices';
import { packageHotelNights } from '../model/package-hotel-nights';
import { charterExcelPriceGroups } from './floating-price-rows';
import { CharterExcelPricing } from './charter-excel-pricing';
import { TourBulkPriceRange } from './tour-bulk-price-range';
import { describeDeparture } from './tour-bulk-price-model';
import {
  quoteCombinedHotels,
  registeredCombinedHotelDefinitions,
  matchesFlexibleHotelStay,
  type CombinedHotelPackageV1,
} from '@nora/contracts';
import {
  packageAmountToRial,
  packageRoomToRial,
  euroHotelPrice,
  euroMultiplier,
  validUsdPerEur,
  packageFieldsToRial,
} from '@nora/contracts';
import {
  initialTourHotelRateIds,
  initialPurchaseBatchId,
  availableTourHotelRateIds,
  salesHotelGrid,
  tourDraftChanged,
  tourPublicationBlockers,
} from '../model/tour-publication';
import { isOptionalOperationReason } from '@nora/contracts';

import { currencySymbol } from '@/lib/currency-symbol';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { WebsiteTourPreviewPrices } from './website-tour-preview-prices';

import type {
  LoginResponse,
  PackageTourCostGridV1,
  PackageTourHotelPurchaseBatchV1,
  PackageTourDraftV1,
  PackageTourPublicationV1,
  TourDepartureV1,
  PackageTourPriceFieldV1,
} from '@nora/contracts';
import {
  ArrowRight,
  Banknote,
  Calculator,
  ClipboardCheck,
  Hotel,
  Plane,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import Link from '@/i18n/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from '@/components/ui/surfaces';
import { packagePricingApi } from '../api/client';
import { TourPriceFields } from './tour-price-fields';
import {
  PackageCompositionSales,
  compositionSelectionKey,
} from './package-composition-sales';
import {
  applyPackageRoomSales,
  type PackageRoomSaleOverrideV1,
} from '@nora/contracts';
import { HotelRegisteredPeriods } from './hotel-registered-periods';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/overlays';
import {
  tourPriceFields,
  tourPriceFieldValues,
  validateTourPriceFields,
} from '@nora/contracts';
import { toursApi } from '@/modules/ticket-catalog/api/tours';
import { SiteDeleteDialog } from '@/modules/ticket-catalog/components/site-delete-dialog';
import { TourWorkspace } from '@/modules/ticket-catalog/components/tour-workspace';
import { listActiveCurrencyReferences } from '@/modules/ticket-catalog/api/references';
import { SourcePackageGenerator } from './source-package-generator';
import {
  isPairedPackageTemplate,
  packageGeneratorData,
} from '../model/package-generator-data';
import { packageBannerHref } from '../model/package-banner';
import { PackagePricingBreadcrumbs } from './package-pricing-breadcrumbs';
import {
  buildHotelOnlyPackageCompositions,
  packageRoomIdentity,
  packageRoomTitle,
  packageHotelStay,
  packageTourSelectionBatch,
  type TourRoomCurrencyAmount,
} from '@nora/contracts';

const displayAmounts = (
  amounts: readonly TourRoomCurrencyAmount[],
  field: 'sale' | 'profit',
) =>
  amounts
    .filter((item) => item[field] !== null && Number(item[field]) !== 0)
    .map(
      (item) =>
        `${field === 'sale' ? wholePrice(item[field]!) : item[field]} ${currencySymbol(item.currencyCode)}`,
    )
    .join(' + ') || '۰';

const roomColumns = [
  ['double', 'دوتخته'],
  ['single', 'یک‌تخته'],
  ['triple', 'سه‌تخته'],
  ['doubleChild', 'دوتخته + کودک'],
  ['doubleTwoChildren', 'دوتخته + دو کودک'],
  ['family', 'خانوادگی'],
] as const;

type Adjustment = {
  direction: 'increase' | 'decrease';
  mode: 'percent' | 'fixed';
  value: string;
};
const defaultAdjustment = (): Adjustment => ({
  direction: 'increase',
  mode: 'percent',
  value: '0',
});

export function TourPricingWorkspace() {
  const [hotelCombinations, setHotelCombinations] = useState<
    CombinedHotelPackageV1[]
  >([]);
  const [eventDraft, setEventDraft] =
    useState<PackageTourDraftV1['hotelEvent']>(null);
  const [usdPerEur, setUsdPerEur] = useState('');
  const [usdPerEurInput, setUsdPerEurInput] = useState('');
  const [convertToRial, setConvertToRial] = useState(false);
  const [rialRates, setRialRates] = useState<Record<string, string>>({
    IRR: '1',
  });
  const [rialError, setRialError] = useState('');
  const [purchaseSortRates, setPurchaseSortRates] = useState<
    Record<string, string>
  >({});
  const [session, setSession] = useState<LoginResponse | null>(null);
  const [tours, setTours] = useState<readonly TourDepartureV1[]>([]);
  const [tourPackageId, setTourPackageId] = useState('');
  const [selectedPeriods, setSelectedPeriods] = useState<string[]>([]);
  const [singlePeriod, setSinglePeriod] = useState(false);
  const [tourId, setTourId] = useState('');
  const [grid, setGrid] = useState<PackageTourCostGridV1 | null>(null);
  const [batchId, setBatchId] = useState('');
  const selectionRequest = useRef(0);
  const [adjustments, setAdjustments] = useState<Record<string, Adjustment>>(
    {},
  );
  const [priceFields, setPriceFields] = useState<PackageTourPriceFieldV1[]>(
    () => tourPriceFields(),
  );
  const values = tourPriceFieldValues(priceFields);
  const adultFlight = values.adultFlightSale;
  const adultFlightCurrency = values.adultFlightSaleCurrencyCode;
  const childFlight = values.childFlightSale;
  const childFlightCurrency = values.childFlightSaleCurrencyCode;
  const businessIncrease = values.businessUplift;
  const businessCurrency = values.businessUpliftCurrencyCode;
  const commissionMode = values.commissionMode;
  const commission =
    commissionMode === 'fixed'
      ? values.commissionAmount
      : values.commissionPercent;
  const commissionCurrency = values.commissionCurrencyCode;
  const [selectedHotelRateIds, setSelectedHotelRateIds] = useState<string[]>(
    [],
  );
  const [roomSaleOverrides, setRoomSaleOverrides] = useState<
    PackageRoomSaleOverrideV1[]
  >([]);
  const [selectedRoomKeys, setSelectedRoomKeys] = useState<string[]>([]);
  const [showPeriods, setShowPeriods] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false);
  const [familyAdults, setFamilyAdults] = useState('2');
  const [familyChildren, setFamilyChildren] = useState('0');
  const [draft, setDraft] = useState<PackageTourDraftV1 | null>(null);
  const [publications, setPublications] = useState<
    readonly PackageTourPublicationV1[]
  >([]);
  const [publicationId, setPublicationId] = useState('');
  const [publishReason, setPublishReason] = useState('');
  const [deletingDeparture, setDeletingDeparture] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionFeedback, setActionFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [loadingTours, setLoadingTours] = useState(true);
  const [loadingCosts, setLoadingCosts] = useState(false);
  const [error, setError] = useState('');
  const [costError, setCostError] = useState('');
  const [currencies, setCurrencies] = useState<
    readonly { code?: string; name: string }[]
  >([]);
  const [currenciesLoading, setCurrenciesLoading] = useState(true);
  const [currencyError, setCurrencyError] = useState('');
  const [excelTourKey, setExcelTourKey] = useState('');
  const tourKey = tourId + ':' + grid?.tour.version;
  const excelMode = excelTourKey === tourKey;
  const setExcelMode = useCallback(
    (active: boolean) => {
      setExcelTourKey((current) =>
        active ? tourKey : current === tourKey ? '' : current,
      );
    },
    [tourKey],
  );
  const loadCurrencies = useCallback(async () => {
    setCurrenciesLoading(true);
    setCurrencyError('');
    try {
      setCurrencies(await listActiveCurrencyReferences('package-management'));
    } catch (cause) {
      setCurrencyError(
        cause instanceof Error ? cause.message : 'دریافت ارزها ناموفق بود.',
      );
    } finally {
      setCurrenciesLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = globalThis.setTimeout(() => void loadCurrencies(), 0);
    return () => globalThis.clearTimeout(timer);
  }, [loadCurrencies]);

  const loadTours = useCallback(async () => {
    setLoadingTours(true);
    setError('');
    try {
      const currentSession = await packagePricingApi.session();
      const result = await packagePricingApi.tours(currentSession, true);
      setSession(currentSession);
      setTours(result.data);
      const requested = new URL(globalThis.location.href).searchParams;
      const requestedDepartureId = requested.get('departure');
      const requestedDeparture =
        result.data.find((item) => item.id === requestedDepartureId) ??
        (requested.get('batch')
          ? result.data.find(
              (item) =>
                item.package.destinationId === requested.get('city') &&
                item.branchId === requested.get('branch') &&
                (requested.has('nights')
                  ? matchesFlexibleHotelStay(
                      requested.get('from') ?? '',
                      requested.get('to') ?? '',
                      Number(requested.get('nights')),
                      item.startsOn,
                      item.endsOn,
                    )
                  : item.startsOn === requested.get('from') &&
                    item.endsOn === requested.get('to')),
            )
          : undefined);
      if (requestedDeparture) {
        setTourPackageId(requestedDeparture.package.id);
        await selectDeparture(
          requestedDeparture.id,
          currentSession,
          requested.get('batch') ?? undefined,
          requested.get('publication') ?? undefined,
        );
      }
    } catch (cause) {
      setSession(null);
      setTours([]);
      setError(
        cause instanceof Error
          ? cause.message
          : 'دریافت نوبت‌های تور ناموفق بود.',
      );
    } finally {
      setLoadingTours(false);
    }
    // The initial URL selection is restored once with the same authenticated
    // session used to load tours; later selections use the interactive handler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = globalThis.setTimeout(() => void loadTours(), 0);
    return () => globalThis.clearTimeout(timer);
  }, [loadTours]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    void packagePricingApi
      .tourBuyRates(session)
      .then((rates) => {
        if (active) {
          setPurchaseSortRates(rates);
          if (convertToRial && !draft?.rialConversion) {
            setRialRates(rates);
            setRialError('');
          }
        }
      })
      .catch(() => {
        if (active && convertToRial && !draft?.rialConversion)
          setRialError('دریافت نرخ خرید ارز ناموفق بود.');
      });
    return () => {
      active = false;
    };
  }, [convertToRial, session, draft]);

  function applyDraft(
    value: PackageTourDraftV1 | null,
    hotelRateIds: readonly string[] = value?.selectedHotelRateIds ?? [],
  ) {
    setDraft(value);
    setEventDraft(value?.hotelEvent ?? null);
    setUsdPerEur(value?.usdPerEur ?? '');
    setUsdPerEurInput(value?.usdPerEur ?? '');
    setConvertToRial(value?.convertToRial ?? false);
    setRialRates(value?.rialConversion ?? { IRR: '1' });
    setRialError('');
    setSelectedRoomKeys([...(value?.selectedRoomKeys ?? [])]);
    setRoomSaleOverrides([...(value?.roomSaleOverrides ?? [])]);
    setHotelCombinations([...(value?.hotelCombinations ?? [])]);
    setSelectedHotelRateIds([...hotelRateIds]);
    setShowGenerator(false);
    setAdjustments(
      Object.fromEntries(
        (value?.adjustments ?? []).map((item) => [
          item.hotelRateId,
          { direction: item.direction, mode: item.mode, value: item.value },
        ]),
      ),
    );
    setPriceFields(tourPriceFields(value ?? {}));
    setFamilyAdults(String(value?.familyAdults ?? 2));
    setFamilyChildren(String(value?.familyChildren ?? 0));
  }

  async function loadDraft(
    costGrid: PackageTourCostGridV1,
    purchaseBatchId: string,
    activeSession = session,
    requestedPublicationId?: string,
  ) {
    if (!activeSession || !purchaseBatchId) return;
    const request = ++selectionRequest.current;
    const tourDepartureId = costGrid.tour.id;
    setLoadingCosts(true);
    try {
      const [saved, versions] = await Promise.all([
        packagePricingApi.tourDraft(
          tourDepartureId,
          purchaseBatchId,
          activeSession,
        ),
        packagePricingApi.tourPublications(
          tourDepartureId,
          purchaseBatchId,
          activeSession,
        ),
      ]);
      if (request !== selectionRequest.current) return;
      applyDraft(
        saved,
        initialTourHotelRateIds(costGrid, purchaseBatchId, saved),
      );
      const source = costGrid.purchaseBatches.find(
        (item) => item.id === purchaseBatchId,
      );
      if (!saved && source?.registeredHotelRates)
        setHotelCombinations(registeredCombinedHotelDefinitions(source));
      setPublications(versions);
      setPublicationId(
        versions.some((item) => item.id === requestedPublicationId)
          ? requestedPublicationId!
          : (versions[0]?.id ?? ''),
      );
      setNotice(
        saved
          ? 'پیش‌نویس قبلی این بازه بارگذاری شد.'
          : 'برای این بازه هنوز پیش‌نویسی ذخیره نشده است.',
      );
    } catch (cause) {
      if (request !== selectionRequest.current) return;
      setCostError(
        cause instanceof Error ? cause.message : 'بازیابی پیش‌نویس ناموفق بود.',
      );
    } finally {
      if (request === selectionRequest.current) setLoadingCosts(false);
    }
  }

  function selectTourPackage(id: string) {
    setTourPackageId(id);
    void selectDeparture('');
  }

  async function selectDeparture(
    id: string,
    activeSession = session,
    requestedBatchId?: string,
    requestedPublicationId?: string,
    single = false,
    pairedBatchIndex?: number,
  ) {
    setSelectedPeriods([]);
    setSinglePeriod(single);
    const request = ++selectionRequest.current;
    applyDraft(null);
    setTourId(id);
    setExcelTourKey('');
    setGrid(null);
    setBatchId('');
    setCostError('');
    setAdjustments({});
    setRoomSaleOverrides([]);
    setDraft(null);
    setPublications([]);
    setPublicationId('');
    setNotice('');
    setActionFeedback(null);
    setLoadingCosts(!!id && !!activeSession);
    if (!id || !activeSession) return;
    try {
      const result = salesHotelGrid(
        await packagePricingApi.tourCosts(id, activeSession),
      );
      if (request !== selectionRequest.current) return;
      setGrid(result);
      const preferredBatch =
        requestedBatchId ??
        (pairedBatchIndex !== undefined
          ? result.purchaseBatches[pairedBatchIndex]?.id
          : undefined) ??
        new URL(globalThis.location.href).searchParams.get('batch');
      const selectedBatchId = initialPurchaseBatchId(result, preferredBatch);
      setBatchId(selectedBatchId);
      if (selectedBatchId)
        await loadDraft(
          result,
          selectedBatchId,
          activeSession,
          requestedPublicationId,
        );
    } catch (cause) {
      if (request !== selectionRequest.current) return;
      setCostError(
        cause instanceof Error
          ? cause.message
          : 'دریافت قیمت خرید هتل‌های تور ناموفق بود.',
      );
    } finally {
      if (request === selectionRequest.current) setLoadingCosts(false);
    }
  }

  function selectPurchase(id: string) {
    if (!grid) return;
    setBatchId(id);
    applyDraft(null);
    setCostError('');
    setPublications([]);
    setPublicationId('');
    setNotice('');
    setActionFeedback(null);
    void loadDraft(grid, id);
  }

  const tourPackages = useMemo(
    () =>
      Array.from(
        new Map(tours.map((item) => [item.package.id, item.package])).values(),
      ),
    [tours],
  );
  const departuresForPackage = tourDepartureOptions(
    tours.filter((item) => item.package.id === tourPackageId),
    tourId,
  );

  const selectedDeparture = departuresForPackage.find(
    (item) => item.id === tourId,
  );
  const periodTour = grid?.tour ?? selectedDeparture;
  const canManagePeriods = session?.user.permissions.includes(
    'package_pricing.period.manage',
  );
  const canDeleteDeparture =
    selectedDeparture &&
    session?.user.permissions.some(
      (permission) =>
        permission === 'ticket_catalog.manage' ||
        permission === 'ticket_catalog.tours.manage',
    );

  function renderDeletePeriod(selectedDeparture?: TourDepartureV1) {
    if (!selectedDeparture || !canDeleteDeparture) return null;
    return (
      <SiteDeleteDialog
        key={selectedDeparture.id}
        trigger={
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label="حذف بازه"
            title="حذف بازه"
            className="h-11 shrink-0 text-destructive"
            disabled={saving || loadingCosts || deletingDeparture}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
        }
        title="حذف بازه"
        description="این بازه از انتخاب‌های جدید حذف می‌شود؛ سوابق قراردادها و قیمت‌های قبلی حفظ می‌شوند."
        loadSites={() =>
          toursApi.deletionSites(
            'tour',
            selectedDeparture.id,
            selectedDeparture.branchId,
          )
        }
        onConfirm={(sites) => deleteDeparture(selectedDeparture, sites)}
      />
    );
  }

  async function refreshPeriods(next?: string) {
    if (!session) return;
    const refreshed = await packagePricingApi.tours(session, true);
    setTours(refreshed.data);
    const rows = refreshed.data.filter((t) => t.packageId === tourPackageId);
    await selectDeparture(rows.find((t) => t.id === next)?.id ?? '');
    if (!rows.length) setTourPackageId('');
  }

  async function detachPeriods() {
    if (
      !session ||
      !periodTour?.priceGroupId ||
      !periodTour.pricePeriods ||
      !selectedPeriods.length
    )
      return;
    if (
      unsaved &&
      draft &&
      !window.confirm('تغییرات ذخیره‌نشده کنار گذاشته شود؟')
    )
      return;
    const dates = periodTour.pricePeriods
      .filter((p) => selectedPeriods.includes(p.id))
      .map((p) => p.startsOn);
    if (
      !window.confirm(
        'بازه‌های انتخاب‌شده مستقل شوند؟' + '\n' + dates.join('، '),
      )
    )
      return;
    setSaving(true);
    try {
      await packagePricingApi.detachPeriods(
        periodTour.id,
        {
          groupId: periodTour.priceGroupId,
          periodIds: periodTour.pricePeriods.map((p) => p.id),
          selectedIds: selectedPeriods,
        },
        session,
      );
      await refreshPeriods(selectedPeriods[0]);
      setNotice('بازه‌های انتخاب‌شده از گروه جدا شدند.');
    } catch (cause) {
      setNotice(
        cause instanceof Error ? cause.message : 'خطا در جداسازی بازه‌ها',
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteDeparture(departure: TourDepartureV1, sites: string[]) {
    setDeletingDeparture(true);
    try {
      await toursApi.setDepartureStatus(
        departure.id,
        false,
        departure.salesVersion ?? 1,
        departure.branchId,
        true,
        sites,
      );
      const next = periodTour?.pricePeriods?.find(
        (p) => p.id !== departure.id,
      )?.id;
      await refreshPeriods(next);
      setNotice('وضعیت بازه به‌روز شد.');
    } finally {
      setDeletingDeparture(false);
    }
  }

  const batch: PackageTourHotelPurchaseBatchV1 | undefined = useMemo(() => {
    if (!grid) return undefined;
    const source = packageTourSelectionBatch(grid, batchId);
    if (!source || source.registeredHotelRates) return source;
    const ids = new Set(availableTourHotelRateIds(grid, batchId));
    return { ...source, rows: source.rows.filter((row) => ids.has(row.id)) };
  }, [grid, batchId]);
  const activeRoomColumns = useMemo(() => {
    const columns = new Map<string, string>();
    for (const row of batch?.rows ?? []) {
      if (!Object.values(row.factors).some(Boolean) && row.roomRates.length) {
        for (const room of row.roomRates)
          if (Number(room.factor) > 0)
            columns.set(room.roomTypeId, room.roomTypeName);
      } else {
        for (const [code, title] of roomColumns)
          if (row.factors[code]) columns.set(code, title);
      }
    }
    return [...columns.entries()];
  }, [batch]);
  const tablePrices = (
    row: PackageTourHotelPurchaseBatchV1['rows'][number],
    withOverrides = true,
  ) => {
    if (!batch || !grid) return [];
    try {
      const rawPrices = buildHotelOnlyPackageCompositions({
        row,
        ...packageHotelStay(grid, row.batchId),
        currencyCode: batch.currencyCode,
        calculation: {
          infantFlight: priceFields.find(
            (field) => field.kind === 'infantFlight',
          ),
          extraSaleFields: priceFields.filter(
            (field) => field.kind === 'custom',
          ),
          adjustment: adjustments[row.id] ?? defaultAdjustment(),
          adultFlight: {
            amount: adultFlight || '0',
            currencyCode: adultFlightCurrency,
          },
          childFlight: {
            amount: childFlight || '0',
            currencyCode: childFlightCurrency,
          },
          businessUplift: {
            amount: businessIncrease || '0',
            currencyCode: businessCurrency,
          },
          businessCabin:
            grid.tour.outbound.cabinClassCode === 'BUSINESS' ||
            grid.tour.returning?.cabinClassCode === 'BUSINESS',
          commissionPercent:
            commissionMode === 'percent' ? commission || '0' : '0',
          commissionMode,
          commissionAmount: {
            amount: commissionMode === 'fixed' ? commission || '0' : '0',
            currencyCode: commissionCurrency,
          },
          flightCosts: grid.missingFlightOfferIds.length
            ? undefined
            : grid.flightPurchaseCosts,
        },
      }).map((price) => euroHotelPrice(price, usdPerEur));
      const adjustedPrices = withOverrides
        ? rawPrices.map((price) =>
            applyPackageRoomSales(price, roomSaleOverrides, 'percent', '0'),
          )
        : rawPrices;
      const prices = convertToRial
        ? adjustedPrices.map((price) => packageRoomToRial(price, rialRates))
        : adjustedPrices;
      return withOverrides
        ? prices.map((price) =>
            applyPackageRoomSales(price, roomSaleOverrides, 'percent', '0'),
          )
        : prices;
    } catch {
      return [];
    }
  };
  const conversionError = (() => {
    if (!convertToRial) return '';
    if (rialError) return rialError;
    try {
      packageFieldsToRial(priceFields, rialRates);
      for (const row of batch?.rows.filter((r) =>
        selectedHotelRateIds.includes(r.id),
      ) ?? [])
        packageAmountToRial(
          '1',
          row.currencyCode ?? batch!.currencyCode,
          rialRates,
        );
      return '';
    } catch (cause) {
      return cause instanceof Error
        ? cause.message
        : 'نرخ خرید ارز موجود نیست.';
    }
  })();
  const invalidFields = (() => {
    try {
      validateTourPriceFields(priceFields);
      if (convertToRial) packageFieldsToRial(priceFields, rialRates);
      return false;
    } catch {
      return true;
    }
  })();
  const combined = !!(
    grid?.tour.package.details?.isCombined ||
    grid?.tour.package.details?.destinations?.length
  );
  const combinationError = (() => {
    if (!combined || !grid) return '';
    try {
      if (!quoteCombinedHotels(grid, hotelCombinations).length)
        return 'حداقل یک ترکیب هتل لازم است.';
      return '';
    } catch (e) {
      return e instanceof Error ? e.message : 'ترکیب معتبر نیست.';
    }
  })();
  const invalidSale = combined
    ? !!combinationError || invalidFields
    : !!conversionError ||
      invalidFields ||
      usdPerEur !== usdPerEurInput ||
      !selectedHotelRateIds.length ||
      selectedHotelRateIds.some(
        (id) => !batch?.rows.some((row) => row.id === id),
      ) ||
      !!batch?.rows
        .filter((row) => selectedHotelRateIds.includes(row.id))
        .some((row) => !tablePrices(row).length);
  const publication =
    publications.find((item) => item.id === publicationId) ?? publications[0];
  const publishedRows =
    batch?.rows
      .filter(
        (row) =>
          !publication?.selectedHotelRateIds ||
          publication.selectedHotelRateIds.includes(row.id),
      )
      .flatMap((row) => {
        const roomGroups = new Map<
          string,
          {
            name: string;
            board: string;
            prices: Map<string, PackageTourPublicationV1['roomPrices'][number]>;
          }
        >();
        for (const price of publication?.roomPrices ?? []) {
          if (price.hotelRateId !== row.id) continue;
          const identity = packageRoomIdentity(price.roomCode);
          const key = identity
            ? JSON.stringify([identity.roomTypeId, identity.board])
            : '';
          const group = roomGroups.get(key) ?? {
            name: identity ? (price.roomTypeName ?? identity.roomTypeId) : '',
            board: identity?.board ?? '',
            prices: new Map(),
          };
          const column = identity
            ? identity.childAges.length === 0 && identity.adults === 1
              ? 'single'
              : identity.childAges.length === 0 && identity.adults === 2
                ? 'double'
                : identity.childAges.length === 0 && identity.adults === 3
                  ? 'extra'
                  : packageRoomTitle(price.roomCode)
            : price.roomCode === 'doubleChild'
              ? 'childBed'
              : price.roomCode;
          group.prices.set(column, price);
          roomGroups.set(key, group);
        }
        return Array.from(roomGroups, ([key, group]) => ({
          row,
          key,
          ...group,
        }));
      })
      .sort((left, right) => {
        const doublePrice = (group: typeof left) => {
          const price = group.prices.get('double');
          if (!price) return Infinity;
          const parts =
            price.currencyAmounts?.filter((part) => Number(part.sale) > 0) ??
            [];
          if (!parts.length)
            return Number(price.packageSale ?? price.hotelSale);
          return parts.reduce(
            (sum, part) =>
              sum +
              Number(part.sale) *
                Number(
                  part.currencyCode === 'IRR'
                    ? '1'
                    : purchaseSortRates[part.currencyCode] || '1',
                ),
            0,
          );
        };
        return doublePrice(left) - doublePrice(right);
      }) ?? [];
  const columnLabels = new Map<string, string>([
    ...charterExcelPriceGroups,
    ...activeRoomColumns,
  ]);
  const availableColumns = new Set(
    publishedRows.flatMap((row) => [...row.prices.keys()]),
  );
  const tableColumns = [
    ...new Set([
      ...charterExcelPriceGroups.map(([key]) => key),
      ...availableColumns,
    ]),
  ].map((key) => [key, columnLabels.get(key) ?? key] as const);
  const generatorData = useMemo(() => {
    if (
      !grid ||
      !batch ||
      !publication ||
      (!publication.selectedHotelRateIds &&
        !publication.hotelCombinations?.length)
    )
      return null;
    try {
      return packageGeneratorData(grid, batch, publication);
    } catch {
      return null;
    }
  }, [grid, batch, publication]);
  const pairedPackageBanner =
    generatorData &&
    'template' in generatorData &&
    typeof generatorData.template === 'string' &&
    isPairedPackageTemplate(generatorData.template);
  const canRenderBanner =
    session?.user.permissions.includes('package_pricing.read') &&
    session.user.permissions.includes('package_pricing.render');
  const bannerHref = (() => {
    if (!grid || !batch || !publication) return '';
    return packageBannerHref({
      packageId: grid.tour.id,
      tourPackageId: grid.tour.package.id,
      batchId: batch.id,
      publicationId: publication.id,
    });
  })();
  const publicationRoomKeys = combined
    ? []
    : (batch?.rows ?? [])
        .filter((row) => selectedHotelRateIds.includes(row.id))
        .flatMap((row) =>
          tablePrices(row, false).map((price) =>
            compositionSelectionKey(row.id, price.roomCode),
          ),
        );
  const hotelEvent =
    !combined && eventDraft
      ? {
          ...eventDraft,
          hotelRateIds: eventDraft.hotelRateIds.filter((id) =>
            selectedHotelRateIds.includes(id),
          ),
        }
      : null;
  const unsaved = tourDraftChanged(draft, {
    hotelEvent,
    hotelCombinations,
    convertToRial,
    usdPerEur: usdPerEur || null,
    selectedRoomKeys: publicationRoomKeys,
    roomSaleOverrides,
    selectedHotelRateIds,
    priceFields,
    familyAdults: Number(familyAdults),
    familyChildren: Number(familyChildren),
    adjustments: Object.entries(adjustments).map(([hotelRateId, value]) => ({
      hotelRateId,
      ...value,
    })),
  });
  const hasOutdatedRoomSelections =
    draft?.requiresHotelRateReview === true ||
    (!combined &&
      !!batch &&
      batch.rows.some((row) => {
        if (!draft?.selectedHotelRateIds?.includes(row.id)) return false;
        const currentKeys = new Set(
          tablePrices(row, false).map((price) =>
            compositionSelectionKey(row.id, price.roomCode),
          ),
        );
        return draft.selectedRoomKeys?.some(
          (key) =>
            key.startsWith(`[${JSON.stringify(row.id)},`) &&
            !currentKeys.has(key),
        );
      }));
  const publicationState = tourPublicationBlockers({
    canAccess:
      session?.user.permissions.includes('package_pricing.read') === true,
    saving,
    hasDraft: !!draft,
    unsaved:
      (!!grid?.tour.priceGroupId &&
        !!draft &&
        !!draft.individualDraft !== singlePeriod) ||
      unsaved ||
      hasOutdatedRoomSelections ||
      draft?.draftVersion === 0,
    invalidSale,
    hasHotels: combined
      ? hotelCombinations.length > 0
      : selectedHotelRateIds.length > 0,
    capacity: grid?.tour.remainingCapacity ?? 0,
    validReason: isOptionalOperationReason(publishReason),
  });

  async function saveDraft() {
    if (!session || !grid || !batch || saving || invalidSale) return;
    setSaving(true);
    setActionFeedback(null);
    try {
      const saved = await packagePricingApi.saveTourDraft(
        {
          version: 1,
          expectedVersion: draft?.draftVersion ?? 0,
          ...(grid.tour.pricePeriods
            ? { expectedPeriodIds: grid.tour.pricePeriods.map((p) => p.id) }
            : {}),
          ...(singlePeriod && grid.tour.priceGroupId
            ? { singlePeriodGroupId: grid.tour.priceGroupId }
            : {}),
          hotelEvent,
          convertToRial,
          usdPerEur: usdPerEur || null,
          priceFields,
          ...(combined ? { hotelCombinations } : {}),
          selectedHotelRateIds: combined ? [] : selectedHotelRateIds,
          selectedRoomKeys: publicationRoomKeys,
          roomSaleOverrides: combined
            ? []
            : roomSaleOverrides.filter(
                (item) =>
                  selectedHotelRateIds.includes(item.hotelRateId) &&
                  batch.rows.some(
                    (row) =>
                      row.id === item.hotelRateId &&
                      tablePrices(row, false).some(
                        (price) =>
                          price.roomCode === item.roomCode &&
                          (convertToRial ||
                            price.currencyAmounts.some(
                              (part) => part.currencyCode === item.currencyCode,
                            )),
                      ),
                  ),
              ),
          tourDepartureId: grid.tour.id,
          batchId: batch.id,
          currencyCode: batch.currencyCode,
          adultFlightSale: adultFlight || '0',
          adultFlightSaleCurrencyCode: adultFlightCurrency,
          childFlightSale: childFlight || '0',
          childFlightSaleCurrencyCode: childFlightCurrency,
          businessUplift: businessIncrease || '0',
          businessUpliftCurrencyCode: businessCurrency,
          commissionPercent:
            commissionMode === 'percent' ? commission || '0' : '0',
          commissionMode,
          commissionAmount:
            commissionMode === 'fixed' ? commission || '0' : '0',
          commissionCurrencyCode: commissionCurrency,
          familyAdults: Number(familyAdults),
          familyChildren: Number(familyChildren),
          adjustments: batch.rows
            .filter((row) => adjustments[row.id])
            .map((row) => {
              const value = adjustments[row.id]!;
              return {
                hotelRateId: row.id,
                direction: value.direction,
                mode: value.mode,
                value: value.value,
              };
            }),
        },
        session,
      );
      applyDraft(saved);
      setActionFeedback({
        kind: 'success',
        message: singlePeriod
          ? 'قیمت فقط برای این نوبت ذخیره شد.'
          : 'پیش‌نویس این بازه ذخیره شد؛ هر زمان می‌توانید دوباره ویرایش کنید.',
      });
    } catch (cause) {
      setActionFeedback({
        kind: 'error',
        message:
          cause instanceof Error ? cause.message : 'ذخیره پیش‌نویس ناموفق بود.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function publishDraft() {
    if (!session || !draft || publicationState.disabled) return;
    setSaving(true);
    setActionFeedback(null);
    try {
      const published = await packagePricingApi.publishTourDraft(
        draft.id,
        {
          version: 1,
          expectedDraftVersion: draft.draftVersion,
          reason: (publishReason ?? '').trim(),
        },
        session,
      );
      if (grid?.tour.priceGroupId) {
        const versions = await packagePricingApi
          .tourPublications(grid.tour.id, batchId, session)
          .catch(() => null);
        setPublications((current) =>
          versions?.some((v) => v.id === published.id)
            ? versions
            : [{ ...published, bannerPeriodIds: [grid.tour.id] }, ...current],
        );
      } else setPublications((current) => [published, ...current]);
      setPublicationId(published.id);
      setShowGenerator(true);
      setPublishReason('');
      setActionFeedback({
        kind: 'success',
        message: 'نسخهٔ ' + published.priceVersion + ' قیمت پکیج منتشر شد.',
      });
    } catch (cause) {
      setActionFeedback({
        kind: 'error',
        message:
          cause instanceof Error
            ? cause.message
            : 'انتشار قیمت پکیج ناموفق بود.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto grid w-full max-w-7xl gap-6">
      <PackagePricingBreadcrumbs
        currentTitle="مدیریت قیمت"
        pathname="/sales/pricing/management"
      />
      <PageHeader
        actions={
          <Link
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
            href="/sales/pricing"
          >
            <ArrowRight className="size-4" /> بازگشت به بخش‌ها
          </Link>
        }
        eyebrow="فروش و ارتباط با مشتری · ماژول مدیریت قیمت"
        title="مدیریت پکیج تور"
        description="قیمت خرید هتل‌های همان نوبت تور را ببینید، قیمت فروش هر گزینه هتل و پرواز را تنظیم کنید و نسخه قیمت را برای انتشار آماده کنید."
      />
      <div className="flex justify-end">
        <Button
          variant="outline"
          disabled={!session}
          onClick={() => setShowPeriods(true)}
        >
          بازه‌های ثبت‌شدهٔ هتل‌ها
        </Button>
      </div>
      <Dialog open={showPeriods} onOpenChange={setShowPeriods}>
        <DialogContent
          dir="rtl"
          className="max-w-6xl max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between gap-3">
            <DialogTitle>بازه‌های ثبت‌شدهٔ هتل‌ها</DialogTitle>
          </div>
          <DialogDescription>
            بازه‌های بسته‌های فعال هتل، بر اساس آخرین نسخهٔ ثبت‌شده.
          </DialogDescription>
          {showPeriods && session ? (
            <HotelRegisteredPeriods
              session={session}
              initialBranchId={grid?.tour.branchId ?? ''}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      {notice ? <Alert title="وضعیت قیمت‌گذاری" description={notice} /> : null}
      <TourWorkspace
        mode="departures"
        compact
        {...(session?.user.permissions.includes('package_pricing.period.manage')
          ? {
              createPeriods: async (items, branch, key) => {
                const { data } = await packagePricingApi.createPeriods(
                  items,
                  branch,
                  key,
                  session,
                );
                const tours = await packagePricingApi.tours(session, true);
                setTours(tours.data);
                if (!unsaved || !grid) {
                  setTourPackageId(data.packageId);
                  await selectDeparture(data.id, session);
                }
              },
            }
          : {})}
      />

      <Card className="grid gap-4 border-s-4 border-s-emerald-500 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
              <Calculator aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2 className="text-lg font-black">بستن قیمت پکیج</h2>
            </div>
          </div>
          <Button
            aria-label="به‌روزرسانی نوبت‌های تور"
            disabled={loadingTours}
            onClick={() => void loadTours()}
            size="sm"
            variant="outline"
          >
            <RefreshCw className="size-4" />
            به‌روزرسانی
          </Button>
        </div>
        {loadingTours ? <Skeleton className="h-12" /> : null}
        {!loadingTours && error ? (
          <ErrorState title="نوبت‌های تور در دسترس نیست" description={error} />
        ) : null}
        {!loadingTours && !error && tours.length === 0 ? (
          <EmptyState
            title="نوبت توری برای قیمت‌گذاری پیدا نشد"
            description="ابتدا تعریف تور و خدمات را در مدیریت بلیت ثبت کنید، سپس نوبت و بلیت‌های آن را در همین صفحه بسازید."
            icon={Plane}
          />
        ) : null}
        {!loadingTours && !error && tours.length > 0 ? (
          <div className="grid max-w-4xl gap-3 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-bold">
              تور
              <NativeSearchSelect
                aria-label="انتخاب تور برای قیمت‌گذاری"
                className="h-11 rounded-xl border border-input bg-surface px-3 text-sm"
                disabled={deletingDeparture}
                onChange={(event) => selectTourPackage(event.target.value)}
                value={tourPackageId}
              >
                <option value="">انتخاب تور</option>
                {tourPackages.map((tourPackage) => (
                  <option key={tourPackage.id} value={tourPackage.id}>
                    {tourPackage.name}
                  </option>
                ))}
              </NativeSearchSelect>
            </label>
            <div className="flex items-end gap-2">
              <label className="grid min-w-0 flex-1 gap-2 text-sm font-bold">
                نوبت تور
                <NativeSearchSelect
                  aria-label="انتخاب نوبت تور برای قیمت‌گذاری"
                  className="h-11 rounded-xl border border-input bg-surface px-3 text-sm"
                  disabled={!tourPackageId || deletingDeparture}
                  onChange={(event) => void selectDeparture(event.target.value)}
                  value={tourId}
                >
                  <option value="">
                    {tourPackageId
                      ? 'انتخاب نوبت تور'
                      : 'ابتدا تور را انتخاب کنید'}
                  </option>
                  {departuresForPackage.map((tour) => (
                    <option key={tour.id} value={tour.id}>
                      {tour.priceGroupId
                        ? (periodLabel(tour) || tour.startsOn) +
                          ' · ' +
                          tour.pricePeriods?.length +
                          ' بازه'
                        : tour.startsOn +
                          ' تا ' +
                          tour.endsOn +
                          ' · ' +
                          describeDeparture(tour) +
                          ' · ظرفیت ' +
                          tour.remainingCapacity}
                    </option>
                  ))}
                </NativeSearchSelect>
              </label>
              {canDeleteDeparture &&
                selectedDeparture &&
                !selectedDeparture.priceGroupId &&
                renderDeletePeriod(selectedDeparture)}
            </div>
            {periodTour?.pricePeriods?.length ? (
              <div className="grid gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3 sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm text-primary">
                    نوبت چندبازه‌ای · {grid?.nights ?? '—'} شب
                  </strong>
                  <span className="text-sm font-bold">
                    {periodLabel(periodTour)}
                  </span>
                </div>
                {grid && (
                  <label className="grid gap-1 text-sm font-semibold">
                    محدوده ویرایش قیمت
                    <select
                      className="rounded-lg border bg-surface p-2"
                      disabled={saving || loadingCosts || deletingDeparture}
                      value={singlePeriod ? grid.tour.id : ''}
                      onChange={(event) => {
                        const target = event.target.value;
                        if (
                          unsaved &&
                          draft &&
                          !window.confirm('تغییرات ذخیره‌نشده کنار گذاشته شود؟')
                        )
                          return;
                        const index = grid.purchaseBatches.findIndex(
                          (b) => b.id === batchId,
                        );
                        void selectDeparture(
                          target || grid.tour.id,
                          session,
                          undefined,
                          undefined,
                          !!target,
                          index,
                        );
                      }}
                    >
                      <option value="">همهٔ بازه‌ها با نرخ مشترک</option>
                      {periodTour.pricePeriods.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.startsOn} — {p.endsOn}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="flex flex-wrap gap-2">
                  {periodTour.pricePeriods.map((period) => (
                    <div
                      key={period.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border bg-surface px-3 py-2 text-xs"
                    >
                      {canManagePeriods && (
                        <input
                          type="checkbox"
                          aria-label={
                            'انتخاب برای جداسازی' + ' ' + period.startsOn
                          }
                          disabled={saving || loadingCosts || deletingDeparture}
                          checked={selectedPeriods.includes(period.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSelectedPeriods((ids) =>
                              checked
                                ? [...ids, period.id]
                                : ids.filter((id) => id !== period.id),
                            );
                          }}
                        />
                      )}
                      <bdi dir="ltr">
                        {period.startsOn} — {period.endsOn}
                      </bdi>
                      <span>
                        رفت <bdi>{period.outboundService}</bdi> · برگشت{' '}
                        <bdi>{period.returnService}</bdi>
                      </span>
                      <span className="text-muted-foreground">
                        {period.remainingCapacity} صندلی
                      </span>
                      {renderDeletePeriod(
                        tours.find((t) => t.id === period.id),
                      )}
                    </div>
                  ))}
                </div>
                {canManagePeriods && (
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-self-start"
                    disabled={
                      !selectedPeriods.length ||
                      saving ||
                      loadingCosts ||
                      deletingDeparture
                    }
                    onClick={() => void detachPeriods()}
                  >
                    جداسازی بازه‌های انتخاب‌شده{' '}
                    <bdi>({selectedPeriods.length})</bdi>
                  </Button>
                )}
                <p className="text-xs">
                  {singlePeriod
                    ? 'تنها قیمت همین نوبت تغییر می‌کند. نوبت‌های هم‌نرخ بنر مشترک دارند.'
                    : 'تغییر قیمت هتل، پرواز و کمیسیون با ذخیره و انتشار به همه بازه‌ها اعمال می‌شود. ظرفیت هر بازه مستقل است.'}
                </p>
              </div>
            ) : null}
            {session &&
              tourPackageId &&
              departuresForPackage.length > 0 &&
              session.user.permissions.includes(
                'package_pricing.period.manage',
              ) && (
                <div className="sm:col-span-2">
                  <TourBulkPriceRange
                    key={tourPackageId}
                    departures={departuresForPackage}
                    session={session}
                    currencies={currencies}
                    onApplied={(changed) => {
                      if (!changed.includes(tourId)) return;
                      if (!excelMode && draft && !unsaved) {
                        void selectDeparture(
                          tourId,
                          session,
                          batchId,
                          undefined,
                          singlePeriod,
                        );
                      } else {
                        setActionFeedback({
                          kind: 'success',
                          message:
                            'تعدیل گروهی ذخیره شد. برای دیدن قیمت جدید، نوبت را دوباره بارگذاری کنید.',
                        });
                      }
                    }}
                  />
                </div>
              )}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-4">
          {!combined && !excelMode && (
            <fieldset
              className="flex items-center gap-2 text-sm font-bold"
              disabled={
                !grid ||
                saving ||
                loadingCosts ||
                !session?.user.permissions.includes(
                  'package_pricing.period.manage',
                )
              }
            >
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={!!hotelEvent}
                  onChange={(e) =>
                    setEventDraft(
                      e.target.checked
                        ? { kind: 'CHRISTMAS', hotelRateIds: [] }
                        : null,
                    )
                  }
                />
                ایونتی
              </label>
              {hotelEvent && (
                <select
                  aria-label="نوع ایونت"
                  className="rounded-lg border bg-background p-2"
                  value={hotelEvent.kind}
                  onChange={(e) =>
                    setEventDraft({
                      ...hotelEvent,
                      kind:
                        e.target.value === 'HALLOWEEN'
                          ? 'HALLOWEEN'
                          : 'CHRISTMAS',
                    })
                  }
                >
                  <option value="CHRISTMAS">🎄 کریسمس</option>
                  <option value="HALLOWEEN">🎃 هالووین</option>
                </select>
              )}
            </fieldset>
          )}
          <label className="flex justify-self-end items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              checked={convertToRial}
              disabled={!grid || saving}
              onChange={(e) => {
                setConvertToRial(e.target.checked);
                if (e.target.checked) {
                  setUsdPerEur('');
                  setUsdPerEurInput('');
                }
                setRialError('');
              }}
            />
            تبدیل به ریالی
          </label>
        </div>
        {!combined && grid && !convertToRial ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label htmlFor="usd-per-eur">
              تبدیل دلار به یورو · هر دلار چند یورو است؟
            </label>
            <Input
              className="w-28"
              id="usd-per-eur"
              inputMode="decimal"
              dir="ltr"
              placeholder="0.92"
              value={usdPerEurInput}
              disabled={saving}
              aria-invalid={!!usdPerEurInput && !validUsdPerEur(usdPerEurInput)}
              onChange={(event) =>
                setUsdPerEurInput(
                  event.target.value
                    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
                    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
                    .replace(/[٫,]/g, '.')
                    .trim(),
                )
              }
            />
            {usdPerEurInput && !validUsdPerEur(usdPerEurInput) ? (
              <span>نرخ تبدیل مثبت وارد کنید.</span>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={
                saving ||
                usdPerEur === usdPerEurInput ||
                (!!usdPerEurInput && !validUsdPerEur(usdPerEurInput))
              }
              onClick={() => {
                const convert = usdPerEurInput
                  ? euroMultiplier(usdPerEurInput)
                  : null;
                setRoomSaleOverrides((previous) =>
                  previous.flatMap((item) => {
                    const row = batch?.rows.find(
                      (r) => r.id === item.hotelRateId,
                    );
                    if ((row?.currencyCode ?? batch?.currencyCode) !== 'USD')
                      return [item];
                    // Reprice derived EUR cells from source when the multiplier changes.
                    if (item.currencyCode === 'EUR') return [];
                    if (item.currencyCode !== 'USD' || !convert) return [item];
                    return [
                      {
                        ...item,
                        currencyCode: 'EUR',
                        amount: convert(item.amount),
                      },
                    ];
                  }),
                );
                setUsdPerEur(usdPerEurInput);
              }}
            >
              اعمال نرخ تبدیل
            </Button>
          </div>
        ) : null}
        {convertToRial ? (
          <p className="text-xs text-muted-foreground">
            مبنای تبدیل: نرخ خرید ارز در اطلاعات پایه
          </p>
        ) : null}
        {conversionError ? <Alert title={conversionError} /> : null}
        {grid ? (
          <div className="flex flex-wrap gap-2">
            <Badge>{grid.tour.package.name}</Badge>
            <Badge>
              {batch?.registeredHotelRates?.independent
                ? '۷ شب اقامت · ۱ شب پرواز'
                : packageHotelNights(grid, batch) + ' شب'}
            </Badge>
            <Badge>
              {
                new Set([
                  ...grid.tour.package.hotelIds,
                  ...grid.purchaseBatches.flatMap(
                    (batch) =>
                      batch.registeredHotelRates?.independent
                        ?.flat()
                        .map((o) => o.hotelId) ??
                      (batch.registeredHotelRates
                        ? batch.registeredHotelRates.rates.flatMap((rate) =>
                            rate.stays.map((stay) => stay.hotelId),
                          )
                        : batch.rows.map((row) => row.hotelId)),
                  ),
                ]).size
              }{' '}
              هتل تعریف‌شده
            </Badge>
            <Badge>ظرفیت {grid.tour.remainingCapacity}</Badge>
          </div>
        ) : null}
      </Card>

      {session &&
        grid?.tour.id === tourId &&
        !grid.tour.priceGroupId &&
        !grid.tour.package.details?.isFloating &&
        grid.tour.outbound.supplyType === 'COMPANY' &&
        (!grid.tour.returnOfferId ||
          grid.tour.returning?.supplyType === 'COMPANY') && (
          <CharterExcelPricing
            convertToRial={convertToRial}
            key={tourKey}
            tour={grid.tour}
            destinationName={grid.destinationName}
            session={session}
            allowImport={
              !grid.purchaseBatches.some((batch) => batch.rows.length > 0)
            }
            onExcelModeChange={setExcelMode}
          />
        )}

      {grid &&
        combined &&
        !excelMode &&
        (batch?.registeredHotelRates || grid.purchaseBatches.length > 1) && (
          <Card className="grid gap-4 p-5">
            <div className="flex items-center gap-2">
              <Hotel className="size-5 text-primary" />
              <h2 className="text-lg font-black">
                {batch?.registeredHotelRates?.independent
                  ? 'قیمت فروش هتل‌ها به تفکیک مقصد'
                  : 'قیمت فروش ترکیب‌های ثبت‌شده در رزرو'}
              </h2>
            </div>
            {grid.purchaseBatches.length > 1 && (
              <label className="grid gap-1">
                منبع نرخ ترکیبی
                <NativeSearchSelect
                  value={batchId}
                  disabled={loadingCosts || saving}
                  onChange={(event) => selectPurchase(event.target.value)}
                >
                  {grid.purchaseBatches.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.registeredHotelRates?.rates[0]?.stays
                        .map((stay) => stay.hotelName)
                        .join(' / ')}{' '}
                      · {item.checkIn} — {item.checkOut}
                    </option>
                  ))}
                </NativeSearchSelect>
              </label>
            )}
            {batch?.registeredHotelRates && (
              <RegisteredCombinedHotelPrices
                key={grid.tour.id + batch.id}
                {...(session
                  ? { copyFrom: { session, tourId: grid.tour.id } }
                  : {})}
                batch={batch}
                buyRates={purchaseSortRates}
                value={hotelCombinations}
                onChange={setHotelCombinations}
                disabled={
                  loadingCosts ||
                  saving ||
                  !session?.user.permissions.includes(
                    'package_pricing.period.manage',
                  )
                }
              />
            )}
          </Card>
        )}

      {grid?.tour.id === tourId && grid && (
        <>
          <WebsiteTourPreviewPrices
            key={grid.tour.id}
            departureId={grid.tour.id}
            branchId={grid.tour.branchId}
            canEdit={
              session?.user.permissions.includes('ticket_catalog.manage') ===
              true
            }
          />
          <WebsiteTourPreviewPrices
            key={grid.tour.id + '-ghestiroo'}
            departureId={grid.tour.id}
            branchId={grid.tour.branchId}
            site="ghestiroo"
            travelDates={{
              checkIn: tourHotelCheckIn(grid.tour),
              checkOut: grid.tour.endsOn,
            }}
            canEdit={
              session?.user.permissions.includes('ticket_catalog.manage') ===
              true
            }
          />
        </>
      )}
      {(!combined ||
        loadingCosts ||
        costError ||
        !grid?.purchaseBatches.length) && (
        <Card className={excelMode ? 'hidden' : 'grid gap-4 p-5'}>
          <div className="flex items-center gap-2">
            <Hotel className="size-5 text-primary" />
            <h2 className="text-lg font-black">۳ · قیمت خرید هتل‌های تور</h2>
          </div>
          {loadingCosts ? <Skeleton className="h-40" /> : null}
          {costError ? (
            <ErrorState
              title="جدول خرید در دسترس نیست"
              description={costError}
            />
          ) : null}
          {grid && grid.purchaseBatches.length === 0 ? (
            <EmptyState
              title={
                combined
                  ? 'برای این سفر نرخ ترکیبی منطبق پیدا نشد'
                  : 'برای مقصد و تاریخ این سفر نرخ هتل پیدا نشد'
              }
              description={
                combined
                  ? 'ترکیب هتل‌ها را در رزرو، بخش قیمت خرید هتل، ثبت کنید. مقصدها، تعداد شب و بازهٔ اعتبار نرخ را بررسی کنید.'
                  : 'برای نرخ با تاریخ دلخواه، تعداد شب باید یکسان باشد و کل سفر در یک بازهٔ اعتبار قرار بگیرد. تاریخ سفر و نرخ‌های خرید را بررسی کنید.'
              }
              icon={Hotel}
            />
          ) : null}
          {grid && batch && grid.purchaseBatches.length > 0 && !combined ? (
            <>
              <label className="grid max-w-2xl gap-2 text-sm font-bold">
                ثبت خرید / بازه
                <NativeSearchSelect
                  className="h-11 rounded-xl border border-input bg-surface px-3 text-sm"
                  onChange={(event) => selectPurchase(event.target.value)}
                  value={batchId}
                >
                  {grid.purchaseBatches.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.sharedPeriod ? 'بازهٔ مشترک · ' : ''}
                      {item.flexibleNights
                        ? 'تاریخ دلخواه · ' + item.flexibleNights + ' شب · '
                        : ''}
                      {item.checkIn} تا {item.checkOut} ·{' '}
                      {currencySymbol(item.currencyCode ?? '')} ·{' '}
                      {item.rows.length} هتل
                    </option>
                  ))}
                </NativeSearchSelect>
              </label>
              <Badge>
                {packageHotelNights(grid, batch)} شب اقامت ·{' '}
                {selectedHotelRateIds.length} هتل منتخب این نوبت
              </Badge>
              <div className="flex flex-wrap gap-3">
                {batch.rows.map((row) => (
                  <label
                    key={row.id}
                    className="flex items-center gap-2 rounded-xl border border-border p-3 text-sm"
                  >
                    <input
                      type="checkbox"
                      disabled={loadingCosts}
                      checked={selectedHotelRateIds.includes(row.id)}
                      onChange={(event) =>
                        setSelectedHotelRateIds((current) =>
                          event.target.checked
                            ? [...current, row.id]
                            : current.filter((id) => id !== row.id),
                        )
                      }
                    />
                    {row.hotelName}
                    {row.brokerName && ' · ' + row.brokerName}
                  </label>
                ))}
              </div>
              <PackageCompositionSales
                key={batch.id}
                hotelChanges={batch.hotelChanges ?? []}
                rows={batch.rows
                  .filter((row) => selectedHotelRateIds.includes(row.id))
                  .map((row) => ({
                    id: row.id,
                    hotelName: row.hotelName,
                    brokerName: row.brokerName,
                    prices: tablePrices(row, false),
                    previousPrices: row.previousPurchase
                      ? tablePrices({ ...row, ...row.previousPurchase }, false)
                      : undefined,
                  }))}
                selectedRoomKeys={selectedRoomKeys}
                hotelEvent={hotelEvent}
                onEventChange={setEventDraft}
                onSelect={setSelectedRoomKeys}
                overrides={roomSaleOverrides}
                onChange={setRoomSaleOverrides}
                disabled={
                  saving ||
                  !session?.user.permissions.includes(
                    'package_pricing.period.manage',
                  )
                }
              />
              {invalidSale && !invalidFields ? (
                <Alert title="قیمت فروش معتبر نیست." />
              ) : null}
              {hasOutdatedRoomSelections ? (
                <Alert title="ترکیب‌های پیش‌نویس با نرخ‌های فعلی هتل فرق دارند. ترکیب‌ها و قیمت فروش را بررسی کنید و پیش‌نویس را دوباره ذخیره کنید." />
              ) : null}
              {draft ? (
                <Badge>
                  {draft.draftVersion === 0 ? (
                    'تعدیل‌های قبلی روی نرخ خرید جدید اعمال شد؛ پیش‌نویس را ذخیره کنید.'
                  ) : (
                    <>پیش‌نویس ذخیره‌شده · نسخه {draft.draftVersion}</>
                  )}
                </Badge>
              ) : null}
            </>
          ) : null}
        </Card>
      )}

      <Card className={excelMode ? 'hidden' : 'grid gap-4 p-5'}>
        <div className="flex items-center gap-2">
          <Banknote className="size-5 text-primary" />
          <h2 className="text-lg font-black">قیمت فروش و انتشار</h2>
        </div>
        {grid ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [grid.tour.outbound, grid.tour.returning].filter(
                Boolean,
              ) as (typeof grid.tour.outbound)[]
            ).map((offer) => {
              const cost = grid.flightPurchaseCosts.find(
                (item) =>
                  item.offerId === offer.id &&
                  item.offerVersion === offer.version,
              );
              return (
                <div
                  className="rounded-xl border border-border p-3 text-sm"
                  key={offer.id}
                >
                  <strong className="block">
                    {offer.carrierName} · {offer.serviceNumber}
                  </strong>
                  {cost ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      خرید پرداخت‌شده: بزرگسال {cost.adultUnitCost} · کودک{' '}
                      {cost.childUnitCost}{' '}
                      {currencySymbol(cost.currencyCode ?? '')}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">
                      هزینهٔ خرید پرواز هنوز در محاسبهٔ سود لحاظ نشده است؛ ثبت
                      قیمت فروش پکیج مجاز است.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
        <TourPriceFields
          value={priceFields}
          onChange={setPriceFields}
          currencies={currencies}
          currenciesLoading={currenciesLoading}
          disabled={saving}
        />
        {currencyError ? (
          <div className="grid gap-2">
            <Alert title={currencyError} />
            <Button
              type="button"
              variant="outline"
              disabled={currenciesLoading}
              onClick={() => void loadCurrencies()}
            >
              دریافت دوباره
            </Button>
          </div>
        ) : null}
        {invalidFields ? <Alert title="ردیف‌های قیمت معتبر نیستند." /> : null}
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!batch || !grid || invalidSale || saving}
            onClick={() => void saveDraft()}
            type="button"
          >
            <ClipboardCheck className="size-4" />
            {saving
              ? 'در حال ثبت…'
              : draft
                ? 'ذخیره تغییرات پیش‌نویس'
                : 'ذخیره پیش‌نویس این بازه'}
          </Button>
          <Button
            disabled={publicationState.disabled}
            onClick={() => void publishDraft()}
            type="button"
            variant="outline"
          >
            انتشار نسخهٔ قیمت پکیج
          </Button>
        </div>
        {actionFeedback ? (
          <p
            role={actionFeedback.kind === 'error' ? 'alert' : 'status'}
            className={
              actionFeedback.kind === 'error'
                ? 'text-sm font-bold text-destructive'
                : 'text-sm font-bold text-green-700 dark:text-green-400'
            }
          >
            {actionFeedback.message}
          </p>
        ) : null}
        {publicationState.reasons.length > 0 && draft ? (
          <ul className="text-xs text-muted-foreground" aria-live="polite">
            {publicationState.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        ) : null}
        {draft ? (
          <label className="grid max-w-2xl gap-2 text-sm font-bold">
            دلیل انتشار نسخهٔ قیمت
            <Input
              maxLength={500}
              value={publishReason}
              onChange={(event) => setPublishReason(event.target.value)}
            />
          </label>
        ) : null}
      </Card>
      {!excelMode && publications.length > 0 && batch ? (
        <Card className="grid gap-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-black">قیمت‌های منتشرشدهٔ همین بازه</h2>
            {pairedPackageBanner && canRenderBanner ? (
              <Button
                type="button"
                onClick={() => setShowGenerator((current) => !current)}
              >
                ساخت بنر
              </Button>
            ) : bannerHref && canRenderBanner ? (
              <Link
                className="inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
                href={bannerHref}
              >
                ساخت بنر
              </Link>
            ) : (
              <Button disabled type="button">
                ساخت بنر · بدون مجوز
              </Button>
            )}
          </div>
          {pairedPackageBanner && canRenderBanner && showGenerator ? (
            <SourcePackageGenerator importData={generatorData} />
          ) : null}
          <label className="grid max-w-xl gap-2 text-sm font-bold">
            نسخهٔ قیمت
            <NativeSearchSelect
              className="h-11 rounded-xl border border-input bg-surface px-3"
              value={publication?.id ?? ''}
              onChange={(event) => setPublicationId(event.target.value)}
            >
              {publications.map((item) => (
                <option key={item.id} value={item.id}>
                  نسخه {item.priceVersion} ·{' '}
                  {new Date(item.publishedAt).toLocaleString('fa-IR')}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
          {publication?.hotelCombinations?.length ? (
            <PublishedCombinedHotelRates
              quotes={publication.hotelCombinations}
            />
          ) : null}
          {publication ? (
            <>
              <div className="flex flex-wrap gap-2 text-xs">
                {tourPriceFields(publication).map((field) => (
                  <Badge key={field.id}>
                    {field.title} {field.amount}{' '}
                    {field.mode === 'percent'
                      ? '٪'
                      : currencySymbol(field.currencyCode)}
                  </Badge>
                ))}
              </div>
              {!publication.hotelCombinations?.length && (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="min-w-[900px] w-full text-sm">
                    <thead className="bg-muted/80 text-xs">
                      <tr>
                        <th className="p-3">تاریخ حرکت</th>
                        <th className="p-3">تاریخ برگشت</th>
                        <th className="p-3">تعداد شب</th>
                        <th className="p-3 text-right">هتل و اتاق</th>
                        {tableColumns.map(([code, title]) => (
                          <th key={code} className="p-3 text-right">
                            {title}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {publishedRows.map(
                        ({ row, key, name, board, prices }) => (
                          <tr
                            key={JSON.stringify([row.id, key])}
                            className="border-t border-border"
                          >
                            <td className="p-3" dir="ltr">
                              {grid?.tour.startsOn ?? '—'}
                            </td>
                            <td className="p-3" dir="ltr">
                              {grid?.tour.returnOfferId
                                ? grid.tour.endsOn
                                : '—'}
                            </td>
                            <td className="p-3">{grid?.nights ?? '—'}</td>
                            <td className="p-3 font-bold">
                              {row.hotelName} · {row.brokerName}
                              {name && (
                                <span className="block text-xs font-normal">
                                  {name}
                                  {board ? ' · ' + board : ''}
                                </span>
                              )}
                            </td>
                            {tableColumns.map(([code]) => {
                              const price = prices.get(code);
                              return (
                                <td
                                  key={code}
                                  className="p-3 tabular-nums text-primary"
                                >
                                  {price ? (
                                    <>
                                      <strong className="block">
                                        {price.currencyAmounts
                                          ? displayAmounts(
                                              price.currencyAmounts,
                                              'sale',
                                            )
                                          : `${wholePrice(price.packageSale ?? price.hotelSale)} ${currencySymbol(price.currencyCode)}`}
                                      </strong>
                                      <span className="block text-xs text-muted-foreground">
                                        {publication.selectedHotelRateIds
                                          ? 'پکیج کامل'
                                          : price.currencyAmounts ||
                                              price.packageSale
                                            ? 'پکیج کامل'
                                            : 'فقط اقامت؛ ترکیب خانواده نامعلوم'}
                                      </span>
                                      {price.currencyAmounts ||
                                      price.netProfit ? (
                                        <span className="block text-xs text-muted-foreground">
                                          سود پس از کمیسیون:{' '}
                                          {price.currencyAmounts
                                            ? displayAmounts(
                                                price.currencyAmounts,
                                                'profit',
                                              )
                                            : price.netProfit}
                                        </span>
                                      ) : null}
                                    </>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              )}
              {!pairedPackageBanner &&
              publication.selectedHotelRateIds &&
              grid &&
              session?.user.permissions.includes('package_pricing.render') ? (
                <>
                  <Button
                    disabled={!generatorData}
                    type="button"
                    variant="outline"
                    onClick={() => setShowGenerator((current) => !current)}
                  >
                    خروجی با پک‌جنریتور
                  </Button>
                  {showGenerator && generatorData ? (
                    <SourcePackageGenerator importData={generatorData} />
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
        </Card>
      ) : null}
    </main>
  );
}
