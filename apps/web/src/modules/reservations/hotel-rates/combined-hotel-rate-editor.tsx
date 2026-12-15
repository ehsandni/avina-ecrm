'use client';

import { useEffect, useEffectEvent, useState } from 'react';
import {
  combinedRateEndDate,
  type CombinedRateItineraryInputV1,
  hotelStayPriceKinds,
  maxCombinedRateStays,
  validCombinedPersonPrices,
  validHotelRateWindow,
  type CombinedHotelRatePackV1,
  type LoginResponse,
} from '@nora/contracts';
import { CircleCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { StayTiming, ValidityEnd } from './stay-timing';
import { Input } from '@/components/ui/form-controls';
import { MoneyInput } from '@/components/ui/money-input';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { SearchCombobox } from '@/components/ui/search-combobox';
import { Card } from '@/components/ui/surfaces';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import { browserRandomUuid } from '@/lib/browser-random-uuid';
import { useUiTranslation } from '@/i18n/locale-context';
import { listActiveCurrencyReferences } from '@/modules/ticket-catalog/api/references';
import { rateRequest } from './controls';
import {
  loadPackDestinations,
  type DestinationChoice,
} from './pack-destinations';
import {
  CombinedRateDestination,
  useCombinedRateHotels,
} from './combined-rate-destination';
import {
  CombinedRatePackList,
  CombinedRatePackPicker,
} from './combined-rate-pack-picker';
import { CombinedRoomTypeDialog } from './combined-room-type-dialog';
import { registerRoomTypeForHotel } from './room-type-registration';
// Match the supplier sheet, with the optional extra adult after both child rates.
const priceInputOrder = [
  ...hotelStayPriceKinds.filter((kind) => kind !== 'EXT ADL'),
  'EXT ADL',
] as const;

const blankDestination = { countryId: '', cityId: '', nights: 1 };
type RateInput = CombinedRateItineraryInputV1['rates'][number];
type RateRow = RateInput & { key: string; total: string };
const withKey = (rate: RateInput): RateRow => ({
  ...rate,
  total: rate.total ?? '',
  key: browserRandomUuid(),
});
type Currency = Awaited<
  ReturnType<typeof listActiveCurrencyReferences>
>[number];
type RoomType = { id: string; name: string };

export function CombinedHotelRateEditor({
  onBusyChange,
  existingBranchId,
  existingPackId,
  onCloseExisting,
  onSavedVersion,
  onEditingChange,
}: {
  onBusyChange?: (busy: boolean) => void;
  existingBranchId?: string;
  existingPackId?: string;
  onCloseExisting?: () => void;
  onSavedVersion?: (version: number) => void;
  onEditingChange?: ((editing: boolean) => void) | undefined;
}) {
  const t = useUiTranslation();
  const [session, setSession] = useState<LoginResponse | null>();
  const [selectedBranchId, setBranchId] = useState('');
  const branchId = existingBranchId ?? selectedBranchId;
  const [countries, setCountries] = useState<DestinationChoice[]>([]);
  const [currencies, setCurrencies] = useState<readonly Currency[]>([]);
  const [destinations, setDestinations] = useState([
    blankDestination,
    blankDestination,
  ]);
  const [checkIn, setCheckIn] = useState('');
  const [validUntil, setValidUntil] = useState<string | null>(null);
  const flexible = validUntil !== null;
  const nights = destinations.reduce((sum, item) => sum + item.nights, 0);
  const [additionalStays, setAdditionalStays] = useState<
    NonNullable<CombinedRateItineraryInputV1['additionalStays']>
  >([]);
  const [currencyCode, setCurrencyCode] = useState('');
  const [rows, setRows] = useState<RateRow[]>([]);
  const [saved, setSaved] = useState<{ id: string; version: number }>();
  const [draftId, setDraftId] = useState('');
  const [picker, setPicker] = useState<'copy' | 'open'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [roomTarget, setRoomTarget] = useState<{
    rowKey: string;
    hotelId: string;
    hotelName: string;
    cityId: string;
  }>();
  const [addedRooms, setAddedRooms] = useState<Record<string, RoomType[]>>({});
  const [lastAddedKey, setLastAddedKey] = useState('');
  const routeKey = destinations.map(({ cityId }) => cityId).join(':');
  const {
    hotels,
    loading: loadingHotels,
    error: hotelError,
  } = useCombinedRateHotels(routeKey);
  const permissions = session?.user.permissions ?? [];
  const canWrite = permissions.includes('reservations.hotel_purchase.write');
  const canAddRoom =
    canWrite &&
    permissions.includes('master_data.read') &&
    permissions.includes('master_data.update');
  function roomsForHotel(index: number, hotelId: string) {
    const listed =
      hotels[index]?.find(({ id }) => id === hotelId)?.roomTypes ?? [];
    return [
      ...listed,
      ...(addedRooms[hotelId] ?? []).filter(
        ({ id }) => !listed.some((room) => room.id === id),
      ),
    ];
  }
  const hasRoute =
    destinations.every(({ cityId }) => cityId) &&
    new Set(destinations.map(({ cityId }) => cityId)).size ===
      destinations.length;
  const checkOut = combinedRateEndDate(checkIn, destinations);
  const canAdd =
    hasRoute &&
    !loadingHotels &&
    hotels.length === destinations.length &&
    hotels.every((choices) => choices.length > 0) &&
    rows.length < 100;
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const authenticated = await refreshAuthenticatedSession(
          getPublicApiBaseUrl() ?? '',
        );
        if (!active) return;
        setSession(authenticated);
        if (!authenticated?.user.permissions.includes('reservations.read'))
          return;
        setBranchId(authenticated.user.branches[0]?.id ?? '');
        const [destinationOptions, currencyOptions] = await Promise.all([
          loadPackDestinations('countries', rateRequest),
          listActiveCurrencyReferences('reservations'),
        ]);
        if (!active) return;
        setCountries(destinationOptions);
        setCurrencies(currencyOptions);
        setCurrencyCode(
          (current) =>
            current ||
            (currencyOptions.find((item) => item.code === 'EUR')?.code ??
              currencyOptions[0]?.code ??
              ''),
        );
      } catch (reason) {
        if (!active) return;
        setError(
          reason instanceof Error
            ? reason.message
            : 'دریافت اطلاعات ناموفق بود.',
        );
        setSession((current) => current ?? null);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    onBusyChange?.(busy || Boolean(picker || roomTarget));
    return () => onBusyChange?.(false);
  }, [busy, picker, roomTarget, onBusyChange]);

  const editingExisting = Boolean(existingBranchId && saved);
  useEffect(() => {
    onEditingChange?.(editingExisting);
    return () => onEditingChange?.(false);
  }, [editingExisting, onEditingChange]);

  function reset() {
    setSaved(undefined);
    setDraftId('');
    setDestinations([blankDestination, blankDestination]);
    setCheckIn('');
    setValidUntil(null);
    setAdditionalStays([]);
    setRows([]);
    setLastAddedKey('');
    setNotice('');
    setError('');
  }

  async function pickPack(id: string) {
    const pack = await rateRequest<CombinedHotelRatePackV1>(
      '/combined-packs/' + encodeURIComponent(id),
    );
    if (pack.branchId !== branchId)
      throw Error('دسترسی این بخش برای حساب شما فعال نیست.');
    const route = pack.itinerary?.destinations ?? [
      { cityId: pack.firstCityId, nights: 0 },
      { cityId: pack.secondCityId, nights: 0 },
    ];
    const rates =
      pack.itinerary?.rates.map(({ hotels: savedHotels, ...rate }) => ({
        ...rate,
        roomTypeIdsByHotel: Object.fromEntries(
          savedHotels.flatMap(({ roomTypeId }, index) =>
            roomTypeId ? [[rate.hotelIds[index]!, roomTypeId]] : [],
          ),
        ),
      })) ??
      pack.pairs.map((pair) => ({
        hotelIds: [pair.firstHotelId, pair.secondHotelId],
        total: pair.total,
        currencyCode: pack.currencyCode,
      }));
    if (picker === 'copy') {
      if (route.map(({ cityId }) => cityId).join(':') !== routeKey)
        throw Error('ترتیب مقصدهای تور مبدأ و مقصد باید یکسان باشد.');
      const keys = new Set(rows.map(({ hotelIds }) => hotelIds.join(':')));
      const available = rates.filter(({ hotelIds }) =>
        hotelIds.every((id, index) =>
          hotels[index]?.some((hotel) => hotel.id === id),
        ),
      );
      const added = available.filter(
        ({ hotelIds }) => !keys.has(hotelIds.join(':')),
      );
      const existing = rows.filter(
        (row) => row.hotelIds.some(Boolean) || row.total,
      );
      if (existing.length + added.length > 100)
        throw Error('حداکثر ۱۰۰ ترکیب در یک پکیج قابل ثبت است.');
      if (added.length)
        setRows([
          ...existing,
          ...added.map((rate: RateInput) =>
            withKey({
              hotelIds: rate.hotelIds,
              ...(rate.roomTypeIdsByHotel
                ? { roomTypeIdsByHotel: rate.roomTypeIdsByHotel }
                : {}),
              currencyCode,
              total: '',
              personPrices: {},
            }),
          ),
        ]);
      setNotice(
        added.length
          ? 'ترکیب‌ها اضافه شدند. مبلغ کل ردیف‌های جدید را وارد کنید.'
          : 'ترکیب تازه‌ای برای افزودن پیدا نشد.',
      );
      setError(
        available.length < rates.length
          ? 'بعضی از هتل‌های پکیج مبدأ در فهرست مقصد قابل انتخاب نیستند.'
          : '',
      );
      return;
    }
    const choices = await Promise.all(
      route.map(async ({ cityId, nights }) => {
        const result = await rateRequest<{ data: DestinationChoice[] }>(
          '/pack-options?kind=cities&cityId=' + encodeURIComponent(cityId),
        );
        if (!result.data[0]?.countryId)
          throw Error('دریافت اطلاعات ناموفق بود.');
        return { countryId: result.data[0].countryId, cityId, nights };
      }),
    );
    setDestinations(choices);
    setCheckIn(pack.checkIn);
    setValidUntil(pack.flexibleNights ? pack.checkOut : null);
    setAdditionalStays([]);
    setCurrencyCode(pack.currencyCode);
    setRows(
      rates.map(({ hotelIds, currencyCode, ...rate }) =>
        withKey({ hotelIds, currencyCode, ...rate }),
      ),
    );
    setSaved({ id: pack.id, version: pack.version });
    setNotice(
      pack.itinerary
        ? ''
        : 'برای تکمیل پکیج قبلی، تعداد شب هر مقصد را وارد کنید.',
    );
    setError('');
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!canWrite || busy || !branchId) return;
    setError('');
    setNotice('');
    const rates = rows.map<RateInput>(
      ({
        hotelIds,
        currencyCode,
        total,
        personPrices,
        roomTypeIdsByHotel,
      }) => ({
        hotelIds,
        roomTypeIdsByHotel: Object.fromEntries(
          hotelIds.flatMap((id, index) => {
            const roomId =
              roomTypeIdsByHotel?.[id] ?? roomsForHotel(index, id)[0]?.id;
            return roomId ? [[id, roomId]] : [];
          }),
        ),
        currencyCode,
        ...(personPrices
          ? {
              personPrices: Object.fromEntries(
                Object.entries(personPrices).filter(
                  ([, value]) => value !== '',
                ),
              ),
            }
          : { total }),
      }),
    );
    if (
      !hasRoute ||
      !checkOut ||
      !currencyCode ||
      !rates.length ||
      rates.some(
        (rate) =>
          !rate.currencyCode ||
          (rate.personPrices
            ? !validCombinedPersonPrices(rate.personPrices, rate.currencyCode)
            : !/^\d{1,15}(?:\.\d{1,2})?$/.test(rate.total ?? '')) ||
          rate.hotelIds.some(
            (id, index) => !hotels[index]?.some((hotel) => hotel.id === id),
          ),
      )
    ) {
      setError('مقصدها، تعداد شب و نرخ هر ترکیب را بررسی کنید.');
      return;
    }
    if (
      new Set(rates.map(({ hotelIds }) => hotelIds.join(':'))).size !==
      rates.length
    ) {
      setError('هر ترکیب هتل فقط یک‌بار در این پکیج ثبت می‌شود.');
      return;
    }
    const extra = additionalStays.map(({ id, checkIn, validUntil }) => ({
      id,
      checkIn,
      ...(flexible ? { validUntil: validUntil ?? '' } : {}),
    }));
    const windows = [{ checkIn, validUntil }, ...extra];
    if (
      flexible &&
      windows.some(
        (window) =>
          !validHotelRateWindow(
            window.checkIn,
            window.validUntil ?? '',
            nights,
          ),
      )
    ) {
      setError('هر بازهٔ اعتبار باید تمام شب‌های اقامت را پوشش دهد.');
      return;
    }
    if (
      extra.some((stay) => !combinedRateEndDate(stay.checkIn, destinations)) ||
      new Set(
        windows.map((stay) => stay.checkIn + '/' + (stay.validUntil ?? '')),
      ).size !== windows.length
    ) {
      setError('بازه‌های اقامت باید معتبر و غیرتکراری باشند.');
      return;
    }
    const id = saved?.id ?? (draftId || browserRandomUuid());
    setDraftId(id);
    const input: CombinedRateItineraryInputV1 = {
      id,
      expectedVersion: saved?.version ?? 0,
      branchId,
      checkIn,
      ...(flexible ? { validUntil } : {}),
      ...(extra.length ? { additionalStays: extra } : {}),
      currencyCode,
      destinations: destinations.map(({ cityId, nights }) => ({
        cityId,
        nights,
      })),
      rates,
    };
    setBusy(true);
    try {
      const pack = await rateRequest<CombinedHotelRatePackV1>(
        '/combined-packs',
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      );
      setSaved({ id: pack.id, version: pack.version });
      onSavedVersion?.(pack.version);
      setAdditionalStays([]);
      const pendingHotels = [
        ...new Set(
          pack.itinerary?.rates.flatMap(({ hotels }) =>
            hotels
              .filter((hotel) => !hotel.roomTypeId)
              .map((hotel) => hotel.name),
          ),
        ),
      ];
      const savedNotice = additionalStays.length
        ? t('نرخ هتل‌ها برای همهٔ بازه‌ها ثبت شد.')
        : t('نرخ‌های پکیج ترکیبی ذخیره شدند.');
      const roomNotice = pendingHotels.length
        ? t(
            'برای قیمت‌گذاری تور، نوع اتاق را برای {hotels} اضافه کنید.',
          ).replace('{hotels}', pendingHotels.join('، '))
        : '';
      setNotice([savedNotice, roomNotice].filter(Boolean).join(' '));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'عملیات کامل نشد');
    } finally {
      setBusy(false);
    }
  }

  const loadExisting = useEffectEvent((id: string) => {
    setBusy(true);
    void pickPack(id)
      .catch((reason: unknown) =>
        setError(
          reason instanceof Error
            ? reason.message
            : 'دریافت اطلاعات ناموفق بود.',
        ),
      )
      .finally(() => setBusy(false));
  });
  useEffect(() => {
    if (
      !existingPackId ||
      !session?.user.permissions.includes('reservations.read')
    )
      return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) loadExisting(existingPackId);
    });
    return () => {
      active = false;
    };
  }, [existingPackId, session]);

  if (session === undefined)
    return <p role="status">در حال دریافت اطلاعات پکیج…</p>;
  if (!session?.user.permissions.includes('reservations.read'))
    return <p role="alert">{error || 'مجوز مشاهدهٔ رزرواسیون ندارید.'}</p>;

  if (existingPackId && !saved)
    return error ? (
      <div className="flex items-center gap-3">
        <p role="alert">{error}</p>
        <Button type="button" variant="outline" onClick={onCloseExisting}>
          بازگشت به پکیج‌ها
        </Button>
      </div>
    ) : (
      <p role="status">در حال دریافت اطلاعات پکیج…</p>
    );

  if (existingBranchId && !saved)
    return (
      <CombinedRatePackList
        branchId={existingBranchId}
        onSelect={async (id) => {
          setBusy(true);
          try {
            await pickPack(id);
          } finally {
            setBusy(false);
          }
        }}
      />
    );

  const disabled = busy || !canWrite || !branchId;
  return (
    <Card className="grid gap-4 p-5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-black">نرخ خرید هتل‌های تور ترکیبی</h2>
        <div className="flex flex-wrap gap-2">
          {existingBranchId ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (
                  !canWrite ||
                  window.confirm('تغییرات ذخیره‌نشده کنار گذاشته شوند؟')
                ) {
                  if (onCloseExisting) onCloseExisting();
                  else reset();
                }
              }}
            >
              بازگشت به پکیج‌ها
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !branchId}
                onClick={() => setPicker('open')}
              >
                پکیج‌های ترکیبی ثبت‌شده
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={reset}
              >
                پکیج جدید
              </Button>
            </>
          )}
        </div>
      </div>
      <form className="grid gap-4" onSubmit={(event) => void save(event)}>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-2">
            شعبه
            <NativeSearchSelect
              value={branchId}
              disabled={busy || Boolean(existingBranchId)}
              onChange={(event) => {
                reset();
                setBranchId(event.target.value);
              }}
            >
              {session.user.branches.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
          <label className="grid gap-2">
            ارز پیش‌فرض
            <NativeSearchSelect
              value={currencyCode}
              disabled={disabled}
              onChange={(event) => setCurrencyCode(event.target.value)}
            >
              {currencies.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name} · {code}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {destinations.map((destination, index) => (
            <div key={index} className="grid gap-2">
              <CombinedRateDestination
                name={'مقصد ' + (index + 1)}
                countries={countries}
                value={destination}
                disabled={disabled}
                onChange={(selection) => {
                  setDestinations((current) =>
                    current.map((item, i) =>
                      i === index ? { ...item, ...selection } : item,
                    ),
                  );
                  if (selection.cityId !== destination.cityId)
                    setRows((current) =>
                      current.map((row) => ({
                        ...row,
                        total: '',
                        personPrices: {},
                        hotelIds: row.hotelIds.map((id, i) =>
                          i === index ? '' : id,
                        ),
                      })),
                    );
                }}
              />
              <div className="flex items-end gap-2">
                <label className="grid flex-1 gap-1">
                  تعداد شب مقصد {index + 1}
                  <Input
                    type="number"
                    min={1}
                    max={365}
                    value={destination.nights || ''}
                    disabled={disabled}
                    onChange={(event) => {
                      const nights = Number(event.target.value);
                      setDestinations((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, nights } : item,
                        ),
                      );
                    }}
                  />
                </label>
                {destinations.length > 2 && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => {
                      setDestinations((current) =>
                        current.filter((_, i) => index !== i),
                      );
                      setRows((current) =>
                        current.map((row) => ({
                          ...row,
                          total: '',
                          personPrices: {},
                          hotelIds: row.hotelIds.filter((_, i) => index !== i),
                        })),
                      );
                    }}
                  >
                    حذف مقصد
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || destinations.length >= 10}
            onClick={() => {
              setDestinations((current) => [...current, blankDestination]);
              setRows((current) =>
                current.map((row) => ({
                  ...row,
                  total: '',
                  personPrices: {},
                  hotelIds: [...row.hotelIds, ''],
                })),
              );
            }}
          >
            افزودن مقصد
          </Button>
        </div>
        <StayTiming
          flexible={flexible}
          disabled={disabled}
          nights={nights}
          onChange={(mode) => setValidUntil(mode ? (validUntil ?? '') : null)}
        />
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-2">
            {flexible ? 'شروع اعتبار قیمت' : 'از تاریخ'}
            <DatePicker
              defaultCalendarSystem="gregorian"
              value={checkIn}
              disabled={disabled}
              onChange={setCheckIn}
            />
          </label>
          {flexible ? (
            <ValidityEnd
              id="combined-valid-until"
              value={validUntil}
              onChange={setValidUntil}
              disabled={disabled}
            />
          ) : (
            <label className="grid gap-2">
              پایان بازه
              <Input readOnly value={checkOut} dir="ltr" />
            </label>
          )}
        </div>
        {!saved && (
          <>
            {additionalStays.map((stay) => (
              <div key={stay.id} className="grid gap-3 md:grid-cols-2">
                <label className="grid gap-2">
                  {flexible ? 'شروع اعتبار قیمت' : 'از تاریخ'}
                  <DatePicker
                    id={`combined-stay-${stay.id}`}
                    defaultCalendarSystem="gregorian"
                    value={stay.checkIn}
                    disabled={disabled}
                    onChange={(date) =>
                      setAdditionalStays((current) =>
                        current.map((item) =>
                          item.id === stay.id
                            ? { ...item, checkIn: date }
                            : item,
                        ),
                      )
                    }
                  />
                </label>
                {flexible ? (
                  <ValidityEnd
                    id={`combined-valid-until-${stay.id}`}
                    value={stay.validUntil ?? ''}
                    disabled={disabled}
                    onChange={(validUntil) =>
                      setAdditionalStays((current) =>
                        current.map((item) =>
                          item.id === stay.id ? { ...item, validUntil } : item,
                        ),
                      )
                    }
                  />
                ) : (
                  <label className="grid gap-2">
                    پایان بازه
                    <Input
                      readOnly
                      value={combinedRateEndDate(stay.checkIn, destinations)}
                      dir="ltr"
                    />
                  </label>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="justify-self-start"
                  disabled={disabled}
                  onClick={() =>
                    setAdditionalStays((current) =>
                      current.filter((item) => item.id !== stay.id),
                    )
                  }
                >
                  حذف بازهٔ اقامت
                </Button>
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                disabled={
                  disabled || additionalStays.length >= maxCombinedRateStays - 1
                }
                onClick={() => {
                  const stay = { id: browserRandomUuid(), checkIn: '' };
                  setAdditionalStays((current) => [...current, stay]);
                }}
              >
                افزودن بازهٔ اقامت
              </Button>
            </div>
          </>
        )}
        {loadingHotels && hasRoute && (
          <p role="status">در حال دریافت هتل‌های شهر…</p>
        )}
        {hotelError && <p role="alert">{hotelError}</p>}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={disabled || !canAdd || !currencyCode}
            onClick={() => {
              const row = withKey({
                hotelIds: destinations.map(() => ''),
                currencyCode,
                total: '',
                personPrices: {},
              });
              setRows((previous) => [...previous, row]);
              setLastAddedKey(row.key);
            }}
          >
            افزودن ترکیب هتل
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled || !canAdd}
            onClick={() => setPicker('copy')}
          >
            انتخاب از پکیج دیگر
          </Button>
        </div>
        <div role="status" aria-live="polite" aria-atomic="true">
          {rows.some((row) => row.key === lastAddedKey) && (
            <p className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-3 text-sm leading-6 text-foreground">
              <CircleCheck
                className="mt-0.5 size-5 shrink-0 text-primary"
                aria-hidden="true"
              />
              <span>
                {t(
                  'ترکیب هتل اضافه شد. اکنون {count} ترکیب هتل در این پکیج دارید.',
                ).replace('{count}', rows.length.toLocaleString('fa-IR'))}
              </span>
            </p>
          )}
        </div>
        {rows.map((row, rowIndex) => {
          const update = (patch: Partial<RateInput>) =>
            setRows((current) =>
              current.map((item) =>
                item.key === row.key ? { ...item, ...patch } : item,
              ),
            );
          return (
            <fieldset
              key={row.key}
              className="grid gap-3 rounded-xl border p-3"
              disabled={disabled || loadingHotels || !hasRoute}
            >
              <legend className="px-1 text-sm font-bold">
                ترکیب هتل {rowIndex + 1}
              </legend>
              <div
                className={`grid items-end gap-2 ${
                  row.hotelIds.length === 2
                    ? 'sm:grid-cols-2 lg:grid-cols-[minmax(0,4fr)_minmax(0,4fr)_minmax(0,1.5fr)]'
                    : 'md:grid-cols-3'
                }`}
              >
                {row.hotelIds.map((hotelId, index) => {
                  const hotel = hotels[index]?.find(({ id }) => id === hotelId);
                  const rooms = roomsForHotel(index, hotelId);
                  return (
                    <div
                      key={index}
                      className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-x-1.5 gap-y-1"
                    >
                      <span className="text-sm">هتل مقصد {index + 1}</span>
                      <span className="text-xs self-end">نوع اتاق</span>
                      <NativeSearchSelect
                        aria-label={`هتل مقصد ${index + 1}`}
                        value={hotelId}
                        onChange={(event) =>
                          update({
                            hotelIds: row.hotelIds.map((id, i) =>
                              i === index ? event.target.value : id,
                            ),
                            total: '',
                            personPrices: {},
                          })
                        }
                      >
                        <option value="">انتخاب هتل</option>
                        {hotels[index]?.map(({ id, name, englishName }) => (
                          <option key={id} value={id}>
                            {(englishName || name).toUpperCase()}
                          </option>
                        ))}
                      </NativeSearchSelect>
                      <SearchCombobox
                        label={t('نوع اتاق مقصد {number}').replace(
                          '{number}',
                          String(index + 1),
                        )}
                        placeholder={hotel ? 'انتخاب نوع اتاق' : 'نوع اتاق'}
                        value={
                          row.roomTypeIdsByHotel?.[hotelId] ??
                          rooms[0]?.id ??
                          ''
                        }
                        options={rooms.map(({ id, name }) => ({
                          value: id,
                          label: name,
                        }))}
                        className="px-2 pe-6 text-xs"
                        minDropdownWidth={210}
                        disabled={disabled || loadingHotels || !hotel}
                        onValueChange={(id) =>
                          update({
                            roomTypeIdsByHotel: {
                              ...row.roomTypeIdsByHotel,
                              [hotelId]: id,
                            },
                          })
                        }
                        footer={
                          hotel && canAddRoom ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="w-full justify-start"
                              onClick={() =>
                                setRoomTarget({
                                  rowKey: row.key,
                                  hotelId,
                                  hotelName: (
                                    hotel.englishName || hotel.name
                                  ).toUpperCase(),
                                  cityId: destinations[index]!.cityId,
                                })
                              }
                            >
                              افزودن نوع اتاق
                            </Button>
                          ) : undefined
                        }
                      />
                    </div>
                  );
                })}
                <label className="grid gap-1 text-sm">
                  ارز خرید
                  <NativeSearchSelect
                    value={row.currencyCode}
                    onChange={(event) =>
                      update({
                        currencyCode: event.target.value,
                        total: '',
                        personPrices: {},
                      })
                    }
                  >
                    {currencies.map(({ code, name }) => (
                      <option key={code} value={code}>
                        {name} · {code}
                      </option>
                    ))}
                  </NativeSearchSelect>
                </label>
              </div>
              {!row.personPrices ? (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid gap-1 text-sm">
                    قیمت کل اقامت برای دو نفر
                    <MoneyInput
                      maxWholeDigits={15}
                      value={row.total}
                      onValueChange={(total) => update({ total })}
                    />
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => update({ total: '', personPrices: {} })}
                  >
                    ورود نرخ هر نفر
                  </Button>
                </div>
              ) : (
                <div className="grid gap-2">
                  <p className="text-sm text-muted-foreground">
                    مبلغ هر نفر برای کل اقامت
                  </p>
                  <div
                    dir="ltr"
                    className="grid grid-cols-2 gap-2 sm:grid-cols-5"
                  >
                    {priceInputOrder.map((kind) => (
                      <label key={kind} className="grid gap-1 text-sm">
                        {kind}
                        <MoneyInput
                          maxWholeDigits={15}
                          value={row.personPrices?.[kind] ?? ''}
                          onValueChange={(value) =>
                            update({
                              personPrices: {
                                ...row.personPrices,
                                [kind]: value,
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setRows((current) =>
                      current.filter((item) => item.key !== row.key),
                    )
                  }
                >
                  حذف ترکیب
                </Button>
              </div>
            </fieldset>
          );
        })}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <div>
          <Button
            type="submit"
            disabled={disabled || loadingHotels || !rows.length || !checkOut}
          >
            ذخیرهٔ نرخ پکیج ترکیبی
          </Button>
        </div>
      </form>
      {roomTarget && (
        <CombinedRoomTypeDialog
          hotelName={roomTarget.hotelName}
          onClose={() => setRoomTarget(undefined)}
          onSave={async (name) => {
            const { rowKey, hotelId, cityId } = roomTarget;
            const room = await registerRoomTypeForHotel({
              hotelId,
              cityId,
              name,
              permissions: session.user.permissions,
            });
            setAddedRooms((current) => ({
              ...current,
              [hotelId]: [
                ...(current[hotelId] ?? []).filter(({ id }) => id !== room.id),
                room,
              ],
            }));
            setRows((current) =>
              current.map((row) =>
                row.key === rowKey && row.hotelIds.includes(hotelId)
                  ? {
                      ...row,
                      roomTypeIdsByHotel: {
                        ...row.roomTypeIdsByHotel,
                        [hotelId]: room.id,
                      },
                    }
                  : row,
              ),
            );
          }}
        />
      )}
      {picker && (
        <CombinedRatePackPicker
          branchId={branchId}
          {...(picker === 'copy'
            ? {
                firstCityId: destinations[0]!.cityId,
                secondCityId: destinations[1]!.cityId,
              }
            : {})}
          onClose={() => setPicker(undefined)}
          onSelect={pickPack}
        />
      )}
    </Card>
  );
}
