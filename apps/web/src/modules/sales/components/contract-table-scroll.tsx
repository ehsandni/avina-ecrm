'use client';
import { useEffect, useRef, type ReactNode } from 'react';

import styles from './contract-table-scroll.module.css';

export const contractHeadings = {
  number: 'شماره',
  customer: 'مشتری',
  seller: 'فروشنده',
  forecast: 'پیش‌بینی سود',
  actual: 'سود',
  phone: 'شماره تلفن مشتری',
  route: 'مسیر',
  created: 'تاریخ بستن قرارداد',
  outbound: 'تاریخ رفت',
  returning: 'تاریخ برگشت',
  services: 'مسافران و خدمات',
  status: 'وضعیت',
  settlement: 'تسویه',
  amount: 'مبلغ کل',
  outstanding: 'مانده',
  updated: 'آخرین تغییر',
  actions: 'عملیات',
} as const;

export function visibleContractHeadings(showProfit: boolean) {
  return Object.entries(contractHeadings)
    .filter(([key]) => showProfit || (key !== 'forecast' && key !== 'actual'))
    .map(([, heading]) => heading);
}

export function ContractCell({
  column,
  children,
  ...props
}: React.ComponentPropsWithoutRef<'td'> & {
  column: keyof typeof contractHeadings;
}) {
  return (
    <td {...props} data-contract-column={column}>
      <span className={styles.label} aria-hidden="true">
        {contractHeadings[column]}
      </span>
      {children}
    </td>
  );
}

export function ContractTableScroll({ children }: { children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const upper = top.current,
      lower = bottom.current;
    if (!upper || !lower) return;
    const measure = () => {
      const spacer = upper.firstElementChild as HTMLElement | null;
      if (spacer) spacer.style.width = lower.scrollWidth + 'px';
      upper.scrollLeft = lower.scrollLeft;
    };
    const syncTop = () => {
      if (lower.scrollLeft !== upper.scrollLeft)
        lower.scrollLeft = upper.scrollLeft;
    };
    const syncBottom = () => {
      if (upper.scrollLeft !== lower.scrollLeft)
        upper.scrollLeft = lower.scrollLeft;
    };
    upper.addEventListener('scroll', syncTop, { passive: true });
    lower.addEventListener('scroll', syncBottom, { passive: true });
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(measure);
    observer?.observe(lower);
    if (lower.firstElementChild) observer?.observe(lower.firstElementChild);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      upper.removeEventListener('scroll', syncTop);
      lower.removeEventListener('scroll', syncBottom);
    };
  }, []);
  return (
    <>
      <div
        ref={top}
        dir="rtl"
        className={`${styles.topScroll} h-5 overflow-x-auto overflow-y-hidden border-b border-border`}
        role="region"
        aria-label="اسکرول افقی بالای جدول قراردادها"
        tabIndex={0}
      >
        <div style={{ width: 0, height: 1 }} />
      </div>
      <div
        ref={bottom}
        dir="rtl"
        className={styles.list}
        role="region"
        aria-label="جدول قراردادها و اسکرول افقی پایین"
        tabIndex={0}
      >
        {children}
      </div>
    </>
  );
}
