'use client';

import { useState } from 'react';
import {
  packageTourSelectionBatch,
  type LoginResponse,
  type TourDepartureV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/form-controls';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { packagePricingApi } from '../api/client';
import {
  adjustHotelPackageDraft,
  charterSalePriceEdits,
  departuresInPriceRange,
  type DeparturePriceAdjustment,
} from './tour-bulk-price-model';

type PlannedDeparture = {
  tour: TourDepartureV1;
  save: (() => Promise<unknown>) | undefined;
  charter?: boolean;
};

const label = (tour: TourDepartureV1) => tour.startsOn + ' تا ' + tour.endsOn;

async function planDeparture(
  tour: TourDepartureV1,
  adjustment: DeparturePriceAdjustment,
  session: LoginResponse,
): Promise<PlannedDeparture> {
  const charter =
    !tour.package.details?.isFloating &&
    tour.outbound.supplyType === 'COMPANY' &&
    (!tour.returnOfferId || tour.returning?.supplyType === 'COMPANY');
  if (charter) {
    const current = await packagePricingApi.charterExcelPrices(
      tour.id,
      session,
    );
    if (current.rows.length) {
      const edits = charterSalePriceEdits(current.rows, adjustment);
      return {
        tour,
        charter: true,
        save: edits.length
          ? () =>
              packagePricingApi.charterExcelEdit(
                tour.id,
                current.version,
                edits,
                session,
              )
          : undefined,
      };
    }
  }

  const grid = await packagePricingApi.tourCosts(tour.id, session);
  let candidate: Parameters<typeof adjustHotelPackageDraft> | undefined;
  for (const anchor of grid.purchaseBatches) {
    const batch = packageTourSelectionBatch(grid, anchor.id);
    if (!batch || (!batch.rows.length && !batch.registeredHotelRates)) continue;
    const [draft, publications] = await Promise.all([
      packagePricingApi.tourDraft(tour.id, batch.id, session),
      packagePricingApi.tourPublications(tour.id, batch.id, session),
    ]);
    const args: Parameters<typeof adjustHotelPackageDraft> = [
      grid,
      batch,
      draft,
      publications[0],
      adjustment,
    ];
    if (draft || publications.length) {
      candidate = args;
      break;
    }
    candidate ??= args;
  }
  const input = candidate ? adjustHotelPackageDraft(...candidate) : null;
  return {
    tour,
    save: input
      ? () => packagePricingApi.saveTourDraft(input, session)
      : undefined,
  };
}

export function TourBulkPriceRange({
  departures,
  session,
  currencies,
  onApplied,
}: {
  departures: readonly TourDepartureV1[];
  session: LoginResponse;
  currencies: readonly { code?: string; name: string }[];
  onApplied: (changed: readonly string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [direction, setDirection] =
    useState<DeparturePriceAdjustment['direction']>('increase');
  const [mode, setMode] = useState<DeparturePriceAdjustment['mode']>('PERCENT');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('IRR');
  const [plan, setPlan] = useState<readonly PlannedDeparture[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<readonly string[] | null>(null);
  const matched = departuresInPriceRange(departures, from, to);
  const saveable = plan?.filter((item) => item.save) ?? [];
  const validAmount =
    /^\d{1,20}(?:\.\d{1,2})?$/.test(amount) &&
    Number(amount) > 0 &&
    (mode !== 'PERCENT' || Number(amount) <= 100) &&
    (mode !== 'AMOUNT' || currency !== 'IRR' || !amount.includes('.'));

  function resetPreview() {
    setPlan(null);
    setError('');
    setResult(null);
  }

  async function prepare() {
    if (busy || !matched.length || !validAmount) return;
    resetPreview();
    setBusy(true);
    const prepared: PlannedDeparture[] = [];
    let current: TourDepartureV1 | undefined;
    try {
      for (const tour of matched) {
        current = tour;
        prepared.push(
          await planDeparture(
            tour,
            { direction, mode, amount, currency },
            session,
          ),
        );
      }
      setPlan(prepared);
    } catch (reason) {
      setError(
        (current ? label(current) + ' · ' : '') +
          (reason instanceof Error
            ? reason.message
            : 'آماده‌سازی قیمت نوبت ناموفق بود.'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (busy || !saveable.length) return;
    setBusy(true);
    setPlan(null);
    setError('');
    const changed: string[] = [];
    let current: TourDepartureV1 | undefined;
    try {
      for (const item of saveable) {
        current = item.tour;
        await item.save!();
        changed.push(item.tour.id);
      }
    } catch (reason) {
      setError(
        'ثبت در نوبت ' +
          (current ? label(current) : '') +
          ' متوقف شد. وضعیت همان نوبت را پیش از تلاش دوباره بررسی کنید. ' +
          (reason instanceof Error ? reason.message : ''),
      );
    } finally {
      setResult(changed);
      setBusy(false);
      if (changed.length) onApplied(changed);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        انتخاب بازه‌ای
      </Button>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) {
            setOpen(value);
            if (!value) resetPreview();
          }
        }}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[90dvh] max-w-2xl overflow-y-auto"
        >
          <DialogTitle>تعدیل گروهی قیمت فروش نوبت‌ها</DialogTitle>
          <DialogDescription>
            تاریخ حرکت نوبت‌ها ملاک است و هر دو روز ابتدا و انتهای بازه محاسبه
            می‌شوند. پیش‌نویس‌های عادی برای انتشار آماده می‌شوند و قیمت اکسل
            چارتر در همان بخش ثبت می‌شود.
          </DialogDescription>
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-2 text-sm">
              از تاریخ حرکت
              <DatePicker
                withinDialog
                aria-label="از تاریخ حرکت"
                value={from}
                disabled={busy}
                onChange={(value) => {
                  setFrom(value);
                  resetPreview();
                }}
              />
            </label>
            <label className="grid gap-2 text-sm">
              تا تاریخ حرکت
              <DatePicker
                withinDialog
                aria-label="تا تاریخ حرکت"
                value={to}
                {...(from ? { minimumDate: from } : {})}
                disabled={busy}
                onChange={(value) => {
                  setTo(value);
                  resetPreview();
                }}
              />
            </label>
            <label className="grid gap-2 text-sm">
              جهت تعدیل
              <NativeSearchSelect
                value={direction}
                onChange={(event) => {
                  setDirection(
                    event.target.value === 'decrease' ? 'decrease' : 'increase',
                  );
                  resetPreview();
                }}
              >
                <option value="increase">افزایش</option>
                <option value="decrease">کاهش</option>
              </NativeSearchSelect>
            </label>
            <label className="grid gap-2 text-sm">
              نوع تعدیل
              <NativeSearchSelect
                value={mode}
                onChange={(event) => {
                  setMode(
                    event.target.value === 'AMOUNT' ? 'AMOUNT' : 'PERCENT',
                  );
                  resetPreview();
                }}
              >
                <option value="PERCENT">درصدی</option>
                <option value="AMOUNT">مبلغ ثابت</option>
              </NativeSearchSelect>
            </label>
            <label className="grid gap-2 text-sm">
              مقدار تعدیل
              <Input
                value={amount}
                inputMode="decimal"
                onChange={(event) => {
                  setAmount(
                    event.target.value
                      .trim()
                      .replace(/[۰-۹٠-٩]/g, (digit) =>
                        String(digit.charCodeAt(0) % 16),
                      )
                      .replace('٫', '.'),
                  );
                  resetPreview();
                }}
              />
            </label>
            {mode === 'AMOUNT' && (
              <label className="grid gap-2 text-sm">
                ارز مبلغ ثابت
                <NativeSearchSelect
                  value={currency}
                  onChange={(event) => {
                    setCurrency(event.target.value);
                    resetPreview();
                  }}
                >
                  <option value="IRR">ریال</option>
                  {currencies
                    .filter((item) => item.code && item.code !== 'IRR')
                    .map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.name} ({item.code})
                      </option>
                    ))}
                </NativeSearchSelect>
              </label>
            )}
          </fieldset>
          {from && to && (
            <p className="text-sm" role="status">
              {matched.length} نوبت در بازه
            </p>
          )}
          {matched.length > 0 && (
            <ul className="max-h-44 overflow-y-auto text-sm">
              {matched.map((tour) => {
                const item = plan?.find((entry) => entry.tour.id === tour.id);
                return (
                  <li key={tour.id}>
                    {label(tour)}
                    {result?.includes(tour.id) && ' · ذخیره شد'}
                    {item &&
                      (item.save
                        ? item.charter
                          ? ' · قیمت اکسل چارتر'
                          : ' · پیش‌نویس قیمت'
                        : ' · قیمت قابل تعدیل ندارد')}
                  </li>
                );
              })}
            </ul>
          )}
          {result && (
            <p role="status">{result.length} نوبت با موفقیت ذخیره شد.</p>
          )}
          {error && (
            <p role="alert" className="text-error">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy || !matched.length || !validAmount || !!result}
              onClick={() => void prepare()}
            >
              پیش‌نمایش تغییر گروهی
            </Button>
            <Button
              type="button"
              disabled={busy || !saveable.length}
              onClick={() => void apply()}
            >
              اعمال تغییر روی {saveable.length} نوبت
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
