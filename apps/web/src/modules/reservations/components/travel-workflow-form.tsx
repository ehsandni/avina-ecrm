'use client';
import { ReservationInsuranceDocuments } from './reservation-insurance-documents';
import { reservationHasTransfer } from '@nora/contracts';
import { NativeSearchSelect } from '@/components/ui/native-search-select';

import { useEffect, useState } from 'react';
import type {
  ReservationIntakeV1,
  TravelDeliveryAuthorizationV1,
  TravelWorkflowCommandV1,
  TravelWorkflowStateV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-controls';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import { agencyClient } from '@/modules/organizations/api/agency-client';
import type { MasterDataRecord } from '@nora/contracts';
import { SupplierHotelDocuments } from './travel-document';
import { reservationHotelStays } from '@nora/contracts';
import { TravelDocument } from './travel-document';
import { ReservationSettings } from './reservation-settings';
import { ReservationTickets } from './reservation-tickets';
import { VoucherLeaderEditor } from './voucher-leader-editor';
import { hasSentReservationForm } from '../model/voucher-readiness';

export async function travelRequest<T>(
  path: string,
  body?: unknown,
  method: 'PATCH' | 'POST' = 'PATCH',
): Promise<T> {
  const base = getPublicApiBaseUrl();
  if (!base) throw new Error('نشانی سرور تنظیم نشده است.');
  const send = () =>
    fetch(`${base}/${path}`, {
      credentials: 'include',
      cache: 'no-store',
      ...(body === undefined
        ? {}
        : {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
    });
  let response = await send();
  if (response.status === 401 && (await refreshAuthenticatedSession(base)))
    response = await send();
  const result = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      typeof result?.error?.message === 'string'
        ? result.error.message
        : typeof result?.message === 'string'
          ? result.message
          : 'عملیات انجام نشد؛ مجوز و اتصال را بررسی کنید.',
    );
  return result as T;
}
type WorkflowIntake = ReservationIntakeV1 & {
  financeCase?: {
    purchaseSources: { id: string; label: string; currencyCode: string }[];
    version: number;
    cancellationRequested: boolean;
    cancellationReason?: string;
    cases: { title: string; status: string; reason: string }[];
  };
  workflow: TravelWorkflowStateV1;
};
export function workflowOperationNote(
  operation: TravelWorkflowCommandV1['action'],
  note: string,
) {
  if (operation === 'BRANDING') return 'انتخاب سربرگ خروجی';
  return (
    note.trim() ||
    (operation === 'REQUEST_SUPPLIER'
      ? 'ثبت ارسال فرم رزرواسیون به کارگزار'
      : '')
  );
}

export function TravelWorkflowForm({
  id,
  action,
  readOnly = false,
}: {
  id: string;
  action: string;
  readOnly?: boolean;
}) {
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [editingForm, setEditingForm] = useState(false);
  const [leaderEditorOpen, setLeaderEditorOpen] = useState(false);
  const [intake, setIntake] = useState<WorkflowIntake>();
  const [, setDelivery] = useState<TravelDeliveryAuthorizationV1>();
  const [brandKind, setBrandKind] = useState<'OWN' | 'AGENCY' | 'NONE'>('OWN');
  const [agencyId, setAgencyId] = useState('');
  const [search, setSearch] = useState('');
  const [agencies, setAgencies] = useState<MasterDataRecord[]>([]);
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [acknowledge, setAcknowledge] = useState(false);
  const [error, setError] = useState('');
  const [outcomes, setOutcomes] = useState<
    Record<
      string,
      { status: string; fee: string; currencyCode: string; reference: string }
    >
  >({});
  const [caseKind, setCaseKind] = useState('CONTRACT_FINAL_REVIEW');
  const [caseAttempt, setCaseAttempt] = useState<{
    signature: string;
    operationId: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [ages, setAges] = useState<TravelWorkflowStateV1['ageOverrides']>({});
  const [dataRevision, setDataRevision] = useState(0);
  useEffect(() => {
    const refresh = () => {
      if (!settingsDirty) setDataRevision((v) => v + 1);
    };
    window.addEventListener('reservation-workflow-changed', refresh);
    return () =>
      window.removeEventListener('reservation-workflow-changed', refresh);
  }, [settingsDirty]);
  useEffect(() => {
    let active = true;
    if (action === 'بیمه‌نامه') return;
    void travelRequest<{
      data: WorkflowIntake;
      delivery: TravelDeliveryAuthorizationV1;
    }>(`reservations/requests/${id}/workflow${readOnly ? '?historical=1' : ''}`)
      .then((result) => {
        if (!active) return;
        setIntake(result.data);
        const branding = result.data.workflow.branding;
        setBrandKind(
          (action === 'بلیط' && branding?.ticketWithoutLogo === true) ||
            (action === 'واچر' && branding?.voucherWithoutLogo === true)
            ? 'NONE'
            : (branding?.kind ?? 'OWN'),
        );
        setAgencyId(branding?.kind === 'AGENCY' ? branding.referenceId : '');
        setDelivery(result.delivery);
        setOrder(
          result.data.workflow.roomOrder.length
            ? result.data.workflow.roomOrder
            : [...result.data.snapshot.passengerIds],
        );
        setAges(result.data.workflow.ageOverrides);
      })
      .catch((e) => {
        if (active) setError(String(e.message));
      });
    return () => {
      active = false;
    };
  }, [id, dataRevision, readOnly, action]);
  async function run(operation: TravelWorkflowCommandV1['action']) {
    if (!intake || busy || readOnly) return;
    const operationNote = workflowOperationNote(operation, note);
    if (operation === 'NOTE' && !operationNote) {
      setError('توضیح / دلیل عملیات را وارد کنید.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const { data } = await travelRequest<{ data: TravelWorkflowStateV1 }>(
        `reservations/requests/${id}/workflow`,
        {
          action: operation,
          expectedVersion: intake.workflow.version,
          note: operationNote,
          branding: {
            kind:
              brandKind === 'NONE'
                ? (intake.workflow.branding?.kind ?? 'OWN')
                : brandKind,
            referenceId:
              brandKind === 'NONE'
                ? (intake.workflow.branding?.referenceId ?? agencyId)
                : agencyId,
            ...(action === 'بلیط'
              ? { ticketWithoutLogo: brandKind === 'NONE' }
              : action === 'واچر'
                ? { voucherWithoutLogo: brandKind === 'NONE' }
                : {}),
          },
          supplierReference: reference,
          insuranceReference: reference,
          acknowledgeMissingInsurance: acknowledge,
          roomOrder: order,
          ageOverrides: ages,
        },
      );
      setIntake({ ...intake, workflow: data });
      setNote('');
      window.dispatchEvent(new Event('reservation-workflow-changed'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ثبت انجام نشد.');
    } finally {
      setBusy(false);
    }
  }
  if (action === 'بیمه‌نامه') return <ReservationInsuranceDocuments id={id} />;
  if (!intake) return <p role="status">{error || 'در حال دریافت اطلاعات…'}</p>;
  const state = intake.workflow;
  const requiresParty = reservationHasTransfer(intake.snapshot);
  const SupplierDocument =
    reservationHotelStays(intake.snapshot).length > 1
      ? SupplierHotelDocuments
      : TravelDocument;
  if (readOnly)
    return (
      <SupplierDocument
        historical
        intake={{
          ...intake,
          workflow: {
            ...intake.workflow,
            ...(intake.workflow.sentSupplierFormSettings
              ? {
                  supplierFormSettings:
                    intake.workflow.sentSupplierFormSettings,
                }
              : {}),
          },
        }}
      />
    );
  const closed = state.voucherIssued || state.supplierStatus === 'CANCELLED';
  const issuedForm = Boolean(
    Object.values(state.hotelSupplierForms ?? {}).some(
      (entry) => entry.sentSettings,
    ) ||
    state.sentSupplierFormSettings ||
    state.voucherIssued ||
    (Number.isSafeInteger(state.sentSupplierFormVersion) &&
      (state.sentSupplierFormVersion ?? 0) > 0),
  );
  if (action === 'رزرواسیون' && !editingForm && issuedForm)
    return (
      <div className="grid gap-3" dir="rtl">
        <Button
          variant="outline"
          disabled={busy || state.supplierStatus === 'CANCELLED'}
          onClick={() => setEditingForm(true)}
        >
          اصلاح
        </Button>
        <SupplierDocument
          downloadLabel="دانلود"
          intake={{
            ...intake,
            workflow: {
              ...state,
              ...(state.sentSupplierFormSettings
                ? { supplierFormSettings: state.sentSupplierFormSettings }
                : {}),
            },
          }}
        />
      </div>
    );
  return (
    <div className="grid gap-4" dir="rtl">
      {!readOnly && intake.financeCase && (
        <section className="grid gap-2 rounded border p-3">
          <strong>ارجاع پرونده به مالی</strong>
          {intake.financeCase.cancellationRequested && (
            <p>درخواست کنسلی فروش · {intake.financeCase.cancellationReason}</p>
          )}
          {intake.financeCase.cases.map((r, i) => (
            <p key={i}>
              {r.title} ·{' '}
              {(
                {
                  APPROVED: 'تأیید شد',
                  NEW: 'در انتظار بررسی',
                  REJECTED: 'رد شد',
                  CORRECTION_REQUIRED: 'نیازمند اصلاح',
                } as Record<string, string>
              )[r.status] ?? r.status}{' '}
              · {r.reason}
            </p>
          ))}
          <select
            aria-label="نوع ارجاع"
            value={caseKind}
            onChange={(e) => setCaseKind(e.target.value)}
          >
            <option value="CONTRACT_FINAL_REVIEW">رسیدگی نهایی پرونده</option>
            <option value="CONTRACT_AMENDMENT">بررسی الحاقیه</option>
            <option value="CANCELLATION_RESULT">
              نتیجه کنسلی و هزینه‌های واقعی خدمات
            </option>
          </select>
          {caseKind === 'CANCELLATION_RESULT' &&
            intake.financeCase.purchaseSources.map((p) => {
              const row = outcomes[p.id] ?? {
                status: '',
                fee: '',
                currencyCode: p.currencyCode,
                reference: '',
              };
              const patch = (v: Partial<typeof row>) =>
                setOutcomes((all) => ({ ...all, [p.id]: { ...row, ...v } }));
              return (
                <fieldset
                  key={p.id}
                  className="grid gap-2 border p-2 sm:grid-cols-2"
                >
                  <legend>{p.label}</legend>
                  <label>
                    نتیجه واقعی
                    <select
                      value={row.status}
                      onChange={(e) => patch({ status: e.target.value })}
                    >
                      <option value="">انتخاب کنید</option>
                      <option value="CANCELLED">کنسل شد</option>
                      <option value="RETAINED">برقرار ماند</option>
                      <option value="PENDING">در انتظار پاسخ</option>
                    </select>
                  </label>
                  <label>
                    هزینه قطعی
                    <input
                      value={row.fee}
                      inputMode="decimal"
                      onChange={(e) => patch({ fee: e.target.value })}
                    />
                  </label>
                  <label>
                    ارز
                    <input
                      readOnly={!!p.currencyCode}
                      value={row.currencyCode}
                      onChange={(e) =>
                        patch({ currencyCode: e.target.value.toUpperCase() })
                      }
                    />
                  </label>
                  <label>
                    مرجع پاسخ تأمین‌کننده
                    <input
                      value={row.reference}
                      onChange={(e) => patch({ reference: e.target.value })}
                    />
                  </label>
                </fieldset>
              );
            })}
          <label>
            شرح نتیجه و مستندات
            <Textarea
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <Button
            disabled={busy || !note.trim()}
            onClick={async () => {
              if (!intake.financeCase) return;
              setBusy(true);
              setError('');
              const v = intake.financeCase.version;
              const rows =
                caseKind === 'CANCELLATION_RESULT'
                  ? intake.financeCase.purchaseSources.map((p) => ({
                      sourceId: p.id,
                      ...outcomes[p.id],
                    }))
                  : undefined;
              const signature = JSON.stringify([id, caseKind, v, note, rows]);
              const operationId =
                caseAttempt?.signature === signature
                  ? caseAttempt.operationId
                  : crypto.randomUUID();
              setCaseAttempt({ signature, operationId });
              try {
                await travelRequest(
                  'reservations/requests/' + id + '/finance-review',
                  {
                    kind: caseKind,
                    contractVersion: v,
                    operationId,
                    reason: note,
                    outcomes: rows,
                  },
                  'POST',
                );
                setNote('');
                setCaseAttempt(undefined);
                setDataRevision((r) => r + 1);
              } catch (e) {
                setError(e instanceof Error ? e.message : 'ارجاع انجام نشد.');
              } finally {
                setBusy(false);
              }
            }}
          >
            ارسال برای بررسی مالی
          </Button>
        </section>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!closed && ['بلیط', 'واچر'].includes(action) && (
        <section className="grid gap-2 rounded border border-border p-3">
          <p>خروجی با سربرگ خودمان باشد؟</p>
          <label>
            <input
              type="radio"
              checked={brandKind === 'OWN'}
              onChange={() => setBrandKind('OWN')}
            />{' '}
            بله، شرکت قرارداد
          </label>
          <label>
            <input
              type="radio"
              checked={brandKind === 'AGENCY'}
              onChange={() => setBrandKind('AGENCY')}
            />{' '}
            خیر، آژانس دیگر
          </label>
          {['بلیط', 'واچر'].includes(action) && (
            <label>
              <input
                type="radio"
                checked={brandKind === 'NONE'}
                onChange={() => setBrandKind('NONE')}
              />{' '}
              بدون لوگو
            </label>
          )}
          {brandKind === 'AGENCY' && (
            <>
              <Input
                aria-label="جست‌وجوی آژانس"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Button
                onClick={() => {
                  void agencyClient
                    .list({
                      search,
                      status: 'active',
                      page: 1,
                      pageSize: 30,
                      role: 'AGENCY',
                    })
                    .then((r) => setAgencies([...r.data]))
                    .catch(() => setError('جست‌وجوی آژانس انجام نشد.'));
                }}
              >
                جست‌وجوی آژانس
              </Button>
              <NativeSearchSelect
                aria-label="انتخاب آژانس"
                className="bg-surface border border-border p-2"
                value={agencyId}
                onChange={(e) => setAgencyId(e.target.value)}
              >
                <option value="">انتخاب آژانس</option>
                {agencies.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSearchSelect>
            </>
          )}
          <Button
            disabled={busy || (brandKind === 'AGENCY' && !agencyId)}
            onClick={() => void run('BRANDING')}
          >
            ثبت سربرگ
          </Button>
          <p>
            {(action === 'بلیط' &&
              state.branding?.ticketWithoutLogo === true) ||
            (action === 'واچر' && state.branding?.voucherWithoutLogo === true)
              ? 'بدون لوگو'
              : (state.branding?.name ?? 'سربرگ انتخاب نشده')}
          </p>
        </section>
      )}
      {action === 'بلیط' &&
        state.branding &&
        state.supplierStatus !== 'CANCELLED' && (
          <Button onClick={() => setTicket(true)}>مشاهده بلیط مسافران</Button>
        )}
      {ticket && (
        <ReservationTickets
          request={intake}
          branding={state.branding}
          onClose={() => setTicket(false)}
        />
      )}
      {(action === 'واچر' || action === 'Confirmation') && (
        <>
          {!closed && requiresParty && hasSentReservationForm(state) && (
            <section className="grid gap-2 rounded border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>تورلیدر واچر</strong>
                  <p className="text-sm text-muted-foreground">
                    {state.voucherSettings?.text.leaderName
                      ? `${state.voucherSettings.text.leaderName} · ${state.voucherSettings.text.leaderPhone || 'شماره ثبت نشده'}`
                      : 'تورلیدری انتخاب نشده است.'}
                  </p>
                </div>
                <Button onClick={() => setLeaderEditorOpen((open) => !open)}>
                  {leaderEditorOpen ? 'بستن انتخاب تورلیدر' : 'انتخاب تورلیدر'}
                </Button>
              </div>
              {leaderEditorOpen && (
                <VoucherLeaderEditor
                  key={`${intake.id}:${state.version}`}
                  intake={intake}
                  onDirty={() => setSettingsDirty(true)}
                  onSaved={(workflow) => {
                    setIntake({ ...intake, workflow });
                    setSettingsDirty(false);
                    setLeaderEditorOpen(false);
                  }}
                />
              )}
            </section>
          )}
          {(state.voucherIssued || hasSentReservationForm(state)) &&
            (state.voucherIssued ||
              !requiresParty ||
              state.voucherSettings?.brokerId) &&
            !settingsDirty && (
              <TravelDocument
                key={`${intake.id}:${state.version}`}
                intake={intake}
                voucher={action === 'واچر' || action === 'Confirmation'}
              />
            )}
        </>
      )}
      {action === 'رزرواسیون' && editingForm && (
        <Button variant="outline" onClick={() => setEditingForm(false)}>
          بازگشت به فرم صادرشده
        </Button>
      )}
      {action === 'رزرواسیون' && (editingForm || !issuedForm) && (
        <ReservationSettings
          key={`${id}:${intake.contractVersion}`}
          intake={intake}
          onDirty={() => setSettingsDirty(true)}
          showDocument
          onSaved={(workflow) => {
            setIntake({
              ...intake,
              workflow,
              ...(workflow.appliedContractVersion
                ? { contractEditVersion: workflow.appliedContractVersion }
                : {}),
            });
            setSettingsDirty(false);
            if (
              reservationHotelStays(intake.snapshot).length <= 1 &&
              workflow.sentSupplierFormVersion === workflow.version
            )
              setEditingForm(false);
          }}
        />
      )}
      {action === 'Confirmation' &&
        requiresParty &&
        !closed &&
        hasSentReservationForm(state) && (
          <VoucherLeaderEditor
            key={intake.id}
            intake={intake}
            onDirty={() => setSettingsDirty(true)}
            onSaved={(workflow) => {
              setIntake({ ...intake, workflow });
              setSettingsDirty(false);
            }}
          />
        )}
      {(action === 'واچر' || action === 'Confirmation') &&
        !closed &&
        !hasSentReservationForm(state) && (
          <p role="status">
            ابتدا فرم رزرواسیون را آماده و ارسال درخواست به کارگزار را ثبت کنید؛
            سپس صدور واچر فعال می‌شود.
          </p>
        )}
      {action === 'ویرایش' && (
        <div className="grid gap-2">
          <p>
            ترتیب اسکان و رده سنی عملیاتی؛ تاریخ تولد پرونده مشتری تغییر
            نمی‌کند.
          </p>
          {order.map((id, index) => (
            <div key={id} className="flex items-center gap-2">
              <span>
                {intake.snapshot.passengerAssignments?.find(
                  (p) => p.customerId === id,
                )?.displayNameSnapshot ?? id}
              </span>
              <Button
                disabled={closed || !index}
                onClick={() =>
                  setOrder((list) => {
                    const next = [...list];
                    [next[index - 1], next[index]] = [
                      next[index]!,
                      next[index - 1]!,
                    ];
                    return next;
                  })
                }
              >
                بالا
              </Button>
              <NativeSearchSelect
                aria-label="رده سنی عملیاتی"
                className="rounded border border-border bg-surface p-2"
                disabled={closed}
                value={ages[id] ?? ''}
                onChange={(e) =>
                  setAges((current) => {
                    const next = { ...current };
                    if (e.target.value)
                      next[id] = e.target.value as 'ADULT' | 'CHILD' | 'INFANT';
                    else delete next[id];
                    return next;
                  })
                }
              >
                <option value="">طبق قرارداد</option>
                <option value="ADULT">بزرگسال</option>
                <option value="CHILD">کودک</option>
                <option value="INFANT">نوزاد</option>
              </NativeSearchSelect>
            </div>
          ))}
        </div>
      )}
      {!closed && action !== 'بلیط' && (
        <>
          {(action === 'Confirmation' ||
            action === 'واچر' ||
            action === 'بیمه‌نامه') && (
            <label>
              {action === 'بیمه‌نامه'
                ? 'شماره بیمه‌نامه صادرشده'
                : 'مرجع تأیید کارگزار'}
              <Input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={200}
              />
            </label>
          )}
          {action !== 'رزرواسیون' && (
            <label>
              {action === 'Confirmation' ? 'یادداشت' : 'توضیح / دلیل عملیات'}
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
              />
            </label>
          )}
          {(action === 'واچر' ||
            (action === 'Confirmation' && !intake.financeCase)) &&
            !state.insuranceIssued && (
              <label className="rounded border border-amber-500 p-3">
                <p>
                  بیمه هنوز صادر نشده است. در صورت عدم تمایل مسافر می‌توانید
                  ادامه دهید.
                </p>
                <input
                  type="checkbox"
                  checked={acknowledge}
                  onChange={(e) => setAcknowledge(e.target.checked)}
                />{' '}
                ادامه بدون بیمه
              </label>
            )}
          <div className="flex flex-wrap gap-2">
            {action === 'Confirmation' && (
              <>
                <Button
                  disabled={
                    busy ||
                    settingsDirty ||
                    (!intake.financeCase &&
                      requiresParty &&
                      !state.voucherSettings?.brokerId) ||
                    !hasSentReservationForm(state) ||
                    state.supplierStatus !== 'REQUESTED' ||
                    (!intake.financeCase &&
                      !state.insuranceIssued &&
                      !acknowledge)
                  }
                  onClick={() => void run('CONFIRM_SUPPLIER')}
                >
                  {intake.financeCase
                    ? 'ثبت تأیید کارگزار'
                    : 'تأیید کارگزار و صدور واچر هتل برای فروش'}
                </Button>
                <Button disabled={busy} onClick={() => void run('CANCEL')}>
                  ابطال درخواست با دلیل
                </Button>
              </>
            )}
            {action === 'بیمه‌نامه' && (
              <Button disabled={busy} onClick={() => void run('INSURANCE')}>
                ثبت بیمه‌نامه صادرشده
              </Button>
            )}
            {action === 'واچر' && (
              <Button
                disabled={
                  busy ||
                  settingsDirty ||
                  (requiresParty && !state.voucherSettings?.brokerId) ||
                  !hasSentReservationForm(state) ||
                  !(
                    intake.financeCase
                      ? ['CONFIRMED']
                      : ['REQUESTED', 'CONFIRMED']
                  ).includes(state.supplierStatus) ||
                  (!state.insuranceIssued && !acknowledge)
                }
                onClick={() =>
                  void run(
                    state.supplierStatus === 'REQUESTED'
                      ? 'CONFIRM_SUPPLIER'
                      : 'ISSUE_VOUCHER',
                  )
                }
              >
                {intake.financeCase ? 'صدور واچر' : 'تأیید کارگزار و صدور واچر'}
              </Button>
            )}
            {action === 'واچر' && (
              <Button disabled={busy} onClick={() => void run('CANCEL')}>
                ابطال درخواست با دلیل
              </Button>
            )}
            {action === 'ویرایش' && (
              <Button disabled={busy} onClick={() => void run('ARRANGEMENT')}>
                ثبت ترتیب و رده سنی
              </Button>
            )}
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {action === 'رزرواسیون' && state.supplierStatus === 'REQUESTED' && (
            <p role="status">ارسال درخواست ثبت شد؛ در انتظار تأیید کارگزار.</p>
          )}
        </>
      )}
      {state.updatedAt && (
        <p className="text-xs text-muted-foreground">
          آخرین ثبت: {new Date(state.updatedAt).toLocaleString('fa-IR')} ·{' '}
          {state.note}
        </p>
      )}
    </div>
  );
}
