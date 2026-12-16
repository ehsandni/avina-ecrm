'use client';

import { periodLabel } from '../model/period-label';
import { useRef, useState } from 'react';
import {
  packageTourSelectionBatch,
  type LoginResponse,
  type TourDepartureV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { packagePricingApi } from '../api/client';
import {
  bulkPriceFieldLabels,
  describeDeparture,
  planHotelPackageDraft,
  planCharterSalePrices,
  departuresInPriceRange,
  type BulkPriceField,
  type DeparturePriceChange,
  type DeparturePriceRule,
} from './tour-bulk-price-model';

type PlannedDeparture = {
  tour: TourDepartureV1;
  save: (() => Promise<unknown>) | undefined;
  changes: readonly DeparturePriceChange[];
  error?: string;
};

const label = (tour: TourDepartureV1) =>
  periodLabel(tour) || tour.startsOn + ' تا ' + tour.endsOn;

type RuleForm = DeparturePriceRule & { id: number };
const fields = Object.keys(bulkPriceFieldLabels) as BulkPriceField[];
const blankRule = (id: number, field: BulkPriceField): RuleForm => ({
  id,
  field,
  direction: 'increase',
  mode: 'PERCENT',
  amount: '',
  currency: 'IRR',
});

function validRule(rule: DeparturePriceRule) {
  return (
    /^\d{1,20}(?:\.\d{1,2})?$/.test(rule.amount) &&
    (rule.mode === 'SET' || Number(rule.amount) > 0) &&
    (rule.mode !== 'PERCENT' || Number(rule.amount) <= 100) &&
    (rule.mode === 'PERCENT' ||
      rule.currency !== 'IRR' ||
      !rule.amount.includes('.'))
  );
}

async function planDeparture(
  tour: TourDepartureV1,
  rules: readonly DeparturePriceRule[],
  session: LoginResponse,
): Promise<PlannedDeparture> {
  const charter =
    !tour.priceGroupId &&
    !tour.package.details?.isFloating &&
    tour.outbound.supplyType === 'COMPANY' &&
    (!tour.returnOfferId || tour.returning?.supplyType === 'COMPANY');
  if (charter) {
    const current = await packagePricingApi.charterExcelPrices(
      tour.id,
      session,
    );
    if (current.rows.length) {
      const { edits, changes } = planCharterSalePrices(current.rows, rules);
      return {
        tour,
        changes,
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

  if (rules.every((rule) => rule.field.startsWith('charter:')))
    return { tour, save: undefined, changes: [] };
  const grid = await packagePricingApi.tourCosts(tour.id, session);
  let candidate: Parameters<typeof planHotelPackageDraft> | undefined;
  const needsSelection =
    grid.purchaseBatches.length > 1 &&
    grid.purchaseBatches.some((item) => item.flexibleNights);
  for (const anchor of grid.purchaseBatches) {
    const batch = packageTourSelectionBatch(grid, anchor.id);
    if (!batch || (!batch.rows.length && !batch.registeredHotelRates)) continue;
    const [draft, publications] = await Promise.all([
      packagePricingApi.tourDraft(tour.id, batch.id, session),
      packagePricingApi.tourPublications(tour.id, batch.id, session),
    ]);
    const args: Parameters<typeof planHotelPackageDraft> = [
      grid,
      batch,
      draft,
      publications[0],
      rules,
    ];
    if (draft || publications.length) {
      candidate = args;
      break;
    }
    if (!needsSelection) candidate ??= args;
  }
  if (needsSelection && !candidate)
    return {
      tour,
      changes: [],
      save: undefined,
      error:
        'برای این نوبت چند نرخ خرید وجود دارد. ابتدا بسته را انتخاب و پیش‌نویس را ذخیره کنید.',
    };
  const quoted = candidate ? planHotelPackageDraft(...candidate) : null;
  return {
    tour,
    changes: quoted?.changes ?? [],
    save: quoted
      ? () => packagePricingApi.saveTourDraft(quoted.input, session)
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
  const nextRuleId = useRef(1);
  const [rules, setRules] = useState<RuleForm[]>([blankRule(0, 'hotel')]);
  const [plan, setPlan] = useState<readonly PlannedDeparture[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<readonly string[] | null>(null);
  const matched = departuresInPriceRange(departures, from, to);
  const saveable = result ? [] : (plan?.filter((item) => item.save) ?? []);
  const validRules = rules.every(validRule);
  const usedFields = new Set(rules.map((rule) => rule.field));
  const nextField = fields.find((field) => !usedFields.has(field));
  const prepared = new Map(plan?.map((item) => [item.tour.id, item]));

  function resetPreview() {
    setPlan(null);
    setError('');
    setResult(null);
  }

  function updateRule(id: number, patch: Partial<DeparturePriceRule>) {
    setRules((current) =>
      current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)),
    );
    resetPreview();
  }

  async function prepare() {
    if (busy || !matched.length || !validRules) return;
    resetPreview();
    setBusy(true);
    const preview: PlannedDeparture[] = [];
    try {
      for (const tour of matched) {
        try {
          preview.push(await planDeparture(tour, rules, session));
        } catch (reason) {
          preview.push({
            tour,
            save: undefined,
            changes: [],
            error:
              reason instanceof Error
                ? reason.message
                : 'آماده‌سازی قیمت نوبت ناموفق بود.',
          });
        }
      }
      setPlan(preview);
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (busy || !saveable.length) return;
    setBusy(true);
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
          className="max-h-[90dvh] max-w-5xl overflow-y-auto"
        >
          <DialogTitle>تعدیل گروهی قیمت فروش نوبت‌ها</DialogTitle>
          <DialogDescription>
            تاریخ حرکت نوبت‌ها ملاک است و هر دو روز ابتدا و انتهای بازه محاسبه
            می‌شوند. پیش‌نویس‌های عادی برای انتشار آماده می‌شوند و قیمت اکسل
            چارتر در همان بخش ثبت می‌شود. تغییر مبلغی فقط روی قیمت‌های هم‌ارز
            اعمال می‌شود.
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
          </fieldset>
          <fieldset disabled={busy} className="grid gap-3">
            <legend className="font-bold">فیلدهای قابل تعدیل</legend>
            {rules.map((rule, index) => (
              <div
                key={rule.id}
                className="grid items-end gap-2 rounded-xl border p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_repeat(4,minmax(0,1fr))_auto]"
              >
                <label className="grid gap-2 text-sm">
                  فیلد قیمت
                  <NativeSearchSelect
                    value={rule.field}
                    disabled={busy}
                    onChange={(event) => {
                      updateRule(rule.id, {
                        field: event.target.value as BulkPriceField,
                      });
                    }}
                  >
                    {fields.map((field) => (
                      <option
                        key={field}
                        value={field}
                        disabled={field !== rule.field && usedFields.has(field)}
                      >
                        {bulkPriceFieldLabels[field]}
                      </option>
                    ))}
                  </NativeSearchSelect>
                </label>
                <label className="grid gap-2 text-sm">
                  عملیات
                  <NativeSearchSelect
                    value={rule.mode === 'SET' ? 'set' : rule.direction}
                    disabled={busy}
                    onChange={(event) => {
                      if (event.target.value === 'set')
                        updateRule(rule.id, { mode: 'SET' });
                      else
                        updateRule(rule.id, {
                          direction:
                            event.target.value === 'decrease'
                              ? 'decrease'
                              : 'increase',
                          mode: rule.mode === 'SET' ? 'AMOUNT' : rule.mode,
                        });
                    }}
                  >
                    <option value="increase">افزایش</option>
                    <option value="decrease">کاهش</option>
                    <option value="set">تعیین قیمت ثابت</option>
                  </NativeSearchSelect>
                </label>
                {rule.mode !== 'SET' && (
                  <label className="grid gap-2 text-sm">
                    نوع تعدیل
                    <NativeSearchSelect
                      value={rule.mode}
                      disabled={busy}
                      onChange={(event) =>
                        updateRule(rule.id, {
                          mode:
                            event.target.value === 'AMOUNT'
                              ? 'AMOUNT'
                              : 'PERCENT',
                        })
                      }
                    >
                      <option value="PERCENT">درصدی</option>
                      <option value="AMOUNT">مبلغ</option>
                    </NativeSearchSelect>
                  </label>
                )}
                <label className="grid gap-2 text-sm">
                  {rule.mode === 'SET'
                    ? 'قیمت جدید'
                    : rule.mode === 'PERCENT'
                      ? 'درصد تعدیل'
                      : 'مبلغ تعدیل'}
                  <MoneyInput
                    value={rule.amount}
                    maxWholeDigits={20}
                    onValueChange={(amount) => updateRule(rule.id, { amount })}
                  />
                </label>
                {rule.mode !== 'PERCENT' && (
                  <label className="grid gap-2 text-sm">
                    ارز
                    <NativeSearchSelect
                      value={rule.currency}
                      disabled={busy}
                      onChange={(event) =>
                        updateRule(rule.id, { currency: event.target.value })
                      }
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
                {rules.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`حذف فیلد ${index + 1}`}
                    onClick={() => {
                      setRules((current) =>
                        current.filter((entry) => entry.id !== rule.id),
                      );
                      resetPreview();
                    }}
                  >
                    حذف
                  </Button>
                )}
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !nextField}
                onClick={() => {
                  if (!nextField) return;
                  const rule = blankRule(nextRuleId.current++, nextField);
                  setRules((current) => [...current, rule]);
                  resetPreview();
                }}
              >
                افزودن فیلد تعدیل
              </Button>
            </div>
          </fieldset>
          {from && to && (
            <p className="text-sm" role="status">
              {matched.length} نوبت در بازه
            </p>
          )}
          {matched.some((tour) => tour.priceGroupId) && (
            <p className="rounded-lg bg-primary/5 p-2 text-sm">
              برای نوبت چندبازه‌ای، تغییر قیمت به همه تاریخ‌های آن نوبت اعمال
              می‌شود.
            </p>
          )}
          {matched.length > 0 && (
            <div className="max-h-72 overflow-auto rounded-xl border">
              <table className="w-full min-w-[35rem] text-sm">
                <thead className="sticky top-0 bg-muted">
                  <tr>
                    <th scope="col" className="p-2 text-start">
                      نوبت تور
                    </th>
                    <th scope="col" className="p-2 text-start">
                      فیلد قیمت
                    </th>
                    <th scope="col" className="p-2 text-start">
                      قیمت فعلی
                    </th>
                    <th scope="col" className="p-2 text-start">
                      قیمت پس از تعدیل
                    </th>
                  </tr>
                </thead>
                {matched.map((tour) => {
                  const item = prepared.get(tour.id);
                  const unchanged =
                    item && !item.error
                      ? rules.filter(
                          (rule) =>
                            !item.changes.some(
                              (change) => change.field === rule.field,
                            ),
                        )
                      : [];
                  const entries: {
                    field: BulkPriceField | null;
                    change: DeparturePriceChange | null;
                  }[] = [
                    ...(item?.changes ?? []).map((change) => ({
                      field: change.field,
                      change,
                    })),
                    ...unchanged.map((rule) => ({
                      field: rule.field,
                      change: null,
                    })),
                  ];
                  if (!entries.length)
                    entries.push({ field: null, change: null });
                  return (
                    <tbody key={tour.id} className="border-t">
                      {entries.map(({ field, change }, index) => (
                        <tr key={index}>
                          {index === 0 && (
                            <th
                              scope="rowgroup"
                              rowSpan={entries.length}
                              className="p-2 text-start align-top font-medium"
                            >
                              {label(tour)}
                              <div className="text-xs text-muted-foreground">
                                {describeDeparture(tour)}
                              </div>
                              {result?.includes(tour.id) && (
                                <span className="text-xs text-primary">
                                  ذخیره شد
                                </span>
                              )}
                            </th>
                          )}
                          {change ? (
                            <>
                              <td className="p-2">
                                {bulkPriceFieldLabels[change.field]}
                                {change.detail && (
                                  <div className="text-xs text-muted-foreground">
                                    {change.detail}
                                  </div>
                                )}
                              </td>
                              <td className="whitespace-nowrap p-2 tabular-nums">
                                {change.before ? (
                                  <>
                                    <bdi>{formatSalesMoney(change.before)}</bdi>{' '}
                                    {change.currency}
                                  </>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="whitespace-nowrap p-2 font-semibold tabular-nums">
                                <bdi>{formatSalesMoney(change.after)}</bdi>{' '}
                                {change.currency}
                              </td>
                            </>
                          ) : field ? (
                            <>
                              <td className="p-2">
                                {bulkPriceFieldLabels[field]}
                              </td>
                              <td
                                colSpan={2}
                                className="p-2 text-muted-foreground"
                              >
                                بدون تغییر
                              </td>
                            </>
                          ) : (
                            <td
                              colSpan={3}
                              className="p-2 text-muted-foreground"
                            >
                              {item?.error ?? 'در انتظار پیش‌نمایش'}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
              </table>
            </div>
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
              disabled={busy || !matched.length || !validRules || !!result}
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
