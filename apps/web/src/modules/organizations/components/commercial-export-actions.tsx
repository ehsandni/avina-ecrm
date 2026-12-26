'use client';
import { downloadStarted, downloadFailed } from '@/components/ui/file-feedback';
import { useEffect, useRef, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { downloadOrganizationFile } from '../model/organization-download';
import {
  commercialWorkbookRows,
  type CommercialReport,
} from '../model/commercial-export';

export function CommercialExportActions({
  disabled,
  loadReport,
}: {
  disabled: boolean;
  loadReport: (isCurrent: () => boolean) => Promise<CommercialReport>;
}) {
  const alive = useRef(true);
  const running = useRef(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function download(format: 'pdf' | 'xlsx') {
    if (disabled || running.current) return;
    running.current = true;
    setBusy(format);
    setError('');
    try {
      const report = await loadReport(() => alive.current);
      report.context.push(
        `زمان گزارش: ${new Date().toLocaleString('fa-IR', { timeZone: 'Asia/Tehran' })}`,
      );
      let bytes: Uint8Array;
      if (format === 'pdf') {
        const { commercialPdf } = await import('../model/commercial-pdf');
        bytes = await commercialPdf(report);
      } else {
        const { createOrganizationXlsx } =
          await import('../model/organization-xlsx');
        bytes = createOrganizationXlsx(commercialWorkbookRows(report));
      }
      if (!alive.current) return;
      downloadOrganizationFile(
        `نورا-${report.title}-${new Date().toISOString().slice(0, 10)}.${format}`,
        new Blob([new Uint8Array(bytes)], {
          type:
            format === 'pdf'
              ? 'application/pdf'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      downloadStarted('خروجی گزارش تجاری');
    } catch (caught) {
      if (!alive.current) return;
      downloadFailed('خروجی گزارش تجاری', caught);
      setError(
        caught instanceof Error ? caught.message : 'ساخت خروجی ناموفق بود.',
      );
    } finally {
      running.current = false;
      if (alive.current) setBusy('');
    }
  }
  return (
    <div
      className="commercial-export-actions"
      aria-label="خروجی اطلاعات فیلترشده"
    >
      <button
        className="btn small"
        aria-label="خروجی Excel"
        title="خروجی Excel"
        disabled={disabled || !!busy}
        onClick={() => void download('xlsx')}
      >
        <Download size={16} />
        {busy === 'xlsx' ? 'در حال ساخت…' : 'Excel'}
      </button>
      <button
        className="btn small"
        aria-label="خروجی PDF"
        title="خروجی PDF"
        disabled={disabled || !!busy}
        onClick={() => void download('pdf')}
      >
        <FileText size={16} />
        {busy === 'pdf' ? 'در حال ساخت…' : 'PDF'}
      </button>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
