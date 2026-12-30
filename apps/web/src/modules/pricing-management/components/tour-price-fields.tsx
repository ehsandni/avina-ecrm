'use client';

import {
  agencyPackageBase,
  asAgencyToman,
  commissionBands,
  commissionBandLabels,
  tourPriceFields,
  type PackageTourPriceFieldV1,
} from '@nora/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { MoneyInput } from '@/components/ui/money-input';
import { NativeSearchSelect } from '@/components/ui/native-search-select';

export function TourPriceFields({
  value,
  onChange,
  currencies = [],
  currenciesLoading = false,
  disabled = false,
}: {
  value: readonly PackageTourPriceFieldV1[];
  onChange: (value: PackageTourPriceFieldV1[]) => void;
  currencies?: readonly { code?: string; name: string }[];
  currenciesLoading?: boolean;
  disabled?: boolean;
}) {
  function update(id: string, patch: Partial<PackageTourPriceFieldV1>) {
    onChange(
      value.map((field) => {
        if (field.id !== id) return field;
        const next = { ...field, ...patch };
        if (next.kind !== 'commission') delete next.agencyBase;
        return next;
      }),
    );
  }
  const types = tourPriceFields();
  const childNoBed = types.find((field) => field.kind === 'childNoBed')!;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-bold">فیلدهای قیمت</h3>
        <div className="flex flex-wrap gap-2">
          {!value.some((field) => field.kind === 'childNoBed') && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || value.length >= 50}
              onClick={() =>
                onChange([
                  ...value,
                  { ...childNoBed, id: globalThis.crypto.randomUUID() },
                ])
              }
            >
              افزودن نرخ کودک بدون تخت
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || value.length >= 50}
            onClick={() =>
              onChange([
                ...value,
                {
                  id: globalThis.crypto.randomUUID(),
                  title: '',
                  kind: 'custom',
                  amount: '0',
                  currencyCode: 'IRR',
                  mode: 'fixed',
                },
              ])
            }
          >
            <Plus className="size-4" /> افزودن فیلد قیمت
          </Button>
        </div>
      </div>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        {value.map((field, index) => (
          <div
            key={field.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 rounded-xl border border-border p-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto]"
          >
            <label className="col-span-full grid gap-2 text-sm font-bold">
              نام فیلد
              <NativeSearchSelect
                aria-label={`نوع فیلد قیمت ${index + 1}`}
                disabled={disabled}
                value={field.kind}
                onChange={(event) => {
                  const kind = event.target
                    .value as PackageTourPriceFieldV1['kind'];
                  const template = types.find((row) => row.kind === kind);
                  if (
                    kind !== 'custom' &&
                    value.some(
                      (row) => row.id !== field.id && row.kind === kind,
                    )
                  )
                    return;
                  update(field.id, {
                    kind,
                    title: template?.title ?? field.title,
                    amount: kind === 'childNoBed' ? '' : field.amount || '0',
                    mode: kind === 'commission' ? 'percent' : 'fixed',
                  });
                }}
              >
                {types.map((type) => (
                  <option
                    key={type.kind}
                    value={type.kind}
                    disabled={value.some(
                      (row) => row.id !== field.id && row.kind === type.kind,
                    )}
                  >
                    {type.title}
                  </option>
                ))}
                <option value="custom">سایر خدمات</option>
              </NativeSearchSelect>
              {field.kind === 'childNoBed' && (
                <span className="text-xs font-normal text-muted-foreground">
                  مبلغ کل هر کودک ۲ تا کمتر از ۶ سال، برای اتاق‌هایی که نرخ کودک
                  بدون تخت ندارند.
                </span>
              )}
              {field.kind === 'custom' && (
                <Input
                  aria-label={`نام فیلد قیمت ${index + 1}`}
                  maxLength={120}
                  disabled={disabled}
                  value={field.title}
                  onChange={(event) =>
                    update(field.id, { title: event.target.value })
                  }
                />
              )}
            </label>
            <label className="col-span-full grid gap-2 text-sm font-bold sm:col-span-1">
              {field.mode === 'percent' ? 'درصد' : 'مبلغ'}
              <MoneyInput
                aria-label={`مبلغ ${field.title || index + 1}`}
                disabled={disabled}
                value={field.amount}
                onValueChange={(amount) => update(field.id, { amount })}
              />
            </label>
            <label className="grid gap-2 text-sm font-bold">
              {field.mode === 'percent' ? 'نوع کمیسیون' : 'ارز'}
              {field.mode === 'percent' ? (
                <NativeSearchSelect
                  aria-label="نوع کمیسیون"
                  disabled={disabled}
                  value={field.mode}
                  onChange={(event) =>
                    update(field.id, {
                      mode: event.target.value as 'fixed' | 'percent',
                    })
                  }
                >
                  <option value="percent">درصدی</option>
                  <option value="fixed">مبلغ ثابت</option>
                </NativeSearchSelect>
              ) : (
                <NativeSearchSelect
                  aria-label={`ارز ${field.title || index + 1}`}
                  optionLimit={currencies.length + 1}
                  disabled={disabled || currenciesLoading || !currencies.length}
                  value={field.currencyCode}
                  onChange={(event) => {
                    const currencyCode = event.target.value;
                    if (
                      currencies.some(
                        (currency) => currency.code === currencyCode,
                      )
                    )
                      update(field.id, { currencyCode });
                  }}
                >
                  {!currencies.some(
                    (currency) => currency.code === field.currencyCode,
                  ) && (
                    <option value={field.currencyCode} disabled>
                      {field.currencyCode}
                    </option>
                  )}
                  {currencies
                    .filter((currency) => currency.code)
                    .map((currency) => (
                      <option key={currency.code} value={currency.code}>
                        {currency.name} · {currency.code}
                      </option>
                    ))}
                </NativeSearchSelect>
              )}
            </label>
            <Button
              aria-label={`حذف فیلد ${field.title || index + 1}`}
              className="size-10 p-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() =>
                onChange(value.filter((row) => row.id !== field.id))
              }
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </Button>
            {field.kind === 'commission' && field.mode === 'fixed' ? (
              <label className="grid gap-2 text-sm col-span-full">
                نوع کمیسیون
                <NativeSearchSelect
                  aria-label="نوع کمیسیون"
                  disabled={disabled}
                  value={field.mode}
                  onChange={(event) =>
                    update(field.id, {
                      mode: event.target.value as 'fixed' | 'percent',
                    })
                  }
                >
                  <option value="percent">درصدی</option>
                  <option value="fixed">مبلغ ثابت</option>
                </NativeSearchSelect>
              </label>
            ) : null}
            {field.kind === 'commission' && (
              <fieldset className="col-span-full grid gap-2 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
                <legend className="px-1 text-sm font-bold">
                  کمیسیون پایه هر مسافر آژانس به ریال
                </legend>
                {commissionBands.map((band) => {
                  const resolved = agencyPackageBase(field);
                  const inherit =
                    band === 'childWithBed' &&
                    field.agencyBase?.childWithBed === undefined;
                  const linkedAdult =
                    band === 'adult' &&
                    field.mode === 'fixed' &&
                    field.currencyCode === 'IRR' &&
                    field.agencyBase?.adult === undefined;
                  return (
                    <div key={band} className="grid gap-1">
                      <label className="grid gap-1 text-xs font-medium">
                        {commissionBandLabels[band]}
                        <MoneyInput
                          aria-label={`کمیسیون پایه ${commissionBandLabels[band]}`}
                          disabled={disabled}
                          value={resolved[band]}
                          onValueChange={(raw) => {
                            const amount = raw || '0';
                            if (!/^(?:0|[1-9]\d{0,19})$/.test(amount)) return;
                            if (linkedAdult) update(field.id, { amount });
                            else
                              update(field.id, {
                                agencyBase: {
                                  ...field.agencyBase,
                                  [band]: amount,
                                },
                              });
                          }}
                        />
                      </label>
                      <span className="text-xs text-muted-foreground">
                        {/^(?:0|[1-9]\d{0,19})$/.test(resolved[band])
                          ? asAgencyToman(resolved[band])
                          : '—'}
                      </span>
                      {band === 'childWithBed' && (
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="checkbox"
                            disabled={disabled}
                            checked={inherit}
                            onChange={(e) => {
                              const agencyBase = { ...field.agencyBase };
                              if (e.target.checked)
                                delete agencyBase.childWithBed;
                              else
                                agencyBase.childWithBed = resolved.childWithBed;
                              update(field.id, { agencyBase });
                            }}
                          />
                          هم‌اندازه بزرگسال
                        </label>
                      )}
                    </div>
                  );
                })}
                <p className="col-span-full text-xs text-muted-foreground">
                  اگر مبلغ یک رده صفر باشد، کمیسیون پایه و اضافه گرید به آن تعلق
                  نمی‌گیرد.
                </p>
              </fieldset>
            )}
            {field.kind === 'custom' ? (
              <span className="col-span-full text-xs text-muted-foreground">
                مبلغ هر پکیج اتاق
              </span>
            ) : null}
            {field.kind === 'childFlight' ? (
              <span className="col-span-full text-xs text-muted-foreground">
                مبلغ خالی: نرخ پرواز بزرگسال؛ صفر: بدون هزینه پرواز کودک.
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
