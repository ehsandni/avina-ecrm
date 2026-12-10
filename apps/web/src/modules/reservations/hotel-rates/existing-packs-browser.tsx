'use client';
import { Trash2 } from 'lucide-react';
import { currencySymbol } from '@/lib/currency-symbol';

import { useEffect, useId, useRef, useState } from 'react';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { rateRequest } from './controls';
import { OccupancyRateEditor } from './occupancy-import-panel';
import type { PackDetail, PackSummary } from './packs-workspace';
import {
  loadPackDirectory,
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
    <div className="space-y-4" aria-label="هتل‌های بستهٔ ذخیره‌شده">
      <p>
        {visible.length.toLocaleString('fa-IR')} هتل از{' '}
        {pack.rows.length.toLocaleString('fa-IR')} هتل · جست‌وجو اطلاعات سایر
        هتل‌ها را حذف نمی‌کند.
      </p>
      {!visible.length && <p>هتلی مطابق جست‌وجو پیدا نشد.</p>}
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
        return (
          <article
            key={row.hotelId}
            className="space-y-3 rounded-xl border p-4"
          >
            <h3 className="font-bold">{row.hotelName}</h3>
            <p>
              {row.brokerName ? `کارگزار: ${row.brokerName} · ` : ''}ارز:{' '}
              {row.currency}
            </p>
            {exact && !manual && !total && (
              <p>
                قیمت واقعی ترکیبی، کل اتاق در هر شب است؛ پایه و ضرایب قدیمی روی
                آن اعمال نمی‌شوند.
              </p>
            )}
            {!exact && (
              <p>
                جدول و ضرایب دستی قدیمی کنار گذاشته شده‌اند؛ برای تعیین قیمت
                معتبر، این بسته را در پنل جدید هتل باز کنید.
              </p>
            )}
            {(total || manual || !exact) && onEdit && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onEdit(pack.id)}
              >
                {total ? 'ویرایش قیمت توتال' : 'باز کردن پنل ضرایب و قیمت پایه'}
              </button>
            )}
            {exact && !manual && !total && (
              <label className="flex items-center gap-3">
                {onlyExact
                  ? 'پایهٔ سازگاری نرخ قدیمی (نه قیمت ترکیب)'
                  : 'قیمت پایهٔ هر نفر / هر شب'}
                <input
                  aria-label={`قیمت پایهٔ ${row.hotelName}`}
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
                <div key={room.roomTypeId}>
                  <h4>{room.roomTypeName}</h4>
                  {room.occupancyRates!.some(
                    (rate) => rate.amountBasis === 'PERSON_STAY',
                  ) ? (
                    <dl
                      className="flex flex-wrap gap-4"
                      aria-label="قیمت توتال"
                    >
                      {room.occupancyRates!.map((rate) => (
                        <div key={rate.composition}>
                          <dt>{rate.composition}</dt>
                          <dd>
                            {rate.amount} {currencySymbol(rate.currencyCode)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : room.occupancyRates!.some(
                      (rate) => rate.manualPricing,
                    ) ? (
                    <div className="overflow-x-auto">
                      <table aria-label="قیمت‌های دستی ذخیره‌شده">
                        <thead>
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
                            <tr key={index}>
                              <td>{rate.composition}</td>
                              <td>{rate.manualPricing?.baseAmount ?? '—'}</td>
                              <td>
                                {rate.amountBasis === 'PERSON_NIGHT'
                                  ? 'هر نفر / هر شب'
                                  : 'کل اتاق / هر شب'}
                              </td>
                              <td>{rate.manualPricing?.coefficient ?? '—'}</td>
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
          </article>
        );
      })}
    </div>
  );
}

export function ExistingPacksBrowser({
  branchId,
  initialCityId = '',
  revision,
  canWrite,
  onSaved,
  onLockChange,
  onEdit,
}: {
  branchId: string;
  initialCityId?: string;
  revision: number;
  canWrite: boolean;
  onSaved: () => void;
  onLockChange: (locked: boolean) => void;
  onEdit?: (id: string) => void;
}) {
  const fieldId = useId();
  const [packs, setPacks] = useState<PackSummary[]>([]);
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
  const saver = useRef(new PackPriceSave());
  const original = useRef<PackDetail | null>(null);
  const saveInFlight = useRef(false);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setLoading(true);
      try {
        const result = branchId
          ? await loadPackDirectory(branchId, rateRequest)
          : [];
        if (active) {
          setPacks(result);
          setError('');
        }
      } catch (e) {
        if (active) {
          setPacks([]);
          setError(e instanceof Error ? e.message : 'بسته‌ها دریافت نشدند.');
        }
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [branchId, revision, reload]);

  useEffect(() => {
    let active = true;
    if (!packId)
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
          throw new Error('بسته با شهر یا شعبهٔ انتخاب‌شده مطابقت ندارد.');
        if (active) {
          setDetail(item);
          original.current = item;
          setError('');
        }
      } catch (e) {
        if (active) {
          setDetail(null);
          setError(e instanceof Error ? e.message : 'بسته باز نشد.');
        }
      } finally {
        if (active) setDetailLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [packId, branchId, cityId, reload]);

  function selectPack(pack: PackSummary) {
    if (packId === pack.id) return;
    navigate(() => {
      setCityId(pack.cityId);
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
    if (!detail || !canWrite || dirty || saveInFlight.current) return;
    saveInFlight.current = true;
    setBusy(true);
    onLockChange(true);
    setError('');
    try {
      await rateRequest(`/packs/${encodeURIComponent(detail.id)}/archive`, {
        method: 'POST',
        body: JSON.stringify({ expectedVersion: detail.version }),
      });
      setPacks((items) => items.filter((item) => item.id !== detail.id));
      setPackId('');
      setDetail(null);
      original.current = null;
      setConfirmDelete(false);
      setMessage('بسته حذف شد.');
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حذف بسته انجام نشد.');
    } finally {
      saveInFlight.current = false;
      setBusy(false);
      onLockChange(false);
    }
  }

  async function save() {
    if (!detail || !canWrite || !dirty || saveInFlight.current) return;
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
  const visiblePacks = packs.filter(
    (pack) => !cityId || pack.cityId === cityId,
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
        <h2 id="existing-packs-title">بسته‌های موجود · شهر، تاریخ و هتل</h2>
        <button
          type="button"
          disabled={busy || dirty || loading}
          onClick={() => {
            setError('');
            setReload((value) => value + 1);
          }}
        >
          تازه‌سازی بسته‌ها
        </button>
      </div>
      {loading && <p role="status">در حال دریافت فهرست کامل بسته‌ها…</p>}
      {!loading && !packs.length && !error && (
        <p>در این شعبه هنوز بسته‌ای ثبت نشده است.</p>
      )}
      <div className="grid gap-2">
        <label htmlFor={`${fieldId}-city`} className="text-sm font-semibold">
          شهر
        </label>
        <SearchCombobox
          id={`${fieldId}-city`}
          label="شهر بسته‌های موجود"
          value={cityId}
          options={packCities(packs)}
          disabled={busy || loading}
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
          بسته
        </label>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <SearchCombobox
              id={`${fieldId}-pack`}
              label="تاریخ بسته‌های شهر"
              value={packId}
              options={packsForCity(packs, cityId)}
              disabled={busy || loading || !visiblePacks.length}
              onValueChange={(id) => {
                const pack = packs.find((item) => item.id === id);
                if (pack) selectPack(pack);
                else navigate(() => setPackId(''));
              }}
            />
          </div>
          <button
            type="button"
            aria-label="حذف بسته"
            title="حذف بسته"
            className="shrink-0 rounded-lg p-2 text-red-600 hover:bg-red-50 disabled:opacity-40"
            disabled={!canWrite || busy || dirty || detailLoading || !opened}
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
              {visiblePacks.length.toLocaleString('fa-IR')} بسته ·{' '}
              {packs.length.toLocaleString('fa-IR')} بسته در شعبه
            </span>
            {cityId && (
              <button
                type="button"
                disabled={busy || dirty}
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
                const nights = Math.round(
                  (Date.parse(pack.checkOut) - Date.parse(pack.checkIn)) /
                    86400000,
                );
                return (
                  <li key={pack.id}>
                    <button
                      className="grid w-full gap-2 rounded-xl border bg-background p-3 text-start hover:bg-muted aria-pressed:border-primary aria-pressed:bg-muted"
                      type="button"
                      disabled={busy || detailLoading}
                      aria-pressed={packId === pack.id}
                      onClick={() => selectPack(pack)}
                    >
                      <span className="font-semibold">
                        {pack.cityName}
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
                        <span>
                          {pack.hotelCount.toLocaleString('fa-IR')} هتل
                        </span>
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
      {confirmDelete && opened && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg border p-3"
        >
          <p>این بسته حذف شود؟</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void removePack()}
          >
            حذف بسته
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmDelete(false)}
          >
            انصراف
          </button>
        </div>
      )}
      {detailLoading && <p role="status">در حال دریافت هتل‌های بسته…</p>}
      {opened && (
        <>
          <p>
            {opened.cityName} · {opened.checkIn} تا {opened.checkOut} (روز خروج)
            · نسخهٔ {opened.version.toLocaleString('fa-IR')}
          </p>
          <label>
            جست‌وجو در هتل‌های این بسته
            <input
              className="mx-2 rounded border p-2"
              aria-label="جست‌وجوی هتل‌های بستهٔ موجود"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <SavedPackHotelPrices
            pack={opened}
            search={search}
            disabled={!canWrite || busy || !!opened.sharedPeriod}
            {...(onEdit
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
              disabled={!canWrite || busy || !dirty || !!opened.sharedPeriod}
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
