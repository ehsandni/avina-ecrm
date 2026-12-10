'use client';

import { useState } from 'react';
import {
  packageTourSelectionBatch,
  type CombinedHotelPackageV1,
  type LoginResponse,
  type PackageTourCostGridV1,
  type TourDepartureV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { browserRandomUuid } from '@/lib/browser-random-uuid';
import { packagePricingApi } from '../api/client';
import {
  canCopyCombinedHotels,
  copyCombinedHotelFares,
} from './combined-hotel-copy-model';

export function CopyCombinedHotelPackages({
  tours,
  grid,
  value,
  session,
  onChange,
  disabled,
}: {
  tours: readonly TourDepartureV1[];
  grid: PackageTourCostGridV1;
  value: readonly CombinedHotelPackageV1[];
  session: LoginResponse;
  onChange: (value: CombinedHotelPackageV1[]) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<ReturnType<typeof copyCombinedHotelFares>>();
  const sources = tours
    .filter((tour) => !tour.isDeleted && canCopyCombinedHotels(tour, grid.tour))
    .sort((a, b) => b.startsOn.localeCompare(a.startsOn));

  async function preview() {
    if (!sourceId || busy) return;
    setBusy(true);
    setError('');
    setPlan(undefined);
    try {
      const source = await packagePricingApi.tourCosts(sourceId, session);
      const batchIds = new Set(
        source.purchaseBatches.map(
          (batch) =>
            packageTourSelectionBatch(source, batch.id)?.id ?? batch.id,
        ),
      );
      for (const batchId of batchIds) {
        const [draft, publications] = await Promise.all([
          packagePricingApi.tourDraft(sourceId, batchId, session),
          packagePricingApi.tourPublications(sourceId, batchId, session),
        ]);
        const published = publications.find(
          (item) => item.hotelCombinations?.length,
        )?.hotelCombinations;
        const useDraft = !!draft?.hotelCombinations?.length;
        const definitions = useDraft
          ? draft!.hotelCombinations!
          : (published?.map((quote) => quote.definition) ?? []);
        if (!definitions.length) continue;
        setPlan(
          copyCombinedHotelFares({
            source,
            target: grid,
            definitions,
            ...(published ? { published } : {}),
            current: value,
            newId: browserRandomUuid,
          }),
        );
        return;
      }
      setError('برای نوبت مبدأ ترکیب هتل ذخیره یا منتشر نشده است.');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'خواندن ترکیب‌های نوبت مبدأ ناموفق بود.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled || value.length >= 50}
        onClick={() => {
          setOpen(true);
          setPlan(undefined);
          setError('');
        }}
      >
        کپی ترکیب‌ها از تور یا نوبت دیگر
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
      >
        <DialogContent
          dir="rtl"
          className="max-h-[90dvh] max-w-2xl overflow-y-auto"
        >
          <DialogTitle>کپی ترکیب‌های هتل</DialogTitle>
          <DialogDescription>
            یک تور یا نوبت با همین مسیر انتخاب کنید. هتل‌ها و تعرفه‌های اتاق با
            بازهٔ این نوبت تطبیق داده می‌شوند و قیمت فروش از مبدأ کپی نمی‌شود.
          </DialogDescription>
          <NativeSearchSelect
            aria-label="تور و نوبت مبدأ"
            disabled={busy || !sources.length}
            value={sourceId}
            onChange={(event) => {
              setSourceId(event.target.value);
              setPlan(undefined);
              setError('');
            }}
          >
            <option value="">انتخاب تور و نوبت مبدأ</option>
            {sources.map((tour) => (
              <option key={tour.id} value={tour.id}>
                {tour.package.name} · {tour.startsOn} تا {tour.endsOn}
              </option>
            ))}
          </NativeSearchSelect>
          {!sources.length && (
            <p>تور دیگری با همین ترتیب مقصدها در شعبه پیدا نشد.</p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {plan && (
            <div
              className="grid gap-2 rounded-xl border p-3 text-sm"
              role="status"
            >
              <p>
                {new Set(plan.faresToAdd.map((fare) => fare.hotelGroupId)).size}{' '}
                ترکیب با {plan.faresToAdd.length} تعرفه آمادهٔ افزودن است.
              </p>
              {!!plan.duplicates && (
                <p>{plan.duplicates} تعرفه از قبل در نوبت مقصد وجود دارد.</p>
              )}
              {!!plan.missingSource && (
                <p>
                  هتل مبدأ برای {plan.missingSource} تعرفه قابل بازیابی نبود.
                </p>
              )}
              {!!plan.incomplete && (
                <p>
                  بعد از کپی، تعرفه یا منبع نرخ را برای این هتل‌ها کامل کنید:{' '}
                  {plan.unresolvedHotels.join('، ')}
                </p>
              )}
              {value.length + plan.faresToAdd.length > 50 && (
                <p>با این کپی تعداد تعرفه‌ها از سقف ۵۰ ردیف بیشتر می‌شود.</p>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!sourceId || busy}
              onClick={() => void preview()}
            >
              {busy ? 'در حال بررسی…' : 'بررسی ترکیب‌ها'}
            </Button>
            <Button
              type="button"
              disabled={
                disabled ||
                busy ||
                !plan?.faresToAdd.length ||
                value.length + plan.faresToAdd.length > 50
              }
              onClick={() => {
                if (!plan) return;
                onChange([...value, ...plan.faresToAdd]);
                setOpen(false);
              }}
            >
              افزودن به این نوبت
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
