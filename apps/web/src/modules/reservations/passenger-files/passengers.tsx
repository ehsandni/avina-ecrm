'use client';
import { NativeSearchSelect } from '@/components/ui/native-search-select';

import {
  useEffect,
  useImperativeHandle,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/form-controls';
import {
  passengerFilesRequest,
  type PassengerName,
  type PassengersResponse,
} from './client';
import records from '@/components/travel/responsive-records.module.css';
import styles from './passengers.module.css';

const columns = {
  firstName: 'نام',
  lastName: 'نام خانوادگی',
  passportFirstName: 'نام لاتین پاسپورت',
  passportLastName: 'نام خانوادگی لاتین پاسپورت',
  age: 'رده سنی',
  gender: 'جنسیت',
  birthDate: 'تاریخ تولد',
  nationalId: 'شماره ملی',
  passportNumber: 'شماره پاسپورت',
  passportExpiryDate: 'انقضای پاسپورت',
  passportIssuePlace: 'محل صدور پاسپورت',
  nationality: 'ملیت',
  birthCountry: 'کشور محل تولد',
  policy: 'شماره بیمه‌نامه',
  actions: 'عملیات',
  services: 'خدمات مسافر',
} as const;
const readOnlyColumns = [
  columns.firstName,
  columns.lastName,
  columns.passportFirstName,
  columns.passportLastName,
  columns.age,
  columns.gender,
  columns.birthDate,
  columns.nationalId,
  columns.passportNumber,
  columns.passportExpiryDate,
  columns.nationality,
  columns.passportIssuePlace,
  'کشور تولد',
];

type EditableField =
  | 'firstName'
  | 'lastName'
  | 'passportFirstName'
  | 'passportLastName'
  | 'gender'
  | 'birthDate'
  | 'nationalId'
  | 'passportNumber'
  | 'passportExpiryDate'
  | 'passportIssuePlace'
  | 'nationalityCode'
  | 'birthCountryCode';

const nullable = (value: string | null) => value?.trim() || '';

export interface ReservationPassengerEditor {
  savePending: () => Promise<boolean>;
}

export function ReservationPassengers({
  id,
  readOnly = false,
  compact = false,
  ageEditor,
  serviceEditor,
  rowActions,
  saveRef,
  onDirty,
  customerIds,
  pendingRows = [],
}: {
  id: string;
  readOnly?: boolean;
  compact?: boolean;
  ageEditor?: (customerId: string) => ReactNode;
  serviceEditor?: (customerId: string) => ReactNode;
  rowActions?: (customerId: string) => ReactNode;
  saveRef?: Ref<ReservationPassengerEditor>;
  onDirty?: () => void;
  /** Unsaved contract-membership edits can hide removed links without deleting identities. */
  customerIds?: readonly string[];
  /** Customer-registered additions awaiting the contract amendment; identity is read-only. */
  pendingRows?: readonly PassengerName[];
}) {
  const [rows, setRows] = useState<PassengerName[]>([]);
  const [dirty, setDirty] = useState<string[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [canEditIdentity, setCanEditIdentity] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener('reservation-workflow-changed', refresh);
    return () =>
      window.removeEventListener('reservation-workflow-changed', refresh);
  }, []);

  useEffect(() => {
    let active = true;
    passengerFilesRequest<PassengersResponse>(id, 'passengers')
      .then((r) => {
        if (!active) return;
        setRows(r.data);
        setDirty([]);
        setCanEdit(r.canEdit);
        setCanEditIdentity(r.canEditIdentity);
        setError('');
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, revision]);

  function change(customerId: string, field: EditableField, value: string) {
    onDirty?.();
    setDirty((old) => [...new Set([...old, customerId])]);
    setRows((old) =>
      old.map((row) =>
        row.id === customerId ? { ...row, [field]: value } : row,
      ),
    );
  }

  async function saveRows(targets: PassengerName[]) {
    if (loading || busy) return false;
    if (!targets.length) return true;
    if (readOnly || !canEdit) return false;
    setBusy(targets[0]!.id);
    setError('');
    setMessage('');
    try {
      for (const row of targets) {
        const path = `passengers/${encodeURIComponent(row.id)}${
          canEditIdentity ? '/identity' : ''
        }`;
        const body = canEditIdentity
          ? {
              firstName: row.firstName.trim(),
              lastName: row.lastName.trim(),
              passportFirstName: nullable(row.passportFirstName),
              passportLastName: nullable(row.passportLastName),
              gender: row.gender ?? '',
              birthDate: nullable(row.birthDate),
              nationalId: nullable(row.nationalId),
              passportNumber: nullable(row.passportNumber),
              passportExpiryDate: nullable(row.passportExpiryDate),
              passportIssuingCountryCode: nullable(row.passportIssuePlace),
              nationalityCode: nullable(row.nationalityCode),
              birthCountryCode: nullable(row.birthCountryCode),
              version: row.version,
            }
          : {
              firstName: row.firstName.trim(),
              lastName: row.lastName.trim(),
              version: row.version,
            };
        const result = await passengerFilesRequest<{ data: PassengerName }>(
          id,
          path,
          {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          },
        );
        setDirty((old) => old.filter((id) => id !== row.id));
        setRows((old) =>
          old.map((p) =>
            p.id === row.id ? { ...p, version: result.data.version } : p,
          ),
        );
      }
      setMessage(
        canEditIdentity
          ? 'مشخصات مسافر در پروندهٔ اصلی فروش ذخیره شد.'
          : 'نام مسافر در پروندهٔ اصلی ذخیره شد.',
      );
      if (!dirty.some((id) => !targets.some((row) => row.id === id))) {
        setLoading(true);
        setRevision((value) => value + 1);
        window.dispatchEvent(new Event('reservation-workflow-changed'));
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره انجام نشد.');
      return false;
    } finally {
      setBusy('');
    }
  }

  useImperativeHandle(saveRef, () => ({
    savePending: () =>
      saveRows(
        rows.filter(
          (row) =>
            dirty.includes(row.id) &&
            (!customerIds || customerIds.includes(row.id)),
        ),
      ),
  }));

  if (loading) return <p>در حال دریافت اطلاعات مسافران…</p>;
  const displayedRows = [
    ...rows,
    ...pendingRows.filter((p) => !rows.some((row) => row.id === p.id)),
  ].filter((row) => !customerIds || customerIds.includes(row.id));

  if (readOnly)
    return (
      <div className="space-y-3">
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className={`${styles.tableWrap} ${records.records}`}>
          <table className={styles.table}>
            <thead>
              <tr>
                {readOnlyColumns.map((label) => (
                  <th key={label}>{label}</th>
                ))}
                <th>{columns.policy}</th>
              </tr>
            </thead>
            <tbody>
              {displayedRows.map((row) => (
                <tr key={row.id}>
                  {[
                    row.firstName,
                    row.lastName,
                    row.passportFirstName,
                    row.passportLastName,
                    passengerAge(row),
                    row.gender,
                    row.birthDate,
                    row.nationalId,
                    row.passportNumber,
                    row.passportExpiryDate,
                    row.nationalityCode,
                    row.passportIssuePlace,
                    row.birthCountryCode,
                  ].map((value, i) => (
                    <td key={i} data-column-label={readOnlyColumns[i]}>
                      {value || '—'}
                    </td>
                  ))}
                  <td dir="ltr" data-column-label={columns.policy}>
                    {row.insurancePolicyNumber ?? ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!displayedRows.length && !error && (
          <p>مسافری به این قرارداد متصل نشده است.</p>
        )}
      </div>
    );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        مشخصات از پروندهٔ اصلی مسافر خوانده می‌شود. ذخیرهٔ اصلاحات در همان
        پروندهٔ فروش انجام می‌شود و نسخهٔ قرارداد و مدارک صادرشده برای حفظ سابقه
        بازنویسی نمی‌شوند.
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <div
        className={`${styles.tableWrap} ${records.records} ${compact ? styles.compact : ''}`}
      >
        <table className={styles.table} data-passenger-editor>
          <thead>
            <tr>
              <th>{columns.firstName}</th>
              <th>{columns.lastName}</th>
              <th>{columns.passportFirstName}</th>
              <th>{columns.passportLastName}</th>
              <th className={styles.ageColumn}>{columns.age}</th>
              <th className={styles.genderColumn}>{columns.gender}</th>
              <th>{columns.birthDate}</th>
              <th>{columns.nationalId}</th>
              <th>{columns.passportNumber}</th>
              <th>{columns.passportExpiryDate}</th>
              <th>{columns.passportIssuePlace}</th>
              <th>{columns.nationality}</th>
              <th>{columns.birthCountry}</th>
              <th>{columns.policy}</th>
              <th>{columns.actions}</th>
              {serviceEditor && <th>{columns.services}</th>}
            </tr>
          </thead>
          <tbody>
            {displayedRows.map((row, index) => {
              const pending = !rows.some((p) => p.id === row.id);
              const disabled = pending || !canEdit || Boolean(busy);
              const identityDisabled =
                pending || !canEditIdentity || Boolean(busy);
              return (
                <tr key={row.id}>
                  <td
                    data-column-label={columns.firstName}
                    className={records.field}
                  >
                    <Input
                      aria-label={`نام مسافر ${index + 1}`}
                      value={row.firstName}
                      onChange={(event) =>
                        change(row.id, 'firstName', event.target.value)
                      }
                      required
                      maxLength={100}
                      disabled={disabled}
                      form={`passenger-${row.id}`}
                    />
                  </td>
                  <td
                    data-column-label={columns.lastName}
                    className={records.field}
                  >
                    <Input
                      aria-label={`نام خانوادگی مسافر ${index + 1}`}
                      value={row.lastName}
                      onChange={(event) =>
                        change(row.id, 'lastName', event.target.value)
                      }
                      required
                      maxLength={100}
                      disabled={disabled}
                      form={`passenger-${row.id}`}
                    />
                  </td>
                  <td
                    data-column-label={columns.passportFirstName}
                    className={records.field}
                  >
                    <Input
                      aria-label={`نام لاتین پاسپورت مسافر ${index + 1}`}
                      value={nullable(row.passportFirstName)}
                      onChange={(event) =>
                        change(row.id, 'passportFirstName', event.target.value)
                      }
                      maxLength={120}
                      disabled={identityDisabled}
                      form={`passenger-${row.id}`}
                    />
                  </td>
                  <td
                    data-column-label={columns.passportLastName}
                    className={records.field}
                  >
                    <Input
                      aria-label={`نام خانوادگی لاتین پاسپورت مسافر ${index + 1}`}
                      value={nullable(row.passportLastName)}
                      onChange={(event) =>
                        change(row.id, 'passportLastName', event.target.value)
                      }
                      maxLength={120}
                      disabled={identityDisabled}
                      form={`passenger-${row.id}`}
                    />
                  </td>
                  <td
                    data-column-label={columns.age}
                    className={`${records.field} ${styles.ageColumn}`}
                  >
                    {ageEditor
                      ? ageEditor(row.id)
                      : (passengerAge(row) ?? 'ثبت نشده')}
                  </td>
                  <td
                    data-column-label={columns.gender}
                    className={`${records.field} ${styles.genderColumn}`}
                  >
                    <NativeSearchSelect
                      aria-label={`جنسیت مسافر ${index + 1}`}
                      value={row.gender ?? ''}
                      onChange={(event) =>
                        change(row.id, 'gender', event.target.value)
                      }
                      disabled={identityDisabled}
                    >
                      <option value="">انتخاب نشده</option>
                      <option value="M">مرد</option>
                      <option value="F">زن</option>
                    </NativeSearchSelect>
                  </td>
                  <td
                    data-column-label={columns.birthDate}
                    className={records.field}
                  >
                    <DatePicker
                      aria-label={`تاریخ تولد مسافر ${index + 1}`}
                      defaultCalendarSystem="gregorian"
                      gregorianEnglish
                      value={nullable(row.birthDate)}
                      onChange={(value) => change(row.id, 'birthDate', value)}
                      disabled={identityDisabled}
                    />
                  </td>
                  <td
                    data-column-label={columns.nationalId}
                    className={records.field}
                  >
                    <Input
                      aria-label={`شماره ملی مسافر ${index + 1}`}
                      value={nullable(row.nationalId)}
                      onChange={(event) =>
                        change(row.id, 'nationalId', event.target.value)
                      }
                      inputMode="numeric"
                      maxLength={10}
                      disabled={identityDisabled}
                    />
                  </td>
                  <td
                    data-column-label={columns.passportNumber}
                    className={records.field}
                  >
                    <Input
                      aria-label={`شماره پاسپورت مسافر ${index + 1}`}
                      value={nullable(row.passportNumber)}
                      onChange={(event) =>
                        change(row.id, 'passportNumber', event.target.value)
                      }
                      maxLength={24}
                      disabled={identityDisabled}
                    />
                  </td>
                  <td
                    data-column-label={columns.passportExpiryDate}
                    className={records.field}
                  >
                    <DatePicker
                      aria-label={`انقضای پاسپورت مسافر ${index + 1}`}
                      defaultCalendarSystem="gregorian"
                      gregorianEnglish
                      value={nullable(row.passportExpiryDate)}
                      onChange={(value) =>
                        change(row.id, 'passportExpiryDate', value)
                      }
                      disabled={identityDisabled}
                    />
                  </td>
                  <td
                    data-column-label={columns.passportIssuePlace}
                    className={records.field}
                  >
                    <Input
                      aria-label={`محل صدور پاسپورت مسافر ${index + 1}`}
                      value={nullable(row.passportIssuePlace)}
                      onChange={(event) =>
                        change(row.id, 'passportIssuePlace', event.target.value)
                      }
                      maxLength={3}
                      disabled={identityDisabled}
                    />
                  </td>
                  <td
                    data-column-label={columns.nationality}
                    className={records.field}
                  >
                    <Input
                      aria-label={`ملیت مسافر ${index + 1}`}
                      value={nullable(row.nationalityCode)}
                      onChange={(event) =>
                        change(row.id, 'nationalityCode', event.target.value)
                      }
                      maxLength={3}
                      disabled={identityDisabled}
                    />
                  </td>
                  <td
                    data-column-label={columns.birthCountry}
                    className={records.field}
                  >
                    <Input
                      aria-label={`کشور محل تولد مسافر ${index + 1}`}
                      value={nullable(row.birthCountryCode)}
                      onChange={(event) =>
                        change(row.id, 'birthCountryCode', event.target.value)
                      }
                      maxLength={3}
                      disabled={identityDisabled}
                    />
                  </td>
                  <td data-column-label={columns.policy} dir="ltr">
                    {row.insurancePolicyNumber ?? ''}
                  </td>
                  <td
                    data-column-label={columns.actions}
                    className={records.field}
                  >
                    <form
                      id={`passenger-${row.id}`}
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveRows([row]);
                      }}
                    >
                      <Button type="submit" disabled={disabled}>
                        {busy === row.id
                          ? 'در حال ذخیره…'
                          : canEditIdentity
                            ? 'ذخیره مشخصات'
                            : 'ذخیره نام'}
                      </Button>
                    </form>
                    {rowActions?.(row.id)}
                  </td>
                  {serviceEditor && (
                    <td
                      data-column-label={columns.services}
                      className={records.field}
                    >
                      {serviceEditor(row.id)}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!displayedRows.length && !error && (
        <p>مسافری به این قرارداد متصل نشده است.</p>
      )}
      {!canEdit && rows.length > 0 && (
        <p className="text-sm text-muted-foreground">
          مجوز ویرایش نام مسافران برای حساب شما فعال نیست.
        </p>
      )}
      {canEdit && !canEditIdentity && rows.length > 0 && (
        <p className="text-sm text-muted-foreground">
          برای ویرایش شماره پاسپورت و مشخصات هویتی، مجوز مشاهدهٔ اطلاعات حساس
          لازم است.
        </p>
      )}
      <Button
        variant="outline"
        disabled={Boolean(busy)}
        onClick={() => {
          setLoading(true);
          setRevision((value) => value + 1);
        }}
      >
        دریافت دوباره اطلاعات
      </Button>
    </div>
  );
}

function passengerAge(row: PassengerName) {
  if (row.ageCategory !== 'CHD') return row.ageCategory;
  if (row.childAgeBand === 'AGE_2_6') return 'کودک (2-6)';
  if (row.childAgeBand === 'AGE_6_12') return 'کودک (6-12)';
  return 'کودک';
}
