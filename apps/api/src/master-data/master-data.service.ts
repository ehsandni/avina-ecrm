import type { Prisma } from '@nora/database';
import {
  isWebsiteProfile,
  profileDeletionSites,
  withdrawWebsiteProfile,
} from '../site-commerce/profile-withdrawal';
import type { DisplayLanguage } from '../common/i18n/language';
import {
  validateBankBranchMetadata,
  validateBankInstitutionFields,
} from './bank-institution-fields';
import {
  FACILITY_NAME_MAX_CHARACTERS,
  postgresCharacterLength,
} from './facility-text';
import { randomUUID } from 'node:crypto';
import {
  preparePartnerDossier,
  partnerDossierAccessValues,
} from './partner-dossier.policy';
import { brokerCityIds, brokerLeaderDrafts } from './broker-form.policy';
import { columnFilterWhere } from './catalog-filters';
import {
  normalizeOrganizationNationalId,
  rethrowOrganizationIdentityError,
} from './organization-identity.policy';
import { createHash } from 'node:crypto';

import {
  changedDeniedFields,
  normalizeAirlineCode,
  hasAccessControl,
  isMasterTransportFormResource,
} from '@nora/contracts';
import { transportStatusData } from './transport-form.policy';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MASTER_DATA_RESOURCES,
  type AuthenticatedActor,
  type MasterDataListQuery,
  type MasterDataResource,
  type MasterDataDeleteResponse,
  type MasterDataRecord,
} from '@nora/contracts';

import { assertGenericCurrencyRateMutationAllowed } from './currency-rate.policy';
import { buildMasterDataXlsx, MASTER_DATA_XLSX_MIME } from './master-data.xlsx';
import { MasterDataContactCrypto } from './master-data-contact.crypto';
import { isMasterDataDependencyError } from './master-data-deletion.policy';
import { prepareTourTypeForm } from './tour-type-form.policy';
import { prepareTerminalForm } from './terminal-form.policy';
import {
  prepareMealServiceForm,
  rethrowMealServiceWriteError,
} from './meal-service-form.policy';
import {
  completeTravelReferenceDetails,
  prepareTravelReferenceForm,
} from './travel-reference-form.policy';
import { normalizeMasterDataImages } from './public-image-storage';
import {
  type DirectoryListQuery,
  MasterDataRepository,
  toMasterDataRecord,
} from './master-data.repository';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const codePattern = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
const organizationRoles = new Set([
  'AGENCY',
  'CORPORATE_CUSTOMER',
  'SUPPLIER',
  'AIRLINE',
  'HOTEL_PROVIDER',
  'INSURANCE_PROVIDER',
  'BUS_PROVIDER',
  'RAIL_OPERATOR',
  'TOUR_OPERATOR',
  'BROKER',
]);

const autoCodeAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const compactCodeRules: Partial<
  Record<MasterDataResource, { alphabet: string; length: number }>
> = {
  currencies: { alphabet: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', length: 3 },
};
const resourceCodePrefixes: Record<MasterDataResource, string> = {
  countries: 'CNT',
  regions: 'REGION',
  cities: 'CITY',
  airports: 'AIRPORT',
  terminals: 'TERMINAL',
  'rail-terminals': 'RAIL_TERMINAL',
  currencies: 'CUR',
  'exchange-rates': 'RATE',
  banks: 'BANK',
  'bank-branches': 'BANK_BRANCH',
  'payment-methods': 'PAYMENT_METHOD',
  insurers: 'INS',
  'insurance-plans': 'INS_PLAN',
  'insurance-coverages': 'INS_COVERAGE',
  airlines: 'AIR',
  'aircraft-types': 'AIRCRAFT',
  'cabin-classes': 'CABIN',
  'baggage-rules': 'BAGGAGE',
  'manifest-templates': 'MANIFEST',
  'rail-companies': 'RAIL',
  'train-types': 'TRAIN',
  'bus-companies': 'BUS',
  'bus-types': 'BUS_TYPE',
  hotels: 'HOTEL',
  'hotel-chains': 'HOTEL_CHAIN',
  'room-types': 'ROOM_TYPE',
  'meal-services': 'MEAL_SERVICE',
  facilities: 'FACILITY',
  'composite-hotels': 'COMPOSITE_HOTEL',
  organizations: 'ORG',
  suppliers: 'SUPPLIER',
  brokers: 'BROKER',
  'travel-services': 'SERVICE',
  'organization-contacts': 'CONTACT',
  leaders: 'LEADER',
  'tour-types': 'TOUR',
  'transfer-types': 'TRANSFER',
  'cip-services': 'CIP',
  'visa-services': 'VISA',
  'acquaintance-methods': 'ACQ',
  'lead-sources': 'LEAD_SOURCE',
  'sales-channels': 'SALES_CHANNEL',
  'lost-reasons': 'LOST_REASON',
  'customer-types': 'CUSTOMER_TYPE',
  tags: 'TAG',
  'campaign-types': 'CAMPAIGN_TYPE',
};

function autoCodeSource(
  values: Record<string, string | number | readonly string[] | null>,
): string {
  for (const field of [
    'displayName',
    'name',
    'legalName',
    'englishName',
    'bookingCode',
  ]) {
    const value = values[field];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  for (const field of ['fullName', 'organizationId']) {
    const value = values[field];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  throw new BadRequestException('نام رکورد برای تولید کد داخلی الزامی است.');
}

function hashToken(seed: string, alphabet: string, length: number): string {
  const digest = createHash('sha256').update(seed, 'utf8').digest();
  return Array.from(
    { length },
    (_, index) => alphabet[(digest[index] ?? 0) % alphabet.length],
  ).join('');
}

const regionTypes = new Set(['PROVINCE', 'STATE', 'REGION', 'TERRITORY']);
const terminalTypes = new Set(['DOMESTIC', 'INTERNATIONAL', 'MIXED', 'VIP']);
const currencyDisplayPolicies = new Set([
  'SYMBOL_BEFORE',
  'SYMBOL_AFTER',
  'CODE_BEFORE',
  'CODE_AFTER',
]);
const paymentChannels = new Set([
  'CASH',
  'POS',
  'BANK_TRANSFER',
  'ONLINE_GATEWAY',
  'CREDIT',
  'WALLET',
  'OTHER',
]);
const paymentDirections = new Set(['RECEIPT', 'PAYMENT', 'BOTH']);
const collaborationStatuses = new Set([
  'ACTIVE',
  'UNDER_REVIEW',
  'PURCHASE_SUSPENDED',
  'ENDED',
]);
const contactChannels = new Set([
  'PHONE',
  'WHATSAPP',
  'EMAIL',
  'TELEGRAM',
  'OTHER',
]);
const mealServiceCategories = new Set(['MEAL_PLAN', 'SERVICE']);
const aircraftBodyTypes = new Set([
  'NARROW_BODY',
  'WIDE_BODY',
  'TURBOPROP',
  'REGIONAL',
  'OTHER',
]);
const cabinTypes = new Set(['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST']);
const passengerTypes = new Set(['ADT', 'CHD', 'INF']);
const baggageUnits = new Set(['KG', 'PC']);
const transportRouteScopes = new Set(['ALL', 'DOMESTIC', 'INTERNATIONAL']);
const manifestFileFormats = new Set(['XLSX', 'CSV', 'XML', 'JSON']);
const manifestStatuses = new Set(['DRAFT', 'ACTIVE', 'EXPIRED']);
const trainCategories = new Set([
  'SLEEPER',
  'EXPRESS',
  'SALOON',
  'LUXURY',
  'OTHER',
]);
const busServiceClasses = new Set(['STANDARD', 'VIP', 'LUXURY', 'OTHER']);
const tourScopes = new Set(['DOMESTIC', 'INTERNATIONAL', 'BOTH']);
const transferServiceModes = new Set(['PRIVATE', 'SHARED']);
const cipPassengerScopes = new Set(['ADT', 'CHD', 'INF', 'ALL']);

function isValidIso2(value: string): boolean {
  if (!/^[A-Z]{2}$/.test(value)) return false;
  const label = new Intl.DisplayNames(['en'], { type: 'region' }).of(value);
  return Boolean(label && label !== value && label !== 'Unknown Region');
}

function isValidIanaTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

function referenceIds(value: unknown, label: string): string[] {
  const ids = (
    Array.isArray(value) ? value.map(String) : String(value ?? '').split(',')
  )
    .map((item) => item.trim())
    .filter(Boolean);
  const unique = [...new Set(ids)];
  if (
    unique.length > 100 ||
    unique.length !== ids.length ||
    unique.some((id) => !uuidPattern.test(id))
  )
    throw new BadRequestException(
      `${label} باید فهرست UUID یکتا و معتبر باشد.`,
    );
  return unique;
}

function normalizedWebsite(value: unknown): string | null {
  const website = String(value ?? '').trim();
  if (!website) return null;
  if (
    website.length > 320 ||
    !/^(https?:\/\/)?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(?:[/:?#].*)?$/i.test(
      website,
    )
  )
    throw new BadRequestException('نشانی وب‌سایت معتبر نیست.');
  return website;
}

function normalizeManufacturerModel(value: unknown): {
  manufacturer: string;
  model: string;
} {
  if (typeof value !== 'string')
    throw new BadRequestException('سازنده و مدل باید متن باشد.');
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (!normalized || normalized.length > 240)
    throw new BadRequestException(
      'سازنده و مدل الزامی و حداکثر ۲۴۰ نویسه است.',
    );
  const explicitParts = normalized
    .split(/\s*[/|،,]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const [manufacturer = '', ...modelParts] =
    explicitParts.length > 1
      ? explicitParts
      : normalized.split(/\s+/).filter(Boolean);
  const model = modelParts.join(explicitParts.length > 1 ? ' / ' : ' ').trim();
  if (!manufacturer || !model)
    throw new BadRequestException(
      'سازنده و مدل را به صورت «Airbus / A320-200» وارد کنید.',
    );
  if (manufacturer.length > 120 || model.length > 120)
    throw new BadRequestException('سازنده یا مدل بیش از حد مجاز است.');
  return { manufacturer, model };
}

const allowedFields: Record<MasterDataResource, readonly string[]> = {
  countries: [
    'iso2Code',
    'name',
    'englishName',
    'gmtOffset',
    'displayOrder',
    'logoFileReference',
    'sourceMainImage',
    'sourceGalleryImages',
  ],
  regions: ['code', 'name', 'englishName', 'countryId'],
  cities: [
    'code',
    'name',
    'englishName',
    'countryId',
    'regionId',
    'sourceMainImage',
    'sourceGalleryImages',
  ],
  airports: [
    'name',
    'englishName',
    'countryId',
    'cityId',
    'iataCode',
    'icaoCode',
    'ianaTimezone',
    'latitude',
    'longitude',
  ],
  terminals: [
    'code',
    'name',
    'englishName',
    'airportId',
    'terminalType',
    'gateCount',
    'operatingHoursMode',
    'opensAt',
    'closesAt',
  ],
  'rail-terminals': [
    'name',
    'englishName',
    'cityId',
    'logoFileReference',
    'operatingHoursMode',
    'opensAt',
    'closesAt',
    'displayOrder',
  ],
  currencies: [
    'code',
    'name',
    'englishName',
    'symbol',
    'exchangeUnit',
    'roundingMethod',
    'minorName',
    'minorEnglishName',
    'abbreviation',
    'accountingNote',
    'decimalDigits',
    'unitsPerUsd',
    'tomanPerUnit',
    'displayPolicy',
  ],
  'exchange-rates': [
    'allowInverse',
    'fromCurrencyCode',
    'toCurrencyCode',
    'rate',
    'rateType',
    'source',
    'observedAt',
    'validFrom',
    'validTo',
    'correctionReason',
  ],
  banks: [
    'code',
    'name',
    'englishName',
    'countryId',
    'swiftCode',
    'institutionKind',
    'publicRelationsPhone',
    'website',
    'description',
    'descriptionEn',
    'logoFileReference',
  ],
  'bank-branches': [
    'code',
    'name',
    'englishName',
    'swiftCode',
    'website',
    'bankId',
    'cityId',
    'address',
    'phone',
  ],
  'payment-methods': [
    'code',
    'name',
    'englishName',
    'description',
    'channel',
    'direction',
    'requiresManualApproval',
    'displayOrder',
  ],
  insurers: [
    'code',
    'name',
    'englishName',
    'organizationId',
    'countryId',
    'logoFileReference',
  ],
  'insurance-plans': [
    'code',
    'name',
    'englishName',
    'insurerId',
    'destinationRegion',
    'supplierId',
    'tourScope',
    'transferServiceMode',
    'passengerScope',
    'busServiceClass',
    'minimumAge',
    'maximumAge',
    'validFrom',
    'validTo',
    'description',
    'coverageIds',
  ],
  'insurance-coverages': [
    'code',
    'name',
    'englishName',
    'currencyId',
    'coverageLimit',
    'deductibleAmount',
    'description',
  ],
  airlines: [
    'airlineCodes',
    'name',
    'englishName',
    'countryId',
    'logoFileReference',
  ],
  'aircraft-types': [
    'name',
    'englishName',
    'manufacturer',
    'model',
    'manufacturerModel',
  ],
  'cabin-classes': ['englishName', 'bookingCode', 'cabinType', 'displayOrder'],
  'baggage-rules': [
    'name',
    'airlineId',
    'cabinClassId',
    'passengerType',
    'routeScope',
    'allowance',
    'unit',
    'pieceCount',
    'description',
  ],
  'manifest-templates': [
    'name',
    'airlineId',
    'destinationCityId',
    'versionNumber',
    'fileFormat',
    'fileReferenceId',
    'sheetName',
    'headerRow',
    'dateFormat',
    'requiredColumns',
    'columnOrder',
    'validFrom',
    'validTo',
    'publicationStatus',
  ],
  'rail-companies': [
    'name',
    'englishName',
    'organizationId',
    'countryId',
    'logoFileReference',
  ],
  'train-types': [
    'name',
    'englishName',
    'manufacturer',
    'model',
    'category',
    'amenities',
    'facilityIds',
  ],
  'bus-companies': [
    'name',
    'englishName',
    'organizationId',
    'countryId',
    'logoFileReference',
  ],
  'bus-types': [
    'name',
    'englishName',
    'manufacturerModel',
    'serviceClass',
    'amenities',
    'facilityIds',
  ],
  hotels: [
    'currencyId',
    'name',
    'englishName',
    'identificationCode',
    'cityId',
    'chainId',
    'starRating',
    'address',
    'description',
    'hotelRules',
    'serviceLevel',
    'internalNote',
    'sourceDestination',
    'sourceRefundRules',
    'sourceMainImage',
    'sourceGalleryImages',
    'sourceFeatured',
    'freeSale',
    'website',
    'checkInTime',
    'checkOutTime',
    'isSaleableReference',
    'mealServiceIds',
    'roomTypeIds',
    'facilityIds',
    'logoFileReference',
  ],
  'hotel-chains': [
    'name',
    'englishName',
    'countryId',
    'website',
    'logoFileReference',
  ],
  'room-types': [
    'name',
    'englishName',
    'referenceCapacity',
    'usageDescription',
  ],
  'meal-services': ['code', 'name', 'englishName', 'category', 'includedMeals'],
  facilities: ['name', 'englishName', 'category', 'displayOrder'],
  'composite-hotels': [
    'name',
    'englishName',
    'cityId',
    'usageCondition',
    'isSaleableReference',
    'memberHotelIds',
    'backupMemberIds',
  ],
  organizations: [
    'code',
    'legalName',
    'roleCodes',
    'personType',
    'nationalId',
    'registrationNumber',
    'economicCode',
    'tourismLicenseNumber',
    'importReviewFields',
    'logoFileReference',
  ],
  suppliers: [
    'dossierVersion',
    'dossierEmail',
    'dossierMobile',
    'dossierAddress',
    'dossierImport',
    'name',
    'englishName',
    'address',
    'primaryPhone',
    'primaryContactId',
    'organizationId',
    'countryId',
    'cityId',
    'externalProviderReference',
    'collaborationStatus',
    'serviceCodes',
    'logoFileReference',
  ],
  brokers: [
    'dossierVersion',
    'dossierEmail',
    'dossierMobile',
    'dossierAddress',
    'dossierImport',
    'cityIds',
    'boardText',
    'primaryPhone',
    'leaderDrafts',
    'englishName',
    'primaryContactId',
    'code',
    'name',
    'organizationId',
    'countryId',
    'cityId',
    'collaborationStatus',
    'serviceCodes',
    'logoFileReference',
  ],
  'travel-services': ['code', 'name', 'englishName'],
  'organization-contacts': [
    'organizationId',
    'fullName',
    'jobTitle',
    'preferredChannel',
    'phone',
    'email',
    'nationalId',
    'hasWhatsapp',
    'isPrimary',
  ],
  leaders: [
    'code',
    'name',
    'brokerId',
    'englishName',
    'cityId',
    'languages',
    'expertise',
    'destinations',
    'primaryPhone',
    'roamingPhone',
    'welcomeSignCode',
    'operationalNotes',
  ],
  'tour-types': [
    'code',
    'name',
    'englishName',
    'scope',
    'description',
    'displayOrder',
  ],
  'transfer-types': [
    'code',
    'name',
    'englishName',
    'vehicleType',
    'serviceMode',
    'suggestedCapacity',
    'suggestedCapacityMin',
    'description',
    'displayOrder',
  ],
  'cip-services': [
    'code',
    'name',
    'englishName',
    'airportId',
    'supplierId',
    'passengerScope',
    'includedItems',
    'description',
    'displayOrder',
  ],
  'visa-services': [
    'code',
    'name',
    'englishName',
    'countryId',
    'sourceMainImage',
    'sourceGalleryImages',
    'visaType',
    'referenceValidityDays',
    'referenceValidityMode',
    'guidanceFileReference',
    'requiredDocumentNames',
    'description',
    'displayOrder',
  ],
  'acquaintance-methods': [
    'name',
    'englishName',
    'description',
    'displayOrder',
  ],
  'lead-sources': ['name', 'englishName', 'description', 'displayOrder'],
  'sales-channels': ['name', 'englishName', 'description', 'displayOrder'],
  'lost-reasons': ['name', 'englishName', 'description', 'displayOrder'],
  'customer-types': ['name', 'englishName', 'description', 'displayOrder'],
  tags: ['name', 'englishName', 'description', 'colorHex', 'displayOrder'],
  'campaign-types': ['name', 'englishName', 'description', 'displayOrder'],
};

for (const resource of MASTER_DATA_RESOURCES) {
  if (resource === 'exchange-rates') continue;
  if (!allowedFields[resource].includes('displayOrder'))
    allowedFields[resource] = [...allowedFields[resource], 'displayOrder'];
}

const requiredFields: Record<MasterDataResource, readonly string[]> = {
  countries: ['iso2Code', 'name'],
  regions: ['name', 'countryId'],
  cities: ['name', 'countryId'],
  airports: ['name', 'countryId', 'cityId', 'iataCode'],
  terminals: ['name', 'airportId', 'terminalType'],
  'rail-terminals': ['name'],
  currencies: ['code', 'name'],
  'exchange-rates': ['fromCurrencyCode', 'toCurrencyCode', 'rate'],
  banks: ['name', 'countryId'],
  'bank-branches': ['code', 'name', 'bankId', 'cityId'],
  'payment-methods': ['name', 'channel', 'direction'],
  insurers: ['name', 'countryId'],
  'insurance-plans': [
    'name',
    'insurerId',
    'destinationRegion',
    'minimumAge',
    'validFrom',
    'coverageIds',
  ],
  'insurance-coverages': ['name', 'currencyId', 'coverageLimit'],
  airlines: ['airlineCodes', 'name'],
  // The current UI submits a single manufacturerModel value. Legacy clients may
  // still submit manufacturer/model separately, so aircraft validation happens
  // in prepare() after the compatibility payload has been normalized.
  'aircraft-types': [],
  'cabin-classes': ['bookingCode'],
  'baggage-rules': ['name', 'airlineId', 'passengerType', 'allowance', 'unit'],
  'manifest-templates': ['name', 'airlineId', 'destinationCityId'],
  'rail-companies': ['name', 'countryId'],
  'train-types': ['name', 'manufacturer', 'model', 'category'],
  'bus-companies': ['name', 'countryId'],
  'bus-types': ['name', 'manufacturerModel', 'serviceClass'],
  hotels: ['name', 'cityId'],
  'hotel-chains': ['name', 'countryId'],
  'room-types': ['name'],
  'meal-services': ['name', 'category'],
  facilities: ['name'],
  'composite-hotels': ['name', 'memberHotelIds'],
  organizations: ['legalName', 'roleCodes'],
  suppliers: [],
  brokers: ['name'],
  'travel-services': ['name'],
  'organization-contacts': ['organizationId', 'fullName', 'preferredChannel'],
  leaders: ['name', 'cityId', 'languages', 'destinations'],
  'tour-types': ['name', 'scope'],
  'transfer-types': ['name', 'vehicleType', 'serviceMode'],
  'cip-services': ['name', 'airportId', 'passengerScope', 'includedItems'],
  'visa-services': ['name', 'countryId', 'visaType'],
  'acquaintance-methods': ['name'],
  'lead-sources': ['name'],
  'sales-channels': ['name'],
  'lost-reasons': ['name'],
  'customer-types': ['name'],
  tags: ['name'],
  'campaign-types': ['name'],
};

function resourceOf(value: string): MasterDataResource {
  if (!(MASTER_DATA_RESOURCES as readonly string[]).includes(value))
    throw new NotFoundException('منبع اطلاعات پایه معتبر نیست.');
  return value as MasterDataResource;
}

function branchOf(actor: AuthenticatedActor, requested?: string): string {
  const branchId = requested ?? actor.branchIds[0];
  if (!branchId || !actor.branchIds.includes(branchId))
    throw new ForbiddenException('شعبه مجاز برای این عملیات مشخص نشده است.');
  return branchId;
}

type ExportInput = {
  resource: string;
  format: 'xlsx' | 'pdf';
  filters: Record<string, unknown>;
  columns: string[];
  locale: 'fa-IR';
  timezone: string;
};

const MAX_DIRECT_EXPORT_ROWS = 10_000;

function assertDateRange(from: unknown, to: unknown) {
  const values = [from, to].filter(
    (value): value is string => value !== undefined,
  );
  for (const value of values) {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value
    )
      throw new BadRequestException(
        'تاریخ فیلتر باید معتبر و به صورت YYYY-MM-DD باشد.',
      );
  }
  if (typeof from === 'string' && typeof to === 'string' && from > to)
    throw new BadRequestException(
      'تاریخ شروع فیلتر نمی‌تواند بعد از تاریخ پایان باشد.',
    );
}

function validateExportInput(input: ExportInput): MasterDataResource {
  const resource = resourceOf(input.resource);
  const allowedFilterKeys = [
    'columnFilter1',
    'columnFilter2',
    'createdFrom',
    'createdTo',
    'search',
    'status',
    'transportStatus',
    'sortBy',
    'sortDirection',
    'countryId',
    'regionId',
    'cityId',
    'airportId',
    'bankId',
    'chainId',
    'terminalType',
    'paymentChannel',
    'paymentDirection',
    'organizationId',
    'organizationRole',
    'agencyGrade',
    'serviceId',
    'insurerId',
    'currencyId',
    'supplierId',
    'collaborationStatus',
    'providerConnected',
    'hasWhatsapp',
    'contactCompleteness',
    'starRating',
    'referenceCapacity',
    'mealServiceCategory',
    'mealServiceStatus',
    'facilityCategory',
    'saleableOnly',
    'insurerId',
    'currencyId',
    'destinationRegion',
  ];
  if (
    Object.keys(input.filters).some((key) => !allowedFilterKeys.includes(key))
  )
    throw new BadRequestException('فیلتر خروجی خارج از allowlist است.');
  if (
    input.filters.search !== undefined &&
    (typeof input.filters.search !== 'string' ||
      input.filters.search.length > 100)
  )
    throw new BadRequestException('جست‌وجوی خروجی معتبر نیست.');
  assertDateRange(input.filters.createdFrom, input.filters.createdTo);
  if (
    input.filters.status !== undefined &&
    !['all', 'active', 'inactive'].includes(String(input.filters.status))
  )
    throw new BadRequestException('وضعیت فیلتر خروجی معتبر نیست.');
  if (
    input.filters.sortBy !== undefined &&
    !['displayOrder', 'name', 'code', 'updatedAt'].includes(
      String(input.filters.sortBy),
    )
  )
    throw new BadRequestException('مرتب‌سازی خروجی معتبر نیست.');
  for (const field of [
    'countryId',
    'regionId',
    'cityId',
    'airportId',
    'bankId',
    'chainId',
    'organizationId',
    'serviceId',
  ]) {
    const value = input.filters[field];
    if (
      value !== undefined &&
      (typeof value !== 'string' || !uuidPattern.test(value))
    )
      throw new BadRequestException(`${field} خروجی باید UUID معتبر باشد.`);
  }
  if (
    input.filters.sortDirection !== undefined &&
    !['asc', 'desc'].includes(String(input.filters.sortDirection))
  )
    throw new BadRequestException('جهت مرتب‌سازی خروجی معتبر نیست.');
  if (
    input.filters.agencyGrade !== undefined &&
    (input.resource !== 'organizations' ||
      input.filters.organizationRole !== 'AGENCY' ||
      !['NORMAL', 'SILVER', 'GOLD', 'CUSTOM'].includes(
        String(input.filters.agencyGrade),
      ))
  )
    throw new BadRequestException('گرید همکاری معتبر نیست.');
  if (
    input.filters.organizationRole !== undefined &&
    (input.resource !== 'organizations' ||
      !organizationRoles.has(String(input.filters.organizationRole)))
  )
    throw new BadRequestException('نقش سازمان در فیلتر خروجی معتبر نیست.');
  if (
    input.filters.terminalType !== undefined &&
    !['DOMESTIC', 'INTERNATIONAL', 'MIXED', 'VIP'].includes(
      String(input.filters.terminalType),
    )
  )
    throw new BadRequestException('نوع ترمینال خروجی معتبر نیست.');
  if (
    input.filters.paymentChannel !== undefined &&
    !paymentChannels.has(String(input.filters.paymentChannel))
  )
    throw new BadRequestException('کانال روش پرداخت معتبر نیست.');
  if (
    input.filters.paymentDirection !== undefined &&
    !paymentDirections.has(String(input.filters.paymentDirection))
  )
    throw new BadRequestException('جهت روش پرداخت معتبر نیست.');
  if (
    input.filters.mealServiceStatus !== undefined &&
    (input.resource !== 'meal-services' ||
      !['active', 'inactive', 'under_review'].includes(
        String(input.filters.mealServiceStatus),
      ))
  )
    throw new BadRequestException('فیلتر وضعیت وعده/سرویس معتبر نیست.');
  if (
    input.filters.mealServiceCategory !== undefined &&
    !mealServiceCategories.has(String(input.filters.mealServiceCategory))
  )
    throw new BadRequestException('دسته Meal/Service خروجی معتبر نیست.');
  if (
    input.filters.tourScope !== undefined &&
    !tourScopes.has(String(input.filters.tourScope))
  )
    throw new BadRequestException('دامنه نوع تور خروجی معتبر نیست.');
  if (
    input.filters.transferServiceMode !== undefined &&
    !transferServiceModes.has(String(input.filters.transferServiceMode))
  )
    throw new BadRequestException('شیوه ترانسفر خروجی معتبر نیست.');
  if (
    input.filters.passengerScope !== undefined &&
    !cipPassengerScopes.has(String(input.filters.passengerScope))
  )
    throw new BadRequestException('دامنه مسافر خروجی معتبر نیست.');
  if (
    input.filters.busServiceClass !== undefined &&
    !busServiceClasses.has(String(input.filters.busServiceClass))
  )
    throw new BadRequestException('رده اتوبوس خروجی معتبر نیست.');
  if (
    input.filters.starRating !== undefined &&
    (!Number.isInteger(Number(input.filters.starRating)) ||
      Number(input.filters.starRating) < 1 ||
      Number(input.filters.starRating) > 5)
  )
    throw new BadRequestException('درجه هتل خروجی معتبر نیست.');
  if (
    input.filters.referenceCapacity !== undefined &&
    (!Number.isInteger(Number(input.filters.referenceCapacity)) ||
      Number(input.filters.referenceCapacity) < 1 ||
      Number(input.filters.referenceCapacity) > 20)
  )
    throw new BadRequestException('ظرفیت استاندارد خروجی معتبر نیست.');
  if (
    input.filters.transportStatus !== undefined &&
    (!isMasterTransportFormResource(resource) ||
      typeof input.filters.transportStatus !== 'string' ||
      !['ACTIVE', 'INACTIVE', 'UNDER_REVIEW'].includes(
        input.filters.transportStatus,
      ))
  )
    throw new BadRequestException('وضعیت حمل‌ونقل خروجی معتبر نیست.');
  columnFilterWhere(resource, input.filters);
  const allowedColumns = new Set([
    ...(isMasterTransportFormResource(resource) ? ['transportStatus'] : []),
    ...allowedFields[resource],
    'code',
    'name',
    'status',
    'updatedAt',
  ]);
  if (input.columns.some((column) => !allowedColumns.has(column)))
    throw new BadRequestException('ستون خروجی خارج از allowlist است.');
  if (
    input.columns.length < 1 ||
    input.columns.length > 30 ||
    new Set(input.columns).size !== input.columns.length
  )
    throw new BadRequestException('بین ۱ تا ۳۰ ستون یکتای خروجی لازم است.');
  try {
    new Intl.DateTimeFormat(input.locale, {
      timeZone: input.timezone,
    }).format();
  } catch {
    throw new BadRequestException('منطقه زمانی خروجی معتبر نیست.');
  }
  return resource;
}

function exportQuery(input: ExportInput): MasterDataListQuery {
  return {
    ...(typeof input.filters.columnFilter1 === 'string'
      ? { columnFilter1: input.filters.columnFilter1 }
      : {}),
    ...(typeof input.filters.columnFilter2 === 'string'
      ? { columnFilter2: input.filters.columnFilter2 }
      : {}),
    ...(typeof input.filters.createdFrom === 'string'
      ? { createdFrom: input.filters.createdFrom }
      : {}),
    ...(typeof input.filters.createdTo === 'string'
      ? { createdTo: input.filters.createdTo }
      : {}),
    ...(typeof input.filters.transportStatus === 'string'
      ? {
          transportStatus: input.filters.transportStatus as Exclude<
            MasterDataListQuery['transportStatus'],
            undefined
          >,
        }
      : {}),
    search:
      typeof input.filters.search === 'string' ? input.filters.search : '',
    status: (input.filters.status ?? 'all') as MasterDataListQuery['status'],
    sortBy: (input.filters.sortBy ??
      'displayOrder') as MasterDataListQuery['sortBy'],
    sortDirection: (input.filters.sortDirection ??
      'asc') as MasterDataListQuery['sortDirection'],
    ...(typeof input.filters.countryId === 'string'
      ? { countryId: input.filters.countryId }
      : {}),
    ...(typeof input.filters.regionId === 'string'
      ? { regionId: input.filters.regionId }
      : {}),
    ...(typeof input.filters.cityId === 'string'
      ? { cityId: input.filters.cityId }
      : {}),
    ...(typeof input.filters.airportId === 'string'
      ? { airportId: input.filters.airportId }
      : {}),
    ...(typeof input.filters.bankId === 'string'
      ? { bankId: input.filters.bankId }
      : {}),
    ...(typeof input.filters.terminalType === 'string'
      ? {
          terminalType: input.filters.terminalType as Exclude<
            MasterDataListQuery['terminalType'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.paymentChannel === 'string'
      ? {
          paymentChannel: input.filters.paymentChannel as Exclude<
            MasterDataListQuery['paymentChannel'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.paymentDirection === 'string'
      ? {
          paymentDirection: input.filters.paymentDirection as Exclude<
            MasterDataListQuery['paymentDirection'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.organizationId === 'string'
      ? { organizationId: input.filters.organizationId }
      : {}),
    ...(typeof input.filters.agencyGrade === 'string'
      ? {
          agencyGrade: input.filters.agencyGrade as Exclude<
            MasterDataListQuery['agencyGrade'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.organizationRole === 'string'
      ? {
          organizationRole: input.filters.organizationRole as Exclude<
            MasterDataListQuery['organizationRole'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.serviceId === 'string'
      ? { serviceId: input.filters.serviceId }
      : {}),
    ...(typeof input.filters.collaborationStatus === 'string'
      ? {
          collaborationStatus: input.filters.collaborationStatus as Exclude<
            MasterDataListQuery['collaborationStatus'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.providerConnected === 'boolean'
      ? { providerConnected: input.filters.providerConnected }
      : {}),
    ...(typeof input.filters.hasWhatsapp === 'boolean'
      ? { hasWhatsapp: input.filters.hasWhatsapp }
      : {}),
    ...(typeof input.filters.contactCompleteness === 'string'
      ? {
          contactCompleteness: input.filters.contactCompleteness as Exclude<
            MasterDataListQuery['contactCompleteness'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.chainId === 'string'
      ? { chainId: input.filters.chainId }
      : {}),
    ...(typeof input.filters.starRating === 'number'
      ? { starRating: input.filters.starRating }
      : {}),
    ...(typeof input.filters.referenceCapacity === 'number'
      ? { referenceCapacity: input.filters.referenceCapacity }
      : {}),
    ...(typeof input.filters.mealServiceStatus === 'string'
      ? {
          mealServiceStatus: input.filters.mealServiceStatus as Exclude<
            MasterDataListQuery['mealServiceStatus'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.mealServiceCategory === 'string'
      ? {
          mealServiceCategory: input.filters.mealServiceCategory as Exclude<
            MasterDataListQuery['mealServiceCategory'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.facilityCategory === 'string'
      ? { facilityCategory: input.filters.facilityCategory }
      : {}),
    ...(typeof input.filters.saleableOnly === 'boolean'
      ? { saleableOnly: input.filters.saleableOnly }
      : {}),
    ...(typeof input.filters.insurerId === 'string'
      ? { insurerId: input.filters.insurerId }
      : {}),
    ...(typeof input.filters.currencyId === 'string'
      ? { currencyId: input.filters.currencyId }
      : {}),
    ...(typeof input.filters.destinationRegion === 'string'
      ? { destinationRegion: input.filters.destinationRegion }
      : {}),
    ...(typeof input.filters.supplierId === 'string'
      ? { supplierId: input.filters.supplierId }
      : {}),
    ...(typeof input.filters.tourScope === 'string'
      ? {
          tourScope: input.filters.tourScope as Exclude<
            MasterDataListQuery['tourScope'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.transferServiceMode === 'string'
      ? {
          transferServiceMode: input.filters.transferServiceMode as Exclude<
            MasterDataListQuery['transferServiceMode'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.passengerScope === 'string'
      ? {
          passengerScope: input.filters.passengerScope as Exclude<
            MasterDataListQuery['passengerScope'],
            undefined
          >,
        }
      : {}),
    ...(typeof input.filters.busServiceClass === 'string'
      ? {
          busServiceClass: input.filters.busServiceClass as Exclude<
            MasterDataListQuery['busServiceClass'],
            undefined
          >,
        }
      : {}),
    page: 1,
    pageSize: 100,
  };
}

@Injectable()
export class MasterDataService {
  constructor(
    @Inject(MasterDataRepository)
    private readonly repository: MasterDataRepository,
    @Inject(MasterDataContactCrypto)
    private readonly contactCrypto: MasterDataContactCrypto = undefined as never,
  ) {}

  async publishedHotelProfiles(ids: string[]) {
    const profiles = await this.repository.publishedHotelProfiles(ids);
    // Hotel uploads already have a public, content-addressed image route.
    const publicImage = (value: string) =>
      /^\/api\/v1\/master-data\/hotel-images\/[a-f0-9]{64}\.webp$/.test(value)
        ? new URL(value, 'https://avinaofficial.ir').href
        : value;
    return profiles.map((profile) => ({
      ...profile,
      sourceMainImage: profile.sourceMainImage
        ? publicImage(profile.sourceMainImage.trim())
        : null,
      sourceGalleryImages:
        profile.sourceGalleryImages
          ?.split('|')
          .map((url) => publicImage(url.trim()))
          .join('|') ?? null,
    }));
  }

  resource(value: string) {
    return resourceOf(value);
  }

  async list(
    resourceValue: string,
    query: DirectoryListQuery,
    selectionOnly = false,
  ) {
    const resource = resourceOf(resourceValue);
    assertDateRange(query.createdFrom, query.createdTo);
    const { rows, total } = selectionOnly
      ? await this.repository.list(resource, query, true)
      : await this.repository.list(resource, query);
    return {
      data: rows.map((row) => toMasterDataRecord(resource, row)),
      meta: { page: query.page, pageSize: query.pageSize, total },
    };
  }

  async detail(resourceValue: string, id: string) {
    const resource = resourceOf(resourceValue);
    const row = await this.repository.find(resource, id);
    if (!row) throw new NotFoundException('رکورد اطلاعات پایه یافت نشد.');
    return { data: toMasterDataRecord(resource, row) };
  }

  withProfilePublication<T>(
    record: MasterDataRecord,
    publish: () => Promise<T>,
  ) {
    return this.repository.withProfilePublication(record, publish);
  }

  async voucherLeaders(brokerId: string) {
    const broker = await this.repository.find('brokers', brokerId);
    if (!broker?.isActive)
      throw new NotFoundException('کارگزار فعال یافت نشد.');
    const leaders = await this.repository.leadersForBroker(brokerId);
    return {
      data: leaders.map((leader) => ({
        id: leader.id,
        name: leader.name,
        phoneMasked: leader.primaryPhoneMasked,
      })),
    };
  }

  async voucherLeaderContact(
    brokerId: string,
    leaderId: string,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const broker = await this.repository.find('brokers', brokerId);
    const leader = await this.repository.find('leaders', leaderId);
    if (!broker?.isActive || !leader?.isActive || leader.brokerId !== brokerId)
      throw new NotFoundException('تورلیدر این کارگزار یافت نشد.');
    const phone = this.contactCrypto.decrypt('phone', {
      encrypted:
        typeof leader.primaryPhoneEncrypted === 'string'
          ? leader.primaryPhoneEncrypted
          : null,
      encryptionIv:
        typeof leader.primaryPhoneEncryptionIv === 'string'
          ? leader.primaryPhoneEncryptionIv
          : null,
      encryptionAuthTag:
        typeof leader.primaryPhoneEncryptionAuthTag === 'string'
          ? leader.primaryPhoneEncryptionAuthTag
          : null,
      encryptionKeyVersion:
        typeof leader.primaryPhoneEncryptionKeyVersion === 'number'
          ? leader.primaryPhoneEncryptionKeyVersion
          : null,
    });
    await this.repository.recordLeaderContactRead({
      leaderId,
      actorUserId: actor.userId,
      actorBranchId: branchOf(actor, requestedBranch),
    });
    return {
      data: {
        id: leaderId,
        name: String(leader.name),
        phone,
        board: String(broker.boardText ?? ''),
      },
    };
  }

  async unmaskOrganizationContact(
    id: string,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const row = await this.repository.find('organization-contacts', id);
    if (!row || !row.isActive)
      throw new NotFoundException('مخاطب فعال یافت نشد.');
    const phone = this.contactCrypto.decrypt('phone', {
      encrypted:
        typeof row.phoneEncrypted === 'string' ? row.phoneEncrypted : null,
      encryptionIv:
        typeof row.phoneEncryptionIv === 'string'
          ? row.phoneEncryptionIv
          : null,
      encryptionAuthTag:
        typeof row.phoneEncryptionAuthTag === 'string'
          ? row.phoneEncryptionAuthTag
          : null,
      encryptionKeyVersion:
        typeof row.phoneEncryptionKeyVersion === 'number'
          ? row.phoneEncryptionKeyVersion
          : null,
    });
    const email = this.contactCrypto.decrypt('email', {
      encrypted:
        typeof row.emailEncrypted === 'string' ? row.emailEncrypted : null,
      encryptionIv:
        typeof row.emailEncryptionIv === 'string'
          ? row.emailEncryptionIv
          : null,
      encryptionAuthTag:
        typeof row.emailEncryptionAuthTag === 'string'
          ? row.emailEncryptionAuthTag
          : null,
      encryptionKeyVersion:
        typeof row.emailEncryptionKeyVersion === 'number'
          ? row.emailEncryptionKeyVersion
          : null,
    });
    const nationalId = this.contactCrypto.decrypt('nationalId', {
      encrypted:
        typeof row.nationalIdEncrypted === 'string'
          ? row.nationalIdEncrypted
          : null,
      encryptionIv:
        typeof row.nationalIdEncryptionIv === 'string'
          ? row.nationalIdEncryptionIv
          : null,
      encryptionAuthTag:
        typeof row.nationalIdEncryptionAuthTag === 'string'
          ? row.nationalIdEncryptionAuthTag
          : null,
      encryptionKeyVersion:
        typeof row.nationalIdEncryptionKeyVersion === 'number'
          ? row.nationalIdEncryptionKeyVersion
          : null,
    });
    await this.repository.recordSensitiveContactRead({
      contactId: id,
      actorUserId: actor.userId,
      actorBranchId: branchOf(actor, requestedBranch),
    });
    return { data: { id, phone, email, nationalId } };
  }

  async salesOrganizationPhones(
    organizationId: string,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const branchId = branchOf(actor, requestedBranch);
    const contacts =
      await this.repository.salesOrganizationContacts(organizationId);
    return Promise.all(
      contacts.map(async (contact) => {
        const phone = this.contactCrypto.decrypt('phone', {
          encrypted: contact.phoneEncrypted,
          encryptionIv: contact.phoneEncryptionIv,
          encryptionAuthTag: contact.phoneEncryptionAuthTag,
          encryptionKeyVersion: contact.phoneEncryptionKeyVersion,
        });
        await this.repository.recordSensitiveContactRead({
          contactId: contact.id,
          actorUserId: actor.userId,
          actorBranchId: branchId,
        });
        return phone;
      }),
    );
  }

  async organizationSupplierSummary() {
    return { data: await this.repository.organizationSupplierSummary() };
  }

  async accommodationSummary() {
    return { data: await this.repository.accommodationSummary() };
  }

  async insuranceSummary() {
    return { data: await this.repository.insuranceSummary() };
  }

  async travelServicesSummary() {
    return { data: await this.repository.travelServicesSummary() };
  }

  /** Identity fields of a branch-authorized Customers organization profile. */
  async ledgerCompanyIdentity(id: string) {
    const row = await this.repository.find('organizations', id);
    if (!row) throw new NotFoundException();
    return {
      id,
      version: Number(row.version),
      agencyCode: typeof row.agencyCode === 'string' ? row.agencyCode : null,
      name: String(row.legalName),
      nationalId: String(row.nationalId ?? ''),
      economicCode: String(row.economicCode ?? ''),
      registrationNumber: String(row.registrationNumber ?? ''),
    };
  }
  async saveLedgerCompanyIdentity(
    tx: Prisma.TransactionClient,
    input: {
      name: string;
      nationalId: string;
      economicCode: string;
      registrationNumber: string;
      organizationVersion?: number;
    },
    linkedId: string | null,
    actor: AuthenticatedActor,
    branch: string,
  ) {
    this.assertResourceControl('organizations', actor);
    const identity = {
      legalName: input.name,
      nationalId: input.nationalId || null,
      economicCode: input.economicCode || null,
      registrationNumber: input.registrationNumber || null,
    };
    // A legal identifier can identify an existing master, but may never silently modify it.
    const existing = linkedId
      ? await tx.masterOrganization.findUnique({ where: { id: linkedId } })
      : input.nationalId
        ? await tx.masterOrganization.findUnique({
            where: { nationalId: input.nationalId },
          })
        : null;
    if (linkedId && !existing) throw new NotFoundException();
    if (existing) {
      if (!existing.isActive || existing.personType === 'NATURAL')
        throw new ConflictException('سازمان مرجع فعال و حقوقی لازم است.');
      if (linkedId && input.organizationVersion !== existing.version)
        throw new ConflictException(
          'اطلاعات شرکت تغییر کرده است؛ پرونده را دوباره باز کنید.',
        );
      const changes = Object.fromEntries(
        Object.entries(identity).filter(
          ([k, v]) => existing[k as keyof typeof identity] !== v,
        ),
      );
      if (!Object.keys(changes).length)
        return { id: existing.id, version: existing.version };
      if (!linkedId)
        throw new ConflictException(
          'شناسه ملی با اطلاعات سازمان موجود مطابقت ندارد.',
        );
      if (!actor.permissions.includes('master_data.update'))
        throw new ForbiddenException(
          'ویرایش مشخصات ثبتی شرکت به مجوز ویرایش اطلاعات پایه نیاز دارد.',
        );
      if (input.nationalId && existing.personType !== 'LEGAL')
        Object.assign(changes, { personType: 'LEGAL' });
      this.assertResourceMutationAccess('organizations', changes, actor);
      const data = await this.prepare(
        'organizations',
        changes,
        actor.userId,
        true,
        existing.id,
      );
      if (data.legalName) data.displayName = data.legalName;
      const row = await this.repository.update(
        'organizations',
        existing.id,
        data,
        existing.version,
        actor.userId,
        branch,
        tx,
      );
      if (!row) throw new ConflictException();
      return { id: existing.id, version: Number(row.version) };
    }
    if (!actor.permissions.includes('master_data.create'))
      throw new ForbiddenException(
        'ثبت سازمان جدید به مجوز ایجاد اطلاعات پایه نیاز دارد.',
      );
    const values = {
      ...identity,
      personType: 'LEGAL',
      roleCodes: ['CORPORATE_CUSTOMER'],
    };
    this.assertResourceMutationAccess('organizations', values, actor);
    const data = await this.prepare(
      'organizations',
      values,
      actor.userId,
      false,
    );
    const row = await this.repository.create(
      'organizations',
      data,
      actor.userId,
      branch,
      tx,
    );
    return { id: String(row.id), version: Number(row.version) };
  }
  async create(
    resourceValue: string,
    values: Record<string, string | number | readonly string[] | null>,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const resource = resourceOf(resourceValue);
    this.assertResourceMutationAccess(resource, values, actor);
    if (
      resource === 'exchange-rates' &&
      !actor.permissions.includes('master_data.currency_rate.create')
    )
      throw new ForbiddenException('مجوز ثبت نرخ ارز وجود ندارد.');
    const form =
      resource === 'meal-services'
        ? prepareMealServiceForm(values, actor, true)
        : resource === 'tour-types'
          ? prepareTourTypeForm(values, actor, true)
          : resource === 'terminals'
            ? prepareTerminalForm(values, actor, true)
            : resource === 'transfer-types' || resource === 'visa-services'
              ? prepareTravelReferenceForm(resource, values, actor, true)
              : { values, statusData: {} };
    const data = await this.prepare(resource, form.values, actor.userId, false);
    Object.assign(
      data,
      form.statusData,
      transportStatusData(resource, values, actor),
    );
    const row = await this.repository
      .create(resource, data, actor.userId, branchOf(actor, requestedBranch))
      .catch((error: unknown) => {
        if (resource === 'organizations')
          rethrowOrganizationIdentityError(error);
        if (resource === 'meal-services') rethrowMealServiceWriteError(error);
        throw error;
      });
    return { data: toMasterDataRecord(resource, row) };
  }

  async update(
    resourceValue: string,
    id: string,
    values: Record<string, string | number | readonly string[] | null>,
    version: number | undefined,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const resource = resourceOf(resourceValue);
    assertGenericCurrencyRateMutationAllowed(resource);
    if (!version)
      throw new BadRequestException('version برای ویرایش الزامی است.');
    this.assertResourceControl(resource, actor);
    const hasDeniedSuppliedField = Object.keys(values).some(
      (field) =>
        !hasAccessControl(
          actor.permissions,
          `field.master-data.${resource}.${field}`,
        ),
    );
    const existing =
      hasDeniedSuppliedField ||
      resource === 'exchange-rates' ||
      resource === 'terminals'
        ? await this.repository.find(resource, id)
        : null;
    if (hasDeniedSuppliedField) {
      if (!existing)
        throw new NotFoundException('رکورد اطلاعات پایه یافت نشد.');
      const presented = toMasterDataRecord(resource, existing);
      this.assertResourceMutationAccess(resource, values, actor, {
        ...presented.attributes,
        code: presented.code,
        name: presented.name,
      });
    }
    if (resource === 'exchange-rates') {
      if (!actor.permissions.includes('master_data.currency_rate.create'))
        throw new ForbiddenException('مجوز ثبت نرخ ارز وجود ندارد.');
      if (String(existing?.status) !== 'DRAFT')
        throw new ConflictException({
          code: 'CURRENCY_RATE_IMMUTABLE',
          message: 'نرخ تأیید یا ردشده قابل ویرایش نیست؛ نسخه جدید ثبت کنید.',
        });
    }
    const form =
      resource === 'meal-services'
        ? prepareMealServiceForm(values, actor, false)
        : resource === 'tour-types'
          ? prepareTourTypeForm(values, actor, false)
          : resource === 'terminals'
            ? prepareTerminalForm(values, actor, false, existing ?? {})
            : resource === 'transfer-types' || resource === 'visa-services'
              ? prepareTravelReferenceForm(resource, values, actor, false)
              : { values, statusData: {} };
    const data = await this.prepare(
      resource,
      form.values,
      actor.userId,
      true,
      id,
    );
    Object.assign(
      data,
      form.statusData,
      transportStatusData(resource, values, actor),
    );
    const row = await this.repository
      .update(
        resource,
        id,
        data,
        version,
        actor.userId,
        branchOf(actor, requestedBranch),
      )
      .catch((error: unknown) => {
        if (resource === 'organizations')
          rethrowOrganizationIdentityError(error);
        if (resource === 'meal-services') rethrowMealServiceWriteError(error);
        throw error;
      });
    if (!row)
      throw new ConflictException({
        code: 'CONCURRENT_MODIFICATION',
        message: 'رکورد هم‌زمان تغییر کرده است.',
      });
    return { data: toMasterDataRecord(resource, row) };
  }

  async deletionSites(
    resourceValue: string,
    id: string,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    if (!actor.permissions.includes('master_data.delete'))
      throw new ForbiddenException('مجوز حذف اطلاعات پایه وجود ندارد.');
    const resource = resourceOf(resourceValue);
    this.assertResourceControl(resource, actor);
    branchOf(actor, requestedBranch);
    if (!uuidPattern.test(id))
      throw new BadRequestException('شناسه رکورد معتبر نیست.');
    if (!isWebsiteProfile(resource)) return { data: [] };
    const { data } = await this.detail(resource, id);
    return { data: await profileDeletionSites(data) };
  }

  async remove(
    resourceValue: string,
    id: string,
    version: number,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    siteCodes?: unknown,
  ): Promise<MasterDataDeleteResponse> {
    if (!actor.permissions.includes('master_data.delete'))
      throw new ForbiddenException('مجوز حذف اطلاعات پایه وجود ندارد.');
    const resource = resourceOf(resourceValue);
    this.assertResourceControl(resource, actor);
    if (!uuidPattern.test(id))
      throw new BadRequestException('شناسه رکورد معتبر نیست.');
    if (!Number.isSafeInteger(version) || version < 1 || version > 2147483646)
      throw new BadRequestException('نسخه معتبر رکورد برای حذف الزامی است.');
    const actorBranchId = branchOf(actor, requestedBranch);
    try {
      await this.repository.remove(
        resource,
        id,
        version,
        actor.userId,
        actorBranchId,
        ...(isWebsiteProfile(resource)
          ? ([
              (record: MasterDataRecord) =>
                withdrawWebsiteProfile(record, siteCodes),
            ] as const)
          : []),
      );
    } catch (error) {
      if (isMasterDataDependencyError(error))
        throw new ConflictException({
          code: 'MASTER_DATA_IN_USE',
          message:
            'این رکورد در اطلاعات دیگری استفاده شده و حذف نمی‌شود؛ می‌توانید آن را غیرفعال کنید.',
        });
      throw error;
    }
    return { data: { id, resource, deleted: true } };
  }

  async status(
    resourceValue: string,
    id: string,
    status: 'active' | 'inactive',
    version: number,
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const resource = resourceOf(resourceValue);
    this.assertResourceControl(resource, actor);
    assertGenericCurrencyRateMutationAllowed(resource);
    const row = await this.repository.setStatus(
      resource,
      id,
      status === 'active',
      version,
      actor.userId,
      branchOf(actor, requestedBranch),
    );
    if (!row)
      throw new ConflictException({
        code: 'CONCURRENT_MODIFICATION',
        message: 'رکورد یافت نشد یا هم‌زمان تغییر کرده است.',
      });
    return { data: toMasterDataRecord(resource, row) };
  }

  async requestExport(
    input: {
      resource: string;
      format: 'xlsx' | 'pdf';
      filters: Record<string, unknown>;
      columns: string[];
      locale: 'fa-IR';
      timezone: string;
    },
    actor: AuthenticatedActor,
    requestedBranch?: string,
  ) {
    const resource = validateExportInput(input);
    if (
      input.filters.agencyGrade &&
      !actor.permissions.includes('b2b.agency.read')
    )
      throw new ForbiddenException();
    this.assertResourceControl(resource, actor);
    const request = await this.repository.createExport({
      resource,
      format: input.format.toUpperCase() as 'XLSX' | 'PDF',
      filterSnapshot: input.filters,
      columns: input.columns,
      permissionSnapshot: actor.permissions.filter((code) =>
        code.startsWith('master_data.'),
      ),
      actorUserId: actor.userId,
      actorBranchId: branchOf(actor, requestedBranch),
      locale: input.locale,
      timezone: input.timezone,
    });
    return {
      data: {
        id: request.id,
        status: request.status,
        artifactId: request.artifactId,
        createdAt: request.createdAt.toISOString(),
      },
    };
  }

  async downloadXlsx(
    input: ExportInput,
    actor: AuthenticatedActor,
    requestedBranch?: string,
    displayLanguage: DisplayLanguage = 'fa',
  ) {
    if (input.format !== 'xlsx')
      throw new BadRequestException('این مسیر فقط خروجی Excel را می‌پذیرد.');
    const resource = validateExportInput(input);
    if (
      input.filters.agencyGrade &&
      !actor.permissions.includes('b2b.agency.read')
    )
      throw new ForbiddenException();
    this.assertResourceControl(resource, actor);
    const actorBranchId = branchOf(actor, requestedBranch);
    const query = exportQuery(input);
    const firstPage = await this.repository.list(resource, query);
    if (firstPage.total > MAX_DIRECT_EXPORT_ROWS)
      throw new BadRequestException(
        `حداکثر ${MAX_DIRECT_EXPORT_ROWS.toLocaleString('fa-IR')} ردیف در هر خروجی Excel مجاز است؛ فیلتر را محدودتر کنید.`,
      );
    const rows = [...firstPage.rows];
    for (let page = 2; rows.length < firstPage.total; page += 1) {
      const nextPage = await this.repository.list(resource, { ...query, page });
      rows.push(...nextPage.rows);
    }
    const workbook = buildMasterDataXlsx({
      resource,
      columns: input.columns,
      records: rows.map((row) => toMasterDataRecord(resource, row)),
      locale: displayLanguage === 'en' ? 'en-US' : input.locale,
      timezone: input.timezone,
    });
    const request = await this.repository.createExport({
      resource,
      format: 'XLSX',
      filterSnapshot: input.filters,
      columns: input.columns,
      permissionSnapshot: actor.permissions.filter((code) =>
        code.startsWith('master_data.'),
      ),
      actorUserId: actor.userId,
      actorBranchId,
      locale: displayLanguage === 'en' ? 'en-US' : input.locale,
      timezone: input.timezone,
      status: 'COMPLETED',
    });
    const date = new Date().toISOString().slice(0, 10);
    return {
      buffer: Buffer.from(workbook),
      fileName: `master-data-${resource}-${date}.xlsx`,
      mimeType: MASTER_DATA_XLSX_MIME,
      requestId: request.id,
    };
  }

  async exportStatus(id: string, actor: AuthenticatedActor) {
    const request = await this.repository.findExport(id, actor.userId);
    if (!request) throw new NotFoundException('درخواست خروجی یافت نشد.');
    return {
      data: {
        id: request.id,
        status: request.status,
        artifactId: request.artifactId,
        createdAt: request.createdAt.toISOString(),
      },
    };
  }

  private async generateAutoCode(
    resource: Exclude<MasterDataResource, 'exchange-rates'>,
    values: Record<string, string | number | readonly string[] | null>,
  ): Promise<string> {
    const source = autoCodeSource(values).normalize('NFKC');
    const compactRule = compactCodeRules[resource];
    for (let attempt = 0; attempt < 2_048; attempt += 1) {
      const seed = `${resource}:${source}:${attempt}`;
      const candidate = compactRule
        ? hashToken(seed, compactRule.alphabet, compactRule.length)
        : `${resourceCodePrefixes[resource]}_${hashToken(
            seed,
            autoCodeAlphabet,
            12,
          )}`;
      if (!(await this.repository.codeExists(resource, candidate)))
        return candidate;
    }
    throw new ConflictException({
      code: 'MASTER_DATA_CODE_EXHAUSTED',
      message: 'تولید کد داخلی یکتا برای این رکورد ممکن نشد.',
    });
  }

  private async prepare(
    resource: MasterDataResource,
    values: Record<string, string | number | readonly string[] | null>,
    actorUserId: string,
    partial: boolean,
    entityId?: string,
  ): Promise<Record<string, unknown>> {
    const unknown = Object.keys(values).filter(
      (key) =>
        !allowedFields[resource].includes(key) &&
        !(isMasterTransportFormResource(resource) && key === 'transportStatus'),
    );
    if (unknown.length)
      throw new BadRequestException(`فیلد غیرمجاز: ${unknown.join(', ')}`);
    if (!partial) {
      const missing = requiredFields[resource].filter(
        (key) =>
          values[key] === undefined ||
          values[key] === null ||
          values[key] === '',
      );
      if (missing.length)
        throw new BadRequestException(`فیلد الزامی: ${missing.join(', ')}`);
    }
    const data: Record<string, unknown> = { ...values };
    if (resource === 'countries' || resource === 'cities')
      normalizeMasterDataImages(data, '');
    if (resource === 'brokers' && Object.hasOwn(data, 'cityIds')) {
      const ids = brokerCityIds(data.cityIds);
      data.cityId = ids[0] ?? null;
    }
    if (resource === 'brokers' && Object.hasOwn(data, 'boardText')) {
      if (typeof data.boardText !== 'string' && data.boardText !== null)
        throw new BadRequestException('متن Board معتبر نیست.');
      const board = String(data.boardText ?? '').trim();
      if (board.length > 300)
        throw new BadRequestException('متن Board حداکثر ۳۰۰ نویسه است.');
      data.boardText = board || null;
    }
    if (resource === 'aircraft-types') {
      if (Object.hasOwn(data, 'manufacturerModel')) {
        const { manufacturer, model } = normalizeManufacturerModel(
          data.manufacturerModel,
        );
        data.manufacturer = manufacturer;
        data.model = model;
        delete data.manufacturerModel;
        if (!String(data.name ?? '').trim())
          data.name =
            String(data.englishName ?? '').trim() || `${manufacturer} ${model}`;
      } else if (!partial) {
        const manufacturer = String(data.manufacturer ?? '').trim();
        const model = String(data.model ?? '').trim();
        if (!manufacturer || !model)
          throw new BadRequestException('سازنده و مدل الزامی است.');
        if (!String(data.name ?? '').trim())
          data.name =
            String(data.englishName ?? '').trim() || `${manufacturer} ${model}`;
      }
    }
    if (
      resource !== 'exchange-rates' &&
      !partial &&
      data.displayOrder === undefined
    )
      data.displayOrder = 0;
    if (resource !== 'exchange-rates' && data.displayOrder !== undefined) {
      const displayOrder = Number(data.displayOrder || 0);
      if (
        !Number.isSafeInteger(displayOrder) ||
        displayOrder < 0 ||
        displayOrder > 100000
      )
        throw new BadRequestException(
          'ترتیب نمایش باید عدد صحیح بین صفر و ۱۰۰٬۰۰۰ باشد.',
        );
      data.displayOrder = displayOrder;
    }
    if (isMasterTransportFormResource(resource)) {
      delete data.transportStatus;
      for (const field of requiredFields[resource]) {
        if (
          partial &&
          Object.hasOwn(data, field) &&
          (data[field] === null || data[field] === '')
        )
          throw new BadRequestException(`${field} الزامی است.`);
      }
      for (const [field, limit] of [
        ['name', 160],
        ['englishName', 160],
        ['manufacturer', 120],
        ['model', 120],
      ] as const) {
        if (!Object.hasOwn(data, field)) continue;
        if (data[field] !== null && typeof data[field] !== 'string')
          throw new BadRequestException(`${field} باید متن باشد.`);
        const value = String(data[field] ?? '').trim();
        if ((field !== 'englishName' && !value) || value.length > limit)
          throw new BadRequestException(`${field} خالی یا بیش از حد مجاز است.`);
        data[field] = value || null;
      }
      if (Object.hasOwn(data, 'logoFileReference')) {
        const logo = String(data.logoFileReference ?? '').trim();
        if (logo && !uuidPattern.test(logo))
          throw new BadRequestException('شناسه لوگو معتبر نیست.');
        data.logoFileReference = logo || null;
      }
    }
    if (resource === 'organizations' && !partial) {
      data.displayName = String(data.legalName ?? '').trim();
    }
    if (resource === 'organizations' && Object.hasOwn(data, 'personType')) {
      const personType = String(data.personType ?? '')
        .trim()
        .toUpperCase();
      if (personType && !['NATURAL', 'LEGAL'].includes(personType))
        throw new BadRequestException('نوع شخصیت باید حقیقی یا حقوقی باشد.');
      data.personType = personType || null;
    }
    if (resource === 'organizations') {
      if (Object.hasOwn(data, 'importReviewFields')) {
        const fields = String(data.importReviewFields ?? '')
          .split(',')
          .filter(Boolean);
        const allowed = new Set([
          'nationalId',
          'chiefExecutiveNationalId',
          'chiefExecutiveMobile',
          'officePhone',
          'email',
          'addressLine',
        ]);
        if (fields.some((field) => !allowed.has(field)) || fields.length > 6)
          throw new BadRequestException('فیلدهای بازبینی واردات معتبر نیستند.');
        data.importReviewFields = [...new Set(fields)].join(',') || null;
      }
      for (const field of [
        'registrationNumber',
        'economicCode',
        'tourismLicenseNumber',
      ] as const) {
        if (!Object.hasOwn(data, field)) continue;
        const normalized = String(data[field] ?? '')
          .normalize('NFKC')
          .replace(/[۰-۹٠-٩]/g, (digit) =>
            String(digit.charCodeAt(0) - (digit >= '۰' ? 0x06f0 : 0x0660)),
          )
          .replace(/\s/g, '');
        if (normalized.length > 80) {
          if (field === 'registrationNumber')
            throw new BadRequestException('شماره ثبت بیش از حد مجاز است.');
          if (field === 'economicCode')
            throw new BadRequestException('کد اقتصادی بیش از حد مجاز است.');
          throw new BadRequestException(
            'شماره مجوز گردشگری بیش از حد مجاز است.',
          );
        }
        data[field] = normalized || null;
      }
    }
    if (
      resource === 'organizations' &&
      (Object.hasOwn(data, 'nationalId') || Object.hasOwn(data, 'personType'))
    ) {
      if (Object.hasOwn(data, 'nationalId'))
        data.nationalId = normalizeOrganizationNationalId(data.nationalId);
      const existing =
        partial && entityId
          ? await this.repository.find(resource, entityId)
          : undefined;
      const nationalId = Object.hasOwn(data, 'nationalId')
        ? data.nationalId
        : existing?.nationalId;
      const personType = Object.hasOwn(data, 'personType')
        ? data.personType
        : existing?.personType;
      if (nationalId && personType !== 'LEGAL')
        throw new BadRequestException(
          'شناسه ملی شرکت فقط برای شخصیت حقوقی ثبت می‌شود؛ برای تغییر به حقیقی، شناسه شرکت را پاک کنید.',
        );
    }
    if (resource === 'suppliers' || resource === 'brokers') {
      if (Object.hasOwn(data, 'englishName')) {
        if (data.englishName !== null && typeof data.englishName !== 'string')
          throw new BadRequestException('نام انگلیسی باید متن باشد.');
        const englishName = String(data.englishName ?? '').trim();
        if (englishName.length > 160)
          throw new BadRequestException('نام انگلیسی حداکثر ۱۶۰ نویسه است.');
        data.englishName = englishName || null;
      }
      if (data.primaryContactId === '') data.primaryContactId = null;
      if (data.organizationId === '') data.organizationId = null;
      if (resource === 'suppliers' && !partial) {
        const hasName = String(data.name ?? '').trim().length > 0;
        if (!hasName)
          throw new BadRequestException('نام تأمین‌کننده الزامی است.');
        data.name = hasName ? String(data.name).trim() : null;
        // New suppliers are owned by the supplier catalog itself. Legacy links
        // remain readable, but creating a supplier must not create an
        // Organization/contact dependency.
        data.organizationId = null;
        data.primaryContactId = null;
      }
      if (resource === 'suppliers' && Object.hasOwn(data, 'address')) {
        const address = String(data.address ?? '').trim();
        if (address.length > 500)
          throw new BadRequestException('نشانی حداکثر ۵۰۰ نویسه است.');
        data.address = address || null;
      }
      if (Object.hasOwn(data, 'primaryPhone')) {
        const phone = String(data.primaryPhone ?? '').trim();
        delete data.primaryPhone;
        if (phone) {
          const protectedPhone =
            resource === 'brokers'
              ? this.contactCrypto.protectTravelPhone(phone)
              : this.contactCrypto.protect('phone', phone);
          Object.assign(data, {
            primaryPhoneEncrypted: protectedPhone.encrypted,
            primaryPhoneEncryptionIv: protectedPhone.encryptionIv,
            primaryPhoneEncryptionAuthTag: protectedPhone.encryptionAuthTag,
            primaryPhoneEncryptionKeyVersion:
              protectedPhone.encryptionKeyVersion,
            primaryPhoneMasked: protectedPhone.masked,
            primaryPhoneFingerprint: protectedPhone.fingerprint,
          });
        } else {
          Object.assign(data, {
            primaryPhoneEncrypted: null,
            primaryPhoneEncryptionIv: null,
            primaryPhoneEncryptionAuthTag: null,
            primaryPhoneEncryptionKeyVersion: null,
            primaryPhoneMasked: null,
            primaryPhoneFingerprint: null,
          });
        }
      }
      if (!partial && !Object.hasOwn(data, 'collaborationStatus'))
        data.collaborationStatus = 'ACTIVE';
    }
    if (
      [
        'hotels',
        'hotel-chains',
        'room-types',
        'meal-services',
        'facilities',
        'composite-hotels',
        'airlines',
        'aircraft-types',
        'cabin-classes',
        'baggage-rules',
        'manifest-templates',
        'rail-companies',
        'train-types',
        'bus-companies',
        'bus-types',
        'insurers',
        'insurance-plans',
        'insurance-coverages',
        'acquaintance-methods',
        'lead-sources',
        'sales-channels',
        'lost-reasons',
        'customer-types',
        'tags',
        'campaign-types',
        'rail-terminals',
      ].includes(resource)
    ) {
      for (const field of [
        'englishName',
        'address',
        'description',
        'hotelRules',
        'usageDescription',
        'category',
        'destinationRegion',
      ]) {
        if (!Object.hasOwn(data, field)) continue;
        const value = String(data[field] ?? '').trim();
        data[field] = value || null;
      }
      for (const field of [
        'organizationId',
        'supplierId',
        'mealServiceId',
        'defaultRoomTypeId',
        'chainId',
        'logoFileReference',
        'iconFileReference',
        'fileReferenceId',
        'destinationCityId',
        'cabinClassId',
        'countryId',
      ]) {
        if (data[field] === '') data[field] = null;
      }
    }
    if (resource === 'cabin-classes' && Object.hasOwn(data, 'englishName')) {
      const englishName = String(data.englishName ?? '').trim();
      if (englishName.length > 160)
        throw new BadRequestException(
          'نام انگلیسی کلاس پروازی حداکثر ۱۶۰ نویسه است.',
        );
      data.englishName = englishName || null;
      if (englishName) data.name = englishName;
    }
    if (
      (resource === 'payment-methods' || resource === 'meal-services') &&
      !partial &&
      !Object.hasOwn(values, 'code')
    ) {
      data.code = await this.generateAutoCode(resource, values);
    }
    if (resource === 'countries' && Object.hasOwn(data, 'gmtOffset')) {
      const raw = data.gmtOffset;
      if (raw !== null && typeof raw !== 'string')
        throw new BadRequestException('اختلاف ساعت با گرینویچ معتبر نیست.');
      const offset = String(raw ?? '').trim();
      if (
        offset &&
        !/^([+]((0[0-9]|1[0-3]):[0-5][0-9]|14:00)|-((0[0-9]|1[01]):[0-5][0-9]|12:00))$/.test(
          offset,
        )
      )
        throw new BadRequestException(
          'اختلاف ساعت را مانند +03:30 و در بازهٔ -12:00 تا +14:00 وارد کنید.',
        );
      data.gmtOffset = offset === '-00:00' ? '+00:00' : offset || null;
    }
    if (resource === 'countries' && typeof data.iso2Code === 'string') {
      const iso2Code = data.iso2Code.trim().toUpperCase();
      if (!isValidIso2(iso2Code))
        throw new BadRequestException('کد ISO-2 کشور معتبر نیست.');
      if (
        await this.repository.fieldExists(
          'countries',
          'code',
          iso2Code,
          entityId,
        )
      )
        throw new ConflictException({
          code: 'MASTER_DATA_DUPLICATE_CODE',
          message: 'کد ISO-2 کشور قبلاً ثبت شده است.',
        });
      delete data.iso2Code;
      data.code = iso2Code;
    }
    if (resource === 'countries' && data.displayOrder !== undefined) {
      const order = Number(data.displayOrder || 0);
      if (!Number.isSafeInteger(order) || order < 0 || order > 100000)
        throw new BadRequestException(
          'ترتیب کشور باید عدد صحیح بین صفر و ۱۰۰٬۰۰۰ باشد.',
        );
      data.displayOrder = order;
    }
    if (
      resource === 'banks' &&
      (data.code === undefined ||
        data.code === null ||
        (typeof data.code === 'string' && !data.code.trim()))
    ) {
      // Manual bank codes are optional; retain a stable unique internal identity.
      if (partial) delete data.code;
      else data.code = await this.generateAutoCode(resource, values);
    }
    const usesGeneratedCode =
      resource !== 'exchange-rates' &&
      resource !== 'countries' &&
      resource !== 'airports' &&
      resource !== 'currencies' &&
      resource !== 'banks' &&
      resource !== 'bank-branches' &&
      resource !== 'payment-methods' &&
      resource !== 'meal-services';
    // Airline business identifiers are entered explicitly, never generated.
    const generatesInternalCode = usesGeneratedCode && resource !== 'airlines';
    if (generatesInternalCode) {
      if (partial && Object.hasOwn(values, 'code'))
        throw new BadRequestException(
          'کد داخلی به‌صورت خودکار تولید می‌شود و قابل ویرایش نیست.',
        );
      if (!partial) data.code = await this.generateAutoCode(resource, values);
    }
    if (
      generatesInternalCode &&
      typeof data.code === 'string' &&
      !codePattern.test(data.code)
    )
      throw new BadRequestException('کد داخلی تولیدشده معتبر نیست.');
    if (
      [
        'currencies',
        'banks',
        'bank-branches',
        'payment-methods',
        'travel-services',
        'meal-services',
      ].includes(resource) &&
      data.code !== undefined
    ) {
      const code = String(data.code).trim().toUpperCase();
      const expectedPattern =
        resource === 'currencies' ? /^[A-Z]{3}$/ : codePattern;
      if (!expectedPattern.test(code))
        throw new BadRequestException(
          resource === 'currencies'
            ? 'کد ISO-4217 ارز باید سه حرف بزرگ باشد.'
            : 'کد باید با حروف بزرگ یا عدد و حداکثر ۳۲ نویسه باشد.',
        );
      if (
        resource !== 'bank-branches' &&
        (await this.repository.fieldExists(resource, 'code', code, entityId))
      )
        throw new ConflictException({
          code: 'MASTER_DATA_DUPLICATE_CODE',
          message: 'کد قبلاً ثبت شده است.',
        });
      data.code = code;
    }
    if (resource === 'airlines') {
      if (Object.hasOwn(data, 'airlineCodes')) {
        const parts = String(data.airlineCodes ?? '')
          .toUpperCase()
          .split(/[/|،,]+/)
          .map((part) => part.trim())
          .filter(Boolean);
        if (parts.length > 2)
          throw new BadRequestException('مقادیر فرم معتبر نیستند.');
        data.code = parts[0] ?? '';
        data.icaoCode = parts[1] ?? null;
        delete data.airlineCodes;
      }
      if (!partial && data.organizationId === undefined)
        data.organizationId = null;
      for (const [field, length, label] of [
        ['code', 2, 'IATA'],
        ['icaoCode', 3, 'ICAO'],
      ] as const) {
        if (data[field] === undefined || data[field] === null) continue;
        const code = String(data[field])
          .trim()
          .toUpperCase()
          .replace(/\s+/g, ' ');
        if (field === 'icaoCode' && !code) {
          data[field] = null;
          continue;
        }
        if (
          field === 'code'
            ? !normalizeAirlineCode(code)
            : !new RegExp(`^[A-Z0-9]{${length}}$`).test(code)
        )
          throw new BadRequestException(
            field === 'code'
              ? 'کد ایرلاین باید IATA، ICAO یا Callsign باشد؛ قالب IATA / ICAO نیز پذیرفته می‌شود.'
              : `کد ${label} باید ${length} حرف یا عدد بزرگ باشد.`,
          );
        if (
          await this.repository.fieldExists('airlines', field, code, entityId)
        )
          throw new ConflictException({
            code: 'MASTER_DATA_DUPLICATE_CODE',
            message: `کد ${label} قبلاً ثبت شده است.`,
          });
        data[field] = field === 'code' ? normalizeAirlineCode(code)! : code;
      }
    }
    if (resource === 'regions' && !partial && data.type === undefined)
      data.type = 'PROVINCE';
    if (
      resource === 'aircraft-types' &&
      !partial &&
      data.bodyType === undefined
    )
      data.bodyType = 'OTHER';
    if (
      resource === 'cabin-classes' &&
      !partial &&
      data.cabinType === undefined
    )
      data.cabinType = 'ECONOMY';
    if (
      resource === 'baggage-rules' &&
      !partial &&
      data.validFrom === undefined
    )
      data.validFrom = new Date();
    if (resource === 'bus-types' && Object.hasOwn(data, 'manufacturerModel')) {
      const raw = String(data.manufacturerModel ?? '').trim();
      const [manufacturer = '', ...modelParts] = raw.split(/\s*[/|،,]\s*/);
      data.manufacturer = manufacturer.trim();
      data.model = modelParts.join(' / ').trim() || manufacturer.trim();
      delete data.manufacturerModel;
    }
    for (const optionalReference of ['regionId', 'parentRegionId']) {
      if (data[optionalReference] === '') data[optionalReference] = null;
    }
    if (data.chainId === '') data.chainId = null;
    if (resource === 'hotels' && data.currencyId === '') data.currencyId = null;
    if (resource === 'insurance-plans' && data.validTo === '')
      data.validTo = null;
    if (resource === 'insurance-plans' && data.maximumAge === '')
      data.maximumAge = null;
    if (resource === 'leaders' && data.cityId === '') data.cityId = null;
    if (resource === 'leaders' && data.brokerId === '') data.brokerId = null;
    if (
      (resource === 'cip-services' || resource === 'visa-services') &&
      data.supplierId === ''
    )
      data.supplierId = null;
    if (resource === 'bus-companies') {
      if (data.organizationId === '') data.organizationId = null;
      if (!partial) data.supplierId = null;
    }
    if (resource === 'visa-services' && data.guidanceFileReference === '')
      data.guidanceFileReference = null;
    if (resource === 'suppliers' || resource === 'brokers') {
      for (const optionalReference of ['countryId', 'cityId']) {
        if (data[optionalReference] === '') data[optionalReference] = null;
      }
    }

    for (const field of [
      'primaryContactId',
      'countryId',
      'organizationId',
      'cityId',
      'regionId',
      'parentRegionId',
      'airportId',
      'bankId',
      'chainId',
      'logoFileReference',
      'iconFileReference',
      'airlineId',
      'cabinClassId',
      'fileReferenceId',
      'destinationCityId',
      'insurerId',
      'currencyId',
      'supplierId',
      'guidanceFileReference',
    ]) {
      if (
        typeof data[field] === 'string' &&
        !uuidPattern.test(data[field] as string)
      )
        throw new BadRequestException(`${field} باید UUID معتبر باشد.`);
    }
    if (resource === 'regions' && data.type !== undefined) {
      const type = String(data.type).trim().toUpperCase();
      if (!regionTypes.has(type))
        throw new BadRequestException('نوع استان/ناحیه معتبر نیست.');
      data.type = type;
    }
    if (resource === 'terminals' && data.terminalType !== undefined) {
      const terminalType = String(data.terminalType).trim().toUpperCase();
      if (!terminalTypes.has(terminalType))
        throw new BadRequestException('نوع ترمینال معتبر نیست.');
      data.terminalType = terminalType;
    }
    if (resource === 'rail-terminals') {
      if (data.cityId === '') data.cityId = null;
      const existing =
        partial && entityId
          ? await this.repository.find('rail-terminals', entityId)
          : null;
      if (Object.hasOwn(data, 'operatingHoursMode')) {
        const mode = String(data.operatingHoursMode ?? '')
          .trim()
          .toUpperCase();
        if (mode && mode !== 'FULL_TIME' && mode !== 'LIMITED')
          throw new BadRequestException('نوع ساعت فعالیت معتبر نیست.');
        data.operatingHoursMode = mode || null;
      }
      for (const field of ['opensAt', 'closesAt']) {
        if (!Object.hasOwn(data, field)) continue;
        const value = String(data[field] ?? '').trim();
        if (value && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
          throw new BadRequestException('ساعت فعالیت باید با قالب HH:mm باشد.');
        data[field] = value || null;
      }
      const mode = Object.hasOwn(data, 'operatingHoursMode')
        ? data.operatingHoursMode
        : existing?.operatingHoursMode;
      if (mode === 'FULL_TIME') {
        data.opensAt = null;
        data.closesAt = null;
      }
      if (mode === 'LIMITED') {
        const opensAt = Object.hasOwn(data, 'opensAt')
          ? data.opensAt
          : existing?.opensAt;
        const closesAt = Object.hasOwn(data, 'closesAt')
          ? data.closesAt
          : existing?.closesAt;
        if (!opensAt || !closesAt)
          throw new BadRequestException('ساعت شروع و پایان فعالیت الزامی است.');
      }
      if (!mode) {
        if (data.opensAt || data.closesAt)
          throw new BadRequestException(
            'برای ثبت ساعت، نوع ساعت فعالیت را انتخاب کنید.',
          );
        data.opensAt = null;
        data.closesAt = null;
      }
    }
    if (resource === 'aircraft-types' && data.bodyType !== undefined) {
      const bodyType = String(data.bodyType).trim().toUpperCase();
      if (!aircraftBodyTypes.has(bodyType))
        throw new BadRequestException('نوع بدنه هواپیما معتبر نیست.');
      data.bodyType = bodyType;
    }
    if (resource === 'cabin-classes') {
      if (data.bookingCode !== undefined) {
        const bookingCode = String(data.bookingCode).trim().toUpperCase();
        if (!/^[A-Z0-9]{1,8}$/.test(bookingCode))
          throw new BadRequestException('کد رزرو کلاس پروازی معتبر نیست.');
        if (
          await this.repository.fieldExists(
            'cabin-classes',
            'bookingCode',
            bookingCode,
            entityId,
          )
        )
          throw new ConflictException({
            code: 'MASTER_DATA_DUPLICATE_CODE',
            message: 'کد رزرو کلاس پروازی قبلاً ثبت شده است.',
          });
        data.bookingCode = bookingCode;
      }
      if (!partial && !data.name) data.name = data.bookingCode;
      if (partial && data.englishName === null) {
        const existing = entityId
          ? await this.repository.find('cabin-classes', entityId)
          : null;
        data.name = data.bookingCode ?? existing?.bookingCode ?? existing?.name;
      }
      if (data.cabinType !== undefined) {
        const cabinType = String(data.cabinType).trim().toUpperCase();
        if (!cabinTypes.has(cabinType))
          throw new BadRequestException('نوع Cabin معتبر نیست.');
        data.cabinType = cabinType;
      }
      if (data.displayOrder !== undefined) {
        const displayOrder = Number(data.displayOrder || 0);
        if (!Number.isInteger(displayOrder) || displayOrder < 0)
          throw new BadRequestException(
            'ترتیب نمایش باید عدد صحیح نامنفی باشد.',
          );
        data.displayOrder = displayOrder;
      }
    }
    if (resource === 'baggage-rules') {
      if (data.cabinClassId === '') data.cabinClassId = null;
      for (const [field, options, label] of [
        ['passengerType', passengerTypes, 'نوع مسافر'],
        ['routeScope', transportRouteScopes, 'دامنه مسیر'],
        ['unit', baggageUnits, 'واحد بار'],
      ] as const) {
        if (data[field] === undefined) continue;
        const value = String(data[field]).trim().toUpperCase();
        if (!options.has(value))
          throw new BadRequestException(`${label} معتبر نیست.`);
        data[field] = value;
      }
      if (data.allowance !== undefined) {
        const allowance = String(data.allowance).trim();
        if (
          !/^\d+(\.\d{1,2})?$/.test(allowance) ||
          Number(allowance) <= 0 ||
          Number(allowance) > 999999.99
        )
          throw new BadRequestException('مقدار بار باید Decimal مثبت باشد.');
        data.allowance = allowance;
      }
      if (Object.hasOwn(data, 'pieceCount')) {
        const pieceCount = String(data.pieceCount ?? '').trim();
        if (!pieceCount) data.pieceCount = null;
        else if (
          !Number.isInteger(Number(pieceCount)) ||
          Number(pieceCount) < 1 ||
          Number(pieceCount) > 2147483647
        )
          throw new BadRequestException(
            'تعداد قطعه بار باید عدد صحیح مثبت باشد.',
          );
        else data.pieceCount = Number(pieceCount);
      }
      const current =
        partial && entityId
          ? await this.repository.find(resource, entityId)
          : null;
      const unit = data.unit ?? current?.unit;
      const pieces = Object.hasOwn(data, 'pieceCount')
        ? data.pieceCount
        : current?.pieceCount;
      if (unit === 'PC' && !pieces)
        throw new BadRequestException('برای واحد قطعه، تعداد قطعه الزامی است.');
    }
    if (resource === 'manifest-templates') {
      if (!partial) {
        data.fileFormat ??= 'XLSX';
        data.publicationStatus ??= 'DRAFT';
        data.validFrom ??= new Date().toISOString().slice(0, 10);
      }
      for (const [field, options, label] of [
        ['fileFormat', manifestFileFormats, 'فرمت فایل'],
        ['publicationStatus', manifestStatuses, 'وضعیت انتشار'],
      ] as const) {
        if (data[field] === undefined) continue;
        const value = String(data[field]).trim().toUpperCase();
        if (!options.has(value))
          throw new BadRequestException(`${label} معتبر نیست.`);
        data[field] = value;
      }
      for (const field of ['versionNumber', 'headerRow'] as const) {
        if (data[field] === undefined) continue;
        const value = Number(data[field]);
        if (!Number.isInteger(value) || value < 1)
          throw new BadRequestException(`${field} باید عدد صحیح مثبت باشد.`);
        data[field] = value;
      }
      for (const field of ['requiredColumns', 'columnOrder'] as const) {
        if (!Object.hasOwn(data, field)) continue;
        const values = (
          Array.isArray(data[field])
            ? data[field].map(String)
            : String(data[field] ?? '').split(',')
        )
          .map((value) => value.trim())
          .filter(Boolean);
        if (values.length > 100)
          throw new BadRequestException(
            `${field} باید فهرست معتبر ستون‌ها باشد.`,
          );
        data[field] = [...new Set(values)];
      }
      if (data.fileReferenceId === '') data.fileReferenceId = null;
      if (
        data.publicationStatus === 'ACTIVE' &&
        typeof data.fileReferenceId !== 'string'
      )
        throw new BadRequestException(
          'انتشار قالب فعال فقط با Reference واقعی Documents مجاز است.',
        );
    }
    if (resource === 'train-types' && data.category !== undefined) {
      const category = String(data.category).trim().toUpperCase();
      if (!trainCategories.has(category))
        throw new BadRequestException('دسته قطار معتبر نیست.');
      data.category = category;
    }
    if (resource === 'bus-types' && data.serviceClass !== undefined) {
      const serviceClass = String(data.serviceClass).trim().toUpperCase();
      if (!busServiceClasses.has(serviceClass))
        throw new BadRequestException('کلاس خدمات اتوبوس معتبر نیست.');
      data.serviceClass = serviceClass;
    }
    if (resource === 'train-types' || resource === 'bus-types') {
      if (Object.hasOwn(data, 'amenities')) {
        const amenities = (
          Array.isArray(data.amenities)
            ? data.amenities.map(String)
            : String(data.amenities ?? '').split(',')
        )
          .map((value) => value.trim())
          .filter(Boolean);
        if (
          amenities.length > 40 ||
          amenities.some((value) => value.length > 80)
        )
          throw new BadRequestException('فهرست امکانات معتبر نیست.');
        data.amenities = [...new Set(amenities)];
      }
    }
    if (
      (resource === 'bus-types' || resource === 'train-types') &&
      Object.hasOwn(data, 'facilityIds')
    ) {
      const facilityIds = referenceIds(data.facilityIds, 'امکانات وسیله');
      const facilities = await Promise.all(
        facilityIds.map((id) => this.repository.find('facilities', id)),
      );
      if (facilities.some((facility) => !facility?.isActive))
        throw new BadRequestException('یک یا چند امکان فعال وسیله یافت نشد.');
      delete data.facilityIds;
      data.facilities = partial
        ? {
            deleteMany: {},
            create: facilityIds.map((facilityId) => ({
              facilityId,
              assignedByUserId: actorUserId,
            })),
          }
        : {
            create: facilityIds.map((facilityId) => ({
              facilityId,
              assignedByUserId: actorUserId,
            })),
          };
    }
    if (resource === 'insurers') {
      if (data.countryId === null)
        throw new BadRequestException('کشور شرکت بیمه الزامی است.');
    }
    if (resource === 'insurance-plans') {
      if (data.destinationRegion === null)
        throw new BadRequestException('مقصد یا منطقه طرح الزامی است.');
      const existing =
        partial && entityId
          ? await this.repository.find('insurance-plans', entityId)
          : null;
      const minimumAge = Number(data.minimumAge ?? existing?.minimumAge ?? 0);
      const maximumAgeValue = data.maximumAge ?? existing?.maximumAge ?? null;
      const maximumAge =
        maximumAgeValue === null || maximumAgeValue === ''
          ? null
          : Number(maximumAgeValue);
      if (!Number.isInteger(minimumAge) || minimumAge < 0 || minimumAge > 130)
        throw new BadRequestException(
          'حداقل سن باید عدد صحیح بین صفر تا ۱۳۰ باشد.',
        );
      if (
        maximumAge !== null &&
        (!Number.isInteger(maximumAge) ||
          maximumAge < minimumAge ||
          maximumAge > 130)
      )
        throw new BadRequestException(
          'حداکثر سن باید عدد صحیح بین حداقل سن و ۱۳۰ باشد.',
        );
      if (Object.hasOwn(data, 'minimumAge')) data.minimumAge = minimumAge;
      if (Object.hasOwn(data, 'maximumAge')) data.maximumAge = maximumAge;

      const validFromValue = data.validFrom ?? existing?.validFrom;
      const validToValue = data.validTo ?? existing?.validTo ?? null;
      const validFrom = validFromValue
        ? new Date(String(validFromValue))
        : null;
      const validTo = validToValue ? new Date(String(validToValue)) : null;
      if (!validFrom || Number.isNaN(validFrom.getTime()))
        throw new BadRequestException('شروع اعتبار طرح معتبر نیست.');
      if (validTo && (Number.isNaN(validTo.getTime()) || validTo < validFrom))
        throw new BadRequestException(
          'پایان اعتبار طرح باید بعد از شروع اعتبار باشد.',
        );
      if (Object.hasOwn(data, 'validFrom')) data.validFrom = validFrom;
      if (Object.hasOwn(data, 'validTo')) data.validTo = validTo;

      if (Object.hasOwn(data, 'coverageIds')) {
        const coverageIds = referenceIds(data.coverageIds, 'پوشش‌های طرح');
        if (!coverageIds.length)
          throw new BadRequestException('حداقل یک پوشش فعال الزامی است.');
        const coverages = await Promise.all(
          coverageIds.map((id) =>
            this.repository.find('insurance-coverages', id),
          ),
        );
        if (coverages.some((coverage) => !coverage?.isActive))
          throw new BadRequestException('یک یا چند پوشش بیمه فعال یافت نشد.');
        delete data.coverageIds;
        data.coverages = partial
          ? {
              deleteMany: {},
              create: coverageIds.map((coverageId) => ({
                coverageId,
                assignedByUserId: actorUserId,
              })),
            }
          : {
              create: coverageIds.map((coverageId) => ({
                coverageId,
                assignedByUserId: actorUserId,
              })),
            };
      }
    }
    if (resource === 'insurance-coverages') {
      const normalizedAmounts: Record<string, string> = {};
      for (const [field, positive, label] of [
        ['coverageLimit', true, 'سقف تعهد'],
        ['deductibleAmount', false, 'فرانشیز'],
      ] as const) {
        if (!Object.hasOwn(data, field)) continue;
        const value = String(data[field] ?? '').trim();
        if (
          !/^\d{1,14}(?:\.\d{1,10})?$/.test(value) ||
          (positive ? Number(value) <= 0 : Number(value) < 0)
        )
          throw new BadRequestException(
            `${label} باید Decimal ${positive ? 'مثبت' : 'نامنفی'} با حداکثر ۱۰ رقم اعشار باشد.`,
          );
        normalizedAmounts[field] = value;
        data[field] = value;
      }
      const existing =
        partial && entityId
          ? await this.repository.find('insurance-coverages', entityId)
          : null;
      const coverageLimit = Number(
        normalizedAmounts.coverageLimit ?? existing?.coverageLimit,
      );
      const deductibleAmount = Number(
        normalizedAmounts.deductibleAmount ?? existing?.deductibleAmount ?? 0,
      );
      if (deductibleAmount > coverageLimit)
        throw new BadRequestException(
          'فرانشیز نمی‌تواند بیشتر از سقف تعهد باشد.',
        );
    }
    if (
      [
        'acquaintance-methods',
        'lead-sources',
        'sales-channels',
        'lost-reasons',
        'customer-types',
        'tags',
        'campaign-types',
      ].includes(resource)
    ) {
      if (data.displayOrder !== undefined) {
        const displayOrder = Number(data.displayOrder || 0);
        if (!Number.isInteger(displayOrder) || displayOrder < 0)
          throw new BadRequestException(
            'ترتیب نمایش باید عدد صحیح نامنفی باشد.',
          );
        data.displayOrder = displayOrder;
      }
      if (resource === 'tags' && Object.hasOwn(data, 'colorHex')) {
        const colorHex = String(data.colorHex ?? '')
          .trim()
          .toUpperCase();
        if (colorHex && !/^#[0-9A-F]{6}$/.test(colorHex))
          throw new BadRequestException('رنگ Tag باید کد Hex معتبر باشد.');
        data.colorHex = colorHex || null;
      }
    }
    if (resource === 'baggage-rules' || resource === 'manifest-templates') {
      const current =
        partial && entityId
          ? await this.repository.find(resource, entityId)
          : null;
      if (partial) {
        if (!Object.hasOwn(data, 'validFrom'))
          data.validFrom = current?.validFrom;
        if (!Object.hasOwn(data, 'validTo')) data.validTo = current?.validTo;
      }
      const validFrom = data.validFrom
        ? new Date(String(data.validFrom))
        : null;
      const validTo = data.validTo ? new Date(String(data.validTo)) : null;
      if (!validFrom || Number.isNaN(validFrom.getTime()))
        throw new BadRequestException('شروع اعتبار معتبر نیست.');
      if (validTo && (Number.isNaN(validTo.getTime()) || validTo < validFrom))
        throw new BadRequestException(
          'پایان اعتبار باید بعد از شروع اعتبار باشد.',
        );
      data.validFrom = validFrom;
      data.validTo = validTo;
    }
    if (resource === 'airports') {
      for (const [field, length, label] of [
        ['iataCode', 3, 'IATA'],
        ['icaoCode', 4, 'ICAO'],
      ] as const) {
        if (data[field] === undefined) continue;
        if (data[field] === '' || data[field] === null) {
          data[field] = null;
          continue;
        }
        const code = String(data[field]).trim().toUpperCase();
        if (!new RegExp(`^[A-Z]{${length}}$`).test(code))
          throw new BadRequestException(
            `کد ${label} باید ${length} حرف بزرگ باشد.`,
          );
        if (
          await this.repository.fieldExists('airports', field, code, entityId)
        )
          throw new ConflictException({
            code: 'MASTER_DATA_DUPLICATE_CODE',
            message: `کد ${label} قبلاً ثبت شده است.`,
          });
        data[field] = code;
      }
      if (data.ianaTimezone !== undefined) {
        if (data.ianaTimezone === '' || data.ianaTimezone === null) {
          data.ianaTimezone = null;
        } else {
          const timezone = String(data.ianaTimezone).trim();
          if (!isValidIanaTimezone(timezone))
            throw new BadRequestException(
              'Timezone باید شناسه معتبر IANA باشد.',
            );
          data.ianaTimezone = timezone;
        }
      }
      for (const [field, minimum, maximum] of [
        ['latitude', -90, 90],
        ['longitude', -180, 180],
      ] as const) {
        if (data[field] === undefined) continue;
        if (data[field] === '' || data[field] === null) {
          data[field] = null;
          continue;
        }
        const coordinate = Number(data[field]);
        if (
          !Number.isFinite(coordinate) ||
          coordinate < minimum ||
          coordinate > maximum
        )
          throw new BadRequestException(`${field} خارج از بازه مجاز است.`);
        data[field] = String(data[field]).trim();
      }
    }
    if (resource === 'currencies' && Object.hasOwn(data, 'tomanPerUnit')) {
      const rate =
        data.tomanPerUnit === null ? '' : String(data.tomanPerUnit).trim();
      if (!rate) data.tomanPerUnit = null;
      else {
        if (!/^\d{1,14}(\.\d{1,10})?$/.test(rate) || !/[1-9]/.test(rate))
          throw new BadRequestException(
            'نرخ تومان باید مثبت، حداکثر ۱۴ رقم صحیح و ۱۰ رقم اعشار باشد.',
          );
        data.tomanPerUnit = rate;
      }
    }
    if (resource === 'currencies' && Object.hasOwn(data, 'unitsPerUsd')) {
      const rate =
        data.unitsPerUsd === null ? '' : String(data.unitsPerUsd).trim();
      if (!rate) data.unitsPerUsd = null;
      else {
        if (!/^\d{1,14}(\.\d{1,10})?$/.test(rate) || !/[1-9]/.test(rate))
          throw new BadRequestException(
            'نرخ هر دلار باید مثبت، حداکثر ۱۴ رقم صحیح و ۱۰ رقم اعشار باشد.',
          );
        const code =
          data.code ??
          (partial && entityId
            ? (await this.repository.find('currencies', entityId))?.code
            : undefined);
        if (code === 'USD' && Number(rate) !== 1)
          throw new BadRequestException('نرخ دلار نسبت به خودش باید یک باشد.');
        data.unitsPerUsd = rate;
      }
    }
    if (resource === 'currencies') {
      if (
        data.decimalDigits !== undefined &&
        (data.decimalDigits === null ||
          String(data.decimalDigits).trim() === '')
      )
        throw new BadRequestException('تعداد ارقام اعشار الزامی است.');
      if (data.exchangeUnit !== undefined) {
        const unit = Number(data.exchangeUnit);
        if (!Number.isInteger(unit) || unit <= 0 || unit > 2147483647)
          throw new BadRequestException('واحد مبادله باید عدد صحیح مثبت باشد.');
        data.exchangeUnit = unit;
      }
      if (
        data.roundingMethod !== undefined &&
        !['AUTO', 'UP', 'DOWN'].includes(String(data.roundingMethod))
      )
        throw new BadRequestException('روش گرد کردن معتبر نیست.');
      for (const [field, limit] of [
        ['abbreviation', 32],
        ['minorName', 160],
        ['minorEnglishName', 160],
        ['accountingNote', 2000],
      ] as const) {
        if (typeof data[field] === 'string' && data[field].length > limit)
          throw new BadRequestException(
            'طول متن مشخصات ارز بیش از حد مجاز است.',
          );
      }
    }
    if (resource === 'currencies' && data.decimalDigits !== undefined) {
      const digits = Number(data.decimalDigits);
      if (!Number.isInteger(digits) || digits < 0 || digits > 6)
        throw new BadRequestException(
          'دقت ارز باید عدد صحیح بین صفر تا شش باشد.',
        );
      data.decimalDigits = digits;
    }
    if (resource === 'currencies' && data.displayPolicy !== undefined) {
      const displayPolicy = String(data.displayPolicy).trim().toUpperCase();
      if (!currencyDisplayPolicies.has(displayPolicy))
        throw new BadRequestException('سیاست نمایش ارز معتبر نیست.');
      data.displayPolicy = displayPolicy;
    }
    if (resource === 'banks') validateBankInstitutionFields(data);
    if (resource === 'banks' && data.swiftCode !== undefined) {
      const swiftCode = String(data.swiftCode).trim().toUpperCase();
      if (swiftCode && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(swiftCode))
        throw new BadRequestException('کد SWIFT باید ۸ یا ۱۱ نویسه بزرگ باشد.');
      if (
        swiftCode &&
        (await this.repository.fieldExists(
          'banks',
          'swiftCode',
          swiftCode,
          entityId,
        ))
      )
        throw new ConflictException({
          code: 'MASTER_DATA_DUPLICATE_CODE',
          message: 'کد SWIFT قبلاً ثبت شده است.',
        });
      data.swiftCode = swiftCode || null;
    }
    if (resource === 'payment-methods') {
      if (data.channel !== undefined) {
        const channel = String(data.channel).trim().toUpperCase();
        if (!paymentChannels.has(channel))
          throw new BadRequestException('کانال روش پرداخت معتبر نیست.');
        data.channel = channel;
      }
      if (data.direction !== undefined) {
        const direction = String(data.direction).trim().toUpperCase();
        if (!paymentDirections.has(direction))
          throw new BadRequestException('جهت روش پرداخت معتبر نیست.');
        data.direction = direction;
      }
      if (data.requiresManualApproval !== undefined)
        data.requiresManualApproval =
          data.requiresManualApproval === true ||
          String(data.requiresManualApproval).toLowerCase() === 'true';
      if (data.displayOrder !== undefined) {
        const displayOrder = Number(data.displayOrder);
        if (!Number.isInteger(displayOrder) || displayOrder < 0)
          throw new BadRequestException(
            'ترتیب نمایش باید عدد صحیح نامنفی باشد.',
          );
        data.displayOrder = displayOrder;
      }
    }
    if (resource === 'suppliers' || resource === 'brokers') {
      if (data.collaborationStatus !== undefined) {
        const collaborationStatus = String(data.collaborationStatus)
          .trim()
          .toUpperCase();
        if (!collaborationStatuses.has(collaborationStatus))
          throw new BadRequestException('وضعیت همکاری معتبر نیست.');
        data.collaborationStatus = collaborationStatus;
      }
      if (data.externalProviderReference !== undefined) {
        const reference = String(data.externalProviderReference ?? '').trim();
        data.externalProviderReference = reference || null;
      }
      if (Object.hasOwn(data, 'serviceCodes')) {
        const serviceCodes = (
          Array.isArray(data.serviceCodes)
            ? data.serviceCodes.map(String)
            : String(data.serviceCodes ?? '').split(',')
        )
          .map((value) => value.trim().toUpperCase())
          .filter(Boolean);
        if (
          serviceCodes.length > 50 ||
          serviceCodes.some((code) => !codePattern.test(code))
        )
          throw new BadRequestException('کدهای خدمت معتبر نیستند.');
        const uniqueCodes = [...new Set(serviceCodes)];
        const serviceRows = await Promise.all(
          uniqueCodes.map(async (code) => {
            const result = await this.repository.list('travel-services', {
              search: code,
              status: 'active',
              sortBy: 'code',
              sortDirection: 'asc',
              page: 1,
              pageSize: 10,
            });
            return result.rows.find((row) => row.code === code);
          }),
        );
        if (serviceRows.some((row) => !row))
          throw new BadRequestException('یک یا چند خدمت مرجع فعال یافت نشد.');
        delete data.serviceCodes;
        data.services = partial
          ? {
              deleteMany: {},
              create: serviceRows.map((row) => ({
                serviceId: row!.id,
                assignedByUserId: actorUserId,
              })),
            }
          : {
              create: serviceRows.map((row) => ({
                serviceId: row!.id,
                assignedByUserId: actorUserId,
              })),
            };
      }
    }
    if (resource === 'organization-contacts') {
      if (data.preferredChannel !== undefined) {
        const channel = String(data.preferredChannel).trim().toUpperCase();
        if (!contactChannels.has(channel))
          throw new BadRequestException('کانال ترجیحی مخاطب معتبر نیست.');
        data.preferredChannel = channel;
      }
      for (const field of ['hasWhatsapp', 'isPrimary'] as const) {
        if (data[field] !== undefined)
          data[field] =
            data[field] === true ||
            String(data[field]).trim().toLowerCase() === 'true';
      }
      const hasPhone = Object.hasOwn(data, 'phone');
      const hasEmail = Object.hasOwn(data, 'email');
      const hasNationalId = Object.hasOwn(data, 'nationalId');
      if (
        !partial &&
        !String(data.phone ?? '').trim() &&
        !String(data.email ?? '').trim()
      )
        throw new BadRequestException('حداقل تلفن یا ایمیل مخاطب الزامی است.');
      if (hasPhone) {
        const phone = String(data.phone ?? '').trim();
        delete data.phone;
        if (!phone && !partial) {
          Object.assign(data, {
            phoneEncrypted: null,
            phoneEncryptionIv: null,
            phoneEncryptionAuthTag: null,
            phoneEncryptionKeyVersion: null,
            phoneMasked: null,
            phoneFingerprint: null,
          });
        } else if (phone) {
          const protectedPhone = this.contactCrypto.protect('phone', phone);
          Object.assign(data, {
            phoneEncrypted: protectedPhone.encrypted,
            phoneEncryptionIv: protectedPhone.encryptionIv,
            phoneEncryptionAuthTag: protectedPhone.encryptionAuthTag,
            phoneEncryptionKeyVersion: protectedPhone.encryptionKeyVersion,
            phoneMasked: protectedPhone.masked,
            phoneFingerprint: protectedPhone.fingerprint,
          });
        }
      }
      if (hasEmail) {
        const email = String(data.email ?? '').trim();
        delete data.email;
        if (!email && !partial) {
          Object.assign(data, {
            emailEncrypted: null,
            emailEncryptionIv: null,
            emailEncryptionAuthTag: null,
            emailEncryptionKeyVersion: null,
            emailMasked: null,
            emailFingerprint: null,
          });
        } else if (email) {
          const protectedEmail = this.contactCrypto.protect('email', email);
          Object.assign(data, {
            emailEncrypted: protectedEmail.encrypted,
            emailEncryptionIv: protectedEmail.encryptionIv,
            emailEncryptionAuthTag: protectedEmail.encryptionAuthTag,
            emailEncryptionKeyVersion: protectedEmail.encryptionKeyVersion,
            emailMasked: protectedEmail.masked,
            emailFingerprint: protectedEmail.fingerprint,
          });
        }
      }
      if (hasNationalId) {
        const nationalId = String(data.nationalId ?? '').trim();
        delete data.nationalId;
        if (!nationalId && !partial) {
          Object.assign(data, {
            nationalIdEncrypted: null,
            nationalIdEncryptionIv: null,
            nationalIdEncryptionAuthTag: null,
            nationalIdEncryptionKeyVersion: null,
            nationalIdMasked: null,
            nationalIdFingerprint: null,
          });
        } else if (nationalId) {
          const protectedNationalId = this.contactCrypto.protect(
            'nationalId',
            nationalId,
          );
          Object.assign(data, {
            nationalIdEncrypted: protectedNationalId.encrypted,
            nationalIdEncryptionIv: protectedNationalId.encryptionIv,
            nationalIdEncryptionAuthTag: protectedNationalId.encryptionAuthTag,
            nationalIdEncryptionKeyVersion:
              protectedNationalId.encryptionKeyVersion,
            nationalIdMasked: protectedNationalId.masked,
            nationalIdFingerprint: protectedNationalId.fingerprint,
          });
        }
      }
    }
    if (resource === 'hotel-chains' || resource === 'hotels') {
      if (Object.hasOwn(data, 'website'))
        data.website = normalizedWebsite(data.website);
    }
    if (
      resource === 'room-types' &&
      data.referenceCapacity !== undefined &&
      data.referenceCapacity !== null &&
      data.referenceCapacity !== ''
    ) {
      const capacity = Number(data.referenceCapacity);
      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 20)
        throw new BadRequestException(
          'ظرفیت استاندارد اتاق باید عدد صحیح بین ۱ تا ۲۰ باشد.',
        );
      data.referenceCapacity = capacity;
    } else if (
      resource === 'room-types' &&
      Object.hasOwn(data, 'referenceCapacity')
    ) {
      data.referenceCapacity = null;
    }
    if (resource === 'meal-services') {
      if (data.category !== undefined) {
        const category = String(data.category).trim().toUpperCase();
        if (!mealServiceCategories.has(category))
          throw new BadRequestException('دسته Meal/Service معتبر نیست.');
        data.category = category;
      }
      if (Object.hasOwn(data, 'includedMeals')) {
        const includedMeals = (
          Array.isArray(data.includedMeals)
            ? data.includedMeals.map(String)
            : String(data.includedMeals ?? '').split(',')
        )
          .map((value) => value.trim())
          .filter(Boolean);
        if (
          includedMeals.length > 20 ||
          includedMeals.some((value) => value.length > 80)
        )
          throw new BadRequestException('فهرست وعده‌های شامل‌شده معتبر نیست.');
        data.includedMeals = [...new Set(includedMeals)];
      }
    }
    if (resource === 'facilities') {
      for (const [field, limit] of [
        ['name', FACILITY_NAME_MAX_CHARACTERS],
        ['englishName', 160],
        ['category', 80],
      ] as const) {
        if (
          typeof data[field] === 'string' &&
          postgresCharacterLength(data[field]) > limit
        )
          throw new BadRequestException(
            `${field}: maximum ${limit} characters.`,
          );
      }
    }
    if (resource === 'facilities' && data.displayOrder !== undefined) {
      const displayOrder =
        data.displayOrder === '' || data.displayOrder === null
          ? 0
          : Number(data.displayOrder);
      if (!Number.isInteger(displayOrder) || displayOrder < 0)
        throw new BadRequestException(
          'ترتیب نمایش امکان باید عدد صحیح نامنفی باشد.',
        );
      data.displayOrder = displayOrder;
    }
    if (resource === 'hotels') {
      if (
        Object.hasOwn(data, 'sourceGalleryImages') &&
        String(data.sourceGalleryImages ?? '')
          .split('|')
          .filter((url) => url.trim()).length > 6
      )
        throw new BadRequestException('گالری هتل حداکثر ۶ عکس می‌پذیرد.');
      for (const [field, limit] of [
        ['identificationCode', 160],
        ['serviceLevel', 160],
        ['sourceDestination', 160],
        ['internalNote', 2000],
        ['sourceRefundRules', 2000],
        ['sourceMainImage', 2000],
        ['sourceGalleryImages', 2000],
        ['description', 2000],
        ['hotelRules', 2000],
        ['address', 1000],
      ] as const) {
        if (!Object.hasOwn(data, field)) continue;
        const value = String(data[field] ?? '').trim();
        if (value.length > limit)
          throw new BadRequestException(
            `${field}: maximum ${limit} characters.`,
          );
        data[field] = value || null;
      }
      for (const field of ['sourceFeatured', 'freeSale'] as const) {
        if (!Object.hasOwn(data, field)) continue;
        const value = String(data[field] ?? '').trim();
        if (!['', 'true', 'false'].includes(value))
          throw new BadRequestException(`${field} must be true or false.`);
        data[field] = value === '' ? null : value === 'true';
      }
      if (data.isSaleableReference === '') delete data.isSaleableReference;
      else if (data.isSaleableReference !== undefined)
        data.isSaleableReference =
          data.isSaleableReference === true ||
          String(data.isSaleableReference).toLowerCase() === 'true';
      for (const field of ['checkInTime', 'checkOutTime'] as const) {
        if (data[field] === undefined) continue;
        const time = String(data[field] ?? '').trim();
        if (time && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time))
          throw new BadRequestException(`${field} باید با قالب HH:mm باشد.`);
        data[field] = time || null;
      }
      const hasLatitude = Object.hasOwn(data, 'latitude');
      const hasLongitude = Object.hasOwn(data, 'longitude');
      if (hasLatitude !== hasLongitude)
        throw new BadRequestException(
          'عرض و طول جغرافیایی باید با هم ثبت شوند.',
        );
      for (const [field, minimum, maximum] of [
        ['latitude', -90, 90],
        ['longitude', -180, 180],
      ] as const) {
        if (!Object.hasOwn(data, field)) continue;
        const raw = String(data[field] ?? '').trim();
        if (!raw) {
          data[field] = null;
          continue;
        }
        const coordinate = Number(raw);
        if (
          !Number.isFinite(coordinate) ||
          coordinate < minimum ||
          coordinate > maximum
        )
          throw new BadRequestException(`${field} خارج از بازه مجاز است.`);
        data[field] = raw;
      }

      const relationInputs = [
        {
          input: 'mealServiceIds',
          relation: 'mealServices',
          foreignKey: 'mealServiceId',
          target: 'meal-services' as const,
          legacy: 'mealServiceId',
          label: 'سرویس‌های غذایی',
        },
        {
          input: 'roomTypeIds',
          relation: 'roomTypes',
          foreignKey: 'roomTypeId',
          target: 'room-types' as const,
          legacy: 'defaultRoomTypeId',
          label: 'نوع‌های اتاق',
        },
        {
          input: 'facilityIds',
          relation: 'facilities',
          foreignKey: 'facilityId',
          target: 'facilities' as const,
          label: 'امکانات',
        },
      ];
      for (const relationInput of relationInputs) {
        if (!Object.hasOwn(data, relationInput.input)) continue;
        const ids = referenceIds(
          data[relationInput.input],
          relationInput.label,
        );
        const rows = await Promise.all(
          ids.map((id) => this.repository.find(relationInput.target, id)),
        );
        if (rows.some((row) => !row?.isActive))
          throw new BadRequestException(
            `یک یا چند مرجع فعال ${relationInput.label} یافت نشد.`,
          );
        delete data[relationInput.input];
        data[relationInput.relation] = partial
          ? {
              deleteMany: {},
              create: ids.map((id) => ({
                [relationInput.foreignKey]: id,
                assignedByUserId: actorUserId,
              })),
            }
          : {
              create: ids.map((id) => ({
                [relationInput.foreignKey]: id,
                assignedByUserId: actorUserId,
              })),
            };
        if (relationInput.legacy) data[relationInput.legacy] = ids[0] ?? null;
      }
    }
    if (resource === 'composite-hotels') {
      if (data.isSaleableReference === '') delete data.isSaleableReference;
      else if (data.isSaleableReference !== undefined)
        data.isSaleableReference =
          data.isSaleableReference === true ||
          String(data.isSaleableReference).toLowerCase() === 'true';
      if (Object.hasOwn(data, 'memberHotelIds')) {
        const memberIds = referenceIds(
          data.memberHotelIds,
          'هتل‌های عضو ترکیب',
        );
        if (!memberIds.length)
          throw new BadRequestException('حداقل یک هتل عضو الزامی است.');
        if (memberIds.length > 50)
          throw new BadRequestException('Maximum 50 hotels per itinerary');
        const backupIds = Object.hasOwn(data, 'backupMemberIds')
          ? referenceIds(data.backupMemberIds, 'اعضای پشتیبان')
          : [];
        if (backupIds.some((id) => !memberIds.includes(id)))
          throw new BadRequestException(
            'هتل پشتیبان باید در فهرست اعضای ترکیب باشد.',
          );
        const hotels = await Promise.all(
          memberIds.map((id) => this.repository.find('hotels', id)),
        );
        if (
          hotels.some((hotel) => !hotel?.isActive || !hotel.isSaleableReference)
        )
          throw new BadRequestException(
            'هتل‌های عضو باید فعال و فروش‌پذیر باشند.',
          );
        // Legacy parent city is the first actual member's anchor, not a
        // restriction on subsequent cities in the ordered itinerary.
        data.cityId = hotels[0]!.cityId;
        delete data.memberHotelIds;
        delete data.backupMemberIds;
        data.members = partial
          ? {
              deleteMany: {},
              create: memberIds.map((hotelId, index) => ({
                hotelId,
                priority: index + 1,
                isBackup: backupIds.includes(hotelId),
                assignedByUserId: actorUserId,
              })),
            }
          : {
              create: memberIds.map((hotelId, index) => ({
                hotelId,
                priority: index + 1,
                isBackup: backupIds.includes(hotelId),
                assignedByUserId: actorUserId,
              })),
            };
      } else if (Object.hasOwn(data, 'backupMemberIds')) {
        throw new BadRequestException(
          'برای ویرایش اعضای پشتیبان، فهرست کامل هتل‌های عضو لازم است.',
        );
      }
    }
    if (
      resource === 'hotels' &&
      data.starRating !== undefined &&
      data.starRating !== null &&
      data.starRating !== ''
    ) {
      const rating = Number(data.starRating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5)
        throw new BadRequestException(
          'درجه هتل باید عدد صحیح بین ۱ تا ۵ باشد.',
        );
      data.starRating = rating;
    } else if (resource === 'hotels' && Object.hasOwn(data, 'starRating')) {
      data.starRating = null;
    }
    if (resource === 'leaders') {
      if (typeof data.brokerId === 'string') {
        const broker = await this.repository.find('brokers', data.brokerId);
        if (!broker?.isActive)
          throw new BadRequestException('کارگزار فعال برای تورلیدر یافت نشد.');
      }
      if (data.cityId === null)
        throw new BadRequestException('شهر فعالیت لیدر الزامی است.');
      for (const [field, label] of [
        ['languages', 'زبان‌های لیدر'],
        ['destinations', 'مقصدهای لیدر'],
      ] as const) {
        if (!Object.hasOwn(data, field)) continue;
        const values = (
          Array.isArray(data[field])
            ? data[field].map(String)
            : String(data[field] ?? '').split(',')
        )
          .map((value) => value.trim())
          .filter(Boolean);
        if (
          !values.length ||
          values.length > 30 ||
          values.some((value) => value.length > 80)
        )
          throw new BadRequestException(`${label} معتبر نیست.`);
        data[field] = [...new Set(values)];
      }
      for (const [input, prefix] of [
        ['primaryPhone', 'primaryPhone'],
        ['roamingPhone', 'roamingPhone'],
      ] as const) {
        if (!Object.hasOwn(data, input)) continue;
        const phone = String(data[input] ?? '').trim();
        delete data[input];
        if (!phone) {
          Object.assign(data, {
            [`${prefix}Encrypted`]: null,
            [`${prefix}EncryptionIv`]: null,
            [`${prefix}EncryptionAuthTag`]: null,
            [`${prefix}EncryptionKeyVersion`]: null,
            [`${prefix}Masked`]: null,
            [`${prefix}Fingerprint`]: null,
          });
          continue;
        }
        const protectedPhone = this.contactCrypto.protectTravelPhone(phone);
        Object.assign(data, {
          [`${prefix}Encrypted`]: protectedPhone.encrypted,
          [`${prefix}EncryptionIv`]: protectedPhone.encryptionIv,
          [`${prefix}EncryptionAuthTag`]: protectedPhone.encryptionAuthTag,
          [`${prefix}EncryptionKeyVersion`]:
            protectedPhone.encryptionKeyVersion,
          [`${prefix}Masked`]: protectedPhone.masked,
          [`${prefix}Fingerprint`]: protectedPhone.fingerprint,
        });
      }
    }
    if (resource === 'tour-types' && data.scope !== undefined) {
      const scope = String(data.scope).trim().toUpperCase();
      if (!tourScopes.has(scope))
        throw new BadRequestException('دامنه نوع تور معتبر نیست.');
      data.scope = scope;
    }
    if (resource === 'transfer-types' && data.serviceMode !== undefined) {
      const mode = String(data.serviceMode).trim().toUpperCase();
      if (!transferServiceModes.has(mode))
        throw new BadRequestException('شیوه سرویس ترانسفر معتبر نیست.');
      data.serviceMode = mode;
    }
    if (resource === 'cip-services' && data.passengerScope !== undefined) {
      const scope = String(data.passengerScope).trim().toUpperCase();
      if (!cipPassengerScopes.has(scope))
        throw new BadRequestException('دامنه مسافر خدمت CIP معتبر نیست.');
      data.passengerScope = scope;
    }
    for (const catalogResource of [
      'tour-types',
      'transfer-types',
      'cip-services',
      'visa-services',
    ] as const) {
      if (resource !== catalogResource || data.displayOrder === undefined)
        continue;
      const displayOrder = Number(data.displayOrder || 0);
      if (!Number.isInteger(displayOrder) || displayOrder < 0)
        throw new BadRequestException('ترتیب نمایش باید عدد صحیح نامنفی باشد.');
      data.displayOrder = displayOrder;
    }
    if (
      resource === 'transfer-types' &&
      Object.hasOwn(data, 'suggestedCapacity')
    ) {
      const raw = String(data.suggestedCapacity ?? '').trim();
      if (!raw) data.suggestedCapacity = null;
      else {
        const capacity = Number(raw);
        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100)
          throw new BadRequestException(
            'ظرفیت پیشنهادی باید عدد صحیح بین ۱ تا ۱۰۰ باشد.',
          );
        data.suggestedCapacity = capacity;
      }
    }
    if (resource === 'cip-services' && Object.hasOwn(data, 'includedItems')) {
      const includedItems = (
        Array.isArray(data.includedItems)
          ? data.includedItems.map(String)
          : String(data.includedItems ?? '').split(',')
      )
        .map((value) => value.trim())
        .filter(Boolean);
      if (
        !includedItems.length ||
        includedItems.length > 50 ||
        includedItems.some((value) => value.length > 120)
      )
        throw new BadRequestException('اقلام خدمت CIP معتبر نیستند.');
      data.includedItems = [...new Set(includedItems)];
    }
    if (
      resource === 'visa-services' &&
      Object.hasOwn(data, 'referenceValidityDays')
    ) {
      const raw = String(data.referenceValidityDays ?? '').trim();
      if (!raw) data.referenceValidityDays = null;
      else {
        const days = Number(raw);
        if (!Number.isInteger(days) || days < 1 || days > 3650)
          throw new BadRequestException(
            'مدت اعتبار مرجع باید عدد صحیح بین ۱ تا ۳۶۵۰ روز باشد.',
          );
        data.referenceValidityDays = days;
      }
    }
    if (resource === 'transfer-types' || resource === 'visa-services') {
      const coupledFields =
        resource === 'transfer-types'
          ? ['suggestedCapacity', 'suggestedCapacityMin']
          : ['referenceValidityMode', 'referenceValidityDays'];
      if (coupledFields.some((field) => Object.hasOwn(data, field))) {
        const existing =
          partial && entityId
            ? await this.repository.find(resource, entityId)
            : null;
        Object.assign(
          data,
          completeTravelReferenceDetails(resource, data, existing),
        );
      }
    }
    if (resource === 'organizations' && Object.hasOwn(data, 'roleCodes')) {
      const roleCodes = Array.isArray(data.roleCodes)
        ? data.roleCodes.map(String).map((value) => value.trim().toUpperCase())
        : String(data.roleCodes ?? '')
            .split(',')
            .map((value) => value.trim().toUpperCase())
            .filter(Boolean);
      if (
        !roleCodes.length ||
        roleCodes.some((code) => !organizationRoles.has(code))
      )
        throw new BadRequestException('Role سازمان معتبر نیست.');
      delete data.roleCodes;
      data.roles = partial
        ? {
            deleteMany: { roleCode: { notIn: roleCodes } },
            connectOrCreate: [...new Set(roleCodes)].map((roleCode) => ({
              where: {
                organizationId_roleCode: { organizationId: entityId, roleCode },
              },
              create: { roleCode, assignedByUserId: actorUserId },
            })),
          }
        : {
            create: roleCodes.map((roleCode) => ({
              roleCode,
              assignedByUserId: actorUserId,
            })),
          };
    }
    const relationChecks: Partial<
      Record<
        MasterDataResource,
        { field: string; target: MasterDataResource; role?: string }
      >
    > = {
      cities: { field: 'countryId', target: 'countries' },
      regions: { field: 'countryId', target: 'countries' },
      terminals: { field: 'airportId', target: 'airports' },
      'rail-terminals': { field: 'cityId', target: 'cities' },
      banks: { field: 'countryId', target: 'countries' },
      'bank-branches': { field: 'bankId', target: 'banks' },
      hotels: { field: 'cityId', target: 'cities' },
      'hotel-chains': { field: 'countryId', target: 'countries' },
      'composite-hotels': { field: 'cityId', target: 'cities' },
      insurers: {
        field: 'organizationId',
        target: 'organizations',
        role: 'INSURANCE_PROVIDER',
      },
      'insurance-plans': {
        field: 'insurerId',
        target: 'insurers',
      },
      'insurance-coverages': {
        field: 'currencyId',
        target: 'currencies',
      },
      airlines: {
        field: 'organizationId',
        target: 'organizations',
        role: 'AIRLINE',
      },
      'baggage-rules': { field: 'airlineId', target: 'airlines' },
      'manifest-templates': { field: 'airlineId', target: 'airlines' },
      'rail-companies': {
        field: 'organizationId',
        target: 'organizations',
        role: 'RAIL_OPERATOR',
      },
      'bus-companies': {
        field: 'organizationId',
        target: 'organizations',
        role: 'BUS_PROVIDER',
      },
      brokers: {
        field: 'organizationId',
        target: 'organizations',
        role: 'BROKER',
      },
      suppliers: {
        field: 'organizationId',
        target: 'organizations',
        role: 'SUPPLIER',
      },
      'organization-contacts': {
        field: 'organizationId',
        target: 'organizations',
      },
      leaders: { field: 'cityId', target: 'cities' },
      'cip-services': { field: 'airportId', target: 'airports' },
      'visa-services': { field: 'countryId', target: 'countries' },
    };
    const check = relationChecks[resource];
    if (check && typeof data[check.field] === 'string') {
      const related = await this.repository.find(
        check.target,
        data[check.field] as string,
      );
      const roles = related?.roles as { roleCode: string }[] | undefined;
      if (
        !related ||
        !related.isActive ||
        (check.role && !roles?.some(({ roleCode }) => roleCode === check.role))
      )
        throw new BadRequestException('مرجع فعال با Role موردنیاز یافت نشد.');
    }
    if (
      resource === 'manifest-templates' &&
      typeof data.destinationCityId === 'string'
    ) {
      const destination = await this.repository.find(
        'cities',
        data.destinationCityId,
      );
      if (!destination?.isActive)
        throw new BadRequestException('مقصد فعال یافت نشد.');
    }
    if (resource === 'hotels' && typeof data.chainId === 'string') {
      const chain = await this.repository.find('hotel-chains', data.chainId);
      if (!chain?.isActive)
        throw new BadRequestException('زنجیره هتل فعال یافت نشد.');
    }
    if (
      (resource === 'airlines' ||
        resource === 'rail-companies' ||
        resource === 'bus-companies') &&
      typeof data.countryId === 'string'
    ) {
      const country = await this.repository.find('countries', data.countryId);
      if (!country?.isActive)
        throw new BadRequestException('کشور فعال برای شرکت حمل‌ونقل یافت نشد.');
    }
    if (resource === 'hotels' && typeof data.currencyId === 'string') {
      const currency = await this.repository.find(
        'currencies',
        data.currencyId,
      );
      if (!currency?.isActive)
        throw new BadRequestException('ارز فعال یافت نشد.');
    }
    if (resource === 'insurers' && typeof data.countryId === 'string') {
      const country = await this.repository.find('countries', data.countryId);
      if (!country?.isActive)
        throw new BadRequestException('کشور فعال برای شرکت بیمه یافت نشد.');
    }
    if (
      (resource === 'cip-services' ||
        resource === 'visa-services' ||
        resource === 'bus-companies') &&
      typeof data.supplierId === 'string'
    ) {
      const supplier = await this.repository.find('suppliers', data.supplierId);
      if (!supplier?.isActive)
        throw new BadRequestException('Provider فعال یافت نشد.');
    }
    if (resource === 'baggage-rules' && typeof data.cabinClassId === 'string') {
      const cabinClass = await this.repository.find(
        'cabin-classes',
        data.cabinClassId,
      );
      if (!cabinClass?.isActive)
        throw new BadRequestException('کلاس پروازی فعال یافت نشد.');
    }
    if (resource === 'bank-branches') {
      validateBankBranchMetadata(data);
      if (typeof data.cityId === 'string') {
        const city = await this.repository.find('cities', data.cityId);
        if (!city?.isActive)
          throw new BadRequestException('شهر فعال برای شعبه بانک یافت نشد.');
      }
      if (data.code !== undefined) {
        const existing = entityId
          ? await this.repository.find('bank-branches', entityId)
          : null;
        const bankId = String(data.bankId ?? existing?.bankId ?? '');
        if (
          !uuidPattern.test(bankId) ||
          (await this.repository.bankBranchCodeExists(
            bankId,
            String(data.code),
            entityId,
          ))
        )
          throw new ConflictException({
            code: 'MASTER_DATA_DUPLICATE_CODE',
            message: 'کد شعبه در بانک انتخاب‌شده قبلاً ثبت شده است.',
          });
      }
    }
    if (resource === 'suppliers' || resource === 'brokers') {
      const existing = entityId
        ? await this.repository.find(resource, entityId)
        : null;
      const organizationId = Object.hasOwn(data, 'organizationId')
        ? data.organizationId
        : existing?.organizationId;
      const primaryContactId = Object.hasOwn(data, 'primaryContactId')
        ? data.primaryContactId
        : existing?.primaryContactId;
      if (primaryContactId !== null && primaryContactId !== undefined) {
        if (
          typeof primaryContactId !== 'string' ||
          !uuidPattern.test(primaryContactId)
        )
          throw new BadRequestException('تماس اصلی باید شناسه معتبر باشد.');
        const contact = await this.repository.find(
          'organization-contacts',
          primaryContactId,
        );
        if (!contact?.isActive || contact.organizationId !== organizationId)
          throw new BadRequestException(
            'تماس اصلی باید مخاطب فعال همان سازمان باشد.',
          );
      }
      if (typeof data.countryId === 'string') {
        const country = await this.repository.find('countries', data.countryId);
        if (!country?.isActive)
          throw new BadRequestException('کشور فعال برای پروفایل یافت نشد.');
      }
      const cityId = Object.hasOwn(data, 'cityId')
        ? data.cityId
        : existing?.cityId;
      const countryId = Object.hasOwn(data, 'countryId')
        ? data.countryId
        : existing?.countryId;
      if (typeof cityId === 'string') {
        const city = await this.repository.find('cities', cityId);
        if (
          !city?.isActive ||
          (typeof countryId === 'string' && city.countryId !== countryId)
        )
          throw new BadRequestException(
            'شهر فعال باید در کشور انتخاب‌شده باشد.',
          );
      }
    }
    if (resource === 'regions' && typeof data.parentRegionId === 'string') {
      if (data.parentRegionId === entityId)
        throw new BadRequestException('ناحیه والد نمی‌تواند خود رکورد باشد.');
      const parentRegion = await this.repository.find(
        'regions',
        data.parentRegionId,
      );
      if (
        !parentRegion?.isActive ||
        (typeof data.countryId === 'string' &&
          parentRegion.countryId !== data.countryId)
      )
        throw new BadRequestException(
          'ناحیه والد فعال باید در همان کشور باشد.',
        );
    }
    if (resource === 'cities' && typeof data.regionId === 'string') {
      const region = await this.repository.find('regions', data.regionId);
      if (
        !region?.isActive ||
        (typeof data.countryId === 'string' &&
          region.countryId !== data.countryId)
      )
        throw new BadRequestException(
          'استان/ناحیه فعال باید در همان کشور باشد.',
        );
    }
    if (resource === 'airports') {
      if (typeof data.cityId === 'string') {
        const city = await this.repository.find('cities', data.cityId);
        if (
          !city?.isActive ||
          (typeof data.countryId === 'string' &&
            city.countryId !== data.countryId)
        )
          throw new BadRequestException(
            'شهر فعال باید در کشور انتخاب‌شده باشد.',
          );
      }
      delete data.countryId;
    }

    if (resource === 'hotels' && typeof data.organizationId === 'string') {
      const organization = await this.repository.find(
        'organizations',
        data.organizationId,
      );
      const roles = organization?.roles as { roleCode: string }[] | undefined;
      if (
        !organization?.isActive ||
        !roles?.some(({ roleCode }) => roleCode === 'HOTEL_PROVIDER')
      )
        throw new BadRequestException(
          'Organization فعال هتل با Role مناسب یافت نشد.',
        );
    }
    if (resource === 'exchange-rates') {
      if (
        data.allowInverse !== undefined &&
        !['true', 'false'].includes(String(data.allowInverse))
      )
        throw new BadRequestException('امکان محاسبه معکوس معتبر نیست.');
      const fromCode = String(data.fromCurrencyCode ?? '').toUpperCase();
      const toCode = String(data.toCurrencyCode ?? '').toUpperCase();
      if (
        !/^[A-Z]{3}$/.test(fromCode) ||
        !/^[A-Z]{3}$/.test(toCode) ||
        fromCode === toCode
      )
        throw new BadRequestException('جفت ارز معتبر نیست.');
      const rate = String(data.rate ?? '');
      if (!/^\d+(\.\d{1,10})?$/.test(rate) || Number(rate) <= 0)
        throw new BadRequestException(
          'نرخ Decimal مثبت با حداکثر ۱۰ رقم اعشار لازم است.',
        );
      const observedAt = data.observedAt
        ? new Date(String(data.observedAt))
        : new Date();
      const validFrom = data.validFrom
        ? new Date(String(data.validFrom))
        : observedAt;
      const validTo = data.validTo ? new Date(String(data.validTo)) : null;
      if (
        Number.isNaN(observedAt.getTime()) ||
        Number.isNaN(validFrom.getTime())
      )
        throw new BadRequestException('زمان مشاهده یا شروع اعتبار معتبر نیست.');
      if (validTo && (Number.isNaN(validTo.getTime()) || validTo <= validFrom))
        throw new BadRequestException(
          'پایان اعتبار باید بعد از شروع اعتبار باشد.',
        );
      const rateType = String(data.rateType ?? 'REFERENCE').toUpperCase();
      if (!['BUY', 'SELL', 'REFERENCE'].includes(rateType))
        throw new BadRequestException('نوع نرخ معتبر نیست.');
      const currencies = await Promise.all([
        this.repository.list('currencies', {
          search: fromCode,
          status: 'active',
          sortBy: 'code',
          sortDirection: 'asc',
          page: 1,
          pageSize: 10,
        }),
        this.repository.list('currencies', {
          search: toCode,
          status: 'active',
          sortBy: 'code',
          sortDirection: 'asc',
          page: 1,
          pageSize: 10,
        }),
      ]);
      const from = currencies[0].rows.find((row) => row.code === fromCode);
      const to = currencies[1].rows.find((row) => row.code === toCode);
      if (!from || !to)
        throw new BadRequestException('ارز فعال مبدأ یا مقصد یافت نشد.');
      return {
        fromCurrencyId: from.id,
        toCurrencyId: to.id,
        allowInverse: String(data.allowInverse) === 'true',
        rate,
        source: String(data.source ?? '').trim() || 'ثبت دستی',
        observedAt,
        validFrom,
        validTo,
        rateType,
        correctionReason: data.correctionReason
          ? String(data.correctionReason).trim()
          : null,
        status: 'DRAFT',
        isAuthoritative: false,
      };
    }
    if (resource === 'brokers') {
      const existing = entityId
        ? await this.repository.find('brokers', entityId)
        : null;
      const countryId = Object.hasOwn(data, 'countryId')
        ? data.countryId
        : existing?.countryId;
      const hasCities =
        Object.hasOwn(data, 'cityIds') || Object.hasOwn(data, 'cityId');
      const ids = Object.hasOwn(data, 'cityIds')
        ? brokerCityIds(data.cityIds)
        : hasCities
          ? brokerCityIds(data.cityId)
          : ((existing?.cities ?? []) as { cityId: string }[]).map(
              (v) => v.cityId,
            );
      for (const id of ids) {
        const city = await this.repository.find('cities', id);
        if (!city?.isActive || (countryId && city.countryId !== countryId))
          throw new BadRequestException(
            'شهرها باید فعال و متعلق به کشور انتخاب‌شده باشند.',
          );
      }
      if (hasCities) {
        data.cities = {
          ...(partial ? { deleteMany: {} } : {}),
          create: ids.map((cityId) => ({ cityId })),
        };
        delete data.cityIds;
      }
      if (Object.hasOwn(data, 'leaderDrafts')) {
        const draft = brokerLeaderDrafts(data.leaderDrafts);
        const existingLeaders = (existing?.leaders ?? []) as {
          id: string;
          version: number;
        }[];
        for (const item of [...draft.items, ...draft.removed]) {
          if (
            item.id &&
            !existingLeaders.some(
              (v) => v.id === item.id && v.version === item.version,
            )
          )
            throw new ConflictException(
              'تورلیدر هم‌زمان تغییر کرده یا متعلق به این کارگزار نیست.',
            );
        }
        data.brokerLeaderChanges = {
          items: await Promise.all(
            draft.items.map(async (item) => {
              const phoneData: Record<string, unknown> = {};
              if (item.phone !== undefined) {
                const phone = this.contactCrypto.protectTravelPhone(item.phone);
                Object.assign(phoneData, {
                  primaryPhoneEncrypted: phone.encrypted,
                  primaryPhoneEncryptionIv: phone.encryptionIv,
                  primaryPhoneEncryptionAuthTag: phone.encryptionAuthTag,
                  primaryPhoneEncryptionKeyVersion: phone.encryptionKeyVersion,
                  primaryPhoneMasked: phone.masked,
                  primaryPhoneFingerprint: phone.fingerprint,
                });
              }
              return {
                id: item.id,
                version: item.version,
                data: {
                  name: item.name,
                  ...phoneData,
                  ...(!item.id
                    ? {
                        code: `LEADER_${randomUUID().replaceAll('-', '').slice(0, 24)}`,
                        languages: [],
                        destinations: [],
                      }
                    : {}),
                },
              };
            }),
          ),
          removed: draft.removed,
        };
        delete data.leaderDrafts;
      }
    }
    if (resource === 'suppliers' || resource === 'brokers') {
      const dossier = preparePartnerDossier(values, this.contactCrypto);
      for (const key of [
        'dossierVersion',
        'dossierEmail',
        'dossierMobile',
        'dossierAddress',
        'dossierImport',
      ])
        delete data[key];
      if (dossier) data.partnerDossier = dossier;
    }
    return data;
  }

  private assertResourceMutationAccess(
    resource: MasterDataResource,
    values: Record<string, string | number | readonly string[] | null>,
    actor: AuthenticatedActor,
    current?: Readonly<Record<string, unknown>>,
  ) {
    this.assertResourceControl(resource, actor);
    const denied = changedDeniedFields(
      actor.permissions,
      `field.master-data.${resource}`,
      // Transport status has its own validator and status-management permission.
      // It is not an editable-field control in the IAM field catalogue.
      isMasterTransportFormResource(resource)
        ? Object.fromEntries(
            Object.entries(values).filter(([key]) => key !== 'transportStatus'),
          )
        : partnerDossierAccessValues(resource, values),
      current,
    );
    if (denied.length)
      throw new ForbiddenException({
        code: 'MASTER_DATA_FIELDS_RESTRICTED',
        controlIds: denied.map(
          (field) => `field.master-data.${resource}.${field}`,
        ),
        message: 'ویرایش یک یا چند فیلد اطلاعات پایه محدود شده است.',
      });
  }

  private assertResourceControl(
    resource: MasterDataResource,
    actor: AuthenticatedActor,
  ) {
    const controlId = `master-data.resource.${resource}`;
    if (!hasAccessControl(actor.permissions, controlId))
      throw new ForbiddenException({
        code: 'MASTER_DATA_RESOURCE_RESTRICTED',
        controlId,
        message: 'عملیات این بخش اطلاعات پایه محدود شده است.',
      });
  }
}
