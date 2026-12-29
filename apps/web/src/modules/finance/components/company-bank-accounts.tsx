'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, FilePenLine, Plus, Trash2 } from 'lucide-react';
import type {
  AccountingConfigurationV1,
  CompanyBankAccountInputV1,
  CompanyBankAccountV1,
  CompanyBankAccountOptionsV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import {
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/form-controls';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/overlays';
import { Card, EmptyState, Skeleton } from '@/components/ui/surfaces';
import { bankAccountsApi } from '../api/bank-accounts-api';
import { MasterDataReferenceSelector } from '@/modules/master-data/components/master-data-reference-selector';

type Editor = {
  mode: 'create' | 'edit' | 'view';
  requestId: string;
  branchId: string;
  record?: CompanyBankAccountV1;
  values: CompanyBankAccountInputV1;
};
const labels = {
  accountNumber: 'شماره حساب',
  cardNumber: 'شماره کارت',
  iban: 'شماره شبا',
} as const;

export function CompanyBankAccounts({
  bankId,
  companyBranchId,
  treasury: explicitTreasury,
  company,
  onSaved,
  onSelected,
  initialAccountId,
}: {
  onSelected?: (row: CompanyBankAccountV1) => void;
  initialAccountId?: string | undefined;
  company?: string | undefined;
  onSaved?: () => void;
  bankId: string;
  companyBranchId?: string;
  treasury?: { bookId: string; types: AccountingConfigurationV1[] };
}) {
  const [rows, setRows] = useState<CompanyBankAccountV1[]>([]);
  const [options, setOptions] = useState<CompanyBankAccountOptionsV1 | null>(
    null,
  );
  const [page, setPage] = useState(1),
    [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null),
    [formError, setFormError] = useState(''),
    [pending, setPending] = useState(false);
  const busy = useRef(false),
    generation = useRef(0);
  const [deleting, setDeleting] = useState<CompanyBankAccountV1 | null>(null);
  async function remove() {
    if (!deleting || busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      await bankAccountsApi.remove(bankId, deleting.id, deleting.version);
      setDeleting(null);
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'حذف حساب بانکی ناموفق بود.',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const treasury = explicitTreasury ?? options?.ledger;
  const treasuryBookId = explicitTreasury?.bookId;
  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true);
    setError('');
    setRows([]);
    setOptions(null);
    try {
      const [list, available] = await Promise.all([
        bankAccountsApi.list(
          bankId,
          page,
          companyBranchId,
          treasuryBookId,
          company,
        ),
        bankAccountsApi.options(bankId, company),
      ]);
      if (generation.current !== current) return;
      setRows(list.items);
      setHasMore(list.hasMore);
      setOptions(
        companyBranchId
          ? {
              ...available,
              branches: available.branches.filter(
                (b) => b.id === companyBranchId,
              ),
            }
          : available,
      );
    } catch (cause) {
      if (generation.current === current)
        setError(
          cause instanceof Error
            ? cause.message
            : 'دریافت حساب‌های بانک ناموفق بود.',
        );
    } finally {
      if (generation.current === current) setLoading(false);
    }
  }, [bankId, page, companyBranchId, treasuryBookId, company]);
  const invalidate = useCallback(() => {
    generation.current++;
  }, []);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      invalidate();
    };
  }, [load, invalidate]);
  const open = useCallback(
    async (row: Pick<CompanyBankAccountV1, 'id'>, mode: 'view' | 'edit') => {
      if (busy.current) return;
      busy.current = true;
      setPending(true);
      setError('');
      setNotice('');
      const current = generation.current;
      try {
        const full = await bankAccountsApi.details(bankId, row.id);
        if (generation.current !== current) return;
        setFormError('');
        setEditor({
          mode,
          requestId: '',
          branchId: full.branchId ?? '',
          record: full,
          values: {
            title: full.title,
            currencyCode: full.currencyCode,
            isActive: full.isActive,
            isExternal: full.isExternal ?? false,
            ...(treasury
              ? {
                  treasury: full.treasury ?? {
                    treasuryBookId: treasury.bookId,
                    bankBranchId: '',
                    bankAccountTypeId: '',
                  },
                }
              : {}),
            accountNumber: full.accountNumber,
            cardNumber: full.cardNumber,
            iban: full.iban,
          },
        });
      } catch (cause) {
        if (generation.current === current)
          setError(
            cause instanceof Error
              ? cause.message
              : 'دریافت حساب‌های بانک ناموفق بود.',
          );
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [bankId, treasury],
  );
  const openedInitial = useRef('');
  useEffect(() => {
    if (
      initialAccountId &&
      options?.canManage &&
      openedInitial.current !== initialAccountId
    ) {
      openedInitial.current = initialAccountId;
      queueMicrotask(() => {
        void open({ id: initialAccountId }, 'edit');
      });
    }
  }, [initialAccountId, options?.canManage, open]);
  async function save() {
    if (!editor || busy.current || editor.mode === 'view') return;
    if (
      !editor.values.isExternal &&
      ![
        editor.values.accountNumber,
        editor.values.cardNumber,
        editor.values.iban,
      ].some((value) => value?.trim())
    ) {
      setFormError('حداقل یکی از شماره حساب، کارت یا شبا را وارد کنید.');
      return;
    }
    if (
      !editor.values.isExternal &&
      treasury &&
      (!editor.values.accountNumber?.trim() ||
        !editor.values.treasury?.bankAccountTypeId ||
        !editor.values.treasury.bankBranchId)
    ) {
      setFormError('شماره حساب، شعبه بانک و نوع حساب را وارد کنید.');
      return;
    }
    const captured = editor;
    busy.current = true;
    setPending(true);
    setFormError('');
    try {
      const values = { ...captured.values };
      if (values.isExternal) delete values.treasury;
      const saved =
        captured.mode === 'create'
          ? await bankAccountsApi.create(bankId, {
              ...values,
              branchId: captured.branchId || null,
              requestId: captured.requestId,
            })
          : await bankAccountsApi.update(bankId, captured.record!.id, {
              ...values,
              branchId: captured.branchId || null,
              expectedVersion: captured.record!.version,
            });
      setEditor(null);
      setNotice(
        saved.accountingDetail
          ? 'حساب بانکی و تفصیلی ذخیره شدند.' +
              ' ' +
              saved.accountingDetail.code
          : 'حساب بانکی با موفقیت ذخیره شد.',
      );
      onSaved?.();
      if (page === 1) await load();
      else setPage(1);
    } catch (cause) {
      setFormError(
        cause instanceof Error ? cause.message : 'ذخیره حساب بانکی ناموفق بود.',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const readonly = editor?.mode === 'view';
  return (
    <Card className="space-y-3 p-4" aria-busy={loading || pending}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-bold">حساب‌های شرکت در این بانک</h3>
        {options?.canManage ? (
          <Button
            disabled={pending || loading}
            onClick={() => {
              setFormError('');
              setNotice('');
              setEditor({
                mode: 'create',
                requestId: crypto.randomUUID(),
                branchId:
                  companyBranchId ??
                  options.ledger?.branchId ??
                  (options.branches.length === 1
                    ? options.branches[0]!.id
                    : ''),
                values: {
                  title: '',
                  currencyCode:
                    options.currencies.find((x) => x.code === 'IRR')?.code ??
                    options.currencies[0]?.code ??
                    '',
                  isActive: true,
                  isExternal: false,
                  ...(treasury
                    ? {
                        treasury: {
                          treasuryBookId: treasury.bookId,
                          bankBranchId: '',
                          bankAccountTypeId: '',
                        },
                      }
                    : {}),
                  accountNumber: '',
                  cardNumber: '',
                  iban: '',
                },
              });
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            افزودن حساب
          </Button>
        ) : null}
      </div>
      {notice ? (
        <p role="status" className="text-sm">
          {notice}
        </p>
      ) : null}
      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 text-destructive"
        >
          {error}
          <Button variant="outline" onClick={() => void load()}>
            تلاش دوباره
          </Button>
        </div>
      ) : loading ? (
        <Skeleton className="h-24 w-full" />
      ) : rows.length === 0 ? (
        <EmptyState
          title="حسابی برای این بانک ثبت نشده است"
          description="حساب‌های متعلق به شرکت را در این بخش ثبت کنید."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">حساب‌های شرکت در این بانک</caption>
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                {[
                  'عنوان حساب',
                  'کد تفصیلی حسابداری',
                  'شعبه شرکت',
                  'ارز',
                  'شماره حساب',
                  'شماره کارت',
                  'شماره شبا',
                  'وضعیت',
                  'عملیات',
                ].map((label) => (
                  <th key={label} scope="col" className="p-3 text-center">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="p-3 text-center">
                    {row.title || (row.isExternal ? 'منبع خارجی' : '—')}
                  </td>
                  <td className="p-3 text-center font-mono" dir="ltr">
                    {row.accountingCode ?? (row.isExternal ? '—' : 'بدون دفتر')}
                  </td>
                  <td className="p-3 text-center">
                    {options?.branches.find((x) => x.id === row.branchId)
                      ?.name ?? '—'}
                  </td>
                  <td className="p-3 text-center" dir="ltr">
                    {row.currencyCode ?? '—'}
                  </td>
                  {(['accountNumber', 'cardNumber', 'iban'] as const).map(
                    (field) => (
                      <td
                        key={field}
                        className="p-3 text-center font-mono"
                        dir="ltr"
                      >
                        {row[field] ?? '—'}
                      </td>
                    ),
                  )}
                  <td className="p-3 text-center">
                    {row.isActive ? 'فعال' : 'غیرفعال'}
                  </td>
                  <td className="p-3 text-center">
                    <div className="flex justify-center gap-2">
                      {onSelected && row.isActive && !row.isExternal && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={
                            !!treasury &&
                            row.treasury?.treasuryBookId !== treasury.bookId
                          }
                          onClick={() => onSelected(row)}
                        >
                          انتخاب حساب
                        </Button>
                      )}
                      {options?.canManage ? (
                        <>
                          <Button
                            size="icon"
                            variant="outline"
                            aria-label="مشاهده حساب بانکی"
                            disabled={pending}
                            onClick={() => void open(row, 'view')}
                          >
                            <Eye aria-hidden="true" className="size-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="outline"
                            aria-label="ویرایش حساب بانکی"
                            disabled={pending}
                            onClick={() => void open(row, 'edit')}
                          >
                            <FilePenLine
                              aria-hidden="true"
                              className="size-4"
                            />
                          </Button>
                          <Button
                            size="icon"
                            variant="destructive"
                            aria-label="حذف حساب بانکی"
                            disabled={pending}
                            onClick={() => {
                              setError('');
                              setDeleting(row);
                            }}
                          >
                            <Trash2 aria-hidden="true" className="size-4" />
                          </Button>
                        </>
                      ) : (
                        '—'
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!error && !loading && (page > 1 || hasMore) ? (
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            disabled={page === 1 || pending}
            onClick={() => setPage((n) => n - 1)}
          >
            قبلی
          </Button>
          <span>{page.toLocaleString('fa-IR')}</span>
          <Button
            variant="outline"
            disabled={!hasMore || pending}
            onClick={() => setPage((n) => n + 1)}
          >
            بعدی
          </Button>
        </div>
      ) : null}
      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(value) => {
          if (!value && !busy.current) setDeleting(null);
        }}
      >
        <DialogContent dir="rtl">
          <DialogTitle>حذف حساب بانکی</DialogTitle>
          <DialogDescription>
            فقط حساب بدون استفاده حذف می‌شود و سابقه عملیات باقی می‌ماند.
          </DialogDescription>
          <p>{deleting?.title}</p>
          {error ? <p role="alert">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => setDeleting(null)}
            >
              انصراف
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => void remove()}
            >
              حذف
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={editor !== null}
        onOpenChange={(value) => {
          if (!value && !busy.current) setEditor(null);
        }}
      >
        <DialogContent dir="rtl" aria-busy={pending}>
          <DialogTitle>
            {readonly
              ? 'مشاهده حساب بانکی'
              : editor?.mode === 'create'
                ? 'افزودن حساب بانکی'
                : 'ویرایش حساب بانکی'}
          </DialogTitle>
          <DialogDescription>حساب متعلق به شرکت</DialogDescription>
          {editor ? (
            <form
              className="mt-4 grid gap-4 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <label className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 p-3 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={editor.values.isExternal ?? false}
                  disabled={
                    pending ||
                    readonly ||
                    !!companyBranchId ||
                    !!editor.record?.treasury
                  }
                  onChange={(event) => {
                    setFormError('');
                    const restoreScope =
                      !event.target.checked &&
                      editor.record &&
                      !editor.record.isExternal;
                    setEditor({
                      ...editor,
                      branchId: restoreScope
                        ? (editor.record!.branchId ?? '')
                        : !event.target.checked
                          ? (options?.ledger?.branchId ?? editor.branchId)
                          : editor.branchId,
                      values: {
                        ...editor.values,
                        isExternal: event.target.checked,
                        currencyCode: restoreScope
                          ? editor.record!.currencyCode
                          : editor.values.currencyCode,
                      },
                    });
                  }}
                  className="size-4 accent-primary"
                />
                منبع خارجی
              </label>
              {editor.record ? (
                <FormField
                  id="company-bank-accounting-code"
                  label="کد تفصیلی حسابداری"
                >
                  <Input
                    id="company-bank-accounting-code"
                    readOnly
                    dir="ltr"
                    placeholder={
                      editor.values.isExternal ? '—' : 'پس از اتصال به دفتر'
                    }
                    value={editor.record.accountingCode ?? ''}
                  />
                </FormField>
              ) : null}
              {!editor.values.isExternal &&
                treasury &&
                editor.values.treasury && (
                  <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm sm:col-span-2">
                    {options?.ledger && <strong>{options.ledger.title}</strong>}
                    <p>با ذخیرهٔ حساب، تفصیلی بانکی در همین دفتر ثبت می‌شود.</p>
                    {!treasury.types.some((t) => t.active) && (
                      <p role="alert">
                        ابتدا نوع حساب بانکی را در دریافت و پرداخت تعریف کنید.
                      </p>
                    )}
                  </div>
                )}
              {!editor.values.isExternal &&
                treasury &&
                editor.values.treasury && (
                  <>
                    <FormField
                      id="treasury-bank-branch"
                      label="شعبه بانک"
                      required
                    >
                      <MasterDataReferenceSelector
                        id="treasury-bank-branch"
                        label="شعبه بانک"
                        required
                        config={{
                          target: 'bank-branches',
                          payload: 'id',
                          scopeField: 'bankId',
                        }}
                        scopeValue={bankId}
                        disabled={pending || readonly}
                        value={editor.values.treasury.bankBranchId}
                        onChange={(id) =>
                          setEditor({
                            ...editor,
                            values: {
                              ...editor.values,
                              treasury: {
                                ...editor.values.treasury!,
                                bankBranchId: id,
                              },
                            },
                          })
                        }
                      />
                    </FormField>
                    <FormField
                      id="treasury-bank-type"
                      label="نوع حساب بانکی"
                      required
                    >
                      <select
                        id="treasury-bank-type"
                        required
                        disabled={pending || readonly}
                        value={editor.values.treasury.bankAccountTypeId}
                        onChange={(e) =>
                          setEditor({
                            ...editor,
                            values: {
                              ...editor.values,
                              treasury: {
                                ...editor.values.treasury!,
                                bankAccountTypeId: e.target.value,
                              },
                            },
                          })
                        }
                      >
                        <option value="">انتخاب کنید</option>
                        {treasury.types
                          .filter(
                            (t) =>
                              t.active ||
                              t.id ===
                                editor.values.treasury?.bankAccountTypeId,
                          )
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title}
                            </option>
                          ))}
                      </select>
                    </FormField>
                  </>
                )}
              <FormField
                id="company-bank-title"
                label="عنوان حساب"
                required={!editor.values.isExternal}
              >
                <Input
                  id="company-bank-title"
                  required={!editor.values.isExternal}
                  maxLength={160}
                  value={editor.values.title}
                  disabled={pending || readonly}
                  onChange={(event) =>
                    setEditor({
                      ...editor,
                      values: { ...editor.values, title: event.target.value },
                    })
                  }
                />
              </FormField>
              <FormField
                id="company-bank-branch"
                label="شعبه شرکت"
                required={!editor.values.isExternal}
              >
                <Select
                  value={
                    editor.branchId ||
                    (editor.values.isExternal ? '__none' : '')
                  }
                  disabled={
                    pending ||
                    readonly ||
                    !!companyBranchId ||
                    (!editor.values.isExternal && !!treasury) ||
                    (editor.mode !== 'create' &&
                      !editor.values.isExternal &&
                      !editor.record?.isExternal)
                  }
                  onValueChange={(value) =>
                    setEditor({
                      ...editor,
                      branchId: value === '__none' ? '' : value,
                    })
                  }
                >
                  <SelectTrigger
                    id="company-bank-branch"
                    aria-required={!editor.values.isExternal}
                  >
                    <SelectValue placeholder="انتخاب شعبه" />
                  </SelectTrigger>
                  <SelectContent>
                    {editor.values.isExternal ? (
                      <SelectItem value="__none">بدون شعبه</SelectItem>
                    ) : null}
                    {options?.branches.map((branch) => (
                      <SelectItem key={branch.id} value={branch.id}>
                        {branch.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                id="company-bank-currency"
                label="ارز"
                required={!editor.values.isExternal}
              >
                <Select
                  value={
                    editor.values.currencyCode ||
                    (editor.values.isExternal ? '__none' : '')
                  }
                  disabled={
                    pending ||
                    readonly ||
                    (editor.mode !== 'create' &&
                      !editor.values.isExternal &&
                      !editor.record?.isExternal)
                  }
                  onValueChange={(value) =>
                    setEditor({
                      ...editor,
                      values: {
                        ...editor.values,
                        currencyCode: value === '__none' ? null : value,
                      },
                    })
                  }
                >
                  <SelectTrigger
                    id="company-bank-currency"
                    aria-required={!editor.values.isExternal}
                  >
                    <SelectValue placeholder="انتخاب ارز" />
                  </SelectTrigger>
                  <SelectContent>
                    {editor.values.isExternal ? (
                      <SelectItem value="__none">بدون ارز</SelectItem>
                    ) : null}
                    {options?.currencies.map((currency) => (
                      <SelectItem key={currency.code} value={currency.code}>
                        {currency.code} · {currency.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              {(['accountNumber', 'cardNumber', 'iban'] as const).map(
                (field) => (
                  <FormField
                    key={field}
                    id={`company-bank-${field}`}
                    label={labels[field]}
                  >
                    <Input
                      id={`company-bank-${field}`}
                      dir="ltr"
                      autoComplete="off"
                      required={
                        !editor.values.isExternal &&
                        !!treasury &&
                        field === 'accountNumber'
                      }
                      maxLength={120}
                      value={editor.values[field] ?? ''}
                      disabled={pending || readonly}
                      onChange={(event) =>
                        setEditor({
                          ...editor,
                          values: {
                            ...editor.values,
                            [field]: event.target.value,
                          },
                        })
                      }
                    />
                  </FormField>
                ),
              )}
              <FormField id="company-bank-active" label="وضعیت">
                <Select
                  value={editor.values.isActive ? 'active' : 'inactive'}
                  disabled={pending || readonly}
                  onValueChange={(value) =>
                    setEditor({
                      ...editor,
                      values: {
                        ...editor.values,
                        isActive: value === 'active',
                      },
                    })
                  }
                >
                  <SelectTrigger id="company-bank-active">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">فعال</SelectItem>
                    <SelectItem value="inactive">غیرفعال</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              {formError ? (
                <p
                  role="alert"
                  className="text-sm text-destructive sm:col-span-2"
                >
                  {formError}
                </p>
              ) : null}
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setEditor(null)}
                >
                  بستن
                </Button>
                {!readonly ? (
                  <Button
                    type="submit"
                    loading={pending}
                    disabled={
                      pending ||
                      (!editor.values.isExternal &&
                        (!editor.branchId || !editor.values.currencyCode))
                    }
                  >
                    {treasury && !editor.values.isExternal
                      ? 'ذخیره حساب و تفصیلی'
                      : 'ذخیره حساب'}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => {
                      setFormError('');
                      setEditor({ ...editor, mode: 'edit' });
                    }}
                  >
                    ویرایش حساب بانکی
                  </Button>
                )}
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
