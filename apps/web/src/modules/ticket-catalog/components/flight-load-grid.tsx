'use client';
import { Check, Plane, PlaneLanding, PlaneTakeoff } from 'lucide-react';
import { currencySymbol } from '@/lib/currency-symbol';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ticketCalendarDate,
  type TicketOfferV1,
  type TicketSaleRouteV1,
} from '@nora/contracts';
import { Button, FormField, Input } from '@/components/ui';
import { NativeSearchSelect } from '@/components/ui/native-search-select';
import {
  companyFlightLegs,
  charterLoadCities,
  tehranLoadOrigin,
  disjointFlightLoadLegs,
  countryFlightLoadOffers,
  currentCompanyLoadOffers,
  validFlightLoadDates,
  canSearchFlightLoad,
  changeFlightLoadFilter,
  isCompanyLoadOffer,
  companyReturnLegs,
  flightLoadTotals,
  type FlightLoadFilter,
} from '../model/flight-load';
import { toursApi } from '../api/tours';
import { TicketDatePicker } from './ticket-date-picker';
import { FlightLoadContracts } from './flight-load-contracts';
import { scheduleWeekdays } from '../model/weekday-schedule';
import styles from './flight-load-grid.module.css';
import type { Reference } from '../model/catalog';
import {
  asReference,
  listReferences,
  getActiveCityReference,
} from '../api/references';

const emptyReferences: readonly Reference[] = [];
const cabinLabels = { ECONOMY: 'اکونومی', BUSINESS: 'بیزینس', FIRST: 'فرست' };
const time = (value: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
const weekday = (value: string) =>
  new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    weekday: 'long',
  }).format(new Date(value));
const initial = (): FlightLoadFilter => ({
  from: '',
  to: '',
  origin: '',
  destination: '',
  carrier: '',
  number: '',
  weekday: '',
  cabin: '',
});
export function FlightLoadGrid({
  offers,
  references = emptyReferences,
  cityName,
  refreshing,
  onRefresh,
  renderActions,
}: {
  offers: readonly TicketOfferV1[];
  references?: readonly Reference[];
  cityName: (id: string) => string;
  refreshing: boolean;
  onRefresh: () => void;
  renderActions: (offer: TicketOfferV1) => ReactNode;
}) {
  const [storedFilter, setFilter] = useState(initial);
  const [reportOffer, setReportOffer] = useState<TicketOfferV1>();
  const [originChosen, setOriginChosen] = useState(false);
  const [defaultOrigin, setDefaultOrigin] = useState<Reference[]>([]);
  const tehranId = tehranLoadOrigin([...references, ...defaultOrigin]);
  const filter = {
    ...storedFilter,
    origin: originChosen ? storedFilter.origin : tehranId,
  };
  const [historyRoutes, setHistoryRoutes] = useState<
    readonly TicketSaleRouteV1[]
  >([]);
  useEffect(() => {
    let cancelled = false;
    void toursApi
      .charterRoutes()
      .then((result) => {
        if (!cancelled) setHistoryRoutes(result.data);
      })
      .catch(() => {
        if (!cancelled)
          setCountryProblem('دریافت بلیط‌های قابل فروش ناموفق بود.');
      });
    return () => {
      cancelled = true;
    };
  }, [offers]);
  const [historyCities, setHistoryCities] = useState<Reference[]>([]);
  useEffect(() => {
    let cancelled = false;
    const ids = [
      ...new Set(
        historyRoutes.flatMap((route) => [route.originId, route.destinationId]),
      ),
    ];
    void Promise.all(
      ids
        .filter(
          (id) =>
            !references.some((ref) => ref.kind === 'city' && ref.id === id),
        )
        .map((id) => getActiveCityReference(id).catch(() => undefined)),
    ).then((rows) => {
      if (!cancelled)
        setHistoryCities(rows.filter((row): row is Reference => Boolean(row)));
    });
    return () => {
      cancelled = true;
    };
  }, [historyRoutes, references]);
  const cityReference = (id: string) =>
    [...references, ...defaultOrigin, ...historyCities].find(
      (ref) => ref.kind === 'city' && ref.id === id,
    );
  const cityLabel = (id: string) => cityReference(id)?.name ?? cityName(id);
  const [country, setCountry] = useState('');
  const [searchedCountry, setSearchedCountry] = useState('');
  const [countries, setCountries] = useState<Reference[]>([]);
  const [countryProblem, setCountryProblem] = useState('');
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const rows: Reference[] = [];
      for (let page = 1; page <= 100; page++) {
        const result = await listReferences('countries', '', page);
        rows.push(
          ...result.data.flatMap((record) => {
            const ref = asReference(record);
            return ref ? [ref] : [];
          }),
        );
        if (page * result.meta.pageSize >= result.meta.total) break;
      }
      if (!cancelled) setCountries(rows);
    })().catch(() => {
      if (!cancelled)
        setCountryProblem('دریافت کشورها ناموفق بود؛ صفحه را به‌روز کنید.');
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (tehranLoadOrigin(references)) return;
    let cancelled = false;
    void (async () => {
      for (const search of ['تهران', 'Tehran']) {
        const result = await listReferences('cities', search, 1);
        const refs = result.data.flatMap((record) => {
          const ref = asReference(record);
          return ref ? [ref] : [];
        });
        if (tehranLoadOrigin(refs)) {
          if (!cancelled) setDefaultOrigin(refs);
          return;
        }
      }
    })().catch(() => {
      if (!cancelled) setCountryProblem('دریافت مرجع اطلاعات پایه ممکن نشد.');
    });
    return () => {
      cancelled = true;
    };
  }, [references]);
  const cityCountry = (id: string) => cityReference(id)?.countryId;
  const countryOffers = countryFlightLoadOffers(offers, references, country);
  const [searched, setSearched] = useState<FlightLoadFilter>();
  const [hasSearched, setHasSearched] = useState(false);
  const [searchedCurrent, setSearchedCurrent] = useState(false);
  const [validDates, setValidDates] = useState(true);
  const [outboundId, setOutboundId] = useState(''),
    [returnId, setReturnId] = useState('');
  const [sameClass, setSameClass] = useState(false);
  const company = offers.filter(isCompanyLoadOffer);
  const searchFilter = validDates
    ? { ...filter, ...validFlightLoadDates(countryOffers, filter) }
    : filter;
  const loadOffers = searchedCurrent
    ? currentCompanyLoadOffers(offers)
    : offers;
  const outboundCandidates = searched
    ? companyFlightLegs(
        countryFlightLoadOffers(loadOffers, references, searchedCountry),
        searched,
      )
    : [];
  const outbound = outboundCandidates.find((offer) => offer.id === outboundId);
  const returns = companyReturnLegs(
    loadOffers,
    outbound,
    sameClass,
    filter.carrier,
  );
  const outbounds = disjointFlightLoadLegs(outboundCandidates, returns);
  const { origins, destinations } = charterLoadCities(
    offers,
    filter.origin,
    historyRoutes,
  );
  const originCities = [
    ...new Set([...origins, ...(tehranId ? [tehranId] : [])]),
  ];
  const returning = returns.find((offer) => offer.id === returnId);
  const cities = destinations.filter(
    (id) => !country || cityCountry(id) === country,
  );
  const change = (field: keyof FlightLoadFilter, value: string) => {
    if (validDates && (field === 'from' || field === 'to')) return;
    setReportOffer(undefined);
    if (field === 'origin') setOriginChosen(true);
    setFilter((stored) => {
      const c = { ...stored, origin: filter.origin };
      const next = changeFlightLoadFilter(
        validDates ? { ...c, ...validFlightLoadDates(countryOffers, c) } : c,
        field,
        value,
      );
      if (
        field === 'origin' &&
        !charterLoadCities(offers, value, historyRoutes).destinations.includes(
          next.destination,
        )
      )
        next.destination = '';
      return validDates && (field === 'origin' || field === 'destination')
        ? { ...next, ...validFlightLoadDates(countryOffers, next) }
        : next;
    });
    setSearched(undefined);
    setOutboundId('');
    setReturnId('');
  };
  const selectLeg = (id: string, back: boolean) => {
    if (back) setReturnId(id);
    else {
      setOutboundId(id);
      setReturnId('');
    }
  };
  const selectFilter = (
    field: keyof FlightLoadFilter,
    label: string,
    options: readonly [string, string][],
    optionLimit?: number,
  ) => (
    <FormField label={label} id={'load-' + field}>
      <NativeSearchSelect
        id={'load-' + field}
        value={filter[field]}
        onChange={(event) => change(field, event.target.value)}
        {...(optionLimit === undefined ? {} : { optionLimit })}
      >
        <option value="">همه</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </NativeSearchSelect>
    </FormField>
  );
  const table = (rows: readonly TicketOfferV1[], back: boolean) => {
    const selected = back ? returning : outbound,
      totals = flightLoadTotals(rows);
    return (
      <section className={styles.leg}>
        <h3>
          {back ? 'برگشت' : 'رفت'}
          {outbound
            ? ` — ${cityName(back ? outbound.destinationId : outbound.originId)} ← ${cityName(back ? outbound.originId : outbound.destinationId)}`
            : ''}
        </h3>
        <div className={styles.scroller}>
          <table className={styles.table}>
            <thead>
              <tr>
                {[
                  'انتخاب',
                  'وب',
                  'تاریخ',
                  'ایرلاین',
                  'شماره',
                  'ساعت',
                  'کلاس',
                  'ظرفیت کل',
                  'مانده',
                  'تعداد رزرو',
                  'تعداد فروش',
                  'O-W',
                  'Min',
                  'Max',
                  'روز هفته',
                  'کلاس همنام',
                ].map((column) => (
                  <th key={column}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((offer) => (
                <tr
                  key={offer.id}
                  className={`${selected?.id === offer.id ? styles.selected : ''} ${offer.status !== 'ACTIVE' ? styles.paused : ''}`}
                  aria-selected={selected?.id === offer.id}
                  onClick={() => selectLeg(offer.id, back)}
                >
                  <td>
                    <input
                      type="radio"
                      name={back ? 'load-return' : 'load-outbound'}
                      aria-label={`انتخاب ${back ? 'برگشت' : 'رفت'} ${offer.serviceNumber} ${ticketCalendarDate(offer.departureAt)}`}
                      checked={selected?.id === offer.id}
                      onChange={() => selectLeg(offer.id, back)}
                    />
                  </td>
                  <td
                    title={
                      offer.webPublished === undefined
                        ? 'وضعیت انتشار وب برای این بلیت ثبت نشده است'
                        : offer.webPublished
                          ? 'منتشر شده در وب'
                          : 'منتشر نشده در وب'
                    }
                  >
                    {offer.webPublished ? (
                      <Check
                        role="img"
                        aria-label="منتشر شده در وب"
                        className="mx-auto size-5 text-emerald-700"
                        strokeWidth={3}
                      />
                    ) : (
                      '—'
                    )}
                  </td>
                  <td dir="ltr">
                    <button
                      type="button"
                      className={styles.dateLink}
                      aria-label={`قراردادهای پرواز ${offer.serviceNumber} ${ticketCalendarDate(offer.departureAt)}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        selectLeg(offer.id, back);
                        setReportOffer(offer);
                      }}
                    >
                      {ticketCalendarDate(offer.departureAt)}
                    </button>
                  </td>
                  <td>{offer.carrierName}</td>
                  <td>{offer.serviceNumber}</td>
                  <td dir="ltr">{time(offer.departureAt)}</td>
                  <td>{cabinLabels[offer.cabinClassCode]}</td>
                  <td>{offer.totalCapacity}</td>
                  <td>{offer.remainingCapacity}</td>
                  <td>{offer.reservedCapacity ?? '—'}</td>
                  <td>{offer.allocatedCapacity ?? '—'}</td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label="قیمت فروش یک‌طرفه دارد"
                      checked={Boolean(offer.standaloneSalePrice)}
                      readOnly
                      disabled
                    />
                  </td>
                  <td>{offer.returnMinDays ?? '—'}</td>
                  <td>{offer.returnMaxDays ?? '—'}</td>
                  <td>{weekday(offer.departureAt)}</td>
                  <td>
                    {back && outbound
                      ? offer.cabinClassCode === outbound.cabinClassCode
                        ? '✓'
                        : '—'
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <p className={styles.empty}>
              {back && !outbound
                ? 'یک پرواز رفت را انتخاب کنید تا برگشت‌های مجاز نمایش داده شوند.'
                : 'پروازی با این شرایط وجود ندارد.'}
            </p>
          )}
        </div>
        <div className={styles.totals}>
          <span>
            ظرفیت کل: <strong>{totals.total}</strong>
          </span>
          <span>
            فروش: <strong>{totals.sold}</strong>
          </span>
          <span>
            مانده: <strong>{totals.remaining}</strong>
          </span>
          <span>
            رزرو: <strong>{totals.reserved}</strong>
          </span>
          <span>
            درصد فروش:{' '}
            <strong>
              {totals.total
                ? ((100 * totals.sold) / totals.total).toFixed(1)
                : 0}
              %
            </strong>
          </span>
        </div>
      </section>
    );
  };
  const detail = (offer: TicketOfferV1 | undefined, back: boolean) => (
    <section
      aria-label={back ? 'بلیت برگشت انتخاب‌شده' : 'بلیت رفت انتخاب‌شده'}
    >
      <div className={styles.leg}>
        {back ? (
          <PlaneLanding size={19} aria-hidden />
        ) : (
          <PlaneTakeoff size={19} aria-hidden />
        )}
        <strong>{back ? 'مشخصات و قیمت برگشت' : 'مشخصات و قیمت رفت'}</strong>
        {offer && (
          <span
            className={styles.status}
            data-active={offer.status === 'ACTIVE'}
          >
            وضعیت: {offer.status === 'ACTIVE' ? 'فعال' : 'غیرفعال'}
          </span>
        )}
      </div>
      {offer ? (
        <>
          <div className={styles.route}>
            <bdi>{cityLabel(offer.originId)}</bdi>
            <Plane size={17} aria-hidden />
            <bdi>{cityLabel(offer.destinationId)}</bdi>
            <bdi dir="ltr">{time(offer.departureAt)}</bdi>
          </div>
          <div className={styles.meta}>
            <bdi>
              {offer.carrierName} · <bdi>{offer.serviceNumber}</bdi>
            </bdi>
            <bdi>{cabinLabels[offer.cabinClassCode]}</bdi>
            <bdi dir="ltr">{ticketCalendarDate(offer.departureAt)}</bdi>
          </div>
          <div className={styles.facts}>
            <p>
              بار اکونومی:{' '}
              {offer.economyBaggageKg == null
                ? 'ثبت نشده'
                : offer.economyBaggageKg + ' kg'}
            </p>
            <p>
              بار بیزینس:{' '}
              {offer.businessBaggageKg == null
                ? 'ثبت نشده'
                : offer.businessBaggageKg + ' kg'}
            </p>
            <p>
              نوع تأمین:{' '}
              {offer.supplyType === 'COMPANY'
                ? 'ظرفیت شرکت (چارتر)'
                : 'ثبت نشده'}
            </p>
            <p className={styles.fare}>
              قیمت یک‌طرفه:{' '}
              {offer.standaloneSalePrice
                ? offer.standaloneSalePrice.amount +
                  ' ' +
                  offer.standaloneSalePrice.currencyCode
                : 'قیمت‌گذاری نشده'}
            </p>
            {offer.targetedStandaloneSalePrices?.map((price) => (
              <p key={price.salePriceTarget.id}>
                {price.salePriceTarget.name}: {price.amount}{' '}
                {currencySymbol(price.currencyCode ?? '')}
              </p>
            ))}
            {!back && returning && (
              <p>
                قیمت کل رفت‌وبرگشت:{' '}
                {offer.roundTripSalePrices?.find(
                  (price) => price.returnOfferId === returning.id,
                )?.amount ?? 'قیمت‌گذاری نشده'}{' '}
                {
                  offer.roundTripSalePrices?.find(
                    (price) => price.returnOfferId === returning.id,
                  )?.currencyCode
                }
              </p>
            )}
          </div>
          <div
            className={styles.actions}
            aria-label={back ? 'عملیات بلیت برگشت' : 'عملیات بلیت رفت'}
          >
            {renderActions(offer)}
          </div>
        </>
      ) : (
        <div className={styles.prompt}>
          <Plane size={30} aria-hidden />
          پرواز را از جدول انتخاب کنید.
        </div>
      )}
    </section>
  );
  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <h2>لود پرواز چارتر</h2>
        <Button
          size="sm"
          variant="outline"
          disabled={refreshing}
          onClick={onRefresh}
        >
          {refreshing ? 'در حال دریافت…' : 'به‌روزرسانی لود'}
        </Button>
      </div>
      {countryProblem ? (
        <p role="alert" className={styles.help}>
          {countryProblem}
        </p>
      ) : null}
      <div className={styles.filters}>
        <FormField label="از تاریخ" id="load-from">
          <TicketDatePicker
            id="load-from"
            value={searchFilter.from}
            disabled={validDates}
            onChange={(value) => change('from', value)}
          />
        </FormField>
        <FormField label="تا تاریخ" id="load-to">
          <TicketDatePicker
            id="load-to"
            value={searchFilter.to}
            disabled={validDates}
            onChange={(value) => change('to', value)}
          />
        </FormField>
        {selectFilter(
          'origin',
          'شهر مبدأ',
          originCities.map((id) => [id, cityLabel(id)]),
          originCities.length + 1,
        )}
        <FormField label="کشور مقصد" id="load-country">
          <NativeSearchSelect
            id="load-country"
            value={country}
            onChange={(event) => {
              setCountry(event.target.value);
              change('destination', '');
            }}
          >
            <option value="">همه</option>
            {countries.map((ref) => (
              <option key={ref.id} value={ref.id}>
                {ref.name}
              </option>
            ))}
          </NativeSearchSelect>
        </FormField>
        {selectFilter(
          'destination',
          'شهر مقصد',
          cities.map((id) => [id, cityLabel(id)]),
          cities.length + 1,
        )}
        {selectFilter(
          'carrier',
          'ایرلاین',
          [...new Set(company.map((offer) => offer.carrierName))].map(
            (name) => [name, name],
          ),
        )}
        <FormField label="شماره پرواز رفت" id="load-number">
          <Input
            id="load-number"
            value={filter.number}
            onChange={(event) => change('number', event.target.value)}
          />
        </FormField>
        {selectFilter(
          'weekday',
          'روز هفته',
          scheduleWeekdays.map((day) => [String(day.day), day.name]),
          scheduleWeekdays.length + 1,
        )}
        {selectFilter('cabin', 'کلاس', Object.entries(cabinLabels))}
        <label>
          <input
            type="checkbox"
            checked={validDates}
            onChange={(event) => {
              setValidDates(event.target.checked);
              setReportOffer(undefined);
              setFilter((c) => ({
                ...c,
                ...(event.target.checked
                  ? validFlightLoadDates(countryOffers, c)
                  : { from: '', to: '' }),
              }));
              setSearched(undefined);
              setOutboundId('');
              setReturnId('');
            }}
          />{' '}
          تاریخ‌های معتبر
        </label>
        <Button
          disabled={
            !canSearchFlightLoad(searchFilter) ||
            Boolean(validDates && (!searchFilter.from || !searchFilter.to))
          }
          onClick={() => {
            setHasSearched(true);
            setReportOffer(undefined);
            setSearched({ ...searchFilter });
            setSearchedCurrent(validDates);
            setSearchedCountry(country);
            setOutboundId('');
            setReturnId('');
          }}
        >
          جست‌وجو
        </Button>
        <label>
          <input
            type="checkbox"
            checked={sameClass}
            onChange={(event) => {
              setSameClass(event.target.checked);
              setReturnId('');
            }}
          />{' '}
          برگشت با کلاس همنام رفت
        </label>
        <Button
          variant="outline"
          onClick={() => {
            setCountry('');
            setReportOffer(undefined);
            setOriginChosen(false);
            setSearchedCountry('');
            setFilter(initial());
            setValidDates(false);
            setSearched(undefined);
            setOutboundId('');
            setReturnId('');
            setSameClass(false);
          }}
        >
          پاک‌کردن فیلترها
        </Button>
      </div>
      {filter.from && filter.to && filter.from > filter.to ? (
        <p className={styles.help}>تاریخ پایان باید بعد از تاریخ شروع باشد.</p>
      ) : null}
      {!company.length && (
        <p className={styles.help}>بلیتی برای نمایش در لود وجود ندارد.</p>
      )}
      {hasSearched && canSearchFlightLoad(filter) && (
        <div className={styles.tables}>
          {table(outbounds, false)}
          {table(returns, true)}
        </div>
      )}
      {hasSearched && canSearchFlightLoad(filter) && (
        <div className={styles.details}>
          {detail(outbound, false)}
          {detail(returning, true)}
        </div>
      )}
      {reportOffer && (
        <FlightLoadContracts
          key={reportOffer.id}
          offer={reportOffer}
          cityName={cityLabel}
          onClose={() => setReportOffer(undefined)}
        />
      )}
    </div>
  );
}
