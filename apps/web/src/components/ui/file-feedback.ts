import { showToast } from './toast';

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

export function downloadStarted() {
  showToast({
    key: 'دریافت فایل',
    tone: 'success',
    title: 'فایل آماده شد',
    description: 'دانلود فایل در مرورگر آغاز شد.',
  });
}

export function downloadFailed() {
  showToast({
    key: 'دریافت فایل',
    tone: 'error',
    title: 'دریافت فایل ناموفق بود',
    description: 'فایل دریافت نشد. دوباره تلاش کنید.',
  });
}

/** Call only for a complete download, after file validation and handoff to the browser. */
export async function withDownloadFeedback<T>(
  download: Promise<T>,
): Promise<T> {
  try {
    const result = await download;
    downloadStarted();
    return result;
  } catch (reason) {
    if (!(reason instanceof Error && reason.name === 'AbortError'))
      downloadFailed();
    throw reason;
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
