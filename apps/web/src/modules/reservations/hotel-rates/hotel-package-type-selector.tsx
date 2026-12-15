'use client';

import { useId } from 'react';
import { Calculator, Hotel, Layers } from 'lucide-react';
import styles from './hotel-package-type-selector.module.css';

const packageTypes = [
  {
    value: 'regular',
    label: 'بسته عادی',
    description: 'ثبت نرخ شبانهٔ هتل',
    icon: Hotel,
  },
  {
    value: 'combined',
    label: 'بسته ترکیبی',
    description: 'ثبت نرخ هتل برای مسیر چندمقصدی',
    icon: Layers,
  },
  {
    value: 'total',
    label: 'بسته توتال',
    description: 'ثبت مبلغ هر نفر برای کل اقامت',
    icon: Calculator,
  },
] as const;

export type HotelPackageType = (typeof packageTypes)[number]['value'];

export function HotelPackageTypeSelector({
  value,
  onChange,
  disabled = false,
}: {
  value: HotelPackageType;
  onChange: (value: HotelPackageType) => void;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className={styles.group} disabled={disabled} dir="rtl">
      <legend>نوع بسته</legend>
      <div className={styles.options}>
        {packageTypes.map(
          ({ value: option, label, description, icon: Icon }) => (
            <label key={option} className={styles.option}>
              <span className={styles.icon}>
                <Icon size={20} aria-hidden="true" />
              </span>
              <span className={styles.copy}>
                <span className={styles.label} id={`${name}-${option}`}>
                  {label}
                </span>
                <span
                  className={styles.description}
                  id={`${name}-${option}-description`}
                >
                  {description}
                </span>
              </span>
              <input
                type="radio"
                name={name}
                value={option}
                checked={value === option}
                aria-labelledby={`${name}-${option}`}
                aria-describedby={`${name}-${option}-description`}
                onChange={() => onChange(option)}
              />
            </label>
          ),
        )}
      </div>
    </fieldset>
  );
}
