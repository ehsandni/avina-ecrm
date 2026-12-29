'use client';
import { getPublicApiBaseUrl } from '@/lib/environment';
import type { CombinedHotelRatePackV1 } from '@nora/contracts';
import { savedPackXlsx } from './saved-pack-xlsx';
import { hotelRateDay } from './hotel-rate-day';
import { Trash2 } from 'lucide-react';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/overlays';
import { currencySymbol } from '@/lib/currency-symbol';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { rateRequest } from './controls';
import { OccupancyRateEditor } from './occupancy-import-panel';
import type { PackDetail } from './packs-workspace';
import { CombinedHotelRateEditor } from './combined-hotel-rate-editor';
import {
  type DirectoryPack,
  filterPackArchive,
  isCombinedPack,
  loadCombinedDirectory,
  loadPackDirectory,
  matchesPackCity,
  packCities,
  packsForCity,
  PackPriceSave,
  visiblePackHotels,
} from './existing-packs-model';
import styles from './rates.module.css';

export function SavedPackHotelPrices({
  pack,
  search,
  disabled,
  onChange,
  onEdit,
}: {
  pack: PackDetail;
  search: string;
  disabled: boolean;
  onChange: (pack: PackDetail) => void;
  onEdit?: (id: string) => void;
}) {
  const visible = visiblePackHotels(pack, search);
  return (
    <div className={styles.savedHotelGrid} aria-label="هتل‌های پکیج ذخیره‌شده">
      <p className={styles.savedHotelCount}>
        {visible.length.toLocaleString('fa-IR')} هتل از{' '}
        {pack.rows.length.toLocaleString('fa-IR')} هتل · جست‌وجو اطلاعات سایر
        هتل‌ها را حذف نمی‌کند.
      </p>
      {!visible.length && (
        <p className={styles.savedHotelCount}>هتلی مطابق جست‌وجو پیدا نشد.</p>
      )}
      {visible.map((row) => {
        const exact = row.roomRates.some((room) => room.occupancyRates?.length);
        const onlyExact =
          exact && row.roomRates.every((room) => room.occupancyRates?.length);
        const total = row.roomRates.some((room) =>
          room.occupancyRates?.some(
            (rate) => rate.amountBasis === 'PERSON_STAY',
          ),
        );
        const manual = row.roomRates.some((room) =>
          room.occupancyRates?.some((rate) => rate.manualPricing),
        );
        const needsWideEditor = row.roomRates.some(
          (room) =>
            room.occupancyRates?.length &&
            !room.occupancyRates.some(
              (rate) =>
                rate.manualPricing || rate.amountBasis === 'PERSON_STAY',
            ),
        );
        return (
          <article
            key={row.hotelId}
            className={
              needsWideEditor ? styles.savedHotelWide : styles.savedHotelCard
            }
          >
            <header className={styles.savedHotelHeader}>
              <div className={styles.savedHotelIdentity}>
                <h3 className="break-words font-bold">
                  <bdi>{row.hotelName.toUpperCase()}</bdi>
                </h3>
                <div className={styles.savedHotelMeta}>
                  <bdi className={styles.savedHotelCurrency}>
                    {row.currency}
                  </bdi>
                  {row.brokerName && (
                    <span>
                      کارگزار: <bdi>{row.brokerName}</bdi>
                    </span>
                  )}
                </div>
              </div>
              {(total || manual || !exact) && onEdit && (
                <button
                  type="button"
                  className={styles.savedHotelEdit}
                  disabled={disabled}
                  onClick={() => onEdit(pack.id)}
                >
                  {total
                    ? 'ویرایش قیمت توتال'
                    : 'باز کردن پنل ضرایب و قیمت پایه'}
                </button>
              )}
            </header>
            <div className={styles.savedHotelBody}>
              {exact && !manual && !total && (
                <p>
                  قیمت واقعی ترکیبی، کل اتاق در هر شب است؛ پایه و ضرایب قدیمی
                  روی آن اعمال نمی‌شوند.
                </p>
              )}
              {!exact && (
                <p>
                  جدول و ضرایب دستی قدیمی کنار گذاشته شده‌اند؛ برای تعیین قیمت
                  معتبر، این پکیج را در پنل جدید هتل باز کنید.
                </p>
              )}
              {exact && !manual && !total && (
                <label className="flex flex-wrap items-center gap-2 text-xs">
                  {onlyExact
                    ? 'پایهٔ سازگاری نرخ قدیمی (نه قیمت ترکیب)'
                    : 'قیمت پایهٔ هر نفر / هر شب'}
                  <input
                    aria-label={`قیمت پایهٔ ${row.hotelName.toUpperCase()}`}
                    dir="ltr"
                    className="w-40 rounded border p-2"
                    inputMode="decimal"
                    disabled={disabled || onlyExact}
                    value={row.base}
                    onChange={(event) =>
                      onChange({
                        ...pack,
                        rows: pack.rows.map((item) =>
                          item.hotelId === row.hotelId
                            ? { ...item, base: event.target.value }
                            : item,
                        ),
                      })
                    }
                  />
                </label>
              )}
              {row.roomRates
                .filter((room) => room.occupancyRates?.length)
                .map((room) => (
                  <div key={room.roomTypeId} className={styles.savedHotelRoom}>
                    <h4 className="break-words text-xs font-semibold">
                      <bdi>{room.roomTypeName}</bdi>
                    </h4>
                    {room.occupancyRates!.some(
                      (rate) => rate.amountBasis === 'PERSON_STAY',
                    ) ? (
                      <dl
                        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6rem),1fr))] gap-1.5"
                        aria-label="قیمت توتال"
                      >
                        {room.occupancyRates!.map((rate) => (
                          <div
                            key={rate.composition}
                            className="min-w-0 rounded-md bg-muted/50 px-2 py-1"
                          >
                            <dt className="break-words text-xs text-muted-foreground">
                              <bdi>{rate.composition}</bdi>
                            </dt>
                            <dd className="break-words text-sm font-semibold tabular-nums">
                              <bdi dir="ltr">
                                {rate.amount}{' '}
                                {currencySymbol(rate.currencyCode)}
                              </bdi>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : room.occupancyRates!.some(
                        (rate) => rate.manualPricing,
                      ) ? (
                      <div className="overflow-x-auto">
                        <table
                          className={styles.savedHotelTable}
                          aria-label="قیمت‌های دستی ذخیره‌شده"
                        >
                          <thead className="bg-muted/50">
                            <tr>
                              <th>ترکیب</th>
                              <th>قیمت پایه</th>
                              <th>مبنای قیمت</th>
                              <th>ضریب</th>
                              <th>قیمت خرید</th>
                            </tr>
                          </thead>
                          <tbody>
                            {room.occupancyRates!.map((rate, index) => (
                              <tr key={index} className="border-t">
                                <td>{rate.composition}</td>
                                <td>{rate.manualPricing?.baseAmount ?? '—'}</td>
                                <td>
                                  {rate.amountBasis === 'PERSON_NIGHT'
                                    ? 'هر نفر / هر شب'
                                    : 'کل اتاق / هر شب'}
                                </td>
                                <td>
                                  {rate.manualPricing?.perPersonDouble
                                    ? '2'
                                    : (rate.manualPricing?.coefficient ?? '—')}
                                </td>
                                <td dir="ltr">
                                  {rate.amount}{' '}
                                  {currencySymbol(rate.currencyCode ?? '')}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <OccupancyRateEditor
                        disabled={disabled}
                        rates={room.occupancyRates!}
                        onChange={(rates) =>
                          onChange({
                            ...pack,
                            rows: pack.rows.map((item) =>
                              item.hotelId !== row.hotelId
                                ? item
                                : {
                                    ...item,
                                    roomRates: item.roomRates.map((saved) =>
                                      saved.roomTypeId === room.roomTypeId
                                        ? { ...saved, occupancyRates: rates }
                                        : saved,
                                    ),
                                  },
                            ),
                          })
                        }
                      />
                    )}
                  </div>
                ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function ExistingPacksBrowser({
  branchId,
  initialCityId = '',
  includeCombined = false,
  onCombinedBusyChange,
  onCombinedEditingChange,
  revision,
  canWrite,
  onSaved,
  onLockChange,
  onEdit,
}: {
  branchId: string;
  initialCityId?: string;
  includeCombined?: boolean;
  onCombinedBusyChange?: (busy: boolean) => void;
  onCombinedEditingChange?: (editing: boolean) => void;
  revision: number;
  canWrite: boolean;
  onSaved: () => void;
  onLockChange: (locked: boolean) => void;
  onEdit?: (id: string) => void;
}) {
  const fieldId = useId();
  const [packs, setPacks] = useState<DirectoryPack[]>([]);
  const [cityId, setCityId] = useState(initialCityId);
  const [packId, setPackId] = useState('');
  const [detail, setDetail] = useState<PackDetail | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [page, setPage] = useState(1);
  const [combinedBusy, setCombinedBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [sourceFile, setSourceFile] = useState<{
    id: string;
    fileName: string;
    createdAt: string;
    branchId: string;
    cityId: string;
  } | null>(null);
  const sourceCityId =
    packs.find((pack) => pack.id === packId)?.cityId || cityId;
  useEffect(() => {
    let active = true;
    const city = sourceCityId;
    if (branchId && city)
      void rateRequest<{
        id: string;
        fileName: string;
        createdAt: string;
        branchId: string;
        cityId: string;
      } | null>(
        '/import-source-files?branchId=' +
          encodeURIComponent(branchId) +
          '&cityId=' +
          encodeURIComponent(city),
      )
        .then((file) => {
          if (active) setSourceFile(file);
        })
        .catch(() => {
          if (active) setSourceFile(null);
        });
    return () => {
      active = false;
    };
  }, [branchId, sourceCityId, revision]);

  const [archived, setArchived] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const saver = useRef(new PackPriceSave());
  const original = useRef<PackDetail | null>(null);
  const saveInFlight = useRef(false);

  const selected = packs.find((pack) => pack.id === packId);
  const [today, setToday] = useState(() => hotelRateDay());
  useEffect(() => {
    const timer = setInterval(() => setToday(hotelRateDay()), 30000);
    return () => clearInterval(timer);
  }, []);
  const locked = archived || Boolean(selected && selected.checkIn < today);
  const combined = selected && isCombinedPack(selected) ? selected : undefined;
  const combinedId = combined?.id;
  const handleCombinedBusy = useCallback(
    (value: boolean) => {
      setCombinedBusy(value);
      onCombinedBusyChange?.(value);
    },
    [onCombinedBusyChange],
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setLoading(true);
      try {
        const [regular, combinedPacks] = branchId
          ? await Promise.all([
              loadPackDirectory(branchId, rateRequest),
              includeCombined
                ? loadCombinedDirectory(branchId, rateRequest)
                : [],
            ])
          : [[], []];
        const result = includeCombined
          ? [...regular, ...combinedPacks].sort((a, b) =>
              a.checkIn.localeCompare(b.checkIn),
            )
          : regular;
        if (active) {
          setPacks(result);
          setError('');
        }
      } catch (e) {
        if (active) {
          setPacks([]);
          setError(e instanceof Error ? e.message : 'پکیج‌ها دریافت نشدند.');
        }
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [branchId, revision, reload, includeCombined]);

  useEffect(() => {
    let active = true;
    if (!packId || combinedId)
      return () => {
        active = false;
      };
    void Promise.resolve().then(async () => {
      if (!active) return;
      setDetailLoading(true);
      try {
        const item = await rateRequest<PackDetail>(
          `/packs/${encodeURIComponent(packId)}`,
        );
        if (
          item.id !== packId ||
          item.branchId !== branchId ||
          item.cityId !== cityId
        )
          throw new Error('پکیج با شهر یا شعبهٔ انتخاب‌شده مطابقت ندارد.');
        if (active) {
          setDetail(item);
          original.current = item;
          setError('');
        }
      } catch (e) {
        if (active) {
          setDetail(null);
          setError(e instanceof Error ? e.message : 'پکیج باز نشد.');
        }
      } finally {
        if (active) setDetailLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [packId, branchId, cityId, reload, combinedId]);

  function selectPack(pack: DirectoryPack) {
    if (packId === pack.id) return;
    navigate(() => {
      if (!isCombinedPack(pack)) setCityId(pack.cityId);
      setPackId(pack.id);
    });
  }

  function navigate(action: () => void) {
    if (dirty || saveInFlight.current) {
      setError(
        'ابتدا تغییرات را ذخیره کنید یا دکمهٔ کنارگذاشتن تغییرات را بزنید.',
      );
      return;
    }
    setConfirmDelete(false);
    setDetail(null);
    original.current = null;
    setSearch('');
    setError('');
    setMessage('');
    action();
  }

  async function removePack() {
    const target = combined ?? detail;
    if (
      !target ||
      locked ||
      !canWrite ||
      dirty ||
      combinedBusy ||
      saveInFlight.current
    )
      return;
    saveInFlight.current = true;
    setBusy(true);
    onLockChange(true);
    setError('');
    try {
      const route = combined ? '/combined-packs' : '/packs';
      await rateRequest(`${route}/${encodeURIComponent(target.id)}/archive`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: target.version }),
      });
      setPacks((items) => items.filter((item) => item.id !== target.id));
      setPackId('');
      setDetail(null);
      original.current = null;
      setConfirmDelete(false);
      setMessage('پکیج حذف شد.');
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حذف پکیج انجام نشد.');
    } finally {
      saveInFlight.current = false;
      setBusy(false);
      onLockChange(false);
    }
  }

  async function save() {
    if (!detail || locked || !canWrite || !dirty || saveInFlight.current)
      return;
    saveInFlight.current = true;
    setBusy(true);
    onLockChange(true);
    setError('');
    setMessage('');
    try {
      const result = await saver.current.save(detail, rateRequest);
      const saved = { ...detail, version: result.version };
      setDetail(saved);
      original.current = saved;
      setDirty(false);
      onLockChange(false);
      setMessage(
        `تغییرات در نسخهٔ ${result.version.toLocaleString('fa-IR')} ثبت شد؛ نسخهٔ قبلی محفوظ است.`,
      );
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ثبت انجام نشد.');
    } finally {
      saveInFlight.current = false;
      setBusy(false);
    }
  }

  const opened =
    detail?.id === packId && detail.cityId === cityId ? detail : null;
  const directory = filterPackArchive(packs, today, archived, from, to);
  const visiblePacks = directory.filter((pack) =>
    matchesPackCity(pack, cityId),
  );
  const pageSize = 12;
  const lastPage = Math.max(1, Math.ceil(visiblePacks.length / pageSize));
  const currentPage = Math.min(page, lastPage);
  return (
    <section
      className="space-y-4 rounded-xl border p-4"
      aria-labelledby="existing-packs-title"
    >
      <div className={styles.toolbar}>
        {sourceFile &&
          sourceFile.branchId === branchId &&
          sourceFile.cityId === sourceCityId && (
            <a
              className={styles.sourceLink}
              href={
                getPublicApiBaseUrl() +
                '/reservations/hotel-rates/import-source-files/' +
                sourceFile.id +
                '/download'
              }
            >
              آخرین اکسل بارگذاری‌شده · <bdi>{sourceFile.fileName}</bdi> ·{' '}
              {new Date(sourceFile.createdAt).toLocaleString('fa-IR')}
            </a>
          )}
        {(opened || combined) && (
          <button
            type="button"
            disabled={exporting || busy || combinedBusy || dirty}
            onClick={() => {
              void (async () => {
                setExporting(true);
                try {
                  const pack = combined
                    ? await rateRequest<CombinedHotelRatePackV1>(
                        '/combined-packs/' + encodeURIComponent(combined.id),
                      )
                    : await rateRequest<PackDetail>(
                        '/packs/' + encodeURIComponent(opened!.id),
                      );
                  if (pack.branchId !== branchId)
                    throw Error('دسترسی این بسته فعال نیست.');
                  const url = URL.createObjectURL(
                    new Blob([savedPackXlsx(pack)], {
                      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    }),
                  );
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = 'hotel-package-' + pack.id + '.xlsx';
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(url), 30000);
                } catch (error) {
                  setError(
                    error instanceof Error
                      ? error.message
                      : 'خروجی اکسل آماده نشد.',
                  );
                } finally {
                  setExporting(false);
                }
              })();
            }}
          >
            {exporting ? 'در حال آماده‌سازی…' : 'خروجی اکسل بسته'}
          </button>
        )}
        <h2 id="existing-packs-title">
          {archived ? 'بایگانی بسته‌ها' : 'پکیج‌های موجود · شهر، تاریخ و هتل'}
        </h2>
        <button
          type="button"
          aria-pressed={archived}
          disabled={busy || dirty || combinedBusy || Boolean(combined)}
          onClick={() =>
            navigate(() => {
              setArchived(!archived);
              setPackId('');
              setCityId('');
              setFrom('');
              setTo('');
              setPage(1);
            })
          }
        >
          {archived ? 'پکیج‌های موجود' : 'بایگانی بسته‌ها'}
        </button>
        <button
          type="button"
          disabled={busy || dirty || loading || Boolean(combined)}
          onClick={() => {
            setError('');
            setReload((value) => value + 1);
          }}
        >
          تازه‌سازی پکیج‌ها
        </button>
      </div>
      {loading && <p role="status">در حال دریافت فهرست کامل پکیج‌ها…</p>}
      {archived && <p>بازه‌های با تاریخ ورود گذشته فقط قابل مشاهده‌اند.</p>}
      {archived && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${fieldId}-from`}>از تاریخ</label>
            <DatePicker
              id={`${fieldId}-from`}
              value={from}
              disabled={busy || dirty || Boolean(combined)}
              onChange={(value) => {
                setFrom(value);
                if (value && to && to < value) setTo('');
                setPackId('');
                setPage(1);
              }}
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-to`}>تا تاریخ</label>
            <DatePicker
              id={`${fieldId}-to`}
              value={to}
              minimumDate={from}
              disabled={busy || dirty || Boolean(combined)}
              onChange={(value) => {
                setTo(value);
                setPackId('');
                setPage(1);
              }}
            />
          </div>
        </div>
      )}
      {!loading && !visiblePacks.length && !error && (
        <p>
          {archived
            ? 'بایگانی بسته‌ها خالی است.'
            : 'پکیجی در این بازه وجود ندارد.'}
        </p>
      )}
      {!loading && !packs.length && !error && (
        <p>در این شعبه هنوز پکیج‌ای ثبت نشده است.</p>
      )}
      <div className="grid gap-2">
        <label htmlFor={`${fieldId}-city`} className="text-sm font-semibold">
          شهر
        </label>
        <SearchCombobox
          id={`${fieldId}-city`}
          label="شهر پکیج‌های موجود"
          value={cityId}
          options={packCities(directory)}
          disabled={busy || loading || Boolean(combined)}
          onValueChange={(id) =>
            navigate(() => {
              setCityId(id);
              setPage(1);
              setPackId('');
            })
          }
        />
      </div>
      <div className="grid gap-2">
        <label htmlFor={`${fieldId}-pack`} className="text-sm font-semibold">
          پکیج
        </label>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <SearchCombobox
              id={`${fieldId}-pack`}
              label="تاریخ پکیج‌های شهر"
              value={packId}
              options={packsForCity(directory, cityId)}
              disabled={
                busy || loading || !visiblePacks.length || Boolean(combined)
              }
              onValueChange={(id) => {
                const pack = directory.find((item) => item.id === id);
                if (pack) selectPack(pack);
                else navigate(() => setPackId(''));
              }}
            />
          </div>
          <button
            type="button"
            aria-label="حذف پکیج"
            title="حذف پکیج"
            className="shrink-0 rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-40"
            disabled={
              locked ||
              !canWrite ||
              busy ||
              dirty ||
              detailLoading ||
              combinedBusy ||
              (!opened && !combined)
            }
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {!loading && visiblePacks.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              {visiblePacks.length.toLocaleString('fa-IR')} پکیج ·{' '}
              {packs.length.toLocaleString('fa-IR')} پکیج در شعبه
            </span>
            {cityId && (
              <button
                type="button"
                disabled={busy || dirty || Boolean(combined)}
                onClick={() =>
                  navigate(() => {
                    setCityId('');
                    setPackId('');
                    setPage(1);
                  })
                }
              >
                همه شهرها
              </button>
            )}
          </div>
          <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {visiblePacks
              .slice((currentPage - 1) * pageSize, currentPage * pageSize)
              .map((pack) => {
                const nights =
                  pack.flexibleNights ??
                  Math.round(
                    (Date.parse(pack.checkOut) - Date.parse(pack.checkIn)) /
                      86400000,
                  );
                return (
                  <li key={pack.id}>
                    <button
                      className="grid w-full gap-2 rounded-xl border bg-background p-3 text-start hover:bg-muted aria-pressed:border-primary aria-pressed:bg-muted"
                      type="button"
                      disabled={busy || detailLoading || Boolean(combined)}
                      aria-pressed={packId === pack.id}
                      onClick={() => selectPack(pack)}
                    >
                      <span className="font-semibold">
                        {pack.cityName}
                        {isCombinedPack(pack) && (
                          <span className="ms-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                            ترکیبی
                          </span>
                        )}
                        {pack.flexibleNights && (
                          <span className="ms-2 text-xs text-primary">
                            تاریخ دلخواه در بازه
                          </span>
                        )}
                        {pack.tourLabel && ` · ${pack.tourLabel}`}
                      </span>
                      <span className="flex flex-wrap items-center gap-2 text-sm">
                        <bdi dir="ltr">{pack.checkIn}</bdi>
                        <span>تا</span>
                        <bdi dir="ltr">{pack.checkOut}</bdi>
                      </span>
                      <span className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                        {nights > 0 && (
                          <span>{nights.toLocaleString('fa-IR')} شب</span>
                        )}
                        <bdi>{pack.currency}</bdi>
                        {pack.hotelCount !== undefined && (
                          <span>
                            {pack.hotelCount.toLocaleString('fa-IR')} هتل
                          </span>
                        )}
                        <span>نسخه {pack.version.toLocaleString('fa-IR')}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
          </ul>
          {lastPage > 1 && (
            <div className="flex items-center gap-3 text-sm">
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setPage(currentPage - 1)}
              >
                صفحهٔ قبل
              </button>
              <span>
                {currentPage.toLocaleString('fa-IR')} /{' '}
                {lastPage.toLocaleString('fa-IR')}
              </span>
              <button
                type="button"
                disabled={currentPage === lastPage}
                onClick={() => setPage(currentPage + 1)}
              >
                صفحهٔ بعد
              </button>
            </div>
          )}
        </div>
      )}
      {confirmDelete && (opened || combined) && (
        <Dialog
          open={confirmDelete}
          onOpenChange={(open) => {
            if (!busy && !combinedBusy) setConfirmDelete(open);
          }}
        >
          <DialogContent
            role="alertdialog"
            aria-describedby={undefined}
            showCloseButton={!busy && !combinedBusy}
          >
            <DialogTitle>این پکیج حذف شود؟</DialogTitle>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={busy || combinedBusy}
                onClick={() => void removePack()}
              >
                حذف پکیج
              </button>
              <button
                type="button"
                disabled={busy || combinedBusy}
                onClick={() => setConfirmDelete(false)}
              >
                انصراف
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {combined && (
        <CombinedHotelRateEditor
          key={combined.id}
          existingBranchId={branchId}
          existingPackId={combined.id}
          readOnly={locked}
          onCloseExisting={() => navigate(() => setPackId(''))}
          onBusyChange={handleCombinedBusy}
          onEditingChange={onCombinedEditingChange}
          onSavedVersion={(version) =>
            setPacks((items) =>
              items.map((item) =>
                item.id === combined.id ? { ...item, version } : item,
              ),
            )
          }
        />
      )}
      {detailLoading && <p role="status">در حال دریافت هتل‌های پکیج…</p>}
      {opened && (
        <>
          <div className={styles.savedPackHeading}>
            <div className="space-y-1">
              <h3 className="font-bold">
                <bdi>{opened.cityName}</bdi>
              </h3>
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <bdi dir="ltr">{opened.checkIn}</bdi> تا{' '}
                <bdi dir="ltr">{opened.checkOut}</bdi>{' '}
                {opened.flexibleNights
                  ? 'تاریخ دلخواه در بازه · ' + opened.flexibleNights + ' شب'
                  : '(روز خروج)'}
                <span className="rounded-md border bg-surface px-2 py-0.5">
                  نسخهٔ {opened.version.toLocaleString('fa-IR')}
                </span>
              </p>
            </div>
            <label className="grid w-full gap-1 text-sm sm:w-72">
              جست‌وجو در هتل‌های این پکیج
              <input
                className="w-full rounded-lg border bg-surface p-2"
                aria-label="جست‌وجوی هتل‌های پکیج موجود"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          </div>
          <SavedPackHotelPrices
            pack={opened}
            search={search}
            disabled={locked || !canWrite || busy || !!opened.sharedPeriod}
            {...(!locked && onEdit
              ? { onEdit: (id: string) => navigate(() => onEdit(id)) }
              : {})}
            onChange={(updated) => {
              setDetail(updated);
              setDirty(true);
              onLockChange(true);
              setMessage('');
            }}
          />
          <div className={styles.toolbar}>
            <button
              className={styles.primary}
              type="button"
              disabled={
                locked || !canWrite || busy || !dirty || !!opened.sharedPeriod
              }
              onClick={() => void save()}
            >
              {busy ? 'در حال ثبت…' : 'ثبت تغییرات قیمت · نسخهٔ جدید'}
            </button>
            <button
              type="button"
              disabled={busy || !dirty}
              onClick={() => {
                setDetail(original.current);
                setDirty(false);
                onLockChange(false);
                setError('');
                setMessage('تغییرات ذخیره‌نشده کنار گذاشته شد.');
              }}
            >
              کنارگذاشتن تغییرات ذخیره‌نشده
            </button>
          </div>
        </>
      )}
      {!canWrite && <p>فقط مشاهده؛ مجوز ویرایش نرخ ندارید.</p>}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
