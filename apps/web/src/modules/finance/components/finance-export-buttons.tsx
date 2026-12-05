'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { useAccessActor } from '@/modules/iam/access-context';
import { AccountingButton as Button } from './accounting-operations';
import { exportAccountingRows } from '../accounting-view-export';

type ExportProps = {
  load: (isCurrent: () => boolean) => Promise<string[][]>;
  xlsxLabel?: string;
  pdfLabel?: string;
};

export function FinanceExportButtons(props: ExportProps) {
  const actor = useAccessActor()?.userId;
  return <ExportActions key={actor} {...props} />;
}

function ExportActions({
  load,
  xlsxLabel = 'اکسل کامل',
  pdfLabel = 'PDF کامل',
}: ExportProps) {
  const current = useRef<object | null>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => {
    current.current = {};
    return () => {
      current.current = null;
    };
  }, []);
  const save = async (format: 'xlsx' | 'pdf') => {
    if (inFlight.current) return;
    const request = current.current;
    const isCurrent = () => !!request && current.current === request;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const rows = await load(isCurrent);
      if (!isCurrent()) return;
      const file = await exportAccountingRows(rows, format, isCurrent);
      window.setTimeout(() => URL.revokeObjectURL(file.url), 60000);
    } catch (e) {
      if (isCurrent())
        setError(e instanceof Error ? e.message : 'خروجی تهیه نشد.');
    } finally {
      if (isCurrent()) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  };
  return (
    <div className="flex items-center gap-2">
      <Button type="button" disabled={busy} onClick={() => save('xlsx')}>
        {xlsxLabel}
      </Button>
      <Button type="button" disabled={busy} onClick={() => save('pdf')}>
        {pdfLabel}
      </Button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
