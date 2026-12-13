'use client';
import {
  useEffect,
  useEffectEvent,
  useState,
  type FormEvent,
  type ComponentProps,
} from 'react';
import { calculateManualHotelPrices, hotelChildBed } from '@nora/contracts';
import type {
  HotelOccupancyRateV1,
  HotelSaleAdjustmentV1,
  HotelCoefficientDefaultV1,
} from '@nora/contracts';
import { Choice, Lookup, rateRequest, type Option } from './controls';
import {
  buildManualRates,
  combinationKey,
  combinationName,
  combinationsFromRates,
  type Combination,
} from './manual-coefficients';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/overlays';
import { Input } from '@/components/ui/form-controls';
import {
  buildStayTotals,
  totalColumns,
  type TotalPrices,
} from './stay-total-rates';
import styles from './manual-tables.module.css';
import { Trash2 } from 'lucide-react';

export type ManualRoom = {
  roomTypeId: string;
  roomTypeName: string;
  occupancyRates?: HotelOccupancyRateV1[];
  factor: string;
  maxAdults: string;
  maxChildren2To6: string;
  maxChildren6To12: string;
  maxInfants: string;
};
export type ManualHotelRow = {
  hotel: Option & { englishName?: string; roomTypes?: Option[] };
  selected: boolean;
  broker: Option | null;
  base: string;
  currency: string;
  roomRates: ManualRoom[];
  inCityList: boolean;
};

export function savedCombinations(
  roomId: string,
  defaults: readonly HotelCoefficientDefaultV1[],
): Combination[] {
  const saved = defaults.find((entry) => entry.roomTypeId === roomId);
  return saved
    ? saved.combinations.map(
        ({ amountBasis, perPersonDouble, ...row }, index) => ({
          ...row,
          coefficient:
            row.adults === 2 &&
            !row.childAges.length &&
            row.coefficient === '1' &&
            (amountBasis || perPersonDouble)
              ? '2'
              : row.coefficient,
          id: `default-${index}`,
          childAges: row.childAges.map((age) => ({ ...age })),
        }),
      )
    : combinationsFromRates([]);
}

export function ScopedCoefficientEditor({
  branchId,
  ...props
}: ComponentProps<typeof HotelCoefficients> & { branchId: string }) {
  const [defaults, setDefaults] = useState<HotelCoefficientDefaultV1[] | null>(
    null,
  );
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const invalidate = useEffectEvent(() => props.onValidityChange(false));
  const hotelId = props.row.hotel.id;
  useEffect(() => {
    let active = true;
    invalidate();
    void rateRequest<{ data: HotelCoefficientDefaultV1[] }>(
      `/coefficient-defaults?${new URLSearchParams({ branchId, hotelId })}`,
    )
      .then((result) => {
        if (active) {
          setDefaults(result.data);
          setError('');
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : 'دریافت ضرایب پیش‌فرض انجام نشد.',
          );
      });
    return () => {
      active = false;
    };
  }, [branchId, hotelId, attempt]);
  if (!defaults)
    return (
      <div>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              type="button"
              onClick={() => {
                setError('');
                setAttempt((n) => n + 1);
              }}
            >
              تلاش دوباره
            </button>
          </>
        ) : (
          <p role="status">در حال دریافت ضرایب پیش‌فرض هتل…</p>
        )}
      </div>
    );
  return (
    <HotelCoefficients
      {...props}
      defaults={defaults}
      onCopy={async (roomTypeId, combinations) => {
        const saved = await rateRequest<HotelCoefficientDefaultV1>(
          '/coefficient-defaults',
          {
            method: 'POST',
            body: JSON.stringify({
              branchId,
              hotelId,
              roomTypeId,
              expectedVersion:
                defaults.find((entry) => entry.roomTypeId === roomTypeId)
                  ?.version ?? 0,
              combinations: combinations.map(({ id, ...row }) => {
                void id;
                return row;
              }),
            }),
          },
        );
        setDefaults((old) => [
          ...(old ?? []).filter((entry) => entry.roomTypeId !== roomTypeId),
          saved,
        ]);
      }}
    />
  );
}

export function hotelRateDisplayName(hotel: ManualHotelRow['hotel']) {
  return hotel.englishName?.trim() || hotel.name;
}

export function ManualHotelPanel({
  branchId,
  rows,
  hotelId,
  onChoose,
  onChange,
  checkIn,
  checkOut,
  onValidityChange,
  totalMode = null,
  hideSelector = false,
  canAddRoomType = false,
  disabled = false,
  onAddRoomType,
}: {
  branchId?: string;
  rows: readonly ManualHotelRow[];
  hotelId: string;
  onChoose: (id: string) => void;
  onChange: (id: string, patch: Partial<ManualHotelRow>) => void;
  checkIn: string;
  checkOut: string;
  onValidityChange: (id: string, valid: boolean) => void;
  totalMode?: boolean | null;
  hideSelector?: boolean;
  canAddRoomType?: boolean;
  disabled?: boolean;
  onAddRoomType?: (hotelId: string, name: string) => Promise<Option>;
}) {
  return (
    <div className={styles.panels} aria-label="پنل دستی هتل">
      {!hideSelector && (
        <ManualHotelSelector
          rows={rows}
          hotelId={hotelId}
          onChoose={onChoose}
          onRemove={(id) => onChange(id, { selected: false })}
        />
      )}
      {rows
        .filter((r) => r.selected)
        .map((selected) => {
          const editorProps: ComponentProps<typeof HotelCoefficients> = {
            row: selected,
            totalMode,
            checkIn,
            checkOut,
            canAddRoomType,
            disabled,
            onChange: (patch) => onChange(selected.hotel.id, patch),
            onValidityChange: (valid) =>
              onValidityChange(selected.hotel.id, valid),
            ...(onAddRoomType ? { onAddRoomType } : {}),
          };
          return (
            <div key={`${branchId ?? ''}:${selected.hotel.id}`}>
              {branchId ? (
                <ScopedCoefficientEditor branchId={branchId} {...editorProps} />
              ) : (
                <HotelCoefficients {...editorProps} />
              )}
            </div>
          );
        })}
    </div>
  );
}
export function ManualHotelSelector({
  rows,
  onChoose,
  onRemove,
  disabled = false,
}: {
  rows: readonly ManualHotelRow[];
  hotelId: string;
  onChoose: (id: string) => void;
  onRemove?: (id: string) => void;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState('');
  const selected = rows.filter((row) => row.selected);
  const matches = rows.filter(
    (row) =>
      row.inCityList &&
      `${row.hotel.name} ${row.hotel.englishName ?? ''}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <div className={styles.hotelSelector}>
      <label className={styles.field}>
        هتل
        <input
          disabled={disabled}
          aria-label="جست‌وجوی هتل‌های شهر"
          placeholder="جست‌وجوی هتل در شهر انتخاب‌شده"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <div className={styles.hotelChoices} aria-label="انتخاب هتل‌های بسته">
        {matches.map((row) => (
          <label key={row.hotel.id}>
            <input
              type="checkbox"
              checked={row.selected}
              disabled={disabled}
              onChange={(event) =>
                event.target.checked
                  ? onChoose(row.hotel.id)
                  : onRemove?.(row.hotel.id)
              }
            />
            <span>
              <bdi>{hotelRateDisplayName(row.hotel)}</bdi>
            </span>
          </label>
        ))}
        {!matches.length && <p>هتلی با این جست‌وجو پیدا نشد.</p>}
      </div>
      {selected.length > 0 && (
        <table
          className={styles.selectedHotels}
          aria-label="هتل‌های انتخاب‌شده"
        >
          <thead>
            <tr>
              <th>هتل</th>
              <th>نوع اتاق پیش‌فرض</th>
              <th>عملیات</th>
            </tr>
          </thead>
          <tbody>
            {selected.map((row) => (
              <tr key={row.hotel.id}>
                <td>
                  <bdi>{hotelRateDisplayName(row.hotel)}</bdi>
                </td>
                <td>{row.hotel.roomTypes?.[0]?.name ?? 'نوع اتاق ثبت نشده'}</td>
                <td>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRemove?.(row.hotel.id)}
                  >
                    حذف هتل <bdi>{hotelRateDisplayName(row.hotel)}</bdi>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function hotelHasStayTotals(row: Pick<ManualHotelRow, 'roomRates'>) {
  return row.roomRates.some((room) =>
    room.occupancyRates?.some((rate) => rate.amountBasis === 'PERSON_STAY'),
  );
}

export function HotelCoefficients({
  defaults = [],
  onCopy,
  row,
  totalMode: packageTotalMode = null,
  onChange,
  checkIn,
  checkOut,
  onValidityChange,
  canAddRoomType = false,
  disabled = false,
  onAddRoomType,
}: {
  defaults?: readonly HotelCoefficientDefaultV1[];
  onCopy?: (roomTypeId: string, combinations: Combination[]) => Promise<void>;
  row: ManualHotelRow;
  totalMode?: boolean | null;
  onChange: (patch: Partial<ManualHotelRow>) => void;
  checkIn: string;
  checkOut: string;
  onValidityChange: (valid: boolean) => void;
  canAddRoomType?: boolean;
  disabled?: boolean;
  onAddRoomType?: (hotelId: string, name: string) => Promise<Option>;
}) {
  const allRooms: ManualRoom[] = (row.hotel.roomTypes ?? []).map(
    (room) =>
      row.roomRates.find((r) => r.roomTypeId === room.id) ?? {
        roomTypeId: room.id,
        roomTypeName: room.name,
        factor: '1',
        maxAdults: '2',
        maxChildren2To6: '0',
        maxChildren6To12: '0',
        maxInfants: '0',
      },
  );
  const [roomCombinations, setRoomCombinations] = useState<
    Record<string, Combination[]>
  >(() =>
    Object.fromEntries(
      allRooms.map((room) => [
        room.roomTypeId,
        room.occupancyRates?.length
          ? combinationsFromRates(room.occupancyRates)
          : savedCombinations(room.roomTypeId, defaults),
      ]),
    ),
  );
  const combinationsFor = (roomId: string, values = roomCombinations) =>
    values[roomId] ?? savedCombinations(roomId, defaults);
  const [copying, setCopying] = useState('');
  const [copyFeedback, setCopyFeedback] = useState<
    Record<string, { error: boolean; message: string }>
  >({});
  async function copy(roomId: string) {
    if (!onCopy || copying || disabled) return;
    setCopying(roomId);
    setCopyFeedback((old) => ({
      ...old,
      [roomId]: { error: false, message: '' },
    }));
    try {
      await onCopy(roomId, combinationsFor(roomId));
      setCopyFeedback((old) => ({
        ...old,
        [roomId]: {
          error: false,
          message: 'ضرایب برای بسته‌های بعدی ذخیره شد.',
        },
      }));
    } catch (error) {
      setCopyFeedback((old) => ({
        ...old,
        [roomId]: {
          error: true,
          message:
            error instanceof Error
              ? error.message
              : 'ذخیرهٔ ضرایب انجام نشد؛ دوباره تلاش کنید.',
        },
      }));
    } finally {
      setCopying('');
    }
  }
  const [bases, setBases] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      row.roomRates.map((r) => [
        r.roomTypeId,
        r.occupancyRates?.[0]?.manualPricing?.baseAmount ?? '',
      ]),
    ),
  );
  const [selectedRooms, setSelectedRooms] = useState<string[]>(() =>
    row.roomRates.some((room) => room.occupancyRates?.length)
      ? row.roomRates
          .filter((room) => room.occupancyRates?.length)
          .map((room) => room.roomTypeId)
      : allRooms.slice(0, 1).map((room) => room.roomTypeId),
  );
  const [adjustments] = useState<
    Record<string, Record<string, HotelSaleAdjustmentV1>>
  >(() =>
    Object.fromEntries(
      row.roomRates.map((r) => [
        r.roomTypeId,
        Object.fromEntries(
          (r.occupancyRates ?? [])
            .filter((rate) => rate.manualPricing)
            .map((rate) => [
              combinationKey(rate),
              rate.manualPricing!.adjustment,
            ]),
        ),
      ]),
    ),
  );
  const [roomTypeDialogOpen, setRoomTypeDialogOpen] = useState(false);
  const [roomTypeName, setRoomTypeName] = useState('');
  const [addingRoomType, setAddingRoomType] = useState(false);
  const [roomTypeError, setRoomTypeError] = useState('');
  const [savedTotalMode] = useState(() => hotelHasStayTotals(row));
  const totalMode = packageTotalMode ?? savedTotalMode;
  const [totalPrices, setTotalPrices] = useState<Record<string, TotalPrices>>(
    () =>
      Object.fromEntries(
        row.roomRates.map((room) => [
          room.roomTypeId,
          Object.fromEntries(
            (room.occupancyRates ?? [])
              .filter((rate) => rate.amountBasis === 'PERSON_STAY')
              .map((rate) => [rate.composition, rate.amount]),
          ),
        ]),
      ),
  );
  const imported = row.roomRates.some((r) =>
    r.occupancyRates?.some(
      (p) => !p.manualPricing && p.amountBasis !== 'PERSON_STAY',
    ),
  );
  function update(
    nextCombinations = roomCombinations,
    nextBases = bases,
    nextAdjustments = adjustments,
    roomIds = selectedRooms,
    useTotals = totalMode,
    prices = totalPrices,
  ) {
    setCopyFeedback({});
    const rooms: ManualRoom[] = [];
    let valid = true;
    for (const room of allRooms) {
      if (!roomIds.includes(room.roomTypeId)) continue;
      if (!useTotals && !nextBases[room.roomTypeId]) {
        valid = false;
        continue;
      }
      const rates = useTotals
        ? buildStayTotals(
            prices[room.roomTypeId] ?? {},
            row.currency,
            checkIn,
            checkOut,
          )
        : buildManualRates(
            combinationsFor(room.roomTypeId, nextCombinations),
            nextBases[room.roomTypeId]!,
            row.currency,
            checkIn,
            checkOut,
            nextAdjustments[room.roomTypeId],
          );
      if (!rates) {
        valid = false;
        continue;
      }
      rooms.push({
        ...room,
        factor: '1',
        maxAdults: String(Math.max(...rates.map((r) => r.adults))),
        maxChildren2To6: String(
          useTotals
            ? Number(rates.some((r) => r.composition === 'CHD NB'))
            : Math.max(...rates.map((r) => r.childAges.length)),
        ),
        maxChildren6To12: useTotals
          ? String(Number(rates.some((r) => r.composition === 'CHD WB')))
          : '0',
        maxInfants: '0',
        occupancyRates: rates.map((rate) => {
          const previous = room.occupancyRates?.[0];
          return {
            ...rate,
            board: previous?.board ?? rate.board,
            ...(previous?.exactStay && previous.amountBasis !== 'PERSON_STAY'
              ? { exactStay: true as const }
              : {}),
          };
        }),
      });
    }
    onValidityChange(valid && rooms.length > 0);
    // Incomplete form remains invalid, never silently persists older prices.
    onChange({ selected: true, base: '1', roomRates: rooms });
  }
  const synchronize = useEffectEvent(() => {
    if (!imported || totalMode) update();
  });
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) synchronize();
    });
    return () => {
      active = false;
    };
  }, [checkIn, checkOut, row.currency, totalMode]);
  function changeCombination(
    roomId: string,
    index: number,
    patch: Partial<Combination>,
  ) {
    const next = combinationsFor(roomId).map((c, i) =>
      i === index
        ? {
            ...c,
            ...patch,
            ...(patch.adults !== undefined ||
            (patch.childAges !== undefined &&
              !(c.adults === 0 && patch.childAges.length === 1))
              ? { label: '' }
              : {}),
          }
        : c,
    );
    const values = { ...roomCombinations, [roomId]: next };
    setRoomCombinations(values);
    update(values);
  }
  const countOptions = (max: number, min = 0) =>
    Array.from({ length: max - min + 1 }, (_, i) => ({
      id: String(i + min),
      name: String(i + min),
    }));
  async function submitRoomType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onAddRoomType || addingRoomType || disabled) return;
    setRoomTypeError('');
    setAddingRoomType(true);
    try {
      const added = await onAddRoomType(row.hotel.id, roomTypeName);
      if (!allRooms.length) setSelectedRooms([added.id]);
      setRoomTypeName('');
      setRoomTypeDialogOpen(false);
    } catch (cause) {
      setRoomTypeError(
        cause instanceof Error ? cause.message : 'افزودن نوع اتاق انجام نشد.',
      );
    } finally {
      setAddingRoomType(false);
    }
  }
  if (imported)
    return (
      <div role="status">
        این هتل نرخ اکسل دارد؛ برای حفظ نرخ‌های واردشده از ویرایش بستهٔ موجود
        استفاده کنید.
      </div>
    );
  return (
    <article className={styles.panel}>
      <div className={styles.hotelHeader}>
        <h2>
          <bdi>{hotelRateDisplayName(row.hotel)}</bdi>
        </h2>
        <div className={styles.hotelActions}>
          {canAddRoomType && onAddRoomType ? (
            <button
              className={styles.addRoomType}
              type="button"
              disabled={disabled}
              onClick={() => {
                setRoomTypeError('');
                setRoomTypeDialogOpen(true);
              }}
            >
              افزودن نوع اتاق
            </button>
          ) : null}
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onValidityChange(true);
              onChange({ selected: false });
            }}
          >
            <Trash2 aria-hidden="true" className="inline size-4" /> حذف هتل
          </button>
        </div>
      </div>
      <div className={styles.hotelSettings}>
        {row.broker && (
          <Lookup
            kind="brokers"
            label="کارگزار هتل"
            value={row.broker}
            onChange={(broker) => onChange({ broker })}
          />
        )}
        <Choice
          label="ارز نرخ هتل"
          value={row.currency}
          onChange={(currency) => {
            onValidityChange(false);
            onChange({ currency });
          }}
          options={[
            { id: 'EUR', name: 'EUR' },
            { id: 'USD', name: 'USD' },
            { id: 'IRR', name: 'IRR' },
          ]}
        />
      </div>
      <div className={totalMode ? styles.totalRooms : styles.roomPairs}>
        <div
          className={styles.hotelChoices}
          aria-label={`نوع اتاق‌های ${hotelRateDisplayName(row.hotel)}`}
        >
          {allRooms.map((room) => (
            <label key={room.roomTypeId}>
              <input
                type="checkbox"
                aria-label={`انتخاب نوع اتاق ${room.roomTypeName}`}
                checked={selectedRooms.includes(room.roomTypeId)}
                disabled={disabled}
                onChange={(event) => {
                  const next = event.target.checked
                    ? [...selectedRooms, room.roomTypeId]
                    : selectedRooms.filter((id) => id !== room.roomTypeId);
                  setSelectedRooms(next);
                  update(roomCombinations, bases, adjustments, next);
                }}
              />
              {room.roomTypeName}
            </label>
          ))}
        </div>
        {allRooms
          .filter((room) => selectedRooms.includes(room.roomTypeId))
          .map((room) => {
            if (totalMode)
              return (
                <section key={room.roomTypeId} className={styles.roomCard}>
                  <h3>{room.roomTypeName}</h3>
                  <p className="text-sm text-muted-foreground">
                    مبلغ هر نفر برای کل اقامت
                  </p>
                  <div className={styles.totalPrices} dir="ltr">
                    {totalColumns.map((column) => (
                      <label key={column}>
                        {column}
                        <Input
                          inputMode="decimal"
                          aria-label={column + ' ' + room.roomTypeName}
                          disabled={disabled}
                          value={totalPrices[room.roomTypeId]?.[column] ?? ''}
                          onChange={(event) => {
                            const next = {
                              ...totalPrices,
                              [room.roomTypeId]: {
                                ...totalPrices[room.roomTypeId],
                                [column]: event.target.value,
                              },
                            };
                            setTotalPrices(next);
                            update(
                              roomCombinations,
                              bases,
                              adjustments,
                              selectedRooms,
                              true,
                              next,
                            );
                          }}
                        />
                      </label>
                    ))}
                  </div>
                </section>
              );
            const combinations = combinationsFor(room.roomTypeId);
            const rates = buildManualRates(
              combinations,
              bases[room.roomTypeId] ?? '',
              row.currency,
              checkIn,
              checkOut,
              adjustments[room.roomTypeId],
            );
            return (
              <div
                key={room.roomTypeId}
                className={styles.roomPair}
                data-room-type={room.roomTypeId}
              >
                <section className={styles.roomCard}>
                  <div className={styles.roomHeader}>
                    <h3>{room.roomTypeName}</h3>
                    <label className={styles.baseField}>
                      {combinations.some(
                        (c) => c.amountBasis === 'PERSON_NIGHT',
                      )
                        ? 'قیمت پایهٔ هر نفر / هر شب'
                        : 'قیمت پایهٔ اتاق / هر شب'}
                      <input
                        aria-label={`قیمت پایه ${room.roomTypeName}`}
                        inputMode="decimal"
                        value={bases[room.roomTypeId] ?? ''}
                        onChange={(e) => {
                          const next = {
                            ...bases,
                            [room.roomTypeId]: e.target.value,
                          };
                          setBases(next);
                          update(roomCombinations, next);
                        }}
                      />
                    </label>
                  </div>
                  <div className={styles.tableScroll}>
                    <table
                      className={styles.priceTable}
                      aria-label={`قیمت ترکیب‌های ${room.roomTypeName}`}
                    >
                      <thead>
                        <tr>
                          <th>ترکیب</th>
                          <th>
                            {combinations.some(
                              (c) => c.amountBasis === 'PERSON_NIGHT',
                            )
                              ? 'قیمت خرید هر نفر / هر شب'
                              : 'قیمت خرید کل اتاق / هر شب'}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {combinations.map((combination) => {
                          const key = `${room.roomTypeId}:${combination.id}`;
                          const calculated = calculateManualHotelPrices(
                            bases[room.roomTypeId] ?? '',
                            combination.coefficient,
                            row.currency,
                            adjustments[room.roomTypeId]?.[
                              combinationKey(combination)
                            ] ?? { kind: 'AMOUNT', value: '0' },
                          );
                          return (
                            <tr key={key}>
                              <td>
                                <bdi
                                  dir={
                                    /[A-Za-z]/.test(
                                      combinationName(combination),
                                    )
                                      ? 'ltr'
                                      : 'rtl'
                                  }
                                  className={
                                    /[A-Za-z]/.test(
                                      combinationName(combination),
                                    )
                                      ? styles.ltrComposition
                                      : undefined
                                  }
                                >
                                  {combinationName(combination)}
                                </bdi>
                                {combination.childAges.map((a, i) => (
                                  <small key={i}>
                                    {' '}
                                    / {a.min} تا کمتر از {a.maxExclusive}
                                  </small>
                                ))}
                              </td>
                              <td dir="ltr">
                                {calculated?.purchase ?? '—'}{' '}
                                <small>{row.currency}</small>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {bases[room.roomTypeId] && checkIn && checkOut && !rates && (
                    <p role="alert">
                      قیمت پایه، ضریب، ردهٔ سنی یا بازهٔ اقامت این اتاق معتبر
                      نیست؛ ثبت بسته تا اصلاح آن انجام نمی‌شود.
                    </p>
                  )}
                </section>
                <section className={styles.roomCoefficients}>
                  <h4>
                    <span>جدول ضرایب هتل</span>
                    {' · '}
                    {room.roomTypeName}
                  </h4>
                  <div className={styles.tableScroll}>
                    <table
                      className={styles.roomCoefficientTable}
                      aria-label={`جدول ضرایب هتل ${room.roomTypeName}`}
                    >
                      <thead>
                        <tr>
                          <th>ترکیب اتاق</th>
                          <th>ضریب</th>
                          <th>عملیات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {combinations.map((combination, index) => (
                          <tr key={combination.id}>
                            <td>
                              <bdi
                                dir={
                                  /[A-Za-z]/.test(combinationName(combination))
                                    ? 'ltr'
                                    : 'rtl'
                                }
                                className={
                                  /[A-Za-z]/.test(combinationName(combination))
                                    ? styles.ltrComposition
                                    : undefined
                                }
                              >
                                {combinationName(combination)}
                              </bdi>
                              <details className={styles.compositionDetails}>
                                <summary>ترکیب اتاق</summary>
                                <label>
                                  بزرگسال
                                  <Choice
                                    label="تعداد بزرگسال ترکیب"
                                    value={String(combination.adults)}
                                    onChange={(n) =>
                                      changeCombination(
                                        room.roomTypeId,
                                        index,
                                        {
                                          adults: Number(n),
                                        },
                                      )
                                    }
                                    options={countOptions(20)}
                                  />
                                </label>
                                <label>
                                  کودک
                                  <Choice
                                    label="تعداد کودک ترکیب"
                                    value={String(combination.childAges.length)}
                                    onChange={(n) =>
                                      changeCombination(
                                        room.roomTypeId,
                                        index,
                                        {
                                          childAges: Array.from(
                                            { length: Number(n) },
                                            (_, i) =>
                                              combination.childAges[i] ?? {
                                                min: 6,
                                                maxExclusive: 12,
                                              },
                                          ),
                                        },
                                      )
                                    }
                                    options={countOptions(10)}
                                  />
                                </label>
                                {combination.adults === 0 &&
                                  combination.childAges.length === 1 && (
                                    <Choice
                                      label="نوع تخت کودک"
                                      value={
                                        hotelChildBed(
                                          combinationName(combination),
                                        ) ?? 'WITH_BED'
                                      }
                                      options={[
                                        { id: 'WITH_BED', name: 'کودک با تخت' },
                                        {
                                          id: 'WITHOUT_BED',
                                          name: 'کودک بدون تخت',
                                        },
                                      ]}
                                      onChange={(bed) =>
                                        changeCombination(
                                          room.roomTypeId,
                                          index,
                                          {
                                            label:
                                              bed === 'WITHOUT_BED'
                                                ? 'کودک بدون تخت'
                                                : 'کودک با تخت',
                                          },
                                        )
                                      }
                                    />
                                  )}
                                <span>ردهٔ سنی هر کودک</span>
                                {combination.childAges.map((age, i) => (
                                  <div key={i} className={styles.childRange}>
                                    <span>کودک {i + 1}</span>
                                    <Choice
                                      label="رده سنی کودک"
                                      value={`${age.min}-${age.maxExclusive}`}
                                      options={[
                                        { id: '2-6', name: '۲ تا ۶ سال' },
                                        { id: '6-12', name: '۶ تا ۱۲ سال' },
                                        ...(!(
                                          (age.min === 2 &&
                                            age.maxExclusive === 6) ||
                                          (age.min === 6 &&
                                            age.maxExclusive === 12)
                                        )
                                          ? [
                                              {
                                                id: `${age.min}-${age.maxExclusive}`,
                                                name: `${age.min} تا کمتر از ${age.maxExclusive} (ثبت‌شده)`,
                                              },
                                            ]
                                          : []),
                                      ]}
                                      onChange={(value) => {
                                        const [min, maxExclusive] = value
                                          .split('-')
                                          .map(Number);
                                        changeCombination(
                                          room.roomTypeId,
                                          index,
                                          {
                                            childAges:
                                              combination.childAges.map(
                                                (a, j) =>
                                                  j === i
                                                    ? {
                                                        min: min!,
                                                        maxExclusive:
                                                          maxExclusive!,
                                                      }
                                                    : a,
                                              ),
                                          },
                                        );
                                      }}
                                    />
                                  </div>
                                ))}
                              </details>
                            </td>
                            <td>
                              <input
                                aria-label={
                                  combination.adults === 3 &&
                                  !combination.childAges.length
                                    ? 'ضریب تخت اضافه'
                                    : 'ضریب ترکیب اتاق'
                                }
                                inputMode="decimal"
                                readOnly={combination.perPersonDouble}
                                value={combination.coefficient}
                                onChange={(e) =>
                                  changeCombination(room.roomTypeId, index, {
                                    coefficient: e.target.value,
                                  })
                                }
                              />
                              {combination.adults === 3 &&
                                !combination.childAges.length && (
                                  <small className="block">
                                    ضریب کل اتاق دوتخته با تخت اضافه
                                  </small>
                                )}
                            </td>
                            <td>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = combinations.filter(
                                    (_, i) => i !== index,
                                  );
                                  const values = {
                                    ...roomCombinations,
                                    [room.roomTypeId]: next,
                                  };
                                  setRoomCombinations(values);
                                  update(values);
                                }}
                              >
                                حذف ردیف
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={3}>
                            <button
                              type="button"
                              disabled={combinations.length >= 100}
                              onClick={() => {
                                const next = [
                                  ...combinations,
                                  {
                                    id: crypto.randomUUID(),
                                    label: '',
                                    adults: 2,
                                    childAges: [],
                                    coefficient: '',
                                    ...(combinations.every((c) => c.amountBasis)
                                      ? { amountBasis: 'PERSON_NIGHT' as const }
                                      : {}),
                                  },
                                ];
                                const values = {
                                  ...roomCombinations,
                                  [room.roomTypeId]: next,
                                };
                                setRoomCombinations(values);
                                update(values);
                              }}
                            >
                              افزودن ردیف
                            </button>
                            {onCopy && (
                              <button
                                type="button"
                                disabled={disabled || !!copying}
                                title="ذخیرهٔ ضرایب این هتل و نوع اتاق برای بسته‌های بعدی"
                                onClick={() => void copy(room.roomTypeId)}
                              >
                                {copying === room.roomTypeId
                                  ? 'در حال کپی…'
                                  : 'کپی'}
                              </button>
                            )}
                            {copyFeedback[room.roomTypeId]?.message && (
                              <p
                                role={
                                  copyFeedback[room.roomTypeId]!.error
                                    ? 'alert'
                                    : 'status'
                                }
                              >
                                {copyFeedback[room.roomTypeId]!.message}
                              </p>
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </section>
              </div>
            );
          })}
      </div>
      {!allRooms.length && (
        <p role="alert">برای این هتل ابتدا نوع اتاق را اضافه کنید.</p>
      )}
      <Dialog
        open={roomTypeDialogOpen}
        onOpenChange={(open) => {
          if (!addingRoomType) setRoomTypeDialogOpen(open);
        }}
      >
        <DialogContent dir="rtl">
          <div className={styles.roomTypeDialogHeader}>
            <DialogTitle>افزودن نوع اتاق به هتل</DialogTitle>
            <DialogClose asChild>
              <button type="button" disabled={addingRoomType}>
                بستن
              </button>
            </DialogClose>
          </div>
          <DialogDescription>
            نوع اتاق جدید در اطلاعات پایه تعریف و به این هتل وصل می‌شود. بعد
            می‌توانید ظرفیت و نرخ آن را در همین بسته ثبت کنید.
          </DialogDescription>
          <form className={styles.roomTypeForm} onSubmit={submitRoomType}>
            <label htmlFor={`room-type-name-${row.hotel.id}`}>
              نام نوع اتاق
            </label>
            <Input
              id={`room-type-name-${row.hotel.id}`}
              autoFocus
              maxLength={160}
              required
              value={roomTypeName}
              disabled={addingRoomType}
              onChange={(event) => setRoomTypeName(event.target.value)}
            />
            {roomTypeError ? <p role="alert">{roomTypeError}</p> : null}
            <button
              className={styles.addRoomType}
              type="submit"
              disabled={addingRoomType || disabled || !roomTypeName.trim()}
            >
              {addingRoomType ? 'در حال افزودن…' : 'ثبت و اتصال به هتل'}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </article>
  );
}
