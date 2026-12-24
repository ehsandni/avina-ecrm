'use client';
import { showActionFailure, showActionResult } from '@/components/ui/toast';
import { downloadFailed } from '@/components/ui/file-feedback';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { saveOutputFiles, type OutputFile } from '@/lib/mobile-output';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import {
  canCorrectInsurance,
  InsuranceCorrection,
  InsuranceRequirements,
} from '../insurance/correction';
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogTitle,
} from '@/components/ui/overlays';

type Summary = {
  selected?: boolean;
  canPrepare?: boolean;
  sandbox: boolean;
  total: number;
  ready: boolean;
  policies: {
    id: string | null;
    customerId: string;
    passengerName: string;
    ready: boolean;
    policyNumber: string | null;
    status: string;
    automatic?: boolean;
    error: string | null;
    sandbox: boolean;
  }[];
};
export async function insuranceResponse(path: string, method = 'GET') {
  const base = getPublicApiBaseUrl();
  if (!base) throw new Error('نشانی سرور تنظیم نشده است.');
  const send = () =>
    fetch(base + '/' + path, {
      method,
      credentials: 'include',
      cache: 'no-store',
    });
  let response = await send();
  if (response.status === 401 && (await refreshAuthenticatedSession(base)))
    response = await send();
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      typeof body.message === 'string'
        ? body.message
        : 'دریافت بیمه‌نامه ناموفق بود.',
    );
  }
  return response;
}
export async function downloadInsurancePolicies(
  path: string,
  policies: readonly { id: string }[],
  save: (blob: Blob, filename: string) => void,
) {
  // Fetch each protected PDF independently; an error never turns into a fake merged document.
  for (const policy of policies) {
    const response = await insuranceResponse(
      path + '/pdf/' + encodeURIComponent(policy.id),
    );
    if (!response.headers.get('content-type')?.includes('application/pdf'))
      throw new Error('دریافت بیمه‌نامه ناموفق بود.');
    save(await response.blob(), `sandbox-insurance-${policy.id}.pdf`);
  }
}
export function ReservationInsuranceDocuments({
  id,
  sales = false,
}: {
  id: string;
  sales?: boolean;
}) {
  const { data, error, busy, download, prepare, setRevision } =
    useInsuranceDocuments(id, sales);
  return (
    <section className="grid gap-3" dir="rtl">
      <p>حالت آزمایشی تراویس؛ نتیجهٔ آزمایش، بیمه‌نامهٔ واقعی مسافر نیست.</p>
      <InsuranceRequirements />
      {error && <p role="alert">{error}</p>}
      {!data ? (
        <p role="status">در حال دریافت اطلاعات…</p>
      ) : !data.total ? (
        <p>
          {data.selected
            ? 'بیمه در قرارداد ثبت شده است؛ در ویرایش اسامی مسافران، بیمه را به مسافر تخصیص دهید.'
            : 'بیمه برای این قرارداد انتخاب نشده است.'}
        </p>
      ) : (
        <>
          {!sales && data.canPrepare && (
            <label className="flex items-center gap-2 rounded-lg border border-border p-3">
              <input
                type="checkbox"
                checked={
                  data.policies.length > 0 &&
                  data.policies.every((p) => p.ready || p.automatic)
                }
                disabled={
                  busy ||
                  data.ready ||
                  data.policies.every((p) => p.ready || p.automatic)
                }
                onChange={(event) => {
                  if (event.target.checked) void prepare();
                }}
              />
              صدور خودکار بیمه
            </label>
          )}
          <p>
            <bdi dir="ltr" className="tabular-nums">
              {data.policies.filter((p) => p.status === 'ISSUED').length} /{' '}
              {data.total}
            </bdi>
          </p>
          {data.policies.map((p, index) => (
            <div
              key={p.customerId}
              className="grid min-w-0 gap-3 rounded-xl border p-3 [overflow-wrap:anywhere]"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <strong>{p.passengerName || <>مسافر {index + 1}</>}</strong>
                <bdi className="text-sm text-muted-foreground">
                  {p.policyNumber ?? 'در انتظار صدور'}
                </bdi>
              </div>
              {p.error && <p role="status">{p.error}</p>}
              {!sales &&
                data.canPrepare &&
                p.id &&
                canCorrectInsurance(p.status) && (
                  <InsuranceCorrection
                    policyId={p.id}
                    passengerName={p.passengerName}
                    saved={() => setRevision((value) => value + 1)}
                  />
                )}
              <Button
                variant="outline"
                className="w-full sm:w-fit"
                disabled={!p.ready || busy}
                onClick={() => p.id && void download(p.id)}
              >
                دانلود PDF بیمه‌نامه
              </Button>
            </div>
          ))}
          <Button
            disabled={!data.policies.some((p) => p.ready) || busy}
            onClick={() => void download()}
          >
            {busy ? 'در حال دریافت…' : 'دانلود همهٔ بیمه‌نامه‌ها'}
          </Button>
        </>
      )}
    </section>
  );
}
export function SalesInsuranceDocuments({
  contractId,
}: {
  contractId: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          بیمه‌نامه
        </Button>
      </DialogTrigger>
      <DialogContent dir="rtl">
        <DialogTitle>بیمه‌نامه‌های مسافران</DialogTitle>
        {open && <ReservationInsuranceDocuments id={contractId} sales />}
      </DialogContent>
    </Dialog>
  );
}

export function useInsuranceDocuments(
  id: string,
  sales: boolean,
  enabled = true,
) {
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const path = sales
    ? `sales/contracts/${encodeURIComponent(id)}/insurance`
    : `reservations/requests/${encodeURIComponent(id)}/insurance`;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = () =>
      void insuranceResponse(path)
        .then((r) => r.json())
        .then((value: Summary) => {
          if (live) {
            setData(value);
            setError('');
          }
        })
        .catch((e: unknown) => {
          if (live)
            setError(
              e instanceof Error ? e.message : 'دریافت بیمه‌نامه ناموفق بود.',
            );
        });
    load();
    const timer = setInterval(load, 10000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [path, revision, enabled]);
  async function download(policyId?: string) {
    setBusy(true);
    setError('');
    try {
      const selected =
        data?.policies.filter(
          (p): p is typeof p & { id: string } =>
            p.ready && p.id !== null && (!policyId || p.id === policyId),
        ) ?? [];
      if (!selected.length) {
        showActionResult(
          'دریافت بیمه‌نامه',
          'هنوز بیمه‌نامه‌ای برای دریافت آماده نیست.',
          'warning',
        );
        return;
      }
      const files: OutputFile[] = [];
      try {
        await downloadInsurancePolicies(path, selected, (blob, name) => {
          files.push({ blob, name });
        });
      } catch (reason) {
        if (!files.length) throw reason;
        // Keep the valid PDFs, but never announce the entire batch as complete.
        saveOutputFiles(files, { defer: true });
        showActionResult(
          'دریافت بیمه‌نامه',
          'فقط بخشی از فایل‌ها آماده شد. وضعیت بقیه را در فهرست بررسی کنید.',
          'warning',
        );
        setError(
          reason instanceof Error
            ? reason.message
            : 'دریافت بیمه‌نامه ناموفق بود.',
        );
        return;
      }
      saveOutputFiles(files, { action: 'دریافت بیمه‌نامه' });
    } catch (e) {
      downloadFailed('دریافت بیمه‌نامه', e);
      setError(e instanceof Error ? e.message : 'دریافت بیمه‌نامه ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }
  async function prepare() {
    setBusy(true);
    setError('');
    try {
      const response = await insuranceResponse(path + '/prepare', 'POST');
      const summary: Summary = await response.json();
      setData(summary);
      if (summary.ready && summary.total > 0) {
        showActionResult(
          'آماده‌سازی بیمه',
          'فایل‌های آزمایشی آماده دریافت هستند.',
        );
      } else if (
        summary.policies.some((policy) => !policy.ready && policy.automatic)
      ) {
        showActionResult(
          'آماده‌سازی بیمه',
          'درخواست آزمایشی ثبت شد. وضعیت هر مسافر را در فهرست بررسی کنید.',
          'info',
        );
      } else {
        showActionResult(
          'آماده‌سازی بیمه',
          'فایل‌ها آماده نیستند. جزئیات را در فهرست بررسی کنید.',
          'warning',
        );
      }
    } catch (e) {
      showActionFailure('آماده‌سازی بیمه', e);
      setError(e instanceof Error ? e.message : 'دریافت بیمه‌نامه ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }
  return { data, error, busy, download, prepare, setRevision };
}
