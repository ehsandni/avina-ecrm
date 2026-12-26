'use client';
import { PurchaseReviewOutcome } from '@/modules/finance/components/purchase-review-outcome';
import {
  getActiveCityReference,
  listActiveCurrencyReferences,
} from '@/modules/ticket-catalog/api/references';
import type { Reference } from '@/modules/ticket-catalog/model/catalog';
import { PurchaseDestination } from './purchase-destination';
import { PurchaseFxRate } from '@/modules/finance/purchase-fx/purchase-fx';
import { currencySymbol } from '@/lib/currency-symbol';
import { useDisplayLanguage } from '@/i18n/locale-context';
import { downloadLocalFile } from '@/components/ui/file-feedback';
import { saveBlob } from '@/modules/master-data/api/download-file';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from '@/i18n/link';
import {
  ArrowLeft,
  RefreshCw,
  Search,
  WalletCards,
  Ticket,
  CheckCircle2,
  Download,
} from 'lucide-react';
import { validTicketChildRebate } from '@nora/contracts';
import type {
  FinanceTicketCostCommandV1,
  TicketPurchaseGroupCommandV1,
  TicketPurchaseInboxItemV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { DatePicker } from '@/components/ui/date-picker';
import { matchesFlightPurchaseDate } from './date-filter';
import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { ticketPurchaseTotal } from '@/modules/finance/model/ticket-purchase-total';
import { FinanceInboxApiError } from '@/modules/finance/api/finance-inbox-api';
import { ticketPurchaseApi } from './api';
import {
  filterTicketPurchases,
  type PurchaseFilters,
} from '@/modules/reservation-purchases/model';
import {
  purchaseStages,
  purchaseSummary,
  separateTicketPurchases,
  ticketPurchaseEditRow,
  canEditTicketPurchase,
  purchaseWeekdays,
  type TicketPurchaseRow,
} from './model';
import {
  registeredFlightPurchases,
  createRegisteredFlightPurchasesXlsx,
} from './registered-purchases';

export function TicketPurchaseWorkspace({
  initialOfferId,
  filters,
  onSaved,
  registered = false,
}: {
  initialOfferId?: string | undefined;
  filters?: PurchaseFilters | undefined;
  onSaved?: (() => void) | undefined;
  registered?: boolean;
} = {}) {
  const language = useDisplayLanguage();
  const [items, setItems] = useState<TicketPurchaseInboxItemV1[]>([]),
    [canPrice, setCanPrice] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0),
    [search, setSearch] = useState(''),
    [stage, setStage] = useState('ALL');
  const [selected, setSelected] = useState<TicketPurchaseRow | null>(null),
    [seats, setSeats] = useState(''),
    [childRebate, setChildRebate] = useState(''),
    [unit, setUnit] = useState(''),
    [pricingMode, setPricingMode] = useState<'TOTAL' | 'UNIT'>('TOTAL'),
    [currency, setCurrency] = useState('IRR'),
    [busy, setBusy] = useState(false),
    [uncertain, setUncertain] = useState(false),
    [priceError, setPriceError] = useState('');
  const [priceSaved, setPriceSaved] = useState(false);
  const [currencies, setCurrencies] = useState<readonly Reference[]>([]);
  useEffect(() => {
    let live = true;
    listActiveCurrencyReferences('procurement')
      .then((rows) => {
        if (live) setCurrencies(rows);
      })
      .catch(() => {
        if (live) setCurrencies([]);
      });
    return () => {
      live = false;
    };
  }, [revision]);
  const [fxRates, setFxRates] = useState<Record<string, string>>({});
  const [flightFrom, setFlightFrom] = useState('');
  const [flightTo, setFlightTo] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [destinationFilter, setDestinationFilter] = useState('');
  const [cityNames, setCityNames] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const cityIds = useMemo(
    () =>
      JSON.stringify(
        [
          ...new Set(
            items.flatMap((item) =>
              registered && item.cost && item.currentCapacity?.destinationId
                ? [item.currentCapacity.destinationId]
                : [],
            ),
          ),
        ].sort(),
      ),
    [items, registered],
  );
  useEffect(() => {
    let active = true;
    const ids = JSON.parse(cityIds) as string[];
    Promise.all(
      ids.map(async (id) => {
        const city = await getActiveCityReference(id, 'procurement').catch(
          () => undefined,
        );
        return [id, city?.name ?? ''] as const;
      }),
    ).then((names) => {
      if (active) setCityNames(new Map(names));
    });
    return () => {
      active = false;
    };
  }, [cityIds]);
  const invalidFlightRange = Boolean(
    flightFrom && flightTo && flightFrom > flightTo,
  );
  const updateFx = useCallback(
    (code: string, rate: string, suggested = false) =>
      setFxRates((old) =>
        suggested && old[code] ? old : { ...old, [code]: rate },
      ),
    [],
  );
  const frozen = useRef<
    FinanceTicketCostCommandV1 | TicketPurchaseGroupCommandV1 | null
  >(null);
  useEffect(() => {
    let live = true;
    ticketPurchaseApi
      .list()
      .then((result) => {
        if (live) {
          setItems(result.data);
          setCanPrice(result.meta.canPrice);
          setError('');
          setLoading(false);
        }
      })
      .catch((e) => {
        if (live) {
          setError(
            e instanceof Error ? e.message : 'دریافت کارتابل ناموفق بود.',
          );
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [revision]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setRevision((v) => v + 1);
    };
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const rows = useMemo(
    () =>
      separateTicketPurchases(
        filters ? filterTicketPurchases(items, filters) : items,
      ),
    [filters, items],
  );
  const registeredRows = useMemo(
    () => (registered ? rows.filter((row) => row.cost) : []),
    [registered, rows],
  );
  const filteredRows = registered
    ? registeredFlightPurchases(registeredRows, {
        supplier: supplierFilter,
        currency: currencyFilter,
        destination: destinationFilter,
      })
    : rows;
  const visible = filteredRows.filter(
    (i) =>
      (!initialOfferId ||
        i.members.some(
          (m) =>
            m.request.offerId === initialOfferId ||
            m.request.catalogProductReference === initialOfferId,
        )) &&
      (stage === 'ALL' || i.stage === stage) &&
      matchesFlightPurchaseDate(i, flightFrom, flightTo) &&
      i.members
        .flatMap((m) => [
          m.request.title,
          m.request.supplierDisplaySnapshot,
          m.flightGroup?.flightNumber,
          m.flightGroup?.departureDate ?? m.request.serviceDate,
        ])
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const summary = purchaseSummary(registered ? visible : items);
  const supplierOptions = [
    ...new Set(
      registeredRows.flatMap((row) =>
        row.request.supplierDisplaySnapshot
          ? [row.request.supplierDisplaySnapshot]
          : [],
      ),
    ),
  ].sort((a, b) => a.localeCompare(b, language));
  const currencyOptions = [
    ...new Set(
      registeredRows.flatMap((row) =>
        row.cost ? [row.cost.currencyCode] : [],
      ),
    ),
  ].sort();
  const destinationOptions = [...cityNames]
    .filter(([, name]) => !!name)
    .sort(([, a], [, b]) => a.localeCompare(b, language));

  function exportRegisteredPrices() {
    downloadLocalFile('خروجی خرید پرواز', () =>
      saveBlob(
        new Blob(
          [createRegisteredFlightPurchasesXlsx(visible, cityNames, language)],
          {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          },
        ),
        'registered-flight-purchases.xlsx',
      ),
    );
  }
  const total =
    pricingMode === 'TOTAL'
      ? ticketPurchaseTotal(seats, '1')
        ? ticketPurchaseTotal('1', unit)
        : null
      : ticketPurchaseTotal(seats, unit);
  const rebateInvalid =
    !!total &&
    !validTicketChildRebate(childRebate || '0', total, Number(seats));
  function open(item: TicketPurchaseRow) {
    item = ticketPurchaseEditRow(items, item);
    frozen.current = null;
    setSelected(item);
    setFxRates({});
    setSeats(String(item.cost?.seatCount ?? item.request.seatCount ?? ''));
    setPricingMode('TOTAL');
    setChildRebate(item.cost?.childRebate ?? '');
    setUnit(item.cost?.invoiceAmount ?? '');
    setCurrency(item.cost?.currencyCode ?? 'IRR');
    setPriceError('');
    setPriceSaved(false);
    setUncertain(false);
  }
  async function save() {
    if (
      !selected ||
      busy ||
      !total ||
      rebateInvalid ||
      !currencies.some((c) => c.code === currency)
    )
      return;
    setBusy(true);
    setPriceError('');
    frozen.current ??=
      selected.members.length > 1
        ? {
            version: 1,
            operationId: crypto.randomUUID(),
            members: selected.members.map((m) => ({
              requestId: m.request.id,
              expectedCostVersion: m.cost?.version ?? 0,
            })),
            seatCount: Number(seats),
            childRebate: childRebate || '0',
            totalCost: total,
            currencyCode: currency,
            ...(fxRates[currency]
              ? { purchaseRateToIrr: fxRates[currency] }
              : {}),
          }
        : {
            version: 1,
            operationId: crypto.randomUUID(),
            expectedCostVersion: selected.members[0]?.cost?.version ?? 0,
            seatCount: Number(seats),
            childRebate: childRebate || '0',
            ...(pricingMode === 'TOTAL'
              ? { totalCost: unit }
              : { unitCost: unit }),
            currencyCode: currency,
            ...(fxRates[currency]
              ? { purchaseRateToIrr: fxRates[currency] }
              : {}),
          };
    try {
      if ('members' in frozen.current)
        await ticketPurchaseApi.priceGroup(frozen.current);
      else await ticketPurchaseApi.price(selected.request.id, frozen.current);
      frozen.current = null;
      setSelected(null);
      setUncertain(false);
      setPriceSaved(true);
      setLoading(true);
      setRevision((v) => v + 1);
      onSaved?.();
    } catch (e) {
      const pending = e instanceof FinanceInboxApiError && e.status === 0;
      setUncertain(pending);
      if (!pending) frozen.current = null;
      setPriceError(e instanceof Error ? e.message : 'ثبت قیمت ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="min-w-0 space-y-3">
      {registered && priceSaved && (
        <p role="status" className="rounded-xl border bg-surface p-3">
          قیمت خرید ذخیره شد و مبلغ در کارتابل مالی به‌روز شد.
        </p>
      )}
      {!registered && (
        <section
          aria-label="داشبورد خرید پرواز"
          className="grid gap-2 sm:grid-cols-3"
        >
          {[
            [Ticket, 'در انتظار قیمت خرید', summary.unpriced],
            [WalletCards, 'در انتظار تسویه مالی', summary.pending],
            [CheckCircle2, 'تسویه‌شده', summary.paid],
          ].map(([Icon, label, count]) => {
            const C = Icon as typeof Ticket;
            return (
              <div
                key={String(label)}
                className="flex min-w-0 items-center gap-2 rounded-xl border bg-surface px-3 py-3"
              >
                <C className="size-5 shrink-0 text-primary" />
                <p className="flex-1 text-xs text-muted-foreground">
                  {String(label)}
                </p>
                <strong className="text-xl tabular-nums">
                  {Number(count).toLocaleString(
                    language === 'en' ? 'en-GB' : 'fa-IR',
                  )}
                </strong>
              </div>
            );
          })}
        </section>
      )}
      {summary.totals.length > 0 && (
        <section className="grid gap-2 rounded-xl border bg-surface p-3 sm:grid-cols-2 lg:grid-cols-3">
          {summary.totals.map((t) => (
            <div
              key={t.currencyCode}
              className="min-w-0 space-y-1 rounded-lg bg-muted/30 p-3 text-sm"
            >
              <strong>{currencySymbol(t.currencyCode ?? '')}</strong>
              <p>
                کل خرید: <bdi>{formatSalesMoney(t.invoice)}</bdi>
              </p>
              <p>
                پرداخت‌شده: <bdi>{formatSalesMoney(t.paid)}</bdi> · مانده:{' '}
                <bdi>{formatSalesMoney(t.remaining)}</bdi>
              </p>
            </div>
          ))}
        </section>
      )}
      <section className="min-w-0 overflow-hidden rounded-xl border bg-surface">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/25 px-4 py-4">
          <div>
            <h2 className="text-lg font-bold">
              {registered
                ? 'قیمت‌های ثبت‌شده خرید پرواز'
                : 'خرید پرواز و قیمت صندلی'}
            </h2>
            {!registered && (
              <p className="mt-1 text-xs text-muted-foreground">
                کارتابل خرید پرواز · ثبت قیمت صندلی و پیگیری پرداخت به ایرلاین
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant={registered ? 'outline' : 'primary'}>
              <Link
                className={registered ? undefined : 'text-white!'}
                href={
                  registered
                    ? '/ticket-purchases?kind=FLIGHT#flight-purchase-inbox'
                    : '/ticket-purchases?kind=FLIGHT&flightView=registered'
                }
              >
                {registered
                  ? 'بازگشت به خرید پرواز'
                  : 'قیمت‌های ثبت‌شده خرید پرواز'}
              </Link>
            </Button>
            {registered && (
              <Button
                onClick={exportRegisteredPrices}
                disabled={
                  loading ||
                  !!error ||
                  !visible.length ||
                  cityNames.size < (JSON.parse(cityIds) as string[]).length
                }
              >
                <Download className="size-4" />
                خروجی Excel
              </Button>
            )}
            <Button
              variant="outline"
              disabled={loading}
              onClick={() => {
                setLoading(true);
                setRevision((v) => v + 1);
              }}
            >
              <RefreshCw className="size-4" />
              به‌روزرسانی
            </Button>
          </div>
        </header>

        <nav
          aria-label="وضعیت خرید"
          className="flex flex-wrap items-center gap-1 border-b px-3 text-sm"
        >
          <Link
            href="/ticket-purchases?kind=FLIGHT#flight-purchase-inbox"
            aria-current={!registered ? 'page' : undefined}
            className={`border-b-2 px-3 py-3 font-medium ${!registered ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}
          >
            خرید پرواز و قیمت صندلی
          </Link>
          <Link
            href="/ticket-purchases?kind=FLIGHT&flightView=registered"
            aria-current={registered ? 'page' : undefined}
            className={`border-b-2 px-3 py-3 font-medium ${registered ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'}`}
          >
            قیمت‌های ثبت‌شده خرید پرواز
          </Link>
        </nav>
        <div className="flex flex-wrap items-end gap-2 border-b bg-muted/15 p-3">
          <label className="flex w-full min-w-0 flex-1 basis-full items-center gap-2 sm:basis-60">
            <Search className="size-4" />
            <Input
              aria-label="جست‌وجوی پرواز"
              placeholder="ایرلاین، شماره پرواز یا تاریخ"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select
            aria-label="وضعیت خرید"
            className="min-h-11 rounded-xl border bg-background px-3"
            value={stage}
            onChange={(e) => setStage(e.target.value)}
          >
            <option value="ALL">همه وضعیت‌ها</option>
            {Object.entries(purchaseStages)
              .filter(([key]) => !registered || key !== 'UNPRICED')
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
          {registered &&
            [
              {
                label: 'تأمین‌کننده',
                value: supplierFilter,
                setValue: setSupplierFilter,
                options: supplierOptions.map((name) => [name, name] as const),
              },
              {
                label: 'مقصد',
                value: destinationFilter,
                setValue: setDestinationFilter,
                options: destinationOptions,
              },
              {
                label: 'ارز',
                value: currencyFilter,
                setValue: setCurrencyFilter,
                options: currencyOptions.map((code) => [code, code] as const),
              },
            ].map(({ label, value, setValue, options }) => (
              <label
                key={label}
                className="grid min-w-0 flex-1 basis-36 gap-1 text-xs"
              >
                {label}
                <select
                  className="min-h-11 max-w-full rounded-xl border bg-background px-3"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                >
                  <option value="">همه</option>
                  {options.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          <label className="grid min-w-0 flex-1 basis-44 gap-1 text-xs">
            از تاریخ پرواز
            <DatePicker
              aria-label="از تاریخ پرواز"
              value={flightFrom}
              onChange={setFlightFrom}
              filterCalendar
            />
          </label>
          <label className="grid min-w-0 flex-1 basis-44 gap-1 text-xs">
            تا تاریخ پرواز
            <DatePicker
              aria-label="تا تاریخ پرواز"
              value={flightTo}
              onChange={setFlightTo}
              filterCalendar
              aria-invalid={invalidFlightRange}
            />
          </label>
          {(flightFrom ||
            flightTo ||
            (registered &&
              (search ||
                stage !== 'ALL' ||
                destinationFilter ||
                supplierFilter ||
                currencyFilter))) && (
            <Button
              type="button"
              variant="outline"
              className="self-end"
              onClick={() => {
                setFlightFrom('');
                setFlightTo('');
                if (registered) {
                  setSearch('');
                  setStage('ALL');
                  setSupplierFilter('');
                  setCurrencyFilter('');
                  setDestinationFilter('');
                }
              }}
            >
              {registered ? 'پاک‌کردن فیلترها' : 'پاک کردن فیلتر تاریخ پرواز'}
            </Button>
          )}
        </div>
        {invalidFlightRange && (
          <p role="alert" className="p-4 text-destructive">
            بازه تاریخ معتبر نیست.
          </p>
        )}
        {error ? (
          <p role="alert" className="p-4 text-destructive">
            {error}
          </p>
        ) : loading ? (
          <p role="status" className="p-6">
            در حال دریافت کارتابل…
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-start text-xs">
              <thead className="bg-muted/70 text-muted-foreground">
                <tr>
                  {[
                    'پرواز',
                    'مقصد',
                    'ظرفیت کل / فروخته‌شده',
                    'هزینه ظرفیت باقی‌مانده / زیان',
                    'تاریخ پرواز',
                    'تأمین‌کننده',
                    ...(registered ? ['آخرین ثبت قیمت'] : []),
                    'صندلی خرید',
                    'قیمت هر صندلی',
                    'جمع خرید',
                    ...(registered ? ['پرداخت‌شده'] : []),
                    'مانده پرداخت',

                    'وضعیت',
                    'عملیات',
                  ].map((h) => (
                    <th
                      key={h}
                      scope="col"
                      className="px-3 py-3 text-start font-semibold"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => (
                  <tr
                    key={item.request.id}
                    className="border-t bg-surface align-middle hover:bg-muted/30"
                  >
                    <td className="min-w-32 px-3 py-3 font-semibold text-sm">
                      {item.request.title}
                    </td>
                    <td className="p-3">
                      {registered ? (
                        cityNames.get(
                          item.currentCapacity?.destinationId ?? '',
                        ) || '—'
                      ) : (
                        <PurchaseDestination
                          id={item.currentCapacity?.destinationId}
                        />
                      )}
                    </td>
                    <td className="p-3">
                      {item.currentCapacity ? (
                        <div className="min-w-20 space-y-1">
                          <bdi>
                            {item.currentCapacity.total} /{' '}
                            {item.currentCapacity.allocated}
                          </bdi>
                          {item.currentCapacity.total > 0 && (
                            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary"
                                style={{
                                  width: `${Math.min(100, Math.max(0, (item.currentCapacity.allocated / item.currentCapacity.total) * 100))}%`,
                                }}
                              />
                            </div>
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="p-3">
                      {item.capacityCosts.length
                        ? item.capacityCosts.map((capacityCost) => (
                            <div
                              key={
                                capacityCost.status + capacityCost.currencyCode
                              }
                            >
                              <span>
                                {capacityCost.status === 'FINAL_LOSS'
                                  ? 'زیان قطعی'
                                  : 'هزینه ظرفیت باقی‌مانده'}
                              </span>
                              <div>
                                {formatSalesMoney(capacityCost.amount)}{' '}
                                {currencySymbol(capacityCost.currencyCode)} ·{' '}
                                {capacityCost.unsoldSeats} seats
                              </div>
                            </div>
                          ))
                        : '—'}
                    </td>
                    <td className="p-3">
                      {item.members.length > 1 ? (
                        <details>
                          <summary>
                            {item.flightGroup
                              ? purchaseWeekdays[item.flightGroup.weekday]
                              : '—'}{' '}
                            · {item.members.length} departures
                            <br />
                            <bdi>
                              {item.dates[0]} — {item.dates.at(-1)}
                            </bdi>
                          </summary>
                          {item.dates.map((d, i) => (
                            <div key={i}>
                              <bdi>{d}</bdi>
                            </div>
                          ))}
                        </details>
                      ) : (
                        <bdi>{item.dates[0] ?? '—'}</bdi>
                      )}
                    </td>
                    <td className="p-3">
                      {item.members.map((m) =>
                        m.cost?.purchaseReview ? (
                          <PurchaseReviewOutcome
                            key={m.request.id}
                            title={m.request.title}
                            review={m.cost.purchaseReview}
                          />
                        ) : null,
                      )}
                      {item.request.supplierDisplaySnapshot ?? '—'}
                    </td>
                    {registered && (
                      <td className="p-3">
                        <bdi>{item.cost?.createdAt?.slice(0, 10) ?? '—'}</bdi>
                      </td>
                    )}
                    <td className="p-3">
                      {(
                        item.cost?.seatCount ?? item.request.seatCount
                      )?.toLocaleString('fa-IR') ?? '—'}
                    </td>
                    <td className="p-3">
                      <bdi>
                        {item.cost?.unitCost
                          ? formatSalesMoney(item.cost.unitCost)
                          : '—'}{' '}
                        {currencySymbol(item.cost?.currencyCode ?? '')}
                      </bdi>
                    </td>
                    <td className="p-3">
                      <bdi>
                        {item.cost
                          ? formatSalesMoney(item.cost.invoiceAmount)
                          : '—'}{' '}
                        {currencySymbol(item.cost?.currencyCode ?? '')}
                      </bdi>
                    </td>
                    {registered && item.cost && (
                      <td className="p-3">
                        <bdi>
                          {formatSalesMoney(item.cost.paidAmount)}{' '}
                          {currencySymbol(item.cost.currencyCode)}
                        </bdi>
                      </td>
                    )}
                    <td className="p-3">
                      <bdi>
                        {item.cost
                          ? formatSalesMoney(item.cost.remainingAmount)
                          : '—'}{' '}
                        {currencySymbol(item.cost?.currencyCode ?? '')}
                      </bdi>
                    </td>
                    <td className="p-3">
                      <span className="inline-flex whitespace-nowrap rounded-full bg-primary/10 px-2 py-1 text-primary">
                        {item.stage === 'UNPRICED'
                          ? 'ثبت نشده'
                          : purchaseStages[item.stage]}
                      </span>
                    </td>
                    <td className="p-3">
                      {canEditTicketPurchase(
                        ticketPurchaseEditRow(items, item),
                        canPrice,
                      ) ? (
                        <Button
                          size="sm"
                          className="whitespace-nowrap"
                          onClick={() => open(item)}
                        >
                          {item.cost?.purchaseGroup
                            ? 'ویرایش خرید گروهی قبلی'
                            : item.cost
                              ? 'ویرایش قیمت خرید'
                              : 'ثبت'}
                        </Button>
                      ) : (
                        <span>
                          {item.stage === 'PAID'
                            ? 'تسویه کامل'
                            : !canPrice
                              ? 'مجوز ثبت قیمت خرید ندارید'
                              : 'قیمت خرید قفل شده'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && (
              <p className="p-6 text-center text-muted-foreground">
                پروازی با این فیلتر در کارتابل وجود ندارد.
              </p>
            )}
          </div>
        )}
      </section>
      <Link
        className="inline-flex items-center gap-2 text-sm text-primary max-lg:min-h-11"
        href="/finance/requests"
      >
        کارتابل مالی <ArrowLeft className="size-4" />
      </Link>
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && !busy && !uncertain) setSelected(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogTitle>
            {selected?.cost ? 'ویرایش قیمت خرید' : 'ثبت قیمت خرید پرواز'}
          </DialogTitle>
          <DialogDescription>
            {selected?.request.title} · تأمین‌کننده:{' '}
            {selected?.request.supplierDisplaySnapshot ?? '—'}
          </DialogDescription>
          {selected && selected.members.length > 1 && (
            <div className="mt-3 rounded-xl border p-3 text-sm">
              <p>
                این خرید قبلاً گروهی ثبت شده است؛ ویرایش، همهٔ تاریخ‌های
                نمایش‌داده‌شده را تغییر می‌دهد.
              </p>
              <b>
                {selected.flightGroup
                  ? purchaseWeekdays[selected.flightGroup.weekday]
                  : '—'}{' '}
                · {selected.members.length} departures
              </b>
              <p dir="ltr">{selected.dates.join(' / ')}</p>
            </div>
          )}
          <form
            className="mt-4 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <fieldset
              disabled={busy || uncertain}
              className="grid gap-4 sm:grid-cols-2"
            >
              <label className="space-y-2 sm:col-span-2">
                <span>مبنای قیمت خرید</span>
                <select
                  className="w-full rounded-xl border bg-background p-2"
                  value={pricingMode}
                  onChange={(e) => {
                    setPricingMode(e.target.value as 'TOTAL' | 'UNIT');
                    setUnit('');
                  }}
                >
                  <option value="TOTAL">مبلغ کل خرید پرواز</option>
                  <option value="UNIT">قیمت خرید هر صندلی</option>
                </select>
              </label>
              <label className="space-y-2">
                <span>تعداد صندلی خریداری‌شده</span>
                <Input
                  type="number"
                  readOnly={(selected?.members.length ?? 0) > 1}
                  min={1}
                  max={selected?.request.seatCount ?? 100000}
                  required
                  value={seats}
                  onChange={(e) => setSeats(e.target.value)}
                />
              </label>
              <label className="space-y-2">
                <span>
                  {pricingMode === 'TOTAL'
                    ? 'مبلغ کل خرید پرواز'
                    : 'قیمت خرید هر صندلی'}
                </span>
                <MoneyInput required value={unit} onValueChange={setUnit} />
              </label>
              <label className="space-y-2">
                <span>کد ارز خرید</span>
                <select
                  required
                  className="h-11 w-full rounded-xl border bg-background px-3"
                  disabled={!currencies.length}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  <option value="">انتخاب ارز</option>
                  {!currencies.some((c) => c.code === currency) && (
                    <option value={currency} disabled>
                      {currency}
                    </option>
                  )}
                  {currencies.map((c) => (
                    <option key={c.id} value={c.code}>
                      {currencySymbol(c.code ?? '')} · {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="rounded-xl bg-muted p-3">
                <span>جمع خرید</span>
                <strong className="mt-2 block" dir="ltr">
                  {total ? formatSalesMoney(total) : '—'} {currency}
                </strong>
              </div>
              <label className="space-y-2 sm:col-span-2">
                <span>نرخ بازگشت کودک</span> <span dir="ltr">{currency}</span>
                <MoneyInput
                  value={childRebate}
                  onValueChange={setChildRebate}
                  placeholder="0"
                />
                {rebateInvalid ? (
                  <span role="alert" className="block text-sm text-destructive">
                    نرخ بازگشت کودک باید بین صفر و قیمت خرید یک صندلی باشد.
                  </span>
                ) : (
                  <span className="block text-sm text-muted-foreground">
                    برای هر کودک ۲ تا ۱۲ سال از هزینه پرواز در سود قرارداد کسر
                    می‌شود. در صورت نبود بازگشت، صفر وارد کنید.
                  </span>
                )}
              </label>
              <PurchaseFxRate
                currencyCode={currency}
                value={fxRates[currency] ?? ''}
                onChange={updateFx}
              />
            </fieldset>
            {priceError && (
              <p role="alert" className="text-sm text-destructive">
                {priceError}
              </p>
            )}
            {uncertain && (
              <p className="text-sm">
                نتیجه ثبت مشخص نیست؛ برای دریافت نتیجه، همین عملیات را دوباره
                ارسال کنید.
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={
                  busy ||
                  !total ||
                  rebateInvalid ||
                  !selected?.request.supplierDisplaySnapshot ||
                  !currencies.some((c) => c.code === currency)
                }
              >
                {busy
                  ? 'در حال ثبت…'
                  : uncertain
                    ? 'تلاش مجدد همان ثبت'
                    : 'ثبت و ارسال به مالی'}
              </Button>
              <Button
                variant="outline"
                type="button"
                disabled={busy || uncertain}
                onClick={() => setSelected(null)}
              >
                انصراف
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
