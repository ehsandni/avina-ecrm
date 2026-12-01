'use client';
import { useEffect, useState } from 'react';
import { salesApi } from '../api/client';
import type {
  SalesAgreedPaymentTerms,
  SalesAgreedPaymentPlan,
  SalesCancellationPolicy,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { MoneyInput, formatSalesMoney } from '@/components/ui/money-input';
import { SalesDatePicker } from './sales-date-picker';

export function SalesAgreedPaymentTermsEditor({
  terms,
  newContract,
  totals,
  onChange,
}: {
  terms: SalesAgreedPaymentTerms;
  newContract: boolean;
  totals: { amount: string; currencyCode: string }[];
  onChange: (terms: SalesAgreedPaymentTerms) => void;
}) {
  const [offered, setOffered] = useState<SalesCancellationPolicy | null>(null);
  const [policyError, setPolicyError] = useState('');
  async function loadPolicy() {
    setPolicyError('');
    try {
      const { data } = await salesApi.cancellationPolicy();
      setOffered(data);
      if (!data)
        setPolicyError('شرایط مصوب برای این شرکت و شعبه ثبت نشده است.');
    } catch (cause) {
      setPolicyError(
        cause instanceof Error
          ? cause.message
          : 'دریافت شرایط استرداد ناموفق بود.',
      );
    }
  }
  const updated = totals.map(
    (total) =>
      terms.plans.find((p) => p.currencyCode === total.currencyCode) ?? {
        currencyCode: total.currencyCode,
        downPayment: terms.mode === 'FULL_PAYMENT' ? total.amount : '',
        balanceDueAt: null,
        installments: [],
      },
  );
  if (terms.mode === 'FULL_PAYMENT')
    for (const plan of updated) {
      const total = totals.find((t) => t.currencyCode === plan.currencyCode)!;
      if (plan.downPayment !== total.amount)
        updated[updated.indexOf(plan)] = { ...plan, downPayment: total.amount };
    }
  const next = { ...terms, plans: updated };
  const needsSync = JSON.stringify(next) !== JSON.stringify(terms);
  useEffect(() => {
    if (needsSync) onChange(next);
  });
  function changePlan(
    currencyCode: string,
    patch: Partial<SalesAgreedPaymentPlan>,
  ) {
    onChange({
      ...next,
      plans: next.plans.map((p) =>
        p.currencyCode === currencyCode ? { ...p, ...patch } : p,
      ),
    });
  }
  return (
    <section
      className="space-y-4 rounded-2xl border bg-surface p-4"
      aria-label="شرایط پرداخت توافقی"
    >
      <div className="flex flex-wrap gap-3">
        <label>
          روش فروش{' '}
          <select
            className="rounded-md border p-2"
            disabled={terms.channel === 'WEBSITE'}
            value={terms.mode}
            onChange={(e) =>
              onChange({
                ...terms,
                mode: e.target.value as SalesAgreedPaymentTerms['mode'],
                plans: [],
              })
            }
          >
            <option value="FULL_PAYMENT">پرداخت کامل و یکجا</option>
            <option value="DEPOSIT">پیش‌پرداخت و تسویه یکجای مانده</option>
            <option value="INSTALLMENTS">اقساط توافقی</option>
          </select>
        </label>
        <label>
          کانال فروش{' '}
          <select
            className="rounded-md border p-2"
            disabled={terms.channel === 'WEBSITE'}
            value={terms.channel}
            onChange={(e) =>
              onChange({
                ...next,
                channel: e.target.value as 'PHONE' | 'IN_PERSON',
              })
            }
          >
            {terms.channel === 'WEBSITE' && (
              <option value="WEBSITE">سایت</option>
            )}
            <option value="IN_PERSON">حضوری</option>
            <option value="PHONE">تلفنی</option>
          </select>
        </label>
      </div>
      {(terms.cancellationPolicy ||
        (newContract && terms.channel !== 'WEBSITE')) && (
        <fieldset className="space-y-2 rounded-md border p-3">
          <legend>شرایط کنسلی و استرداد</legend>
          {terms.cancellationPolicy ? (
            <>
              <p className="whitespace-pre-wrap">
                نسخه {terms.cancellationPolicy.version} ·{' '}
                {terms.cancellationPolicy.text}
              </p>
              {newContract && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    const { cancellationPolicy: policy, ...rest } = next;
                    setOffered(policy ?? null);
                    onChange(rest);
                  }}
                >
                  لغو انتخاب
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void loadPolicy()}
              >
                مشاهدهٔ شرایط مصوب
              </Button>
              {offered && (
                <>
                  <p className="whitespace-pre-wrap">
                    نسخه {offered.version} · {offered.text}
                  </p>
                  <Button
                    type="button"
                    onClick={() =>
                      onChange({ ...next, cancellationPolicy: offered })
                    }
                  >
                    ثبت پذیرش همین نسخه توسط مشتری
                  </Button>
                </>
              )}
              {policyError && <p role="status">{policyError}</p>}
            </>
          )}
        </fieldset>
      )}
      {next.plans.map((plan) => (
        <div
          key={plan.currencyCode}
          className="space-y-3 rounded-xl border p-3"
        >
          <p>
            مبلغ قرارداد ·{' '}
            <bdi>
              {formatSalesMoney(
                totals.find((t) => t.currencyCode === plan.currencyCode)!
                  .amount,
              )}{' '}
              {plan.currencyCode}
            </bdi>
          </p>
          <label className="grid gap-1">
            {terms.mode === 'FULL_PAYMENT'
              ? 'مبلغ پرداخت یکجا'
              : 'پیش‌پرداخت توافق‌شده'}
            <MoneyInput
              value={plan.downPayment}
              readOnly={terms.mode === 'FULL_PAYMENT'}
              onValueChange={(downPayment) =>
                changePlan(plan.currencyCode, { downPayment })
              }
            />
          </label>
          {terms.mode === 'DEPOSIT' && (
            <label className="grid gap-1">
              موعد توافقی تسویه مانده
              <SalesDatePicker
                value={plan.balanceDueAt ?? ''}
                onChange={(balanceDueAt) =>
                  changePlan(plan.currencyCode, { balanceDueAt })
                }
              />
            </label>
          )}
          {terms.mode === 'INSTALLMENTS' && (
            <>
              {plan.installments.map((row, index) => (
                <div className="flex flex-wrap items-end gap-2" key={index}>
                  <label>
                    مبلغ قسط {index + 1}
                    <MoneyInput
                      value={row.amount}
                      onValueChange={(amount) =>
                        changePlan(plan.currencyCode, {
                          installments: plan.installments.map((p, i) =>
                            i === index ? { ...p, amount } : p,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    سررسید
                    <SalesDatePicker
                      value={row.dueAt}
                      onChange={(dueAt) =>
                        changePlan(plan.currencyCode, {
                          installments: plan.installments.map((p, i) =>
                            i === index ? { ...p, dueAt } : p,
                          ),
                        })
                      }
                    />
                  </label>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      changePlan(plan.currencyCode, {
                        installments: plan.installments.filter(
                          (_, i) => i !== index,
                        ),
                      })
                    }
                  >
                    حذف قسط
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="secondary"
                disabled={plan.installments.length >= 120}
                onClick={() =>
                  changePlan(plan.currencyCode, {
                    installments: [
                      ...plan.installments,
                      { amount: '', dueAt: '' },
                    ],
                  })
                }
              >
                افزودن قسط
              </Button>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
