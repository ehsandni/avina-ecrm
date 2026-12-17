'use client';
import {
  sharedHotelDrafts,
  saveHotelQuotationSequence,
} from '../model/shared-hotel-supplier-editor';
import records from '@/components/travel/responsive-records.module.css';
import { HotelRoomQuotationEditor } from './hotel-room-quotation-editor';
import { hotelFormScope } from '../model/hotel-form-scope';
import { reservationHasTransfer, reservationHotelStays } from '@nora/contracts';
import {
  assertReservationTransferCounts,
  hotelRoomQuotationTotal,
  reservationTransferPassengerLimit,
} from '@nora/contracts';
import { MoneyInput } from '@/components/ui/money-input';
import {
  ReservationCurrencySelect,
  useReservationCurrencies,
} from './reservation-currencies';
import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import {
  voucherTextKeys,
  voucherFlagKeys,
  type TravelWorkflowStateV1,
  type VoucherSettingsV1,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { SearchCombobox } from '@/components/ui/search-combobox';
import {
  Input,
  Textarea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/form-controls';
import {
  isAggregateReservationForm,
  type ReservationFormIntake,
  type ReservationFormReferences,
} from '../model/reservation-form';
import {
  defaultVoucherSettings,
  defaultSupplierFormSettings,
  voucherTextLabels,
  voucherFlagLabels,
  type VoucherTextFieldKey,
} from '../model/voucher-settings';
import { travelRequest } from './travel-workflow-form';
import { useReservationFormReferences } from './reservation-form-sheet';
import { DatePicker } from '@/components/ui/date-picker';
import { masterDataApi } from '@/modules/master-data/api/client';
import { ReservationFiles } from '../passenger-files/files';
import { SupplierScopedDocuments } from './travel-document';
import {
  findReservationEditReference,
  reservationEditReferenceOption,
  reservationEditReferenceResource,
  type ReservationEditReferenceKey,
  type ReservationEditReferenceOption,
  type ReservationEditReferenceResource,
} from '../model/reservation-edit-references';
import styles from './reservation-settings.module.css';
import {
  supplierPriceColumns,
  normalizeSupplierDraftPrices,
  supplierPriceDraft,
} from '../model/supplier-form-prices';

export type ReservationSettingsSection =
  'ALL' | 'PARTY' | 'FLIGHT' | 'HOTEL' | 'OTHER' | 'PASSENGERS';

const sectionLabels: Record<ReservationSettingsSection, string> = {
  ALL: 'تنظیمات کامل فرم رزواسیون',
  PARTY: 'ویرایش طرف قرارداد',
  FLIGHT: 'ویرایش اطلاعات پرواز',
  HOTEL: 'ویرایش اطلاعات هتل',
  OTHER: 'ویرایش سایر خدمات',
  PASSENGERS: 'اصلاح رده سنی و اسکان مسافران',
};

const emptySelectValue = '__UNSELECTED__';

const referenceKeysBySection: Record<
  ReservationSettingsSection,
  readonly ReservationEditReferenceKey[]
> = {
  ALL: ['arrivalAirline', 'departureAirline', 'hotel', 'broker'],
  PARTY: [],
  FLIGHT: ['arrivalAirline', 'departureAirline'],
  HOTEL: ['hotel'],
  OTHER: ['broker'],
  PASSENGERS: [],
};

export async function loadReservationEditReferences(
  resource: ReservationEditReferenceResource,
  requestId: string,
) {
  if (resource === 'brokers') {
    const options: ReservationEditReferenceOption[] = [];
    for (let page = 1; ; page++) {
      const response = await travelRequest<{
        data: { id: string; name: string; englishName?: string }[];
        meta: { total: number };
      }>(`reservations/requests/${requestId}/voucher-brokers?page=${page}`);
      options.push(
        ...response.data.map((broker) => ({
          id: broker.id,
          label: broker.englishName?.trim() || broker.name,
          searchText: [broker.name, broker.englishName]
            .filter(Boolean)
            .join(' '),
          aliases: [broker.name, broker.englishName?.trim()].filter(
            (name): name is string => Boolean(name),
          ),
        })),
      );
      if (!response.data.length || options.length >= response.meta.total)
        return options;
    }
  }
  const records = [];
  for (let page = 1; ; page++) {
    const response = await masterDataApi.list(
      resource,
      {
        search: '',
        status: 'active',
        sortBy: 'name',
        sortDirection: 'asc',
        page,
        pageSize: 100,
      },
      'reservations',
    );
    records.push(...response.data);
    if (!response.data.length || records.length >= response.meta.total)
      return records.map((record) =>
        reservationEditReferenceOption(resource, record),
      );
  }
}

const roomColumns = {
  selected: 'انتخاب',
  passenger: 'مسافر',
  roomType: 'نوع اتاق',
  room: 'اتاق',
  outboundFlight: 'بلیط رفت',
  returnFlight: 'بلیط برگشت',
  outboundTransfer: 'ترانسفر رفت',
  returnTransfer: 'ترانسفر برگشت',
  hotel: 'هتل',
  age: 'رده بلیط',
  childBand: 'رده کودک هتل',
  gender: 'جنسیت',
  birthDate: 'تولد',
  documentNumber: 'شماره مدرک',
} as const;

type ReservationSelectOption = { value: string; label: string };

function RoomNameInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <span
      className="block min-w-0"
      data-wrapped-value={props.value ? '' : undefined}
    >
      <Input dir="auto" {...props} />
      {props.value ? (
        <span
          aria-hidden="true"
          className="hidden"
          data-field-caption={props.value}
        />
      ) : null}
    </span>
  );
}

function ReservationSelect({
  ariaLabel,
  value,
  options,
  onValueChange,
  disabled = false,
}: {
  disabled?: boolean;
  ariaLabel: string;
  value?: string;
  options: readonly ReservationSelectOption[];
  onValueChange: (value: string) => void;
}) {
  return (
    <Select
      value={value || emptySelectValue}
      onValueChange={(next) =>
        onValueChange(next === emptySelectValue ? '' : next)
      }
    >
      <SelectTrigger
        disabled={disabled}
        aria-label={ariaLabel}
        className={styles.selectTrigger}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ReservationSettingsForm({
  intake,
  refs,
  onSaved,
  onDirty,
  onPreview,
  showDocument = false,
  section = 'ALL',
  partyName,
  sharedHotelBroker,
  commonBroker,
  sharedSource,
}: {
  intake: ReservationFormIntake;
  refs: ReservationFormReferences;
  onSaved: (state: TravelWorkflowStateV1) => void;
  onDirty: () => void;
  onPreview?: (settings: VoucherSettingsV1) => void;
  showDocument?: boolean | undefined;
  section?: ReservationSettingsSection;
  partyName?: string;
  sharedHotelBroker?: boolean | undefined;
  commonBroker?: { id: string; name: string } | undefined;
  sharedSource?: ReservationFormIntake | undefined;
}) {
  const [storedDraft, setDraft] = useState(() => {
    const source = structuredClone(intake);
    delete source.workflow.voucherSettings;
    if (source.workflow.supplierFormSettings)
      source.workflow.voucherSettings = source.workflow.supplierFormSettings;
    const settings = defaultVoucherSettings(source, refs);
    if (!source.workflow.supplierFormSettings)
      settings.hotelTransferRoundTrip = true;
    if (!settings.text.contractPartyName && partyName)
      settings.text.contractPartyName = partyName;
    return settings;
  });
  const draft = {
    ...storedDraft,
    ...(sharedHotelBroker !== undefined ? { sharedHotelBroker } : {}),
    ...(commonBroker
      ? {
          brokerId: commonBroker.id,
          text: { ...storedDraft.text, broker: commonBroker.name },
        }
      : {}),
  };
  const [hotelDraftEdits, setHotelDraftEdits] = useState<
    Record<string, VoucherSettingsV1>
  >({});
  const sharedDrafts =
    sharedHotelBroker && sharedSource
      ? sharedHotelDrafts(sharedSource, refs, draft, hotelDraftEdits)
      : [];
  const previewIntake = sharedDrafts.length
    ? {
        ...intake,
        workflow: {
          ...intake.workflow,
          hotelSupplierForms: {
            ...intake.workflow.hotelSupplierForms,
            ...Object.fromEntries(
              sharedDrafts.map(({ stay, settings }) => [
                stay.key,
                {
                  ...intake.workflow.hotelSupplierForms?.[stay.key],
                  settings,
                  status:
                    intake.workflow.hotelSupplierForms?.[stay.key]?.status ??
                    'NEW',
                },
              ]),
            ),
          },
        },
      }
    : intake;
  const currencyDirectory = useReservationCurrencies(intake.id);
  const [directory, setDirectory] = useState<{
    key: string;
    options: Partial<
      Record<ReservationEditReferenceResource, ReservationEditReferenceOption[]>
    >;
    error: string;
    loading: boolean;
  }>({ key: '', options: {}, error: '', loading: false });
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<
    { version: number; state: TravelWorkflowStateV1; createdAt: string }[]
  >([]);
  const [past, setPast] = useState<TravelWorkflowStateV1>();
  const [previewDirty, setPreviewDirty] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const referenceKeys = referenceKeysBySection[section];
  const referenceResourceKey = [
    ...new Set(
      referenceKeys.map((key) => reservationEditReferenceResource[key]),
    ),
  ].join(',');
  const activeDirectory =
    directory.key === referenceResourceKey
      ? directory
      : {
          key: referenceResourceKey,
          options: {},
          loading: Boolean(referenceResourceKey),
          error: '',
        };
  useEffect(() => {
    const resources = referenceResourceKey
      .split(',')
      .filter(Boolean) as ReservationEditReferenceResource[];
    if (!resources.length) return;
    let live = true;
    void Promise.allSettled(
      resources.map(async (resource) => {
        const options = await loadReservationEditReferences(
          resource,
          intake.id,
        );
        if (live)
          setDirectory((previous) => ({
            key: referenceResourceKey,
            options: {
              ...(previous.key === referenceResourceKey
                ? previous.options
                : {}),
              [resource]: options,
            },
            error: previous.key === referenceResourceKey ? previous.error : '',
            loading: true,
          }));
        return [resource, options] as const;
      }),
    )
      .then((results) => {
        const entries = results.flatMap((result) =>
          result.status === 'fulfilled' ? [result.value] : [],
        );
        if (live)
          setDirectory({
            key: referenceResourceKey,
            options: Object.fromEntries(entries),
            error: results.some((result) => result.status === 'rejected')
              ? 'دریافت بعضی فهرست‌های اطلاعات پایه انجام نشد؛ دوباره فرم را باز کنید.'
              : '',
            loading: false,
          });
      })
      .catch(() => {
        if (live) {
          live = false;
          setDirectory({
            key: referenceResourceKey,
            options: {},
            error: 'دریافت فهرست ایرلاین، هتل یا کارگزار انجام نشد.',
            loading: false,
          });
        }
      });
    return () => {
      live = false;
    };
  }, [referenceResourceKey, intake.id]);
  useEffect(() => {
    let live = true;
    void travelRequest<{ data: typeof history }>(
      `reservations/requests/${intake.id}/workflow/history`,
    )
      .then((r) => {
        if (live) setHistory(r.data);
      })
      .catch(() => {
        if (live) setError('دریافت سابقه انجام نشد.');
      });
    return () => {
      live = false;
    };
  }, [intake.id, intake.workflow.version]);
  const saving = useRef(false);
  async function save(sendToBroker = showDocument, pricesOnly = false) {
    if (
      saving.current ||
      busy ||
      (sendToBroker && past) ||
      intake.workflow.supplierStatus === 'CANCELLED'
    )
      return;
    try {
      if (reservationHasTransfer(intake.snapshot) && draft.hotelTransferCounts)
        assertReservationTransferCounts(
          draft.hotelTransferCounts,
          reservationTransferPassengerLimit(intake.snapshot),
        );
    } catch (error) {
      setError(error instanceof Error ? error.message : 'عملیات نامعتبر');
      return;
    }
    if (!pricesOnly && (activeDirectory.loading || activeDirectory.error)) {
      setError(
        activeDirectory.error ||
          'تا دریافت کامل فهرست‌های اطلاعات پایه صبر کنید.',
      );
      return;
    }
    const invalidReferenceKey = pricesOnly
      ? undefined
      : referenceKeys.find((key) => {
          const value = draft.text[key]?.trim();
          if (!value) return false;
          const resource = reservationEditReferenceResource[key];
          return !findReservationEditReference(
            value,
            activeDirectory.options[resource] ?? [],
          );
        });
    if (invalidReferenceKey) {
      setError(
        `${voucherTextLabels[invalidReferenceKey]} را از فهرست اطلاعات پایه انتخاب کنید.`,
      );
      return;
    }
    const childWithoutHotelBand = draft.passengers.some(
      (passenger) =>
        passenger.selected &&
        passenger.age === 'CHD' &&
        !passenger.hotelChildAgeBand,
    );
    if (!pricesOnly && childWithoutHotelBand) {
      setError(
        'برای همهٔ مسافران کودک، ردهٔ هتل ۲ تا ۶ یا ۶ تا ۱۲ سال را انتخاب کنید.',
      );
      return;
    }
    if (sendToBroker && !pricesOnly && !draft.brokerId) {
      setError('پیش از صدور فرم رزرواسیون، کارگزار را انتخاب و ذخیره کنید.');
      return;
    }
    saving.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    let savedWorkflow: TravelWorkflowStateV1 | undefined;
    try {
      const quotationDrafts = sharedDrafts.length
        ? sharedDrafts
        : [{ intake, settings: draft }];
      const quotations = quotationDrafts.map(({ intake: scope, settings }) => ({
        scope,
        settings: {
          ...(pricesOnly
            ? supplierPriceDraft(
                defaultSupplierFormSettings(scope, refs),
                settings,
              )
            : settings),
          supplierFormPrices: normalizeSupplierDraftPrices(
            settings,
            currencyDirectory.currencies,
          ),
        },
      }));
      for (const { settings } of quotations) {
        const quote = settings.hotelRoomPrices;
        if (!quote) continue;
        if (
          !currencyDirectory.currencies.some(
            (c) => c.code === quote.currencyCode,
          )
        )
          throw Error('ارز خرید هتل را انتخاب کنید.');
        hotelRoomQuotationTotal(
          quote.rooms,
          1,
          (settings.rooms ?? []).map((room) => room.ordinal),
        );
      }
      let currentVersion = intake.workflow.version;
      if ((showDocument || sendToBroker) && !intake.workflow.branding) {
        const branded = await travelRequest<{ data: TravelWorkflowStateV1 }>(
          `reservations/requests/${intake.id}/workflow`,
          {
            action: 'BRANDING',
            expectedVersion: currentVersion,
            note: 'انتخاب سربرگ خروجی',
            branding: { kind: 'OWN' },
          },
        );
        currentVersion = branded.data.version;
        savedWorkflow = branded.data;
      }
      const r = await saveHotelQuotationSequence(
        quotations,
        currentVersion,
        async (quotation, version) => {
          return travelRequest<{ data: TravelWorkflowStateV1 }>(
            `reservations/requests/${intake.id}/workflow`,
            {
              action: 'SUPPLIER_FORM_SETTINGS',
              ...(quotation.scope.hotelStayKey
                ? { hotelStayKey: quotation.scope.hotelStayKey }
                : {}),
              applyToContractAndVoucher: false,
              expectedVersion: version,
              note: sectionLabels[section] + ' فقط در فرم رزواسیون',
              voucherSettings: {
                ...quotation.settings,
                ...(sharedHotelBroker !== undefined
                  ? { sharedHotelBroker }
                  : {}),
                hotelTransferReturn: quotation.settings.hotelTransferSplit
                  ? quotation.settings.hotelTransferReturn
                  : undefined,
                supplierFormPrices: quotation.settings.supplierFormPrices,
                text: {
                  ...quotation.settings.text,
                  arrivalAirline:
                    findReservationEditReference(
                      quotation.settings.text.arrivalAirline ?? '',
                      activeDirectory.options.airlines ?? [],
                    )?.label ?? quotation.settings.text.arrivalAirline,
                  departureAirline:
                    findReservationEditReference(
                      quotation.settings.text.departureAirline ?? '',
                      activeDirectory.options.airlines ?? [],
                    )?.label ?? quotation.settings.text.departureAirline,
                  broker:
                    findReservationEditReference(
                      quotation.settings.text.broker ?? '',
                      activeDirectory.options.brokers ?? [],
                    )?.label ??
                    quotation.settings.text.broker ??
                    '',
                },
              },
            },
          );
        },
        (state) => {
          savedWorkflow = state;
        },
      );
      const result = sendToBroker
        ? await sendSavedReservationForm(
            intake.id,
            r.data,
            intake.hotelStayKey,
            reservationHasTransfer(intake.snapshot),
          )
        : r;
      onSaved(result.data);
      setPreviewDirty(false);
      setMessage(
        sendToBroker
          ? 'درخواست ارسال ایمیل فایل PDF ثبت شد؛ نتیجه در اعلان‌ها نمایش داده می‌شود.'
          : 'نسخهٔ جدید با موفقیت ثبت شد.',
      );
      window.dispatchEvent(new Event('reservation-workflow-changed'));
    } catch (e) {
      if (savedWorkflow) onSaved(savedWorkflow);
      setError(e instanceof Error ? e.message : 'ذخیره انجام نشد.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const update = (next: typeof draft) => {
    setPreviewDirty(true);
    setDraft(next);
    onPreview?.(next);
    onDirty();
  };
  const selected = draft.passengers.filter((p) => p.selected);
  const aggregateForm = isAggregateReservationForm(intake);
  const primaryTextKeys = ['checkIn', 'checkOut', 'roomType'] as const;
  const textKeysBySection: Record<
    ReservationSettingsSection,
    readonly VoucherTextFieldKey[]
  > = {
    ALL: voucherTextKeys.filter(
      (key) =>
        !primaryTextKeys.includes(key as (typeof primaryTextKeys)[number]),
    ),
    PARTY: ['contractPartyName'],
    FLIGHT: [
      'arrivalAirline',
      'arrivalFlight',
      'arrivalDate',
      'arrivalTime',
      'departureAirline',
      'departureFlight',
      'departureDate',
      'departureTime',
    ],
    HOTEL: [
      'country',
      'city',
      'hotel',
      'stars',
      'meal',
      'website',
      'stayNotes',
    ],
    OTHER: [
      'broker',
      'leaderLanguage',
      'leaderName',
      'leaderPhone',
      'transferBoard',
      'transferPhone',
      'transferKind',
      'excursionDescription',
      'extraServices',
      'remarks',
    ],
    PASSENGERS: [],
  };
  const sectionTextKeys = textKeysBySection[section];
  const textField = (key: VoucherTextFieldKey) => {
    const referenceKey = Object.hasOwn(reservationEditReferenceResource, key)
      ? (key as ReservationEditReferenceKey)
      : undefined;
    if (referenceKey) {
      const resource = reservationEditReferenceResource[referenceKey];
      const options = activeDirectory.options[resource] ?? [];
      const selectedOption = findReservationEditReference(
        draft.text[referenceKey] ?? '',
        options,
      );
      return (
        <div key={key}>
          <span>{voucherTextLabels[key]}</span>
          <SearchCombobox
            value={selectedOption?.id ?? ''}
            options={options.map((option) => ({
              value: option.id,
              label: option.label,
              searchText: option.searchText,
            }))}
            selectedLabel={draft.text[referenceKey] || undefined}
            disabled={referenceKey === 'broker' && Boolean(commonBroker)}
            label={voucherTextLabels[key]}
            placeholder={`انتخاب ${voucherTextLabels[key]}`}
            loading={
              activeDirectory.loading && !activeDirectory.options[resource]
            }
            error={
              !activeDirectory.options[resource]
                ? activeDirectory.error || undefined
                : undefined
            }
            onValueChange={(id) => {
              const option = options.find((item) => item.id === id);
              if (option) {
                const next = {
                  ...draft,
                  text: { ...draft.text, [referenceKey]: option.label },
                  ...(referenceKey === 'broker' ? { brokerId: option.id } : {}),
                };
                if (referenceKey === 'broker' && draft.brokerId !== option.id) {
                  delete next.leaderId;
                  next.text.leaderName = '';
                  next.text.leaderPhone = '';
                }
                update(next);
              }
            }}
          />
        </div>
      );
    }
    return (
      <label key={key}>
        {voucherTextLabels[key]}
        {['checkIn', 'checkOut', 'arrivalDate', 'departureDate'].includes(
          key,
        ) ? (
          <DatePicker
            defaultCalendarSystem="gregorian"
            gregorianEnglish
            value={draft.text[key] ?? ''}
            onChange={(value) =>
              update({ ...draft, text: { ...draft.text, [key]: value } })
            }
          />
        ) : (
          <Input
            value={draft.text[key] ?? ''}
            maxLength={
              [
                'stayNotes',
                'remarks',
                'excursionDescription',
                'extraServices',
              ].includes(key)
                ? 500
                : 200
            }
            placeholder={key === 'website' ? 'https://' : undefined}
            type={
              ['arrivalTime', 'departureTime'].includes(key) ? 'time' : 'text'
            }
            onChange={(event) =>
              update({
                ...draft,
                text: { ...draft.text, [key]: event.target.value },
              })
            }
          />
        )}
      </label>
    );
  };
  const documentDirty =
    previewDirty ||
    (sharedHotelBroker !== undefined &&
      sharedHotelBroker !==
        (intake.workflow.supplierFormSettings?.sharedHotelBroker === true));
  const saveButton = (
    <Button
      type="button"
      onClick={() => void save()}
      disabled={
        busy ||
        (showDocument && Boolean(past)) ||
        activeDirectory.loading ||
        (!selected.length && !aggregateForm) ||
        (showDocument &&
          reservationHasTransfer(intake.snapshot) &&
          !draft.brokerId)
      }
    >
      {busy
        ? 'در حال ذخیره…'
        : showDocument
          ? 'ارسال به کارگزار'
          : 'ثبت نسخهٔ جدید فرم رزرواسیون'}
    </Button>
  );
  return (
    <section className={styles.form}>
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}

      {(section === 'ALL' || section === 'HOTEL') && (
        <div className={`${styles.sectionCard} ${styles.amountCard}`}>
          <h4>جدول قیمت فرم رزرواسیون</h4>
          {currencyDirectory.error && (
            <p role="alert">{currencyDirectory.error}</p>
          )}
          {(sharedDrafts.length
            ? sharedDrafts
            : [{ intake, settings: draft, stay: undefined }]
          ).map((quotation, index) => {
            const legacyQuotation =
              !quotation.settings.hotelRoomPrices &&
              Boolean(
                quotation.settings.supplierFormPrices?.pp ||
                quotation.settings.supplierFormPrices?.ratio,
              );
            const changeQuotation = (next: VoucherSettingsV1) => {
              if (!index) update(next);
              else {
                setHotelDraftEdits((previous) => ({
                  ...previous,
                  [quotation.intake.hotelStayKey!]: next,
                }));
                setPreviewDirty(true);
                onDirty();
              }
            };
            return (
              <div
                key={quotation.intake.hotelStayKey ?? 'primary'}
                className={styles.quoteBlock}
              >
                {sharedDrafts.length > 1 && (
                  <h5 className="font-bold">
                    {index + 1}.{' '}
                    {quotation.settings.text.hotel ||
                      quotation.intake.snapshot.hotelSelection
                        ?.hotelNameSnapshot}
                  </h5>
                )}
                {sharedDrafts.length > 1 &&
                  quotation.settings.rooms?.map((room) => (
                    <p
                      key={room.ordinal}
                      className="text-xs text-muted-foreground"
                    >
                      {room.ordinal}. {room.roomTypeNameSnapshot} ·{' '}
                      {room.adults} بزرگسال · {room.childAges.length} کودک
                    </p>
                  ))}
                {index > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(['checkIn', 'checkOut'] as const).map((field) => (
                      <label key={field}>
                        {field === 'checkIn' ? 'ورود هتل' : 'خروج هتل'}
                        <DatePicker
                          defaultCalendarSystem="gregorian"
                          gregorianEnglish
                          value={quotation.settings.text[field]}
                          onChange={(value) =>
                            changeQuotation({
                              ...quotation.settings,
                              text: {
                                ...quotation.settings.text,
                                [field]: value,
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                )}
                {!!quotation.settings.rooms?.length && !legacyQuotation && (
                  <HotelRoomQuotationEditor
                    key={
                      quotation.settings.hotelRoomPrices === null
                        ? 'cleared'
                        : 'quote'
                    }
                    transferLimit={reservationTransferPassengerLimit(
                      quotation.intake.snapshot,
                    )}
                    requestId={quotation.intake.id}
                    hasTransfer={reservationHasTransfer(
                      quotation.intake.snapshot,
                    )}
                    canSplitTransfers={
                      (quotation.intake.hotelStayOrdinal ?? 1) > 1 ||
                      quotation.intake.snapshot.serviceSelections.filter(
                        (service) => service.kind === 'TRANSFER',
                      ).length !== 1
                    }
                    draft={quotation.settings}
                    update={changeQuotation}
                    currencies={currencyDirectory.currencies}
                    busy={busy || currencyDirectory.loading}
                    nights={
                      quotation.intake.snapshot.hotelSelection
                        ? Math.round(
                            (Date.parse(
                              quotation.settings.text.checkOut ||
                                quotation.intake.snapshot.hotelSelection
                                  .checkOutDate,
                            ) -
                              Date.parse(
                                quotation.settings.text.checkIn ||
                                  quotation.intake.snapshot.hotelSelection
                                    .checkInDate,
                              )) /
                              86400000,
                          )
                        : 0
                    }
                  />
                )}
                <table
                  className={
                    quotation.settings.rooms?.length && !legacyQuotation
                      ? 'hidden'
                      : 'w-full text-sm'
                  }
                >
                  <thead>
                    <tr>
                      {supplierPriceColumns.map((column) => (
                        <th key={column.key}>{column.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      {supplierPriceColumns.map((column) => {
                        const price = quotation.settings.supplierFormPrices?.[
                          column.key
                        ] ?? {
                          amount: '',
                          currencyCode: '',
                        };
                        const change = (next: typeof price) =>
                          changeQuotation({
                            ...quotation.settings,
                            supplierFormPrices: {
                              ...quotation.settings.supplierFormPrices,
                              [column.key]: next,
                            },
                          });
                        return (
                          <td key={column.key} className="p-2 align-top">
                            <div className="grid gap-2">
                              <MoneyInput
                                aria-label={`مبلغ ${column.label}`}
                                value={price.amount}
                                disabled={busy}
                                onValueChange={(amount) =>
                                  change({ ...price, amount })
                                }
                              />
                              {column.key !== 'ratio' && (
                                <ReservationCurrencySelect
                                  label={`ارز ${column.label}`}
                                  value={price.currencyCode ?? ''}
                                  currencies={currencyDirectory.currencies}
                                  disabled={busy || currencyDirectory.loading}
                                  onChange={(currencyCode) =>
                                    change({ ...price, currencyCode })
                                  }
                                />
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })}
          <Button
            type="button"
            loading={busy}
            disabled={
              busy ||
              currencyDirectory.loading ||
              intake.workflow.supplierStatus === 'CANCELLED' ||
              (!selected.length && !aggregateForm)
            }
            onClick={() => void save(false, true)}
          >
            ذخیره
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              const cleared = { ...draft, supplierFormPrices: {} };
              cleared.hotelRoomPrices = null;
              if (sharedDrafts.length)
                setHotelDraftEdits(
                  Object.fromEntries(
                    sharedDrafts.slice(1).map(({ stay, settings }) => [
                      stay.key,
                      {
                        ...settings,
                        supplierFormPrices: {},
                        hotelRoomPrices: null,
                      },
                    ]),
                  ),
                );
              update(cleared);
            }}
          >
            پاک‌کردن مبلغ فرم
          </Button>
          {section === 'ALL' && (
            <fieldset
              disabled={busy || intake.workflow.supplierStatus === 'CANCELLED'}
            >
              {textField('broker')}
            </fieldset>
          )}
        </div>
      )}

      <p
        className={`${styles.hotelSummary} ${
          section === 'ALL' || section === 'HOTEL' ? '' : 'hidden'
        }`}
      >
        تعداد اتاق:{' '}
        {draft.rooms?.length ??
          draft.numbers.singleRooms +
            draft.numbers.doubleRooms +
            draft.numbers.customRooms}{' '}
        · تعداد شب:{' '}
        {draft.text.checkIn && draft.text.checkOut
          ? Math.max(
              0,
              Math.round(
                (Date.parse(draft.text.checkOut) -
                  Date.parse(draft.text.checkIn)) /
                  86400000,
              ),
            )
          : '—'}
      </p>
      <fieldset
        disabled={busy || intake.workflow.supplierStatus === 'CANCELLED'}
        className="grid gap-4"
      >
        {section === 'OTHER' && textField('broker')}
        {showDocument &&
          (draft.brokerId || !reservationHasTransfer(intake.snapshot)) && (
            <div className="grid gap-3">
              {
                <label className="grid gap-2">
                  یادداشت فرم رزرواسیون (NOTICE)
                  <Textarea
                    value={draft.text.remarks || ''}
                    maxLength={500}
                    onChange={(event) =>
                      update({
                        ...draft,
                        text: { ...draft.text, remarks: event.target.value },
                      })
                    }
                  />
                </label>
              }
              {saveButton}
              {past && (
                <Button variant="outline" onClick={() => setPast(undefined)}>
                  بازگشت به نسخهٔ فعلی
                </Button>
              )}
              <SupplierScopedDocuments
                key={past?.version ?? intake.workflow.version}
                intake={
                  past
                    ? { ...intake, workflow: past }
                    : documentDirty
                      ? previewIntake
                      : intake
                }
                historical={Boolean(past)}
                {...(!past
                  ? {
                      previewSettings: draft,
                      dirty: documentDirty,
                    }
                  : {})}
              />
            </div>
          )}
        <div
          className={
            section === 'ALL' || section === 'HOTEL' ? 'grid gap-4' : 'hidden'
          }
        >
          <div className={styles.sectionCard}>
            <h4>تاریخ هتل و نوع اتاق</h4>
            <div className="grid gap-3 sm:grid-cols-3">
              {primaryTextKeys
                .filter((key) => key !== 'roomType' || !draft.rooms?.length)
                .map(textField)}
            </div>
          </div>
          <div className={styles.sectionCard}>
            <h4>اتاق‌ها و ترکیب مسافران</h4>
            {(draft.rooms ?? []).map((room, index) => (
              <div key={room.ordinal} className="grid gap-2 sm:grid-cols-3">
                <label>
                  نوع اتاق {room.ordinal}
                  <RoomNameInput
                    value={room.roomTypeNameSnapshot}
                    onChange={(e) =>
                      update({
                        ...draft,
                        rooms: draft.rooms!.map((r, i) =>
                          i === index
                            ? { ...r, roomTypeNameSnapshot: e.target.value }
                            : r,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  بزرگسال
                  <Input
                    type="number"
                    min={1}
                    max={20}
                    value={room.adults}
                    onChange={(e) =>
                      update({
                        ...draft,
                        rooms: draft.rooms!.map((r, i) =>
                          i === index
                            ? { ...r, adults: Number(e.target.value) }
                            : r,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  تعداد کودک
                  <Input
                    type="number"
                    min={0}
                    max={20}
                    value={room.childAges.length}
                    onChange={(e) =>
                      update({
                        ...draft,
                        rooms: draft.rooms!.map((r, i) =>
                          i === index
                            ? {
                                ...r,
                                childAges: Array.from(
                                  {
                                    length: Math.max(
                                      0,
                                      Math.min(20, Number(e.target.value)),
                                    ),
                                  },
                                  (_, n) => r.childAges[n] ?? 2,
                                ),
                              }
                            : r,
                        ),
                      })
                    }
                  />
                </label>
                {room.childAges.map((age, child) => (
                  <label key={child}>
                    سن کودک {child + 1}
                    <Input
                      type="number"
                      min={0}
                      max={14}
                      value={age}
                      onChange={(e) =>
                        update({
                          ...draft,
                          rooms: draft.rooms!.map((r, i) =>
                            i === index
                              ? {
                                  ...r,
                                  childAges: r.childAges.map((v, n) =>
                                    n === child ? Number(e.target.value) : v,
                                  ),
                                }
                              : r,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
                <Button
                  variant="outline"
                  onClick={() =>
                    update({
                      ...draft,
                      passengers: draft.passengers.map((person) => ({
                        ...person,
                        roomOrdinal:
                          person.roomOrdinal === index + 1
                            ? undefined
                            : person.roomOrdinal &&
                                person.roomOrdinal > index + 1
                              ? person.roomOrdinal - 1
                              : person.roomOrdinal,
                      })),
                      rooms: draft
                        .rooms!.filter((_, i) => i !== index)
                        .map((r, i) => ({ ...r, ordinal: i + 1 })),
                    })
                  }
                >
                  حذف اتاق
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              disabled={(draft.rooms?.length ?? 0) >= 50}
              onClick={() =>
                update({
                  ...draft,
                  rooms: [
                    ...(draft.rooms ?? []),
                    {
                      ordinal: (draft.rooms?.length ?? 0) + 1,
                      roomTypeNameSnapshot: draft.text.roomType || 'Standard',
                      adults: 1,
                      childAges: [],
                    },
                  ],
                })
              }
            >
              افزودن اتاق
            </Button>
          </div>
        </div>
        <div
          className={
            section === 'ALL' || section === 'PASSENGERS'
              ? 'grid gap-4'
              : 'hidden'
          }
        >
          <p className={styles.passengerSummary}>
            مسافران انتخاب‌شده: {selected.length} · بلیط ADL{' '}
            {selected.filter((p) => p.age === 'ADL').length} · CHD{' '}
            {selected.filter((p) => p.age === 'CHD').length} · INF{' '}
            {selected.filter((p) => p.age === 'INF').length}
          </p>
          <p className={styles.passengerHint}>
            ردهٔ بلیط از نوع ADL / CHD / INF جداست. برای هر CHD، ردهٔ هتل را ۲
            تا ۶ یا ۶ تا ۱۲ سال تعیین کنید؛ پروندهٔ اصلی و بلیط تغییر نمی‌کنند.
          </p>
          <div className={`${styles.tableWrap} ${records.records}`}>
            <table className={styles.passengerTable}>
              <thead>
                <tr>
                  {Object.values(roomColumns).map((title) => (
                    <th key={title} scope="col">
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {aggregateForm && (
                  <tr>
                    <td colSpan={14}>
                      طرف قرارداد:{' '}
                      {draft.text.contractPartyName ||
                        intake.contractPartyName ||
                        '—'}
                      <p>
                        اطلاعات اسمی مسافران در این قرارداد قدیمی ثبت نشده است.
                      </p>
                    </td>
                  </tr>
                )}
                {draft.passengers.map((p, i) => (
                  <tr key={p.id}>
                    <td>
                      <label className={records.check}>
                        <input
                          aria-label={`انتخاب مسافر ${i + 1}`}
                          type="checkbox"
                          checked={p.selected}
                          onChange={(e) =>
                            update({
                              ...draft,
                              passengers: draft.passengers.map((v, j) =>
                                j === i
                                  ? { ...v, selected: e.target.checked }
                                  : v,
                              ),
                            })
                          }
                        />
                        <span>{roomColumns.selected}</span>
                      </label>
                    </td>
                    <td data-column-label={roomColumns.passenger}>
                      {intake.snapshot.passengerAssignments?.find(
                        (a) => a.customerId === p.id,
                      )?.displayNameSnapshot ?? 'نام دریافت نشده'}
                    </td>
                    <td
                      data-column-label={roomColumns.roomType}
                      className={records.field}
                    >
                      <RoomNameInput
                        aria-label={`نوع اتاق مسافر ${i + 1}`}
                        value={p.roomType}
                        maxLength={100}
                        onChange={(e) =>
                          update({
                            ...draft,
                            passengers: draft.passengers.map((v, j) =>
                              j === i ? { ...v, roomType: e.target.value } : v,
                            ),
                          })
                        }
                      />
                    </td>
                    <td
                      data-column-label={roomColumns.room}
                      className={records.field}
                    >
                      <ReservationSelect
                        ariaLabel={`اتاق مسافر ${i + 1}`}
                        value={p.roomOrdinal?.toString() ?? ''}
                        options={[
                          { value: emptySelectValue, label: 'انتخاب اتاق' },
                          ...(draft.rooms ?? []).map((room) => ({
                            value: String(room.ordinal),
                            label: `${room.ordinal} - ${room.roomTypeNameSnapshot}`,
                          })),
                        ]}
                        onValueChange={(value) =>
                          update({
                            ...draft,
                            passengers: draft.passengers.map((person, index) =>
                              index === i
                                ? {
                                    ...person,
                                    roomOrdinal: value
                                      ? Number(value)
                                      : undefined,
                                  }
                                : person,
                            ),
                          })
                        }
                      />
                    </td>
                    {(
                      [
                        'outboundFlight',
                        'returnFlight',
                        'outboundTransfer',
                        'returnTransfer',
                        'hotel',
                      ] as const
                    ).map((key) => (
                      <td key={key}>
                        <label className={records.check}>
                          <input
                            type="checkbox"
                            aria-label={`${roomColumns[key]} ${i + 1}`}
                            checked={p.services?.[key] ?? false}
                            onChange={(event) =>
                              update({
                                ...draft,
                                passengers: draft.passengers.map(
                                  (person, index) =>
                                    index === i
                                      ? {
                                          ...person,
                                          services: {
                                            outboundFlight: false,
                                            returnFlight: false,
                                            outboundTransfer: false,
                                            returnTransfer: false,
                                            hotel: false,
                                            ...person.services,
                                            [key]: event.target.checked,
                                          },
                                        }
                                      : person,
                                ),
                              })
                            }
                          />
                          <span>{roomColumns[key]}</span>
                        </label>
                      </td>
                    ))}
                    <td
                      data-column-label={roomColumns.age}
                      className={records.field}
                    >
                      <ReservationSelect
                        ariaLabel={`رده سنی مسافر ${i + 1}`}
                        value={p.age}
                        options={[
                          { value: 'ADL', label: 'بزرگسال (ADL)' },
                          { value: 'CHD', label: 'کودک (CHD)' },
                          { value: 'INF', label: 'نوزاد (INF)' },
                        ]}
                        onValueChange={(age) =>
                          update({
                            ...draft,
                            passengers: draft.passengers.map((v, j) =>
                              j === i
                                ? {
                                    ...v,
                                    age: age as 'ADL' | 'CHD' | 'INF',
                                    hotelChildAgeBand: '',
                                  }
                                : v,
                            ),
                          })
                        }
                      />
                    </td>
                    <td
                      data-column-label={roomColumns.childBand}
                      className={records.field}
                    >
                      {p.age === 'CHD' ? (
                        <ReservationSelect
                          ariaLabel={`رده کودک هتل مسافر ${i + 1}`}

                          value={p.hotelChildAgeBand ?? ''}
                          options={[
                            {
                              value: emptySelectValue,
                              label: 'انتخاب ردهٔ هتل',
                            },
                            {
                              value: 'CHD_2_TO_6',
                              label: 'کودک ۲ تا ۶ سال',
                            },
                            {
                              value: 'CHD_6_TO_12',
                              label: 'کودک ۶ تا ۱۲ سال',
                            },
                          ]}
                          onValueChange={(hotelChildAgeBand) =>
                            update({
                              ...draft,
                              passengers: draft.passengers.map((v, j) =>
                                j === i
                                  ? {
                                      ...v,
                                      hotelChildAgeBand: hotelChildAgeBand as
                                        'CHD_2_TO_6' | 'CHD_6_TO_12' | '',
                                    }
                                  : v,
                              ),
                            })
                          }
                        />
                      ) : (
                        <span>—</span>
                      )}
                    </td>
                    <td
                      data-column-label={roomColumns.gender}
                      className={records.field}
                    >
                      <ReservationSelect
                        ariaLabel={`جنسیت مسافر ${i + 1}`}
                        value={p.sex || emptySelectValue}
                        options={[
                          { value: emptySelectValue, label: '—' },
                          { value: 'MALE', label: 'Male' },
                          { value: 'FEMALE', label: 'Female' },
                        ]}
                        onValueChange={(sex) =>
                          update({
                            ...draft,
                            passengers: draft.passengers.map((v, j) =>
                              j === i
                                ? {
                                    ...v,
                                    sex:
                                      sex === emptySelectValue
                                        ? ''
                                        : (sex as 'MALE' | 'FEMALE'),
                                  }
                                : v,
                            ),
                          })
                        }
                      />
                    </td>
                    <td data-column-label={roomColumns.birthDate}>
                      {p.birthDate || '—'}
                    </td>
                    <td data-column-label={roomColumns.documentNumber}>
                      {p.documentNumber || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <details
          open={section !== 'ALL'}
          className={
            sectionTextKeys.length
              ? 'rounded-xl border border-border p-3'
              : 'hidden'
          }
        >
          <summary className="cursor-pointer font-bold">
            {sectionLabels[section]}
          </summary>
          <div
            className={
              section === 'ALL' || section === 'OTHER'
                ? 'mt-3 flex flex-wrap gap-4'
                : 'hidden'
            }
          >
            {voucherFlagKeys
              .filter((key) => key !== 'withLetterhead')
              .map((key) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={draft.flags[key]}
                    onChange={(event) =>
                      update({
                        ...draft,
                        flags: {
                          ...draft.flags,
                          [key]: event.target.checked,
                        },
                      })
                    }
                  />{' '}
                  {voucherFlagLabels[key]}
                </label>
              ))}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {sectionTextKeys
              .filter((key) => key !== 'broker' && key !== 'remarks')
              .map(textField)}
          </div>
        </details>
        <p className={styles.operationalNotice}>
          این اصلاح فقط در فرم رزواسیون ثبت می‌شود و قرارداد فروش را تغییر
          نمی‌دهد.
        </p>
        {!showDocument && saveButton}
      </fieldset>
      <details
        className={section === 'ALL' ? '' : 'hidden'}
        onToggle={(event) => setShowFiles(event.currentTarget.open)}
      >
        <summary>پیوست فرم رزواسیون و واچر</summary>
        {showFiles && <ReservationFiles id={intake.id} />}
      </details>
      <details className={section === 'ALL' ? '' : 'hidden'}>
        <summary>سابقهٔ فرم رزواسیون (۱۰۰ نسخهٔ اخیر)</summary>
        <div className="grid gap-2">
          {history
            .filter((item) =>
              intake.hotelStayKey
                ? item.state.hotelSupplierForms?.[intake.hotelStayKey]
                    ?.settings ||
                  (intake.hotelStayKey ===
                    intake.snapshot.hotelSelection?.serviceClientKey &&
                    item.state.supplierFormSettings)
                : item.state.supplierFormSettings,
            )
            .map((h) => (
              <div
                key={h.version}
                className="flex justify-between gap-3 border-b border-border p-2"
              >
                <span>
                  نسخه {h.version} ·{' '}
                  {new Date(h.createdAt).toLocaleString('fa-IR')} ·{' '}
                  {h.state.note ||
                    (h.state.supplierStatus === 'REQUESTED'
                      ? 'ارسال به کارگزار'
                      : 'فرم رزواسیون')}
                </span>
                {h.state.branding && (
                  <Button variant="outline" onClick={() => setPast(h.state)}>
                    مشاهده / چاپ
                  </Button>
                )}
              </div>
            ))}
        </div>
      </details>
      {past && section === 'ALL' && !showDocument && (
        <div>
          <Button variant="outline" onClick={() => setPast(undefined)}>
            بستن نسخهٔ قبلی
          </Button>
          <SupplierScopedDocuments
            intake={
              intake.hotelStayKey
                ? hotelFormScope(
                    { ...intake, workflow: past },
                    intake.hotelStayKey,
                  )
                : { ...intake, workflow: past }
            }
            historical
          />
        </div>
      )}
    </section>
  );
}

export function ReservationSettings(props: {
  intake: ReservationFormIntake;
  onSaved: (state: TravelWorkflowStateV1) => void;
  onDirty: () => void;
  onPreview?: (settings: VoucherSettingsV1) => void;
  showDocument?: boolean | undefined;
  section?: ReservationSettingsSection;
  partyName?: string;
}) {
  const stays = reservationHotelStays(props.intake.snapshot);
  const [selectedKey, setSelectedKey] = useState(stays[0]?.key ?? '');
  const primarySaved =
    props.intake.workflow.hotelSupplierForms?.[stays[0]?.key ?? '']?.settings ??
    props.intake.workflow.supplierFormSettings;
  const [shared, setShared] = useState(
    primarySaved?.sharedHotelBroker === true,
  );
  const [commonBroker, setCommonBroker] = useState({
    id: primarySaved?.brokerId ?? '',
    name: primarySaved?.text.broker ?? '',
  });

  const key = stays.some((stay) => stay.key === selectedKey)
    ? selectedKey
    : stays[0]?.key;

  return (
    <div className="grid gap-4">
      {stays.length > 1 && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={shared}
            onChange={(event) => {
              setShared(event.target.checked);
              props.onDirty();
            }}
          />
          کارگزار مشترک برای همه هتل‌ها
        </label>
      )}
      {shared && (
        <p>
          اطلاعات و قیمت همه هتل‌ها را در همین فرم تکمیل کنید و یک خروجی مشترک
          بگیرید.
        </p>
      )}
      {stays.length > 1 && !shared && (
        <nav className="flex flex-wrap gap-2">
          {stays.map((stay) => (
            <Button
              key={stay.key}
              variant={stay.key === key ? 'primary' : 'outline'}
              onClick={() => setSelectedKey(stay.key)}
            >
              اقامت {stay.ordinal} · {stay.hotel.hotelNameSnapshot}
            </Button>
          ))}
        </nav>
      )}
      {stays.length ? (
        stays
          .filter((stay) => !shared || stay.ordinal === 1)
          .map((stay) => (
            <div key={stay.key} hidden={!shared && stay.key !== key}>
              <HotelReservationSettings
                {...props}
                intake={hotelFormScope(props.intake, stay.key)}
                sharedSource={props.intake}
                sharedHotelBroker={stay.ordinal === 1 ? shared : undefined}
                commonBroker={
                  shared && stay.ordinal !== 1 && commonBroker.id
                    ? commonBroker
                    : undefined
                }
                showDocument={
                  shared && stay.ordinal !== 1 ? false : props.showDocument
                }
                onPreview={(settings) => {
                  if (stay.ordinal === 1) {
                    setCommonBroker({
                      id: settings.brokerId ?? '',
                      name: settings.text.broker,
                    });
                    props.onPreview?.({
                      ...settings,
                      sharedHotelBroker: shared,
                    });
                  }
                }}
              />
            </div>
          ))
      ) : (
        <HotelReservationSettings {...props} />
      )}
    </div>
  );
}
function HotelReservationSettings(
  props: Parameters<typeof ReservationSettings>[0] & {
    sharedHotelBroker?: boolean | undefined;
    sharedSource?: ReservationFormIntake | undefined;
    commonBroker?: { id: string; name: string } | undefined;
  },
) {
  const refs = useReservationFormReferences(
    props.sharedHotelBroker
      ? (props.sharedSource ?? props.intake)
      : props.intake,
    true,
  );
  return refs.ready ? (
    <ReservationSettingsForm {...props} refs={refs.references} />
  ) : (
    <p>در حال دریافت تنظیمات…</p>
  );
}

export async function sendSavedReservationForm(
  id: string,
  state: TravelWorkflowStateV1,
  hotelStayKey?: string,
  requiresBroker = true,
) {
  void requiresBroker; // Email always requires an explicit recipient, including hotel-only forms.
  if (
    !(
      hotelStayKey
        ? state.hotelSupplierForms?.[hotelStayKey]?.settings
        : state.supplierFormSettings
    )?.brokerId
  )
    throw new Error(
      'پیش از صدور فرم رزرواسیون، کارگزار را انتخاب و ذخیره کنید.',
    );
  const response = await fetch(
    `/reservations/requests/${encodeURIComponent(id)}/pdf`,
    {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: state.version,
        ...(hotelStayKey ? { hotelStayKey } : {}),
      }),
    },
  );
  const result = await response.json().catch(() => null);
  if (
    !response.ok ||
    response.redirected ||
    result?.data?.version !== state.version + 1
  )
    throw new Error(
      result?.error?.message ??
        result?.message ??
        'عملیات انجام نشد؛ مجوز و اتصال را بررسی کنید.',
    );
  return result as { data: TravelWorkflowStateV1 };
}
