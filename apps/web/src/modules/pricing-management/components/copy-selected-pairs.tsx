'use client';
import { useState } from 'react';
import type {
  HotelPairSourceV1,
  LoginResponse,
  PackageTourHotelPurchaseBatchV1,
  CombinedHotelPackageV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { packagePricingApi } from '../api/client';
import { copyHotelPairs } from '../model/copy-hotel-pairs';

export function CopySelectedPairs({
  batch,
  session,
  tourId,
  value,
  listed,
  rateCount,
  disabled,
  add,
}: {
  batch: PackageTourHotelPurchaseBatchV1;
  session: LoginResponse;
  tourId: string;
  value: CombinedHotelPackageV1[];
  listed: Set<string>;
  rateCount: number;
  disabled: boolean;
  add: (keys: string[], items: CombinedHotelPackageV1[]) => void;
}) {
  const [sources, setSources] = useState<HotelPairSourceV1[] | null>(null);
  const [sourceId, setSourceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function open() {
    setBusy(true);
    setMessage('');
    try {
      const rows = await packagePricingApi.hotelPairSources(
        batch.branchId,
        session,
      );
      const choices = rows.filter((r) => r.tourDepartureId !== tourId);
      if (!choices.length)
        setMessage('در بازه‌های دیگر این شعبه ترکیبی ذخیره نشده است.');
      else setSources(choices);
    } catch {
      setMessage('دریافت پکیج‌ها انجام نشد. دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  }
  const source = sources?.find((s) => s.id === sourceId);
  const preview = source
    ? copyHotelPairs(
        batch,
        source,
        new Set(value.map((v) => v.id.slice(0, 40))),
        listed,
      )
    : null;
  const full = preview && rateCount + preview.addedRates > 500;
  function close() {
    setSources(null);
    setSourceId('');
  }
  return (
    <div className="grid gap-2 rounded-xl border bg-muted/20 p-3 text-sm">
      {sources ? (
        <>
          <label className="grid gap-2 font-medium">
            کپی از پکیج دیگر
            <NativeSearchSelect
              value={sourceId}
              disabled={disabled}
              onChange={(event) => setSourceId(event.target.value)}
            >
              <option value="">انتخاب پکیج و بازهٔ مبدأ</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.startsOn} تا {s.endsOn} ·{' '}
                  {s.publicationVersion
                    ? 'انتشار ' + s.publicationVersion
                    : 'پیش‌نویس'}{' '}
                  · {s.pairs.length} ترکیب
                </option>
              ))}
            </NativeSearchSelect>
          </label>
          <p>
            فقط هتل، نوع اتاق و رده‌های انتخاب‌شده کپی می‌شوند. قیمت‌ها از همین
            بازه محاسبه می‌شوند و ترکیب‌های فعلی حفظ می‌شوند.
          </p>
          {preview && (
            <p role="status">
              {preview.keys.length} قابل افزودن · {preview.duplicate} تکراری ·{' '}
              {preview.unmatched} بدون تطبیق قطعی{' '}
              {preview.partial > 0 &&
                ' · ' + preview.partial + ' ترکیب با بخشی از نرخ‌ها'}
            </p>
          )}
          {full && (
            <p role="alert">
              با افزودن این ترکیب‌ها تعداد نرخ‌ها از ۵۰۰ بیشتر می‌شود.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={disabled || !preview?.keys.length || !!full}
              onClick={() => {
                if (!preview) return;
                add(preview.keys, preview.definitions);
                setMessage(
                  preview.keys.length +
                    ' ترکیب با نرخ همین بازه اضافه شد. پس از ویرایش، پیش‌نویس را ذخیره کنید.',
                );
                close();
              }}
            >
              افزودن ترکیب‌های منطبق
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              انصراف
            </Button>
          </div>
        </>
      ) : (
        <Button
          type="button"
          className="justify-self-start"
          variant="outline"
          disabled={disabled || busy}
          onClick={() => void open()}
        >
          {busy ? 'در حال دریافت پکیج‌ها…' : 'کپی از پکیج دیگر'}
        </Button>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
