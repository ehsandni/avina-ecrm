'use client';
import type { ReactNode } from 'react';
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
} from 'lucide-react';
import styles from './contract-service-details.module.css';
const icons = {
  FLIGHT: Plane,
  HOTEL: Building2,
  TRANSFER: CarFront,
  TRAIN: TrainFront,
  BUS: BusFront,
  VISA: BookUser,
  INSURANCE: ShieldCheck,
  TOUR: MapPinned,
  CITY_TOUR: MapPinned,
  TOUR_GUIDE: UsersRound,
};
export function ContractServiceDetailPanel({
  service,
  title,
  description,
  children,
  ariaLabel,
}: {
  service: string;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  ariaLabel?: string;
}) {
  const Icon = icons[service.split('-')[0] as keyof typeof icons] ?? Ellipsis;
  const id = `contract-detail-${service.toLowerCase()}`;
  return (
    <section
      className={styles.panel}
      data-contract-service={service}
      aria-labelledby={`${id}-title`}
      aria-label={ariaLabel}
    >
      <header className={styles.heading}>
        <span className={styles.icon}>
          <Icon size={20} aria-hidden="true" />
        </span>
        <div>
          <h3 id={`${id}-title`}>{title}</h3>
          {description ? <p>{description}</p> : null}
        </div>
      </header>
      <div className={styles.body}>{children}</div>
    </section>
  );
}
