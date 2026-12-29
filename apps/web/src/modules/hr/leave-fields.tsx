'use client';
import { showActionFailure, showActionResult } from '@/components/ui/toast';
import { useId, useState } from 'react';
import {
  halfDayHours,
  officeHours,
  type WorkbenchLeaveInputV1,
} from '@nora/contracts';
import { DatePicker } from '@/components/ui/date-picker';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { Button, Input, Textarea } from '@/components/ui';
import { hrRequest } from './hr-api';

export type LeaveUser = { id: string; displayName: string; username: string };
export function LeaveFields({
  value,
  onChange,
  users,
  branchId,
  disabled,
  hideReason,
  minimumDate,
  policy,
  onBusy,
}: {
  value: WorkbenchLeaveInputV1;
  onChange: (value: WorkbenchLeaveInputV1) => void;
  users: LeaveUser[];
  branchId: string;
  disabled?: boolean;
  hideReason?: boolean;
  minimumDate?: string;
  policy?: 'manual' | 'employee';
  onBusy?: (busy: boolean) => void;
}) {
  const group = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  return (
    <fieldset
      disabled={disabled || uploading}
      className="grid items-start gap-x-4 gap-y-5 rounded-2xl border bg-primary/5 p-4 col-span-full sm:grid-cols-2"
    >
      <legend className="px-2 text-sm font-bold">مرخصی</legend>
      <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
        نوع مرخصی *
        <NativeSearchSelect
          value={value.leaveType ?? 'استحقاقی'}
          onChange={(e) =>
            onChange({
              ...value,
              leaveType: e.target.value as 'استحقاقی' | 'استعلاجی',
              attachmentIds: [],
            })
          }
        >
          <option value="استحقاقی">استحقاقی</option>
          <option value="استعلاجی">استعلاجی</option>
        </NativeSearchSelect>
      </label>
      {policy === 'employee' ? (
        <fieldset className="min-w-0 text-sm">
          <legend className="mb-2 font-medium">مدت مرخصی</legend>
          <div className="grid h-11 grid-cols-2 gap-1 rounded-xl border bg-muted p-0.5">
            {(['ساعتی', 'روزانه'] as const).map((mode) => (
              <label key={mode} className="relative">
                <input
                  type="radio"
                  name={group}
                  className="peer sr-only"
                  value={mode}
                  checked={value.mode === mode}
                  onChange={() =>
                    onChange({
                      ...value,
                      mode,
                      half: undefined,
                      startTime: undefined,
                      endTime: undefined,
                      from: '',
                      to: '',
                    })
                  }
                />
                <span className="flex h-full cursor-pointer items-center justify-center rounded-lg font-medium text-muted-foreground peer-checked:bg-primary peer-checked:font-bold peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                  {mode}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
          مدت مرخصی
          <NativeSearchSelect
            value={value.half ?? value.mode}
            onChange={(e) => {
              const key = e.target.value;
              const half =
                key === 'first' || key === 'second' ? key : undefined;
              onChange({
                ...value,
                mode: key === 'روزانه' ? 'روزانه' : 'ساعتی',
                half,
                startTime: undefined,
                endTime: undefined,
                ...(half ? halfDayHours(value.from, half) : {}),
                to: key === 'روزانه' ? value.to : value.from,
              });
            }}
          >
            <option value="روزانه">روزانه</option>
            <option value="ساعتی">ساعتی</option>
            {policy && (
              <option value="first">
                نیم‌روز اول · 09:00 تا {officeHours(value.from).middle}
              </option>
            )}
            {policy && (
              <option value="second">
                نیم‌روز دوم · {officeHours(value.from).middle} تا{' '}
                {officeHours(value.from).end}
              </option>
            )}
          </NativeSearchSelect>
        </label>
      )}{' '}
      <label
        className={
          value.mode === 'ساعتی'
            ? 'grid min-w-0 content-start gap-2 text-sm font-medium sm:col-span-2'
            : 'grid min-w-0 content-start gap-2 text-sm font-medium'
        }
      >
        {value.mode === 'ساعتی' ? 'تاریخ مرخصی *' : 'از تاریخ *'}
        <DatePicker
          calendarDirection="rtl"
          minimumDate={minimumDate}
          value={value.from}
          onChange={(from) =>
            onChange({
              ...value,
              from,
              ...(value.half ? halfDayHours(from, value.half) : {}),
              to:
                value.mode === 'ساعتی' || value.to < from
                  ? from
                  : value.to || from,
            })
          }
        />
      </label>
      {value.mode === 'روزانه' && (
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
          تا تاریخ *
          <DatePicker
            calendarDirection="rtl"
            minimumDate={value.from || minimumDate}
            value={value.to}
            onChange={(to) =>
              onChange({
                ...value,
                to,
              })
            }
          />
        </label>
      )}
      {value.mode === 'ساعتی' && !value.half ? (
        <>
          <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
            از ساعت *
            <Input
              required
              type="time"
              timePickerVariant="request"
              value={value.startTime ?? ''}
              onChange={(e) =>
                onChange({ ...value, startTime: e.target.value })
              }
            />
          </label>
          <label className="grid min-w-0 content-start gap-2 text-sm font-medium">
            تا ساعت *
            <Input
              required
              type="time"
              timePickerVariant="request"
              value={value.endTime ?? ''}
              onChange={(e) => onChange({ ...value, endTime: e.target.value })}
            />
          </label>
        </>
      ) : null}
      {(!policy || (policy === 'employee' && !!users.length)) && (
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium sm:col-span-2">
          {policy ? 'جانشین *' : 'جانشین احتمالی'}
          <NativeSearchSelect
            value={value.substituteUserId ?? ''}
            onChange={(e) =>
              onChange({
                ...value,
                substituteUserId: e.target.value || undefined,
                substitute: users.find((u) => u.id === e.target.value)
                  ?.displayName,
              })
            }
          >
            <option value="">{policy ? 'انتخاب همکار' : 'بدون جانشین'}</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
                {u.username ? ' · ' + u.username : ''}
              </option>
            ))}
          </NativeSearchSelect>
        </label>
      )}
      {!hideReason && (
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium sm:col-span-2">
          دلیل مرخصی *
          <Textarea
            required
            minLength={3}
            maxLength={500}
            value={value.reason}
            onChange={(e) => onChange({ ...value, reason: e.target.value })}
          />
        </label>
      )}
      {policy !== 'manual' && value.leaveType === 'استعلاجی' ? (
        <div className="space-y-3 rounded-xl border bg-surface p-3 sm:col-span-2">
          <label className="block grid min-w-0 content-start gap-2 text-sm font-medium">
            مدارک استعلاجی
            <Input
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              disabled={
                disabled ||
                uploading ||
                !value.to ||
                !branchId ||
                (value.attachmentIds?.length ?? 0) >= 5
              }
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                e.target.value = '';
                setUploading(true);
                onBusy?.(true);
                setError('');
                try {
                  const form = new FormData();
                  form.append('file', file);
                  form.append('branchId', branchId);
                  form.append('validUntil', value.to);
                  const document = await hrRequest<{
                    id: string;
                    name: string;
                  }>('/leave-evidence', { method: 'POST', body: form });
                  if (!document?.id) throw new Error('بارگذاری انجام نشد.');
                  setNames((n) => ({ ...n, [document.id]: document.name }));
                  onChange({
                    ...value,
                    attachmentIds: [
                      ...(value.attachmentIds ?? []),
                      document.id,
                    ],
                  });
                  showActionResult(
                    'مدرک مرخصی پیوست شد',
                    'برای تکمیل کار، فرم را ثبت کنید.',
                  );
                } catch (cause) {
                  showActionFailure('بارگذاری مدرک مرخصی', cause);
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : 'بارگذاری مدرک انجام نشد.',
                  );
                } finally {
                  setUploading(false);
                  onBusy?.(false);
                }
              }}
            />
          </label>
          {uploading ? (
            <p role="status" className="text-sm">
              در حال بارگذاری…
            </p>
          ) : null}
          {value.attachmentIds?.map((id, index) => (
            <div
              key={id}
              className="flex items-center justify-between gap-2 text-sm"
            >
              <span className="truncate">
                {names[id] ?? `مدرک ${index + 1}`}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  onChange({
                    ...value,
                    attachmentIds: value.attachmentIds?.filter((v) => v !== id),
                  })
                }
              >
                حذف پیوست
              </Button>
            </div>
          ))}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700 sm:col-span-2">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
