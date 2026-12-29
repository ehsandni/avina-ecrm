import type { AgencyGrade } from '../b2b-cooperation';

export const MASTER_DATA_CONTRACT_VERSION = 14 as const;
export { normalizeAirlineCode } from './airline-code';
export const MASTER_DATA_API_PREFIX = '/api/v1/master-data' as const;
export { MASTER_DATA_EDITABLE_FIELDS } from './editable-fields';
export type { MasterDataEditableField } from './editable-fields';

export const MASTER_DATA_RESOURCES = [
  'countries',
  'regions',
  'cities',
  'airports',
  'terminals',
  'rail-terminals',
  'currencies',
  'exchange-rates',
  'banks',
  'bank-branches',
  'payment-methods',
  'insurers',
  'insurance-plans',
  'insurance-coverages',
  'airlines',
  'aircraft-types',
  'cabin-classes',
  'baggage-rules',
  'manifest-templates',
  'rail-companies',
  'train-types',
  'bus-companies',
  'bus-types',
  'hotels',
  'hotel-chains',
  'room-types',
  'meal-services',
  'facilities',
  'composite-hotels',
  'organizations',
  'suppliers',
  'brokers',
  'travel-services',
  'organization-contacts',
  'leaders',
  'tour-types',
  'transfer-types',
  'cip-services',
  'visa-services',
  'acquaintance-methods',
  'lead-sources',
  'sales-channels',
  'lost-reasons',
  'customer-types',
  'tags',
  'campaign-types',
] as const;

export type MasterDataResource = (typeof MASTER_DATA_RESOURCES)[number];
export type MasterDataStatus = 'active' | 'inactive';
/** Additive v12 transport form fields. Under review remains inactive for legacy consumers. */
export const MASTER_TRANSPORT_FORM_RESOURCES = [
  'airlines',
  'aircraft-types',
  'baggage-rules',
  'rail-companies',
  'train-types',
  'bus-companies',
  'bus-types',
] as const;
export type MasterTransportFormResource =
  (typeof MASTER_TRANSPORT_FORM_RESOURCES)[number];
export type MasterTransportStatus = 'ACTIVE' | 'INACTIVE' | 'UNDER_REVIEW';
export function isMasterTransportFormResource(
  resource: string,
): resource is MasterTransportFormResource {
  return (MASTER_TRANSPORT_FORM_RESOURCES as readonly string[]).includes(
    resource,
  );
}
export type MasterRegionType = 'PROVINCE' | 'STATE' | 'REGION' | 'TERRITORY';
export type MasterTerminalType = 'DOMESTIC' | 'INTERNATIONAL' | 'MIXED' | 'VIP';
export type MasterCurrencyDisplayPolicy =
  'SYMBOL_BEFORE' | 'SYMBOL_AFTER' | 'CODE_BEFORE' | 'CODE_AFTER';
export type MasterPaymentMethodChannel =
  | 'CASH'
  | 'POS'
  | 'BANK_TRANSFER'
  | 'ONLINE_GATEWAY'
  | 'CREDIT'
  | 'WALLET'
  | 'OTHER';
export type MasterPaymentMethodDirection = 'RECEIPT' | 'PAYMENT' | 'BOTH';
export type MasterCollaborationStatus =
  'ACTIVE' | 'UNDER_REVIEW' | 'PURCHASE_SUSPENDED' | 'ENDED';
export type MasterOrganizationContactChannel =
  'PHONE' | 'WHATSAPP' | 'EMAIL' | 'TELEGRAM' | 'OTHER';
/** Nullable on legacy organizations; identity belongs to the shared organization. */
export const MASTER_ORGANIZATION_PERSON_TYPES = ['NATURAL', 'LEGAL'] as const;
export type MasterOrganizationPersonType =
  (typeof MASTER_ORGANIZATION_PERSON_TYPES)[number];
export const MASTER_ORGANIZATION_ROLE_CODES = [
  'AGENCY',
  'CORPORATE_CUSTOMER',
  'SUPPLIER',
  'AIRLINE',
  'HOTEL_PROVIDER',
  'INSURANCE_PROVIDER',
  'BUS_PROVIDER',
  'TOUR_OPERATOR',
  'BROKER',
  'RAIL_OPERATOR',
] as const;
export type MasterOrganizationRoleCode =
  (typeof MASTER_ORGANIZATION_ROLE_CODES)[number];
/** Additive v12 fields; omitted PATCH fields retain their saved values. */
export interface MasterPartnerProfileFields {
  englishName?: string | null;
  primaryContactId?: string | null;
  serviceCodes?: string | readonly string[];
}
export type MasterMealServiceCategory = 'MEAL_PLAN' | 'SERVICE';
export type MasterAircraftBodyType =
  'NARROW_BODY' | 'WIDE_BODY' | 'TURBOPROP' | 'REGIONAL' | 'OTHER';
export type MasterCabinType =
  'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';
export type MasterPassengerType = 'ADT' | 'CHD' | 'INF';
export type MasterBaggageUnit = 'KG' | 'PC';
export type MasterTransportRouteScope = 'ALL' | 'DOMESTIC' | 'INTERNATIONAL';
export type MasterManifestFileFormat = 'XLSX' | 'CSV' | 'XML' | 'JSON';
export type MasterManifestTemplateStatus = 'DRAFT' | 'ACTIVE' | 'EXPIRED';
export type MasterTrainCategory =
  'SLEEPER' | 'EXPRESS' | 'SALOON' | 'LUXURY' | 'OTHER';
export type MasterBusServiceClass = 'STANDARD' | 'VIP' | 'LUXURY' | 'OTHER';
export type MasterTourScope = 'DOMESTIC' | 'INTERNATIONAL' | 'BOTH';
export type MasterTransferServiceMode = 'PRIVATE' | 'SHARED';
export type MasterVisaValidityMode = 'DAYS' | 'PASSPORT_EXPIRY';
export type MasterCipPassengerScope = 'ADT' | 'CHD' | 'INF' | 'ALL';

export type MasterDataSortField =
  'displayOrder' | 'name' | 'code' | 'updatedAt';
export type MasterDataSortDirection = 'asc' | 'desc';

export {
  getMasterDataColumnFilters,
  type MasterDataColumnFilter,
} from './catalog-filters';

export interface MasterDataListQuery {
  columnFilter1?: string;
  columnFilter2?: string;
  /** Inclusive Gregorian ISO date (`YYYY-MM-DD`) applied to record creation time. */
  createdFrom?: string;
  /** Inclusive Gregorian ISO date (`YYYY-MM-DD`) applied to record creation time. */
  createdTo?: string;
  transportStatus?: MasterTransportStatus;
  search: string;
  status: 'all' | MasterDataStatus;
  sortBy: MasterDataSortField;
  sortDirection: MasterDataSortDirection;
  page: number;
  pageSize: number;
  countryId?: string;
  regionId?: string;
  cityId?: string;
  airportId?: string;
  bankId?: string;
  terminalType?: MasterTerminalType;
  paymentChannel?: MasterPaymentMethodChannel;
  paymentDirection?: MasterPaymentMethodDirection;
  organizationId?: string;
  /** Exact shared-organization role filter; additive for operational consumers. */
  organizationRole?: MasterOrganizationRoleCode;
  agencyGrade?: AgencyGrade;
  serviceId?: string;
  collaborationStatus?: MasterCollaborationStatus;
  providerConnected?: boolean;
  hasWhatsapp?: boolean;
  contactCompleteness?: 'all' | 'complete' | 'incomplete';
  chainId?: string;
  starRating?: number;
  referenceCapacity?: number;
  mealServiceCategory?: MasterMealServiceCategory;
  /** Meal-only lifecycle; under review remains inactive for legacy consumers. */
  mealServiceStatus?: 'active' | 'inactive' | 'under_review';
  facilityCategory?: string;
  saleableOnly?: boolean;
  insurerId?: string;
  currencyId?: string;
  destinationRegion?: string;
  supplierId?: string;
  tourScope?: MasterTourScope;
  transferServiceMode?: MasterTransferServiceMode;
  passengerScope?: MasterCipPassengerScope;
  busServiceClass?: MasterBusServiceClass;
}

export interface MasterDataRecord {
  id: string;
  resource: MasterDataResource;
  code: string;
  name: string;
  status: MasterDataStatus;
  attributes: Readonly<Record<string, string | number | boolean | null>>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MasterDataListResponse {
  data: readonly MasterDataRecord[];
  meta: { page: number; pageSize: number; total: number };
}

export interface MasterDataMutationRequest {
  values: Readonly<Record<string, string | number | readonly string[] | null>>;
  version?: number;
}

export interface MasterDataDeleteRequest {
  version: number;
}

export interface MasterDataDeleteResponse {
  data: { id: string; resource: MasterDataResource; deleted: true };
}

export interface MasterDataExportRequest {
  resource: MasterDataResource;
  format: 'xlsx' | 'pdf';
  filters: Omit<MasterDataListQuery, 'page' | 'pageSize'>;
  columns: readonly string[];
  locale: 'fa-IR';
  timezone: string;
}

export interface MasterDataExportOperation {
  id: string;
  status: 'AWAITING_DOCUMENTS_WORKER' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  artifactId: string | null;
  createdAt: string;
}

export type MasterCurrencyRateType = 'BUY' | 'SELL' | 'REFERENCE';
export type MasterCurrencyRateWorkflowStatus =
  'DRAFT' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

export interface MasterCurrencyRateDecisionRequest {
  expectedVersion: number;
  reason: string;
}

/** Additive v12 command: appends one or both manual quote sides atomically. */
export interface MasterCurrencyRateQuoteRequest {
  fromCurrencyCode: string;
  toCurrencyCode: string;
  buyRate?: string;
  sellRate?: string;
  source?: string;
  observedAt?: string;
  validFrom?: string;
  validTo?: string;
  correctionReason?: string;
}

export interface MasterCurrencyRateRecord {
  id: string;
  fromCurrencyId: string;
  toCurrencyId: string;
  fromCurrencyCode: string;
  toCurrencyCode: string;
  rate: string;
  rateType: MasterCurrencyRateType;
  source: string;
  observedAt: string;
  validFrom: string;
  validTo: string | null;
  status: MasterCurrencyRateWorkflowStatus;
  createdByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  version: number;
  isAuthoritative: false;
}

export interface MasterDataAuditRecord {
  id: string;
  actorUserId: string;
  actorBranchId: string;
  action: string;
  resource: string;
  entityId: string | null;
  outcome: 'SUCCESS' | 'FAILURE';
  beforeSnapshot: unknown;
  afterSnapshot: unknown;
  traceId: string | null;
  entityVersion: number | null;
  reason: string | null;
  occurredAt: string;
}

export interface MasterOrganizationContactUnmasked {
  id: string;
  phone: string | null;
  email: string | null;
  nationalId?: string | null;
}

export interface MasterOrganizationAddressV1 {
  id: string;
  organizationId: string;
  countryId: string | null;
  countryName: string | null;
  cityId: string | null;
  cityName: string | null;
  label: string;
  postalCode: string | null;
  addressLine: string;
  isPrimary: boolean;
  displayOrder: number;
  isActive: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MasterOrganizationAddressMutationV1 {
  countryId?: string | null;
  cityId?: string | null;
  label: string;
  postalCode?: string | null;
  addressLine: string;
  isPrimary?: boolean;
  displayOrder?: number;
  isActive?: boolean;
  version?: number;
}

export interface MasterOrganizationSupplierSummary {
  suppliers: {
    total: number;
    activeCollaboration: number;
    contracted: null;
    providerConnected: number;
  };
  brokers: {
    total: number;
    active: number;
    coveredCities: number;
    incomplete: number;
  };
  contacts: {
    total: number;
    active: number;
    whatsapp: number;
    incomplete: number;
  };
  collaboration: Record<MasterCollaborationStatus, number>;
}

export interface MasterAccommodationSummary {
  hotels: {
    total: number;
    saleable: number;
    countries: number;
    cities: number;
    incomplete: number;
  };
  chains: {
    total: number;
    active: number;
    memberHotels: number;
    incomplete: number;
  };
  roomTypes: {
    total: number;
    active: number;
    standardCapacity: number;
    pendingDomainApproval: number;
  };
  mealServices: {
    total: number;
    active: number;
    mealPlans: number;
    needsReview: number;
  };
  facilities: {
    total: number;
    active: number;
    categories: number;
    missingIcon: number;
  };
  compositeHotels: {
    total: number;
    active: number;
    uniqueMemberHotels: number;
    needsReview: number;
  };
}

export interface MasterInsuranceSummary {
  insurers: {
    total: number;
    active: number;
    countries: number;
    missingLogo: number;
  };
  plans: {
    total: number;
    active: number;
    expiringSoon: number;
    destinations: number;
  };
  coverages: {
    total: number;
    active: number;
    currencies: number;
    needsReview: number;
  };
}

export interface MasterTravelServicesSummary {
  leaders: {
    total: number;
    active: number;
    destinations: number;
    multilingual?: number;
    incompleteDocuments: null;
  };
  tourTypes: {
    total: number;
    active: number;
    domestic: number;
    international: number;
  };
  transferTypes: {
    total: number;
    active: number;
    private: number;
    shared: number;
  };
  cipServices: {
    total: number;
    active: number;
    airports: number;
    providers: number;
  };
  visaServices: {
    total: number;
    active: number;
    countries: number;
    incompleteGuidance: number;
  };
  busCompanies: {
    total: number;
    active: number;
    organizations: number;
    providers: number;
  };
  busTypes: {
    total: number;
    active: number;
    amenities: number;
    companies: null;
  };
}
export type MasterHotelImportDuplicateBehavior = 'SKIP' | 'UPDATE';

export interface MasterHotelImportIssue {
  rowNumber?: number;
  column?: string;
  code: string;
  message: string;
}

export interface MasterHotelImportPreview {
  sessionId: string;
  previewToken: string;
  previewExpiresAt: string;
  templateVersion: 'HOTEL_IMPORT_V1';
  scope: {
    countryId: string;
    cityId: string;
    country: string;
    city: string;
  };
  mapping: Readonly<Record<string, string>>;
  security: {
    entryCount: number;
    uncompressedBytes: number;
    formulaCount: 0;
    externalLinkCount: 0;
    macroCount: 0;
    ignoredWebsiteHyperlinkCount?: number;
    malwareScanStatus: 'UNAVAILABLE';
  };
  counts: { rows: number; invalid: number; duplicates: number };
  rows: readonly {
    rowNumber: number;
    code: string;
    englishName: string;
    city: string;
    starRating: number | null;
    mealServiceCode: string | null;
    defaultRoomType: string | null;
    facilityCount: number;
    persianName?: string | null;
    website?: string | null;
    freeSale?: boolean | null;
    isActive: boolean;
    duplicate: boolean;
  }[];
  issues: readonly MasterHotelImportIssue[];
  warnings: readonly MasterHotelImportIssue[];
  previewTruncated: boolean;
  atomicCommit: true;
}

export interface MasterHotelImportCommitRequest {
  previewToken: string;
  idempotencyKey: string;
  duplicateBehavior: MasterHotelImportDuplicateBehavior;
  createMissingReferences: boolean;
}

export interface MasterHotelImportCommitResult {
  sessionId: string;
  status: 'COMPLETED';
  counts: {
    rows: number;
    valid: number;
    invalid: number;
    duplicates: number;
    created: number;
    updated: number;
    skipped: number;
  };
  committedAt: string | null;
}

export const MASTER_HOTEL_RATE_FACTOR_KEYS = [
  'double',
  'single',
  'triple',
  'childWithBed',
  'childWithoutBed',
  'infant',
] as const;
export type MasterHotelRateFactorKey =
  (typeof MASTER_HOTEL_RATE_FACTOR_KEYS)[number];
export type MasterHotelRateFactorsV1 = Record<MasterHotelRateFactorKey, string>;

export interface MasterHotelRateGridRowV1 {
  id?: string;
  hotelId: string;
  hotelVersion: number;
  hotelName: string;
  starRating: number | null;
  included: boolean;
  baseAmount: string | null;
  factors: MasterHotelRateFactorsV1;
}

export interface MasterHotelRatePeriodSaveV1 {
  branchId: string;
  cityId: string;
  title: string;
  checkIn: string;
  checkOut: string;
  currencyCode: string;
  reason: string;
  rows: readonly MasterHotelRateGridRowV1[];
  expectedVersion?: number;
}

export interface MasterHotelRatePeriodSummaryV1 {
  id: string;
  branchId: string;
  cityId: string;
  cityName: string;
  title: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  currentVersion: number;
  currencyCode: string;
  includedHotels: number;
  totalHotels: number;
  updatedAt: string;
  updatedByUserId: string;
}

export interface MasterHotelRatePeriodDetailV1 extends MasterHotelRatePeriodSummaryV1 {
  pricingBasis: 'ROOM_PER_NIGHT';
  reason: string;
  rows: readonly MasterHotelRateGridRowV1[];
}

export const masterDataEndpoints = {
  list: (resource: MasterDataResource) =>
    `${MASTER_DATA_API_PREFIX}/${resource}` as const,
  detail: (resource: MasterDataResource, id: string) =>
    `${MASTER_DATA_API_PREFIX}/${resource}/${encodeURIComponent(id)}` as const,
  status: (resource: MasterDataResource, id: string) =>
    `${MASTER_DATA_API_PREFIX}/${resource}/${encodeURIComponent(id)}/status` as const,
  currencyRates: `${MASTER_DATA_API_PREFIX}/currency-rates` as const,
  currencyRateQuotes:
    `${MASTER_DATA_API_PREFIX}/currency-rates/quotes` as const,
  currentCurrencyRate:
    `${MASTER_DATA_API_PREFIX}/currency-rates/current` as const,
  currencyRateDecision: (id: string, action: 'approve' | 'reject') =>
    `${MASTER_DATA_API_PREFIX}/currency-rates/${encodeURIComponent(id)}/${action}` as const,
  audit: (resource: string, entityId: string) =>
    `${MASTER_DATA_API_PREFIX}/audit/${encodeURIComponent(resource)}/${encodeURIComponent(entityId)}` as const,
  unmaskOrganizationContact: (id: string) =>
    `${MASTER_DATA_API_PREFIX}/organization-contacts/${encodeURIComponent(id)}/unmask` as const,
  organizationAddresses: (organizationId: string) =>
    `${MASTER_DATA_API_PREFIX}/organizations/${encodeURIComponent(organizationId)}/addresses` as const,
  organizationAddress: (organizationId: string, addressId: string) =>
    `${MASTER_DATA_API_PREFIX}/organizations/${encodeURIComponent(organizationId)}/addresses/${encodeURIComponent(addressId)}` as const,
  organizationSupplierSummary:
    `${MASTER_DATA_API_PREFIX}/organizations-suppliers/summary` as const,
  accommodationSummary:
    `${MASTER_DATA_API_PREFIX}/accommodation/summary` as const,
  insuranceSummary: `${MASTER_DATA_API_PREFIX}/insurance/summary` as const,
  travelServicesSummary:
    `${MASTER_DATA_API_PREFIX}/travel-services-catalog/summary` as const,
  hotelImportPreview:
    `${MASTER_DATA_API_PREFIX}/hotel-imports/preview` as const,
  hotelImportCommit: (sessionId: string) =>
    `${MASTER_DATA_API_PREFIX}/hotel-imports/${encodeURIComponent(sessionId)}/commit` as const,
  hotelRatePeriods: `${MASTER_DATA_API_PREFIX}/hotel-rate-periods` as const,
  hotelRatePeriod: (id: string) =>
    `${MASTER_DATA_API_PREFIX}/hotel-rate-periods/${encodeURIComponent(id)}` as const,
  hotelRateOptions:
    `${MASTER_DATA_API_PREFIX}/hotel-rate-periods/options` as const,

  exports: `${MASTER_DATA_API_PREFIX}/exports` as const,
  excelDownload: `${MASTER_DATA_API_PREFIX}/exports/xlsx/download` as const,
  exportStatus: (id: string) =>
    `${MASTER_DATA_API_PREFIX}/exports/${encodeURIComponent(id)}` as const,
};
