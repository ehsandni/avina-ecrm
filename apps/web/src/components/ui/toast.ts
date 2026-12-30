import type { LucideIcon } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastMessage {
  tone: ToastTone;
  title: string;
  description: string;
  icon?: LucideIcon;
  label?: string;
  /** Zero keeps a notice visible until its close button is pressed. */
  durationMs?: number;
  onDismiss?: () => void;
  /** A retry can replace a previous result even when its wording changes. */
  key?: string;
}

export type VisibleToast = ToastMessage & { id: number };

// Only the mounted ERP shell listens. Nothing is stored or replayed on login.
const listeners = new Set<(message: ToastMessage) => void>();

export function showToast(message: ToastMessage) {
  for (const listener of listeners) {
    try {
      listener(message);
    } catch {
      // A rendering failure must never turn a completed write into a retry.
    }
  }
}

/** Keep a stable key for retrying the same action. Pass only UI copy, never server text. */
export function showActionResult(
  title: string,
  description: string,
  tone: ToastTone = 'success',
) {
  showToast({ key: title, title, description, tone });
}

export function failureToast(title: string, status: number): ToastMessage {
  const key = title;
  if (status === 401)
    return {
      key,
      title,
      tone: 'error',
      description: 'نشست شما پایان یافته است. دوباره وارد شوید.',
    };
  if (status === 400 || status === 422)
    return {
      key,
      title,
      tone: 'warning',
      description: 'اطلاعات واردشده را بررسی و خطاهای فرم را برطرف کنید.',
    };
  if (status === 409 || status === 412)
    return {
      key,
      title,
      tone: 'warning',
      description: 'تغییرات ثبت نشد. آخرین وضعیت را بررسی کنید.',
    };
  if (status === 429)
    return {
      key,
      title,
      tone: 'warning',
      description: 'تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.',
    };
  const description =
    status === 403
      ? 'مجوز انجام این کار را ندارید.'
      : status === 404
        ? 'مورد انتخاب‌شده پیدا نشد. فهرست را تازه کنید.'
        : status === 413
          ? 'حجم فایل بیش از حد مجاز است.'
          : status === 0 || status === 408 || status >= 500
            ? 'نتیجه تأیید نشد. پیش از تلاش دوباره وضعیت را بررسی کنید.'
            : 'عملیات انجام نشد. جزئیات را در همین بخش بررسی کنید.';
  return { key, title, tone: 'error', description };
}

/** Details stay by the fields. Don't echo raw server messages or identifiers. */
export function showActionFailure(title: string, reason: unknown) {
  if (reason instanceof Error && reason.name === 'AbortError') return;
  const status =
    reason &&
    typeof reason === 'object' &&
    'status' in reason &&
    typeof reason.status === 'number'
      ? reason.status
      : 0;
  showToast(failureToast(title, status));
}

export function subscribeToToasts(listener: (message: ToastMessage) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function addToast(current: readonly VisibleToast[], next: VisibleToast) {
  const others = current.filter((item) =>
    next.key
      ? item.key !== next.key
      : item.title !== next.title || item.description !== next.description,
  );
  const persistent = [next, ...others].filter((item) => item.durationMs === 0);
  const transient = [next, ...others]
    .filter((item) => item.durationMs !== 0)
    .slice(0, 3);
  return [...persistent, ...transient];
}
