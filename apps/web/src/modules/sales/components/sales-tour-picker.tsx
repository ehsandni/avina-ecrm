'use client';
import { tourDestinationIds } from '@nora/contracts';
import { useEffect, useState } from 'react';
import type { MasterDataRecord, TourDepartureV1 } from '@nora/contracts';
import {
  SearchCombobox,
  type SearchOption,
} from '@/components/ui/search-combobox';
import { toursApi } from '@/modules/ticket-catalog/api/tours';
import { salesApi } from '../api/client';
import { selectSalesInsurance } from '../model/sales-insurance';
import { withSalesHotelDates, type SalesFormState } from '../model/sales-form';

export function tourContractServices(
  tour: TourDepartureV1,
  hasInsurance: boolean,
  legacyContract = false,
): Pick<
  SalesFormState,
  | 'serviceKinds'
  | 'additionalServices'
  | 'serviceDirections'
  | 'passengerTransferDirections'
> {
  return {
    serviceKinds: [
      'FLIGHT',
      ...(tour.package.hotelIds.length ||
      (!legacyContract &&
        (tour.priceGroupId || tour.package.details?.isCombined))
        ? ['HOTEL' as const]
        : []),
      ...(hasInsurance ? ['INSURANCE' as const] : []),
      ...(tour.package.visa ? ['VISA' as const] : []),
      ...(tour.package.transferOutbound || tour.package.transferReturn
        ? ['TRANSFER' as const]
        : []),
    ],
    additionalServices: [
      ...(tour.package.cityTour ? ['CITY_TOUR' as const] : []),
      ...(tour.package.tourGuide ? ['TOUR_GUIDE' as const] : []),
    ],
    passengerTransferDirections: {},
    serviceDirections: {
      FLIGHT: tour.returning ? ['OUTBOUND', 'RETURN'] : ['OUTBOUND'],
      TRANSFER: [
        ...(tour.package.transferOutbound ? ['OUTBOUND' as const] : []),
        ...(tour.package.transferReturn ? ['RETURN' as const] : []),
      ],
    },
  };
}

export function SalesTourPicker({
  state,
  refreshRevision = 0,
  countries,
  cities,
  hotels,
  onChange,
}: {
  refreshRevision?: number;
  state: SalesFormState;
  countries: readonly MasterDataRecord[];
  cities: readonly MasterDataRecord[];
  hotels: readonly MasterDataRecord[];
  onChange: (state: SalesFormState) => void;
}) {
  const [rows, setRows] = useState<TourDepartureV1[]>([]);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [packageId, setPackageId] = useState(state.tour?.package?.id ?? '');
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void (
      state.legacyContract
        ? toursApi.departures()
        : salesApi.pricedTourDepartures()
    )
      .then(({ data }) => {
        if (alive) {
          setRows(data);
          setError('');
        }
      })
      .catch((reason: unknown) => {
        if (alive) {
          setError(
            reason instanceof Error ? reason.message : 'دریافت تور ناموفق بود.',
          );
        }
      })
      .finally(() => {
        if (alive) {
          setLoading(false);
          setOpen(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [open, refreshRevision, state.legacyContract]);
  const refreshOnOpen = (next: boolean) => {
    if (next && !loading) {
      setLoading(true);
      setError('');
      setOpen(true);
    }
  };
  const departures = salesTourOptions(
    rows,
    state.passengerComposition.adults + state.passengerComposition.children,
    { originId: state.originId, destinationId: state.destinationId },
  );
  const eligible = rows.filter((row) =>
    departures.some((option) => option.value === row.id),
  );
  const packages = [
    ...new Map(
      eligible.map((row) => [
        row.package.id,
        {
          value: row.package.id,
          label: row.package.name,
        },
      ]),
    ).values(),
  ];
  const selectedPackageId = packageId || state.tour?.package?.id || '';
  const options = departures.filter((option) =>
    eligible.some(
      (row) => row.id === option.value && row.package.id === selectedPackageId,
    ),
  );
  const select = async (tour: TourDepartureV1) => {
    setBusy(true);
    setError('');
    try {
      const insurance = tour.package.insuranceId
        ? selectSalesInsurance(
            (
              await salesApi.reference(
                'insurance-plans',
                tour.package.insuranceId,
              )
            ).data,
          )
        : undefined;
      const hotel =
        tour.package.hotelIds.length === 1
          ? hotels.find((item) => item.id === tour.package.hotelIds[0])
          : undefined;
      const originCountryId = String(
        cities.find((city) => city.id === tour.package.originId)?.attributes
          .countryId ?? '',
      );
      const destinationCountryId = String(
        cities.find((city) => city.id === tour.package.destinationId)
          ?.attributes.countryId ?? '',
      );
      onChange(
        withSalesHotelDates(state, {
          ...state,
          tour,
          ...(tour.priceGroupId && !state.legacyContract
            ? {
                passengerFlightDirections: {},
                contractPrices: [],
                hotelArrivesNextDay: false,
              }
            : {}),
          roomDrivenGuests: true,
          hotelChildAssignments: {},
          packageSaleQuote: undefined,
          packageSaleCommission: undefined,
          packageSaleAvailable: undefined,
          publishedPackageStay: undefined,
          publishedPackageHotelIds: undefined,
          originId: tour.package.originId,
          destinationId: tour.package.destinationId,
          originCountryId,
          originCountryCode: String(
            countries.find((country) => country.id === originCountryId)
              ?.attributes.iso2Code ?? '',
          ),
          destinationCountryId,
          destinationCountryCode: String(
            countries.find((country) => country.id === destinationCountryId)
              ?.attributes.iso2Code ?? '',
          ),
          ...tourContractServices(
            tour,
            Boolean(insurance),
            state.legacyContract,
          ),
          tripType: tour.returning ? 'ROUND_TRIP' : 'ONE_WAY',
          departureDate: tour.startsOn,
          returnDate: tour.endsOn,
          outboundOffer: tour.outbound,
          returnOffer: tour.returning,
          contractFlights: {},
          insurancePlan: insurance,
          insuranceAutomaticIssue: Boolean(insurance),
          ticket: {
            ...state.ticket,
            ...(tour.priceGroupId ? { amount: '' } : {}),
            outboundOfferId: tour.outbound.id,
            outboundDepartureAt: tour.outbound.departureAt,
            outboundArrivalAt: tour.outbound.arrivalAt,
            outboundNumber: tour.outbound.serviceNumber,
            carrier: tour.outbound.carrierName,
            cabinClassCode: tour.outbound.cabinClassCode,
            returnOfferId: tour.returning?.id ?? '',
            returnDepartureAt: tour.returning?.departureAt ?? '',
            returnArrivalAt: tour.returning?.arrivalAt ?? '',
            returnNumber: tour.returning?.serviceNumber ?? '',
          },
          hotel: {
            ...state.hotel,
            ...(tour.priceGroupId
              ? { cityId: tour.package.destinationId }
              : {}),
            hotelId: hotel?.id ?? '',
            name: hotel?.name ?? '',
            rooms: [],
            roomTypeId: '',
            roomCount: 0,
            singleRoomCount: 0,
            doubleRoomCount: 0,
            extraBedCount: 0,
            guestCustomerIds: undefined,
            multiHotel: false,
            additionalStays: [],
            journeys: [],
            checkInManual: false,
            checkOutManual: false,
          },
          servicePricing: {},
        }),
      );
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'انتخاب تور ناموفق بود.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h3 className="font-bold">انتخاب تور و نوبت</h3>
      <SearchCombobox
        label="جست‌وجو و انتخاب تور"
        placeholder="انتخاب تور فعال…"
        value={selectedPackageId}
        options={loading || error ? [] : packages}
        loading={loading}
        disabled={busy}
        onOpenChange={refreshOnOpen}
        onValueChange={(id) => {
          setPackageId(id);
          if (state.tour && state.tour.package.id !== id)
            onChange({
              ...state,
              tour: undefined,
              serviceKinds: ['TOUR'],
              packageSaleAvailable: undefined,
              publishedPackageStay: undefined,
              packageSaleQuote: undefined,
              packageSaleCommission: undefined,
              publishedPackageHotelIds: undefined,
            });
        }}
      />
      <SearchCombobox
        label="انتخاب نوبت تور"
        placeholder="انتخاب نوبت تور"
        value={state.tour?.id ?? ''}
        optionLimit={200}
        options={loading || error ? [] : options}
        loading={loading}
        error={error || undefined}
        disabled={busy || !selectedPackageId}
        onOpenChange={refreshOnOpen}
        onValueChange={(id) => {
          const tour = rows.find((row) => row.id === id);
          if (
            tour &&
            options.some((option) => option.value === id && !option.disabled)
          )
            void select(tour);
        }}
      />
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

export function salesTourOptions(
  rows: readonly TourDepartureV1[],
  passengers: number,
  route?: { originId?: string; destinationId?: string },
): SearchOption[] {
  return rows
    .filter(
      (row) =>
        (!route?.originId || row.package.originId === route.originId) &&
        (!route?.destinationId ||
          tourDestinationIds(row.package).includes(route.destinationId)) &&
        row.package.publicationStatus !== 'DRAFT' &&
        row.isActive !== false &&
        row.isDeleted !== true &&
        row.outbound.status === 'ACTIVE' &&
        (!row.returning || row.returning.status === 'ACTIVE'),
    )
    .map((row) => ({
      value: row.id,
      label:
        row.package.name +
        ' · ' +
        row.startsOn +
        ' تا ' +
        row.endsOn +
        (row.priceGroupId
          ? ' · ' +
            row.outbound.serviceNumber +
            ' / ' +
            row.returning?.serviceNumber
          : '') +
        ' · ' +
        row.remainingCapacity +
        ' صندلی',
      searchText: [
        row.package.name.replace(/آ/g, 'ا'),
        row.package.details?.airlineName,
        row.outbound.carrierName,
        row.outbound.serviceNumber,
        row.returning?.serviceNumber,
      ]
        .filter(Boolean)
        .join(' '),
      disabled: row.remainingCapacity < passengers,
    }));
}
