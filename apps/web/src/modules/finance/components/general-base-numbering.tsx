'use client';
import { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAccessPermissions } from '@/modules/iam/access-context';
import { systemManagementApi } from '@/modules/system-management/api/client';
import type {
  AccountingSnapshotV1,
  SystemNumberingSchemeV1,
  SystemNumberingSchemeWriteV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
export function GeneralNumbering({
  book,
  list,
}: {
  book: AccountingSnapshotV1;
  list: boolean;
}) {
  const [editing, setEditing] = useState(!list),
    [row, setRow] = useState<SystemNumberingSchemeV1 | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [preview, setPreview] = useState(''),
    [branchCode, setBranchCode] = useState(''),
    [legalEntityCode, setLegalEntityCode] = useState('');
  const pending = useRef(false),
    permissions = useAccessPermissions() ?? [];
  const query = useQuery({
    queryKey: ['system-numbering', book.book.id],
    queryFn: systemManagementApi.numberingSchemes,
    enabled: permissions.includes('system.numbering.read'),
  });
  const rows = query.data?.filter(
    (s) =>
      s.scope === 'GLOBAL' ||
      (s.scope === 'LEGAL_ENTITY' && s.scopeId === book.book.legalEntityId) ||
      (s.scope === 'BRANCH' && s.scopeId === book.book.branchId),
  );
  if (!permissions.includes('system.numbering.read'))
    return <p>مجوز مشاهده روش‌های شماره‌گذاری لازم است.</p>;
  const edit = (r: SystemNumberingSchemeV1 | null) => {
    setRow(r);
    setPreview('');
    setBranchCode('');
    setLegalEntityCode('');
    setEditing(true);
    setError('');
  };
  if (!editing)
    return (
      <section>
        <h2>روش‌های شماره‌گذاری</h2>
        <Button
          disabled={!permissions.includes('system.numbering.manage')}
          onClick={() => edit(null)}
        >
          معرفی روش شماره‌گذاری
        </Button>
        {query.error && <p role="alert">{query.error.message}</p>}
        <table className="w-full">
          <thead>
            <tr>
              <th>کد</th>
              <th>پیشوند</th>
              <th>طول سریال</th>
            </tr>
          </thead>
          <tbody>
            {rows?.map((r) => (
              <tr key={r.id}>
                <td>
                  <button className="underline" onClick={() => edit(r)}>
                    {r.code}
                  </button>
                </td>
                <td>{r.prefix}</td>
                <td>{r.padding}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    );
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending.current) return;
        const data = new FormData(e.currentTarget);
        pending.current = true;
        setBusy(true);
        setError('');
        try {
          await systemManagementApi.writeNumberingScheme({
            code: String(data.get('code')),
            prefix: String(data.get('prefix')),
            calendar:
              data.get('calendar') === 'GREGORIAN' ? 'GREGORIAN' : 'JALALI',
            includeBranch: !!data.get('branch'),
            includeFiscalYear: !!data.get('year'),
            includeLegalEntity: !!data.get('entity'),
            isActive: !!data.get('active'),
            scope:
              row?.scope ??
              (book.book.legalEntityId ? 'LEGAL_ENTITY' : 'BRANCH'),
            scopeId: row
              ? row.scopeId
              : (book.book.legalEntityId ?? book.book.branchId),
            padding: Number(data.get('padding')),
            resetPolicy: String(
              data.get('reset'),
            ) as SystemNumberingSchemeWriteV1['resetPolicy'],
            reason: String(data.get('reason')),
            ...(row && { expectedVersion: row.version }),
          });
          await query.refetch();
          setEditing(false);
        } catch (c) {
          setError(c instanceof Error ? c.message : 'ثبت انجام نشد.');
        } finally {
          pending.current = false;
          setBusy(false);
        }
      }}
    >
      <h2>معرفی روش شماره‌گذاری</h2>
      <fieldset
        disabled={busy || !permissions.includes('system.numbering.manage')}
        className="grid gap-3 border p-3 sm:grid-cols-2"
      >
        <label>
          کد روش
          <Input
            name="code"
            required
            readOnly={!!row}
            defaultValue={row?.code}
          />
        </label>
        <label>
          پیشوند
          <Input name="prefix" defaultValue={row?.prefix} />
        </label>
        <label>
          طول سریال
          <Input
            name="padding"
            type="number"
            min={1}
            required
            defaultValue={row?.padding ?? 6}
          />
        </label>
        <label>
          تقویم
          <select name="calendar" defaultValue={row?.calendar ?? 'JALALI'}>
            <option value="JALALI">شمسی</option>
            <option value="GREGORIAN">میلادی</option>
          </select>
        </label>
        <label>
          شروع مجدد
          <select name="reset" defaultValue={row?.resetPolicy ?? 'YEARLY'}>
            <option value="YEARLY">سالانه</option>
            <option value="MONTHLY">ماهانه</option>
            <option value="NEVER">پیوسته</option>
          </select>
        </label>
        {(
          [
            ['year', 'سال مالی', row?.includeFiscalYear ?? true],
            ['entity', 'شرکت', row?.includeLegalEntity],
            ['branch', 'شعبه', row?.includeBranch],
            ['active', 'فعال', row?.isActive ?? true],
          ] as const
        ).map(([k, l, v]) => (
          <label key={k}>
            <input type="checkbox" name={k} defaultChecked={!!v} />
            {l}
          </label>
        ))}
        <label>
          علت تغییر
          <Input name="reason" required />
        </label>
        <Button type="submit">ذخیره</Button>
      </fieldset>
      {row && (
        <div>
          {row.includeLegalEntity && (
            <label>
              کد شرکت در پیش‌نمایش
              <Input
                value={legalEntityCode}
                onChange={(e) => {
                  setLegalEntityCode(e.target.value);
                  setPreview('');
                }}
              />
            </label>
          )}
          {row.includeBranch && (
            <label>
              کد شعبه در پیش‌نمایش
              <Input
                value={branchCode}
                onChange={(e) => {
                  setBranchCode(e.target.value);
                  setPreview('');
                }}
              />
            </label>
          )}
          <Button
            type="button"
            disabled={
              busy ||
              (row.includeLegalEntity && !legalEntityCode.trim()) ||
              (row.includeBranch && !branchCode.trim())
            }
            onClick={async () => {
              setError('');
              try {
                const next = await systemManagementApi.previewNumber(row.id, {
                  legalEntityCode,
                  branchCode,
                });
                setPreview(next.value);
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : 'پیش‌نمایش دریافت نشد.',
                );
              }
            }}
          >
            پیش‌نمایش شماره بعدی
          </Button>
          {preview && <output dir="ltr">{preview}</output>}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <Button type="button" onClick={() => setEditing(false)}>
        فهرست
      </Button>
    </form>
  );
}
