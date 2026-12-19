'use client';
import { MissionFields, emptyMission } from './mission-fields';
import type { WorkbenchMissionV1 } from '@nora/contracts';
import type { WorkbenchLeaveInputV1 } from '@nora/contracts';
import { LeaveFields, type LeaveUser } from '@/modules/hr/leave-fields';
import { DatePicker } from '@/components/ui/date-picker';
import { WorkbenchSelect } from './workbench-select';

import { useEffect, useRef, useState } from 'react';
import type { WorkbenchRequestOptionsV1 } from '@nora/contracts';
import { ClipboardList, FileText, Flag, Send } from 'lucide-react';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Textarea,
} from '@/components/ui';
import {
  RequestRecipientFields,
  requestRecipientSelection,
} from './request-recipient-fields';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';

type NewRequestDialogProps = {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  branchId?: string;
  branches?: readonly { id: string; name: string }[];
  initialDate?: string;
  onCreated?: (request: { id: string; title: string }) => void;
};

export function NewRequestDialog(props: NewRequestDialogProps) {
  return props.open ? <NewRequestForm {...props} /> : null;
}

function NewRequestForm({
  open,
  onOpenChange,
  branchId: initialBranchId,
  branches,
  onCreated,
  initialDate,
}: NewRequestDialogProps) {
  const [selectedBranchId, setSelectedBranchId] = useState<string>();
  const branchId = selectedBranchId ?? initialBranchId;
  const [mission, setMission] = useState<WorkbenchMissionV1 | null>(null);
  const [leave, setLeave] = useState<WorkbenchLeaveInputV1 | null>(null);
  const [correction, setCorrection] = useState<{
    wrongDate: string;
    wrongTime: string;
    actualDate: string;
    actualTime: string;
  } | null>(null);
  const [requestKind, setRequestKind] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [manualUnit, setUnit] = useState('');
  const [manualRecipient, setRecipient] = useState('');
  const [optionsVersion, setOptionsVersion] = useState(0);
  const [options, setOptions] = useState<{
    branchId: string;
    version: number;
    units: WorkbenchRequestOptionsV1['units'];
    substituteUsers?: LeaveUser[] | undefined;
    missionRoute?: WorkbenchRequestOptionsV1['missionRoute'];
    leaveRoute?: WorkbenchRequestOptionsV1['leaveRoute'];
    error: string;
  } | null>(null);
  const optionsMatch =
    options?.branchId === branchId && options?.version === optionsVersion;
  const units = optionsMatch ? options!.units : [];
  const optionsLoading = Boolean(open && branchId && !optionsMatch);
  const optionsError = optionsMatch ? options!.error : '';
  const { unitId: unit, recipientId: recipient } = requestRecipientSelection(
    leave !== null || mission !== null,
    optionsMatch,
    mission ? options?.missionRoute : options?.leaveRoute,
    { unitId: manualUnit, recipientId: manualRecipient },
  );
  const [priority, setPriority] = useState('normal');
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const submitting = useRef(false);
  const key = useRef<string | null>(null);
  useEffect(() => {
    key.current = null;
  }, [
    branchId,
    title,
    body,
    unit,
    recipient,
    priority,
    leave,
    mission,
    correction,
  ]);
  useEffect(() => {
    if (!open || !branchId) return;
    let active = true;
    void customerAffairsApi
      .workbenchRequestOptions(branchId)
      .then(({ data }) => {
        if (active) {
          setOptions({
            branchId,
            version: optionsVersion,
            units: data.units,
            leaveRoute: data.leaveRoute,
            missionRoute: data.missionRoute,
            substituteUsers: data.substituteUsers,
            error: '',
          });
          setUnit('');
          setRecipient('');
        }
      })
      .catch((reason) => {
        if (active)
          setOptions({
            branchId,
            version: optionsVersion,
            units: [],
            error:
              reason instanceof Error
                ? reason.message
                : 'فهرست واحدها و کاربران دریافت نشد.',
          });
      });
    return () => {
      active = false;
    };
  }, [open, branchId, optionsVersion]);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) =>
        !submitting.current && !uploading && onOpenChange(value)
      }
    >
      <DialogContent
        dir="rtl"
        className="max-h-[90dvh] max-w-3xl overflow-y-auto p-0"
      >
        <div className="border-b bg-muted/60 p-4 pe-12 sm:p-6 sm:pe-14">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
              <ClipboardList className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <DialogTitle>درخواست جدید</DialogTitle>
              <DialogDescription>
                واحد و گیرنده را انتخاب کنید. پس از ارسال، وضعیت را در
                درخواست‌های ارسالی ببینید.
              </DialogDescription>
            </div>
          </div>
        </div>
        <form
          className="grid gap-x-4 gap-y-5 p-4 sm:p-6 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              correction &&
              Object.values(correction).some((value) => !value)
            ) {
              setError('تاریخ و ساعت تردد اشتباه و واقعی را وارد کنید.');
              return;
            }
            if (!branchId || submitting.current) return;
            const member = units
              .find((item) => item.id === unit)
              ?.users.find((item) => item.id === recipient);
            if (!member) {
              setError('واحد مقصد و کاربر گیرنده را انتخاب کنید.');
              return;
            }
            submitting.current = true;
            setPending(true);
            setError('');
            setSuccess('');
            key.current ??= crypto.randomUUID();
            void customerAffairsApi
              .createWorkbenchRequest(
                {
                  ...(leave ? { leave } : {}),
                  ...(mission ? { mission } : {}),
                  subject: title.trim(),
                  description: correction
                    ? `اصلاح تردد
تردد اشتباه: ${correction.wrongDate} ${correction.wrongTime}
تردد واقعی: ${correction.actualDate} ${correction.actualTime}

${body.trim()}`
                    : body.trim(),
                  organizationUnitId: unit,
                  executionOwnerUserId: recipient,
                  priority: priority.toUpperCase() as
                    'NORMAL' | 'HIGH' | 'URGENT',
                },
                branchId,
                key.current,
              )
              .then((response) => {
                setLeave(null);
                setCorrection(null);
                onOpenChange(false);
                setTitle('');
                setBody('');
                key.current = null;
                setSuccess(
                  `درخواست برای ${member.displayName} ارسال شد. کد پیگیری: ${response.data.trackingNumber}`,
                );
                onCreated?.({ id: response.data.id, title: title.trim() });
              })
              .catch((reason) =>
                setError(
                  reason instanceof Error
                    ? reason.message
                    : 'ثبت درخواست انجام نشد.',
                ),
              )
              .finally(() => {
                submitting.current = false;
                setPending(false);
              });
          }}
        >
          <label className="space-y-2 text-sm font-semibold">
            <span className="flex items-center gap-2">
              <FileText className="size-4 text-primary" aria-hidden="true" />
              عنوان درخواست *
            </span>
            <Input
              required
              minLength={3}
              disabled={pending || uploading}
              maxLength={200}
              placeholder="مثلاً: بررسی وضعیت پرونده ویزا"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className="sm:col-span-2 grid gap-5 sm:grid-cols-2">
            {branches && branches.length > 1 ? (
              <label className="space-y-2 text-sm font-semibold sm:col-span-2">
                <span>شعبه</span>
                <WorkbenchSelect
                  label="شعبه"
                  value={branchId ?? ''}
                  disabled={pending || uploading}
                  onValueChange={(id) => {
                    setSelectedBranchId(id);
                    setUnit('');
                    setRecipient('');
                    setCorrection(null);
                    setLeave(
                      (current) =>
                        current && {
                          ...current,
                          substitute: undefined,
                          substituteUserId: undefined,
                          attachmentIds: undefined,
                        },
                    );
                    setError('');
                  }}
                  options={branches.map((branch) => ({
                    value: branch.id,
                    label: branch.name,
                  }))}
                />
              </label>
            ) : null}
            <RequestRecipientFields
              units={units}
              unitId={unit}
              recipientId={recipient}
              disabled={pending || optionsLoading || !!leave || !!mission}
              onUnitChange={setUnit}
              onRecipientChange={setRecipient}
            />
            {optionsLoading ? (
              <p role="status" className="text-sm text-muted-foreground">
                در حال دریافت واحدها و کاربران…
              </p>
            ) : null}
            {optionsError ? (
              <div className="sm:col-span-2">
                <Alert tone="error" title={optionsError} />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOptionsVersion((value) => value + 1)}
                >
                  دریافت دوباره فهرست
                </Button>
              </div>
            ) : null}
            {!optionsLoading && !optionsError && !units.length ? (
              <p className="sm:col-span-2 text-sm text-muted-foreground">
                واحد سازمانی فعالی در این شعبه ثبت نشده است.
              </p>
            ) : null}
          </div>
          <label className="space-y-2 text-sm font-semibold sm:col-span-2">
            <span className="flex items-center gap-2">
              <ClipboardList
                className="size-4 text-primary"
                aria-hidden="true"
              />
              شرح درخواست *
              <span className="ms-auto flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant={requestKind === 'advance' ? 'primary' : 'outline'}
                  aria-pressed={requestKind === 'advance'}
                  disabled={pending || uploading}
                  onClick={() => {
                    setRequestKind('advance');
                    setLeave(null);
                    setMission(null);
                    setCorrection(null);
                    setTitle('درخواست مساعده');
                    setBody(
                      'با سلام، درخواست پرداخت مساعده دارم.\nمبلغ درخواستی:\nتاریخ مورد نیاز:\nعلت درخواست:\nنحوه بازپرداخت:',
                    );
                  }}
                >
                  مساعده
                </Button>
                <Button
                  type="button"
                  variant={requestKind === 'mission' ? 'primary' : 'outline'}
                  aria-pressed={requestKind === 'mission'}
                  disabled={pending || uploading}
                  onClick={() => {
                    setMission(emptyMission());
                    setLeave(null);
                    setCorrection(null);
                    setRequestKind('mission');
                    setTitle('درخواست مأموریت');
                    setBody(
                      'با سلام، درخواست مأموریت مطابق زمان و مقصد درج‌شده را دارم.',
                    );
                  }}
                >
                  مأموریت
                </Button>
                <Button
                  type="button"
                  variant={requestKind === 'leave' ? 'primary' : 'outline'}
                  aria-pressed={requestKind === 'leave'}
                  disabled={pending || uploading}
                  onClick={() => {
                    setRequestKind(leave ? '' : 'leave');
                    setMission(null);
                    setCorrection(null);
                    setLeave(
                      leave
                        ? null
                        : {
                            from: initialDate ?? '',
                            to: initialDate ?? '',
                            mode: 'روزانه',
                            reason: '',
                            leaveType: 'استحقاقی',
                          },
                    );
                    if (!leave) {
                      setTitle('درخواست مرخصی');
                      setBody(
                        'با سلام، درخواست مرخصی مطابق تاریخ و مدت درج‌شده را دارم.',
                      );
                    }
                  }}
                >
                  مرخصی
                </Button>
                <Button
                  type="button"
                  variant={requestKind === 'correction' ? 'primary' : 'outline'}
                  aria-pressed={requestKind === 'correction'}
                  disabled={pending || uploading}
                  onClick={() => {
                    setRequestKind('correction');
                    setLeave(null);
                    setMission(null);
                    setCorrection({
                      wrongDate: initialDate ?? '',
                      wrongTime: '',
                      actualDate: initialDate ?? '',
                      actualTime: '',
                    });
                    setTitle('درخواست اصلاح تردد');
                    setBody(
                      'با سلام، لطفاً تردد ثبت‌شده را مطابق تاریخ و ساعت واقعی اصلاح کنید.',
                    );
                  }}
                >
                  اصلاح تردد
                </Button>
              </span>
            </span>
            <Textarea
              required
              minLength={3}
              disabled={pending || uploading}
              rows={5}
              maxLength={2000}
              placeholder="جزئیات مورد نیاز، زمان‌بندی و اطلاعات لازم برای رسیدگی را بنویسید."
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          {mission && (
            <MissionFields
              value={mission}
              onChange={setMission}
              disabled={pending || uploading}
            />
          )}
          {correction ? (
            <fieldset className="grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
              <legend className="px-2 font-semibold">اصلاح تردد</legend>
              <label className="grid gap-2">
                تاریخ اشتباه
                <DatePicker
                  value={correction.wrongDate}
                  onChange={(wrongDate) =>
                    setCorrection({ ...correction, wrongDate })
                  }
                />
              </label>
              <label className="grid gap-2">
                ساعت اشتباه
                <Input
                  type="time"
                  required
                  value={correction.wrongTime}
                  onChange={(e) =>
                    setCorrection({ ...correction, wrongTime: e.target.value })
                  }
                />
              </label>
              <label className="grid gap-2">
                تاریخ واقعی
                <DatePicker
                  value={correction.actualDate}
                  onChange={(actualDate) =>
                    setCorrection({ ...correction, actualDate })
                  }
                />
              </label>
              <label className="grid gap-2">
                ساعت واقعی
                <Input
                  type="time"
                  required
                  value={correction.actualTime}
                  onChange={(e) =>
                    setCorrection({ ...correction, actualTime: e.target.value })
                  }
                />
              </label>
            </fieldset>
          ) : null}
          {leave ? (
            <LeaveFields
              value={leave}
              onChange={setLeave}
              users={optionsMatch ? (options?.substituteUsers ?? []) : []}
              branchId={branchId ?? ''}
              disabled={pending || uploading}
              onBusy={setUploading}
            />
          ) : null}
          <label className="space-y-2 text-sm font-semibold">
            <span className="flex items-center gap-2">
              <Flag className="size-4 text-primary" aria-hidden="true" />
              اولویت
            </span>
            <WorkbenchSelect
              label="اولویت"
              disabled={pending || uploading}
              value={priority}
              onValueChange={setPriority}
              options={[
                { value: 'normal', label: 'عادی' },
                { value: 'high', label: 'بالا' },
                { value: 'urgent', label: 'فوری' },
              ]}
            />
          </label>
          {error ? (
            <div className="sm:col-span-2">
              <Alert tone="error" title={error} />
            </div>
          ) : null}
          {success ? (
            <div className="sm:col-span-2">
              <Alert title={success} />
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5 sm:col-span-2">
            <div className="flex gap-3">
              <Button
                type="submit"
                disabled={
                  pending ||
                  uploading ||
                  optionsLoading ||
                  !branchId ||
                  !recipient ||
                  !unit
                }
              >
                <Send className="size-4" aria-hidden="true" />
                {pending ? 'در حال ثبت…' : 'ثبت و پیگیری درخواست'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={pending || uploading}
                onClick={() => onOpenChange(false)}
              >
                انصراف
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
