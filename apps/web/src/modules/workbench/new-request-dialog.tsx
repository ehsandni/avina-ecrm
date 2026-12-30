'use client';
import { MissionFields, emptyMission } from './mission-fields';
import type { WorkbenchMissionV1 } from '@nora/contracts';
import type { WorkbenchLeaveInputV1 } from '@nora/contracts';
import { leaveSubmissionError } from '@nora/contracts';
import { tehranDay } from './request-date';
import { leaveSubmissionHint } from './leave-deadline';
import { MoneyInput } from '@/components/ui/money-input';
import { showActionFailure, showToast } from '@/components/ui/toast';
import { useUiTranslation } from '@/i18n/locale-context';
import { LeaveFields, type LeaveUser } from '@/modules/hr/leave-fields';
import type { WorkbenchCorrectionV2 } from '@nora/contracts';
import {
  BankSummary,
  BorrowNotice,
  CorrectionFields,
  usePolicyPreview,
  readyPreview,
  durationFa,
} from './work-policy-fields';

import { useEffect, useRef, useState } from 'react';
import type { WorkbenchRequestOptionsV1 } from '@nora/contracts';
import {
  ClipboardList,
  Send,
  Wallet,
  BriefcaseBusiness,
  CalendarDays,
  Clock,
  Ellipsis,
} from 'lucide-react';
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
import { requestTextWarning } from './request-text-warning';
import { automaticReviewerTitle } from './request-recipient-fields';
import { customerAffairsApi } from '@/modules/customer-affairs/api/customer-affairs-client';

type NewRequestDialogProps = {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  branchId?: string;
  initialDate?: string;
  onCreated?: (request: { id: string; title: string }) => void;
  addToCalendar?: (request: { id: string; title: string }) => Promise<void>;
};

export function NewRequestDialog(props: NewRequestDialogProps) {
  return props.open ? <NewRequestForm {...props} /> : null;
}

function NewRequestForm({
  open,
  onOpenChange,
  branchId: initialBranchId,
  onCreated,
  addToCalendar,
  initialDate,
}: NewRequestDialogProps) {
  const branchId = initialBranchId;
  const [mission, setMission] = useState<WorkbenchMissionV1 | null>(null);
  const [leave, setLeave] = useState<WorkbenchLeaveInputV1 | null>(null);
  const [correction, setCorrection] = useState<WorkbenchCorrectionV2 | null>(
    null,
  );
  const [requestKind, setRequestKind] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [advance, setAdvance] = useState({ amount: '' });
  const [optionsVersion, setOptionsVersion] = useState(0);
  const [options, setOptions] = useState<{
    branchId: string;
    requestBranchId?: string;
    version: number;
    units: WorkbenchRequestOptionsV1['units'];
    substituteUsers?: LeaveUser[] | undefined;
    missionRoute?: WorkbenchRequestOptionsV1['missionRoute'];
    policyRoute?: WorkbenchRequestOptionsV1['policyRoute'];
    leaveRoute?: WorkbenchRequestOptionsV1['leaveRoute'];
    error: string;
  } | null>(null);
  const optionsMatch =
    options?.branchId === branchId && options?.version === optionsVersion;
  const units = optionsMatch ? options!.units : [];
  const optionsLoading = Boolean(open && branchId && !optionsMatch);
  const optionsError = optionsMatch ? options!.error : '';
  const [manualRoute, setManualRoute] = useState<{
    unitId: string;
    recipientId: string;
  } | null>(null);
  const hrUnits = units.filter((item) =>
    /منابع انسانی|سرمایه انسانی/.test(item.name),
  );
  const hrMatches = hrUnits.flatMap((item) =>
    item.users
      .filter(
        (user) =>
          user.username.toLowerCase() === 'nima' ||
          user.displayName.replace(/[\s‌]/g, '') === 'نیمانادری',
      )
      .map((user) => ({ unitId: item.id, recipientId: user.id })),
  );
  const defaultRoute =
    hrMatches.length === 1
      ? hrMatches[0]!
      : { unitId: hrUnits.length === 1 ? hrUnits[0]!.id : '', recipientId: '' };
  const { unitId: unit, recipientId: recipient } = requestRecipientSelection(
    requestKind !== 'other',
    optionsMatch,
    leave || mission || correction
      ? options?.policyRoute
      : options?.missionRoute,
    optionsMatch
      ? (manualRoute ?? defaultRoute)
      : { unitId: '', recipientId: '' },
  );
  const descriptionOptional = !!leave || requestKind === 'advance';
  const priority = 'NORMAL';
  const draft = readyPreview({
    leave: leave ?? undefined,
    correction: correction ?? undefined,
    mission: mission ?? undefined,
  });
  const {
    loading: checking,
    preview,
    issue,
  } = usePolicyPreview(
    optionsMatch ? (options?.requestBranchId ?? branchId) : undefined,
    draft ?? (correction || mission ? {} : undefined),
  );
  const choices = (preview?.choices ?? []).map((u) => ({
    ...u,
    username:
      options?.substituteUsers?.find((v) => v.id === u.id)?.username ?? '',
  }));
  const chosen = choices.find((u) => u.id === leave?.substituteUserId);
  const missingSubstitute = !!(leave && choices.length && !chosen);
  const unconfirmed =
    !!preview?.borrowKey && leave?.confirmedBorrow !== preview.borrowKey;
  const policyError =
    issue ||
    (leave && (!draft?.leave || !preview?.minutes)
      ? 'تاریخ و مدت مرخصی را تکمیل کنید.'
      : correction &&
          (!correction.date ||
            !preview?.original ||
            (!correction.arrival && !correction.departure))
        ? 'تاریخ و دست‌کم یک ساعت اصلاحی را وارد کنید.'
        : mission && !draft?.mission
          ? 'مقصد و زمان رفت و برگشت را تکمیل کنید.'
          : missingSubstitute
            ? 'جانشین خود را انتخاب کنید.'
            : unconfirmed
              ? 'برداشت از سهمیه ماه‌های آینده را تأیید کنید.'
              : '');

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const leaveError = leave ? leaveSubmissionError(leave, now) : '';
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const t = useUiTranslation();
  function warn(description: string) {
    setError(description);
    showToast({
      key: 'ثبت درخواست',
      tone: 'warning',
      title: 'درخواست کامل نیست',
      description,
    });
  }
  const submitting = useRef(false);
  const key = useRef<string | null>(null);
  useEffect(() => {
    key.current = null;
  }, [
    branchId,
    title,
    body,
    advance,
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
            requestBranchId: data.requestBranchId ?? branchId,
            units: data.units,
            leaveRoute: data.leaveRoute,
            missionRoute: data.missionRoute,
            policyRoute: data.policyRoute,
            substituteUsers: data.substituteUsers,
            error: '',
          });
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
        data-workbench-compose=""
        dir="rtl"
        className="max-h-[90dvh] max-w-2xl overflow-y-auto p-0"
      >
        <div className="border-b bg-surface p-4 pe-12 sm:p-6 sm:pe-14">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
              <ClipboardList className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <DialogTitle>درخواست جدید</DialogTitle>
              <DialogDescription>
                نوع درخواست را انتخاب و جزئیات را تکمیل کنید.
              </DialogDescription>
            </div>
          </div>
        </div>
        <form
          className="grid gap-x-4 gap-y-5 p-4 sm:p-6 sm:grid-cols-2"
          onInvalid={(event) => {
            // The browser reports every invalid field before it attempts a submit.
            const first = event.currentTarget.querySelector(
              'input:invalid, textarea:invalid, select:invalid',
            );
            if (!first || first !== event.target) return;
            const name = first.getAttribute('name');
            const hint =
              name === 'requestSubject' || name === 'requestDescription'
                ? requestTextWarning(title, body)
                : undefined;
            warn(hint ?? 'فیلدهای ضروری درخواست را کامل کنید.');
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (checking || policyError) {
              warn(policyError || 'منتظر بررسی اطلاعات درخواست بمانید.');
              return;
            }
            const hint = descriptionOptional
              ? undefined
              : requestTextWarning(title, body);
            if (hint) {
              warn(hint);
              return;
            }
            if (!branchId || submitting.current) return;
            const member = units
              .find((item) => item.id === unit)
              ?.users.find((item) => item.id === recipient);
            if (!member) {
              warn('واحد مقصد و کاربر گیرنده را انتخاب کنید.');
              return;
            }
            submitting.current = true;
            setPending(true);
            setError('');
            key.current ??= crypto.randomUUID();
            void customerAffairsApi
              .createWorkbenchRequest(
                {
                  ...(leave
                    ? {
                        leave: {
                          ...leave,
                          reason: body.trim(),
                          substituteUserId: chosen?.id,
                          substitute: chosen?.displayName,
                          confirmedBorrow: preview?.borrowKey,
                        },
                      }
                    : {}),
                  ...(mission ? { mission } : {}),
                  subject: title.trim(),
                  ...(requestKind === 'advance'
                    ? {
                        requestKind: 'advance' as const,
                        advanceAmountRial: advance.amount,
                      }
                    : correction
                      ? {
                          requestKind: 'correction' as const,
                          correction: {
                            ...correction,
                            attendanceVersion:
                              preview?.original?.attendanceVersion,
                          },
                        }
                      : requestKind === 'other'
                        ? { requestKind: 'other' as const }
                        : {}),
                  description: body.trim(),
                  organizationUnitId: unit,
                  executionOwnerUserId: recipient,
                  priority,
                },
                options?.requestBranchId ?? branchId,
                key.current,
              )
              .then(async (response) => {
                setLeave(null);
                setCorrection(null);
                onOpenChange(false);
                setTitle('');
                setBody('');
                key.current = null;
                const request = { id: response.data.id, title: title.trim() };
                const tracking = `${t('کد پیگیری')}: ${response.data.trackingNumber}`;
                if (addToCalendar) {
                  try {
                    await addToCalendar(request);
                  } catch {
                    showToast({
                      key: 'ثبت درخواست',
                      tone: 'warning',
                      title:
                        'درخواست ثبت شد، اما افزودن آن به تقویم انجام نشد.',
                      description: tracking,
                      durationMs: 10_000,
                    });
                    return;
                  }
                }
                showToast({
                  key: 'ثبت درخواست',
                  tone: 'success',
                  title: addToCalendar
                    ? 'درخواست ثبت و به تقویم اضافه شد'
                    : 'درخواست شما با موفقیت ثبت شد',
                  description: tracking,
                  durationMs: 10_000,
                });
                onCreated?.(request);
              })
              .catch((reason) => {
                showActionFailure('ثبت درخواست', reason);
                setError(
                  reason instanceof Error
                    ? reason.message
                    : 'ثبت درخواست انجام نشد.',
                );
              })
              .finally(() => {
                submitting.current = false;
                setPending(false);
              });
          }}
        >
          {(optionsLoading || optionsError) && (
            <div className="sm:col-span-2 grid gap-2">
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
            </div>
          )}
          <fieldset className="sm:col-span-2 grid gap-3">
            <legend className="mb-2 text-sm font-semibold">
              نوع درخواست *
            </legend>
            <div
              data-request-types=""
              className="grid grid-cols-2 gap-2 sm:grid-cols-5"
            >
              <Button
                className="h-auto min-h-20 flex-col gap-2 whitespace-normal px-2 py-3"
                type="button"
                variant={requestKind === 'advance' ? 'primary' : 'outline'}
                aria-pressed={requestKind === 'advance'}
                disabled={pending || uploading}
                onClick={() => {
                  setRequestKind('advance');
                  setAdvance({ amount: '' });
                  setLeave(null);
                  setMission(null);
                  setCorrection(null);
                  setTitle('درخواست مساعده');
                  setBody('');
                }}
              >
                <Wallet className="size-5" aria-hidden="true" />
                مساعده
              </Button>
              <Button
                className="h-auto min-h-20 flex-col gap-2 whitespace-normal px-2 py-3"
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
                  setBody('');
                }}
              >
                <BriefcaseBusiness className="size-5" aria-hidden="true" />
                مأموریت
              </Button>
              <Button
                className="h-auto min-h-20 flex-col gap-2 whitespace-normal px-2 py-3"
                type="button"
                variant={requestKind === 'leave' ? 'primary' : 'outline'}
                aria-pressed={requestKind === 'leave'}
                disabled={pending || uploading}
                onClick={() => {
                  setRequestKind('leave');
                  setMission(null);
                  setCorrection(null);
                  setLeave({
                    from: initialDate ?? '',
                    to: initialDate ?? '',
                    mode: 'روزانه',
                    reason: '',
                    leaveType: 'استحقاقی',
                  });
                  setTitle('درخواست مرخصی');
                  setBody('');
                }}
              >
                <CalendarDays className="size-5" aria-hidden="true" />
                مرخصی
              </Button>
              <Button
                className="h-auto min-h-20 flex-col gap-2 whitespace-normal px-2 py-3"
                type="button"
                variant={requestKind === 'correction' ? 'primary' : 'outline'}
                aria-pressed={requestKind === 'correction'}
                disabled={pending || uploading}
                onClick={() => {
                  setRequestKind('correction');
                  setLeave(null);
                  setMission(null);
                  setCorrection({ date: initialDate ?? '' });
                  setTitle('درخواست اصلاح تردد');
                  setBody('');
                }}
              >
                <Clock className="size-5" aria-hidden="true" />
                اصلاح تردد
              </Button>
              <Button
                className="h-auto min-h-20 flex-col gap-2 whitespace-normal px-2 py-3"
                type="button"
                aria-pressed={requestKind === 'other'}
                variant={requestKind === 'other' ? 'primary' : 'outline'}
                disabled={pending || uploading}
                onClick={() => {
                  setRequestKind('other');
                  setTitle('');
                  setBody('');
                  setLeave(null);
                  setMission(null);
                  setCorrection(null);
                }}
              >
                <Ellipsis className="size-5" aria-hidden="true" />
                سایر
              </Button>
            </div>
          </fieldset>
          {requestKind && requestKind !== 'other' && (
            <div
              className="sm:col-span-2 rounded-xl border bg-muted/40 p-3 text-sm"
              role="status"
            >
              {!branchId
                ? 'شعبه اصلی حساب هنوز تعیین نشده است.'
                : optionsLoading
                  ? 'در حال بررسی مسیر ارجاع…'
                  : leave && chosen
                    ? 'درخواست ابتدا برای جانشین ارسال می‌شود.'
                    : missingSubstitute
                      ? 'ابتدا جانشین خود را از همکاران در دسترس انتخاب کنید.'
                      : recipient && unit
                        ? 'درخواست به‌صورت خودکار برای ' +
                          automaticReviewerTitle(
                            leave || mission || correction
                              ? options?.policyRoute?.stage
                              : undefined,
                            options?.units.find((u) => u.id === unit)?.name,
                          ) +
                          ' ارسال می‌شود.'
                        : 'گیرندهٔ خودکار پیدا نشد. از منابع انسانی بخواهید واحد و مدیر مربوط به حساب شما را بررسی کند.'}
            </div>
          )}
          {requestKind === 'other' && (
            <label className="grid gap-3 text-sm font-semibold sm:col-span-2">
              موضوع درخواست *
              <Input
                name="requestSubject"
                required
                minLength={3}
                maxLength={200}
                value={title}
                disabled={pending || uploading}
                placeholder="مثلاً بررسی مدارک قرارداد استانبول"
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
          )}
          {requestKind && (
            <label className="grid gap-3 text-sm font-semibold sm:col-span-2">
              <span>
                {descriptionOptional
                  ? 'شرح درخواست (اختیاری)'
                  : 'شرح درخواست *'}
              </span>
              <Textarea
                name="requestDescription"
                required={!descriptionOptional}
                minLength={descriptionOptional ? 0 : 3}
                disabled={pending || uploading}
                rows={5}
                maxLength={leave ? 500 : 2000}
                placeholder={
                  (
                    {
                      advance: 'با سلام، درخواست پرداخت مساعده دارم.',
                      mission:
                        'با سلام، درخواست مأموریت مطابق زمان و مقصد درج‌شده را دارم.',
                      leave:
                        'با سلام، درخواست مرخصی مطابق تاریخ و مدت درج‌شده را دارم.',
                      correction:
                        'با سلام، لطفاً تردد ثبت‌شده را مطابق تاریخ و ساعت واقعی اصلاح کنید.',
                    } as Record<string, string>
                  )[requestKind] ??
                  'جزئیات مورد نیاز، زمان‌بندی و اطلاعات لازم برای رسیدگی را بنویسید.'
                }
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
          )}
          {requestKind === 'other' && (
            <RequestRecipientFields
              units={units}
              unitId={unit}
              recipientId={recipient}
              disabled={pending || uploading || optionsLoading}
              onUnitChange={(id) =>
                setManualRoute({ unitId: id, recipientId: '' })
              }
              onRecipientChange={(id) =>
                setManualRoute({ unitId: unit, recipientId: id })
              }
            />
          )}
          {requestKind === 'advance' && (
            <fieldset className="sm:col-span-2 grid gap-4 rounded-xl border p-4 sm:grid-cols-2">
              <legend className="px-2 font-semibold">جزئیات مساعده</legend>
              <label className="grid gap-2 text-sm sm:col-span-2">
                مبلغ درخواستی *
                <span className="relative block" dir="ltr">
                  <MoneyInput
                    className="pe-16 text-right tabular-nums"
                    required
                    value={advance.amount}
                    disabled={pending || uploading}
                    onValueChange={(value) => {
                      if (/^\d*$/.test(value))
                        setAdvance({ amount: value.replace(/^0+(?=\d)/, '') });
                    }}
                  />
                  <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground">
                    ریال
                  </span>
                </span>
              </label>
            </fieldset>
          )}
          {mission && (
            <MissionFields
              earliestEnd={tehranDay(
                0,
                now - (preview?.settings?.missionHours ?? 24) * 3600000,
              )}
              value={mission}
              onChange={setMission}
              disabled={pending || uploading}
            />
          )}
          {correction && (
            <CorrectionFields
              dateLimits={{
                minimumDate: tehranDay(
                  -(preview?.settings?.correctionDays ?? 7),
                  now,
                ),
                maximumDate: tehranDay(0, now),
              }}
              value={correction}
              onChange={setCorrection}
              preview={preview}
              disabled={pending}
            />
          )}
          {checking && (
            <p
              role="status"
              className="col-span-full text-sm text-muted-foreground"
            >
              در حال بررسی درخواست…
            </p>
          )}
          {issue && (
            <div className="col-span-full">
              <Alert tone="error" title={issue} />
            </div>
          )}
          {leave && preview?.bank && <BankSummary bank={preview.bank} />}
          {leave ? (
            <div className="col-span-full min-w-0 [&_fieldset]:bg-surface [--selection-surface:var(--surface)]">
              <LeaveFields
                hideReason
                value={leave}
                policy="employee"
                minimumDate={tehranDay(leave.mode === 'روزانه' ? 1 : -1, now)}
                onChange={(next) =>
                  setLeave({ ...next, confirmedBorrow: undefined })
                }
                users={choices}
                branchId={options?.requestBranchId ?? branchId ?? ''}
                disabled={pending || uploading}
                onBusy={setUploading}
              />
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {leaveSubmissionHint(leave.mode)}
                {!!preview?.minutes && (
                  <span className="block font-medium">
                    مدت درخواست {durationFa(preview.minutes)}
                    {!choices.length ? ' · ارجاع مستقیم بدون جانشین' : ''}
                  </span>
                )}
              </p>
              {preview?.borrowKey && (
                <BorrowNotice
                  preview={preview}
                  agreed={!unconfirmed}
                  onAgree={(confirmedBorrow) =>
                    setLeave({ ...leave, confirmedBorrow })
                  }
                />
              )}
              {leaveError && <Alert tone="error" title={leaveError} />}
            </div>
          ) : null}
          {error ? (
            <div className="sm:col-span-2">
              <Alert tone="error" title={error} />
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
                  !requestKind ||
                  !!leaveError ||
                  checking ||
                  !!issue ||
                  (requestKind === 'advance' &&
                    !/^[1-9]\d{0,17}$/.test(advance.amount)) ||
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
