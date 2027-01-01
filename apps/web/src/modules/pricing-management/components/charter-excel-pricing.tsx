'use client';
import { tourHotelCheckIn } from '@nora/contracts';

import { useEffect, useState } from 'react';
import type {
  FloatingTourGroup,
  FloatingTourImportPreview,
  FloatingTourImportOptions,
  FloatingTourSaleRow,
  LoginResponse,
  TourDepartureV1,
} from '@nora/contracts';
import { Button, Card, Input } from '@/components/ui';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { packagePricingApi } from '../api/client';
import { FloatingPriceRows } from './floating-price-rows';
import { ExcelPackageBanner } from './excel-package-banner';

const errorText = (error: unknown) =>
  error instanceof Error
    ? error.message.replace(/^Row (?=\d)/gm, 'ردیف ')
    : 'ورود قیمت فروش ناموفق بود.';

export function CharterExcelPricing(props: {
  tour: TourDepartureV1;
  destinationName?: string | undefined;
  session: LoginResponse;
  allowImport?: boolean;
  convertToRial?: boolean;
  onExcelModeChange?: (active: boolean) => void;
}) {
  return <CharterExcelPricingForm key={props.tour.id} {...props} />;
}
function CharterExcelPricingForm({
  tour,
  destinationName,
  session,
  allowImport = true,
  convertToRial = false,
  onExcelModeChange,
}: {
  tour: TourDepartureV1;
  destinationName?: string | undefined;
  session: LoginResponse;
  allowImport?: boolean;
  convertToRial?: boolean;
  onExcelModeChange?: (active: boolean) => void;
}) {
  const [enabled, setEnabled] = useState(false);
  const [file, setFile] = useState<File>();
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<FloatingTourImportPreview>();
  const [published, setPublished] = useState<{
    version: number;
    rows: FloatingTourSaleRow[];
  }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const tripNights =
    (Date.parse(tour.endsOn) - Date.parse(tourHotelCheckIn(tour))) / 86400000;
  const [options, setOptions] = useState<FloatingTourImportOptions>({
    mode: 'DATED',
    nights: tripNights,
    combined: !!tour.package.details?.isCombined,
    ...(tour.package.details?.isCombined
      ? {
          destinationNights: tour.package.details.destinations?.map(
            (stay) => stay.nights ?? 0,
          ) ?? [0, 0],
        }
      : {}),
  });
  function patch(change: Partial<FloatingTourImportOptions>) {
    const next = { ...options, ...change };
    if (next.combined) {
      next.destinationNights ??= [0, 0];
      next.nights = next.destinationNights.reduce(
        (sum, nights) => sum + nights,
        0,
      );
    } else delete next.destinationNights;
    setOptions(next);
    setEdits({});
    setPreview(undefined);
    setSelections({});
    setError('');
  }
  const validOptions =
    Number.isInteger(options.nights) &&
    options.nights > 0 &&
    options.nights === tripNights &&
    (!options.combined ||
      (!!options.destinationNights &&
        options.destinationNights.length >= 2 &&
        options.destinationNights.every((n) => Number.isInteger(n) && n > 0)));
  const [edits, setEdits] = useState<
    Record<
      string,
      { row: number; group: FloatingTourGroup; index: number; amount: string }
    >
  >({});
  const saved = Boolean(published?.rows.length);
  const excelMode = saved || enabled;
  const canManage = session.user.permissions.includes(
    'package_pricing.period.manage',
  );

  useEffect(() => {
    let active = true;
    void packagePricingApi.charterExcelPrices(tour.id, session).then(
      (value) => {
        if (active) {
          if (value.rows.length) onExcelModeChange?.(true);
          setPublished((current) =>
            current && current.version > value.version ? current : value,
          );
        }
      },
      (error: unknown) => {
        if (active) setError(errorText(error));
      },
    );
    return () => {
      active = false;
    };
  }, [session, tour.id, onExcelModeChange]);

  async function submit(digest?: string) {
    if (
      !file ||
      !canManage ||
      busy ||
      !validOptions ||
      tour.remainingCapacity < 1
    )
      return;
    setBusy(true);
    setError('');
    try {
      const result = await packagePricingApi.charterExcelImport(
        tour.id,
        file,
        selections,
        session,
        digest,
        Object.values(edits),
        options,
      );
      setEdits({});
      if ('digest' in result) setPreview(result);
      else {
        setPublished(result);
        onExcelModeChange?.(true);
        setPreview(undefined);
        setFile(undefined);
      }
    } catch (error) {
      setError(errorText(error));
      setPreview(undefined);
    } finally {
      setBusy(false);
    }
  }

  function priceInput(
    row: number,
    group: FloatingTourGroup,
    index: number,
    amount: string,
  ) {
    const key = `${row}:${group}:${index}`;
    return {
      value: edits[key]?.amount ?? amount,
      disabled: busy,
      onChange: (value: string) =>
        setEdits((current) => ({
          ...current,
          [key]: { row, group, index, amount: value },
        })),
    };
  }

  async function savePrices() {
    if (
      !published ||
      busy ||
      !canManage ||
      (!Object.keys(edits).length && !canConvertPublished)
    )
      return;
    setBusy(true);
    setError('');
    try {
      const result = await packagePricingApi.charterExcelEdit(
        tour.id,
        published.version,
        Object.values(edits),
        session,
        canConvertPublished,
      );
      setPublished(result);
      setEdits({});
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  if (!allowImport && !saved) return null;
  const canConvertPublished =
    convertToRial &&
    !!published?.rows.some((row) =>
      [
        ...Object.values(row.prices).flatMap((items) => items ?? []),
        ...(row.commission ?? []),
      ].some((item) => item.currency !== 'IRR'),
    );
  const matches = preview?.hotelMatches ?? [];
  const apiBase = getPublicApiBaseUrl();
  return (
    <Card className="grid gap-4 p-5">
      <label className="flex items-center gap-2 text-sm font-bold">
        <input
          type="checkbox"
          checked={excelMode}
          disabled={busy || saved}
          onChange={(event) => {
            setEnabled(event.target.checked);
            onExcelModeChange?.(event.target.checked);
          }}
        />
        ورود با اکسل
      </label>
      {excelMode && (
        <>
          <p className="text-sm text-muted-foreground">
            قیمت فروش را در قالب اکسل وارد کنید؛ تاریخ حرکت از بلیت همین نوبت
            خوانده می‌شود. فروش با بلیت و ظرفیت همین نوبت چارتر انجام می‌شود.
          </p>
          <p className="flex flex-wrap gap-2 text-sm">
            <bdi>
              {tour.startsOn} – {tour.endsOn}
            </bdi>
            <span>ظرفیت {tour.remainingCapacity}</span>
            <span>
              رفت <bdi>{tour.outbound.serviceNumber}</bdi>
            </span>
            {tour.returning && (
              <span>
                برگشت <bdi>{tour.returning.serviceNumber}</bdi>
              </span>
            )}
          </p>
          {apiBase && (
            <a
              className="w-fit font-semibold text-primary underline"
              href={`${apiBase}/sales/pricing/tour-drafts/${encodeURIComponent(tour.id)}/charter-excel/template?destinationCount=${options.combined ? (options.destinationNights?.length ?? 2) : 1}`}
            >
              دانلود قالب قیمت تور
            </a>
          )}
          {canManage && allowImport && (
            <div className="grid gap-4 rounded-xl border p-4">
              <label className="grid gap-2">
                تعداد شب اقامت
                <Input
                  aria-label="تعداد شب اقامت"
                  type="number"
                  min={1}
                  max={365}
                  value={options.nights || ''}
                  readOnly={!!options.combined}
                  disabled={busy || !canManage}
                  onChange={(event) =>
                    patch({ nights: Number(event.target.value) })
                  }
                />
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={!!options.combined}
                  disabled={busy || !canManage}
                  onChange={(event) =>
                    patch({ combined: event.target.checked })
                  }
                />
                تور ترکیبی با قیمت مشترک اقامت‌ها
              </label>
              {options.combined && (
                <>
                  <p>
                    نام هتل‌ها را به ترتیب اقامت با / یا Alt+Enter در یک سلول
                    بنویسید و قیمت کل ترکیب را در همان ردیف وارد کنید.
                  </p>
                  <label>
                    تعداد مقصد
                    <NativeSearchSelect
                      aria-label="تعداد مقصد"
                      value={options.destinationNights?.length ?? 2}
                      disabled={busy || !canManage}
                      onChange={(event) =>
                        patch({
                          destinationNights: Array.from(
                            { length: Number(event.target.value) },
                            (_, index) =>
                              options.destinationNights?.[index] ?? 0,
                          ),
                        })
                      }
                    >
                      {Array.from({ length: 9 }, (_, i) => i + 2).map(
                        (count) => (
                          <option key={count} value={count}>
                            {count}
                          </option>
                        ),
                      )}
                    </NativeSearchSelect>
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(options.destinationNights ?? [0, 0]).map(
                      (nights, index) => (
                        <label key={index}>
                          تعداد شب مقصد {index + 1}
                          <Input
                            aria-label={`تعداد شب مقصد ${index + 1}`}
                            type="number"
                            min={1}
                            max={365}
                            value={nights || ''}
                            disabled={busy || !canManage}
                            onChange={(event) =>
                              patch({
                                destinationNights: (
                                  options.destinationNights ?? [0, 0]
                                ).map((old, i) =>
                                  i === index
                                    ? Number(event.target.value)
                                    : old,
                                ),
                              })
                            }
                          />
                        </label>
                      ),
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    شهر هر مقصد از هتل داخل اکسل خوانده می‌شود؛ ترتیب ردیف‌ها
                    باید با ترتیب مقصدها برابر باشد.
                  </p>
                </>
              )}
              <p className="text-sm text-muted-foreground">
                جمع شب‌های اقامت باید با فاصله رفت و برگشت بلیت برابر باشد:{' '}
                {tripNights} شب.
              </p>
              {!validOptions && (
                <p role="alert" className="text-sm text-destructive">
                  تعداد شب‌های اقامت را مطابق بلیت تکمیل کنید.
                </p>
              )}
            </div>
          )}
          {canManage && allowImport && (
            <label className="grid gap-2 text-sm font-semibold">
              فایل قیمت فروش
              <Input
                type="file"
                accept=".xlsx"
                disabled={busy || tour.remainingCapacity < 1}
                onChange={(event) => {
                  setFile(event.target.files?.[0]);
                  setPreview(undefined);
                  setSelections({});
                  setEdits({});
                  setError('');
                }}
              />
            </label>
          )}
          {error && (
            <p
              className="whitespace-pre-line text-sm text-destructive"
              role="alert"
            >
              {error}
            </p>
          )}
          {matches.map((match) => (
            <label key={match.key} className="grid gap-2 text-sm">
              <span>
                ردیف {match.row} · {match.name}
              </span>
              <NativeSearchSelect
                disabled={busy || !match.candidates.length}
                value={selections[match.key] ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  setSelections((current) => ({
                    ...current,
                    [match.key]: value,
                  }));
                }}
              >
                <option value="">انتخاب هتل</option>
                {match.candidates.map((hotel) => (
                  <option key={hotel.id} value={hotel.id}>
                    {hotel.name}
                  </option>
                ))}
              </NativeSearchSelect>
            </label>
          ))}
          {canManage && allowImport && (
            <Button
              className="w-fit"
              variant="outline"
              disabled={
                !file ||
                busy ||
                tour.remainingCapacity < 1 ||
                matches.some((match) => !selections[match.key])
              }
              onClick={() => void submit()}
            >
              پیش‌نمایش قیمت فروش
            </Button>
          )}
          {preview?.digest && (
            <>
              {!!preview.warnings?.length && (
                <ul className="list-disc space-y-1 ps-5 text-sm">
                  {preview.warnings.map((warning) => (
                    <li key={warning}>{warning.replace(/^Row /, 'ردیف ')}</li>
                  ))}
                </ul>
              )}
              <FloatingPriceRows
                rows={preview.rows}
                showSource
                exactMoney
                {...(canManage ? { priceInput } : {})}
              />
              <ExcelPackageBanner
                tour={tour.package}
                departure={tour}
                destinationName={destinationName}
                rows={preview.rows}
                sourceId={`${tour.id}:preview:${preview.digest.slice(0, 12)}`}
                disabled={busy}
              />
              <Button
                className="w-fit"
                disabled={
                  busy ||
                  !canManage ||
                  !validOptions ||
                  tour.remainingCapacity < 1
                }
                onClick={() => void submit(preview.digest)}
              >
                ثبت
              </Button>
            </>
          )}
          {!!published?.rows.length && (
            <>
              <h3 className="font-bold" role="status">
                قیمت فروش چارتر ثبت شد · نسخه {published.version}
              </h3>
              <FloatingPriceRows
                rows={published.rows}
                showSource
                exactMoney
                {...(canManage && !preview?.digest ? { priceInput } : {})}
              />
              {canManage && !preview?.digest && (
                <Button
                  type="button"
                  className="w-fit"
                  disabled={
                    busy || (!Object.keys(edits).length && !canConvertPublished)
                  }
                  onClick={() => void savePrices()}
                >
                  ثبت
                </Button>
              )}
              <ExcelPackageBanner
                tour={tour.package}
                departure={tour}
                destinationName={destinationName}
                rows={published.rows}
                sourceId={`${tour.id}:charter:${published.version}`}
                disabled={busy}
              />
            </>
          )}
        </>
      )}
    </Card>
  );
}
