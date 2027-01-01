import { tourHotelCheckIn } from '../travel/tours';
import type { PackageTourCostGridV1, PackagePublishedSaleV1 } from './index';
import {
  buildHotelOnlyPackageCompositions,
  packageRoomCode,
  packageRoomIdentity,
} from './room-compositions';
import { publishedSaleTotals } from './published-sale-quote';
import { tourStayPeriods } from '../travel/tours';
import {
  hotelStayPriceKinds,
  hotelStayPriceChildAges,
  hotelStayPriceAdults,
  type HotelStayPriceKind,
} from './combined-hotel-rate-packs';

/** Only room identities and selected fares cross departure boundaries. */
export interface HotelPairSourceV1 {
  id: string;
  tourDepartureId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  publicationVersion: number | null;
  pairs: {
    rooms: [
      { hotelId: string; roomTypeId: string },
      { hotelId: string; roomTypeId: string },
    ];
    kinds: HotelStayPriceKind[];
  }[];
}

export interface CombinedHotelPackageV1 {
  /** Draft only, once on the first selected pair. Option key + kind index -> person sale. */
  staySales?: Record<string, string>;
  id: string;
  hotelGroupId?: string;
  rooms: { rateId: string; roomCode: string }[];
  registeredRate?: { packId: string; version: number; rateId: string };
  /** Override per person for registered person rates, otherwise per combination. */
  sales?: undefined | { currencyCode: string; amount: string }[];
}
export interface CombinedHotelStayV1 {
  hotelId: string;
  hotelName: string;
  cityId: string;
  cityName?: string;
  checkIn: string;
  checkOut: string;
  roomTypeId: string;
  roomTypeName: string;
  roomCode: string;
}
export interface CombinedHotelQuoteV1 {
  definition: CombinedHotelPackageV1;
  roomCode: string;
  stays: CombinedHotelStayV1[];
  purchase: { currencyCode: string; amount: string }[];
  prices: { currencyCode: string; amount: string }[];
  /** Source-currency sale per person, before aggregating occupants or converting. */
  personSale?: { currencyCode: string; amount: string }[];
  kind?: HotelStayPriceKind;
}
export interface IndependentStayOption extends Omit<
  CombinedHotelStayV1,
  'roomCode'
> {
  key: string;
  rowId: string;
  currencyCode: string;
  prices: Partial<Record<HotelStayPriceKind, string>>;
}
export function independentPairRates(
  a: IndependentStayOption,
  b: IndependentStayOption,
): RegisteredCombinedHotelRatesV1['rates'] {
  if (a.currencyCode !== b.currencyCode || a.checkOut !== b.checkIn) return [];
  const hotelGroupId = a.key + b.key;
  return hotelStayPriceKinds.flatMap((kind, i) => {
    const first = a.prices[kind],
      second = b.prices[kind];
    if (
      !first ||
      !second ||
      (!['DBL', 'SNG'].includes(kind) && (!a.prices.DBL || !b.prices.DBL))
    )
      return [];
    const currencyCode = a.currencyCode;
    const total = publishedSaleTotals([
      {
        prices: [
          { currencyCode, amount: first },
          { currencyCode, amount: second },
        ],
      },
    ])[0]!.amount;
    return [
      {
        id: hotelGroupId + i,
        hotelGroupId,
        kind,
        currencyCode,
        total,
        stays: [a, b].map(
          ({
            hotelId,
            hotelName,
            cityId,
            cityName,
            checkIn,
            checkOut,
            roomTypeId,
            roomTypeName,
          }) => ({
            hotelId,
            hotelName,
            cityId,
            ...(cityName ? { cityName } : {}),
            checkIn,
            checkOut,
            roomTypeId,
            roomTypeName,
            roomCode: packageRoomCode({
              roomTypeId,
              adults: hotelStayPriceAdults[kind],
              childAges: hotelStayPriceChildAges(kind),
              board: '',
            }),
          }),
        ),
      },
    ];
  });
}
export interface RegisteredCombinedHotelRatesV1 {
  independent?: [IndependentStayOption[], IndependentStayOption[]];
  version: number;
  rates: {
    id: string;
    stays: CombinedHotelStayV1[];
    currencyCode: string;
    total: string;
    kind?: HotelStayPriceKind;
    hotelGroupId?: string;
  }[];
}

export function registeredCombinedHotelDefinitions(
  batch: PackageTourCostGridV1['purchaseBatches'][number],
): CombinedHotelPackageV1[] {
  const source = batch.registeredHotelRates;
  return (
    source?.rates.map(({ id }) => ({
      id,
      rooms: [],
      registeredRate: { packId: batch.id, version: source.version, rateId: id },
    })) ?? []
  );
}

function quoteRegisteredHotelRates(
  grid: PackageTourCostGridV1,
  input: readonly CombinedHotelPackageV1[],
): CombinedHotelQuoteV1[] {
  const packId = input[0]?.registeredRate?.packId;
  const source = grid.purchaseBatches.find(
    (batch) => batch.id === packId,
  )?.registeredHotelRates;
  if (!source) throw Error('بستهٔ نرخ ترکیبی برای این نوبت معتبر نیست.');
  const byId = new Map(source.rates.map((rate) => [rate.id, rate]));
  const sources = new Map<string, CombinedHotelPackageV1['rooms']>();
  if (source.independent) {
    const [first, second] = source.independent;
    const overrides = input[0]?.staySales;
    if (overrides !== undefined) {
      const byKey = new Map([...first, ...second].map((o) => [o.key, o]));
      if (
        !overrides ||
        typeof overrides !== 'object' ||
        Array.isArray(overrides) ||
        Object.entries(overrides).some(([id, amount]) => {
          const option = byKey.get(id.slice(0, 20));
          const kind = hotelStayPriceKinds[Number(id.slice(20))];
          return (
            !/^[a-f0-9]{20}[0-4]$/.test(id) ||
            !option ||
            !kind ||
            option.prices[kind] === undefined ||
            typeof amount !== 'string' ||
            !(
              option.currencyCode === 'IRR'
                ? /^\d{1,15}$/
                : /^\d{1,15}(?:\.\d{1,2})?$/
            ).test(amount)
          );
        })
      )
        throw Error('قیمت فروش هتل‌های هر مقصد را بررسی کنید.');
    }
    for (const id of new Set(input.map((item) => item?.id?.slice(0, 40)))) {
      const a = first.find((o) => o.key === id?.slice(0, 20)),
        b = second.find((o) => o.key === id?.slice(20));
      if (!a || !b) continue;
      for (const rate of independentPairRates(a, b)) {
        byId.set(rate.id, rate);
        sources.set(
          rate.id,
          rate.stays.map((stay, i) => ({
            rateId: i ? b.rowId : a.rowId,
            roomCode: stay.roomCode,
          })),
        );
      }
    }
  }
  const used = new Set<string>();
  const selectedRates = input.map((definition) => {
    const ref = definition?.registeredRate;
    const rate = ref && byId.get(ref.rateId);
    if (
      !ref ||
      ref.packId !== packId ||
      ref.version !== source.version ||
      !rate ||
      definition.id !== rate.id ||
      used.has(rate.id) ||
      !Array.isArray(definition.rooms) ||
      (!sources.has(rate.id) && definition.rooms.length)
    )
      throw Error('بستهٔ نرخ ترکیبی تغییر کرده است. آن را دوباره انتخاب کنید.');
    used.add(rate.id);
    const purchase = [{ currencyCode: rate.currencyCode, amount: rate.total }];
    const sales = definition.sales;
    if (
      sales !== undefined &&
      (!Array.isArray(sales) ||
        sales.length !== 1 ||
        sales[0]?.currencyCode !== rate.currencyCode ||
        typeof sales[0].amount !== 'string' ||
        !/^\d{1,15}(?:\.\d{1,2})?$/.test(sales[0].amount) ||
        (rate.kind &&
          rate.currencyCode === 'IRR' &&
          !/^\d+$/.test(sales[0].amount)))
    )
      throw Error('قیمت مشترک و ارز ترکیب را بررسی کنید.');
    return {
      definition: sources.has(rate.id)
        ? { ...definition, rooms: sources.get(rate.id)! }
        : definition,
      rate,
      purchase,
      sale: sales ?? purchase,
    };
  });
  const doubles = new Map(
    selectedRates
      .filter(({ rate }) => rate.kind === 'DBL')
      .map((item) => [item.rate.hotelGroupId, item]),
  );
  return selectedRates.map(({ definition, rate, purchase, sale }) => {
    const double = doubles.get(rate.hotelGroupId);
    if (rate.kind && rate.kind !== 'DBL' && rate.kind !== 'SNG' && !double)
      throw Error(
        'برای نرخ بزرگسال اضافه یا کودک، نرخ دو تختهٔ همین ترکیب را هم انتخاب کنید.',
      );
    const total = (key: 'purchase' | 'sale', part: typeof purchase) => {
      if (rate.kind === 'DBL')
        return publishedSaleTotals([{ prices: part }, { prices: part }]);
      if (rate.kind === 'EXT ADL')
        return publishedSaleTotals([
          { prices: double![key] },
          { prices: double![key] },
          { prices: part },
        ]);
      return part;
    };
    return {
      definition: rate.hotelGroupId
        ? { ...definition, hotelGroupId: rate.hotelGroupId }
        : definition,
      roomCode: JSON.stringify({
        combined: 1,
        id: rate.id,
        identity: rate.stays[0]!.roomCode,
      }),
      stays: rate.stays,
      purchase: total('purchase', purchase),
      prices: total('sale', sale),
      ...(rate.kind ? { kind: rate.kind, personSale: sale } : {}),
    };
  });
}

export function combinedHotelOptions(
  grid: PackageTourCostGridV1,
  index: number,
) {
  const stay = tourStayPeriods(
    grid.tour.package,
    tourHotelCheckIn(grid.tour),
    grid.tour.endsOn,
    grid.tour.outbound?.destinationId,
  )[index];
  if (!stay) return [];
  return grid.purchaseBatches
    .filter(
      (b) =>
        b.cityId === stay.cityId &&
        b.branchId === grid.tour.branchId &&
        b.checkIn <= stay.checkIn &&
        (b.method === 'CHECK_IN'
          ? b.checkOut > stay.checkIn
          : b.checkOut >= stay.checkOut),
    )
    .flatMap((b) =>
      b.rows.map((row) => ({
        row,
        stay,
        prices: buildHotelOnlyPackageCompositions({
          includeChildSupplements: false,
          row,
          checkIn: stay.checkIn,
          checkOut: stay.checkOut,
          currencyCode: b.currencyCode,
          calculation: {
            adjustment: { direction: 'increase', mode: 'percent', value: '0' },
            adultFlight: { amount: '0', currencyCode: b.currencyCode },
            childFlight: { amount: '0', currencyCode: b.currencyCode },
            businessUplift: { amount: '0', currencyCode: b.currencyCode },
            businessCabin: false,
            commissionPercent: '0',
          },
        }),
      })),
    );
}
export function quoteCombinedHotels(
  grid: PackageTourCostGridV1,
  input: readonly CombinedHotelPackageV1[],
): CombinedHotelQuoteV1[] {
  if (Array.isArray(input) && input.some((item) => item?.registeredRate)) {
    if (!grid.tour.package.details?.isCombined || input.length > 500)
      throw Error('ترکیب‌های هتل معتبر نیستند.');
    return quoteRegisteredHotelRates(grid, input);
  }
  const periods = tourStayPeriods(
    grid.tour.package,
    tourHotelCheckIn(grid.tour),
    grid.tour.endsOn,
    grid.tour.outbound?.destinationId,
  );
  if (
    !grid.tour.package.details?.isCombined ||
    periods.length < 2 ||
    periods.at(-1)?.checkOut !== grid.tour.endsOn
  )
    throw Error('مقصدها و شب‌های تور ترکیبی را تکمیل کنید.');
  if (
    !Array.isArray(input) ||
    input.length > 50 ||
    input.some(
      (c) => !c || typeof c !== 'object' || typeof c.id !== 'string',
    ) ||
    new Set(input.map((c) => c.id)).size !== input.length
  )
    throw Error('ترکیب‌های هتل معتبر نیستند.');
  const optionsByStay = periods.map(
    (_, i) => new Map(combinedHotelOptions(grid, i).map((o) => [o.row.id, o])),
  );
  const groupSources = new Map<string, string>();
  const groupedFares = new Set<string>();
  return input.map((c: CombinedHotelPackageV1) => {
    if (
      !c ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(c.id) ||
      !Array.isArray(c.rooms) ||
      c.rooms.length !== periods.length
    )
      throw Error('برای هر مقصد یک هتل و تعرفه انتخاب کنید.');
    const selected = c.rooms.map(
      (room: CombinedHotelPackageV1['rooms'][number], i: number) => {
        if (
          !room ||
          typeof room.rateId !== 'string' ||
          typeof room.roomCode !== 'string'
        )
          throw Error('برای هر مقصد یک هتل و تعرفه انتخاب کنید.');
        const option = optionsByStay[i]!.get(room.rateId);
        const price = option?.prices.find((p) => p.roomCode === room.roomCode);
        const identity = packageRoomIdentity(room.roomCode);
        if (!option || !price || !identity)
          throw Error(
            'نرخ اتاق باید برای مقصد و تمام شب‌های همان اقامت موجود باشد.',
          );
        return { option, price, identity };
      },
    );
    if (c.hotelGroupId !== undefined) {
      if (
        typeof c.hotelGroupId !== 'string' ||
        !/^[a-zA-Z0-9-]{1,80}$/.test(c.hotelGroupId)
      )
        throw Error('شناسهٔ ترکیب هتل معتبر نیست.');
      const sources = JSON.stringify(c.rooms.map((room) => room.rateId));
      const previousSources = groupSources.get(c.hotelGroupId);
      if (previousSources !== undefined && previousSources !== sources)
        throw Error('هتل‌های همهٔ تعرفه‌های یک ترکیب باید یکسان باشند.');
      groupSources.set(c.hotelGroupId, sources);
      const fare = JSON.stringify(
        c.rooms.map((room) => [room.rateId, room.roomCode]),
      );
      if (groupedFares.has(fare))
        throw Error('این تعرفهٔ اتاق برای همین ترکیب هتل تکراری است.');
      groupedFares.add(fare);
    }
    const first = selected[0]!.identity;
    const bands = first.childAges.map((a) => ({ ...a }));
    for (const { identity } of selected) {
      if (
        identity.adults !== first.adults ||
        identity.childAges.length !== bands.length
      )
        throw Error('ترکیب نفرات اتاق‌ها در تمام مقصدها باید یکسان باشد.');
      identity.childAges.forEach((a, i) => {
        bands[i]!.min = Math.max(bands[i]!.min, a.min);
        bands[i]!.maxExclusive = Math.min(
          bands[i]!.maxExclusive,
          a.maxExclusive,
        );
      });
    }
    if (bands.some((a) => a.min >= a.maxExclusive))
      throw Error('رده سنی کودک در تعرفه‌های انتخاب‌شده مشترک نیست.');
    const purchase = publishedSaleTotals(
      selected.map(({ price }) => ({
        prices: price.currencyAmounts.map((p) => ({
          currencyCode: p.currencyCode,
          amount: p.sale,
        })),
      })),
    );
    if (
      c.sales !== undefined &&
      (!Array.isArray(c.sales) ||
        c.sales.length !== purchase.length ||
        new Set(c.sales.map((p) => p.currencyCode)).size !== purchase.length ||
        c.sales.some(
          (p) =>
            !purchase.some((v) => v.currencyCode === p.currencyCode) ||
            !/^\d{1,15}(?:\.\d{1,2})?$/.test(p.amount),
        ))
    )
      throw Error('قیمت مشترک و ارز ترکیب را بررسی کنید.');
    const prices =
      c.sales === undefined
        ? purchase
        : publishedSaleTotals([{ prices: c.sales }]);
    const roomCode = JSON.stringify({
      combined: 1,
      id: c.id,
      rooms: c.rooms,
      identity: packageRoomCode({ ...first, childAges: bands }),
    });
    if (roomCode.length > 2000) throw Error('ترکیب اتاق بیش از حد بزرگ است.');
    return {
      definition: c,
      roomCode,
      purchase,
      prices,
      stays: selected.map(({ option, price, identity }) => ({
        hotelId: option.row.hotelId,
        hotelName: option.row.hotelName,
        cityId: option.stay.cityId,
        checkIn: option.stay.checkIn,
        checkOut: option.stay.checkOut,
        roomTypeId: identity.roomTypeId,
        roomTypeName: price.roomTypeName,
        roomCode: price.roomCode,
      })),
    };
  });
}
export function combinedPublishedSale(
  quote: CombinedHotelQuoteV1,
  publicationId: string,
): PackagePublishedSaleV1 {
  const first = quote.stays[0]!;
  return {
    publicationId,
    hotelId: first.hotelId,
    hotelName: quote.stays.map((s) => s.hotelName).join(' / '),
    roomTypeName: quote.stays.map((s) => s.roomTypeName).join(' / '),
    roomCode: quote.roomCode,
    checkIn: first.checkIn,
    checkOut: first.checkOut,
    prices: quote.prices,
    stays: quote.stays,
  };
}
