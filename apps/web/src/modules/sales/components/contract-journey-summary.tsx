'use client';

import {
  ChevronDown,
  ArrowLeft,
  UsersRound,
  PencilLine,
  ClipboardList,
} from 'lucide-react';
import { useDisplayLanguage, useUiTranslation } from '@/i18n/locale-context';
import { Button } from '@/components/ui/button';
import { formatSalesMoney } from '@/components/ui/money-input';
import { currencySymbol } from '@/lib/currency-symbol';
import {
  salesAdditionalServices,
  salesDirections,
  salesPassengerCounts,
  salesTravelDate,
  type SalesFormState,
} from '../model/sales-form';
import type { SalesReferences } from '../api/reference-refresh';
import styles from './contract-form-design.module.css';

const labels = {
  FLIGHT: 'بلیط پرواز',
  HOTEL: 'هتل',
  TRANSFER: 'ترانسفر',
  TRAIN: 'قطار',
  BUS: 'اتوبوس',
  VISA: 'ویزا',
  INSURANCE: 'بیمه',
  TOUR: 'تور',
  OTHER: 'سایر',
  CIP: 'CIP',
} as const;

export function ContractJourneySummary({
  state,
  references,
  step,
  buyerName,
  onEdit,
  busy = false,
}: {
  state: SalesFormState;
  references: SalesReferences;
  step: number;
  buyerName?: string;
  onEdit: () => void;
  busy?: boolean;
}) {
  const t = useUiTranslation();
  const language = useDisplayLanguage();
  const count = salesPassengerCounts(state);
  const number = (value: number) =>
    value.toLocaleString(language === 'en' ? 'en-US' : 'fa-IR');
  const origin =
    references.cities.find((city) => city.id === state.originId)?.name ||
    t('مبدأ');
  const destination =
    references.cities.find((city) => city.id === state.destinationId)?.name ||
    t('مقصد');
  const selected: string[] = [
    ...state.serviceKinds
      .filter((kind) => kind !== 'TOUR')
      .map((kind) => labels[kind]),
    ...(state.additionalServices ?? []).map(
      (role) => salesAdditionalServices[role],
    ),
  ];
  const date = state.serviceKinds.length
    ? state.tour?.startsOn || salesTravelDate(state)
    : '';
  const prices =
    state.contractPrices?.filter((price) => price.amount.trim()) ?? [];
  const body = (
    <>
      <div className={styles.journeyRoute}>
        {(state.serviceKinds.includes('FLIGHT')
          ? salesDirections(state, 'FLIGHT')
          : ['OUTBOUND']
        ).map((direction) => (
          <div className={styles.routeLeg} key={direction}>
            <span className={styles.routeDirection}>
              {state.serviceKinds.includes('FLIGHT')
                ? direction === 'RETURN'
                  ? 'برگشت'
                  : 'رفت'
                : 'مسیر سفر'}
            </span>
            <div className={styles.routeEndpoints}>
              <div>
                <small>مبدأ</small>
                <strong>{direction === 'RETURN' ? destination : origin}</strong>
              </div>
              <ArrowLeft size={17} aria-hidden="true" />
              <div>
                <small>مقصد</small>
                <strong>{direction === 'RETURN' ? origin : destination}</strong>
              </div>
            </div>
          </div>
        ))}
      </div>
      <dl className={styles.facts}>
        <div>
          <dt>طرف حساب</dt>
          <dd>{buyerName || state.customerName || t('هنوز مشخص نشده')}</dd>
        </div>
        <div>
          <dt>تاریخ سفر</dt>
          <dd>{date ? <bdi>{date}</bdi> : t('پس از انتخاب خدمات')}</dd>
        </div>
        <div>
          <dt>مسافران</dt>
          <dd>{t('{count} نفر').replace('{count}', number(count.total))}</dd>
        </div>
      </dl>
      <div className={styles.summaryServices}>
        <h3>خدمات انتخابی</h3>
        {state.tour ? (
          <p className={styles.packageName}>{state.tour.package.name}</p>
        ) : null}
        {selected.length ? (
          <ul>
            {selected.map((label, index) => (
              <li key={index}>{label}</li>
            ))}
          </ul>
        ) : (
          <p>
            {state.serviceKinds.includes('TOUR')
              ? t('در انتظار انتخاب تور')
              : t('خدمات سفر را انتخاب کنید')}
          </p>
        )}
      </div>
      <div className={styles.summaryPrice}>
        <h3>مبالغ قرارداد</h3>
        {prices.length ? (
          <p className={styles.summaryAmounts} dir="ltr">
            {prices.map((price, index) => (
              <span className={styles.priceTerm} key={index}>
                {index > 0 ? <span className={styles.pricePlus}>+</span> : null}
                <bdi>{formatSalesMoney(price.amount)}</bdi>
                <span
                  className={styles.priceCurrency}
                  title={price.currencyCode}
                >
                  {currencySymbol(price.currencyCode)}
                </span>
              </span>
            ))}
          </p>
        ) : (
          <p className={styles.pricePending}>
            در مرحلهٔ قیمت و پرداخت تکمیل می‌شود.
          </p>
        )}
      </div>
      {step > 0 ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={onEdit}
          className={styles.editJourney}
        >
          <PencilLine aria-hidden="true" size={15} />
          ویرایش مسیر و خدمات
        </Button>
      ) : (
        <p className={styles.summaryNote}>
          خلاصه با تغییر اطلاعات فرم به‌روز می‌شود.
        </p>
      )}
    </>
  );
  return (
    <>
      <aside className={styles.journey} aria-label={t('خلاصهٔ سفر')}>
        <div className={styles.journeyHeading}>
          <ClipboardList aria-hidden="true" size={19} />
          <h2>خلاصهٔ سفر</h2>
        </div>
        {body}
      </aside>
      <details className={styles.mobileJourney}>
        <summary>
          <span>
            <UsersRound aria-hidden="true" size={17} />
            {origin}
            <span aria-hidden="true"> / </span>
            {destination}
          </span>
          <span>
            {t('{count} نفر').replace('{count}', number(count.total))}
            <ChevronDown aria-hidden="true" size={16} />
          </span>
        </summary>
        <div className={styles.mobileJourneyBody}>{body}</div>
      </details>
    </>
  );
}
