export * from './hotel-rooms';
export * from './passenger-age';
import type { AgencyCommissionSnapshot } from '../b2b-cooperation';
import type { SalesHotelRoomV1 } from './hotel-rooms';
import type { SalesServicePricingV1 } from './pricing';
import type { LegalEntityCode } from '../legal-entities';
export const SALES_CONTRACT_VERSION = 1 as const;
import type { SalesPaymentTerms } from './cheque-terms';
export * from './pricing';
export * from './cheque-terms';
export * from './contract-flights';
export * from './hotel-journeys';
export const SALES_API_PREFIX = '/api/v1/sales' as const;

export const SALES_PERMISSION_CODES = [
  'sales.contracts.read.own',
  'sales.contracts.read.branch',
  'sales.contracts.read.all',
  'sales.contracts.create',
  'sales.contracts.update.own',
  'sales.contracts.update.branch',
  'sales.contracts.confirm',
  'sales.contracts.cancel',
  'sales.payments.create',
  'sales.payments.read',
  'sales.reservation_request.create',
  'sales.audit.read',
  'sales.export',
] as const;
export type SalesPermissionCode = (typeof SALES_PERMISSION_CODES)[number];

export const SALES_ERROR_CODES = [
  'SALES_CONTRACT_NOT_FOUND',
  'SALES_CONTRACT_FORBIDDEN',
  'CONCURRENT_MODIFICATION',
  'IDEMPOTENCY_CONFLICT',
  'TICKET_NOT_AVAILABLE',
  'TICKET_CAPACITY_INSUFFICIENT',
  'RETURN_TICKET_INVALID',
  'PAYMENT_CURRENCY_MISMATCH',
  'FINANCE_CONFIRMATION_REQUIRED',
  'RESERVATION_REQUEST_ALREADY_SENT',
] as const;
export type SalesErrorCode = (typeof SALES_ERROR_CODES)[number];

export type SalesTripType = 'ONE_WAY' | 'ROUND_TRIP';
export type SalesContractStatus =
  | 'DRAFT'
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'SENT_TO_RESERVATIONS'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';
export type SalesReservationStatus =
  | 'NOT_SENT'
  | 'QUEUED'
  | 'ACCEPTED'
  | 'NEEDS_REVIEW'
  | 'PARTIALLY_FULFILLED'
  | 'FULFILLED'
  | 'REJECTED';
export type SalesSettlementStatus =
  'UNPAID' | 'PARTIALLY_SETTLED' | 'SETTLED' | 'OVERPAID';
export type SalesServiceKind =
  | 'FLIGHT'
  | 'HOTEL'
  | 'VISA'
  | 'INSURANCE'
  | 'TRANSFER'
  | 'TOUR'
  | 'BUS'
  | 'TRAIN'
  | 'CIP'
  | 'OTHER';
export type SalesPassengerAgeCategory = 'ADT' | 'CHD' | 'INF';
export type SalesTicketDirection = 'OUTBOUND' | 'RETURN';
export type SalesPaymentMethod =
  | 'CASH'
  | 'POS'
  | 'BANK_TRANSFER'
  | 'ONLINE_GATEWAY'
  | 'REMITTANCE'
  | 'CUSTOMER_CREDIT'
  | 'CHECK'
  | 'OTHER';
export type SalesPaymentStatus =
  | 'CHECK_INSTRUMENT'
  | 'SCHEDULED'
  | 'PENDING_FINANCE_CONFIRMATION'
  | 'FINANCE_CONFIRMED'
  | 'FINANCE_REJECTED'
  | 'FINANCE_VOIDED';

export interface SalesMoney {
  amount: string;
  currencyCode: string;
}

export interface SalesServiceInput {
  pricing?: readonly SalesServicePricingV1[];
  clientKey: string;
  kind: SalesServiceKind;
  referenceId?: string | null;
  titleSnapshot: string;
  status?:
    'SELECTED' | 'AWAITING_PUBLIC_API' | 'NEEDS_RESERVATION_CONFIRMATION';
  /** V1 remains customer-only OTHER. legacyServicePartiesV2 on the first service
   * declares validated age-category counts for real historical service selections,
   * with zero personal passengers. Both use the ordinary reservation dispatch. */
  metadata?: Readonly<Record<string, string | number | boolean | null>>;
}

export * from './passenger-correction';

export interface SalesPassengerInput {
  /** Contract child classification; independent from the person's real birth date. */
  childAgeBand?: 'AGE_2_6' | 'AGE_6_12' | null;
  accommodationKind?: SalesAccommodationKind;
  /** Explicit agreed total of all services for this person; absent on legacy contracts. */
  agreedPrices?: readonly SalesMoney[];
  customerId: string;
  displayNameSnapshot: string;
  /** Booked category when DOB is unknown; a supplied DOB remains authoritative. */
  ageCategory?: SalesPassengerAgeCategory;
  /** Empty string represents unknown DOB, persisted as SQL NULL. */
  birthDate: string;
  serviceClientKeys: readonly string[];
}

export const SALES_ACCOMMODATION_LABELS = {
  DBL: 'DBL',
  SINGLE: 'سینگل',
  INFANT: 'زیر ۲ سال',
  CHILD_WITH_BED: 'کودک با تخت',
  CHILD_WITHOUT_BED: 'کودک بدون تخت',
} as const;
export type SalesAccommodationKind = keyof typeof SALES_ACCOMMODATION_LABELS;
export function salesAccommodationValid(
  value: unknown,
  age: SalesPassengerAgeCategory,
): value is SalesAccommodationKind {
  return (
    age === 'INF'
      ? ['INFANT']
      : age === 'CHD'
        ? ['CHILD_WITH_BED', 'CHILD_WITHOUT_BED']
        : ['DBL', 'SINGLE']
  ).includes(value as string);
}

export interface SalesTicketSelectionInput {
  serviceClientKey: string;
  direction: SalesTicketDirection;
  offerId: string;
  originId: string;
  destinationId: string;
  departureAt: string;
  arrivalAt: string;
  carrierNameSnapshot: string;
  serviceNumberSnapshot: string;
  cabinClassCode: string;
  quotedPrice?: SalesMoney;
}

/** Ordered additional hotel itinerary; dates are explicitly entered, not inferred. */
export interface SalesHotelStayInput {
  rooms?: readonly Pick<
    SalesHotelRoomV1,
    | 'ordinal'
    | 'roomTypeId'
    | 'roomTypeNameSnapshot'
    | 'adults'
    | 'childAges'
    | 'roomCategory'
  >[];
  hotelId: string;
  hotelNameSnapshot: string;
  cityId: string;
  checkInDate: string;
  checkOutDate: string;
}

export interface SalesHotelSelectionInput {
  additionalStays?: readonly SalesHotelStayInput[];
  rooms?: readonly SalesHotelRoomV1[];
  serviceClientKey: string;
  hotelId: string;
  hotelNameSnapshot: string;
  cityId: string;
  checkInDate: string;
  checkOutDate: string;
  roomCount: number;
  singleRoomCount?: number;
  doubleRoomCount?: number;
  extraBedCount?: number;
  roomTypeId: string;
  mealServiceId?: string | null;
  occupancy: number;
  inventoryStatus: 'AVAILABLE' | 'NEEDS_RESERVATION_CONFIRMATION';
}

export interface SalesPriceComponentInput extends SalesMoney {
  type: 'BASE' | 'DISCOUNT' | 'TAX' | 'SURCHARGE';
  title: string;
}

export interface SalesPaymentAccountV1 {
  id: string;
  title: string;
  currencyCode: string;
  kind: string;
  maskedIdentifier: string | null;
  /** Company payment instructions; available only to contract-authorized payers. */
  bankName?: string | null;
  accountNumber?: string | null;
  cardNumber?: string | null;
  iban?: string | null;
}

export interface SalesPaymentInput extends SalesMoney {
  /** Sales-declared destination; does not confirm receipt or post accounting. */
  destinationAccountId?: string | null;
  dueAt: string;
  method: SalesPaymentMethod;
  description?: string | null;
  paymentReference?: string | null;
  check?: {
    bankId: string;
    secureIdentifier: string;
    ownerName: string;
    dueDate: string;
  } | null;
}

/** Immutable buyer contact details entered for this contract. */
export interface SalesBuyerContactV1 {
  landline?: string;
  name: string;
  phone: string;
  address: string;
  postalCode: string;
}

export interface SalesContractCreateRequest {
  /** Server recalculates before persisting. Never accepted as an authority for a website checkout. */
  agencyPricing?: AgencyCommissionSnapshot;
  paymentTerms?: SalesPaymentTerms | null;
  buyerContact?: SalesBuyerContactV1 | null;
  customerId: string;
  payerCustomerId?: string | null;
  assignedUserId?: string | null;
  tripType: SalesTripType;
  originId: string;
  destinationId: string;
  departureDate: string;
  returnNotBefore?: string | null;
  services: readonly SalesServiceInput[];
  passengers: readonly SalesPassengerInput[];
  ticketSelections?: readonly SalesTicketSelectionInput[];
  hotelSelection?: SalesHotelSelectionInput | null;
  priceComponents: readonly SalesPriceComponentInput[];
  payments?: readonly SalesPaymentInput[];
  fxSnapshot?: {
    rate: string;
    source: string;
    observedAt: string;
  } | null;
  pricingNotes?: string | null;
}

export interface SalesContractUpdateRequest extends SalesContractCreateRequest {
  version: number;
  reason?: string | null;
}

export interface SalesContractCommandRequest {
  version: number;
  reason?: string | null;
}

export interface SalesPaymentCreateRequest extends SalesPaymentInput {
  version: number;
}

export interface SalesContractListQuery {
  reportProjection?:
    | 'PASSENGER_ROWS'
    | 'DISCOUNT'
    | 'FLIGHT_ALLOCATIONS'
    | 'VISA_APPLICANTS'
    | 'FINALIZED_HOTELS';
  /** Include historical cancellations when explicitly requesting the register. */
  recordSet?: 'REGISTERED';
  /** Confirmed contractual sales during fourteen Tehran days through this cutoff. */
  salesPeriodAsOf?: string;
  supplyType?: 'ALL' | 'FLOATING' | 'CHARTER' | undefined;
  customerType?: SalesReceivablesQuery['customerType'];
  agencyCustomerId?: string | undefined;
  search?: string;
  branchId?: string;
  ownerUserId?: string;
  originId?: string;
  destinationId?: string;
  serviceKind?: SalesServiceKind;
  status?: SalesContractStatus;
  settlementStatus?: SalesSettlementStatus;
  reservationStatus?: SalesReservationStatus;
  currencyCode?: string;
  createdFrom?: string;
  createdTo?: string;
  travelFrom?: string;
  travelTo?: string;
  sortBy?: 'createdAt' | 'updatedAt' | 'departureDate' | 'contractNumber';
  sortDirection?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface SalesBalance extends SalesMoney {
  confirmedPaid: string;
  pendingFinance: string;
  outstanding: string;
}

export function canViewSalesListProfit(permissions: readonly string[]) {
  return (
    permissions.includes('finance.read') ||
    permissions.includes('finance.journal.read')
  );
}

/** Restricted list projection. Null means incomplete, distinct from a zero margin. */
export interface SalesListProfit {
  forecast: readonly SalesMoney[] | null;
  actual: readonly SalesMoney[] | null;
}

export interface SalesContractSummary {
  profit?: SalesListProfit;
  /** Source row identifiers from this contract, with travel identities omitted. */
  allocationRows?: readonly { id: string }[];
  passengerRows?: readonly { id: string; displayName: string }[];
  hasDiscount?: boolean;
  confirmedAt?: string | null;
  issuerCompany?: { id: string; persianName: string } | null;
  isFloating?: boolean;
  travelDates?: {
    outbound: { date: string; calendar: 'persian' | 'gregorian' } | null;
    returning: { date: string; calendar: 'persian' | 'gregorian' } | null;
  };
  passengerComposition?: {
    adults: number;
    children2To6: number;
    children6To12: number;
    infants: number;
    childrenUnknownAge: number;
  };
  customerDocumentDeliveryApproved?: boolean;
  sellerName?: string | null;
  reservationContractChanged?: boolean;
  id: string;
  contractNumber: string;
  customerId: string;
  customerNameSnapshot: string;
  passengerNames: readonly string[];
  /** Maximum declared service-party total for aggregate legacy contracts. */
  passengerCount?: number;
  customerPhone?: string | null;
  originName?: string | null;
  destinationName?: string | null;
  ownerUserId: string;
  assignedUserId: string | null;
  branchId: string;
  originId: string;
  destinationId: string;
  departureDate: string;
  returnNotBefore: string | null;
  services: readonly SalesServiceKind[];
  status: SalesContractStatus;
  settlementStatus: SalesSettlementStatus;
  reservationStatus: SalesReservationStatus;
  balances: readonly SalesBalance[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface SalesContractDetail extends SalesContractSummary {
  cancellationProgress?: 'REQUESTED' | 'CANCELLED' | null;
  paymentTerms?: SalesPaymentTerms | null;
  buyerContact?: SalesBuyerContactV1 | null;
  tripType: SalesTripType;
  payerCustomerId: string;
  servicesDetail: readonly SalesServiceInput[];
  passengersDetail: readonly (SalesPassengerInput & {
    id: string;
    ageCategory: SalesPassengerAgeCategory;
  })[];
  ticketSelections: readonly SalesTicketSelectionInput[];
  hotelSelection: SalesHotelSelectionInput | null;
  priceComponents: readonly SalesPriceComponentInput[];
  payments: readonly (SalesPaymentInput & {
    destinationAccountTitle?: string | null;
    id: string;
    status: SalesPaymentStatus;
    createdByUserId?: string;
    createdByName?: string | null;
    createdAt: string;
    financeConfirmedAt: string | null;
    financeDecisionReason?: string | null;
  })[];
  fxSnapshot: SalesContractCreateRequest['fxSnapshot'];
  pricingNotes: string | null;
}

export interface SalesContractOutputV1 {
  version: 1;
  generatedAt: string;
  contract: SalesContractDetail;
  customer: {
    kind: 'person' | 'organization';
    address: string | null;
    phone?: string | null;
    landline?: string | null;
    postalCode?: string | null;
  };
  ownerName: string | null;
  company: {
    id: string;
    code: LegalEntityCode;
    persianName: string;
    latinName: string | null;
    website: string | null;
    brandingVersion: number;
  };
}

export interface SalesContractPage {
  data: readonly SalesContractSummary[];
  meta: { page: number; pageSize: number; total: number };
}

export interface SalesDashboard {
  data: {
    todayContracts: number;
    activeContracts: number;
    unpaidContracts: number;
    partiallySettledContracts: number;
    settledContracts: number;
    rialSales: string;
    foreignCommitments: readonly SalesMoney[];
    outstanding: readonly SalesMoney[];
    pendingFinancePayments: number;
    pendingReservationActions: number;
    salesByCounter: readonly {
      ownerUserId: string;
      amount: string;
      currencyCode: string;
    }[];
    conversionRate: null;
    conversionRateStatus: 'AWAITING_CUSTOMER_AFFAIRS_PUBLIC_CONTRACT';
  };
}

export interface SalesReceivablesQuery {
  ownerUserId?: string | undefined;
  supplyType?: 'ALL' | 'FLOATING' | 'CHARTER' | undefined;
  search?: string | undefined;
  settlementStatus?: SalesSettlementStatus | undefined;
  from?: string | undefined;
  to?: string | undefined;
  dateBasis?: 'CONTRACT' | 'TRAVEL' | undefined;
  originId?: string | undefined;
  destinationId?: string | undefined;
  customerType?: 'ALL' | 'AGENCY' | 'IN_PERSON' | undefined;
  agencyCustomerId?: string | undefined;
}

export interface SalesReceivables {
  data: {
    sellers?: readonly { id: string; name: string }[];
    balances: readonly SalesMoney[];
    contractCount: number;
    routes: readonly {
      originId: string;
      destinationId: string;
      label: string;
    }[];
    agencies: readonly { id: string; name: string }[];
  };
}

export interface SalesReservationRequestV1 {
  passengerAssignments?: readonly {
    childAgeBand?: SalesPassengerInput['childAgeBand'];
    customerId: string;
    displayNameSnapshot?: string;
    ageCategory: SalesPassengerAgeCategory;
    serviceClientKeys: readonly string[];
  }[];
  ticketSelections?: readonly SalesTicketSelectionInput[];
  version: 1;
  requestId: string;
  contractId: string;
  contractNumber: string;
  contractVersion: number;
  customerId: string;
  passengerIds: readonly string[];
  serviceSelections: readonly SalesServiceInput[];
  selectedTicketOfferIds: readonly string[];
  hotelSelection: SalesHotelSelectionInput | null;
  createdAt: string;
}

export interface SalesFinanceSubmissionV1 {
  version: 1;
  contractId: string;
  contractNumber: string;
  payerCustomerId: string;
  priceComponents: readonly SalesPriceComponentInput[];
  payments: readonly SalesPaymentInput[];
  occurredAt: string;
}

export interface SalesFinanceInboxPaymentV1 {
  contractCancelled?: boolean;
  confirmedAt?: string | null;
  checkCustody?: 'COLLECTION' | 'GUARANTEE';
  financeConfirmed?: boolean;
  financeVoided?: boolean;
  correction?: {
    reason: string | null;
    actorId: string | null;
    reviewedAt: string | null;
  };
  /** Existing Sales declaration; optional for historical payments. */
  destinationAccountTitle?: string | null;
  destinationAccountId?: string | null;
  version: 1;
  paymentId: string;
  contractId: string;
  contractNumber: string;
  customerId: string;
  customerNameSnapshot: string;
  branchId: string;
  amount: string;
  currencyCode: string;
  method: SalesPaymentMethod;
  description: string | null;
  paymentReference: string | null;
  dueAt: string;
  createdAt: string;
  createdByUserId: string;
  createdByName: string | null;
  contractVersion: number;
}

export interface SalesFinancePaymentConfirmedV1 {
  version: 1;
  eventId: string;
  contractId: string;
  paymentId: string;
  financePaymentReference: string;
  confirmedAt: string;
}

export const salesEndpoints = {
  profit: (id: string) =>
    `${SALES_API_PREFIX}/contracts/${encodeURIComponent(id)}/profit`,
  contracts: `${SALES_API_PREFIX}/contracts`,
  contract: (id: string) =>
    `${SALES_API_PREFIX}/contracts/${encodeURIComponent(id)}`,
  confirm: (id: string) =>
    `${SALES_API_PREFIX}/contracts/${encodeURIComponent(id)}/confirm`,
  cancel: (id: string) =>
    `${SALES_API_PREFIX}/contracts/${encodeURIComponent(id)}/cancel`,
  payments: (id: string) =>
    `${SALES_API_PREFIX}/contracts/${encodeURIComponent(id)}/payments`,
  reservationRequest: (id: string) =>
    `${SALES_API_PREFIX}/contracts/${encodeURIComponent(id)}/reservation-request`,
  audit: (id: string) =>
    `${SALES_API_PREFIX}/contracts/${encodeURIComponent(id)}/audit`,
  statusHistory: (id: string) =>
    `${SALES_API_PREFIX}/contracts/${encodeURIComponent(id)}/status-history`,
  dashboard: `${SALES_API_PREFIX}/dashboard`,
} as const;

export * from './insurance-extra';
export interface SalesContractProfitV1 {
  version: 1;
  complete: boolean;
  missingServiceKeys: readonly string[];
  missingServiceTitles: readonly string[];
  totals: readonly {
    currencyCode: string;
    salesAmount: string;
    purchaseAmount: string;
    profitAmount: string | null;
    /** Margin percentages use net sales in the same currency. Null means unavailable. */
    comparison?: {
      initialPurchaseAmount: string | null;
      initialProfitAmount: string | null;
      initialMarginPercent: string | null;
      actualMarginPercent: string | null;
      profitDifference: string | null;
    };
  }[];
  costs: readonly {
    serviceClientKeys: readonly string[];
    serviceTitles: readonly string[];
    source: 'RESERVATIONS' | 'FINANCE_TICKET' | 'INSURANCE';
    referenceId: string;
    amount: string;
    currencyCode: string;
  }[];
}

/** Explicit buyer correction; existing contract receipts and debt follow the new payer. */
export interface SalesContractPartyCorrectionV1 {
  version: number;
  reason: string;
  customerId: string;
  buyerContact: SalesBuyerContactV1 | null;
  transferFinancialHistory: true;
}

/** Explicit correction of a previously confirmed Sales contract. */
export interface SalesContractAmendmentV1 extends SalesContractUpdateRequest {
  passengerCategories: Readonly<Record<string, SalesPassengerAgeCategory>>;
  /** Roster correction only: retain the exact recorded contract components. */
  preserveContractPrices?: true;
}

export * from './passenger-flight-prices';

export * from './agency-commission';
export * from './passenger-deductions';
export * from './passenger-total-prices';

export * from './hotel-capacity-policy';

export * from './owner-actions';

export * from './legacy-service-parties';
export * from './passenger-completion';

export * from './legacy-row-prices';
