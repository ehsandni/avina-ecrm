'use client';

import { useEffect, useState } from 'react';
import type {
  FloatingTourGroup,
  FloatingTourImportPreview,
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

export function CharterExcelPricing({
  tour,
  session,
  allowImport = true,
  onExcelModeChange,
}: {
  tour: TourDepartureV1;
  session: LoginResponse;
  allowImport?: boolean;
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
    if (!file || !canManage || busy || tour.remainingCapacity < 1) return;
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
    if (!published || busy || !canManage || !Object.keys(edits).length) return;
    setBusy(true);
    setError('');
    try {
      const result = await packagePricingApi.charterExcelEdit(
        tour.id,
        published.version,
        Object.values(edits),
        session,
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
            قالب قیمت فروش تور شناور را برای تاریخ همین نوبت تکمیل کنید. فروش با
            بلیت و ظرفیت همین نوبت چارتر انجام می‌شود.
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
              href={`${apiBase}/sales/pricing/tour-drafts/${encodeURIComponent(tour.id)}/charter-excel/template`}
            >
              دانلود قالب قیمت تور
            </a>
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
                rows={preview.rows}
                sourceId={`${tour.id}:preview:${preview.digest.slice(0, 12)}`}
                disabled={busy}
              />
              <Button
                className="w-fit"
                disabled={busy || !canManage || tour.remainingCapacity < 1}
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
                  disabled={busy || !Object.keys(edits).length}
                  onClick={() => void savePrices()}
                >
                  ثبت
                </Button>
              )}
              <ExcelPackageBanner
                tour={tour.package}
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
