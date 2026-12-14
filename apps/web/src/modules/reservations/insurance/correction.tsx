'use client';

import { useEffect, useState } from 'react';
import type {
  InsurancePassengerInputV1,
  InsurancePolicyRowV1,
} from '@nora/contracts';
import { insuranceRequest } from './client';
import { InsuranceDraft } from './policies';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/overlays';

export const correctableInsuranceStatuses = [
  'DRAFT',
  'INPUT_ERROR',
  'PROVIDER_ERROR',
] as const;

export function canCorrectInsurance(status: string) {
  return correctableInsuranceStatuses.some((value) => value === status);
}

export function InsuranceRequirements({
  expanded = false,
}: {
  expanded?: boolean;
}) {
  return (
    <details className="rounded border p-3" open={expanded}>
      <summary>راهنمای اطلاعات لازم برای بیمه</summary>
      <ul className="mt-2 grid list-inside list-disc gap-2">
        <li>
          نام و نام خانوادگی فارسی و نام و نام خانوادگی لاتین را در پرونده
          مسافر، دقیقاً مطابق گذرنامه ثبت کنید.
        </li>
        <li>
          تاریخ تولد واقعی، جنسیت و تابعیت مسافر الزامی است. تاریخ را با انتخاب
          تقویم درست وارد کنید؛ سن جایگزین تاریخ تولد نیست.
        </li>
        <li>
          شماره گذرنامه را مطابق مدرک و برای مسافر ایرانی کد ملی را با حفظ صفر
          ابتدایی وارد کنید؛ از حروف و ارقام انگلیسی و بدون فاصله اضافی استفاده
          کنید.
        </li>
        <li>
          تلفن همراه مسافر لازم است؛ ایمیل اختیاری است و در صورت ورود باید معتبر
          باشد. در نبود تماس مسافر، تماس مشتری قرارداد استفاده می‌شود.
        </li>
        <li>
          بیمه باید در قرارداد به همین مسافر تخصیص یافته باشد. کشور مقصد و طرح
          بیمه باید با تنظیمات شعبه مطابقت داشته باشند؛ تاریخ شروع سفر را از
          تقویم و مدت سفر را به تعداد روز ثبت کنید.
        </li>
      </ul>
      <p className="mt-2">
        پس از ذخیره اطلاعات مسافر، درخواست خودکار در نوبت بعد دوباره بررسی
        می‌شود. اگر اطلاعات قبلاً به بیمه‌گر ارسال شده باشد، تغییر آن ممکن است
        نیازمند بررسی بیمه‌گر باشد.
      </p>
      <p className="mt-2">
        اتصال فعلی آزمایشی تراویس است؛ خروجی آن پوشش واقعی سفر نیست. اصلاح
        پرونده مسافر، بیمه‌نامه صادرشده را تغییر نمی‌دهد.
      </p>
    </details>
  );
}

export function InsuranceCorrection({
  policyId,
  passengerName,
  disabled = false,
  saved,
}: {
  policyId: string;
  passengerName: string;
  disabled?: boolean;
  saved: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={disabled}>
          اصلاح بیمه
        </Button>
      </DialogTrigger>
      <DialogContent dir="rtl" className="max-h-[85vh] overflow-y-auto">
        <DialogTitle>اصلاح اطلاعات بیمه‌شده</DialogTitle>
        <DialogDescription>{passengerName}</DialogDescription>
        {open && (
          <InsuranceCorrectionForm
            key={policyId}
            policyId={policyId}
            saved={() => {
              setOpen(false);
              saved();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function InsuranceCorrectionForm({
  policyId,
  saved,
}: {
  policyId: string;
  saved: () => void;
}) {
  const [result, setResult] = useState<{
    data: InsurancePassengerInputV1;
    policy: InsurancePolicyRowV1;
  }>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void insuranceRequest<{
      data: InsurancePassengerInputV1;
      policy: InsurancePolicyRowV1;
    }>('policies/' + encodeURIComponent(policyId) + '/passenger')
      .then((value) => {
        if (active) setResult(value);
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : 'اطلاعات بیمه دریافت نشد.',
          );
      });
    return () => {
      active = false;
    };
  }, [policyId]);
  if (error) return <p role="alert">{error}</p>;
  if (!result) return <p role="status">در حال دریافت اطلاعات بیمه‌شده…</p>;
  return (
    <InsuranceDraft
      target={result.policy}
      initialPassenger={result.data}
      saved={saved}
    />
  );
}
