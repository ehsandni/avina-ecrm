'use client';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { browserRandomUuid } from '@/lib/browser-random-uuid';

import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  Alert,
  Button,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui';
import {
  wallTimeToUtc,
  type ProductInput,
  type Reference,
  type Segment,
  type TransportType,
} from '../model/catalog';
import {
  emptyInput,
  supplyOptions,
  selectableSupply,
  transportLabels,
} from '../model/preview';
import { FlightCabinCapacities } from './flight-cabin-capacities';
import styles from './ticket-form.module.css';
import { ReferencePicker } from './reference-picker';
import { TicketDatePicker } from './ticket-date-picker';
import { ManifestTemplatePicker } from './manifest-template-picker';
import { TicketBaggageFields } from './ticket-baggage-fields';
import { requireFlightAirports } from '../model/flight-airports';
import type { PublishedResource } from '../api/references';
import {
  expandFlightCabins,
  type FlightCabinCapacity,
} from '../model/flight-cabins';

type TicketDefinitionMode = 'one-way' | 'round-trip' | 'combined';

type TransportConfig = {
  operatorKind: Reference['kind'];
  operatorResource: PublishedResource;
  operatorLabel: string;
  vehicleKind: Reference['kind'];
  vehicleResource: PublishedResource;
  vehicleLabel: string;
  numberLabel: string;
};
const transportConfig: Record<TransportType, TransportConfig> = {
  flight: {
    operatorKind: 'airline',
    operatorResource: 'airlines',
    operatorLabel: 'ایرلاین',
    vehicleKind: 'aircraft',
    vehicleResource: 'aircraft-types',
    vehicleLabel: 'نوع هواپیما',
    numberLabel: 'شماره پرواز',
  },
  train: {
    operatorKind: 'railCompany',
    operatorResource: 'rail-companies',
    operatorLabel: 'شرکت ریلی',
    vehicleKind: 'trainType',
    vehicleResource: 'train-types',
    vehicleLabel: 'نوع قطار',
    numberLabel: 'شماره قطار',
  },
  bus: {
    operatorKind: 'busCompany',
    operatorResource: 'bus-companies',
    operatorLabel: 'شرکت اتوبوس‌رانی',
    vehicleKind: 'busType',
    vehicleResource: 'bus-types',
    vehicleLabel: 'نوع اتوبوس',
    numberLabel: 'شماره سرویس',
  },
};

export function createReturnTicketDraft(source: ProductInput): ProductInput {
  const outbound = source.segments[0]!;
  return {
    ...source,
    title: '',
    journeyRole: 'return',
    saleRoutes:
      source.saleRoutes?.map((r) => ({
        originId: r.destinationId,
        destinationId: r.originId,
      })) ?? [],
    returnMinDays: null,
    returnMaxDays: null,
    fare: { ...source.fare },
    segments: [
      {
        ...outbound,
        flightNumber: '',
        originCountryId: outbound.destinationCountryId,
        originCityId: outbound.destinationCityId,
        originAirportId: outbound.destinationAirportId,
        originTerminal: outbound.destinationTerminal,
        destinationCountryId: outbound.originCountryId,
        destinationCityId: outbound.originCityId,
        destinationAirportId: outbound.originAirportId,
        destinationTerminal: outbound.originTerminal,
        departureAt: '',
        arrivalAt: '',
        departureZone: outbound.arrivalZone,
        arrivalZone: outbound.departureZone,
      },
    ],
  };
}

export function createConnectedSegment(source: ProductInput): Segment {
  const previous = source.segments.at(-1)!;
  const fresh = emptyInput(source.transport).segments[0]!;
  return {
    ...fresh,
    originCountryId: previous.destinationCountryId,
    originCityId: previous.destinationCityId,
    originAirportId: previous.destinationAirportId,
    originTerminal: previous.destinationTerminal,
    departureZone: previous.arrivalZone,
  };
}

export function wallValue(utcValue: string, zone: string) {
  if (!utcValue) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcValue));
  const p = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${p('year')}-${p('month')}-${p('day')}T${p('hour')}:${p('minute')}`;
}
function offsetValue(utcValue: string, zone: string) {
  const delta = Math.round(
    (Date.parse(wallValue(utcValue, zone) + ':00Z') - Date.parse(utcValue)) /
      60000,
  );
  return `${delta >= 0 ? '+' : '-'}${Math.floor(Math.abs(delta) / 60)
    .toString()
    .padStart(2, '0')}:${(Math.abs(delta) % 60).toString().padStart(2, '0')}`;
}
export function inferWallTimeOffset(wallTime: string, zone: string): string {
  const approximate = Date.parse(`${wallTime}:00Z`);
  if (!Number.isFinite(approximate))
    throw new Error('تاریخ و ساعت انتخاب‌شده معتبر نیست.');
  try {
    const candidates = new Set(
      [-86_400_000, 0, 86_400_000].map((shift) =>
        offsetValue(new Date(approximate + shift).toISOString(), zone),
      ),
    );
    for (const candidate of candidates) {
      try {
        wallTimeToUtc(wallTime, zone, candidate);
        return candidate;
      } catch {
        // Try the other side of a daylight-saving transition.
      }
    }
  } catch {
    throw new Error('منطقه زمانی مسیر انتخاب‌شده معتبر نیست.');
  }
  throw new Error(
    'این ساعت در منطقه زمانی مسیر معتبر نیست؛ ساعت دیگری انتخاب کنید.',
  );
}
export function scheduleToUtc(wallTime: string, zone: string) {
  if (!wallTime) return '';
  return wallTimeToUtc(wallTime, zone, inferWallTimeOffset(wallTime, zone));
}
export function changeTicketServiceDate(
  input: ProductInput,
  serviceDate: string,
): ProductInput {
  if (!serviceDate) return { ...input, serviceDate };
  const first = input.segments[0];
  const oldDate = first?.departureAt
    ? wallValue(first.departureAt, first.departureZone).slice(0, 10)
    : input.serviceDate;
  const shift = oldDate
    ? Date.parse(serviceDate + 'T00:00:00Z') -
      Date.parse(oldDate + 'T00:00:00Z')
    : 0;
  const move = (value: string, zone: string) => {
    if (!value || !oldDate) return value;
    const wall = wallValue(value, zone);
    const shifted = new Date(Date.parse(wall + ':00Z') + shift)
      .toISOString()
      .slice(0, 16);
    return scheduleToUtc(shifted, zone);
  };
  return {
    ...input,
    serviceDate,
    segments: input.segments.map((segment) => ({
      ...segment,
      departureAt: move(segment.departureAt, segment.departureZone),
      arrivalAt: move(segment.arrivalAt, segment.arrivalZone),
    })),
  };
}
function referenceLabel(
  references: readonly Reference[],
  kind: Reference['kind'],
  id: string,
  fallback: string,
) {
  const reference = references.find(
    (item) => item.kind === kind && item.id === id,
  );
  return reference?.code || reference?.name || fallback;
}
export function buildAutomaticTicketTitle(
  definition: ProductInput,
  references: readonly Reference[],
): string {
  const first = definition.segments[0]!;
  const last = definition.segments.at(-1)!;
  const origin = first.originAirportId
    ? referenceLabel(references, 'airport', first.originAirportId, 'مبدأ')
    : referenceLabel(
        references,
        'city',
        first.originCityId,
        definition.display?.origin || 'مبدأ',
      );
  const destination = last.destinationAirportId
    ? referenceLabel(references, 'airport', last.destinationAirportId, 'مقصد')
    : referenceLabel(
        references,
        'city',
        last.destinationCityId,
        definition.display?.destination || 'مقصد',
      );
  const number =
    first.flightNumber.trim() || transportLabels[definition.transport];
  const combined = definition.segments.length > 1 ? ' ترکیبی' : '';
  return `${number}${combined} • ${origin} به ${destination}`.slice(0, 160);
}
export function withDisplaySnapshot(
  definition: ProductInput,
  references: readonly Reference[],
): ProductInput {
  const segment = definition.segments[0]!;
  const lastSegment = definition.segments.at(-1)!;
  const config = transportConfig[definition.transport];
  return {
    ...definition,
    display: {
      operator: referenceLabel(
        references,
        config.operatorKind,
        segment.airlineId,
        definition.display?.operator || config.operatorLabel,
      ),
      vehicle: referenceLabel(
        references,
        config.vehicleKind,
        segment.aircraftId,
        definition.display?.vehicle || config.vehicleLabel,
      ),
      origin: referenceLabel(
        references,
        'city',
        segment.originCityId,
        definition.display?.origin || 'مبدأ',
      ),
      destination: referenceLabel(
        references,
        'city',
        lastSegment.destinationCityId,
        definition.display?.destination || 'مقصد',
      ),
    },
  };
}

function TransportFields({
  prefix,
  suffix,
  input,
  segment,
  references,
  readOnly,
  showProductFields = true,
  onInput,
  onSegment,
  onReference,
}: {
  prefix: string;
  suffix: string;
  input: ProductInput;
  segment: Segment;
  references: readonly Reference[];
  readOnly: boolean;
  showProductFields?: boolean;
  onInput: (next: ProductInput) => void;
  onSegment: (patch: Partial<Segment>) => void;
  onReference?: ((reference: Reference) => void) | undefined;
}) {
  const config = transportConfig[input.transport];
  return (
    <div className={styles.fields}>
      <ReferencePicker
        id={`${prefix}-operator`}
        label={`${config.operatorLabel}${suffix}`}
        resource={config.operatorResource}
        readOnly={readOnly}
        value={references.find(
          (r) => r.kind === config.operatorKind && r.id === segment.airlineId,
        )}
        onSelect={(ref) => {
          if (ref) onReference?.(ref);
          onSegment({ airlineId: ref?.id ?? '' });
        }}
      />
      <FormField
        label={`${config.numberLabel}${suffix}`}
        id={`${prefix}-number`}
        required
      >
        <Input
          id={`${prefix}-number`}
          dir="ltr"
          value={segment.flightNumber}
          maxLength={20}
          required
          onChange={(event) => onSegment({ flightNumber: event.target.value })}
        />
      </FormField>
      <ReferencePicker
        id={`${prefix}-vehicle`}
        label={`${config.vehicleLabel}${suffix}`}
        resource={config.vehicleResource}
        readOnly={readOnly}
        value={references.find(
          (r) => r.kind === config.vehicleKind && r.id === segment.aircraftId,
        )}
        onSelect={(ref) => {
          if (ref) onReference?.(ref);
          onSegment({ aircraftId: ref?.id ?? '' });
        }}
      />
      {input.transport === 'flight' && showProductFields ? (
        <>
          <ReferencePicker
            id={`${prefix}-flight-class`}
            label={`کلاس پروازی${suffix}`}
            resource="cabin-classes"
            readOnly={readOnly}
            value={references.find(
              (r) => r.kind === 'flightClass' && r.id === input.flightClassId,
            )}
            onSelect={(ref) => {
              if (ref) onReference?.(ref);
              onInput({ ...input, flightClassId: ref?.id ?? '' });
            }}
          />
          <TicketBaggageFields
            economy={input.economyBaggageKg}
            business={input.businessBaggageKg}
            suffix={suffix}
            readOnly={readOnly}
            onChange={(field, value) =>
              onInput({ ...input, baggageId: '', [field]: value })
            }
          />
        </>
      ) : null}
    </div>
  );
}

function ScheduleFields({
  prefix,
  suffix,
  segment,
  serviceDate,
  readOnly,
  onChange,
}: {
  prefix: string;
  suffix: string;
  segment: Segment;
  serviceDate: string;
  readOnly: boolean;
  onChange: (patch: Partial<Segment>, serviceDate?: string) => void;
}) {
  const departure = wallValue(segment.departureAt, segment.departureZone);
  const arrival = wallValue(segment.arrivalAt, segment.arrivalZone);
  const hasOwnDate =
    prefix === 'ticket-return' ||
    (prefix.startsWith('ticket-segment-') && prefix !== 'ticket-segment-0');
  const [ownDate, setOwnDate] = useState(departure.slice(0, 10) || serviceDate);
  const date = hasOwnDate ? ownDate : serviceDate;
  const [arrivalDay, setArrivalDay] = useState(() =>
    departure && arrival
      ? Math.round(
          (Date.parse(arrival.slice(0, 10)) -
            Date.parse(departure.slice(0, 10))) /
            86400000,
        )
      : 0,
  );
  const toTimestamp = (
    clock: string,
    zone: string,
    offset = 0,
    baseDate = date,
  ) => {
    if (!clock || !baseDate) return '';
    const day = new Date(
      Date.parse(baseDate + 'T00:00:00Z') + offset * 86400000,
    )
      .toISOString()
      .slice(0, 10);
    return scheduleToUtc(day + 'T' + clock, zone);
  };
  return (
    <div className={styles.fields}>
      {hasOwnDate ? (
        <FormField label={'تاریخ بلیط' + suffix} id={prefix + '-date'}>
          <TicketDatePicker
            id={prefix + '-date'}
            value={date}
            disabled={readOnly}
            onChange={(next) => {
              setOwnDate(next);
              onChange(
                {
                  departureAt: toTimestamp(
                    departure.slice(11, 16),
                    segment.departureZone,
                    0,
                    next,
                  ),
                  arrivalAt: toTimestamp(
                    arrival.slice(11, 16),
                    segment.arrivalZone,
                    arrivalDay,
                    next,
                  ),
                },
                next,
              );
            }}
          />
        </FormField>
      ) : null}
      <FormField label={'ساعت حرکت' + suffix} id={prefix + '-departure'}>
        <Input
          id={prefix + '-departure'}
          type="time"
          value={departure.slice(11, 16)}
          disabled={readOnly || !date}
          onChange={(event) =>
            onChange({
              departureAt: toTimestamp(
                event.target.value,
                segment.departureZone,
              ),
            })
          }
        />
      </FormField>
      <FormField label={'ساعت رسیدن' + suffix} id={prefix + '-arrival'}>
        <Input
          id={prefix + '-arrival'}
          type="time"
          value={arrival.slice(11, 16)}
          disabled={readOnly || !date}
          onChange={(event) =>
            onChange({
              arrivalAt: toTimestamp(
                event.target.value,
                segment.arrivalZone,
                arrivalDay,
              ),
            })
          }
        />
      </FormField>
      <FormField label="روز رسیدن" id={prefix + '-arrival-day'}>
        <NativeSearchSelect
          id={prefix + '-arrival-day'}
          className="h-11 w-full rounded-xl border bg-surface px-3"
          value={arrivalDay}
          disabled={readOnly}
          onChange={(event) => {
            const offset = Number(event.target.value);
            setArrivalDay(offset);
            onChange({
              arrivalAt: toTimestamp(
                arrival.slice(11, 16),
                segment.arrivalZone,
                offset,
              ),
            });
          }}
        >
          <option value={0}>همان روز</option>
          <option value={1}>روز بعد</option>
          <option value={2}>دو روز بعد</option>
          {![0, 1, 2].includes(arrivalDay) ? (
            <option value={arrivalDay}>{arrivalDay} روز اختلاف</option>
          ) : null}
        </NativeSearchSelect>
      </FormField>
      <p className="col-span-full text-xs leading-6 text-muted-foreground">
        تاریخ بلیط، تاریخ حرکت است. ساعت‌ها به وقت محلی مبدأ و مقصد هستند.
      </p>
    </div>
  );
}

function RouteFields({
  prefix,
  suffix,
  input,
  segment,
  references,
  readOnly,
  onSegment,
  onReference,
}: {
  prefix: string;
  suffix: string;
  input: ProductInput;
  segment: Segment;
  references: readonly Reference[];
  readOnly: boolean;
  onSegment: (patch: Partial<Segment>) => void;
  onReference?: ((reference: Reference) => void) | undefined;
}) {
  return (
    <div className={styles.fields}>
      {(['origin', 'destination'] as const).map((end) => {
        const side = end === 'origin' ? 'مبدأ' : 'مقصد';
        const zoneKey = end === 'origin' ? 'departureZone' : 'arrivalZone';
        return (
          <div className="min-w-0 space-y-4" key={`${prefix}-${end}`}>
            <ReferencePicker
              id={`${prefix}-${end}-country`}
              label={`کشور ${side}${suffix}`}
              resource="countries"
              readOnly={readOnly}
              value={references.find(
                (r) =>
                  r.kind === 'country' && r.id === segment[`${end}CountryId`],
              )}
              onSelect={(ref) => {
                if (ref) onReference?.(ref);
                onSegment({
                  [`${end}CountryId`]: ref?.id ?? '',
                  [`${end}CityId`]: '',
                  [`${end}AirportId`]: '',
                  [zoneKey]: 'Asia/Tehran',
                });
              }}
            />
            <ReferencePicker
              key={segment[`${end}CountryId`]}
              id={`${prefix}-${end}-city`}
              label={`شهر ${side}${suffix}`}
              resource="cities"
              readOnly={readOnly}
              countryId={segment[`${end}CountryId`]}
              value={references.find(
                (r) => r.kind === 'city' && r.id === segment[`${end}CityId`],
              )}
              onSelect={(ref) => {
                if (ref) onReference?.(ref);
                onSegment({
                  [`${end}CityId`]: ref?.id ?? '',
                  [zoneKey]: 'Asia/Tehran',
                });
              }}
            />
            {input.transport === 'flight' ? (
              <ReferencePicker
                key={`${segment[`${end}CountryId`]}-airport`}
                id={`${prefix}-${end}-airport`}
                label={`فرودگاه ${side}${suffix}`}
                resource="airports"
                readOnly={readOnly}
                required
                countryId={segment[`${end}CountryId`]}
                value={references.find(
                  (r) =>
                    r.kind === 'airport' && r.id === segment[`${end}AirportId`],
                )}
                onSelect={(ref) => {
                  if (ref) onReference?.(ref);
                  onSegment({
                    [`${end}AirportId`]: ref?.id ?? '',
                    [zoneKey]: 'Asia/Tehran',
                  });
                }}
              />
            ) : (
              <FormField
                label={`${input.transport === 'train' ? 'ایستگاه' : 'پایانه'} ${side}${suffix}`}
                id={`${prefix}-${end}-terminal`}
              >
                <Input
                  id={`${prefix}-${end}-terminal`}
                  value={segment[`${end}Terminal`]}
                  maxLength={160}
                  onChange={(event) =>
                    onSegment({ [`${end}Terminal`]: event.target.value })
                  }
                />
              </FormField>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function saveTicketFormOnCtrlS(event: KeyboardEvent<HTMLFormElement>) {
  if (
    !event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    event.key.toLowerCase() !== 's'
  )
    return;
  event.preventDefault();
  event.currentTarget.requestSubmit();
}

export function TicketForm({
  initial,
  references,
  onSave,
  onReference,
  onCancel,
  readOnly = false,
  allowRoundTrip = false,
  allowMultipleClasses = false,
}: {
  initial: ProductInput;
  references: readonly Reference[];
  onReference?: ((reference: Reference) => void) | undefined;
  onSave: (
    inputs: readonly ProductInput[],
    reason: string,
    allowPastDate?: boolean,
  ) => void | Promise<void>;
  onCancel: () => void;
  readOnly?: boolean;
  allowRoundTrip?: boolean;
  allowMultipleClasses?: boolean;
}) {
  const [input, setInput] = useState<ProductInput>(() => ({
    ...initial,
    segments: initial.segments.map((segment) =>
      initial.transport === 'flight'
        ? {
            ...segment,
            departureZone: 'Asia/Tehran',
            arrivalZone: 'Asia/Tehran',
          }
        : { ...segment },
    ),
  }));
  const [definitionMode, setDefinitionMode] = useState<TicketDefinitionMode>(
    initial.segments.length > 1
      ? 'combined'
      : initial.journeyRole === 'one-way'
        ? 'one-way'
        : 'round-trip',
  );
  const [returnInput, setReturnInput] = useState(() =>
    createReturnTicketDraft(input),
  );
  const [reason, setReason] = useState('');
  const [allowPastDate, setAllowPastDate] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const tripGroup = useRef<string | undefined>(undefined);
  const [additionalCabins, setAdditionalCabins] = useState<
    FlightCabinCapacity[]
  >([]);
  const cabinInputs = (definition: ProductInput) =>
    expandFlightCabins(
      definition,
      allowMultipleClasses ? additionalCabins : [],
      references,
    ).map((item) =>
      withDisplaySnapshot(
        { ...item, title: buildAutomaticTicketTitle(item, references) },
        references,
      ),
    );
  const updateInput = (value: ProductInput) => {
    setError('');
    setInput(value);
  };
  const updateReturnInput = (value: ProductInput) => {
    setError('');
    setReturnInput(value);
  };
  const updateDefinitionMode = (value: TicketDefinitionMode) => {
    setError('');
    setDefinitionMode(value);
  };
  const updateReason = (value: string) => {
    setError('');
    setReason(value);
  };
  const segment = input.segments[0]!;
  const returnSegment = returnInput.segments[0]!;
  const roundTripDestination = references.find(
    (reference) =>
      reference.kind === 'city' && reference.id === segment.destinationCityId,
  )?.name;
  const changeSegment = (patch: Partial<Segment>) =>
    updateInput({ ...input, segments: [{ ...segment, ...patch }] });
  const changeSegmentAt = (index: number, patch: Partial<Segment>) =>
    updateInput({
      ...input,
      segments: input.segments.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    });
  const changeScheduledSegment = (
    patch: Partial<Segment>,
    serviceDate?: string,
  ) =>
    updateInput({
      ...input,
      ...(serviceDate ? { serviceDate } : {}),
      segments: [{ ...segment, ...patch }],
    });
  const changeScheduledSegmentAt = (
    index: number,
    patch: Partial<Segment>,
    serviceDate?: string,
  ) =>
    updateInput({
      ...input,
      ...(index === 0 && serviceDate ? { serviceDate } : {}),
      segments: input.segments.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    });
  const changeReturnSegment = (patch: Partial<Segment>) =>
    updateReturnInput({
      ...returnInput,
      segments: [{ ...returnSegment, ...patch }],
    });
  const changeScheduledReturnSegment = (
    patch: Partial<Segment>,
    serviceDate?: string,
  ) =>
    updateReturnInput({
      ...returnInput,
      ...(serviceDate ? { serviceDate } : {}),
      segments: [{ ...returnSegment, ...patch }],
    });
  function chooseTransport(transport: TransportType) {
    setAdditionalCabins([]);
    const fresh = emptyInput(transport);
    const freshSegment = fresh.segments[0]!;
    updateInput({
      ...input,
      transport,
      flightClassId: '',
      baggageId: '',
      display: undefined,
      segments: [freshSegment],
    });
    updateDefinitionMode('one-way');
    updateReturnInput(
      createReturnTicketDraft({
        ...input,
        transport,
        segments: [freshSegment],
      }),
    );
  }
  function chooseDefinitionMode(mode: TicketDefinitionMode) {
    updateDefinitionMode(mode);
    if (mode === 'round-trip') {
      const outbound = { ...input, segments: [{ ...input.segments[0]! }] };
      updateInput(outbound);
      updateReturnInput(createReturnTicketDraft(outbound));
    } else if (mode === 'one-way') {
      updateInput({ ...input, segments: [{ ...input.segments[0]! }] });
    } else if (input.segments.length === 1) {
      updateInput({
        ...input,
        segments: [...input.segments, createConnectedSegment(input)],
      });
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    try {
      if (!input.serviceDate && !input.segments[0]?.departureAt)
        throw new Error('تاریخ اولین بلیط را انتخاب کنید.');
      const roundTrip = definitionMode === 'round-trip' && allowRoundTrip;
      const groupId = roundTrip
        ? (tripGroup.current ??= browserRandomUuid())
        : undefined;
      const baseDefinition: ProductInput = {
        ...input,
        journeyRole: roundTrip
          ? 'outbound'
          : allowRoundTrip
            ? 'one-way'
            : input.journeyRole,
        ...(roundTrip
          ? { tripGroupId: groupId }
          : allowRoundTrip
            ? { tripGroupId: undefined }
            : {}),
        segments: input.segments.map((item) => ({ ...item })),
        fare: { ...input.fare },
      };
      const definition = withDisplaySnapshot(
        {
          ...baseDefinition,
          title: buildAutomaticTicketTitle(baseDefinition, references),
        },
        references,
      );
      if (definition.transport === 'flight')
        definition.segments.forEach(requireFlightAirports);
      if (roundTrip) {
        const returnBase: ProductInput = {
          ...returnInput,
          transport: definition.transport,
          journeyRole: 'return',
          tripGroupId: groupId,
          supplyType: definition.supplyType,
          companyOwned: definition.companyOwned,
          entryMethod: definition.entryMethod,
          totalCapacity: definition.totalCapacity,
          rules: definition.rules,
          manifestTemplateId: definition.manifestTemplateId ?? null,
          manifestTemplateName: definition.manifestTemplateName,
          fare: { ...definition.fare },
          segments: [{ ...returnSegment }],
        };
        const returnDefinition = withDisplaySnapshot(
          {
            ...returnBase,
            title: buildAutomaticTicketTitle(returnBase, references),
          },
          references,
        );
        if (returnDefinition.transport === 'flight')
          returnDefinition.segments.forEach(requireFlightAirports);
        await onSave(
          [...cabinInputs(definition), ...cabinInputs(returnDefinition)],
          reason,
          allowPastDate,
        );
      } else await onSave(cabinInputs(definition), reason, allowPastDate);
      setError('');
    } catch (problem) {
      setError(
        problem instanceof Error ? problem.message : 'اطلاعات فرم معتبر نیست.',
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }
  return (
    <form
      onSubmit={submit}
      onKeyDown={saveTicketFormOnCtrlS}
      className={`${styles.form} space-y-6`}
    >
      {error ? <Alert tone="error" title={error} /> : null}
      <fieldset disabled={readOnly} className="space-y-6 disabled:opacity-80">
        <section className="space-y-4">
          <h3 className="font-bold text-primary">۱. نوع بلیط</h3>
          <div className={styles.fields}>
            <FormField
              label="تاریخ اولین بلیط"
              id="ticket-service-date"
              required
            >
              <TicketDatePicker
                id="ticket-service-date"
                required
                value={
                  input.serviceDate ||
                  input.segments[0]?.departureAt.slice(0, 10) ||
                  ''
                }
                onChange={(serviceDate) =>
                  updateInput(changeTicketServiceDate(input, serviceDate))
                }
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
            <FormField label="نوع وسیله سفر" id="ticket-transport" required>
              <Select
                value={input.transport}
                onValueChange={(value) =>
                  chooseTransport(value as TransportType)
                }
              >
                <SelectTrigger id="ticket-transport">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {Object.entries(transportLabels).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            {allowRoundTrip ? (
              <FormField label="مسیر فروش" id="ticket-definition-mode" required>
                <Select
                  value={definitionMode}
                  onValueChange={(mode) =>
                    chooseDefinitionMode(mode as TicketDefinitionMode)
                  }
                >
                  <SelectTrigger id="ticket-definition-mode">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    <SelectItem value="one-way">یک‌طرفه</SelectItem>
                    <SelectItem value="round-trip">رفت‌وبرگشت</SelectItem>
                    <SelectItem value="combined">ترکیبی / چندمسیره</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            ) : null}
          </div>
          {allowRoundTrip ? (
            <p className="text-xs leading-6 text-muted-foreground">
              رفت‌وبرگشت دو بلیط مستقل می‌سازد. ترکیبی یک بلیط واحد با چند قطعه
              متصل است و همه قطعه‌ها با هم فروخته می‌شوند.
            </p>
          ) : null}
          {input.transport === 'flight' ? (
            <div className={styles.fields}>
              {(['returnMinDays', 'returnMaxDays'] as const).map((field) => (
                <FormField
                  key={field}
                  label={
                    field === 'returnMinDays'
                      ? 'Min — حداقل روز تا برگشت'
                      : 'Max — حداکثر روز تا برگشت'
                  }
                  id={`ticket-${field}`}
                >
                  <Input
                    id={`ticket-${field}`}
                    type="number"
                    min={0}
                    max={365}
                    step={1}
                    placeholder="بدون محدودیت"
                    value={input[field] ?? ''}
                    readOnly={readOnly}
                    onChange={(event) =>
                      setInput((current) => ({
                        ...current,
                        [field]:
                          event.target.value === ''
                            ? null
                            : Number(event.target.value),
                      }))
                    }
                  />
                </FormField>
              ))}
            </div>
          ) : null}
        </section>
        {definitionMode !== 'combined' ? (
          <section className="space-y-4">
            <h3 className="font-bold text-primary">
              ۲. مشخصات حرکت {definitionMode === 'round-trip' ? 'رفت' : ''}
            </h3>
            {definitionMode === 'round-trip' && allowRoundTrip ? (
              <div className="rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3">
                <p className="text-xs font-semibold text-muted-foreground">
                  مقصد این بلیط رفت‌وبرگشت
                </p>
                <p className="mt-1 text-lg font-black text-primary">
                  {roundTripDestination ??
                    'مقصد رفت را در بخش مسیر انتخاب کنید'}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  مسیر برگشت از همین مقصد به مبدأ رفت ساخته می‌شود.
                </p>
              </div>
            ) : null}
            <TransportFields
              prefix="ticket"
              suffix=""
              input={input}
              segment={segment}
              references={references}
              readOnly={readOnly}
              onInput={setInput}
              onSegment={changeSegment}
              onReference={onReference}
            />
            <ScheduleFields
              prefix="ticket"
              serviceDate={input.serviceDate ?? ''}
              suffix=""
              segment={segment}
              readOnly={readOnly}
              onChange={changeScheduledSegment}
            />
            <h4 className="font-semibold">مسیر</h4>
            <RouteFields
              prefix="ticket"
              suffix=""
              input={input}
              segment={segment}
              references={references}
              readOnly={readOnly}
              onSegment={changeSegment}
              onReference={onReference}
            />
          </section>
        ) : (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-primary">
                  ۲. قطعه‌های بلیط ترکیبی
                </h3>
                <p className="mt-1 text-xs leading-6 text-muted-foreground">
                  مقصد هر قطعه باید مبدأ قطعه بعدی باشد. این قطعه‌ها یک بلیط
                  واحد هستند.
                </p>
              </div>
              {!readOnly && input.segments.length < 8 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    updateInput({
                      ...input,
                      segments: [
                        ...input.segments,
                        createConnectedSegment(input),
                      ],
                    })
                  }
                >
                  افزودن قطعه
                </Button>
              ) : null}
            </div>
            {input.segments.map((item, index) => (
              <div
                key={'combined-segment-' + index}
                className="space-y-4 rounded-2xl border border-primary/20 bg-primary/5 p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <h4 className="font-bold">
                    قطعه {(index + 1).toLocaleString('fa-IR')}
                  </h4>
                  {!readOnly && input.segments.length > 2 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        updateInput({
                          ...input,
                          segments: input.segments.filter(
                            (_, itemIndex) => itemIndex !== index,
                          ),
                        })
                      }
                    >
                      حذف قطعه
                    </Button>
                  ) : null}
                </div>
                <TransportFields
                  prefix={'ticket-segment-' + index}
                  suffix={' قطعه ' + (index + 1).toLocaleString('fa-IR')}
                  input={input}
                  segment={item}
                  references={references}
                  readOnly={readOnly}
                  showProductFields={index === 0}
                  onInput={setInput}
                  onSegment={(patch) => changeSegmentAt(index, patch)}
                  onReference={onReference}
                />
                <ScheduleFields
                  prefix={'ticket-segment-' + index}
                  serviceDate={input.serviceDate ?? ''}
                  suffix={' قطعه ' + (index + 1).toLocaleString('fa-IR')}
                  segment={item}
                  readOnly={readOnly}
                  onChange={(patch, serviceDate) =>
                    changeScheduledSegmentAt(index, patch, serviceDate)
                  }
                />
                <RouteFields
                  prefix={'ticket-segment-' + index}
                  suffix={' قطعه ' + (index + 1).toLocaleString('fa-IR')}
                  input={input}
                  segment={item}
                  references={references}
                  readOnly={readOnly}
                  onSegment={(patch) => changeSegmentAt(index, patch)}
                  onReference={onReference}
                />
              </div>
            ))}
          </section>
        )}
        {definitionMode === 'round-trip' && allowRoundTrip ? (
          <section className="space-y-4 rounded-2xl border border-primary/20 bg-primary/5 p-4">
            <h3 className="font-bold text-primary">۳. مشخصات حرکت برگشت</h3>
            <FormField
              label="تاریخ اولین بلیط برگشت"
              id="ticket-return-service-date"
              required
            >
              <TicketDatePicker
                id="ticket-return-service-date"
                required
                value={
                  returnInput.serviceDate ||
                  returnInput.segments[0]?.departureAt.slice(0, 10) ||
                  ''
                }
                onChange={(serviceDate) =>
                  updateReturnInput(
                    changeTicketServiceDate(returnInput, serviceDate),
                  )
                }
              />
            </FormField>
            <TransportFields
              prefix="ticket-return"
              suffix=" برگشت"
              input={returnInput}
              segment={returnSegment}
              references={references}
              readOnly={readOnly}
              onInput={setReturnInput}
              onSegment={changeReturnSegment}
              onReference={onReference}
            />
            <ScheduleFields
              prefix="ticket-return"
              serviceDate={returnInput.serviceDate ?? ''}
              suffix=" برگشت"
              segment={returnSegment}
              readOnly={readOnly}
              onChange={changeScheduledReturnSegment}
            />
            <RouteFields
              prefix="ticket-return"
              suffix=" برگشت"
              input={returnInput}
              segment={returnSegment}
              references={references}
              readOnly={readOnly}
              onSegment={changeReturnSegment}
              onReference={onReference}
            />
          </section>
        ) : null}
        <section className="space-y-4">
          <h3 className="font-bold text-primary">۴. تأمین و ظرفیت</h3>
          <div className={styles.fields}>
            <FormField label="نوع تأمین" id="ticket-supply">
              <Select
                value={selectableSupply(input.supplyType)}
                onValueChange={(supplyType) =>
                  updateInput({
                    ...input,
                    supplyType: supplyType as ProductInput['supplyType'],
                    companyOwned: supplyType === 'company',
                    entryMethod: supplyType === 'supplier' ? 'api' : 'manual',
                  })
                }
              >
                <SelectTrigger id="ticket-supply">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  {Object.entries(supplyOptions).map(([key, label]) => (
                    <SelectItem value={key} key={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="روش ورود" id="ticket-entry">
              <Select
                value={input.entryMethod}
                onValueChange={(entryMethod) =>
                  updateInput({
                    ...input,
                    entryMethod: entryMethod as ProductInput['entryMethod'],
                  })
                }
              >
                <SelectTrigger id="ticket-entry">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir="rtl">
                  <SelectItem value="manual">دستی</SelectItem>
                  <SelectItem value="api" disabled>
                    API
                  </SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              label={
                allowMultipleClasses && input.transport === 'flight'
                  ? 'ظرفیت کلاس انتخاب‌شده'
                  : 'ظرفیت کل'
              }
              id="ticket-capacity"
            >
              <Input
                id="ticket-capacity"
                type="number"
                min={0}
                step={1}
                value={
                  Number.isNaN(input.totalCapacity) ? '' : input.totalCapacity
                }
                onChange={(event) =>
                  updateInput({
                    ...input,
                    totalCapacity:
                      event.target.value === ''
                        ? NaN
                        : Number(event.target.value),
                  })
                }
              />
            </FormField>
          </div>
        </section>
        {allowMultipleClasses && input.transport === 'flight' ? (
          <FlightCabinCapacities
            cabins={additionalCabins}
            primaryCapacity={input.totalCapacity}
            references={references}
            onReference={onReference}
            onChange={setAdditionalCabins}
            disabled={readOnly || saving}
          />
        ) : null}
        <section className="space-y-4">
          <h3 className="font-bold text-primary">
            ۵. درخواست قیمت خرید از مالی
          </h3>
          <p className="text-sm text-muted-foreground">
            این فرم پیش‌نویس محلی بلیت است. هنگام ثبت «بلیط قابل فروش» در نوبت
            تور، درخواست خریدِ بدون مبلغ و متصل به همان آفر به کارتابل مالی
            می‌رود؛ قیمت خرید و پرداخت را مالی ثبت می‌کند. قیمت فروش در ماژول
            فروش تعیین می‌شود.
          </p>
          <div className={styles.fields}>
            <ReferencePicker
              id="ticket-currency"
              label="ارز پیشنهادی بلیت"
              resource="currencies"
              readOnly={readOnly}
              value={references.find(
                (r) => r.kind === 'currency' && r.id === input.fare.currencyId,
              )}
              onSelect={(ref) => {
                if (ref) onReference?.(ref);
                updateInput({
                  ...input,
                  fare: {
                    ...input.fare,
                    currencyId: ref?.id ?? '',
                    currencyCode: ref?.code ?? '',
                  },
                });
              }}
            />
          </div>
        </section>
        <section className="space-y-4">
          <h3 className="font-bold text-primary">۶. شرایط بلیط</h3>
          <FormField
            label="قوانین تغییر، کنسلی و محدودیت فروش"
            id="ticket-rules"
          >
            <Textarea
              id="ticket-rules"
              value={input.rules}
              maxLength={4000}
              onChange={(event) =>
                updateInput({ ...input, rules: event.target.value })
              }
            />
          </FormField>
          <FormField label="یادداشت تغییر" id="ticket-reason">
            <Input
              id="ticket-reason"
              value={reason}
              onChange={(event) => updateReason(event.target.value)}
            />
          </FormField>
        </section>
        {input.transport === 'flight' ? (
          <section className="space-y-4">
            <h3 className="font-bold text-primary">۷. قالب منیفست</h3>
            <ManifestTemplatePicker
              value={input.manifestTemplateId ?? null}
              name={input.manifestTemplateName}
              readOnly={readOnly}
              onChange={(id, name) =>
                updateInput({
                  ...input,
                  manifestTemplateId: id,
                  manifestTemplateName: name,
                })
              }
            />
          </section>
        ) : null}
      </fieldset>
      <div
        className={`${styles.actions} sticky bottom-0 flex flex-wrap gap-3 border-t bg-surface py-4`}
      >
        {!readOnly ? (
          <Button type="submit" loading={saving} disabled={saving}>
            {definitionMode === 'round-trip' && allowRoundTrip
              ? 'ذخیره دو بلیط رفت و برگشت'
              : definitionMode === 'combined'
                ? 'ذخیره بلیط ترکیبی'
                : 'ذخیره بلیط'}
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={onCancel}>
          بستن فرم
        </Button>
      </div>
    </form>
  );
}
