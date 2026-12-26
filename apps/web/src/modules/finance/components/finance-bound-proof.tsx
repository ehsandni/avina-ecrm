'use client';
import { showActionFailure, showActionResult } from '@/components/ui/toast';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { documentsApi } from '@/modules/documents/api/client';
import { documentMimeTypes, attachmentMimeType } from '@nora/contracts';
export function FinanceBoundProof({
  branchId,
  sourceType,
  sourceId,
  onSelect,
}: {
  branchId: string;
  sourceType: string;
  sourceId: string;
  onSelect: (proof: { documentId: string; documentVersionId: string }) => void;
}) {
  const [documentId, setDocumentId] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function current(id: string) {
    const saved = (await documentsApi.detail(id)).data;
    if (saved.currentVersion.scanStatus !== 'CLEAN')
      throw new Error(
        'مدرک ذخیره شد؛ پس از پایان اسکن، تازه‌سازی مدرک را بزنید.',
      );
    onSelect({ documentId: id, documentVersionId: saved.currentVersion.id });
    showActionResult(
      'پیوست مدرک مالی',
      'مدرک بررسی و برای این عملیات انتخاب شد.',
    );
  }
  async function upload(file: File) {
    setBusy(true);
    setError('');
    let uploaded = false;
    try {
      const options = (await documentsApi.options()).data;
      const type = options.documentTypes.find(
        (t) =>
          t.domain === 'FINANCE' &&
          !t.requiresExpiry &&
          documentMimeTypes(t.allowedMimeTypes).includes(
            attachmentMimeType(file.name, file.type),
          ),
      );
      const category = options.categories[0];
      if (!type || !category)
        throw new Error(
          'نوع یا دسته‌بندی مدرک مالی برای این فایل در دسترس نیست.',
        );
      const form = new FormData();
      form.set('file', file);
      form.set('title', file.name.slice(0, 240));
      form.set('description', 'مدرک عملیات مالی');
      form.set('documentTypeId', type.id);
      form.set('categoryId', category.id);
      form.set('branchId', branchId);
      form.set('ownerUserId', options.currentUserId);
      form.set('sourceModule', 'FINANCE');
      form.set('sourceEntityType', sourceType);
      form.set('sourceEntityId', sourceId);
      form.set('sourceDisplayLabel', 'مدرک عملیات مالی');
      form.set('confidentiality', type.defaultConfidentiality);
      form.set('versionNote', 'ثبت مدرک عملیات مالی');
      const saved = (await documentsApi.upload(form)).data;
      uploaded = true;
      setDocumentId(saved.id);
      await current(saved.id);
    } catch (e) {
      if (uploaded)
        showActionResult(
          'پیوست مدرک مالی',
          'مدرک ذخیره شد. وضعیت بررسی فایل را تازه کنید.',
          'warning',
        );
      else showActionFailure('پیوست مدرک مالی', e);
      setError(e instanceof Error ? e.message : 'بارگذاری ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 rounded-md border p-2">
      <label>
        تصویر یا مدرک
        <input
          className="block"
          type="file"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </label>
      {documentId && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError('');
            void current(documentId)
              .catch((e) => {
                setError(e.message);
                showActionResult(
                  'پیوست مدرک مالی',
                  'وضعیت بررسی مدرک هنوز تأیید نشده است.',
                  'warning',
                );
              })
              .finally(() => setBusy(false));
          }}
        >
          تازه‌سازی مدرک
        </Button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
