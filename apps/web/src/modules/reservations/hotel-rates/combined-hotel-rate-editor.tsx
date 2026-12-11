'use client';

import { useEffect, useState } from 'react';
import {
  validHotelStay,
  type CombinedHotelRatePackInputV1,
  type CombinedHotelRatePackV1,
  type CombinedHotelRatePairV1,
  type LoginResponse,
} from '@nora/contracts';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/form-controls';
import { MoneyInput } from '@/components/ui/money-input';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import { Card } from '@/components/ui/surfaces';
import { getPublicApiBaseUrl } from '@/lib/environment';
import { refreshAuthenticatedSession } from '@/lib/auth-session';
import { browserRandomUuid } from '@/lib/browser-random-uuid';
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
import { CombinedRatePackPicker } from './combined-rate-pack-picker';
import {
  combinedRatePairKey,
  copyCombinedRatePairs,
} from './combined-rate-pair-model';

const blankDestination = { countryId: '', cityId: '' };
type PairRow = CombinedHotelRatePairV1 & { key: string };
const withKey = (pair: CombinedHotelRatePairV1): PairRow => ({
  firstHotelId: pair.firstHotelId,
  secondHotelId: pair.secondHotelId,
  total: pair.total,
  key: browserRandomUuid(),
});
const blankRate = () =>
  withKey({ firstHotelId: '', secondHotelId: '', total: '' });
type Currency = Awaited<
  ReturnType<typeof listActiveCurrencyReferences>
>[number];

export function CombinedHotelRateEditor({
  onBusyChange,
}: {
  onBusyChange?: (busy: boolean) => void;
}) {
  const [session, setSession] = useState<LoginResponse | null>();
  const [branchId, setBranchId] = useState('');
  const [countries, setCountries] = useState<DestinationChoice[]>([]);
  const [currencies, setCurrencies] = useState<readonly Currency[]>([]);
  const [first, setFirst] = useState(blankDestination);
  const [second, setSecond] = useState(blankDestination);
  const [title, setTitle] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [currencyCode, setCurrencyCode] = useState('');
  const [rows, setRows] = useState<PairRow[]>([]);
  const [saved, setSaved] = useState<{ id: string; version: number }>();
  const [draftId, setDraftId] = useState('');
  const [picker, setPicker] = useState<'copy' | 'open'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const firstHotels = useCombinedRateHotels(first.cityId);
  const secondHotels = useCombinedRateHotels(second.cityId);
  const canWrite =
    session?.user.permissions.includes('reservations.hotel_purchase.write') ===
    true;
  const hasRoute =
    !!first.cityId && !!second.cityId && first.cityId !== second.cityId;
  const loadingHotels = firstHotels.loading || secondHotels.loading;
  const firstIds = new Set(firstHotels.hotels.map((hotel) => hotel.id));
  const secondIds = new Set(secondHotels.hotels.map((hotel) => hotel.id));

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
          currencyOptions.find((item) => item.code === 'EUR')?.code ??
            currencyOptions[0]?.code ??
            '',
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
    onBusyChange?.(busy || Boolean(picker));
    return () => onBusyChange?.(false);
  }, [busy, picker, onBusyChange]);

  function reset() {
    setSaved(undefined);
    setDraftId('');
    setFirst(blankDestination);
    setSecond(blankDestination);
    setTitle('');
    setCheckIn('');
    setCheckOut('');
    setRows([]);
    setNotice('');
    setError('');
  }

  function changeCity(
    side: 'first' | 'second',
    selection: typeof blankDestination,
  ) {
    const current = side === 'first' ? first : second;
    if (selection.cityId && selection.cityId === current.cityId) return;
    if (side === 'first') setFirst(selection);
    else setSecond(selection);
    const otherCity = side === 'first' ? second.cityId : first.cityId;
    if (
      !rows.length &&
      selection.cityId &&
      otherCity &&
      selection.cityId !== otherCity
    ) {
      setRows([blankRate()]);
      return;
    }
    setRows((currentRows) =>
      currentRows.map((row) =>
        side === 'first'
          ? { ...row, firstHotelId: '', total: '' }
          : { ...row, secondHotelId: '', total: '' },
      ),
    );
  }

  async function pickPack(id: string) {
    const pack = await rateRequest<CombinedHotelRatePackV1>(
      '/combined-packs/' + encodeURIComponent(id),
    );
    if (pack.branchId !== branchId)
      throw Error('دسترسی این بخش برای حساب شما فعال نیست.');
    if (picker === 'copy') {
      if (
        pack.firstCityId !== first.cityId ||
        pack.secondCityId !== second.cityId
      )
        throw Error('ترتیب مقصدهای تور مبدأ و مقصد باید یکسان باشد.');
      const existing = rows.filter(
        (row) => row.firstHotelId || row.secondHotelId || row.total,
      );
      const result = copyCombinedRatePairs(pack, existing, firstIds, secondIds);
      if (existing.length + result.added.length > 100)
        throw Error('حداکثر ۱۰۰ ترکیب در یک بسته قابل ثبت است.');
      if (result.added.length)
        setRows([...existing, ...result.added.map(withKey)]);
      setNotice(
        result.added.length
          ? 'ترکیب‌ها اضافه شدند. مبلغ کل ردیف‌های جدید را وارد کنید.'
          : 'ترکیب تازه‌ای برای افزودن پیدا نشد.',
      );
      if (result.unavailable)
        setError(
          'بعضی از هتل‌های بستهٔ مبدأ در فهرست مقصد قابل انتخاب نیستند.',
        );
      else setError('');
      return;
    }
    const choices = await Promise.all(
      [pack.firstCityId, pack.secondCityId].map(async (cityId) => {
        const result = await rateRequest<{ data: DestinationChoice[] }>(
          '/pack-options?kind=cities&cityId=' + encodeURIComponent(cityId),
        );
        if (!result.data[0]?.countryId)
          throw Error('دریافت اطلاعات ناموفق بود.');
        return { countryId: result.data[0].countryId, cityId };
      }),
    );
    setFirst(choices[0]!);
    setSecond(choices[1]!);
    setTitle(pack.title);
    setCheckIn(pack.checkIn);
    setCheckOut(pack.checkOut);
    setCurrencyCode(pack.currencyCode);
    setRows(pack.pairs.map(withKey));
    setSaved({ id: pack.id, version: pack.version });
    setNotice('');
    setError('');
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!canWrite || busy || !branchId) return;
    setError('');
    setNotice('');
    const pairs = rows.map(({ firstHotelId, secondHotelId, total }) => ({
      firstHotelId,
      secondHotelId,
      total,
    }));
    if (
      !hasRoute ||
      !validHotelStay(checkIn, checkOut) ||
      !title.trim() ||
      !currencyCode ||
      !pairs.length ||
      pairs.some(
        (pair) =>
          !firstIds.has(pair.firstHotelId) ||
          !secondIds.has(pair.secondHotelId) ||
          !/^\d{1,15}(?:\.\d{1,2})?$/.test(pair.total),
      )
    ) {
      setError(
        'دو شهر متفاوت، بازهٔ معتبر و هتل‌ها و مبلغ هر ترکیب را بررسی کنید.',
      );
      return;
    }
    if (new Set(pairs.map(combinedRatePairKey)).size !== pairs.length) {
      setError('هر جفت هتل فقط یک‌بار در این بسته ثبت می‌شود.');
      return;
    }
    const id = saved?.id ?? (draftId || browserRandomUuid());
    setDraftId(id);
    const input: CombinedHotelRatePackInputV1 = {
      id,
      expectedVersion: saved?.version ?? 0,
      branchId,
      firstCityId: first.cityId,
      secondCityId: second.cityId,
      title: title.trim(),
      checkIn,
      checkOut,
      currencyCode,
      pairs,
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
      setNotice('نرخ‌های بستهٔ ترکیبی ذخیره شدند.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'عملیات کامل نشد');
    } finally {
      setBusy(false);
    }
  }

  if (session === undefined)
    return <p role="status">در حال دریافت اطلاعات بسته…</p>;
  if (!session?.user.permissions.includes('reservations.read'))
    return <p role="alert">{error || 'مجوز مشاهدهٔ رزرواسیون ندارید.'}</p>;

  const disabled = busy || !canWrite || !branchId;
  return (
    <Card className="grid gap-4 p-5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-black">نرخ خرید هتل‌های تور ترکیبی</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy || !branchId}
            onClick={() => setPicker('open')}
          >
            بسته‌های ترکیبی ثبت‌شده
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={reset}
          >
            بستهٔ جدید
          </Button>
        </div>
      </div>
      <form className="grid gap-4" onSubmit={(event) => void save(event)}>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-2">
            شعبه
            <NativeSearchSelect
              value={branchId}
              disabled={busy}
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
            نام بسته
            <Input
              required
              maxLength={150}
              value={title}
              disabled={disabled}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <CombinedRateDestination
            name="مقصد اول"
            countries={countries}
            value={first}
            disabled={disabled}
            onChange={(value) => changeCity('first', value)}
          />
          <CombinedRateDestination
            name="مقصد دوم"
            countries={countries}
            value={second}
            disabled={disabled}
            onChange={(value) => changeCity('second', value)}
          />
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="grid gap-2">
            از تاریخ
            <DatePicker
              value={checkIn}
              disabled={disabled}
              onChange={setCheckIn}
            />
          </label>
          <label className="grid gap-2">
            تا تاریخ
            <DatePicker
              value={checkOut}
              disabled={disabled}
              onChange={setCheckOut}
              minimumDate={checkIn}
            />
          </label>
          <label className="grid gap-2">
            ارز خرید
            <NativeSearchSelect
              disabled={disabled}
              value={currencyCode}
              onChange={(event) => {
                if (event.target.value === currencyCode) return;
                setCurrencyCode(event.target.value);
                setRows((current) =>
                  current.map((row) => ({ ...row, total: '' })),
                );
              }}
            >
              {currencies.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name} · {code}
                </option>
              ))}
            </NativeSearchSelect>
          </label>
        </div>
        {first.cityId && first.cityId === second.cityId && (
          <p role="alert">برای تور ترکیبی دو شهر متفاوت انتخاب کنید.</p>
        )}
        {loadingHotels && <p role="status">در حال دریافت هتل‌های شهر…</p>}
        {(firstHotels.error || secondHotels.error) && (
          <p role="alert">{firstHotels.error || secondHotels.error}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={
              disabled ||
              !hasRoute ||
              loadingHotels ||
              !firstIds.size ||
              !secondIds.size ||
              rows.length >= 100
            }
            onClick={() => setRows((previous) => [...previous, blankRate()])}
          >
            افزودن جفت هتل
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={
              disabled ||
              !hasRoute ||
              loadingHotels ||
              !firstIds.size ||
              !secondIds.size ||
              rows.length >= 100
            }
            onClick={() => setPicker('copy')}
          >
            انتخاب از بستهٔ دیگر
          </Button>
        </div>
        {rows.length > 0 && (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[42rem] text-sm">
              <thead className="bg-muted/80">
                <tr>
                  <th scope="col" className="p-3 text-start">
                    هتل مقصد اول
                  </th>
                  <th scope="col" className="p-3 text-start">
                    هتل مقصد دوم
                  </th>
                  <th scope="col" className="p-3 text-start">
                    قیمت کل دو هتل <bdi>{currencyCode}</bdi>
                  </th>
                  <th scope="col" className="p-3">
                    <span className="sr-only">عملیات</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const update = (patch: Partial<CombinedHotelRatePairV1>) =>
                    setRows((previous) =>
                      previous.map((item) =>
                        row.key === item.key ? { ...item, ...patch } : item,
                      ),
                    );
                  return (
                    <tr key={row.key} className="border-t">
                      <td className="min-w-44 p-3">
                        <NativeSearchSelect
                          aria-label="هتل مقصد اول"
                          disabled={disabled || loadingHotels || !hasRoute}
                          value={row.firstHotelId}
                          onChange={(event) =>
                            update({
                              firstHotelId: event.target.value,
                              total: '',
                            })
                          }
                        >
                          <option value="">انتخاب هتل</option>
                          {firstHotels.hotels.map(
                            ({ id, name, englishName }) => (
                              <option key={id} value={id}>
                                {englishName || name}
                              </option>
                            ),
                          )}
                        </NativeSearchSelect>
                      </td>
                      <td className="min-w-44 p-3">
                        <NativeSearchSelect
                          aria-label="هتل مقصد دوم"
                          disabled={disabled || loadingHotels || !hasRoute}
                          value={row.secondHotelId}
                          onChange={(event) =>
                            update({
                              secondHotelId: event.target.value,
                              total: '',
                            })
                          }
                        >
                          <option value="">انتخاب هتل</option>
                          {secondHotels.hotels.map(
                            ({ id, name, englishName }) => (
                              <option key={id} value={id}>
                                {englishName || name}
                              </option>
                            ),
                          )}
                        </NativeSearchSelect>
                      </td>
                      <td className="min-w-36 p-3">
                        <MoneyInput
                          aria-label="قیمت کل دو هتل"
                          maxWholeDigits={15}
                          disabled={disabled}
                          value={row.total}
                          onValueChange={(total) => update({ total })}
                        />
                      </td>
                      <td className="p-3">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={disabled}
                          onClick={() =>
                            setRows((previous) =>
                              previous.filter((item) => item.key !== row.key),
                            )
                          }
                        >
                          حذف ترکیب
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <div>
          <Button
            type="submit"
            disabled={disabled || loadingHotels || !rows.length}
          >
            ذخیرهٔ نرخ بستهٔ ترکیبی
          </Button>
        </div>
      </form>
      {picker && (
        <CombinedRatePackPicker
          branchId={branchId}
          {...(picker === 'copy'
            ? { firstCityId: first.cityId, secondCityId: second.cityId }
            : {})}
          onClose={() => setPicker(undefined)}
          onSelect={pickPack}
        />
      )}
    </Card>
  );
}
