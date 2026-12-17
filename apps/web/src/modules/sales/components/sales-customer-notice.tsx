'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { SearchX, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useUiTranslation } from '@/i18n/locale-context';
import styles from './sales-customer-notice.module.css';

export const CUSTOMER_NOTICE_DURATION = 10_000;

export function SalesCustomerNotice({ onDismiss }: { onDismiss: () => void }) {
  const t = useUiTranslation();
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  const remaining = useRef(CUSTOMER_NOTICE_DURATION);
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  }, [onDismiss]);
  useEffect(() => {
    const sidebar = document.querySelector<HTMLElement>('[data-nora-sidebar]');
    const header = sidebar?.parentElement?.querySelector('header');
    const update = () => {
      const sidebarRect = sidebar?.getBoundingClientRect();
      const rtl = document.documentElement.dir !== 'ltr';
      const side = sidebarRect?.width ? sidebarRect.width + 16 : 16;
      setPosition({
        top: (header?.getBoundingClientRect().bottom ?? 56) + 12,
        [rtl ? 'right' : 'left']: side,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    if (sidebar) observer.observe(sidebar);
    if (header) observer.observe(header);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);
  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(() => dismiss.current(), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(
        0,
        remaining.current - (Date.now() - started),
      );
    };
  }, [paused]);
  if (!position) return null;
  return createPortal(
    <aside
      className={styles.notice}
      style={position}
      aria-label={t('اعلان جست‌وجوی مشتری')}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false);
      }}
    >
      <div
        className={styles.message}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className={styles.icon}>
          <SearchX aria-hidden="true" size={22} />
        </span>
        <div>
          <p className={styles.title}>{t('مشتری پیدا نشد')}</p>
          <p className={styles.description}>
            {t(
              'مشتری‌ای با این نام ثبت نشده است. نام را بررسی کنید یا مشخصات مشتری جدید را در فرم وارد کنید.',
            )}
          </p>
        </div>
      </div>
      <button
        type="button"
        className={styles.close}
        aria-label={t('بستن اعلان')}
        onClick={onDismiss}
      >
        <svg
          className={styles.countdown}
          viewBox="0 0 44 44"
          aria-hidden="true"
        >
          <circle className={styles.track} cx="22" cy="22" r="18" />
          <circle
            className={styles.progress}
            cx="22"
            cy="22"
            r="18"
            pathLength="1"
            style={{ animationPlayState: paused ? 'paused' : 'running' }}
          />
        </svg>
        <X aria-hidden="true" size={16} />
      </button>
    </aside>,
    document.body,
  );
}
