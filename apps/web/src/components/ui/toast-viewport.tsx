'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-react';
import { useUiTranslation } from '@/i18n/locale-context';
import {
  addToast,
  subscribeToToasts,
  type ToastMessage,
  type VisibleToast,
} from './toast';
import styles from './toast.module.css';

const icons = {
  success: CircleCheck,
  error: CircleX,
  warning: TriangleAlert,
  info: Info,
};
const durations = { success: 5_000, info: 5_000, warning: 8_000, error: 8_000 };

export function ToastCard({
  message,
  onDismiss,
}: {
  message: ToastMessage;
  onDismiss: () => void;
}) {
  const t = useUiTranslation();
  const { tone, title, description, label } = message;
  const Icon = message.icon ?? icons[tone];
  const duration = message.durationMs ?? durations[tone];
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden,
  );
  const paused = hovered || focused || hidden;
  const remaining = useRef(duration);
  const dismiss = useRef(onDismiss);

  useEffect(() => {
    dismiss.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    if (paused || duration === 0) return;
    const start = performance.now();
    const timer = window.setTimeout(() => dismiss.current(), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(
        0,
        remaining.current - (performance.now() - start),
      );
    };
  }, [paused, duration]);

  return (
    <aside
      className={styles.notice}
      data-erp-toast={tone}
      data-paused={paused}
      style={{ '--toast-duration': `${duration}ms` } as CSSProperties}
      aria-label={t(label ?? title)}
      onPointerEnter={(event) => setHovered(event.pointerType === 'mouse')}
      onPointerLeave={() => setHovered(false)}
      onPointerCancel={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={() => setFocused(false)}
    >
      <div
        className={styles.message}
        role={tone === 'error' ? 'alert' : 'status'}
        aria-live={tone === 'error' ? 'assertive' : 'polite'}
        aria-atomic="true"
      >
        <span className={styles.icon}>
          <Icon aria-hidden="true" size={22} />
        </span>
        <div className={styles.copy}>
          <p className={styles.title}>{t(title)}</p>
          <p className={styles.description}>{t(description)}</p>
        </div>
      </div>
      <button
        type="button"
        className={styles.close}
        aria-label={t('بستن اعلان')}
        onClick={onDismiss}
      >
        {duration !== 0 && (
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
            />
          </svg>
        )}
        <X aria-hidden="true" size={16} />
      </button>
    </aside>
  );
}

function ToastStack({
  items,
  dismiss,
}: {
  items: VisibleToast[];
  dismiss: (id: number) => void;
}) {
  const stack = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = stack.current;
    if (!element) return;
    const sidebar = document.querySelector<HTMLElement>('[data-nora-sidebar]');
    const header = document.querySelector<HTMLElement>('[data-erp-header]');
    const update = () => {
      element.style.setProperty(
        '--toast-sidebar',
        `${sidebar?.offsetWidth ?? 0}px`,
      );
      element.style.setProperty(
        '--toast-header',
        `${header?.offsetHeight ?? 56}px`,
      );
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    if (sidebar) observer.observe(sidebar);
    if (header) observer.observe(header);
    return () => observer.disconnect();
  }, []);
  return createPortal(
    <div className={styles.stack} ref={stack}>
      {items.map((item) => (
        <ToastCard
          key={item.id}
          message={item}
          onDismiss={() => {
            item.onDismiss?.();
            dismiss(item.id);
          }}
        />
      ))}
    </div>,
    document.body,
  );
}

export function ToastViewport() {
  const [items, setItems] = useState<VisibleToast[]>([]);
  const nextId = useRef(0);
  useEffect(
    () =>
      subscribeToToasts((message) => {
        const item = { ...message, id: ++nextId.current };
        setItems((current) => addToast(current, item));
      }),
    [],
  );
  if (!items.length) return null;
  return (
    <ToastStack
      items={items}
      dismiss={(id) =>
        setItems((current) => current.filter((item) => item.id !== id))
      }
    />
  );
}
