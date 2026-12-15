import { DatePicker } from '@/components/ui/date-picker';

export function StayTiming({
  flexible,
  nights,
  onChange,
  disabled = false,
}: {
  flexible: boolean;
  nights: number;
  onChange: (flexible: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="mb-3 grid gap-2">
      <div
        role="group"
        aria-label="زمان‌بندی اقامت"
        className="flex flex-wrap gap-2"
      >
        {[false, true].map((mode) => (
          <button
            type="button"
            key={String(mode)}
            disabled={disabled}
            aria-pressed={flexible === mode}
            className="rounded-xl border px-4 py-2 text-sm font-bold aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            onClick={() => onChange(mode)}
          >
            {mode ? 'تاریخ دلخواه در بازه' : 'تاریخ ثابت'}
          </button>
        ))}
      </div>
      {flexible && (
        <p className="text-sm text-muted-foreground">
          {nights > 0
            ? 'نرخ کل ' + nights.toLocaleString('fa-IR') + ' شب اقامت'
            : 'نرخ کل اقامت'}{' '}
          برای هر سفری با همین تعداد شب معتبر است. ورود و خروج باید هر دو در یک
          بازهٔ اعتبار باشند.
        </p>
      )}
    </div>
  );
}

export function ValidityEnd({
  id,
  value,
  onChange,
  disabled = false,
}: {
  id: string;
  value: string;
  onChange: (date: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="grid gap-2">
      پایان اعتبار قیمت
      <DatePicker
        id={id}
        name={id}
        defaultCalendarSystem="gregorian"
        gregorianEnglish
        required
        disabled={disabled}
        value={value}
        onChange={onChange}
        aria-label="پایان اعتبار قیمت"
      />
    </label>
  );
}
