'use client';

import { loadFlightOrigin } from '../model/flight-origin';
import { useEffect, useRef, useState } from 'react';
import { browserRandomUuid } from '@/lib/browser-random-uuid';
import { Alert, Button, FormField, Input } from '@/components/ui';
import type { ProductInput, Reference, Segment } from '../model/catalog';
import { emptyInput } from '../model/preview';
import { requireFlightAirports } from '../model/flight-airports';
import { supplyOptions } from '../model/preview';
import { TicketBaggageFields } from './ticket-baggage-fields';
import {
  addScheduleDays,
  buildWeekdayTickets,
  chronologicalScheduleDates,
  defaultReturnMaxDays,
  scheduleDates,
  scheduleWeekdayName,
  scheduleWeekdays,
  type ScheduleLeg,
  type WeekdayStay,
} from '../model/weekday-schedule';
import { ReferencePicker } from './reference-picker';
import { TicketDatePicker } from './ticket-date-picker';
import { ManifestTemplatePicker } from './manifest-template-picker';
import {
  buildAutomaticTicketTitle,
  createReturnTicketDraft,
  saveTicketFormOnCtrlS,
  scheduleToUtc,
  TicketForm,
  withDisplaySnapshot,
} from './ticket-form';
import type { PublishedResource } from '../api/references';
import styles from './flight-schedule-form.module.css';
import { FlightCabinCapacities } from './flight-cabin-capacities';
import {
  expandFlightCabins,
  type FlightCabinCapacity,
} from '../model/flight-cabins';

function wallDateTime(value: string, zone: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return { date: '', time: '' };
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const part = (type: string) =>
      parts.find((item) => item.type === type)?.value ?? '';
    return {
      date: `${part('year')}-${part('month')}-${part('day')}`,
      time: `${part('hour')}:${part('minute')}`,
    };
  } catch {
    return { date: value.slice(0, 10), time: value.slice(11, 16) };
  }
}

export function flightScheduleDefaults(
  initial?: ProductInput,
  now = new Date(),
  initials?: readonly ProductInput[],
) {
  const input = initial
    ? {
        ...initial,
        segments: initial.segments.map((segment) => ({ ...segment })),
        fare: { ...initial.fare },
      }
    : {
        ...emptyInput(),
        supplyType: 'company' as const,
        companyOwned: true,
      };
  input.segments = input.segments.map((segment) => ({
    ...segment,
    departureZone: 'Asia/Tehran',
    arrivalZone: 'Asia/Tehran',
  }));
  if (!initial) {
    return {
      input,
      mode: null as 'one-way' | 'round-trip' | null,
      start: '',
      end: '',
      allowPastDate: false,
      weekdays: [] as WeekdayStay[],
      outboundTime: {
        departure: '',
        arrival: '',
        arrivalDayOffset: 0,
      } satisfies ScheduleLeg,
      returnTime: {
        departure: '',
        arrival: '',
        arrivalDayOffset: 0,
      } satisfies ScheduleLeg,
      returnDetails: {
        flightNumber: '',
        aircraftId: '',
        baggageId: '',
        economyBaggageKg: null as string | null,
        businessBaggageKg: null as string | null,
      },
      additionalCabins: [] as FlightCabinCapacity[],
    };
  }
  const schedule = (initials?.length ? initials : [initial]).map((item) => ({
    ...item,
    segments: item.segments.map((segment) => ({ ...segment })),
    fare: { ...item.fare },
  }));
  const batch = schedule.length > 1;
  const outbound = batch
    ? schedule.filter((item) => item.journeyRole !== 'return')
    : schedule;
  const returning = batch
    ? schedule.filter((item) => item.journeyRole === 'return')
    : [];
  const primaryOutbound =
    outbound.filter((item) => item.flightClassId === input.flightClassId)
      .length > 0
      ? outbound.filter((item) => item.flightClassId === input.flightClassId)
      : outbound;
  const primaryReturn = returning.filter(
    (item) => item.flightClassId === input.flightClassId,
  );
  const leg = (item: ProductInput) => {
    const first = item.segments[0]!;
    const last = item.segments.at(-1)!;
    const departure = wallDateTime(first.departureAt, 'Asia/Tehran');
    const arrival = wallDateTime(last.arrivalAt, 'Asia/Tehran');
    const arrivalDayOffset = [0, 1, 2].find(
      (offset) => addScheduleDays(departure.date, offset) === arrival.date,
    );
    return {
      date: departure.date,
      scheduledReturnDate: item.scheduledReturnDate,
      returnMinDays: item.returnMinDays ?? null,
      returnMaxDays: item.returnMaxDays ?? null,
      time: {
        departure: departure.time,
        arrival: arrival.time,
        arrivalDayOffset: arrivalDayOffset ?? 0,
      } satisfies ScheduleLeg,
    };
  };
  const outboundLegs = primaryOutbound
    .map(leg)
    .sort((a, b) => a.date.localeCompare(b.date));
  const returnLegs = primaryReturn
    .map(leg)
    .sort((a, b) => a.date.localeCompare(b.date));
  const weekdays = new Map<number, WeekdayStay>();
  for (const outboundLeg of outboundLegs) {
    const returnDate =
      outboundLeg.scheduledReturnDate ??
      returnLegs.find((candidate) => candidate.date >= outboundLeg.date)?.date;
    const stayDays = returnDate
      ? Math.max(
          0,
          Math.round(
            (Date.parse(`${returnDate}T00:00:00Z`) -
              Date.parse(`${outboundLeg.date}T00:00:00Z`)) /
              86_400_000,
          ),
        )
      : 2;
    const day = new Date(`${outboundLeg.date}T00:00:00Z`).getUTCDay();
    if (!weekdays.has(day))
      weekdays.set(day, {
        day,
        stayDays,
        ...(primaryReturn.length
          ? {
              returnMinDays: outboundLeg.returnMinDays,
              returnMaxDays: outboundLeg.returnMaxDays,
            }
          : {}),
      });
  }
  const returnInput = primaryReturn[0];
  const returnSegment = returnInput?.segments[0];
  const additionalCabins = [
    ...new Map(
      outbound
        .filter((item) => item.flightClassId !== input.flightClassId)
        .map((item) => [
          item.flightClassId,
          {
            flightClassId: item.flightClassId,
            totalCapacity: item.totalCapacity,
          },
        ]),
    ).values(),
  ];
  return {
    input,
    mode: (returnInput ? 'round-trip' : 'one-way') as 'one-way' | 'round-trip',
    start: outboundLegs[0]?.date ?? '',
    end: outboundLegs.at(-1)?.date ?? '',
    allowPastDate: outbound.some(
      (item) => Date.parse(item.segments[0]!.departureAt) <= now.getTime(),
    ),
    weekdays: [...weekdays.values()],
    outboundTime: outboundLegs[0]?.time ?? {
      departure: '',
      arrival: '',
      arrivalDayOffset: 0,
    },
    returnTime: returnLegs[0]?.time ?? {
      departure: '',
      arrival: '',
      arrivalDayOffset: 0,
    },
    returnDetails: {
      flightNumber: returnSegment?.flightNumber ?? '',
      aircraftId: returnSegment?.aircraftId ?? '',
      baggageId: returnInput?.baggageId ?? '',
      economyBaggageKg: returnInput?.economyBaggageKg ?? null,
      businessBaggageKg: returnInput?.businessBaggageKg ?? null,
    },
    additionalCabins,
  };
}

export function FlightScheduleForm({
  initial,
  initials,
  editing = false,
  references,
  onReference,
  onSave,
  onCancel,
}: {
  initial?: ProductInput | undefined;
  initials?: readonly ProductInput[] | undefined;
  editing?: boolean;
  references: readonly Reference[];
  onReference: (reference: Reference) => void;
  onSave: (
    inputs: readonly ProductInput[],
    reason: string,
    allowPastDate?: boolean,
  ) => void | Promise<void>;
  onCancel: () => void;
}) {
  const defaults = flightScheduleDefaults(initial, new Date(), initials);
  const [additionalCabins, setAdditionalCabins] = useState<
    FlightCabinCapacity[]
  >(defaults.additionalCabins);
  const [mode, setMode] = useState<'one-way' | 'round-trip' | null>(
    defaults.mode,
  );
  const [advanced, setAdvanced] = useState(false);
  const [input, setInput] = useState<ProductInput>(defaults.input);
  const [multipleDestinations, setMultipleDestinations] = useState(
    Boolean(defaults.input.saleRoutes?.length),
  );
  const [start, setStart] = useState(defaults.start),
    [end, setEnd] = useState(defaults.end);
  const [allowPastDate, setAllowPastDate] = useState(defaults.allowPastDate);
  const [weekdays, setWeekdays] = useState<WeekdayStay[]>(defaults.weekdays);
  const [returnDetails, setReturnDetails] = useState(defaults.returnDetails);
  const [outboundTime, setOutboundTime] = useState<ScheduleLeg>(
    defaults.outboundTime,
  );
  const [returnTime, setReturnTime] = useState<ScheduleLeg>(
    defaults.returnTime,
  );
  const [problem, setProblem] = useState(''),
    [saving, setSaving] = useState(false);
  const submitting = useRef(false),
    batchId = useRef('');
  const segment = input.segments[0]!;
  const [originTouched, setOriginTouched] = useState(false);
  const remember = useRef(onReference);
  useEffect(() => {
    remember.current = onReference;
  }, [onReference]);
  useEffect(() => {
    if (editing || initial || initials?.length || originTouched) return;
    const controller = new AbortController();
    void loadFlightOrigin(controller.signal)
      .then((origin) => {
        if (!origin || controller.signal.aborted) return;
        const { country, city, airport } = origin;
        [country, city, airport].forEach(remember.current);
        setInput((current) => ({
          ...current,
          segments: [
            {
              ...current.segments[0]!,
              originCountryId: country.id,
              originCityId: city.id,
              originAirportId: airport.id,
              departureZone: 'Asia/Tehran',
            },
          ],
        }));
      })
      .catch(() => {
        // Manual selection remains available when master data is unavailable.
      });
    return () => controller.abort();
  }, [editing, initial, initials, originTouched]);
  const saleField =
    input.journeyRole === 'return' ? 'originId' : 'destinationId';
  const saleSide = input.journeyRole === 'return' ? 'origin' : 'destination';
  const saleRouteFor = (cityId: string) =>
    input.journeyRole === 'return'
      ? { originId: cityId, destinationId: segment.destinationCityId }
      : { originId: segment.originCityId, destinationId: cityId };
  const ref = (kind: Reference['kind'], id: string) =>
    references.find((r) => r.kind === kind && r.id === id);
  const patchSegment = (patch: Partial<Segment>) => {
    if (
      'originCountryId' in patch ||
      'originCityId' in patch ||
      'originAirportId' in patch
    )
      setOriginTouched(true);
    setInput((current) => {
      const previous = current.segments[0]!;
      return {
        ...current,
        segments: [{ ...previous, ...patch }],
        saleRoutes: current.saleRoutes
          ?.map((route) => ({
            ...route,
            ...(current.journeyRole === 'return'
              ? {
                  destinationId: patch.destinationCityId ?? route.destinationId,
                }
              : { originId: patch.originCityId ?? route.originId }),
          }))
          .filter(
            (route) =>
              !(
                route.destinationId &&
                route.originId &&
                route.destinationId ===
                  (patch.destinationCityId ?? previous.destinationCityId) &&
                route.originId === (patch.originCityId ?? previous.originCityId)
              ),
          ),
      };
    });
  };
  const picker = (
    id: string,
    label: string,
    resource: PublishedResource,
    kind: Reference['kind'],
    value: string,
    change: (r: Reference | undefined) => void,
    filters: {
      countryId?: string;
      cityId?: string;
      allowAnyCityCountry?: boolean;
    } = {},
  ) => (
    <ReferencePicker
      id={id}
      label={label}
      resource={resource}
      value={ref(kind, value)}
      {...filters}
      readOnly={saving}
      required={resource === 'airports'}
      onSelect={(r) => {
        if (r) onReference(r);
        change(r);
      }}
    />
  );
  let preview: ReturnType<typeof scheduleDates> = [],
    previewError = '';
  if (start && end && weekdays.length && mode) {
    try {
      preview = scheduleDates(start, end, weekdays, mode === 'round-trip');
    } catch (error) {
      previewError =
        error instanceof Error ? error.message : 'بازه معتبر نیست.';
    }
  }
  const returnCount = new Set(
    preview.flatMap((p) => (p.returning ? [p.returning] : [])),
  ).size;
  const orderedPreview = chronologicalScheduleDates(preview);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!mode || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setProblem('');
    try {
      requireFlightAirports(segment);
      const routes = input.saleRoutes ?? [];
      if (
        routes.some(
          (r) =>
            !r.originId ||
            !r.destinationId ||
            r.originId === r.destinationId ||
            (r.destinationId === segment.destinationCityId &&
              r.originId === segment.originCityId),
        ) ||
        new Set(routes.map((r) => r.originId + ':' + r.destinationId)).size !==
          routes.length
      )
        throw new Error('اطلاعات بلیت معتبر نیست.');
      const dates = scheduleDates(start, end, weekdays, mode === 'round-trip');
      if (!batchId.current) batchId.current = browserRandomUuid();
      const outbound = {
        ...input,
        returnMinDays:
          mode === 'round-trip' || editing
            ? (input.returnMinDays ?? null)
            : null,
        returnMaxDays:
          mode === 'round-trip' || editing
            ? (input.returnMaxDays ?? null)
            : null,
        journeyRole: editing
          ? input.journeyRole
          : mode === 'round-trip'
            ? ('outbound' as const)
            : ('one-way' as const),
      };
      const draft = createReturnTicketDraft(outbound);
      const returning: ProductInput = {
        ...draft,
        returnMinDays: null,
        returnMaxDays: null,
        baggageId: returnDetails.baggageId,
        economyBaggageKg: returnDetails.economyBaggageKg,
        businessBaggageKg: returnDetails.businessBaggageKg,
        segments: [
          {
            ...draft.segments[0]!,
            flightNumber: returnDetails.flightNumber,
            aircraftId: returnDetails.aircraftId,
          },
        ],
      };
      const definitions = buildWeekdayTickets(
        dates,
        outbound,
        mode === 'round-trip' ? returning : undefined,
        outboundTime,
        returnTime,
        batchId.current,
        scheduleToUtc,
        true,
        true,
      )
        .map((definition) =>
          editing && (initials?.length ?? 0) <= 1
            ? {
                ...definition,
                journeyRole: input.journeyRole,
                tripGroupId: input.tripGroupId,
              }
            : definition,
        )
        .flatMap((definition) =>
          expandFlightCabins(definition, additionalCabins, references),
        )
        .map((definition) =>
          withDisplaySnapshot(
            {
              ...definition,
              title: buildAutomaticTicketTitle(definition, references),
            },
            references,
          ),
        );
      await onSave(
        definitions,
        editing ? 'ویرایش لود پرواز' : 'تعریف برنامه هفتگی پرواز',
        allowPastDate,
      );
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : 'ثبت برنامه ناموفق بود.',
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  if (advanced)
    return (
      <div className="space-y-4">
        <Button variant="outline" onClick={() => setAdvanced(false)}>
          بازگشت به برنامه هفتگی پرواز
        </Button>
        <TicketForm
          initial={initial ?? emptyInput()}
          references={references}
          onReference={onReference}
          onSave={onSave}
          onCancel={onCancel}
          allowRoundTrip
          allowMultipleClasses
        />
      </div>
    );
  const route = (side: 'origin' | 'destination') => {
    const label = side === 'origin' ? 'مبدأ' : 'مقصد';
    return (
      <section className={styles.route}>
        <h3>{label}</h3>
        {picker(
          `schedule-${side}-country`,
          'کشور',
          'countries',
          'country',
          segment[`${side}CountryId`],
          (r) =>
            patchSegment({
              [`${side}CountryId`]: r?.id ?? '',
              [`${side}CityId`]: '',
              [`${side}AirportId`]: '',
              [side === 'origin' ? 'departureZone' : 'arrivalZone']:
                'Asia/Tehran',
            }),
        )}
        {picker(
          `schedule-${side}-city`,
          'شهر',
          'cities',
          'city',
          segment[`${side}CityId`],
          (r) =>
            patchSegment({
              [`${side}CityId`]: r?.id ?? '',
              [side === 'origin' ? 'departureZone' : 'arrivalZone']:
                'Asia/Tehran',
            }),
          { countryId: segment[`${side}CountryId`] },
        )}
        {side === saleSide && (
          <div className={styles.extraDestinations}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={multipleDestinations}
                onChange={(e) => {
                  setMultipleDestinations(e.target.checked);
                  if (!e.target.checked)
                    setInput((c) => ({ ...c, saleRoutes: [] }));
                }}
              />
              افزودن مقصد
            </label>
            {multipleDestinations && (
              <>
                <p className="text-xs text-muted-foreground">
                  همه مقصدها از ظرفیت همین پرواز استفاده می‌کنند.
                </p>
                {(input.saleRoutes ?? []).map((saleRoute, index) => (
                  <div key={index} className={styles.extraDestination}>
                    {picker(
                      'sale-destination-' + index,
                      'شهر',
                      'cities',
                      'city',
                      saleRoute[saleField],
                      (r) =>
                        setInput((c) => ({
                          ...c,
                          saleRoutes: c.saleRoutes?.map((v, i) =>
                            i === index ? saleRouteFor(r?.id ?? '') : v,
                          ),
                        })),
                      {
                        allowAnyCityCountry: true,
                      },
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setInput((c) => ({
                          ...c,
                          saleRoutes: c.saleRoutes?.filter(
                            (_, i) => i !== index,
                          ),
                        }));
                      }}
                    >
                      حذف مقصد
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  disabled={(input.saleRoutes?.length ?? 0) >= 20}
                  onClick={() =>
                    setInput((c) => ({
                      ...c,
                      saleRoutes: [...(c.saleRoutes ?? []), saleRouteFor('')],
                    }))
                  }
                >
                  افزودن مقصد فروش
                </Button>
              </>
            )}
          </div>
        )}
        {picker(
          `schedule-${side}-airport`,
          'فرودگاه',
          'airports',
          'airport',
          segment[`${side}AirportId`],
          (r) =>
            patchSegment({
              [`${side}AirportId`]: r?.id ?? '',
              [side === 'origin' ? 'departureZone' : 'arrivalZone']:
                'Asia/Tehran',
            }),
          { countryId: segment[`${side}CountryId`] },
        )}
      </section>
    );
  };
  const code = (airportId: string) =>
    ref('airport', airportId)?.code || ref('airport', airportId)?.name || '—';

  return (
    <form
      className={styles.form}
      dir="rtl"
      onKeyDown={saveTicketFormOnCtrlS}
      onSubmit={(event) => void submit(event)}
    >
      <div className={styles.mode} role="group" aria-label="نوع بلیت">
        <strong>نوع بلیت</strong>
        {(['one-way', 'round-trip'] as const).map((choice) => (
          <label key={choice}>
            <input
              type="radio"
              name="flight-schedule-mode"
              checked={mode === choice}
              disabled={saving}
              onChange={() => setMode(choice)}
            />
            {choice === 'one-way' ? 'یک‌طرفه' : 'رفت‌وبرگشت'}
          </label>
        ))}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={saving}
          onClick={() => setAdvanced(true)}
        >
          قطار، اتوبوس یا مسیر ترکیبی
        </Button>
      </div>
      {problem ? <Alert tone="error" title={problem} /> : null}
      {mode ? (
        <fieldset disabled={saving} className={styles.body}>
          <div className={styles.top}>
            {route('origin')}
            {route('destination')}
            <section className={styles.route}>
              <h3>شروع و پایان پروازهای رفت</h3>
              <FormField id="schedule-start" label="از تاریخ" required>
                <TicketDatePicker
                  id="schedule-start"
                  required
                  value={start}
                  onChange={setStart}
                />
              </FormField>
              <FormField id="schedule-end" label="تا تاریخ" required>
                <TicketDatePicker
                  id="schedule-end"
                  required
                  value={end}
                  onChange={setEnd}
                />
              </FormField>
              <label className="flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={allowPastDate}
                  onChange={(event) => setAllowPastDate(event.target.checked)}
                />
                تاریخ گذشته
              </label>
              {picker(
                'schedule-airline',
                'ایرلاین',
                'airlines',
                'airline',
                segment.airlineId,
                (r) => patchSegment({ airlineId: r?.id ?? '' }),
              )}
            </section>
          </div>
          <div className={styles.weekdays}>
            <strong>روزهای پرواز رفت</strong>
            {scheduleWeekdays.map((day) => {
              const selected = weekdays.find((w) => w.day === day.day);
              return (
                <div key={day.day} className={styles.weekday}>
                  <label>
                    <input
                      type="checkbox"
                      checked={Boolean(selected)}
                      onChange={(event) =>
                        setWeekdays((current) =>
                          event.target.checked
                            ? [...current, { day: day.day, stayDays: 2 }]
                            : current.filter((w) => w.day !== day.day),
                        )
                      }
                    />
                    <span>
                      {day.name} <b dir="ltr">{day.code}</b>
                    </span>
                  </label>
                  {mode === 'round-trip' ? (
                    <Input
                      type="number"
                      min={0}
                      max={365}
                      step={1}
                      aria-label={`برگشت چند روز بعد از ${day.name}`}
                      disabled={!selected || saving}
                      value={
                        selected && Number.isFinite(selected.stayDays)
                          ? selected.stayDays
                          : ''
                      }
                      onChange={(event) =>
                        setWeekdays((current) =>
                          current.map((w) =>
                            w.day === day.day
                              ? {
                                  ...w,
                                  stayDays:
                                    event.target.value === ''
                                      ? NaN
                                      : Number(event.target.value),
                                }
                              : w,
                          ),
                        )
                      }
                    />
                  ) : null}
                  {selected &&
                    (['returnMinDays', 'returnMaxDays'] as const).map(
                      (field) => (
                        <label key={field}>
                          <b>{field === 'returnMinDays' ? 'Min' : 'Max'}</b>
                          <Input
                            aria-label={
                              (field === 'returnMinDays'
                                ? 'حداقل روز تا برگشت'
                                : 'حداکثر روز تا برگشت') +
                              ' · ' +
                              day.name
                            }
                            placeholder="نامحدود"
                            type="number"
                            min={0}
                            max={365}
                            step={1}
                            disabled={saving}
                            value={
                              selected[field] === undefined &&
                              mode === 'round-trip'
                                ? Number.isFinite(selected.stayDays)
                                  ? defaultReturnMaxDays(selected.stayDays)
                                  : ''
                                : (selected[field] ?? '')
                            }
                            onChange={(event) => {
                              const value =
                                event.target.value === ''
                                  ? null
                                  : Number(event.target.value);
                              setWeekdays((current) =>
                                current.map((entry) =>
                                  entry.day === day.day
                                    ? { ...entry, [field]: value }
                                    : entry,
                                ),
                              );
                            }}
                          />
                        </label>
                      ),
                    )}
                </div>
              );
            })}
          </div>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>پرواز</th>
                  <th>مسیر</th>
                  <th>شماره پرواز</th>
                  <th>نوع هواپیما</th>
                  <th>ساعت حرکت</th>
                  <th>ساعت رسیدن</th>
                  <th>روز رسیدن</th>
                  <th>بار مجاز</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    'outbound',
                    ...(mode === 'round-trip' ? (['return'] as const) : []),
                  ] as const
                ).map((direction) => {
                  const back = direction === 'return',
                    time = back ? returnTime : outboundTime,
                    changeTime = back ? setReturnTime : setOutboundTime;
                  return (
                    <tr key={direction}>
                      <th scope="row">{back ? 'برگشت' : 'رفت'}</th>
                      <td dir="ltr">
                        {back
                          ? code(segment.destinationAirportId)
                          : code(segment.originAirportId)}{' '}
                        →{' '}
                        {back
                          ? code(segment.originAirportId)
                          : code(segment.destinationAirportId)}
                      </td>
                      <td>
                        <span className={styles.mobileLabel} aria-hidden="true">
                          شماره پرواز
                        </span>
                        <Input
                          dir="ltr"
                          aria-label={`شماره پرواز ${back ? 'برگشت' : 'رفت'}`}
                          required
                          maxLength={20}
                          value={
                            back
                              ? returnDetails.flightNumber
                              : segment.flightNumber
                          }
                          onChange={(event) =>
                            back
                              ? setReturnDetails((c) => ({
                                  ...c,
                                  flightNumber: event.target.value,
                                }))
                              : patchSegment({
                                  flightNumber: event.target.value,
                                })
                          }
                        />
                      </td>
                      <td>
                        <span className={styles.mobileLabel} aria-hidden="true">
                          نوع هواپیما
                        </span>
                        {picker(
                          `schedule-aircraft-${direction}`,
                          `هواپیما ${back ? 'برگشت' : 'رفت'}`,
                          'aircraft-types',
                          'aircraft',
                          back ? returnDetails.aircraftId : segment.aircraftId,
                          (r) =>
                            back
                              ? setReturnDetails((c) => ({
                                  ...c,
                                  aircraftId: r?.id ?? '',
                                }))
                              : patchSegment({ aircraftId: r?.id ?? '' }),
                        )}
                      </td>
                      <td>
                        <span className={styles.mobileLabel} aria-hidden="true">
                          ساعت حرکت
                        </span>
                        <Input
                          aria-label={`ساعت حرکت ${back ? 'برگشت' : 'رفت'}`}
                          type="time"
                          required
                          value={time.departure}
                          onChange={(event) =>
                            changeTime((c) => ({
                              ...c,
                              departure: event.target.value,
                            }))
                          }
                        />
                      </td>
                      <td>
                        <span className={styles.mobileLabel} aria-hidden="true">
                          ساعت رسیدن
                        </span>
                        <Input
                          aria-label={`ساعت رسیدن ${back ? 'برگشت' : 'رفت'}`}
                          type="time"
                          required
                          value={time.arrival}
                          onChange={(event) =>
                            changeTime((c) => ({
                              ...c,
                              arrival: event.target.value,
                            }))
                          }
                        />
                      </td>
                      <td>
                        <span className={styles.mobileLabel} aria-hidden="true">
                          روز رسیدن
                        </span>
                        <select
                          aria-label={`روز رسیدن ${back ? 'برگشت' : 'رفت'}`}
                          value={time.arrivalDayOffset}
                          onChange={(event) =>
                            changeTime((c) => ({
                              ...c,
                              arrivalDayOffset: Number(event.target.value),
                            }))
                          }
                        >
                          <option value={0}>همان روز</option>
                          <option value={1}>روز بعد</option>
                          <option value={2}>دو روز بعد</option>
                        </select>
                      </td>
                      <td>
                        <TicketBaggageFields
                          economy={
                            back
                              ? returnDetails.economyBaggageKg
                              : input.economyBaggageKg
                          }
                          business={
                            back
                              ? returnDetails.businessBaggageKg
                              : input.businessBaggageKg
                          }
                          suffix={back ? ' برگشت' : ' رفت'}
                          disabled={saving}
                          onChange={(field, value) =>
                            back
                              ? setReturnDetails((c) => ({
                                  ...c,
                                  [field]: value,
                                }))
                              : setInput((c) => ({ ...c, [field]: value }))
                          }
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className={styles.options}>
            <FormField
              label="ظرفیت کلاس انتخاب‌شده در هر پرواز"
              id="schedule-capacity"
              required
            >
              <Input
                id="schedule-capacity"
                type="number"
                min={1}
                max={100000}
                step={1}
                required
                value={input.totalCapacity || ''}
                onChange={(event) =>
                  setInput((c) => ({
                    ...c,
                    totalCapacity: Number(event.target.value),
                  }))
                }
              />
            </FormField>
            {picker(
              'schedule-class',
              'کلاس پرواز',
              'cabin-classes',
              'flightClass',
              input.flightClassId,
              (r) => setInput((c) => ({ ...c, flightClassId: r?.id ?? '' })),
            )}
            <FormField label="نوع تأمین" id="schedule-supply">
              <select
                id="schedule-supply"
                value={input.supplyType}
                onChange={(event) =>
                  setInput((c) => ({
                    ...c,
                    supplyType: event.target
                      .value as ProductInput['supplyType'],
                    companyOwned: event.target.value === 'company',
                    entryMethod:
                      event.target.value === 'supplier' ? 'api' : 'manual',
                  }))
                }
              >
                {Object.entries(supplyOptions).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </FormField>
            <ManifestTemplatePicker
              value={input.manifestTemplateId ?? null}
              name={input.manifestTemplateName}
              readOnly={saving}
              onChange={(id, name) =>
                setInput((c) => ({
                  ...c,
                  manifestTemplateId: id,
                  manifestTemplateName: name,
                }))
              }
            />
          </div>
          <FlightCabinCapacities
            cabins={additionalCabins}
            primaryCapacity={input.totalCapacity}
            references={references}
            onReference={onReference}
            onChange={setAdditionalCabins}
            disabled={saving}
          />
          {previewError ? <Alert tone="error" title={previewError} /> : null}
          {preview.length ? (
            <div className={styles.preview}>
              <strong>
                {preview.length.toLocaleString('fa-IR')} بلیت رفت
                {mode === 'round-trip'
                  ? ` و ${returnCount.toLocaleString('fa-IR')} بلیت برگشت`
                  : ''}
              </strong>
              <div className={styles.previewTableScroll}>
                <table className={styles.previewTable}>
                  <thead>
                    <tr>
                      <th>ردیف</th>
                      <th>روز رفت</th>
                      <th>تاریخ رفت</th>
                      <th>روز برگشت</th>
                      <th>تاریخ برگشت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orderedPreview.map((pair, index) => (
                      <tr
                        key={`${pair.outbound}-${pair.returning ?? 'one-way'}`}
                      >
                        <td>{(index + 1).toLocaleString('fa-IR')}</td>
                        <td>{scheduleWeekdayName(pair.outbound)}</td>
                        <td dir="ltr">{pair.outbound}</td>
                        <td>
                          {pair.returning
                            ? scheduleWeekdayName(pair.returning)
                            : '—'}
                        </td>
                        <td dir="ltr">{pair.returning ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                برگشت‌های هم‌تاریخ با مشخصات یکسان فقط یک‌بار ساخته می‌شوند.
              </p>
            </div>
          ) : null}
          <div className={styles.actions}>
            <Button
              type="submit"
              loading={saving}
              disabled={saving || Boolean(previewError)}
            >
              {saving
                ? 'در حال ذخیره…'
                : editing
                  ? 'ذخیره تغییرات لود'
                  : 'ثبت برنامه و ساخت بلیت‌ها'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onCancel}
            >
              انصراف
            </Button>
          </div>
        </fieldset>
      ) : (
        <p className={styles.help}>
          ابتدا یک‌طرفه یا رفت‌وبرگشت را انتخاب کنید.
        </p>
      )}
    </form>
  );
}
