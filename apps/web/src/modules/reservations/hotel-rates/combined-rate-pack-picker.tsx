'use client';

import { useEffect, useState } from 'react';
import { type CombinedHotelRatePackSummaryV1 } from '@nora/contracts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { rateRequest } from './controls';

export function CombinedRatePackPicker({
  branchId,
  firstCityId,
  secondCityId,
  onClose,
  onSelect,
}: {
  branchId: string;
  firstCityId?: string;
  secondCityId?: string;
  onClose: () => void;
  onSelect: (id: string) => Promise<void>;
}) {
  const copying = Boolean(firstCityId && secondCityId);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{
    page: number;
    data: CombinedHotelRatePackSummaryV1[];
    hasMore: boolean;
    error?: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ branchId, page: String(page) });
    if (firstCityId && secondCityId) {
      query.set('firstCityId', firstCityId);
      query.set('secondCityId', secondCityId);
    }
    void rateRequest<{
      data: CombinedHotelRatePackSummaryV1[];
      hasMore: boolean;
    }>('/combined-packs?' + query)
      .then((response) => {
        if (active) setResult({ page, ...response });
      })
      .catch((reason: unknown) => {
        if (active)
          setResult({
            page,
            data: [],
            hasMore: false,
            error:
              reason instanceof Error
                ? reason.message
                : 'دریافت اطلاعات ناموفق بود.',
          });
      });
    return () => {
      active = false;
    };
  }, [branchId, firstCityId, secondCityId, page]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent dir="rtl" className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>
          {copying
            ? 'انتخاب ترکیب‌ها از بستهٔ دیگر'
            : 'بسته‌های ترکیبی ثبت‌شده'}
        </DialogTitle>
        <DialogDescription>
          {copying
            ? 'ترکیب هتل‌ها از بستهٔ همین مسیر به جدول اضافه می‌شوند. مبلغ هر ردیف را برای بازهٔ جدید وارد کنید.'
            : 'برای مشاهده و ویرایش نرخ کل، بسته را انتخاب کنید.'}
        </DialogDescription>
        {result?.page !== page ? (
          <p role="status">در حال دریافت اطلاعات بسته…</p>
        ) : result.error ? (
          <p role="alert">{result.error}</p>
        ) : !result.data.length ? (
          <p>بستهٔ ترکیبی پیدا نشد.</p>
        ) : (
          result.data.map((pack) => (
            <Button
              key={pack.id}
              className="h-auto justify-between gap-2 whitespace-normal text-start"
              type="button"
              variant="outline"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await onSelect(pack.id);
                  onClose();
                } catch (reason) {
                  setError(
                    reason instanceof Error
                      ? reason.message
                      : 'دریافت اطلاعات ناموفق بود.',
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <span>
                {pack.destinations?.map(({ name }) => name).join(' / ') ??
                  pack.firstCityName + ' / ' + pack.secondCityName}
              </span>
              <bdi>
                {pack.checkIn} — {pack.checkOut}
              </bdi>
            </Button>
          ))
        )}
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          {page > 1 && (
            <Button
              variant="outline"
              type="button"
              disabled={busy}
              onClick={() => setPage(page - 1)}
            >
              صفحهٔ قبل
            </Button>
          )}
          {result?.page === page && result.hasMore && (
            <Button
              variant="outline"
              type="button"
              disabled={busy}
              onClick={() => setPage(page + 1)}
            >
              صفحهٔ بعد
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onClose}
          >
            بستن
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
