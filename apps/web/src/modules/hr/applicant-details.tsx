import { downloadRequested } from '@/components/ui/file-feedback';
import { useEffect, useState } from 'react';
import { getHrResource, type HrRecordDto } from '@nora/contracts';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/overlays';
import { documentsApi } from '../documents/api/client';
import labels from './applicant-field-labels.json';

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function Attachment({ id, photo = false }: { id: string; photo?: boolean }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  const title = photo ? 'عکس متقاضی' : 'رزومه';
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h3 className="font-bold">{title}</h3>
      {url ? (
        <>
          {photo ? (
            // The protected photo is fetched locally and displayed using a browser object URL.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={title} className="max-h-64 rounded-xl" />
          ) : (
            <iframe
              title="پیش‌نمایش رزومه"
              src={url}
              className="h-[55vh] w-full rounded-xl border"
            />
          )}
          <a
            className="text-primary underline"
            href={url}
            download={photo ? 'photo' : 'resume.pdf'}
            onClick={() =>
              downloadRequested(photo ? 'دریافت تصویر متقاضی' : 'دریافت رزومه')
            }
          >
            دانلود {title}
          </a>
        </>
      ) : (
        <button
          type="button"
          className="rounded-lg border px-4 py-2 text-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              const { blob } = await documentsApi.download(
                id,
                'مشاهده پیوست پرونده استخدام',
              );
              const signature = new Uint8Array(
                await blob.slice(0, 8).arrayBuffer(),
              );
              const mime = photo
                ? signature[0] === 137
                  ? 'image/png'
                  : 'image/jpeg'
                : 'application/pdf';
              setUrl(URL.createObjectURL(new Blob([blob], { type: mime })));
            } catch {
              setError('دریافت فایل انجام نشد. دسترسی به مدرک را بررسی کنید.');
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'در حال دریافت…' : 'مشاهده ' + title}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function ApplicantDetails({
  record,
  close,
}: {
  record: HrRecordDto;
  close: () => void;
}) {
  const data = fields(record.data);
  const application = fields(data.websiteApplication);
  const attachments = fields(application.attachments);
  const resume = attachments.resume || data.documentId;
  const columns = getHrResource('recruitment', 'applicants')?.columns ?? [];
  const details = record.values
    .map((value, i) => [columns[i] ?? '', value])
    .filter(([label, value]) => label && value && label !== 'رزومه');
  const groups = new Map<string, [string, string][]>();
  function add(group: string, label: string, value: unknown) {
    if (value == null || value === '') return;
    if (!groups.has(group)) groups.set(group, []);
    groups
      .get(group)!
      .push([
        label,
        typeof value === 'object' ? JSON.stringify(value) : String(value),
      ]);
  }
  for (const [label, value] of details) add('اطلاعات متقاضی', label!, value);
  add('اطلاعات متقاضی', 'ایمیل', application.email);
  add('اطلاعات متقاضی', 'شهر محل سکونت', application.city);
  for (const [key, value] of Object.entries(fields(application.answers))) {
    const group = key.startsWith('education.')
      ? 'سوابق تحصیلی'
      : key.startsWith('employment.')
        ? 'سوابق شغلی'
        : key.startsWith('training.')
          ? 'دوره‌های آموزشی'
          : 'پاسخ‌های فرم استخدام';
    add(group, (labels as Record<string, string>)[key] ?? key, value);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        dir="rtl"
        className="max-h-[85dvh] max-w-4xl overflow-auto"
      >
        <DialogTitle>پرونده استخدام · {record.values[0]}</DialogTitle>
        {Array.from(groups, ([group, rows]) => (
          <section key={group} className="space-y-3 rounded-xl border p-4">
            <h3 className="font-bold text-primary">{group}</h3>
            <dl className="grid gap-3 sm:grid-cols-2">
              {rows.map(([label, value], i) => (
                <div key={i} className="rounded-lg bg-muted p-3">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {typeof resume === 'string' ? (
          <Attachment id={resume} />
        ) : (
          <p>رزومه‌ای برای این متقاضی ثبت نشده است.</p>
        )}
        {typeof attachments.photo === 'string' && (
          <Attachment id={attachments.photo} photo />
        )}
      </DialogContent>
    </Dialog>
  );
}
