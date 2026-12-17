'use client';

import {
  Plane,
  Building2,
  CarFront,
  TrainFront,
  BusFront,
  BookUser,
  ShieldCheck,
  MapPinned,
  UsersRound,
  Ellipsis,
  Check,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { SalesServiceKind, SalesTicketDirection } from '@nora/contracts';
import { useUiTranslation } from '@/i18n/locale-context';
import { salesDirections, type SalesFormState } from '../model/sales-form';
import { isTourServiceSelection } from '../model/contract-service-selection';
import styles from './contract-service-cards.module.css';

const travel: readonly [SalesServiceKind, string, LucideIcon][] = [
  ['FLIGHT', 'بلیط پرواز', Plane],
  ['HOTEL', 'هتل', Building2],
  ['TRANSFER', 'ترانسفر', CarFront],
  ['TRAIN', 'قطار', TrainFront],
  ['BUS', 'اتوبوس', BusFront],
];
const extras = [
  ['VISA', 'ویزا', BookUser],
  ['INSURANCE', 'بیمه', ShieldCheck],
  ['CITY_TOUR', 'گشت شهری', MapPinned],
  ['TOUR_GUIDE', 'راهنما', UsersRound],
  ['OTHER', 'سایر', Ellipsis],
] as const;
type ServiceKey = SalesServiceKind | 'CITY_TOUR' | 'TOUR_GUIDE';

export function ContractServiceSelector({
  state,
  onToggle,
  onToggleAdditional,
  onToggleDirection,
}: {
  state: SalesFormState;
  onToggle: (kind: SalesServiceKind) => void;
  onToggleAdditional: (role: 'CITY_TOUR' | 'TOUR_GUIDE') => void;
  onToggleDirection: (
    kind: 'FLIGHT' | 'TRANSFER',
    direction: SalesTicketDirection,
  ) => void;
}) {
  const t = useUiTranslation();
  const tour = isTourServiceSelection(state);
  const selected = (key: ServiceKey) =>
    key === 'CITY_TOUR' || key === 'TOUR_GUIDE'
      ? Boolean(state.additionalServices?.includes(key))
      : state.serviceKinds.includes(key);
  const card = (key: ServiceKey, label: string, Icon: LucideIcon) => {
    const disabled =
      tour ||
      (state.serviceKinds.includes('FLIGHT') &&
        (key === 'BUS' || key === 'TRAIN'));
    return (
      <button
        key={key}
        type="button"
        role="checkbox"
        aria-label={t(label)}
        aria-checked={selected(key)}
        disabled={disabled}
        aria-describedby={tour ? 'contract-tour-selection-help' : undefined}
        className={`${styles.card} ${selected(key) ? styles.selected : ''}`}
        {...(key === 'FLIGHT'
          ? {
              'aria-expanded': selected(key) && !tour,
              'aria-controls':
                selected(key) && !tour ? 'sales-directions-FLIGHT' : undefined,
            }
          : {})}
        onClick={() =>
          key === 'CITY_TOUR' || key === 'TOUR_GUIDE'
            ? onToggleAdditional(key)
            : onToggle(key)
        }
      >
        <Icon aria-hidden="true" className={styles.icon} />
        <span className={styles.label}>{label}</span>
        <span className={styles.check} aria-hidden="true">
          {selected(key) ? <Check size={13} /> : null}
        </span>
      </button>
    );
  };
  return (
    <section className={styles.panel} aria-labelledby="nora-contract-services">
      <div className={styles.heading}>
        <h2 id="nora-contract-services" tabIndex={-1}>
          خدمات قرارداد
        </h2>
        <span className={styles.badge}>
          {tour
            ? 'پکیج تور'
            : t('{count} خدمت انتخاب‌شده').replace(
                '{count}',
                String(
                  state.serviceKinds.length +
                    (state.additionalServices?.length ?? 0),
                ),
              )}
        </span>
      </div>
      <button
        type="button"
        role="checkbox"
        aria-label={t('تور')}
        aria-checked={tour}
        className={`${styles.tour} ${tour ? styles.selected : ''}`}
        onClick={() => onToggle('TOUR')}
        aria-describedby="contract-tour-selection-help"
      >
        <span className={styles.tourIcon}>
          <MapPinned aria-hidden="true" size={22} />
        </span>
        <span className={styles.tourText}>
          <span className={styles.tourTitle}>تور</span>
          <span className={styles.tourDescription}>
            پرواز و خدمات یکپارچهٔ پکیج
          </span>
        </span>
        <span className={styles.check} aria-hidden="true">
          {tour ? <Check size={13} /> : null}
        </span>
      </button>
      <p
        id="contract-tour-selection-help"
        className={styles.help}
        role="status"
      >
        {tour
          ? 'خدمات پکیج خودکار انتخاب می‌شوند. برای انتخاب خدمات مستقل، گزینهٔ تور را بردارید.'
          : 'تور آماده انتخاب کنید یا خدمات دلخواه را با هم ترکیب کنید.'}
      </p>
      <fieldset className={styles.group}>
        <legend>رفت‌وآمد و اقامت</legend>
        <div className={styles.services}>
          {travel.map(([key, label, Icon]) => card(key, label, Icon))}
        </div>
      </fieldset>
      {!tour && state.serviceKinds.includes('FLIGHT') ? (
        <fieldset id="sales-directions-FLIGHT" className={styles.directions}>
          <legend>مسیر پرواز</legend>
          {(['OUTBOUND', 'RETURN'] as const).map((direction) => (
            <label
              key={direction}
              data-direction={direction}
              className={styles.routeLane}
            >
              <input
                type="checkbox"
                checked={salesDirections(state, 'FLIGHT').includes(direction)}
                onChange={() => onToggleDirection('FLIGHT', direction)}
              />
              <span className={styles.routeName}>
                {direction === 'OUTBOUND' ? 'رفت' : 'برگشت'}
              </span>
              <span className={styles.routeTrack} aria-hidden="true">
                <span />
                <Plane size={15} />
              </span>
              <span className={styles.routeStatus} aria-hidden="true">
                <Check size={12} />
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
      <fieldset className={styles.group}>
        <legend>خدمات تکمیلی</legend>
        <div className={styles.services}>
          {extras
            .filter(
              ([key]) =>
                !state.legacyContract ||
                (key !== 'CITY_TOUR' && key !== 'TOUR_GUIDE'),
            )
            .map(([key, label, Icon]) => card(key, label, Icon))}
        </div>
      </fieldset>
    </section>
  );
}
