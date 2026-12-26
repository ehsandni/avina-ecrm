import type { ToastMessage } from '@/components/ui/toast';

export function dailyBatchTitle(action: string) {
  if (action === 'daily-run') return 'اجرای ثبت روزانه';
  if (action === 'daily-finalize') return 'تأیید نهایی سند روزانه';
}

// A successful HTTP exchange may describe a blocked, partial or replayed batch.
// Keep journal identifiers and the detailed accounting reason in the panel.
export function dailyBatchResult(title: string, result: unknown): ToastMessage {
  const message = (tone: ToastMessage['tone'], description: string) => ({
    title,
    key: title,
    tone,
    description,
  });
  const batch = result as {
    state?: string;
    failed?: number;
    alreadyPosted?: number;
    retry?: boolean;
    posted?: number;
  } | null;
  switch (batch?.state) {
    case 'BLOCKED':
      return message(
        'warning',
        'ثبت متوقف شد. علت را در کارتابل خطاها بررسی کنید.',
      );
    case 'ERROR':
      return message(
        'error',
        'ثبت انجام نشد. جزئیات را در کارتابل خطاها ببینید.',
      );
    case 'DEFERRED':
      return batch.failed
        ? message(
            'warning',
            'بخشی از ردیف‌ها متوقف شد. بقیه به نوبت بعد منتقل شدند.',
          )
        : message('info', 'پردازش به نوبت بعد منتقل شد.');
    case 'EMPTY':
      return message('info', 'عملیاتی برای ثبت در این نوبت وجود ندارد.');
    case 'NO_ENTRY':
      return message('info', 'طبق قاعده، سندی برای این نوبت ایجاد نشد.');
    case 'RUNNING':
      return message('info', 'پردازش این دسته در حال انجام است.');
    case 'PREPARED':
      return batch.failed
        ? message(
            'warning',
            'بخشی از ردیف‌ها آماده شد. پیش از تأیید، خطاها را بررسی کنید.',
          )
        : message('info', 'سند آماده شد و در انتظار تأیید نهایی است.');
    case 'POSTED':
      if (batch.failed)
        return message(
          'warning',
          'بخشی از ردیف‌ها ثبت شد. ردیف‌های ناموفق را در کارتابل بررسی کنید.',
        );
      return batch.alreadyPosted || (batch.retry && batch.posted === 0)
        ? message('info', 'این سند قبلاً ثبت قطعی شده است.')
        : message('success', 'سند روزانه ثبت قطعی شد.');
    default:
      return message(
        'warning',
        'وضعیت نهایی مشخص نیست. پیش از تکرار، کارتابل را بررسی کنید.',
      );
  }
}
