'use client';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { showActionFailure, showActionResult } from '@/components/ui/toast';
import { downloadLocalFile } from '@/components/ui/file-feedback';
import { hotelRateDay } from './hotel-rate-day';
import { FileSpreadsheet, Paperclip } from 'lucide-react';
import styles from './rates.module.css';
import { useState } from 'react';
import { createHotelRateTemplate } from './hotel-rate-template';
import {
  isPackageHotelMatrix,
  parsePackageHotelMatrix,
} from './package-hotel-excel';
import {
  occupancyImportRows,
  readOccupancyXlsx,
  type ImportedOccupancy,
} from './occupancy-import';
import { OccupancyImportPreview } from './occupancy-import-preview';
import { registerOccupancyBatch } from './occupancy-bulk-register';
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
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{
    rows: ImportedOccupancy[];
    issues: string[];
    excluded: number;
    ignoredRoomCount: number;
    hotelMatrix: boolean;
    skippedPast: boolean;
    closedPeriods: { checkIn: string; checkOut: string }[];
    matrixSheet?: string[][];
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
    try {
      const sheet = await readOccupancyXlsx(file, true);
      const hotelMatrix = isPackageHotelMatrix(sheet[0] ?? []);
      const parsed = hotelMatrix
        ? parsePackageHotelMatrix(sheet)
        : { ...occupancyImportRows(sheet), closedPeriods: [] };
      const today = hotelRateDay();
      const eligibleRows = parsed.rows.filter((row) => row.startsOn >= today);
      const review = reviewOccupancyBatch(eligibleRows);
      const closedPeriods = parsed.closedPeriods.filter(
        (p) => p.checkIn >= today,
      );
      const skippedPast =
        eligibleRows.length < parsed.rows.length ||
        closedPeriods.length < parsed.closedPeriods.length;
      const issues = [...parsed.issues, ...review.issues];
      setPreview({
        skippedPast,
        closedPeriods,
        rows: review.rows,
        issues,
        excluded: parsed.excluded,
        ignoredRoomCount: review.ignoredRoomCount,
        hotelMatrix,
        ...(hotelMatrix ? { matrixSheet: sheet } : {}),
      });
      // In a package matrix even one invalid cell blocks the whole submission.
      if (hotelMatrix && issues.length) throw Error(issues[0]);
      if (
        skippedPast &&
        !eligibleRows.length &&
        !closedPeriods.length &&
        !parsed.issues.length
      ) {
        const reason =
          'تاریخ ورود بازه‌های قابل ثبت گذشته است. تاریخ‌ها را بررسی کنید.';
        setError(reason);
        setMessage('');
        showActionResult('بررسی فایل نرخ هتل', reason, 'warning');
        return;
      }
      const plan = planOccupancyBatch(review.rows, closedPeriods.length > 0);
      setPlanReady(true);
      setMessage(
        `${plan.hotelNames.size.toLocaleString('fa-IR')} هتل و ${plan.priceCount.toLocaleString('fa-IR')} قیمت آماده ثبت است؛ ${review.overriddenRooms.toLocaleString('fa-IR')} ردیف ROOM در بخش هم‌پوشان با قیمت ترکیب مشخص کنار گذاشته شد. تاریخ و نوع اتاق از فایل ثبت می‌شود. هنوز ثبت نشده است.`,
      );
    } catch (e) {
      showActionResult(
        'بررسی فایل نرخ هتل',
        'فایل آماده ثبت نیست. جزئیات خطا را بررسی کنید.',
        'warning',
      );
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
      (preview.issues.length > 0 && (preview.hotelMatrix || !skipInvalid))
    )
      return;
    lock(true);
    setError('');
    let wrote = false;
    const action = 'ورود گروهی نرخ هتل';
    try {
      const result = await registerOccupancyBatch({
        rows: preview.rows,
        closedPeriods: preview.closedPeriods,
        branchId,
        countryId,
        cityId,
        actorId,
        permissions,
        onProgress: setMessage,
        onWrite: () => {
          wrote = true;
        },
        onSaved,
      });
      if (file) {
        const source = new FormData();
        source.set('branchId', branchId);
        source.set('cityId', cityId);
        source.set('file', file);
        const response = await fetch(
          getPublicApiBaseUrl() +
            '/reservations/hotel-rates/import-source-files',
          { method: 'POST', credentials: 'include', body: source },
        );
        if (!response.ok)
          throw Error(
            'نرخ‌ها ثبت شدند، اما نگهداری فایل اصلی موفق نشد؛ همین فایل را دوباره ثبت کنید.',
          );
        onSaved();
      }
      // A closed matrix cell is an explicit instruction, not a skipped row.
      const skipped =
        preview.issues.length ||
        (!preview.hotelMatrix && preview.excluded) ||
        preview.ignoredRoomCount;
      if (preview.skippedPast) {
        showActionResult(
          action,
          'بازه‌های با تاریخ ورود گذشته کنار گذاشته شدند. نتیجه را بررسی کنید.',
          'warning',
        );
      } else if (skipped) {
        showActionResult(
          action,
          'برخی ردیف‌ها کنار گذاشته شدند. نتیجه را در جدول بررسی کنید.',
          'warning',
        );
      } else if (result.archived) {
        showActionResult(
          action,
          result.created || result.updated
            ? 'نرخ‌ها ثبت و پکیج‌های بازه‌های بسته بایگانی شدند.'
            : 'پکیج‌های بازه‌های بسته بایگانی شدند.',
          'success',
        );
      } else if (!preview.rows.length && preview.closedPeriods.length) {
        showActionResult(
          action,
          'پکیج فعالی برای بایگانی در بازه‌های بسته پیدا نشد.',
          'info',
        );
      } else {
        showActionResult(
          action,
          result.created || result.updated
            ? 'نرخ‌ها ثبت شدند. جزئیات پکیج‌ها را در همین بخش ببینید.'
            : 'همه پکیج‌ها از قبل به‌روز بودند.',
          'success',
        );
      }
      setDone(true);
      onDirtyChange?.(false);
      setMessage(
        `${result.hotels.toLocaleString('fa-IR')} هتل، ${result.prices.toLocaleString('fa-IR')} قیمت بررسی شد: ${result.created} پکیج جدید، ${result.updated} پکیج به‌روزرسانی، ${result.archived} پکیج بایگانی و ${result.unchanged} پکیج بدون تغییر.${result.created || result.updated || result.unchanged ? ' از کارت «پکیج‌های موجود» در صفحهٔ نرخ هتل قابل مشاهده و ویرایش است.' : ''}${preview.issues.length ? ` ${preview.issues.length} ردیف خطادار ثبت نشد.` : ''}`,
      );
    } catch (e) {
      if (wrote)
        showActionResult(
          action,
          'بخشی از اطلاعات ثبت شد. قبل از ادامه، نتیجه را بررسی کنید.',
          'warning',
        );
      else showActionFailure(action, e);
      setError(e instanceof Error ? e.message : 'ثبت ناموفق بود.');
    } finally {
      lock(false);
    }
  }
  return (
    <section className={styles.excelBody} aria-label="ثبت گروهی فایل نرخ هتل">
      <div className={styles.excelActions}>
        <button
          type="button"
          className={styles.templateButton}
          onClick={() =>
            downloadLocalFile('دریافت قالب نرخ هتل', () => {
              const template = createHotelRateTemplate();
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
            })
          }
        >
          <FileSpreadsheet size={19} aria-hidden="true" /> دانلود قالب نرخ هتل
        </button>
        <label className={styles.excelFile}>
          <span>
            <Paperclip size={16} aria-hidden="true" />
            انتخاب فایل
          </span>
          <bdi title={file?.name}>
            {file?.name ?? 'فایل نرخ هتل یا خروجی نورا (.xlsx)'}
          </bdi>
          {file && <FileSpreadsheet size={20} aria-hidden="true" />}
          <input
            aria-label="فایل نرخ هتل یا خروجی نورا"
            type="file"
            accept=".xlsx"
            disabled={disabled || busy}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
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
          className={styles.primary}
          type="button"
          disabled={disabled || busy || !file}
          onClick={() => void read()}
        >
          دیدن پیش‌نمایش اکسل
        </button>
      </div>
      {preview && (
        <>
          {preview.hotelMatrix && (
            <p className="text-amber-800">
              در هر بازهٔ فایل، فقط نرخ‌های همین فایل فعال می‌مانند. هتل‌ها و
              نرخ‌های حذف‌شده یا بسته غیرفعال می‌شوند.{' '}
              {preview.closedPeriods.map((p) => (
                <span className="block" key={p.checkIn + p.checkOut}>
                  بایگانی کامل بازهٔ {p.checkIn} تا {p.checkOut}
                </span>
              ))}
            </p>
          )}
          <p>بازه‌های با تاریخ ورود گذشته در ثبت اکسل نادیده گرفته می‌شوند.</p>
          <OccupancyImportPreview {...preview} />
          <p>
            هتل و نوع اتاقِ موجود نبود، در مقصد انتخاب‌شده ایجاد و متصل می‌شود.
            نام‌های مبهم یا موارد غیرفعال خودکار تغییر نمی‌کنند. ثبت در چند پکیج
            انجام می‌شود؛ در خطا، ثبت‌های موفق باقی می‌مانند.
          </p>
          {!preview.hotelMatrix && preview.issues.length > 0 && (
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
          <button
            type="button"
            className="rounded bg-primary px-5 py-3 text-primary-foreground disabled:opacity-50"
            disabled={
              disabled ||
              busy ||
              done ||
              (!preview.rows.length && !preview.closedPeriods.length) ||
              !planReady ||
              (preview.issues.length > 0 &&
                (preview.hotelMatrix || !skipInvalid))
            }
            onClick={() => void save()}
          >
            {busy
              ? 'در حال ثبت…'
              : done
                ? 'پردازش فایل تمام شد'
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
