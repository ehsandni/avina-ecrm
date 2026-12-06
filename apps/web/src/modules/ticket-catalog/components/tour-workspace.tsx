'use client';
import { TourDestinations } from './tour-destinations';
import { currencySymbol } from '@/lib/currency-symbol';
import { useEffect, useRef, useState } from 'react';
import type { CalendarDateRange } from '@/components/ui/date-picker';
import { useRouter } from 'next/navigation';
import { browserRandomUuid } from '@/lib/browser-random-uuid';
import { eligibleTicketReturn } from '@nora/contracts';
import type {
  BranchReference,
  MasterDataRecord,
  MasterDataResource,
  TicketOfferCreateV1,
  TicketOfferV1,
  TourDepartureV1,
  TourPackageInputV1,
  TourPackageV1,
} from '@nora/contracts';
import {
  Button,
  Card,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import { masterDataApi } from '@/modules/master-data/api/client';
import { toursApi } from '../api/tours';
import { ContractFlightEditor } from '@/modules/sales/components/contract-flight-editor';
import { SalesDatePicker } from '@/modules/sales/components/sales-date-picker';
import { floatingFlightTimes } from '@/modules/sales/model/floating-flight-times';
import { TourDetailsForm } from './tour-details-form';
import { defaultTourAirport, tourAirports } from './tour-airports';
import { createTourBranches } from './tour-branches';
import { TourOverview } from './tour-overview';
import { useAccessPermissions } from '@/modules/iam/access-context';
import {
  loadTourDepartureTickets,
  changeTourTicketDate,
  tourDatesAfterOutbound,
  tourTicketDay,
  tourTicketDays,
  tourCalendarTicketDays,
  tourTicketsForDate,
} from './tour-departure-tickets';

const emptyPackage: TourPackageInputV1 = {
  publicationStatus: 'DRAFT',
  name: '',
  originId: '',
  destinationId: '',
  hotelIds: [],
  transferOutbound: false,
  transferReturn: false,
  visa: false,
};
function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { id: string; name: string; red?: boolean }[];
  onChange: (value: string) => void;
}) {
  const [search, setSearch] = useState('');
  return (
    <div className="grid gap-1">
      <span className="text-sm font-semibold">{label}</span>
      <Select
        value={value || 'none'}
        onValueChange={(next) => onChange(next === 'none' ? '' : next)}
      >
        <SelectTrigger
          aria-label={label}
          className={
            options.find((item) => item.id === value)?.red
              ? 'text-red-700 bg-red-50'
              : undefined
          }
        >
          <SelectValue placeholder="انتخاب کنید" />
        </SelectTrigger>
        <SelectContent>
          <Input
            aria-label={`جست‌وجوی ${label}`}
            placeholder="جست‌وجو…"
            value={search}
            onKeyDown={(event) => event.stopPropagation()}
            onChange={(event) => setSearch(event.target.value)}
          />
          {!options.some((item) => item.id === 'none') && (
            <SelectItem value="none">انتخاب نشده</SelectItem>
          )}
          {options
            .filter((item) =>
              item.name.toLowerCase().includes(search.toLowerCase()),
            )
            .map((item) => (
              <SelectItem
                key={item.id}
                value={item.id}
                className={item.red ? 'text-red-700 bg-red-50' : undefined}
              >
                {item.name}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </div>
  );
}
const shiftWeek = (value: string) => {
  const date = new Date(value);
  date.setUTCDate(date.getUTCDate() + 7);
  return date.toISOString().slice(0, 10);
};
const timeLabel = (offer: TicketOfferV1) =>
  `${offer.carrierName} · ${offer.serviceNumber} · ${new Date(offer.departureAt).toLocaleTimeString('fa-IR', { timeZone: 'Asia/Tehran', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })} · ${offer.remainingCapacity} صندلی`;

export function TourWorkspace({
  mode = 'definition',
  compact = false,
}: {
  mode?: 'definition' | 'departures';
  compact?: boolean;
}) {
  const router = useRouter();
  const permissions = useAccessPermissions();
  const canManagePeriods = (permissions ?? []).some((permission) =>
    ['ticket_catalog.manage', 'ticket_catalog.tours.manage'].includes(
      permission,
    ),
  );
  const [packages, setPackages] = useState<TourPackageV1[]>([]);
  const [departures, setDepartures] = useState<TourDepartureV1[]>([]);
  const [branches, setBranches] = useState<BranchReference[]>([]);
  const [branch, setBranch] = useState('');
  const [definitionBranches, setDefinitionBranches] = useState<string[]>([]);
  const [references, setReferences] = useState<{
    countries: MasterDataRecord[];
    cities: MasterDataRecord[];
    insurance: MasterDataRecord[];
    airlines: MasterDataRecord[];
    airports: MasterDataRecord[];
  }>({
    countries: [],
    cities: [],
    insurance: [],
    airlines: [],
    airports: [],
  });
  const [draft, setDraft] = useState<TourPackageInputV1>(emptyPackage);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TourPackageV1>();
  const [loading, setLoading] = useState(true);
  const editorRef = useRef<HTMLDivElement>(null);
  const departureRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState('');
  const [repeatSource, setRepeatSource] = useState<TourDepartureV1>();
  const [dates, setDates] = useState({ start: '', end: '' });
  const [outbound, setOutbound] = useState('');
  const [returning, setReturning] = useState('');
  const [roundtrip, setRoundtrip] = useState(true);
  const [offers, setOffers] = useState<{
    out: TicketOfferV1[];
    back: TicketOfferV1[];
  }>({ out: [], back: [] });
  const [flight, setFlight] = useState<{
    direction: 'out' | 'back';
    draft: TicketOfferCreateV1;
  }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const [imageBranch, setImageBranch] = useState('');
  const [branchImages, setBranchImages] = useState<
    Record<string, string | undefined>
  >({});
  const activeImageBranch = definitionBranches.includes(imageBranch)
    ? imageBranch
    : (definitionBranches[0] ?? '');
  const [outCalendar, setOutCalendar] = useState<CalendarDateRange>();
  const [backCalendar, setBackCalendar] = useState<CalendarDateRange>();
  const [calendarDays, setCalendarDays] = useState<{
    out: string[];
    back: string[];
  }>({ out: [], back: [] });
  const attempts = useRef(new Map<string, string>());
  const pack = packages.find((item) => item.id === selected);
  const keyFor = (kind: string, payload: unknown) => {
    const fingerprint = JSON.stringify([
      kind,
      kind === 'package' ? undefined : branch,
      payload,
    ]);
    if (!attempts.current.has(fingerprint))
      attempts.current.set(fingerprint, browserRandomUuid());
    return attempts.current.get(fingerprint)!;
  };
  useEffect(() => {
    let cancelled = false;
    const loadRefs = async (resource: MasterDataResource) => {
      const rows: MasterDataRecord[] = [];
      for (let page = 1; ; page++) {
        const result = await masterDataApi.list(
          resource,
          {
            search: '',
            status: 'active',
            sortBy: 'name',
            sortDirection: 'asc',
            page,
            pageSize: 100,
          },
          'ticket-catalog',
        );
        rows.push(...result.data);
        if (!result.data.length || rows.length >= result.meta.total)
          return rows;
      }
    };
    void (async () => {
      const base = getPublicApiBaseUrl();
      if (!base) throw new Error('نشانی سرور تنظیم نشده است.');
      const session = await refreshAuthenticatedSession(base);
      if (!session) throw new Error('برای مدیریت تور وارد حساب شوید.');
      const [p, d, cities, insurance, airlines, airports, countries] =
        await Promise.all([
          toursApi.packages(),
          toursApi.departures(
            canManagePeriods,
            undefined,
            mode === 'definition',
          ),
          loadRefs('cities'),
          loadRefs('insurance-plans'),
          loadRefs('airlines'),
          loadRefs('airports'),
          loadRefs('countries'),
        ]);
      if (cancelled) return;
      setPackages(p.data);
      setDepartures(d.data);
      setReferences({
        countries,
        cities,
        insurance,
        airlines,
        airports,
      });
      setBranches(session.user.branches);
      if (session.user.branches.length === 1)
        setBranch(session.user.branches[0]!.id);
    })()
      .catch((error: unknown) => {
        if (!cancelled)
          setProblem(
            error instanceof Error ? error.message : 'بارگذاری ناموفق بود.',
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reload, canManagePeriods, mode]);

  useEffect(() => {
    let cancelled = false;
    if (!pack || !pack.originId || !pack.destinationId) return;
    void loadTourDepartureTickets(pack, dates, roundtrip, toursApi.offers)
      .then((result) => {
        if (!cancelled) setOffers(result);
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setProblem(
            error instanceof Error ? error.message : 'دریافت بلیط ناموفق بود.',
          );
      });
    return () => {
      cancelled = true;
    };
  }, [pack, roundtrip, reload, dates]);
  useEffect(() => {
    if (!pack?.originId || !pack.destinationId) return;
    let cancelled = false;
    void Promise.all([
      outCalendar
        ? tourCalendarTicketDays(pack, 'out', outCalendar, toursApi.offers)
        : [],
      roundtrip && backCalendar
        ? tourCalendarTicketDays(pack, 'back', backCalendar, toursApi.offers)
        : [],
    ])
      .then(([out, back]) => {
        if (!cancelled) setCalendarDays({ out, back });
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setProblem(
            error instanceof Error ? error.message : 'دریافت بلیط ناموفق بود.',
          );
      });
    return () => {
      cancelled = true;
    };
  }, [pack, outCalendar, backCalendar, roundtrip, reload]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      await action();
      setLoading(true);
      setReload((value) => value + 1);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'ثبت ناموفق بود.');
    } finally {
      setBusy(false);
    }
  };
  const resetTickets = () => {
    setCalendarDays({ out: [], back: [] });
    setOutCalendar(undefined);
    setBackCalendar(undefined);
    setOutbound('');
    setReturning('');
    setOffers({ out: [], back: [] });
    setFlight(undefined);
    setDates({ start: '', end: '' });
    setRepeatSource(undefined);
  };
  const changeDate = (direction: 'out' | 'back', day: string) => {
    const next = changeTourTicketDate(
      { dates, outbound, returning },
      direction,
      day,
      roundtrip,
    );
    setDates(next.dates);
    setOutbound(next.outbound);
    setReturning(next.returning);
    setFlight((current) =>
      current?.direction === 'back' && !next.dates.end
        ? undefined
        : current?.direction === direction
          ? {
              ...current,
              draft: {
                ...current.draft,
                ...floatingFlightTimes(day, current.draft, {}),
              },
            }
          : current,
    );
  };
  const newFlight = (direction: 'out' | 'back') => {
    if (!pack) return;
    const day = direction === 'out' ? dates.start : dates.end;
    if (!day) return;
    const source =
      repeatSource?.packageId === pack.id
        ? direction === 'out'
          ? repeatSource.outbound
          : repeatSource.returning
        : undefined;
    const previousDay =
      direction === 'out' ? repeatSource?.startsOn : repeatSource?.endsOn;
    const offset = previousDay
      ? new Date(day).getTime() - new Date(previousDay).getTime()
      : 0;
    setFlight({
      direction,
      draft: {
        originId: direction === 'out' ? pack.originId : pack.destinationId,
        destinationId: direction === 'out' ? pack.destinationId : pack.originId,
        departureAt: source
          ? new Date(
              new Date(source.departureAt).getTime() + offset,
            ).toISOString()
          : `${day}T08:00:00.000Z`,
        arrivalAt: source
          ? new Date(
              new Date(source.arrivalAt).getTime() + offset,
            ).toISOString()
          : `${day}T11:00:00.000Z`,
        carrierName: source?.carrierName ?? '',
        serviceNumber: source?.serviceNumber ?? '',
        cabinClassCode: source?.cabinClassCode ?? 'ECONOMY',
        supplyType: 'FLOATING',
        totalCapacity: source?.totalCapacity ?? 0,
      },
    });
  };
  const patchFlight = (patch: Partial<TicketOfferCreateV1>) =>
    setFlight((current) =>
      current ? { ...current, draft: { ...current.draft, ...patch } } : current,
    );

  const showEditor = (item?: TourPackageV1) => {
    setDefinitionBranches(item ? [item.branchId] : branch ? [branch] : []);
    setEditing(item);
    setImageBranch(item?.branchId ?? branch);
    setBranchImages({});
    setDraft(
      item
        ? {
            name: item.name,
            publicationStatus: item.publicationStatus ?? 'PUBLISHED',
            originId: item.originId,
            destinationId: item.destinationId,
            hotelIds: [...item.hotelIds],
            transferOutbound: item.transferOutbound,
            transferReturn: item.transferReturn,
            visa: item.visa,
            cityTour: item.cityTour ?? false,
            tourGuide: item.tourGuide ?? false,
            ...(item.insuranceId ? { insuranceId: item.insuranceId } : {}),
            ...(item.details ? { details: structuredClone(item.details) } : {}),
          }
        : { ...emptyPackage, hotelIds: [] },
    );
    if (item) setBranch(item.branchId);
    setCreating(true);
    requestAnimationFrame(() =>
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };
  const selectTour = (item: TourPackageV1) => {
    if (mode === 'definition') {
      router.push(
        item.details?.isFloating
          ? '/sales/pricing/floating?tour=' + encodeURIComponent(item.id)
          : '/sales/pricing',
      );
      return;
    }
    setSelected(item.id);
    resetTickets();
    requestAnimationFrame(() =>
      departureRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      }),
    );
  };
  const repeatTour = (item: TourDepartureV1) => {
    if (mode === 'definition') {
      router.push('/sales/pricing');
      return;
    }
    selectTour(item.package);
    setRepeatSource(item);
    setDates({ start: shiftWeek(item.startsOn), end: shiftWeek(item.endsOn) });
    setRoundtrip(Boolean(item.returning));
    setNotice(
      'تاریخ‌ها یک هفته جلو رفتند؛ بلیت‌های تاریخ جدید را انتخاب کنید.',
    );
  };
  return (
    <div className="space-y-5" dir="rtl">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        {!compact ? (
          <div>
            <h2 className="text-lg font-bold">
              {mode === 'definition'
                ? 'مدیریت تورها'
                : 'نوبت برگزاری تور و بلیط‌ها'}
            </h2>
            {mode !== 'definition' ? (
              <p className="mt-1 text-xs text-muted-foreground">
                تاریخ هر نوبت و بلیط‌های واقعی رفت‌وبرگشت را انتخاب کنید؛ سپس
                هتل‌های همان بازه را متصل کنید.
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {mode === 'definition' && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || loading}
              onClick={() => {
                showEditor();
                setDraft({
                  ...emptyPackage,
                  hotelIds: [],
                  details: { version: 1, isFloating: true },
                });
              }}
            >
              تعریف تور شناور
            </Button>
          )}
          {mode === 'definition' ? (
            <Button
              className="order-last"
              size="sm"
              disabled={busy || loading}
              onClick={() => showEditor()}
            >
              تعریف تور جدید
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              setLoading(true);
              setReload((value) => value + 1);
            }}
          >
            به‌روزرسانی
          </Button>
        </div>
      </Card>
      {problem && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 p-4"
        >
          {problem}
        </div>
      )}
      {notice && (
        <p role="status" className="rounded-xl bg-primary/10 p-4">
          {notice}
        </p>
      )}
      {!compact ? (
        <TourOverview
          packages={packages}
          departures={departures}
          cities={references.cities}
          branches={branches}
          loading={loading}
          busy={busy || loading}
          onEdit={showEditor}
          onDelete={
            canManagePeriods
              ? async (item, sites) => {
                  setBusy(true);
                  setProblem('');
                  setNotice('');
                  try {
                    await toursApi.deletePackage(
                      item.id,
                      item.version,
                      item.branchId,
                      sites,
                    );
                    setPackages((current) =>
                      current.filter((tour) => tour.id !== item.id),
                    );
                    if (selected === item.id) {
                      setSelected('');
                      resetTickets();
                    }
                    if (editing?.id === item.id) {
                      setEditing(undefined);
                      setCreating(false);
                    }
                    setNotice('تور «' + item.name + '» حذف شد.');
                  } finally {
                    setBusy(false);
                  }
                }
              : undefined
          }
          onSelect={selectTour}
          onRepeat={repeatTour}
          onPeriodStatus={
            canManagePeriods
              ? async (item, status, sites) => {
                  if (status === 'DELETED') {
                    setBusy(true);
                    setProblem('');
                    setNotice('');
                    try {
                      await toursApi.setDepartureStatus(
                        item.id,
                        false,
                        item.salesVersion ?? 1,
                        item.branchId,
                        true,
                        sites,
                      );
                      setDepartures((current) =>
                        current.filter((period) => period.id !== item.id),
                      );
                      setNotice('وضعیت بازه به‌روز شد.');
                    } finally {
                      setBusy(false);
                    }
                    return;
                  }
                  await run(async () => {
                    await toursApi.setDepartureStatus(
                      item.id,
                      status === 'ACTIVE',
                      item.salesVersion ?? 1,
                      item.branchId,
                    );
                    setNotice('وضعیت بازه به‌روز شد.');
                  });
                }
              : undefined
          }
          definitionMode={mode === 'definition'}
        />
      ) : null}
      {creating && (
        <div ref={editorRef} className="scroll-mt-6">
          <Card className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold">
                {editing
                  ? `ویرایش تور: ${editing.name}`
                  : draft.details?.isFloating
                    ? 'تعریف تور شناور'
                    : 'تعریف تور جدید'}
              </h3>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setCreating(false);
                  setEditing(undefined);
                }}
              >
                انصراف
              </Button>
            </div>
            {editing && (
              <p className="text-sm text-muted-foreground">
                نام و مشخصات تور قابل ویرایش است؛ تغییر مسیر و خدمات تور دارای
                نوبت ثبت‌شده نیازمند تعریف تور جدید است.
              </p>
            )}
            <fieldset
              disabled={busy}
              className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 [&_input:not([type=checkbox])]:h-9 [&_button[role=combobox]]:h-9"
            >
              <FormField label="وضعیت انتشار">
                <select
                  aria-label="وضعیت انتشار"
                  className="h-9 rounded-lg border bg-surface px-3"
                  value={draft.publicationStatus ?? 'PUBLISHED'}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      publicationStatus: event.target.value as
                        'DRAFT' | 'PUBLISHED',
                    })
                  }
                >
                  <option value="DRAFT">پیش‌نویس</option>
                  <option value="PUBLISHED">منتشرشده</option>
                </select>
              </FormField>
              <FormField id="tour-name" label="عنوان تور" required>
                <Input
                  id="tour-name"
                  maxLength={160}
                  value={draft.name}
                  onChange={(event) =>
                    setDraft({ ...draft, name: event.target.value })
                  }
                />
              </FormField>
              <fieldset
                className="space-y-1 rounded-lg border p-2"
                disabled={Boolean(editing)}
              >
                <legend className="text-sm font-semibold">شعبه‌ها</legend>
                {branches.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={definitionBranches.includes(item.id)}
                      onChange={(event) => {
                        const next = event.target.checked
                          ? [...definitionBranches, item.id]
                          : definitionBranches.filter((id) => id !== item.id);
                        setDefinitionBranches(next);
                        setBranch(next[0] ?? '');
                      }}
                    />
                    {item.name}
                  </label>
                ))}
                <p className="text-xs text-muted-foreground">
                  برای هر شعبه یک تعریف مستقل ثبت می‌شود.
                </p>
              </fieldset>
              {!draft.details?.isCombined && (
                <>
                  <Choice
                    label="شهر مبدأ"
                    value={draft.originId}
                    options={references.cities}
                    onChange={(originId) => {
                      const details = {
                        ...(draft.details ?? { version: 1 as const }),
                      };
                      const code = defaultTourAirport(
                        originId,
                        references.airports,
                      );
                      if (code) details.originAirportCode = code;
                      else delete details.originAirportCode;
                      setDraft({ ...draft, originId, details });
                    }}
                  />
                  <Choice
                    label="شهر مقصد"
                    value={draft.destinationId}
                    options={references.cities}
                    onChange={(destinationId) => {
                      const details = {
                        ...(draft.details ?? { version: 1 as const }),
                      };
                      const code = defaultTourAirport(
                        destinationId,
                        references.airports,
                      );
                      if (code) details.destinationAirportCode = code;
                      else delete details.destinationAirportCode;
                      if (details.destinations?.length)
                        details.destinations = details.destinations.map(
                          (s, i) =>
                            i === 0 ? { ...s, cityId: destinationId } : s,
                        );
                      setDraft({
                        ...draft,
                        destinationId,
                        hotelIds: [],
                        details,
                      });
                    }}
                  />
                </>
              )}
              <div className="grid gap-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={draft.insuranceId !== undefined}
                    onChange={(event) =>
                      setDraft((current) => {
                        const next = { ...current };
                        if (event.target.checked) next.insuranceId = '';
                        else delete next.insuranceId;
                        return next;
                      })
                    }
                  />
                  بیمه
                </label>
                {draft.insuranceId !== undefined && (
                  <Choice
                    label="بیمه همراه تور"
                    value={draft.insuranceId}
                    options={references.insurance}
                    onChange={(insuranceId) =>
                      setDraft((current) => ({ ...current, insuranceId }))
                    }
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs sm:col-span-2 lg:col-span-3">
                <label className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={draft.details?.isCombined ?? false}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        details: {
                          ...(draft.details ?? { version: 1 }),
                          isCombined: event.target.checked,
                          ...(event.target.checked
                            ? {
                                destinations: draft.details?.destinations ?? [
                                  { cityId: draft.destinationId, nights: 1 },
                                  { cityId: '', nights: 1 },
                                ],
                              }
                            : { destinations: undefined }),
                        },
                      })
                    }
                  />
                  تور ترکیبی
                </label>
                {(
                  [
                    ['transferOutbound', 'ترانسفر رفت'],
                    ['transferReturn', 'ترانسفر برگشت'],
                    ['visa', 'ویزا'],
                    ['cityTour', 'گشت شهری'],
                    ['tourGuide', 'راهنما'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex gap-2">
                    <input
                      type="checkbox"
                      checked={draft[key] ?? false}
                      onChange={(event) =>
                        setDraft({ ...draft, [key]: event.target.checked })
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <TourDestinations
                value={draft}
                countries={references.countries}
                cities={references.cities}
                onChange={(value) => {
                  const details = { ...value.details, version: 1 as const };
                  for (const [field, previous, next] of [
                    ['originAirportCode', draft.originId, value.originId],
                    [
                      'destinationAirportCode',
                      draft.destinationId,
                      value.destinationId,
                    ],
                  ] as const) {
                    if (previous === next) continue;
                    const code = defaultTourAirport(next, references.airports);
                    if (code) details[field] = code;
                    else delete details[field];
                  }
                  setDraft({ ...value, details });
                }}
              />
              <TourDetailsForm
                value={{
                  ...(draft.details ?? { version: 1 }),
                  ...(!editing && branchImages[activeImageBranch]
                    ? { imageDocumentId: branchImages[activeImageBranch] }
                    : {}),
                }}
                onChange={(details) => {
                  if (!editing) delete details.imageDocumentId;
                  setDraft({ ...draft, details });
                }}
                airlines={references.airlines}
                airports={tourAirports(
                  draft.originId,
                  references.cities,
                  references.airports,
                )}
                destinationAirports={tourAirports(
                  draft.destinationId,
                  references.cities,
                  references.airports,
                )}
                branches={branches}
                branchId={activeImageBranch}
                imageBranchControl={
                  definitionBranches.length > 1 && (
                    <Choice
                      label="شعبهٔ تصویر تور"
                      value={activeImageBranch}
                      options={branches.filter((item) =>
                        definitionBranches.includes(item.id),
                      )}
                      onChange={setImageBranch}
                    />
                  )
                }
                onImageChange={(id) => {
                  if (!editing) {
                    setBranchImages((current) => ({
                      ...current,
                      [activeImageBranch]: id,
                    }));
                    return;
                  }
                  setDraft((current) => {
                    const details = {
                      ...(current.details ?? { version: 1 as const }),
                    };
                    if (id) details.imageDocumentId = id;
                    else delete details.imageDocumentId;
                    return { ...current, details };
                  });
                }}
              />
              <Button
                className="col-span-full justify-self-end"
                size="sm"
                disabled={
                  !definitionBranches.length || draft.insuranceId === ''
                }
                onClick={() =>
                  void run(async () => {
                    if (editing) {
                      const result = await toursApi.updatePackage(
                        editing.id,
                        draft,
                        editing.version,
                        editing.branchId,
                      );
                      setSelected(result.data.id);
                    } else {
                      await createTourBranches(
                        definitionBranches,
                        (branchId) => {
                          const imageDocumentId = branchImages[branchId];
                          const branchDraft: TourPackageInputV1 =
                            imageDocumentId
                              ? {
                                  ...draft,
                                  details: {
                                    ...(draft.details ?? { version: 1 }),
                                    imageDocumentId,
                                  },
                                }
                              : draft;
                          return toursApi.createPackage(
                            branchDraft,
                            branchId,
                            keyFor('package', { branchId, draft: branchDraft }),
                          );
                        },
                        (branchId, result) => {
                          setPackages((current) => [
                            ...current.filter(
                              (item) => item.id !== result.data.id,
                            ),
                            result.data,
                          ]);
                          setDefinitionBranches((current) =>
                            current.filter((id) => id !== branchId),
                          );
                          setNotice(
                            'تعریف شعبه‌های ثبت‌شده حفظ شد؛ در صورت خطا، دوباره ذخیره کنید تا شعبه‌های باقی‌مانده ثبت شوند.',
                          );
                          setSelected(result.data.id);
                        },
                      );
                    }
                    setCreating(false);
                    setDraft(emptyPackage);
                    setEditing(undefined);
                    resetTickets();
                    setNotice(
                      editing
                        ? 'تغییرات تور ذخیره شد.'
                        : 'تور و خدمات آن ذخیره شد. نوبت برگزاری، بلیط‌ها و هتل‌های بازه را در مدیریت قیمت پکیج ثبت کنید.',
                    );
                  })
                }
              >
                {editing ? 'ذخیره تغییرات تور' : 'ذخیره تعریف تور'}
              </Button>
            </fieldset>
          </Card>
        </div>
      )}
      {mode === 'departures' && (
        <div ref={departureRef} className="scroll-mt-6">
          <Card className="space-y-4 p-5">
            <h3 className="font-bold">نوبت برگزاری و بلیط‌ها</h3>
            <fieldset disabled={busy} className="space-y-4">
              <Choice
                label="تور"
                value={selected}
                options={packages}
                onChange={(id) => {
                  setSelected(id);
                  resetTickets();
                }}
              />
              {pack && (
                <>
                  {pack.details && (
                    <details className="rounded-xl border bg-primary/5 p-4">
                      <summary className="cursor-pointer font-semibold">
                        مشخصات و برنامه سفر {pack.name}
                      </summary>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {[
                          ['خلاصه', pack.details.summary],
                          ['معرفی', pack.details.description],
                          ['مدارک لازم', pack.details.requiredDocuments],
                          ['خدمات', pack.details.services],
                          ['شرایط اقساط', pack.details.installmentTerms],
                          ['قوانین استرداد', pack.details.refundRules],
                          ['امتیاز', pack.details.rating],
                          ['مبدأ فرودگاهی', pack.details.originAirportCode],
                          ['فرودگاه مقصد', pack.details.destinationAirportCode],
                          [
                            'تور ترکیبی',
                            pack.details.isCombined ? 'بله' : undefined,
                          ],
                          ['ایرلاین', pack.details.airlineName],
                          [
                            'قیمت پایه',
                            pack.details.basePrice
                              ? `${pack.details.basePrice.amount} ${currencySymbol(pack.details.basePrice.currency)}`
                              : undefined,
                          ],
                          [
                            'هزینه جداگانه پرواز',
                            pack.details.flightPrice
                              ? `${pack.details.flightPrice.amount} ${currencySymbol(pack.details.flightPrice.currency)}`
                              : undefined,
                          ],
                        ].map(
                          ([label, value]) =>
                            value !== undefined && (
                              <div key={String(label)}>
                                <b>{label}: </b>
                                <span className="whitespace-pre-wrap">
                                  {value}
                                </span>
                              </div>
                            ),
                        )}
                      </div>
                      <ol className="mt-4 space-y-2">
                        {pack.details.itinerary?.map((step, index) => (
                          <li
                            key={index}
                            className="rounded-lg border bg-surface p-3"
                          >
                            <b>
                              مرحله {index + 1}: {step.title}
                            </b>
                            <div className="flex flex-wrap gap-3 text-sm">
                              <span>{step.location}</span>
                              {step.startTime && (
                                <span>
                                  شروع: <bdi>{step.startTime}</bdi>
                                </span>
                              )}
                              {step.stayDays !== undefined && (
                                <span>اقامت: {step.stayDays} روز</span>
                              )}
                              {step.durationMinutes !== undefined && (
                                <span>{step.durationMinutes} دقیقه</span>
                              )}
                              <span>{step.transport}</span>
                              <span>{step.cabinClass}</span>
                              {step.baggageKg !== undefined && (
                                <span>بار: {step.baggageKg} کیلوگرم</span>
                              )}
                            </div>
                            <p className="whitespace-pre-wrap text-sm">
                              {step.description}
                            </p>
                          </li>
                        ))}
                      </ol>
                      {pack.details.imageDocumentId && (
                        <a
                          className="mt-3 block text-primary underline"
                          target="_blank"
                          rel="noreferrer"
                          href={`/documents?document=${encodeURIComponent(pack.details.imageDocumentId)}`}
                        >
                          مشاهده تصویر تور در آرشیو
                        </a>
                      )}
                    </details>
                  )}
                  <label className="flex gap-2">
                    <input
                      type="checkbox"
                      checked={roundtrip}
                      onChange={(event) => {
                        setRoundtrip(event.target.checked);
                        resetTickets();
                      }}
                    />
                    تور بلیط برگشت هم دارد
                  </label>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {(
                      ['out', ...(roundtrip ? ['back'] : [])] as (
                        'out' | 'back'
                      )[]
                    ).map((direction) => (
                      <div
                        key={direction}
                        className="space-y-3 rounded-xl border p-4"
                      >
                        <FormField
                          label={
                            direction === 'out'
                              ? 'تاریخ پرواز رفت'
                              : 'تاریخ پرواز برگشت'
                          }
                        >
                          <SalesDatePicker
                            aria-label={
                              direction === 'out'
                                ? 'تاریخ پرواز رفت'
                                : 'تاریخ پرواز برگشت'
                            }
                            calendarSystem="gregorian"
                            value={
                              direction === 'out' ? dates.start : dates.end
                            }
                            markedDates={[
                              ...(calendarDays?.[direction] ?? []),
                              ...tourTicketDays(offers[direction]),
                            ]}
                            onVisibleDateRangeChange={
                              direction === 'out'
                                ? setOutCalendar
                                : setBackCalendar
                            }
                            {...(direction === 'back' && dates.start
                              ? { minimumDate: dates.start }
                              : {})}
                            onChange={(day) => changeDate(direction, day)}
                          />
                        </FormField>
                        <Choice
                          label={
                            direction === 'out' ? 'بلیط رفت' : 'بلیط برگشت'
                          }
                          value={direction === 'out' ? outbound : returning}
                          options={tourTicketsForDate(
                            offers[direction],
                            direction === 'out' ? dates.start : dates.end,
                          )
                            .filter(
                              (offer) =>
                                direction === 'out' ||
                                !outbound ||
                                (offers.out.find((o) => o.id === outbound) &&
                                  eligibleTicketReturn(
                                    offers.out.find((o) => o.id === outbound)!,
                                    offer,
                                  )),
                            )
                            .map((offer) => ({
                              id: offer.id,
                              name:
                                new Intl.DateTimeFormat('en-GB', {
                                  timeZone: 'Asia/Tehran',
                                  dateStyle: 'medium',
                                }).format(new Date(offer.departureAt)) +
                                ' · ' +
                                timeLabel(offer),
                              red: true,
                            }))}
                          onChange={
                            direction === 'out'
                              ? (id) => {
                                  setOutbound(id);
                                  setReturning('');
                                  const selected = offers.out.find(
                                    (o) => o.id === id,
                                  );
                                  if (selected) {
                                    setDates(
                                      tourDatesAfterOutbound(
                                        selected,
                                        dates.end,
                                        roundtrip,
                                      ),
                                    );
                                  }
                                }
                              : (id) => {
                                  setReturning(id);
                                  const selected = offers.back.find(
                                    (o) => o.id === id,
                                  );
                                  if (selected)
                                    setDates((current) => ({
                                      ...current,
                                      end: tourTicketDay(selected.departureAt),
                                    }));
                                }
                          }
                        />
                        <Button
                          variant="outline"
                          disabled={
                            !pack?.originId ||
                            !pack.destinationId ||
                            !(direction === 'out' ? dates.start : dates.end)
                          }
                          onClick={() => newFlight(direction)}
                        >
                          افزودن بلیط شناور
                        </Button>
                        <p className="text-xs text-muted-foreground">
                          روزهای دارای بلیت فعال با نقطهٔ قرمز مشخص‌اند. برای
                          افزودن بلیت شناور ابتدا تاریخ را انتخاب کنید.
                        </p>
                        <p className="text-xs text-muted-foreground">
                          ظرفیت بلیت شناور مستقل از ظرفیت چارتر است.
                        </p>
                      </div>
                    ))}
                  </div>
                  {flight && (
                    <div className="space-y-3 rounded-xl bg-primary/5 p-4">
                      <ContractFlightEditor
                        flightDate={
                          flight.direction === 'out' ? dates.start : dates.end
                        }
                        workflow="sales"
                        airlines={references.airlines}
                        originCityId={flight.draft.originId}
                        destinationCityId={flight.draft.destinationId}
                        value={flight.draft}
                        onChange={(value) => {
                          if (!value) setFlight(undefined);
                          else patchFlight(value);
                        }}
                      />
                      <FormField label="ظرفیت">
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          value={flight.draft.totalCapacity}
                          onChange={(event) =>
                            patchFlight({
                              totalCapacity: Number(event.target.value),
                            })
                          }
                        />
                      </FormField>
                      <Button
                        disabled={
                          busy ||
                          flight.draft.totalCapacity < 1 ||
                          !(flight.direction === 'out'
                            ? dates.start
                            : dates.end)
                        }
                        onClick={() =>
                          void run(async () => {
                            const utc = (value: string) =>
                              new Date(
                                /(?:Z|[+-]\d{2}:\d{2})$/.test(value)
                                  ? value
                                  : value + '+03:30',
                              ).toISOString();
                            const result = await toursApi.publishOffer(
                              {
                                ...flight.draft,
                                supplyType: 'FLOATING',
                                departureAt: utc(flight.draft.departureAt),
                                arrivalAt: utc(flight.draft.arrivalAt),
                              },
                              pack.branchId,
                              keyFor('offer', flight.draft),
                            );
                            const localDay = (value: string) =>
                              new Intl.DateTimeFormat('sv-SE', {
                                timeZone: 'Asia/Tehran',
                              }).format(new Date(value));
                            if (flight.direction === 'out') {
                              setOutbound(result.data.id);
                              setReturning('');
                              setDates(
                                tourDatesAfterOutbound(
                                  {
                                    departureAt: utc(flight.draft.departureAt),
                                    arrivalAt: utc(flight.draft.arrivalAt),
                                  },
                                  dates.end,
                                  roundtrip,
                                ),
                              );
                            } else {
                              setReturning(result.data.id);
                              setDates((current) => ({
                                ...current,
                                end: localDay(utc(flight.draft.departureAt)),
                              }));
                            }
                            setFlight(undefined);
                            setNotice(
                              'بلیط واقعی ثبت شد؛ برای ذخیره نوبت تور تأیید نهایی را بزنید.',
                            );
                          })
                        }
                      >
                        ثبت بلیط قابل فروش
                      </Button>
                    </div>
                  )}
                  <p className="rounded-lg bg-primary/5 p-3 text-sm">
                    ظرفیت تور از بلیط‌ها محاسبه می‌شود؛ ثبت نوبت به‌تنهایی صندلی
                    را رزرو نمی‌کند. فروش تکی و تور از همان موجودی کم می‌شوند.
                  </p>
                  <Button
                    disabled={
                      !outbound ||
                      (roundtrip && !returning) ||
                      !dates.start ||
                      !dates.end
                    }
                    onClick={() =>
                      void run(async () => {
                        const input = {
                          packageId: pack.id,
                          packageVersion: pack.version,
                          startsOn: dates.start,
                          endsOn: dates.end,
                          outboundOfferId: outbound,
                          ...(roundtrip ? { returnOfferId: returning } : {}),
                        };
                        await toursApi.createDeparture(
                          input,
                          pack.branchId,
                          keyFor('departure', input),
                        );
                        setNotice('نوبت تور ثبت شد.');
                        resetTickets();
                      })
                    }
                  >
                    ثبت نوبت برگزاری
                  </Button>
                </>
              )}
              {!packages.length && (
                <p className="text-sm text-muted-foreground">
                  برای شروع، یک تعریف تور بسازید.
                </p>
              )}
            </fieldset>
          </Card>
        </div>
      )}
    </div>
  );
}
