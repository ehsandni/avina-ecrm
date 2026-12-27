'use client';
import { Plane, PlaneLanding, PlaneTakeoff } from 'lucide-react';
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
const cabinLabels = { ECONOMY: 'ط§ع©ظˆظ†ظˆظ…غŒ', BUSINESS: 'ط¨غŒط²غŒظ†ط³', FIRST: 'ظپط±ط³طھ' };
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
          setCountryProblem('ط¯ط±غŒط§ظپطھ ط¨ظ„غŒط·â€Œظ‡ط§غŒ ظ‚ط§ط¨ظ„ ظپط±ظˆط´ ظ†ط§ظ…ظˆظپظ‚ ط¨ظˆط¯.');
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
        setCountryProblem('ط¯ط±غŒط§ظپطھ ع©ط´ظˆط±ظ‡ط§ ظ†ط§ظ…ظˆظپظ‚ ط¨ظˆط¯ط› طµظپط­ظ‡ ط±ط§ ط¨ظ‡â€Œط±ظˆط² ع©ظ†غŒط¯.');
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (tehranLoadOrigin(references)) return;
    let cancelled = false;
    void (async () => {
      for (const search of ['طھظ‡ط±ط§ظ†', 'Tehran']) {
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
      if (!cancelled) setCountryProblem('ط¯ط±غŒط§ظپطھ ظ…ط±ط¬ط¹ ط§ط·ظ„ط§ط¹ط§طھ ظ¾ط§غŒظ‡ ظ…ظ…ع©ظ† ظ†ط´ط¯.');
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
        <option value="">ظ‡ظ…ظ‡</option>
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
          {back ? 'ط¨ط±ع¯ط´طھ' : 'ط±ظپطھ'}
          {outbound
            ? ` â€” ${cityName(back ? outbound.destinationId : outbound.originId)} â†گ ${cityName(back ? outbound.originId : outbound.destinationId)}`
            : ''}
        </h3>
        <div className={styles.scroller}>
          <table className={styles.table}>
            <thead>
              <tr>
                {[
                  'ط§ظ†طھط®ط§ط¨',
                  'ظˆط¨',
                  'طھط§ط±غŒط®',
                  'ط§غŒط±ظ„ط§غŒظ†',
                  'ط´ظ…ط§ط±ظ‡',
                  'ط³ط§ط¹طھ',
                  'ع©ظ„ط§ط³',
                  'ط¸ط±ظپغŒطھ ع©ظ„',
                  'ظ…ط§ظ†ط¯ظ‡',
                  'طھط¹ط¯ط§ط¯ ط±ط²ط±ظˆ',
                  'طھط¹ط¯ط§ط¯ ظپط±ظˆط´',
                  'O-W',
                  'Min',
                  'Max',
                  'ط±ظˆط² ظ‡ظپطھظ‡',
                  'ع©ظ„ط§ط³ ظ‡ظ…ظ†ط§ظ…',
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
                      aria-label={`ط§ظ†طھط®ط§ط¨ ${back ? 'ط¨ط±ع¯ط´طھ' : 'ط±ظپطھ'} ${offer.serviceNumber} ${ticketCalendarDate(offer.departureAt)}`}
                      checked={selected?.id === offer.id}
                      onChange={() => selectLeg(offer.id, back)}
                    />
                  </td>
                  <td title="ظˆط¶ط¹غŒطھ ط§ظ†طھط´ط§ط± ظˆط¨ ط¨ط±ط§غŒ ط§غŒظ† ط¨ظ„غŒطھ ط«ط¨طھ ظ†ط´ط¯ظ‡ ط§ط³طھ">â€”</td>
                  <td dir="ltr">
                    <button
                      type="button"
                      className={styles.dateLink}
                      aria-label={`ظ‚ط±ط§ط±ط¯ط§ط¯ظ‡ط§غŒ ظ¾ط±ظˆط§ط² ${offer.serviceNumber} ${ticketCalendarDate(offer.departureAt)}`}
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
                  <td>{offer.reservedCapacity ?? 'â€”'}</td>
                  <td>{offer.allocatedCapacity ?? 'â€”'}</td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label="ظ‚غŒظ…طھ ظپط±ظˆط´ غŒع©â€Œط·ط±ظپظ‡ ط¯ط§ط±ط¯"
                      checked={Boolean(offer.standaloneSalePrice)}
                      readOnly
                      disabled
                    />
                  </td>
                  <td>{offer.returnMinDays ?? 'â€”'}</td>
                  <td>{offer.returnMaxDays ?? 'â€”'}</td>
                  <td>{weekday(offer.departureAt)}</td>
                  <td>
                    {back && outbound
                      ? offer.cabinClassCode === outbound.cabinClassCode
                        ? 'âœ“'
                        : 'â€”'
                      : 'â€”'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <p className={styles.empty}>
              {back && !outbound
                ? 'غŒع© ظ¾ط±ظˆط§ط² ط±ظپطھ ط±ط§ ط§ظ†طھط®ط§ط¨ ع©ظ†غŒط¯ طھط§ ط¨ط±ع¯ط´طھâ€Œظ‡ط§غŒ ظ…ط¬ط§ط² ظ†ظ…ط§غŒط´ ط¯ط§ط¯ظ‡ ط´ظˆظ†ط¯.'
                : 'ظ¾ط±ظˆط§ط²غŒ ط¨ط§ ط§غŒظ† ط´ط±ط§غŒط· ظˆط¬ظˆط¯ ظ†ط¯ط§ط±ط¯.'}
            </p>
          )}
        </div>
        <div className={styles.totals}>
          <span>
            ط¸ط±ظپغŒطھ ع©ظ„: <strong>{totals.total}</strong>
          </span>
          <span>
            ظپط±ظˆط´: <strong>{totals.sold}</strong>
          </span>
          <span>
            ظ…ط§ظ†ط¯ظ‡: <strong>{totals.remaining}</strong>
          </span>
          <span>
            ط±ط²ط±ظˆ: <strong>{totals.reserved}</strong>
          </span>
          <span>
            ط¯ط±طµط¯ ظپط±ظˆط´:{' '}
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
      aria-label={back ? 'ط¨ظ„غŒطھ ط¨ط±ع¯ط´طھ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡' : 'ط¨ظ„غŒطھ ط±ظپطھ ط§ظ†طھط®ط§ط¨â€Œط´ط¯ظ‡'}
    >
      <div className={styles.leg}>
        {back ? (
          <PlaneLanding size={19} aria-hidden />
        ) : (
          <PlaneTakeoff size={19} aria-hidden />
        )}
        <strong>{back ? 'ظ…ط´ط®طµط§طھ ظˆ ظ‚غŒظ…طھ ط¨ط±ع¯ط´طھ' : 'ظ…ط´ط®طµط§طھ ظˆ ظ‚غŒظ…طھ ط±ظپطھ'}</strong>
        {offer && (
          <span
            className={styles.status}
            data-active={offer.status === 'ACTIVE'}
          >
            ظˆط¶ط¹غŒطھ: {offer.status === 'ACTIVE' ? 'ظپط¹ط§ظ„' : 'ط؛غŒط±ظپط¹ط§ظ„'}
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
              {offer.carrierName} آ· <bdi>{offer.serviceNumber}</bdi>
            </bdi>
            <bdi>{cabinLabels[offer.cabinClassCode]}</bdi>
            <bdi dir="ltr">{ticketCalendarDate(offer.departureAt)}</bdi>
          </div>
          <div className={styles.facts}>
            <p>
              ط¨ط§ط± ط§ع©ظˆظ†ظˆظ…غŒ:{' '}
              {offer.economyBaggageKg == null
                ? 'ط«ط¨طھ ظ†ط´ط¯ظ‡'
                : offer.economyBaggageKg + ' kg'}
            </p>
            <p>
              ط¨ط§ط± ط¨غŒط²غŒظ†ط³:{' '}
              {offer.businessBaggageKg == null
                ? 'ط«ط¨طھ ظ†ط´ط¯ظ‡'
                : offer.businessBaggageKg + ' kg'}
            </p>
            <p>
              ظ†ظˆط¹ طھط£ظ…غŒظ†:{' '}
              {offer.supplyType === 'COMPANY'
                ? 'ط¸ط±ظپغŒطھ ط´ط±ع©طھ (ع†ط§ط±طھط±)'
                : 'ط«ط¨طھ ظ†ط´ط¯ظ‡'}
            </p>
            <p className={styles.fare}>
              ظ‚غŒظ…طھ غŒع©â€Œط·ط±ظپظ‡:{' '}
              {offer.standaloneSalePrice
                ? offer.standaloneSalePrice.amount +
                  ' ' +
                  offer.standaloneSalePrice.currencyCode
                : 'ظ‚غŒظ…طھâ€Œع¯ط°ط§ط±غŒ ظ†ط´ط¯ظ‡'}
            </p>
            {offer.targetedStandaloneSalePrices?.map((price) => (
              <p key={price.salePriceTarget.id}>
                {price.salePriceTarget.name}: {price.amount}{' '}
                {currencySymbol(price.currencyCode ?? '')}
              </p>
            ))}
            {!back && returning && (
              <p>
                ظ‚غŒظ…طھ ع©ظ„ ط±ظپطھâ€Œظˆط¨ط±ع¯ط´طھ:{' '}
                {offer.roundTripSalePrices?.find(
                  (price) => price.returnOfferId === returning.id,
                )?.amount ?? 'ظ‚غŒظ…طھâ€Œع¯ط°ط§ط±غŒ ظ†ط´ط¯ظ‡'}{' '}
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
            aria-label={back ? 'ط¹ظ…ظ„غŒط§طھ ط¨ظ„غŒطھ ط¨ط±ع¯ط´طھ' : 'ط¹ظ…ظ„غŒط§طھ ط¨ظ„غŒطھ ط±ظپطھ'}
          >
            {renderActions(offer)}
          </div>
        </>
      ) : (
        <div className={styles.prompt}>
          <Plane size={30} aria-hidden />
          ظ¾ط±ظˆط§ط² ط±ط§ ط§ط² ط¬ط¯ظˆظ„ ط§ظ†طھط®ط§ط¨ ع©ظ†غŒط¯.
        </div>
      )}
    </section>
  );
  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <h2>ظ„ظˆط¯ ظ¾ط±ظˆط§ط² ع†ط§ط±طھط±</h2>
        <Button
          size="sm"
          variant="outline"
          disabled={refreshing}
          onClick={onRefresh}
        >
          {refreshing ? 'ط¯ط± ط­ط§ظ„ ط¯ط±غŒط§ظپطھâ€¦' : 'ط¨ظ‡â€Œط±ظˆط²ط±ط³ط§ظ†غŒ ظ„ظˆط¯'}
        </Button>
      </div>
      {countryProblem ? (
        <p role="alert" className={styles.help}>
          {countryProblem}
        </p>
      ) : null}
      <div className={styles.filters}>
        <FormField label="ط§ط² طھط§ط±غŒط®" id="load-from">
          <TicketDatePicker
            id="load-from"
            value={searchFilter.from}
            disabled={validDates}
            onChange={(value) => change('from', value)}
          />
        </FormField>
        <FormField label="طھط§ طھط§ط±غŒط®" id="load-to">
          <TicketDatePicker
            id="load-to"
            value={searchFilter.to}
            disabled={validDates}
            onChange={(value) => change('to', value)}
          />
        </FormField>
        {selectFilter(
          'origin',
          'ط´ظ‡ط± ظ…ط¨ط¯ط£',
          originCities.map((id) => [id, cityLabel(id)]),
          originCities.length + 1,
        )}
        <FormField label="ع©ط´ظˆط± ظ…ظ‚طµط¯" id="load-country">
          <NativeSearchSelect
            id="load-country"
            value={country}
            onChange={(event) => {
              setCountry(event.target.value);
              change('destination', '');
            }}
          >
            <option value="">ظ‡ظ…ظ‡</option>
            {countries.map((ref) => (
              <option key={ref.id} value={ref.id}>
                {ref.name}
              </option>
            ))}
          </NativeSearchSelect>
        </FormField>
        {selectFilter(
          'destination',
          'ط´ظ‡ط± ظ…ظ‚طµط¯',
          cities.map((id) => [id, cityLabel(id)]),
          cities.length + 1,
        )}
        {selectFilter(
          'carrier',
          'ط§غŒط±ظ„ط§غŒظ†',
          [...new Set(company.map((offer) => offer.carrierName))].map(
            (name) => [name, name],
          ),
        )}
        <FormField label="ط´ظ…ط§ط±ظ‡ ظ¾ط±ظˆط§ط² ط±ظپطھ" id="load-number">
          <Input
            id="load-number"
            value={filter.number}
            onChange={(event) => change('number', event.target.value)}
          />
        </FormField>
        {selectFilter(
          'weekday',
          'ط±ظˆط² ظ‡ظپطھظ‡',
          scheduleWeekdays.map((day) => [String(day.day), day.name]),
          scheduleWeekdays.length + 1,
        )}
        {selectFilter('cabin', 'ع©ظ„ط§ط³', Object.entries(cabinLabels))}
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
          طھط§ط±غŒط®â€Œظ‡ط§غŒ ظ…ط¹طھط¨ط±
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
          ط¬ط³طھâ€Œظˆط¬ظˆ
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
          ط¨ط±ع¯ط´طھ ط¨ط§ ع©ظ„ط§ط³ ظ‡ظ…ظ†ط§ظ… ط±ظپطھ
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
          ظ¾ط§ع©â€Œع©ط±ط¯ظ† ظپغŒظ„طھط±ظ‡ط§
        </Button>
      </div>
      {filter.from && filter.to && filter.from > filter.to ? (
        <p className={styles.help}>طھط§ط±غŒط® ظ¾ط§غŒط§ظ† ط¨ط§غŒط¯ ط¨ط¹ط¯ ط§ط² طھط§ط±غŒط® ط´ط±ظˆط¹ ط¨ط§ط´ط¯.</p>
      ) : null}
      {!company.length && (
        <p className={styles.help}>ط¨ظ„غŒطھغŒ ط¨ط±ط§غŒ ظ†ظ…ط§غŒط´ ط¯ط± ظ„ظˆط¯ ظˆط¬ظˆط¯ ظ†ط¯ط§ط±ط¯.</p>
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
