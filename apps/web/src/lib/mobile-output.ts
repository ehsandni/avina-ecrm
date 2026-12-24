import { showActionResult } from '@/components/ui/toast';
import '../../public/package-generator/mobile-output.js';
import { downloadStarted } from '@/components/ui/file-feedback';

export type OutputFile = { name: string; blob: Blob };

type MobileOutput = {
  available: () => boolean;
  open: (files: readonly OutputFile[]) => boolean;
};

/** Use the same on-device file picker as the standalone package generator. */
export function presentMobileOutput(getFiles: () => readonly OutputFile[]) {
  if (typeof window === 'undefined') return false;
  const output = (window as Window & { RubiMobileOutput?: MobileOutput })
    .RubiMobileOutput;
  return output?.available() && output.open(getFiles());
}

/** Present already authorized files. On desktop keep the normal download behavior. */
export function saveOutputFiles(
  files: readonly OutputFile[],
  feedback: { action?: string; defer?: boolean } = {},
) {
  if (!files.length) return;
  if (presentMobileOutput(() => files)) {
    if (!feedback.defer)
      showActionResult(
        feedback.action ?? 'فایل آماده شد',
        'روش ذخیره یا اشتراک فایل را انتخاب کنید.',
        'info',
      );
    return;
  }
  for (const { name, blob } of files) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    try {
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  }
  if (!feedback.defer) downloadStarted(feedback.action);
}
