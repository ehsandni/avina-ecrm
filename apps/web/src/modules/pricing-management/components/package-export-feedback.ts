import type { ToastMessage } from '@/components/ui/toast';

const titles = new Map([
  ['package', 'خروجی پکیج'],
  ['gallery', 'خروجی گالری پکیج'],
  ['banner', 'خروجی بنر'],
  ['combo', 'خروجی بنر ترکیبی'],
  ['sticker', 'خروجی استیکر'],
  ['charter', 'خروجی اکسل چارتری'],
]);

/** Use only the export signal from this editor. No file names or child-frame text. */
export function packageExportFeedback(
  event: Pick<MessageEvent<unknown>, 'origin' | 'source' | 'data'>,
  frame: Window | null | undefined,
  origin: string,
): ToastMessage | undefined {
  if (!frame || event.source !== frame || event.origin !== origin) return;
  const data = event.data as {
    type?: unknown;
    kind?: unknown;
    ok?: unknown;
  } | null;
  if (
    data?.type !== 'rubi-package-export' ||
    typeof data.kind !== 'string' ||
    typeof data.ok !== 'boolean'
  )
    return;
  const title = titles.get(data.kind);
  if (!title) return;
  return {
    key: title,
    title,
    tone: data.ok ? 'success' : 'error',
    description: data.ok
      ? 'فایل خروجی آماده شد.'
      : 'خروجی ساخته نشد. تنظیمات را بررسی و دوباره تلاش کنید.',
  };
}
