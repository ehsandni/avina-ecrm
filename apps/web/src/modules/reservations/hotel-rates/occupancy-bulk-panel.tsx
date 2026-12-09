'use client';
import { useState } from 'react';
import { createReservationXlsx } from '../foundation/reservation-xlsx';
import {
  isPackageHotelMatrix,
  packageHotelHeaders,
  parsePackageHotelMatrix,
} from './package-hotel-excel';
import {
  occupancyImportRows,
  readOccupancyXlsx,
  type ImportedOccupancy,
} from './occupancy-import';
import { OccupancyImportPreview } from './occupancy-import-preview';
import {
  registerOccupancyBatch,
  RoomImportChoiceRequired,
  type RoomImportChoice,
} from './occupancy-bulk-register';
import { planOccupancyBatch, reviewOccupancyBatch } from './occupancy-bulk';

export function OccupancyBulkPanel({
  branchId,
  countryId,
  cityId,
  actorId,
  permissions,
  disabled,
  onBusy,
  onSaved,
  onDirtyChange,
}: {
  branchId: string;
  countryId: string;
  cityId: string;
  actorId: string;
  permissions: readonly string[];
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [roomChoices, setRoomChoices] = useState<RoomImportChoice[]>([]);
  const [roomSelections, setRoomSelections] = useState<Record<string, string>>(
    {},
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{
    rows: ImportedOccupancy[];
    issues: string[];
    excluded: number;
    ignoredRoomCount: number;
    hotelMatrix: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [planReady, setPlanReady] = useState(false);
  function lock(value: boolean) {
    setBusy(value);
    onBusy(value);
  }
  async function read() {
    if (!file || busy || disabled) return;
    lock(true);
    setError('');
    setMessage('در حال خواندن فایل…');
    setPreview(null);
    setDone(false);
    setSkipInvalid(false);
    setPlanReady(false);
    setRoomChoices([]);
    setRoomSelections({});
    try {
      const sheet = await readOccupancyXlsx(file, true);
      const hotelMatrix = isPackageHotelMatrix(sheet[0] ?? []);
      const parsed = hotelMatrix
        ? parsePackageHotelMatrix(sheet)
        : occupancyImportRows(sheet);
      const review = reviewOccupancyBatch(parsed.rows);
      setPreview({
        rows: review.rows,
        issues: [...parsed.issues, ...review.issues],
        excluded: parsed.excluded,
        ignoredRoomCount: review.ignoredRoomCount,
        hotelMatrix,
      });
      const plan = planOccupancyBatch(review.rows);
      setPlanReady(true);
      setMessage(
        `${plan.hotelNames.size.toLocaleString('fa-IR')} هتل و ${plan.priceCount.toLocaleString('fa-IR')} قیمت آماده ثبت است؛ ${review.overriddenRooms.toLocaleString('fa-IR')} ردیف ROOM در بخش هم‌پوشان با قیمت ترکیب مشخص کنار گذاشته شد. تاریخ و نوع اتاق از فایل ثبت می‌شود. هنوز ثبت نشده است.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'خواندن فایل ناموفق بود.');
      setMessage('');
    } finally {
      lock(false);
    }
  }
  async function save() {
    if (
      !preview ||
      !planReady ||
      busy ||
      disabled ||
      done ||
      (preview.issues.length > 0 && !skipInvalid)
    )
      return;
    lock(true);
    setError('');
    try {
      const result = await registerOccupancyBatch({
        rows: preview.rows,
        branchId,
        countryId,
        cityId,
        actorId,
        permissions,
        roomSelections,
        onProgress: setMessage,
        onSaved,
      });
      setRoomChoices([]);
      setDone(true);
      onDirtyChange?.(false);
      setMessage(
        `${result.hotels.toLocaleString('fa-IR')} هتل، ${result.prices.toLocaleString('fa-IR')} قیمت بررسی شد: ${result.created} بسته جدید، ${result.updated} بسته به‌روزرسانی و ${result.unchanged} بسته بدون تغییر. از کارت «بسته‌های موجود» در صفحهٔ نرخ هتل قابل مشاهده و ویرایش است.${preview.issues.length ? ` ${preview.issues.length} ردیف خطادار ثبت نشد.` : ''}`,
      );
    } catch (e) {
      if (e instanceof RoomImportChoiceRequired) {
        setRoomChoices(e.choices);
        setMessage(e.message);
      } else {
        setMessage('');
        setError(e instanceof Error ? e.message : 'ثبت ناموفق بود.');
      }
    } finally {
      lock(false);
    }
  }
  return (
    <section
      className="space-y-4 rounded-xl border p-5"
      aria-label="ثبت گروهی فایل نرخ هتل"
    >
      <h2 className="font-bold">ورودی اکسل — ثبت همه هتل‌ها و نرخ‌ها</h2>
      <button
        type="button"
        className="rounded border px-3 py-2"
        onClick={() => {
          const template = createReservationXlsx([
            [...packageHotelHeaders, '09 dec 5 night', '09 dec 6 night'],
          ]);
          const url = URL.createObjectURL(
            new Blob([template], {
              type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            }),
          );
          const link = document.createElement('a');
          link.href = url;
          link.download = 'package.xlsx';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}
      >
        دانلود قالب نرخ هتل
      </button>
      <label className="block">
        فایل نرخ هتل یا خروجی نورا
        <input
          className="block w-full rounded border p-3"
          type="file"
          accept=".xlsx"
          disabled={disabled || busy}
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setRoomChoices([]);
            setRoomSelections({});
            onDirtyChange?.(Boolean(e.target.files?.[0]));
            setPreview(null);
            setPlanReady(false);
            setDone(false);
            setError('');
            setMessage('');
          }}
        />
      </label>
      <button
        className="rounded bg-primary px-4 py-3 text-primary-foreground disabled:opacity-50"
        type="button"
        disabled={disabled || busy || !file}
        onClick={() => void read()}
      >
        دیدن پیش‌نمایش اکسل
      </button>
      {preview && (
        <>
          <OccupancyImportPreview {...preview} />
          <p>
            هتل و نوع اتاقِ موجود نبود، در مقصد انتخاب‌شده ایجاد و متصل می‌شود.
            نام‌های مبهم یا موارد غیرفعال خودکار تغییر نمی‌کنند. ثبت در چند بسته
            انجام می‌شود؛ در خطا، ثبت‌های موفق باقی می‌مانند.
          </p>
          {preview.issues.length > 0 && (
            <label className="block text-amber-700">
              <input
                type="checkbox"
                checked={skipInvalid}
                disabled={disabled || busy || done}
                onChange={(e) => setSkipInvalid(e.target.checked)}
              />{' '}
              تأیید می‌کنم فقط ردیف‌های سالم ثبت شوند و{' '}
              {preview.issues.length.toLocaleString('fa-IR')} ردیف خطادار کنار
              گذاشته شود.
            </label>
          )}
          {roomChoices.length > 0 && (
            <fieldset className="grid gap-3 rounded-xl border border-amber-300 p-4">
              <legend className="font-semibold">
                تطبیق نوع اتاق با اطلاعات پایه
              </legend>
              {roomChoices.map((choice) => (
                <label key={choice.key} className="grid gap-1">
                  <bdi>
                    {choice.hotel} · {choice.room}
                  </bdi>
                  <select
                    className="rounded border p-2"
                    value={roomSelections[choice.key] ?? ''}
                    disabled={busy || disabled}
                    onChange={(event) => {
                      const id = event.target.value;
                      setRoomSelections((current) => ({
                        ...current,
                        [choice.key]: id,
                      }));
                    }}
                  >
                    <option value="">انتخاب نوع اتاق</option>
                    {choice.options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </fieldset>
          )}
          <button
            type="button"
            className="rounded bg-primary px-5 py-3 text-primary-foreground disabled:opacity-50"
            disabled={
              disabled ||
              busy ||
              done ||
              !preview.rows.length ||
              !planReady ||
              roomChoices.some(
                (choice) =>
                  !choice.options.some(
                    (option) => option.id === roomSelections[choice.key],
                  ),
              ) ||
              (preview.issues.length > 0 && !skipInvalid)
            }
            onClick={() => void save()}
          >
            {busy
              ? 'در حال ثبت…'
              : done
                ? 'ثبت کامل شد'
                : 'ثبت همه هتل‌ها و نرخ‌ها'}
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
