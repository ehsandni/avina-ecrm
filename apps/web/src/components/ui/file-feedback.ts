import { showActionFailure, showToast } from './toast';

export async function copyLink(link: string) {
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    showToast({
      key: 'کپی پیوند',
      tone: 'warning',
      title: 'پیوند کپی نشد',
      description: 'پیوند را انتخاب و به‌صورت دستی کپی کنید.',
    });
    return false;
  }
  showToast({
    key: 'کپی پیوند',
    tone: 'success',
    title: 'پیوند کپی شد',
    description: 'اکنون می‌توانید آن را در محل دلخواه جای‌گذاری کنید.',
  });
  return true;
}

export function documentUploaded() {
  showToast({
    key: 'بارگذاری سند',
    tone: 'success',
    title: 'سند ثبت شد',
    description: 'وضعیت بررسی فایل را در جزئیات سند ببینید.',
  });
}

/** Native links have no completion callback. Only acknowledge the request. */
export function downloadRequested(action: string) {
  showToast({
    key: action,
    tone: 'info',
    title: action,
    description: 'درخواست دریافت فایل به مرورگر فرستاده شد.',
  });
}

export function downloadStarted(action?: string) {
  showToast({
    key: action ?? 'دریافت فایل',
    tone: 'success',
    title: action ?? 'فایل آماده شد',
    description: 'دانلود فایل در مرورگر آغاز شد.',
  });
}

export function downloadFailed(action?: string, reason?: unknown) {
  if (reason instanceof Error && reason.name === 'AbortError') return;
  if (
    reason &&
    typeof reason === 'object' &&
    'status' in reason &&
    (reason.status === 401 || reason.status === 403 || reason.status === 404)
  )
    return showActionFailure(action ?? 'دریافت فایل', reason);
  showToast({
    key: action ?? 'دریافت فایل',
    tone: 'error',
    title: action ?? 'دریافت فایل ناموفق بود',
    description: 'فایل دریافت نشد. دوباره تلاش کنید.',
  });
}

/** Call only for a complete download, after file validation and handoff to the browser. */
export async function withDownloadFeedback<T>(
  download: Promise<T>,
  action?: string,
): Promise<T> {
  try {
    const result = await download;
    downloadStarted(action);
    return result;
  } catch (reason) {
    downloadFailed(action, reason);
    throw reason;
  }
}

/** Synchronous, local generation such as blank spreadsheet templates. */
export function downloadLocalFile(
  action: string,
  save: () => void,
  failure: 'handled' | 'rethrow' = 'handled',
) {
  try {
    save();
    downloadStarted(action);
  } catch (reason) {
    downloadFailed(action, reason);
    if (failure === 'rethrow') throw reason;
  }
}

/** Give one result for a workbook, even when each row needed several requests. */
export function reportWorkbookImport(rows: readonly { result?: string }[]) {
  const allCreated =
    rows.length > 0 && rows.every((row) => row.result === 'created');
  const failed = rows.some((row) => row.result === 'failed');
  showToast({
    key: 'ورود گروهی اطلاعات',
    title: failed ? 'ورود اطلاعات متوقف شد' : 'ورود گروهی اطلاعات',
    tone: allCreated ? 'success' : 'warning',
    description: allCreated
      ? 'همه ردیف‌ها با موفقیت ثبت شدند.'
      : 'نتیجه هر ردیف را پیش از اقدام بعدی در جدول بررسی کنید.',
  });
}
