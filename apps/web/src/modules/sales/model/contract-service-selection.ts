import type { SalesServiceKind } from '@nora/contracts';
import {
  toggleSalesDirectionalService,
  type SalesFormState,
  type salesAdditionalServices,
} from './sales-form';

export const isTourServiceSelection = (state: SalesFormState) =>
  Boolean(state.tour) || state.serviceKinds.includes('TOUR');

/** Clear package provenance and its quotes before returning to independent services. */
export function clearTourServiceSelection(
  state: SalesFormState,
): Partial<SalesFormState> {
  return {
    tour: undefined,
    serviceKinds: [],
    additionalServices: [],
    serviceDirections: {},
    outboundOffer: undefined,
    returnOffer: undefined,
    contractFlights: {},
    passengerFlightDirections: {},
    passengerTransferDirections: {},
    passengerHotelStays: {},
    passengerFlightPrices: {},
    passengerHotelPrices: {},
    passengerPrices: {},
    passengerDeductions: {},
    passengerAccommodations: {},
    hotelChildAssignments: {},
    hotelArrivesNextDay: false,
    packageSaleAvailable: undefined,
    publishedPackageStay: undefined,
    packageSaleQuote: undefined,
    packageSaleCommission: undefined,
    publishedPackageHotelIds: undefined,
    servicePricing: {},
    catalogSalePricing: {},
    contractPrices: [],
    insurancePlan: undefined,
    insuranceAutomaticIssue: false,
    insuranceExtraToman: {},
    visaApplicantCount: undefined,
    ticket: {
      ...state.ticket,
      outboundOfferId: '',
      returnOfferId: '',
      amount: '',
    },
    hotel: {
      ...state.hotel,
      hotelId: '',
      name: '',
      rooms: [],
      roomTypeId: '',
      roomCount: 0,
      guestCustomerIds: undefined,
      multiHotel: false,
      additionalStays: [],
      journeys: [],
      checkInManual: false,
      checkOutManual: false,
    },
  };
}

export function toggleContractService(
  state: SalesFormState,
  kind: SalesServiceKind,
): Partial<SalesFormState> {
  if (kind === 'TOUR')
    return {
      ...clearTourServiceSelection(state),
      serviceKinds: isTourServiceSelection(state) ? [] : ['TOUR'],
    };
  if (
    isTourServiceSelection(state) ||
    (state.serviceKinds.includes('FLIGHT') &&
      (kind === 'BUS' || kind === 'TRAIN'))
  )
    return {};
  if (kind === 'FLIGHT' || kind === 'TRANSFER')
    return toggleSalesDirectionalService(state, kind);
  return {
    ...(kind === 'HOTEL'
      ? {
          hotel: {
            ...state.hotel,
            rooms: [],
            roomTypeId: '',
            guestCustomerIds: undefined,
          },
        }
      : {}),
    ...(kind === 'VISA' ? { visaApplicantCount: undefined } : {}),
    serviceKinds: state.serviceKinds.includes(kind)
      ? state.serviceKinds.filter((item) => item !== kind)
      : [...state.serviceKinds, kind],
  };
}

export function toggleContractAdditionalService(
  state: SalesFormState,
  role: keyof typeof salesAdditionalServices,
): Partial<SalesFormState> {
  if (isTourServiceSelection(state)) return {};
  return {
    additionalServices: state.additionalServices?.includes(role)
      ? state.additionalServices.filter((item) => item !== role)
      : [...(state.additionalServices ?? []), role],
  };
}
