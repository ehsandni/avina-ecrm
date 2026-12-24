'use client';
import {
  documentUploaded,
  downloadFailed,
  downloadStarted,
} from '@/components/ui/file-feedback';
import { showActionFailure, showToast } from '@/components/ui/toast';
import { useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type {
  AccountingSnapshotV1,
  AccountingJournalV1,
} from '@nora/contracts';
import { documentsApi } from '@/modules/documents/api/client';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { AccountingButton as Button } from './accounting-operations';
import { FormField, Input } from '@/components/ui/form-controls';
import { SearchCombobox } from '@/components/ui/search-combobox';
import Link from '@/components/access-link';
export function AccountingAttachments({
  book,
  journal,
  record,
}: {
  book: AccountingSnapshotV1;
  journal?: AccountingJournalV1;
  record?: { id: string; entityType: string; title: string };
}) {
  const recordId = record?.id ?? journal!.id;
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const returnTo = record
    ? `${pathname}?${searchParams.toString()}`
    : `/finance/accounting/general-ledger/documents/list?bookId=${book.book.id}&journalId=${recordId}`;
  const entityType = record?.entityType ?? 'AccountingJournal';
  const recordTitle =
    record?.title ?? `سند حسابداری ${journal?.number ?? recordId}`;
  const permissions = useAccessPermissions() ?? [];
  const canRead =
      permissions.includes('documents.list') &&
      permissions.includes('documents.finance.read'),
    canUpload =
      permissions.includes('documents.upload') &&
      permissions.includes('documents.finance.read');
  const [typeId, setType] = useState(''),
    [title, setTitle] = useState(''),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const party =
    entityType === 'AccountingPerson' || entityType === 'AccountingCompany';
  const [query, setQuery] = useState('');
  const [archiveId, setArchiveId] = useState('');
  const [reason, setReason] = useState('');
  async function downloadFile(id: string, name: string) {
    setError('');
    try {
      const { blob } = await documentsApi.download(id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      downloadStarted('دریافت پیوست حسابداری');
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      downloadFailed('دریافت پیوست حسابداری', e);
      setError(e instanceof Error ? e.message : 'دریافت فایل ناموفق بود.');
    }
  }
  async function archiveFile() {
    const row = list.data?.data.find((d) => d.id === archiveId);
    if (!row || !reason.trim()) return;
    setBusy(true);
    setError('');
    try {
      await documentsApi.archive(row.id, {
        reason: reason.trim(),
        version: row.version,
      });
      showToast({
        key: 'بایگانی سند',
        tone: 'success',
        title: 'بایگانی سند',
        description: 'پیوست به بایگانی منتقل شد.',
      });
      setArchiveId('');
      setReason('');
      await list.refetch();
    } catch (e) {
      showActionFailure('بایگانی سند', e);
      setError(e instanceof Error ? e.message : 'بایگانی پیوست ناموفق بود.');
    } finally {
      setBusy(false);
    }
  }
  const options = useQuery({
    queryKey: ['accounting', 'attachment-options'],
    queryFn: documentsApi.options,
    enabled: canUpload,
  });
  const list = useQuery({
    queryKey: ['accounting', 'attachments', book.book.id, recordId, query],
    queryFn: () =>
      documentsApi.list({
        domain: 'FINANCE',
        branchId: book.book.branchId,
        sourceModule: 'FINANCE',
        sourceEntityType: entityType,
        sourceEntityId: recordId,
        ...(party
          ? { archiveStatus: 'ACTIVE' as const, search: query.trim() }
          : {}),
        pageSize: 100,
      }),
    enabled: canRead,
  });
  const types =
    options.data?.data.documentTypes.filter(
      (t) =>
        t.domain === 'FINANCE' &&
        (party
          ? t.defaultConfidentiality === 'INTERNAL'
          : ['PUBLIC', 'INTERNAL'].includes(t.defaultConfidentiality)) &&
        !t.requiresExpiry,
    ) ?? [];
  const upload = async () => {
    setError('');
    const type =
        record && !party ? types[0] : types.find((t) => t.id === typeId),
      opts = options.data?.data;
    if (!type || !opts || !file || !title.trim()) {
      setError('عنوان، نوع پیوست و فایل را انتخاب کنید.');
      return;
    }
    if (
      file.size >
      Math.min(type.maxFileSizeBytes, opts.uploadPolicy.maxFileSizeBytes)
    ) {
      setError('حجم فایل بیش از حد مجاز است.');
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('title', title.trim());
      body.set('documentTypeId', type.id);
      body.set('branchId', book.book.branchId);
      body.set('ownerUserId', opts.currentUserId);
      body.set('confidentiality', type.defaultConfidentiality);
      body.set('sourceModule', 'FINANCE');
      body.set('sourceEntityType', entityType);
      body.set('sourceEntityId', recordId);
      body.set('sourceDisplayLabel', recordTitle);
      await documentsApi.upload(body);
      documentUploaded();
      setTitle('');
      setFile(null);
      await list.refetch();
    } catch (e) {
      showActionFailure('بارگذاری سند', e);
      setError(e instanceof Error ? e.message : 'بارگذاری پیوست ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h4 className="font-bold">{record ? 'پیوست ها' : 'پیوست‌های سند'}</h4>
      {!canRead ? (
        <p>برای مشاهده پیوست‌ها به مجوز آرشیو مالی نیاز دارید.</p>
      ) : null}
      {list.isPending && canRead ? <p role="status">در حال بارگذاری…</p> : null}
      {list.error || options.error ? (
        <p role="alert" className="text-destructive">
          {list.error?.message ?? options.error?.message}
        </p>
      ) : null}
      {party && canRead && (
        <Input
          aria-label="جستجو در پیوست‌ها"
          placeholder="جستجو…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {archiveId && (
        <div className="flex gap-2">
          <Input
            aria-label="دلیل بایگانی"
            placeholder="دلیل بایگانی"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <button
            type="button"
            disabled={busy || !reason.trim()}
            onClick={() => void archiveFile()}
          >
            تأیید بایگانی
          </button>
          <button type="button" onClick={() => setArchiveId('')}>
            انصراف
          </button>
        </div>
      )}
      {record ? (
        <div className="overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted">
              <tr>
                {['عنوان', 'فایل', 'کاربر پیوست‌کننده', 'تاریخ پیوست'].map(
                  (label) => (
                    <th key={label} className="p-2 text-start">
                      {label}
                    </th>
                  ),
                )}
                {party && <th>عملیات</th>}
              </tr>
            </thead>
            <tbody>
              {list.data?.data.map((d) => (
                <tr key={d.id} className="border-b">
                  <td className="p-2">{d.title}</td>
                  <td className="p-2">
                    <Link
                      className="text-primary underline"
                      target={party ? '_blank' : undefined}
                      rel={party ? 'noopener noreferrer' : undefined}
                      href={`/documents?document=${d.id}&returnTo=${encodeURIComponent(returnTo)}`}
                    >
                      {d.currentVersion.originalFileName}
                    </Link>
                  </td>
                  <td className="p-2">
                    {d.currentVersion.createdBy.displayName}
                  </td>
                  <td className="p-2">
                    {d.currentVersion.createdAt.slice(0, 10)}
                  </td>
                  {party && (
                    <td className="space-x-2">
                      {d.capabilities.download &&
                        !d.requiresStepUpVerification &&
                        !d.requiresConfidentialAccessCode && (
                          <button
                            type="button"
                            onClick={() =>
                              void downloadFile(
                                d.id,
                                d.currentVersion.originalFileName,
                              )
                            }
                          >
                            دریافت فایل
                          </button>
                        )}
                      {d.capabilities.archive && (
                        <button
                          type="button"
                          onClick={() => {
                            setArchiveId(d.id);
                            setReason('');
                          }}
                        >
                          بایگانی
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        list.data?.data.map((d) => (
          <div key={d.id} className="flex flex-wrap justify-between gap-3">
            <Link
              className="text-primary"
              href={`/documents?document=${d.id}&returnTo=${encodeURIComponent(returnTo)}`}
            >
              {d.title} · {d.archiveCode}
            </Link>
            <span>
              {d.currentVersion.scanStatus === 'CLEAN'
                ? 'بررسی‌شده'
                : 'منتظر بررسی آرشیو'}
            </span>
          </div>
        ))
      )}
      {canUpload && (record || journal?.status === 'DRAFT') ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="عنوان پیوست">
            <Input
              aria-label="عنوان پیوست"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </FormField>
          {!record || party ? (
            <FormField label="نوع پیوست">
              <SearchCombobox
                label="نوع پیوست"
                value={typeId}
                onValueChange={setType}
                options={types.map((t) => ({ value: t.id, label: t.name }))}
              />
            </FormField>
          ) : null}
          <FormField label="فایل پیوست">
            <Input
              aria-label="فایل پیوست"
              type="file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </FormField>
          <div>
            <Button
              permission="documents.upload"
              type="button"
              disabled={busy || !types.length}
              onClick={() => void upload()}
            >
              بارگذاری پیوست
            </Button>
          </div>
          {!types.length && !options.isPending ? (
            <p className="text-sm">
              نوع سند مالی قابل بارگذاری باید در آرشیو تعریف شود.
            </p>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
