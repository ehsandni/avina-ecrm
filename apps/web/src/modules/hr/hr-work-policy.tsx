'use client';
import { useEffect, useState } from 'react';
import {
  type HrPolicyPanel,
  type HrPolicySettings,
  type WorkbenchPolicyDraft,
} from '@nora/contracts';
import { Alert, Button, Input, Textarea } from '@/components/ui';
import { DatePicker } from '@/components/ui/date-picker';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import {
  BankSummary,
  BorrowNotice,
  CorrectionFields,
  readyPreview,
  usePolicyPreview,
  durationFa,
  monthsFa,
} from '@/modules/workbench/work-policy-fields';
import {
  MissionFields,
  emptyMission,
} from '@/modules/workbench/mission-fields';
import { LeaveFields } from './leave-fields';
import { hrRequest } from './hr-api';
import { showActionResult } from '@/components/ui/toast';

const calendar = () => {
  const parts = new Intl.DateTimeFormat('en-u-ca-persian', {
    year: 'numeric',
    month: 'numeric',
    timeZone: 'Asia/Tehran',
  }).formatToParts(new Date());
  return {
    year: Number(parts.find((p) => p.type === 'year')?.value),
    month: Number(parts.find((p) => p.type === 'month')?.value),
  };
};
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tehran' }).format(
    new Date(),
  );
type Update = (body: Record<string, unknown>) => Promise<void>;
function SelectPeriod({
  value,
  setValue,
  opening = false,
}: {
  value: number;
  setValue: (month: number) => void;
  opening?: boolean;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {opening ? 'سهمیه مورد اصلاح' : 'ماه'}
      <NativeSearchSelect
        value={String(value)}
        onChange={(e) => setValue(Number(e.target.value))}
      >
        {monthsFa.map((name, index) =>
          index || opening ? (
            <option key={index} value={index}>
              {name}
            </option>
          ) : null,
        )}
      </NativeSearchSelect>
    </label>
  );
}

export function HrWorkPolicy({ onChanged }: { onChanged: () => void }) {
  const [scope, setScope] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    void hrRequest<string[]>('/work-policy/scope')
      .then((ids) => {
        if (active) setScope(ids);
      })
      .catch(() => {
        if (active) setScope([]);
      });
    return () => {
      active = false;
    };
  }, []);
  const branch = scope[0];
  const [open, setOpen] = useState(false);
  if (!branch) return null;
  return (
    <section className="rounded-2xl border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">مدیریت کارکرد و بانک مرخصی</h2>
        <Button
          type="button"
          variant="outline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'بستن' : 'بررسی و اصلاح کارکرد'}
        </Button>
      </div>
      {open && <ManagerPanel branch={branch} onChanged={onChanged} />}
    </section>
  );
}
function ManagerPanel({
  branch,
  onChanged,
}: {
  branch: string;
  onChanged: () => void;
}) {
  const [period, setPeriod] = useState(calendar);
  const [person, setPerson] = useState('');
  const [unit, setUnit] = useState('');
  const [tab, setTab] = useState('bank');
  const [data, setData] = useState<{ key: string; panel: HrPolicyPanel }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const query = new URLSearchParams({
    branchId: branch,
    year: String(period.year),
    month: String(period.month),
  }).toString();
  const key = query + '-' + revision;
  useEffect(() => {
    let active = true;
    void hrRequest<HrPolicyPanel>('/work-policy?' + query)
      .then((panel) => {
        if (active) {
          setData({ key, panel });
          setError('');
        }
      })
      .catch((e: unknown) => {
        if (active)
          setError(
            e instanceof Error ? e.message : 'دریافت اطلاعات انجام نشد.',
          );
      });
    return () => {
      active = false;
    };
  }, [query, key]);
  const panel = data?.key === key ? data.panel : undefined;
  const employees =
    panel?.employees.filter((e) => !unit || e.unit === unit) ?? [];
  const item = employees.find((e) => e.employeeId === person);
  const [attempt, setAttempt] = useState<{ raw: string; id: string }>();
  const send: Update = async (body) => {
    if (busy) return;
    const raw = JSON.stringify({ ...body, branchId: branch });
    const id = attempt?.raw === raw ? attempt.id : crypto.randomUUID();
    setAttempt({ raw, id });
    setBusy(true);
    setError('');
    try {
      await hrRequest('/work-policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': id },
        body: raw,
      });
      setAttempt(undefined);
      showActionResult('مدیریت کارکرد', 'تغییر و دلیل آن در سوابق ثبت شد.');
      setRevision((r) => r + 1);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ثبت انجام نشد.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap gap-2">
        {Object.entries({
          bank: 'بانک مرخصی',
          manual: 'ثبت و اصلاح دستی',
          rates: 'نرخ‌ها و مهلت‌ها',
          history: 'سوابق تغییرات',
        }).map(([id, title]) => (
          <Button
            type="button"
            key={id}
            disabled={busy}
            size="sm"
            variant={tab === id ? 'primary' : 'outline'}
            aria-pressed={tab === id}
            onClick={() => {
              setTab(id);
              setError('');
            }}
          >
            {title}
          </Button>
        ))}
      </div>
      {tab !== 'rates' && (
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tab === 'bank' && (
            <>
              <label className="grid gap-1 text-sm">
                سال شمسی
                <NativeSearchSelect
                  value={String(period.year)}
                  onChange={(e) =>
                    setPeriod({ ...period, year: Number(e.target.value) })
                  }
                >
                  {Array.from(
                    { length: Math.max(2, calendar().year - 1405 + 2) },
                    (_, i) => 1405 + i,
                  ).map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </NativeSearchSelect>
              </label>
              <SelectPeriod
                value={period.month}
                setValue={(month) => setPeriod({ ...period, month })}
              />
            </>
          )}
          <label className="grid gap-1 text-sm">
            واحد
            <NativeSearchSelect
              value={unit}
              onChange={(e) => {
                setUnit(e.target.value);
                setPerson('');
              }}
            >
              <option value="">همه واحدها</option>
              {[...new Set(panel?.employees.map((e) => e.unit))].map((u) => (
                <option key={u}>{u}</option>
              ))}
            </NativeSearchSelect>
          </label>
          <label className="grid gap-1 text-sm">
            کارمند
            <NativeSearchSelect
              value={person}
              onChange={(e) => setPerson(e.target.value)}
            >
              <option value="">
                {tab === 'manual' ? 'انتخاب کارمند' : 'همه کارکنان'}
              </option>
              {employees.map((e) => (
                <option key={e.employeeId} value={e.employeeId}>
                  {e.name} · {e.code}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
        </div>
      )}
      {!panel && !error && <p role="status">در حال دریافت اطلاعات…</p>}
      {panel && tab === 'bank' && (
        <div className="space-y-4">
          {item ? (
            <>
              <BankSummary bank={item.bank} />
              <EditOpening
                key={item.employeeId + key}
                employee={item}
                busy={busy}
                send={send}
              />
              {(period.year > 1405 || period.month >= 10) && (
                <details
                  key={'replay' + item.employeeId + key}
                  className="rounded-xl border p-3"
                >
                  <summary className="cursor-pointer font-semibold">
                    محاسبه مجدد کارکرد ماه انتخابی
                  </summary>
                  <p className="my-2 text-sm text-muted-foreground">
                    فقط روزهای پایان‌یافته با تردد یا کارکرد ثبت‌شده بازبینی
                    می‌شوند. حقوق پرداخت‌شده تغییری نمی‌کند.
                  </p>
                  <Reason
                    busy={busy}
                    onSubmit={(reason) =>
                      send({
                        operation: 'recalculate',
                        employeeId: item.employeeId,
                        ...period,
                        reason,
                      })
                    }
                  />
                </details>
              )}
            </>
          ) : (
            <div className="max-h-96 overflow-auto rounded-xl border">
              <table className="w-full whitespace-nowrap text-start text-sm">
                <thead className="sticky top-0 bg-muted">
                  <tr>
                    {[
                      'کارمند',
                      'واحد',
                      'مانده ماه',
                      'رزرو',
                      'مصرف سال',
                      'ذخیره گذشته',
                      'ماه‌های آینده',
                      'مانده انتقالی',
                      'قابل استفاده',
                    ].map((label) => (
                      <th className="p-3 text-start" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {employees.map((e) => (
                    <tr key={e.employeeId} className="border-t">
                      <td className="p-3">
                        <button
                          type="button"
                          className="font-semibold text-primary underline"
                          onClick={() => setPerson(e.employeeId)}
                        >
                          {e.name} · {e.code}
                        </button>
                      </td>
                      <td className="p-3">{e.unit}</td>
                      {[
                        e.bank.months[period.month - 1]!.remaining,
                        e.bank.reserved,
                        e.bank.used,
                        e.bank.frozen,
                        e.bank.future,
                        e.bank.carryRemaining,
                        e.bank.available,
                      ].map((n, i) => (
                        <td key={i} className="p-3">
                          {durationFa(n)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      {panel &&
        tab === 'manual' &&
        (item ? (
          <ManualEntry
            key={item.employeeId + key}
            employeeId={item.employeeId}
            branch={branch}
            busy={busy}
            send={send}
          />
        ) : (
          <p className="text-sm">
            برای ثبت درخواست خارج از مهلت یا اصلاح تردد، کارمند را انتخاب کنید.
          </p>
        ))}
      {panel && tab === 'rates' && (
        <RateEditor key={key} rates={panel.settings} busy={busy} send={send} />
      )}
      {panel && tab === 'history' && (
        <div className="max-h-96 divide-y overflow-auto">
          {panel.history
            .filter((r) =>
              person
                ? r.employeeId === person
                : !unit || employees.some((e) => e.employeeId === r.employeeId),
            )
            .map((r) => (
              <div key={r.id} className="space-y-2 py-3 text-sm">
                <p className="font-semibold">
                  {r.title} · {r.status}
                </p>
                <p className="text-muted-foreground">
                  {r.actor} ·{' '}
                  {new Date(r.at).toLocaleString('fa-IR', {
                    timeZone: 'Asia/Tehran',
                  })}
                </p>
                <p>{r.reason}</p>
                {r.manualId && r.status === 'تأییدشده' && (
                  <details>
                    <summary className="cursor-pointer text-destructive">
                      لغو ثبت دستی
                    </summary>
                    <Reason
                      busy={busy}
                      onSubmit={(reason) =>
                        send({
                          operation: 'cancel',
                          manualId: r.manualId,
                          reason,
                        })
                      }
                    />
                  </details>
                )}
              </div>
            ))}
        </div>
      )}
      {error && <Alert tone="error" title={error} />}
    </div>
  );
}
function Reason({
  busy,
  onSubmit,
  disabled = false,
}: {
  busy: boolean;
  disabled?: boolean;
  onSubmit: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  return (
    <div className="col-span-full grid gap-2">
      <label className="grid gap-2 text-sm">
        شرح و دلیل ثبت *
        <Textarea
          value={reason}
          maxLength={500}
          disabled={busy}
          rows={2}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <Button
        type="button"
        className="justify-self-start"
        disabled={busy || disabled || !reason.trim()}
        onClick={() => void onSubmit(reason.trim())}
      >
        {busy ? 'در حال ثبت…' : 'ثبت تغییرات'}
      </Button>
    </div>
  );
}
function EditOpening({
  employee,
  busy,
  send,
}: {
  employee: HrPolicyPanel['employees'][number];
  busy: boolean;
  send: Update;
}) {
  const bank = employee.bank;
  const [month, setMonth] = useState(bank.month);
  const start = (m: number) => (m ? bank.months[m - 1]!.quota : bank.carried);
  const [minutes, setMinutes] = useState(String(start(month)));
  return (
    <details className="rounded-xl border p-3">
      <summary className="cursor-pointer font-semibold">
        اصلاح سهمیه اولیه یا مانده انتقالی
      </summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <SelectPeriod
          value={month}
          opening
          setValue={(n) => {
            setMonth(n);
            setMinutes(String(start(n)));
          }}
        />
        <label className="grid gap-1 text-sm">
          سهمیه پیش از کسر درخواست‌ها (دقیقه)
          <Input
            type="number"
            min={0}
            step={1}
            max={month ? 1200 : 4320}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
        <p className="col-span-full text-xs text-muted-foreground">
          مرخصی‌های ثبت‌شده و در انتظار بررسی از این مقدار کم می‌شوند.
        </p>
        <Reason
          busy={busy}
          disabled={!minutes || Number(minutes) === start(month)}
          onSubmit={(reason) =>
            send({
              operation: 'opening',
              employeeId: employee.employeeId,
              year: bank.year,
              month,
              minutes: Number(minutes),
              reason,
            })
          }
        />
      </div>
    </details>
  );
}
function RateEditor({
  rates,
  busy,
  send,
}: {
  rates: HrPolicySettings[];
  busy: boolean;
  send: Update;
}) {
  const [settings, setSettings] = useState({
    ...rates.find((r) => r.effectiveFrom <= today())!,
    effectiveFrom: today(),
  });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">
        تاریخ اجرا
        <DatePicker
          value={settings.effectiveFrom}
          onChange={(effectiveFrom) =>
            setSettings({ ...settings, effectiveFrom })
          }
        />
      </label>
      {(
        [
          ['hourlyBonusToman', 'پاداش هر ساعت کامل (تومان)'],
          ['missingMinuteToman', 'جریمه هر دقیقه کسری (تومان)'],
          ['missionHours', 'مهلت پس از پایان مأموریت (ساعت)'],
          ['correctionDays', 'مهلت اصلاح تردد (روز)'],
        ] as const
      ).map(([k, label]) => (
        <label key={k} className="grid gap-1 text-sm">
          {label}
          <Input
            type="number"
            min="0"
            step="1"
            value={settings[k]}
            onChange={(e) =>
              setSettings({ ...settings, [k]: Number(e.target.value) })
            }
          />
        </label>
      ))}
      <Reason
        busy={busy}
        onSubmit={(reason) => send({ operation: 'rates', settings, reason })}
      />
      <details className="col-span-full text-sm">
        <summary className="cursor-pointer">سوابق نرخ‌ها و مهلت‌ها</summary>
        {rates.map((r, i) => (
          <p key={i} className="mt-2">
            {r.effectiveFrom} · پاداش{' '}
            {r.hourlyBonusToman.toLocaleString('fa-IR')} تومان · جریمه{' '}
            {r.missingMinuteToman.toLocaleString('fa-IR')} تومان · مأموریت{' '}
            {r.missionHours} ساعت · اصلاح تردد {r.correctionDays} روز
          </p>
        ))}
      </details>
    </div>
  );
}
function ManualEntry({
  employeeId,
  branch,
  busy,
  send,
}: {
  employeeId: string;
  branch: string;
  busy: boolean;
  send: Update;
}) {
  const [draft, setDraft] = useState<WorkbenchPolicyDraft>({
    correction: { date: '' },
  });
  const { leave, correction, mission } = draft;
  const { preview, issue, loading } = usePolicyPreview(
    branch,
    readyPreview(draft, true),
    employeeId,
  );
  const agreed = preview?.borrowKey === leave?.confirmedBorrow;
  const blocked =
    !preview ||
    !!issue ||
    !!(
      correction &&
      (!preview.original || (!correction.arrival && !correction.departure))
    ) ||
    !!(leave && (!preview.minutes || !agreed));
  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm">
        نوع درخواست
        <NativeSearchSelect
          value={leave ? 'leave' : mission ? 'mission' : 'correction'}
          disabled={busy}
          onChange={(e) =>
            setDraft(
              e.target.value === 'mission'
                ? { mission: emptyMission() }
                : e.target.value === 'leave'
                  ? {
                      leave: {
                        from: '',
                        to: '',
                        mode: 'روزانه',
                        leaveType: 'استحقاقی',
                        reason: '',
                      },
                    }
                  : { correction: { date: '' } },
            )
          }
        >
          <option value="correction">اصلاح تردد</option>
          <option value="leave">مرخصی</option>
          <option value="mission">مأموریت</option>
        </NativeSearchSelect>
      </label>
      {correction && (
        <CorrectionFields
          value={correction}
          onChange={(value) => setDraft({ correction: value })}
          preview={preview}
          disabled={busy}
        />
      )}
      {mission && (
        <MissionFields
          value={mission}
          onChange={(value) => setDraft({ mission: value })}
          disabled={busy}
        />
      )}
      {leave && (
        <LeaveFields
          policy="manual"
          hideReason
          value={leave}
          users={[]}
          branchId={branch}
          disabled={busy}
          onChange={(next) =>
            setDraft({
              leave: {
                ...next,
                attachmentIds: undefined,
                confirmedBorrow: undefined,
              },
            })
          }
        />
      )}
      {loading && (
        <p role="status" className="text-sm">
          در حال بررسی درخواست…
        </p>
      )}
      {issue && <Alert tone="error" title={issue} />}
      {leave && preview?.bank && <BankSummary bank={preview.bank} />}
      {leave && preview && (
        <BorrowNotice
          preview={preview}
          agreed={agreed}
          onAgree={(confirmedBorrow) =>
            setDraft({ leave: { ...leave, confirmedBorrow } })
          }
        />
      )}
      <p className="text-sm text-muted-foreground">
        این ثبت با تأیید شما مستقیماً در کارکرد کارمند اعمال می‌شود.
      </p>
      <Reason
        key={correction ? 'correction' : leave ? 'leave' : 'mission'}
        busy={busy}
        disabled={blocked}
        onSubmit={(reason) =>
          send({
            operation: 'manual',
            employeeId,
            reason,
            draft: correction
              ? {
                  correction: {
                    ...correction,
                    attendanceVersion: preview?.original?.attendanceVersion,
                  },
                }
              : draft,
          })
        }
      />
    </div>
  );
}
