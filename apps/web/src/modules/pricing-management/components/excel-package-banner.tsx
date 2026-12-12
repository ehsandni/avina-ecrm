'use client';
import { useState } from 'react';
import type {
  FloatingTourSaleRow,
  FloatingTourSaleSet,
  TourDepartureV1,
  TourPackageV1,
} from '@nora/contracts';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import {
  excelBannerPeriods,
  excelPackageGeneratorData,
} from '../model/excel-package-generator-data';
import { SourcePackageGenerator } from './source-package-generator';
import { isPairedPackageTemplate } from '../model/package-generator-data';

export function ExcelPackageBanner({
  tour,
  rows,
  sourceId,
  monthly,
  departure,
  destinationName,
  disabled = false,
}: {
  tour: Pick<TourPackageV1, 'id' | 'name' | 'details'>;
  rows: readonly FloatingTourSaleRow[];
  sourceId: string;
  monthly?: FloatingTourSaleSet['monthly'];
  departure?: Pick<TourDepartureV1, 'outbound' | 'returning'>;
  destinationName?: string | undefined;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('0');
  const [priceKey, setPriceKey] = useState('double');
  const periods = excelBannerPeriods(rows);
  const index = Number(selected) < periods.length ? Number(selected) : 0;
  const base = open
    ? excelPackageGeneratorData(
        tour,
        periods[index] ?? [],
        `${sourceId}:${index}`,
        monthly,
        departure,
        destinationName,
      )
    : null;
  const selectedPrice =
    base?.priceKeys.find((key) => key === priceKey) ?? base?.priceKeys[0];
  const data =
    base && selectedPrice
      ? {
          ...base,
          bannerPriceKey: selectedPrice,
          sourceId: `${base.sourceId}:${selectedPrice}`,
        }
      : null;
  const labels = {
    double: 'دو تخته',
    single: 'یک تخته',
    extra: 'تخت اضافه',
    child: 'کودک با تخت',
    small: 'کودک بدون تخت',
    infant: 'نوزاد',
  };
  return (
    <>
      <Button
        variant="outline"
        disabled={disabled || !periods.length}
        onClick={() => setOpen(true)}
      >
        خروجی بنر
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dir="rtl" className="max-w-[96vw] h-[94dvh] space-y-4">
          <DialogTitle>خروجی بنر پکیج از قیمت فروش اکسل</DialogTitle>
          <DialogDescription>
            هتل‌ها و قیمت‌های نفری به پکیج‌جنریتور منتقل می‌شوند؛ قالب را انتخاب
            و خروجی تصویر را دریافت کنید.
          </DialogDescription>
          {base && !isPairedPackageTemplate(base.template) && (
            <label className="grid gap-2 text-sm">
              مبنای قیمت بنر
              <NativeSearchSelect
                value={selectedPrice}
                onChange={(event) => setPriceKey(event.target.value)}
              >
                {base.priceKeys.map((key) => (
                  <option key={key} value={key}>
                    {labels[key]}
                  </option>
                ))}
              </NativeSearchSelect>
            </label>
          )}
          {periods.length > 1 && (
            <label className="grid gap-2 text-sm">
              انتخاب بازهٔ بنر
              <NativeSearchSelect
                value={String(index)}
                onChange={(event) => setSelected(event.target.value)}
              >
                {periods.map((period, i) => (
                  <option key={i} value={String(i)}>
                    {period[0]!.startsOn} — {period[0]!.endsOn} ·{' '}
                    {period[0]!.nights} شب ·{' '}
                    {period[0]!.flightSchedule?.outbound.serviceNumber ?? ''}
                  </option>
                ))}
              </NativeSearchSelect>
            </label>
          )}
          {data && (
            <SourcePackageGenerator key={data.sourceId} importData={data} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
