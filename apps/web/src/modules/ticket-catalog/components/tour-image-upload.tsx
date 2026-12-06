'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Button, Input } from '@/components/ui';
import { documentsApi } from '@/modules/documents/api/client';
import { tourImageForm } from '../model/tour-image-upload';

export function TourImageUpload({
  branchId,
  documentId,
  onChange,
  onBusyChange,
}: {
  branchId: string;
  documentId?: string | undefined;
  onChange: (id: string | undefined) => void;
  onBusyChange?: ((busy: boolean) => void) | undefined;
}) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState('');
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  const picker = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const changed = useRef(onChange);
  useEffect(() => {
    changed.current = onChange;
  }, [onChange]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    let url = '';
    const source = file
      ? Promise.resolve({ blob: file })
      : documentId
        ? documentsApi.preview(documentId, undefined, abort.signal)
        : Promise.resolve(null);
    void source
      .then((result) => {
        if (abort.signal.aborted) return;
        if (!result) {
          setPreview('');
          return;
        }
        url = URL.createObjectURL(result.blob);
        setPreview(url);
      })
      .catch(() => {
        if (!abort.signal.aborted) setPreview('');
      });
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, documentId]);
  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const { data } = await documentsApi.detail(pending);
        if (cancelled) return;
        if (
          data.type.domain !== 'BRAND' ||
          data.branchId !== branchId ||
          data.archiveStatus !== 'ACTIVE' ||
          data.requiresStepUpVerification ||
          !['PUBLIC', 'INTERNAL'].includes(data.confidentiality) ||
          !['image/png', 'image/jpeg'].includes(
            data.currentVersion.detectedMimeType,
          )
        )
          throw new Error('این تصویر قابل استفاده برای تور نیست.');
        if (
          data.currentVersion.scanStatus === 'CLEAN' &&
          data.capabilities.viewFile
        ) {
          changed.current(data.id);
          setPending('');
          setBusy(false);
          return;
        }
        if (
          ['INFECTED', 'SCAN_FAILED', 'QUARANTINED'].includes(
            data.currentVersion.scanStatus,
          )
        )
          throw new Error('آماده‌سازی تصویر انجام نشد؛ عکس دیگری انتخاب کنید.');
        if (++attempts >= 30)
          throw new Error(
            'آماده‌سازی تصویر طول کشید؛ چند لحظه بعد دوباره بررسی کنید.',
          );
        timer = setTimeout(() => void check(), 2000);
      } catch (reason) {
        if (!cancelled) {
          setError(
            reason instanceof Error
              ? reason.message
              : 'آماده‌سازی تصویر ناموفق بود.',
          );
          setBusy(false);
          setFile(undefined);
        }
      }
    }
    void check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pending, branchId, retry]);
  async function upload(selected: File) {
    setFile(undefined);
    setError('');
    setBusy(true);
    setPending('');
    try {
      const { data: options } = await documentsApi.options();
      const form = tourImageForm(selected, branchId, options);
      if (!active.current) return;
      setFile(selected);
      const { data } = await documentsApi.upload(form);
      if (active.current) setPending(data.id);
    } catch (reason) {
      if (active.current) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'بارگذاری تصویر ناموفق بود.',
        );
        setBusy(false);
        setFile(undefined);
      }
    }
  }
  return (
    <div className="space-y-3 rounded-xl border border-dashed p-4">
      <p className="text-sm text-muted-foreground">
        عکس تور را انتخاب کنید؛ پس از ذخیرهٔ تور، این تصویر برای انتشار در
        سایت‌ها استفاده می‌شود.
      </p>
      {preview && (
        <div className="flex justify-center rounded-lg bg-muted p-2">
          <Image
            unoptimized
            width={640}
            height={400}
            src={preview}
            alt="پیش‌نمایش تصویر تور"
            className="max-h-40 max-w-full rounded-lg object-contain"
          />
        </div>
      )}
      <Input
        ref={picker}
        className="sr-only"
        aria-label="بارگذاری تصویر تور"
        type="file"
        accept="image/png,image/jpeg"
        disabled={!branchId || busy}
        onChange={(event) => {
          const selected = event.target.files?.[0];
          event.target.value = '';
          if (selected) void upload(selected);
        }}
      />
      <Button
        type="button"
        variant="outline"
        disabled={!branchId || busy}
        onClick={() => picker.current?.click()}
      >
        {documentId ? 'تعویض تصویر تور' : 'بارگذاری تصویر تور'}
      </Button>
      {busy && (
        <p role="status" className="text-sm">
          در حال آماده‌سازی تصویر…
        </p>
      )}
      {documentId && !busy && !error && (
        <p role="status" className="text-sm text-emerald-700">
          تصویر تور آماده است؛ تغییرات تور را ذخیره کنید.
        </p>
      )}
      {documentId && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setFile(undefined);
            setPending('');
            setError('');
            onChange(undefined);
          }}
        >
          حذف تصویر از تعریف تور
        </Button>
      )}
      {pending && !busy && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setError('');
            setBusy(true);
            setRetry((n) => n + 1);
          }}
        >
          بررسی دوباره تصویر
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
