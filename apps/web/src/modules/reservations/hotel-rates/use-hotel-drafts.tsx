'use client';
import {
  useState,
  useEffect,
  useEffectEvent,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { validHotelRateWindow } from '@nora/contracts';
import { rateRequest } from './controls';
import type { GridRow } from './packs-workspace';

type Content = Pick<
  GridRow,
  'currency' | 'base' | 'broker' | 'factors' | 'roomRates'
>;
type Entry = { hotelId: string; version: number; content: Content };
type Editor = {
  enabled: boolean;
  branchId: string;
  cityId: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  mode: string;
  generation: number;
  rows: GridRow[];
  setRows: Dispatch<SetStateAction<GridRow[]>>;
  validity: Record<string, boolean>;
  setValidity: Dispatch<SetStateAction<Record<string, boolean>>>;
  ready: boolean;
  busy: boolean;
};

// PostgreSQL JSONB can reorder object keys on reload.
function snapshot(content: Content) {
  return JSON.stringify(content, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}

export function hotelDraftContent({
  currency,
  broker,
  base,
  factors,
  roomRates,
}: GridRow): Content {
  return { currency, broker, base, factors, roomRates };
}

export function restoreHotelDraft(row: GridRow, draft: Entry): GridRow {
  if (row.hotel.id !== draft.hotelId || !row.inCityList) return row;
  const saved = new Map(
    draft.content.roomRates.map((room) => [room.roomTypeId, room]),
  );
  const roomRates = row.roomRates.map(
    (room) => saved.get(room.roomTypeId) ?? room,
  );
  return { ...row, ...draft.content, selected: true, roomRates };
}

export function useHotelDrafts({
  enabled,
  branchId,
  cityId,
  checkIn,
  checkOut,
  nights,
  mode,
  generation,
  rows,
  setRows,
  validity,
  setValidity,
  ready,
  busy,
}: Editor) {
  const valid =
    enabled &&
    branchId &&
    cityId &&
    Number.isSafeInteger(nights) &&
    nights > 0 &&
    nights <= 365 &&
    checkOut &&
    (mode === 'flexible'
      ? validHotelRateWindow(checkIn, checkOut, nights)
      : Date.parse(checkOut) - Date.parse(checkIn) === nights * 86400000);
  const scope = valid
    ? JSON.stringify({ branchId, cityId, checkIn, checkOut, nights, mode })
    : '';
  const [loaded, setLoaded] = useState<{
    scope: string;
    generation: number;
    items: Record<string, Entry>;
  }>({ scope: '', generation: -1, items: {} });
  const [keys, setKeys] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState('');
  const [failure, setFailure] = useState('');
  const [note, setNote] = useState('');
  const [retry, setRetry] = useState(0);
  const [removed, setRemoved] = useState<Record<string, boolean>>({});
  const current = loaded.scope === scope && loaded.generation === generation;
  const restore = useEffectEvent((entries: Entry[]) => {
    const items: Record<string, Entry> = Object.fromEntries(
      entries.map((entry) => [entry.hotelId, entry]),
    );
    const eligible = (row: GridRow) =>
      row.inCityList &&
      (!row.selected ||
        (!row.roomRates.some((room) => room.occupancyRates?.length) &&
          !validity[row.hotel.id]));
    const recovered = rows.filter(
      (row) => eligible(row) && items[row.hotel.id],
    );
    const ids = new Set(recovered.map((row) => row.hotel.id));
    setLoaded({ scope, generation, items });
    setRemoved({});
    setFailure('');
    setNote(
      recovered.length
        ? 'نرخ موقت ' +
            recovered.length.toLocaleString('fa-IR') +
            ' هتل بازیابی شد. برای ساخت بسته، ثبت نهایی را بزنید.'
        : '',
    );
    if (!ids.size) return;
    setRows((old) =>
      old.map((row) =>
        ids.has(row.hotel.id) && eligible(row)
          ? restoreHotelDraft(row, items[row.hotel.id]!)
          : row,
      ),
    );
    setValidity((old) => ({
      ...old,
      ...Object.fromEntries([...ids].map((id) => [id, false])),
    }));
    setKeys((old) => ({
      ...old,
      ...Object.fromEntries([...ids].map((id) => [id, (old[id] ?? 0) + 1])),
    }));
  });
  useEffect(() => {
    if (!scope || !ready) return;
    const controller = new AbortController();
    const search = new URLSearchParams({
      ...JSON.parse(scope),
      nights: String(nights),
    });
    void rateRequest<{ data: Entry[] }>('/hotel-drafts?' + search, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) restore(result.data);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setFailure('دریافت پیش‌نویس‌ها انجام نشد.');
      });
    return () => controller.abort();
  }, [scope, ready, generation, retry, nights]);

  async function save(row: GridRow) {
    const hotelId = row.hotel.id;
    if (!current || saving || !scope || busy) return;
    if (
      !validity[hotelId] ||
      !row.inCityList ||
      !row.roomRates.some((room) => room.occupancyRates?.length)
    ) {
      setNote(
        'برای ثبت، قیمت اتاق‌های انتخاب‌شدهٔ ' +
          row.hotel.name +
          ' را کامل کنید.',
      );
      return;
    }
    const content = hotelDraftContent(row);
    setSaving(hotelId);
    setNote('');
    try {
      const result = await rateRequest<{ data: { version: number } }>(
        '/hotel-drafts',
        {
          method: 'POST',
          body: JSON.stringify({
            ...JSON.parse(scope),
            hotelId,
            content,
            expectedVersion: loaded.items[hotelId]?.version ?? 0,
          }),
        },
      );
      setLoaded((old) => ({
        ...old,
        items: {
          ...old.items,
          [hotelId]: { hotelId, version: result.data.version, content },
        },
      }));
      setRemoved((old) => ({ ...old, [hotelId]: false }));
      setNote('نرخ ' + row.hotel.name + ' روی سرور ذخیره شد.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'ثبت موقت ناموفق بود.');
    } finally {
      setSaving('');
    }
  }
  return {
    keys,
    saving: !!saving,
    markRemoved: (id: string) => setRemoved((old) => ({ ...old, [id]: true })),
    message: enabled && scope && (
      <div role="status" className="my-2 text-sm">
        {failure ? (
          <>
            {failure}{' '}
            <button
              type="button"
              onClick={() => {
                setFailure('');
                setRetry((x) => x + 1);
              }}
            >
              تلاش دوباره
            </button>
          </>
        ) : !current ? (
          'در حال بررسی نرخ‌های ذخیره‌شده…'
        ) : (
          note
        )}
      </div>
    ),
    control: (id: string) => {
      if (!enabled) return null;
      const row = rows.find((item) => item.hotel.id === id);
      if (!row) return null;
      const draft = current && loaded.items[id];
      const saved =
        draft &&
        !removed[id] &&
        validity[id] &&
        snapshot(hotelDraftContent(row)) === snapshot(draft.content);
      return (
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            className="shrink-0 whitespace-nowrap rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50"
            aria-label={'ثبت موقت ' + row.hotel.name}
            disabled={!scope || !current || !!saving || busy || !!failure}
            onClick={() => void save(row)}
          >
            {saving === id ? 'در حال ثبت…' : 'ثبت موقت'}
          </button>
          {!scope ? (
            <span className="truncate" title="تاریخ و تعداد شب را کامل کنید.">
              تاریخ و تعداد شب را کامل کنید.
            </span>
          ) : saved ? (
            <span className="text-emerald-700">ثبت موقت شد</span>
          ) : (
            draft && (
              <button
                type="button"
                disabled={!!saving || busy}
                onClick={() => {
                  if (
                    !window.confirm(
                      'نرخ ذخیره‌شده جایگزین ورودی فعلی این هتل شود؟',
                    )
                  )
                    return;
                  setRows((old) =>
                    old.map((item) =>
                      item.hotel.id === id
                        ? restoreHotelDraft(item, draft)
                        : item,
                    ),
                  );
                  setKeys((old) => ({ ...old, [id]: (old[id] ?? 0) + 1 }));
                  setRemoved((old) => ({ ...old, [id]: false }));
                }}
              >
                بازیابی نرخ ثبت‌شده
              </button>
            )
          )}
        </div>
      );
    },
  };
}
