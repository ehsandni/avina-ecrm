import { syncAgency } from './agency-ledger';
import { persistPartnerDossier } from './partner-dossier.persistence';
import { hasPartnerPhoneRole } from './partner-phone.persistence';
import { columnFilterWhere } from './catalog-filters';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isMasterTransportFormResource } from '@nora/contracts';
import type {
  MasterDataListQuery,
  MasterOrganizationRoleCode,
  MasterDataRecord,
  MasterDataResource,
} from '@nora/contracts';
import { AuditOutcome, Prisma } from '@nora/database';

import { DatabaseService } from '../database/database.service';
import {
  allocateHotelIdentificationCode,
  assertHotelIdentificationCodeAvailable,
  lockHotelIdentificationCodes,
} from './hotel-identification-code';
import {
  assertMasterDataDeletionAllowed,
  removeOwnedMasterDataLinks,
} from './master-data-deletion.policy';

type Row = Record<string, unknown> & {
  id: string;
  isActive: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

interface Delegate {
  findFirst(args: object): Promise<Row | null>;
  findMany(args: object): Promise<Row[]>;
  findUnique(args: object): Promise<Row | null>;
  count(args: object): Promise<number>;
  create(args: object): Promise<Row>;
  update(args: object): Promise<Row>;
  updateMany(args: object): Promise<{ count: number }>;
  deleteMany(args: object): Promise<{ count: number }>;
}

type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

function json(value: unknown): Exclude<JsonValue, null> {
  return JSON.parse(JSON.stringify(value)) as Exclude<JsonValue, null>;
}

export type DirectoryListQuery = MasterDataListQuery & {
  organizationRoles?: readonly MasterOrganizationRoleCode[];
};

const protectedContactFields = new Set([
  'phoneEncrypted',
  'phoneEncryptionIv',
  'phoneEncryptionAuthTag',
  'phoneEncryptionKeyVersion',
  'phoneFingerprint',
  'emailEncrypted',
  'emailEncryptionIv',
  'emailEncryptionAuthTag',
  'emailEncryptionKeyVersion',
  'emailFingerprint',
  'nationalIdEncrypted',
  'nationalIdEncryptionIv',
  'nationalIdEncryptionAuthTag',
  'nationalIdEncryptionKeyVersion',
  'nationalIdFingerprint',
  'primaryPhoneEncrypted',
  'primaryPhoneEncryptionIv',
  'primaryPhoneEncryptionAuthTag',
  'primaryPhoneEncryptionKeyVersion',
  'primaryPhoneFingerprint',
  'roamingPhoneEncrypted',
  'roamingPhoneEncryptionIv',
  'roamingPhoneEncryptionAuthTag',
  'roamingPhoneEncryptionKeyVersion',
  'roamingPhoneFingerprint',
]);

function auditSnapshot(resource: MasterDataResource, value: unknown) {
  const snapshot = json(value);
  if (
    (resource !== 'organization-contacts' &&
      resource !== 'leaders' &&
      resource !== 'suppliers' &&
      resource !== 'brokers') ||
    typeof snapshot !== 'object' ||
    Array.isArray(snapshot)
  )
    return snapshot;
  return Object.fromEntries(
    Object.entries(snapshot).filter(
      ([key]) => !protectedContactFields.has(key),
    ),
  );
}

const delegateNames: Record<MasterDataResource, string> = {
  countries: 'masterCountry',
  regions: 'masterRegion',
  cities: 'masterCity',
  airports: 'masterAirport',
  terminals: 'masterTerminal',
  'rail-terminals': 'masterRailTerminal',
  currencies: 'masterCurrency',
  'exchange-rates': 'masterDraftExchangeRate',
  banks: 'masterBank',
  'bank-branches': 'masterBankBranch',
  'payment-methods': 'masterPaymentMethod',
  insurers: 'masterInsurer',
  'insurance-plans': 'masterInsurancePlan',
  'insurance-coverages': 'masterInsuranceCoverage',
  airlines: 'masterAirline',
  'aircraft-types': 'masterAircraftType',
  'cabin-classes': 'masterCabinClass',
  'baggage-rules': 'masterBaggageRule',
  'manifest-templates': 'masterManifestTemplate',
  'rail-companies': 'masterRailCompany',
  'train-types': 'masterTrainType',
  'bus-companies': 'masterBusCompany',
  'bus-types': 'masterBusType',
  hotels: 'masterHotel',
  'hotel-chains': 'masterHotelChain',
  'room-types': 'masterRoomType',
  'meal-services': 'masterMealService',
  facilities: 'masterFacility',
  'composite-hotels': 'masterCompositeHotel',
  organizations: 'masterOrganization',
  suppliers: 'masterSupplier',
  brokers: 'masterBroker',
  'travel-services': 'masterTravelService',
  'organization-contacts': 'masterOrganizationContact',
  leaders: 'masterLeader',
  'tour-types': 'masterTourType',
  'transfer-types': 'masterTransferType',
  'cip-services': 'masterCipService',
  'visa-services': 'masterVisaService',
  'acquaintance-methods': 'masterAcquaintanceMethod',
  'lead-sources': 'masterLeadSource',
  'sales-channels': 'masterSalesChannel',
  'lost-reasons': 'masterLostReason',
  'customer-types': 'masterCustomerType',
  tags: 'masterTag',
  'campaign-types': 'masterCampaignType',
};

const nameFields: Record<MasterDataResource, string> = {
  regions: 'name',
  countries: 'name',
  airports: 'name',
  terminals: 'name',
  'rail-terminals': 'name',
  cities: 'name',
  currencies: 'name',
  'exchange-rates': 'source',
  banks: 'name',
  'bank-branches': 'name',
  'payment-methods': 'name',
  insurers: 'name',
  'insurance-plans': 'name',
  'insurance-coverages': 'name',
  airlines: 'name',
  'aircraft-types': 'name',
  'cabin-classes': 'name',
  'baggage-rules': 'name',
  'manifest-templates': 'name',
  'rail-companies': 'name',
  'train-types': 'name',
  'bus-companies': 'name',
  'bus-types': 'name',
  hotels: 'name',
  'hotel-chains': 'name',
  'room-types': 'name',
  'meal-services': 'name',
  facilities: 'name',
  'composite-hotels': 'name',
  organizations: 'legalName',
  suppliers: 'name',
  brokers: 'name',
  'travel-services': 'name',
  'organization-contacts': 'fullName',
  leaders: 'name',
  'tour-types': 'name',
  'transfer-types': 'name',
  'cip-services': 'name',
  'visa-services': 'name',
  'acquaintance-methods': 'name',
  'lead-sources': 'name',
  'sales-channels': 'name',
  'lost-reasons': 'name',
  'customer-types': 'name',
  tags: 'name',
  'campaign-types': 'name',
};

const codeFields: Record<MasterDataResource, string> = {
  countries: 'code',
  regions: 'code',
  cities: 'code',
  airports: 'iataCode',
  terminals: 'code',
  'rail-terminals': 'code',
  currencies: 'code',
  'exchange-rates': 'observedAt',
  banks: 'code',
  'bank-branches': 'code',
  'payment-methods': 'code',
  insurers: 'code',
  'insurance-plans': 'code',
  'insurance-coverages': 'code',
  airlines: 'code',
  'aircraft-types': 'code',
  'cabin-classes': 'code',
  'baggage-rules': 'code',
  'manifest-templates': 'code',
  'rail-companies': 'code',
  'train-types': 'code',
  'bus-companies': 'code',
  'bus-types': 'code',
  hotels: 'code',
  'hotel-chains': 'code',
  'room-types': 'code',
  'meal-services': 'code',
  facilities: 'code',
  'composite-hotels': 'code',
  organizations: 'code',
  suppliers: 'code',
  brokers: 'code',
  'travel-services': 'code',
  'organization-contacts': 'code',
  leaders: 'code',
  'tour-types': 'code',
  'transfer-types': 'code',
  'cip-services': 'code',
  'visa-services': 'code',
  'acquaintance-methods': 'code',
  'lead-sources': 'code',
  'sales-channels': 'code',
  'lost-reasons': 'code',
  'customer-types': 'code',
  tags: 'code',
  'campaign-types': 'code',
};

const searchFields: Record<MasterDataResource, readonly string[]> = {
  countries: ['name', 'englishName', 'code'],
  regions: ['name', 'englishName', 'code'],
  cities: ['name', 'englishName', 'code'],
  airports: ['name', 'englishName', 'iataCode', 'icaoCode', 'ianaTimezone'],
  terminals: ['name', 'englishName', 'code'],
  'rail-terminals': ['name', 'englishName', 'code'],
  currencies: ['name', 'englishName', 'code'],
  'exchange-rates': ['source'],
  banks: ['name', 'englishName', 'code', 'swiftCode'],
  'bank-branches': ['name', 'englishName', 'code', 'address', 'phone'],
  'payment-methods': ['name', 'englishName', 'code', 'description'],
  insurers: ['name', 'englishName', 'code'],
  'insurance-plans': [
    'name',
    'englishName',
    'code',
    'destinationRegion',
    'description',
  ],
  'insurance-coverages': ['name', 'englishName', 'code', 'description'],
  airlines: ['name', 'englishName', 'code', 'icaoCode'],
  'aircraft-types': ['name', 'englishName', 'code', 'manufacturer', 'model'],
  'cabin-classes': ['name', 'englishName', 'code', 'bookingCode'],
  'baggage-rules': ['name', 'code', 'description'],
  'manifest-templates': ['name', 'code', 'sheetName'],
  'rail-companies': ['name', 'englishName', 'code'],
  'train-types': ['name', 'englishName', 'code', 'manufacturer', 'model'],
  'bus-companies': ['name', 'englishName', 'code'],
  'bus-types': ['name', 'englishName', 'code', 'manufacturer', 'model'],
  hotels: ['name', 'englishName', 'code'],
  'hotel-chains': ['name', 'englishName', 'code', 'website'],
  'room-types': ['name', 'englishName', 'code', 'usageDescription'],
  'meal-services': ['name', 'englishName', 'code'],
  facilities: ['name', 'englishName', 'code', 'category'],
  'composite-hotels': ['name', 'englishName', 'code', 'usageCondition'],
  organizations: [
    'legalName',
    'code',
    'accountingCode',
    'agencyCode',
    'nationalId',
    'registrationNumber',
    'economicCode',
    'tourismLicenseNumber',
  ],
  suppliers: [
    'name',
    'code',
    'accountingCode',
    'englishName',
    'externalProviderReference',
  ],
  brokers: ['name', 'englishName', 'code', 'accountingCode'],
  'travel-services': ['name', 'englishName', 'code'],
  'organization-contacts': ['fullName', 'jobTitle', 'code'],
  leaders: ['name', 'englishName', 'code', 'expertise', 'welcomeSignCode'],
  'tour-types': ['name', 'englishName', 'code', 'description'],
  'transfer-types': [
    'name',
    'englishName',
    'code',
    'vehicleType',
    'description',
  ],
  'cip-services': ['name', 'englishName', 'code', 'description'],
  'visa-services': ['name', 'englishName', 'code', 'visaType', 'description'],
  'acquaintance-methods': ['name', 'englishName', 'description', 'code'],
  'lead-sources': ['name', 'englishName', 'description', 'code'],
  'sales-channels': ['name', 'englishName', 'description', 'code'],
  'lost-reasons': ['name', 'englishName', 'description', 'code'],
  'customer-types': ['name', 'englishName', 'description', 'code'],
  tags: ['name', 'englishName', 'description', 'code', 'colorHex'],
  'campaign-types': ['name', 'englishName', 'description', 'code'],
};

function delegate(client: unknown, resource: MasterDataResource): Delegate {
  return (client as Record<string, Delegate>)[
    delegateNames[resource]
  ] as Delegate;
}

function relations(resource: MasterDataResource): object | undefined {
  if (resource === 'countries')
    return {
      _count: {
        select: {
          cities: true,
          regions: true,
          banks: true,
          suppliers: true,
          brokers: true,
          hotelChains: true,
          airlines: true,
          railCompanies: true,
          busCompanies: true,
          insurers: true,
          visaServices: true,
        },
      },
    };
  if (resource === 'exchange-rates')
    return { fromCurrency: true, toCurrency: true };
  if (resource === 'organizations') return { roles: true };
  if (resource === 'insurers')
    return {
      organization: true,
      country: true,
      _count: { select: { plans: true } },
    };
  if (resource === 'insurance-plans')
    return {
      insurer: true,
      coverages: { include: { coverage: true } },
    };
  if (resource === 'insurance-coverages')
    return { currency: true, _count: { select: { plans: true } } };
  if (resource === 'airlines') return { organization: true, country: true };
  if (resource === 'baggage-rules') return { airline: true, cabinClass: true };
  if (resource === 'manifest-templates')
    return {
      airline: true,
      destinationCity: { include: { country: true } },
    };
  if (resource === 'rail-companies')
    return { organization: true, country: true };
  if (resource === 'bus-companies')
    return {
      organization: true,
      supplier: { include: { organization: true } },
      country: true,
    };
  if (resource === 'bus-types' || resource === 'train-types')
    return { facilities: { include: { facility: true } } };
  if (resource === 'suppliers')
    return {
      organization: {
        include: {
          contacts: {
            where: { isActive: true },
            select: { jobTitle: true, phoneMasked: true, emailMasked: true },
          },
          addresses: { where: { isPrimary: true, isActive: true }, take: 1 },
        },
      },
      primaryContact: {
        select: {
          id: true,
          fullName: true,
          phoneMasked: true,
          emailMasked: true,
          isActive: true,
        },
      },
      country: true,
      city: true,
      services: { include: { service: true } },
    };
  if (resource === 'brokers')
    return {
      organization: {
        include: {
          contacts: {
            where: { isActive: true },
            select: { jobTitle: true, phoneMasked: true, emailMasked: true },
          },
          addresses: { where: { isPrimary: true, isActive: true }, take: 1 },
        },
      },
      primaryContact: {
        select: {
          id: true,
          fullName: true,
          phoneMasked: true,
          emailMasked: true,
          isActive: true,
        },
      },
      cities: { include: { city: true } },
      leaders: {
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          version: true,
          primaryPhoneMasked: true,
        },
      },
      country: true,
      city: true,
      services: { include: { service: true } },
    };
  if (resource === 'travel-services')
    return { _count: { select: { suppliers: true, brokers: true } } };
  if (resource === 'organization-contacts') return { organization: true };
  if (resource === 'leaders') return { city: { include: { country: true } } };
  if (resource === 'cip-services')
    return {
      airport: { include: { city: true } },
      supplier: { include: { organization: true } },
    };
  if (resource === 'visa-services')
    return {
      country: true,
      supplier: { include: { organization: true } },
    };
  if (resource === 'regions')
    return {
      country: true,
      parent: true,
      _count: { select: { cities: true } },
    };
  if (resource === 'cities')
    return {
      country: true,
      region: true,
      _count: { select: { airports: true, railTerminals: true } },
    };
  if (resource === 'airports')
    return {
      city: { include: { country: true, region: true } },
      _count: { select: { terminals: true } },
    };
  if (resource === 'terminals') return { airport: { include: { city: true } } };
  if (resource === 'rail-terminals') return { city: true };
  if (resource === 'banks')
    return { country: true, _count: { select: { branches: true } } };
  if (resource === 'bank-branches') return { bank: true, city: true };
  if (resource === 'hotels')
    return {
      currency: true,
      city: { include: { country: true, region: true } },
      chain: true,
      organization: true,
      mealService: true,
      defaultRoomType: true,
      facilities: { include: { facility: true } },
      mealServices: { include: { mealService: true } },
      roomTypes: { include: { roomType: true } },
    };
  if (resource === 'hotel-chains')
    return { country: true, _count: { select: { hotels: true } } };
  if (resource === 'room-types')
    return { _count: { select: { hotelLinks: true } } };
  if (resource === 'meal-services')
    return { _count: { select: { hotelLinks: true } } };
  if (resource === 'facilities')
    return { _count: { select: { hotels: true } } };
  if (resource === 'composite-hotels')
    return {
      city: { include: { country: true, region: true } },
      members: {
        orderBy: { priority: 'asc' },
        include: { hotel: { include: { city: true } } },
      },
    };
  return undefined;
}

function scalar(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  )
    return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(String).join(',');
  if (typeof value === 'object' && 'toString' in value) return String(value);
  return null;
}

export function toMasterDataRecord(
  resource: MasterDataResource,
  row: Row,
): MasterDataRecord {
  const from = row.fromCurrency as Record<string, unknown> | undefined;
  const to = row.toCurrency as Record<string, unknown> | undefined;
  const roles = row.roles as { roleCode: string }[] | undefined;
  const country = row.country as Record<string, unknown> | undefined;
  const region = row.region as Record<string, unknown> | undefined;
  const parent = row.parent as Record<string, unknown> | undefined;
  const city = row.city as Record<string, unknown> | undefined;
  const airport = row.airport as Record<string, unknown> | undefined;
  const bank = row.bank as Record<string, unknown> | undefined;
  const organization = row.organization as Record<string, unknown> | undefined;
  const insurer = row.insurer as Record<string, unknown> | undefined;
  const supplier = row.supplier as Record<string, unknown> | undefined;
  const currency = row.currency as Record<string, unknown> | undefined;
  const airline = row.airline as Record<string, unknown> | undefined;
  const destinationCity = row.destinationCity as
    Record<string, unknown> | undefined;
  const cabinClass = row.cabinClass as Record<string, unknown> | undefined;
  const services = row.services as
    { service: Record<string, unknown> }[] | undefined;
  const chain = row.chain as Record<string, unknown> | undefined;
  const mealService = row.mealService as Record<string, unknown> | undefined;
  const defaultRoomType = row.defaultRoomType as
    Record<string, unknown> | undefined;
  const facilityLinks = row.facilities as
    { facility: Record<string, unknown> }[] | undefined;
  const coverageLinks = row.coverages as
    { coverage: Record<string, unknown> }[] | undefined;
  const mealServiceLinks = row.mealServices as
    { mealService: Record<string, unknown> }[] | undefined;
  const roomTypeLinks = row.roomTypes as
    { roomType: Record<string, unknown> }[] | undefined;
  const compositeMembers = row.members as
    | {
        hotel: Record<string, unknown>;
        priority: number;
        isBackup: boolean;
      }[]
    | undefined;
  const count = row._count as Record<string, unknown> | undefined;
  const code =
    resource === 'exchange-rates'
      ? `${String(from?.code ?? '')}/${String(to?.code ?? '')}`
      : resource === 'airports'
        ? String(row.iataCode ?? '')
        : String(row.code ?? '');
  const name =
    resource === 'organizations'
      ? String(row.legalName ?? row.displayName ?? '')
      : resource === 'suppliers'
        ? String(row.name ?? organization?.displayName ?? row.code ?? '')
        : resource === 'organization-contacts'
          ? String(row.fullName ?? '')
          : resource === 'exchange-rates'
            ? `${code} · ${String(row.source ?? '')}`
            : String(row.name ?? '');
  const omitted = new Set([
    'id',
    'code',
    'name',
    'displayName',
    'isActive',
    'version',
    'createdAt',
    'updatedAt',
    'createdByUserId',
    'updatedByUserId',
    'deactivatedByUserId',
    'deactivatedAt',
    'fromCurrency',
    'toCurrency',
    'roles',
    'country',
    'region',
    'parent',
    'city',
    'airport',
    'bank',
    'organization',
    'primaryContact',
    'insurer',
    'supplier',
    'currency',
    'airline',
    'destinationCity',
    'cabinClass',
    'services',
    ...(resource === 'brokers' ? ['cities', 'leaders'] : []),
    'chain',
    'mealService',
    'defaultRoomType',
    'facilities',
    'coverages',
    'mealServices',
    'roomTypes',
    'members',
    '_count',
    ...protectedContactFields,
  ]);
  const attributes = Object.fromEntries(
    Object.entries(row)
      .filter(([key]) => !omitted.has(key))
      .map(([key, value]) => [key, scalar(value)]),
  );
  if (resource === 'exchange-rates') {
    attributes.fromCurrencyCode = String(from?.code ?? '');
    attributes.toCurrencyCode = String(to?.code ?? '');
  }
  if (resource === 'tour-types') {
    attributes.updatedByUserId =
      typeof row.updatedByUserId === 'string' ? row.updatedByUserId : null;
    // Product ownership is external; unavailable is not a measured zero.
    attributes.usageCount = null;
    attributes.usageStatus = 'UNAVAILABLE';
  }
  if (resource === 'transfer-types') {
    // Reservation usage has no published consumer contract yet; unknown is not zero.
    attributes.usageCount = null;
    attributes.usageStatus = 'UNAVAILABLE';
  }
  if (resource === 'organizations') attributes.displayName = name;
  if (roles)
    attributes.roleCodes = roles.map(({ roleCode }) => roleCode).join(',');
  if (resource === 'countries') {
    attributes.iso2Code = code;
    for (const [key, value] of Object.entries(count ?? {}))
      attributes[`${key}Count`] = Number(value);
    attributes.dependencyCount = count
      ? Object.values(count).reduce<number>(
          (sum, value) => sum + Number(value),
          0,
        )
      : null;
  }
  if (resource === 'regions') {
    attributes.cityCount = count ? Number(count.cities) : null;
    attributes.countryCode = String(country?.code ?? '');
    attributes.countryName = String(country?.name ?? '');
    attributes.parentRegionName = String(parent?.name ?? '');
  }
  if (resource === 'cities') {
    attributes.airportCount = count ? Number(count.airports) : null;
    attributes.railTerminalCount = count ? Number(count.railTerminals) : null;
    attributes.countryCode = String(country?.code ?? '');
    attributes.countryName = String(country?.name ?? '');
    attributes.regionName = String(region?.name ?? '');
    attributes.regionEnglishName = String(region?.englishName ?? '');
  }
  if (resource === 'airports') {
    attributes.terminalCount = count ? Number(count.terminals) : null;
    const airportCountry = city?.country as Record<string, unknown> | undefined;
    const airportRegion = city?.region as Record<string, unknown> | undefined;
    attributes.cityName = String(city?.name ?? '');
    attributes.countryId = String(city?.countryId ?? '');
    attributes.countryName = String(airportCountry?.name ?? '');
    attributes.regionId = city?.regionId ? String(city.regionId) : null;
    attributes.regionName = String(airportRegion?.name ?? '');
  }
  if (resource === 'terminals') {
    attributes.airportName = String(airport?.name ?? '');
    attributes.airportIataCode = String(airport?.iataCode ?? '');
    attributes.airportIcaoCode = String(airport?.icaoCode ?? '');
    attributes.cityId = String(airport?.cityId ?? '');
    attributes.cityName = String(
      (airport?.city as Record<string, unknown> | undefined)?.name ?? '',
    );
    attributes.ianaTimezone = String(airport?.ianaTimezone ?? '');
    attributes.updatedByUserId = String(row.updatedByUserId ?? '');
  }
  if (resource === 'rail-terminals') {
    attributes.cityName = String(city?.name ?? '');
  }
  if (resource === 'banks') {
    attributes.countryName = String(country?.name ?? '');
    attributes.branchCount = Number(count?.branches ?? 0);
  }
  if (resource === 'bank-branches') {
    attributes.bankName = String(bank?.name ?? '');
    attributes.cityName = String(city?.name ?? '');
  }
  if (resource === 'suppliers' || resource === 'brokers') {
    attributes.organizationName = String(organization?.displayName ?? '');
    attributes.organizationPersonType = organization?.personType
      ? String(organization.personType)
      : null;
    const primaryContact = row.primaryContact as
      Record<string, unknown> | null | undefined;
    attributes.primaryContactName = primaryContact?.isActive
      ? String(primaryContact.fullName ?? '')
      : null;
    attributes.primaryPhoneMasked =
      resource === 'suppliers' || row.primaryPhoneMasked
        ? (row.primaryPhoneMasked as string | null)
        : primaryContact?.isActive
          ? (primaryContact.phoneMasked as string | null)
          : null;
    attributes.primaryEmailMasked = primaryContact?.isActive
      ? (primaryContact.emailMasked as string | null)
      : null;
    attributes.organizationCode = String(organization?.code ?? '');
    attributes.countryName = String(country?.name ?? '');
    attributes.cityName = String(city?.name ?? '');
    attributes.serviceCodes =
      services?.map(({ service }) => String(service.code ?? '')).join(',') ??
      '';
    attributes.serviceNames =
      services?.map(({ service }) => String(service.name ?? '')).join(',') ??
      '';
  }
  if (resource === 'brokers') {
    const links = (row.cities ?? []) as {
      cityId: string;
      city?: { name: string };
    }[];
    attributes.cityIds =
      links.map((v) => v.cityId).join(',') || String(row.cityId ?? '');
    attributes.cityNames =
      links.map((v) => v.city?.name ?? '').join('، ') ||
      String(city?.name ?? '');
    attributes.leadersJson = JSON.stringify(
      ((row.leaders ?? []) as Record<string, unknown>[]).map((leader) => ({
        id: String(leader.id),
        name: String(leader.name),
        version: Number(leader.version),
        primaryPhoneMasked: leader.primaryPhoneMasked ?? null,
      })),
    );
  }
  if (resource === 'suppliers' || resource === 'brokers') {
    const contacts = (organization?.contacts ?? []) as Record<
      string,
      unknown
    >[];
    const addresses = (organization?.addresses ?? []) as Record<
      string,
      unknown
    >[];
    attributes.dossierMobileMasked = String(
      contacts.find(
        (c) =>
          c.isActive !== false && hasPartnerPhoneRole(c.jobTitle, 'mobile'),
      )?.phoneMasked ?? '',
    );
    attributes.dossierEmailMasked = String(
      contacts.find(
        (c) => c.isActive !== false && c.jobTitle === 'PARTNER_EMAIL',
      )?.emailMasked ?? '',
    );
    attributes.dossierAddress = String(
      addresses[0]?.addressLine ?? row.address ?? '',
    );
    if (resource === 'suppliers')
      attributes.address = attributes.dossierAddress;
    const office = contacts.find(
      (c) => c.isActive !== false && hasPartnerPhoneRole(c.jobTitle, 'office'),
    );
    if (office?.phoneMasked)
      attributes.primaryPhoneMasked = String(office.phoneMasked);
  }
  if (resource === 'travel-services') {
    attributes.supplierCount = Number(count?.suppliers ?? 0);
    attributes.brokerCount = Number(count?.brokers ?? 0);
  }
  if (resource === 'organization-contacts') {
    attributes.organizationName = String(organization?.displayName ?? '');
    attributes.organizationCode = String(organization?.code ?? '');
  }
  if (resource === 'leaders') {
    const leaderCountry = city?.country as Record<string, unknown> | undefined;
    attributes.cityName = String(city?.name ?? '');
    attributes.countryId = String(city?.countryId ?? '');
    attributes.countryName = String(leaderCountry?.name ?? '');
  }
  if (resource === 'cip-services') {
    const providerOrganization = supplier?.organization as
      Record<string, unknown> | undefined;
    attributes.airportName = String(airport?.name ?? '');
    attributes.airportIataCode = String(airport?.iataCode ?? '');
    attributes.supplierName = String(
      providerOrganization?.displayName ?? supplier?.code ?? '',
    );
    attributes.supplierCode = String(supplier?.code ?? '');
  }
  if (resource === 'visa-services') {
    const providerOrganization = supplier?.organization as
      Record<string, unknown> | undefined;
    attributes.countryName = String(country?.name ?? '');
    attributes.supplierName = String(
      providerOrganization?.displayName ?? supplier?.code ?? '',
    );
    attributes.supplierCode = String(supplier?.code ?? '');
    attributes.requiredDocumentNames = JSON.stringify(
      Array.isArray(row.requiredDocumentNames)
        ? row.requiredDocumentNames.map(String)
        : [],
    );
  }
  if (resource === 'insurers') {
    attributes.organizationName = String(organization?.displayName ?? '');
    attributes.organizationCode = String(organization?.code ?? '');
    attributes.countryName = String(country?.name ?? '');
    attributes.planCount = Number(count?.plans ?? 0);
  }
  if (resource === 'insurance-plans') {
    attributes.insurerName = String(insurer?.name ?? '');
    attributes.insurerCode = String(insurer?.code ?? '');
    attributes.coverageIds =
      coverageLinks
        ?.map(({ coverage }) => String(coverage.id ?? ''))
        .join(',') ?? '';
    attributes.coverageCodes =
      coverageLinks
        ?.map(({ coverage }) => String(coverage.code ?? ''))
        .join(',') ?? '';
    attributes.coverageNames =
      coverageLinks
        ?.map(({ coverage }) => String(coverage.name ?? ''))
        .join('، ') ?? '';
    attributes.coverageCount = coverageLinks?.length ?? 0;
  }
  if (resource === 'insurance-coverages') {
    attributes.currencyCode = String(currency?.code ?? '');
    attributes.currencyName = String(currency?.name ?? '');
    attributes.planCount = Number(count?.plans ?? 0);
  }
  if (
    resource === 'airlines' ||
    resource === 'rail-companies' ||
    resource === 'bus-companies'
  ) {
    attributes.organizationName = String(organization?.displayName ?? '');
    attributes.countryName = String(country?.name ?? '');
  }
  if (resource === 'bus-companies') {
    const supplierOrganization = supplier?.organization as
      Record<string, unknown> | undefined;
    attributes.supplierName = String(
      supplierOrganization?.displayName ?? supplier?.code ?? '',
    );
    attributes.connectionType = supplier ? 'Provider' : 'Organization';
    attributes.connectionName = String(
      supplierOrganization?.displayName ??
        supplier?.code ??
        organization?.displayName ??
        '',
    );
  }
  if (isMasterTransportFormResource(resource)) {
    attributes.transportStatus = row.isUnderReview
      ? 'UNDER_REVIEW'
      : row.isActive
        ? 'ACTIVE'
        : 'INACTIVE';
    attributes.integrationConnectionReference = null;
    attributes.integrationConnectionStatus = 'UNAVAILABLE';
    attributes.logoReferenceStatus = 'UNAVAILABLE';
    attributes.vehicleTypeCount = null;
    attributes.vehicleTypeCountStatus = 'UNAVAILABLE';
    attributes.capacityStatus = 'OWNED_BY_FLEET_OR_SERVICE';
  }
  if (resource === 'bus-types' || resource === 'train-types') {
    attributes.facilityIds =
      facilityLinks
        ?.map(({ facility }) => String(facility.id ?? ''))
        .join(',') ?? '';
    attributes.facilityNames =
      facilityLinks
        ?.map(({ facility }) => String(facility.name ?? ''))
        .join(',') ?? '';
  }
  if (resource === 'baggage-rules') {
    attributes.airlineName = String(airline?.name ?? '');
    attributes.airlineCode = String(airline?.code ?? '');
    attributes.cabinClassName = String(cabinClass?.name ?? '');
    attributes.bookingCode = String(cabinClass?.bookingCode ?? '');
  }
  if (resource === 'manifest-templates') {
    attributes.airlineName = String(airline?.name ?? '');
    attributes.airlineCode = String(airline?.code ?? '');
    attributes.destinationCityName = String(destinationCity?.name ?? '');
    attributes.destinationCountryName = String(
      (destinationCity?.country as Record<string, unknown> | undefined)?.name ??
        '',
    );
  }
  if (resource === 'hotels') {
    const hotelCountry = city?.country as Record<string, unknown> | undefined;
    const hotelRegion = city?.region as Record<string, unknown> | undefined;
    const relatedMeals = mealServiceLinks?.length
      ? mealServiceLinks.map(({ mealService: value }) => value)
      : mealService
        ? [mealService]
        : [];
    const relatedRooms =
      roomTypeLinks?.map(({ roomType }) => roomType) ??
      (defaultRoomType ? [defaultRoomType] : []);
    attributes.cityName = String(city?.name ?? '');
    attributes.countryId = String(city?.countryId ?? '');
    attributes.countryName = String(hotelCountry?.name ?? '');
    attributes.regionName = String(hotelRegion?.name ?? '');
    attributes.chainName = String(chain?.name ?? '');
    attributes.currencyCode = String(currency?.code ?? '');
    attributes.currencyName = String(currency?.name ?? '');
    attributes.organizationName = String(organization?.displayName ?? '');
    attributes.facilityIds =
      facilityLinks
        ?.map(({ facility }) => String(facility.id ?? ''))
        .join(',') ?? '';
    attributes.facilityCodes =
      facilityLinks
        ?.map(({ facility }) => String(facility.code ?? ''))
        .join(',') ?? '';
    attributes.facilityNames =
      facilityLinks
        ?.map(({ facility }) => String(facility.name ?? ''))
        .join(',') ?? '';
    attributes.mealServiceIds = relatedMeals
      .map((value) => String(value.id ?? ''))
      .join(',');
    attributes.mealServiceCodes = relatedMeals
      .map((value) => String(value.code ?? ''))
      .join(',');
    attributes.mealServiceNames = relatedMeals
      .map((value) => String(value.name ?? ''))
      .join(',');
    attributes.roomTypeIds = relatedRooms
      .map((value) => String(value.id ?? ''))
      .join(',');
    attributes.roomTypeCodes = relatedRooms
      .map((value) => String(value.code ?? ''))
      .join(',');
    attributes.roomTypeNames = relatedRooms
      .map((value) => String(value.name ?? ''))
      .join(',');
  }
  if (resource === 'hotel-chains') {
    attributes.countryName = String(country?.name ?? '');
    attributes.hotelCount = Number(count?.hotels ?? 0);
  }
  if (resource === 'room-types' || resource === 'meal-services')
    attributes.hotelCount = Number(count?.hotelLinks ?? 0);
  if (resource === 'meal-services')
    attributes.includedMealsJson = JSON.stringify(row.includedMeals ?? []);
  if (resource === 'facilities')
    attributes.hotelCount = Number(count?.hotels ?? 0);
  if (resource === 'composite-hotels') {
    const compositeCountry = city?.country as
      Record<string, unknown> | undefined;
    attributes.cityName = String(city?.name ?? '');
    attributes.countryId = String(city?.countryId ?? '');
    attributes.countryName = String(compositeCountry?.name ?? '');
    attributes.memberHotelIds =
      compositeMembers?.map(({ hotel }) => String(hotel.id ?? '')).join(',') ??
      '';
    attributes.memberHotels = JSON.stringify(
      compositeMembers?.map(({ hotel, priority }) => {
        const memberCity = hotel.city as Record<string, unknown> | undefined;
        return {
          hotelId: String(hotel.id ?? ''),
          hotelName: String(hotel.name ?? ''),
          cityId: String(hotel.cityId ?? memberCity?.id ?? ''),
          cityName: String(memberCity?.name ?? ''),
          priority,
        };
      }) ?? [],
    );
    attributes.memberHotelNames =
      compositeMembers
        ?.map(({ hotel }) => String(hotel.name ?? ''))
        .join(',') ?? '';
    attributes.memberHotelCodes =
      compositeMembers
        ?.map(({ hotel }) => String(hotel.code ?? ''))
        .join(',') ?? '';
    attributes.memberCityNames =
      compositeMembers
        ?.map(({ hotel }) => {
          const memberCity = hotel.city as Record<string, unknown> | undefined;
          return String(memberCity?.name ?? '');
        })
        .join(',') ?? '';
    attributes.memberPriorities =
      compositeMembers?.map(({ priority }) => priority).join(',') ?? '';
    attributes.backupMemberIds =
      compositeMembers
        ?.filter(({ isBackup }) => isBackup)
        .map(({ hotel }) => String(hotel.id ?? ''))
        .join(',') ?? '';
    attributes.memberCount = compositeMembers?.length ?? 0;
  }
  return {
    id: row.id,
    resource,
    code,
    name,
    status: row.isActive ? 'active' : 'inactive',
    attributes,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function countMultilingualLeaders(
  leaders: readonly { languages: readonly string[] }[],
) {
  return leaders.filter(
    ({ languages }) =>
      new Set(
        languages
          .map((language) => language.trim().toLowerCase())
          .filter(Boolean),
      ).size >= 2,
  ).length;
}

@Injectable()
export class MasterDataRepository {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {}

  publishedHotelProfiles(ids: string[]) {
    return this.database.client.masterHotel.findMany({
      where: { id: { in: [...new Set(ids)] }, isActive: true },
      select: {
        id: true,
        name: true,
        englishName: true,
        identificationCode: true,
        description: true,
        address: true,
        starRating: true,
        hotelRules: true,
        sourceRefundRules: true,
        sourceMainImage: true,
        sourceGalleryImages: true,
        serviceLevel: true,
        latitude: true,
        longitude: true,
        city: {
          select: {
            name: true,
            country: { select: { code: true, name: true } },
          },
        },
        facilities: { select: { facility: { select: { name: true } } } },
      },
    });
  }

  async list(
    resource: MasterDataResource,
    query: DirectoryListQuery,
    selectionOnly = false,
  ) {
    const model = delegate(this.database.client, resource);
    const nameField = nameFields[resource];
    const where: Record<string, unknown> = {};
    if (query.status !== 'all') where.isActive = query.status === 'active';
    if (query.createdFrom || query.createdTo) {
      const createdAt: Record<string, Date> = {};
      if (query.createdFrom)
        createdAt.gte = new Date(`${query.createdFrom}T00:00:00.000Z`);
      if (query.createdTo) {
        const exclusiveEnd = new Date(`${query.createdTo}T00:00:00.000Z`);
        exclusiveEnd.setUTCDate(exclusiveEnd.getUTCDate() + 1);
        createdAt.lt = exclusiveEnd;
      }
      where.createdAt = createdAt;
    }
    const airportCityWhere: Record<string, unknown> = {};
    if (query.countryId) {
      if (resource === 'regions' || resource === 'cities')
        where.countryId = query.countryId;
      if (resource === 'airports') airportCityWhere.countryId = query.countryId;
      if (resource === 'suppliers' || resource === 'brokers')
        where.countryId = query.countryId;
      if (
        resource === 'airlines' ||
        resource === 'rail-companies' ||
        resource === 'bus-companies'
      )
        where.countryId = query.countryId;
      if (resource === 'hotel-chains') where.countryId = query.countryId;
      if (resource === 'insurers') where.countryId = query.countryId;
      if (resource === 'visa-services') where.countryId = query.countryId;
      if (resource === 'leaders')
        where.city = { is: { countryId: query.countryId } };
      if (resource === 'hotels' || resource === 'composite-hotels')
        where.city = { is: { countryId: query.countryId } };
    }
    if (query.regionId) {
      if (resource === 'cities') where.regionId = query.regionId;
      if (resource === 'airports') airportCityWhere.regionId = query.regionId;
    }
    if (resource === 'airports') {
      if (query.cityId) where.cityId = query.cityId;
      if (Object.keys(airportCityWhere).length)
        where.city = { is: airportCityWhere };
    }
    if (resource === 'leaders' && query.cityId) where.cityId = query.cityId;
    if (resource === 'cip-services') {
      if (query.airportId) where.airportId = query.airportId;
      if (query.supplierId) where.supplierId = query.supplierId;
      if (query.passengerScope) where.passengerScope = query.passengerScope;
    }
    if (resource === 'visa-services' && query.supplierId)
      where.supplierId = query.supplierId;
    if (resource === 'tour-types' && query.tourScope)
      where.scope = query.tourScope;
    if (resource === 'transfer-types' && query.transferServiceMode)
      where.serviceMode = query.transferServiceMode;
    if (resource === 'bus-types' && query.busServiceClass)
      where.serviceClass = query.busServiceClass;
    if (resource === 'terminals') {
      if (query.airportId) where.airportId = query.airportId;
      if (query.terminalType) where.terminalType = query.terminalType;
    }
    if (resource === 'bank-branches') {
      if (query.bankId) where.bankId = query.bankId;
      if (query.cityId) where.cityId = query.cityId;
    }
    if (resource === 'payment-methods') {
      if (query.paymentChannel) where.channel = query.paymentChannel;
      if (query.paymentDirection) where.direction = query.paymentDirection;
    }
    if (resource === 'hotels') {
      if (query.cityId) where.cityId = query.cityId;
      if (query.chainId) where.chainId = query.chainId;
      if (query.starRating) where.starRating = query.starRating;
      if (query.saleableOnly) where.isSaleableReference = true;
    }
    if (resource === 'composite-hotels') {
      if (query.cityId) where.cityId = query.cityId;
      if (query.saleableOnly) where.isSaleableReference = true;
    }
    if (resource === 'meal-services' && query.mealServiceCategory)
      where.category = query.mealServiceCategory;
    if (resource === 'meal-services' && query.mealServiceStatus) {
      where.isActive = query.mealServiceStatus === 'active';
      where.isUnderReview = query.mealServiceStatus === 'under_review';
    }
    if (resource === 'room-types' && query.referenceCapacity)
      where.referenceCapacity = query.referenceCapacity;
    if (resource === 'facilities' && query.facilityCategory)
      where.category = query.facilityCategory;
    if (resource === 'insurance-plans') {
      if (query.insurerId) where.insurerId = query.insurerId;
      if (query.destinationRegion)
        where.destinationRegion = {
          contains: query.destinationRegion,
          mode: 'insensitive',
        };
    }
    if (resource === 'insurance-coverages' && query.currencyId)
      where.currencyId = query.currencyId;
    if (resource === 'suppliers' || resource === 'brokers') {
      if (query.cityId) {
        if (resource === 'brokers')
          where.AND = [
            ...(Array.isArray(where.AND) ? where.AND : []),
            {
              OR: [
                { cityId: query.cityId },
                { cities: { some: { cityId: query.cityId } } },
              ],
            },
          ];
        else where.cityId = query.cityId;
      }
      if (query.organizationId) where.organizationId = query.organizationId;
      if (query.serviceId)
        where.services = { some: { serviceId: query.serviceId } };
      if (query.collaborationStatus)
        where.collaborationStatus = query.collaborationStatus;
    }
    if (resource === 'suppliers' && query.providerConnected !== undefined)
      where.externalProviderReference = query.providerConnected
        ? { not: null }
        : null;
    if (
      resource === 'organizations' &&
      query.organizationRole === 'AGENCY' &&
      query.agencyGrade &&
      !selectionOnly
    ) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        query.agencyGrade === 'NORMAL'
          ? {
              OR: [
                { cooperation: { is: null } },
                { cooperation: { is: { grade: 'NORMAL' } } },
              ],
            }
          : { cooperation: { is: { grade: query.agencyGrade } } },
      ];
    }
    if (resource === 'organization-contacts') {
      if (query.organizationId) where.organizationId = query.organizationId;
      if (query.hasWhatsapp !== undefined)
        where.hasWhatsapp = query.hasWhatsapp;
      if (query.contactCompleteness === 'complete')
        where.AND = [
          { phoneMasked: { not: null } },
          { emailMasked: { not: null } },
        ];
      if (query.contactCompleteness === 'incomplete')
        where.AND = [{ OR: [{ phoneMasked: null }, { emailMasked: null }] }];
    }
    if (resource === 'organizations') {
      if (query.organizationRoles)
        where.roles = {
          some: { roleCode: { in: [...query.organizationRoles] } },
        };
      else if (query.organizationRole)
        where.roles = { some: { roleCode: query.organizationRole } };
    }
    if (isMasterTransportFormResource(resource) && query.transportStatus) {
      where.isUnderReview = query.transportStatus === 'UNDER_REVIEW';
      where.isActive = query.transportStatus === 'ACTIVE';
    }
    if (query.search) {
      const selectionFields = [
        ...new Set([
          nameField,
          codeFields[resource],
          ...searchFields[resource].filter((field) =>
            [
              'name',
              'englishName',
              'iataCode',
              'icaoCode',
              'accountingCode',
            ].includes(field),
          ),
          ...(resource === 'organizations' ? ['displayName'] : []),
        ]),
      ];
      const direct = (
        selectionOnly ? selectionFields : searchFields[resource]
      ).map((field) => ({
        [field]: { contains: query.search, mode: 'insensitive' },
      }));
      if (resource === 'suppliers' || resource === 'brokers')
        direct.push({
          organization: {
            is: {
              OR: [
                {
                  displayName: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
                {
                  legalName: {
                    contains: query.search,
                    mode: 'insensitive',
                  },
                },
              ],
            },
          },
        } as never);
      if (resource === 'organization-contacts')
        direct.push({
          organization: {
            is: {
              displayName: { contains: query.search, mode: 'insensitive' },
            },
          },
        } as never);
      where.OR = direct;
    }
    const columnConditions = columnFilterWhere(resource, query);
    if (columnConditions.length)
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        ...columnConditions,
      ];
    const sortField =
      query.sortBy === 'name'
        ? nameField
        : query.sortBy === 'code'
          ? resource === 'organizations' && query.organizationRole === 'AGENCY'
            ? 'agencyCode'
            : ['organizations', 'suppliers', 'brokers'].includes(resource)
              ? 'accountingCode'
              : codeFields[resource]
          : query.sortBy;
    // Every reference resource except rate history has a persisted displayOrder.
    // Apply it before pagination; sorting only the loaded page loses placement.
    const orderBy =
      (query.sortBy === 'displayOrder' || query.sortBy === 'name') &&
      resource !== 'exchange-rates'
        ? [
            {
              displayOrder:
                query.sortBy === 'name' ? 'asc' : query.sortDirection,
            },
            { createdAt: 'asc' },
            { id: 'asc' },
          ]
        : {
            [query.sortBy === 'displayOrder' ? 'updatedAt' : sortField]:
              query.sortDirection,
          };
    const args: Record<string, unknown> = {
      where,
      orderBy,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    };
    const include = relations(resource);
    if (include) args.include = include;
    const [rows, total] = await Promise.all([
      model.findMany(args),
      model.count({ where }),
    ]);
    return { rows, total };
  }

  async find(resource: MasterDataResource, id: string) {
    const args: Record<string, unknown> = { where: { id } };
    const include = relations(resource);
    if (include) args.include = include;
    return delegate(this.database.client, resource).findUnique(args);
  }

  withProfilePublication<T>(
    { resource, id, version }: MasterDataRecord,
    publish: () => Promise<T>,
  ) {
    const table =
      resource === 'hotels'
        ? 'master_hotels'
        : resource === 'cities'
          ? 'master_cities'
          : resource === 'visa-services'
            ? 'master_visa_services'
            : 'master_countries';
    return this.database.client.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<{ version: number }[]>(
          Prisma.sql`SELECT "version" FROM ${Prisma.raw(table)}
          WHERE "id" = ${id}::uuid FOR SHARE`,
        );
        if (!rows.length)
          throw new NotFoundException('رکورد اطلاعات پایه یافت نشد.');
        if (rows[0]?.version !== version)
          throw new ConflictException('رکورد هم‌زمان تغییر کرده است.');
        return publish();
      },
      { timeout: 56_000 },
    );
  }

  async codeExists(resource: MasterDataResource, code: string) {
    if (resource === 'exchange-rates') return false;
    return Boolean(
      await delegate(this.database.client, resource).findFirst({
        where: { [codeFields[resource]]: code },
      }),
    );
  }

  async fieldExists(
    resource: MasterDataResource,
    field: string,
    value: string,
    excludeId?: string,
  ) {
    return Boolean(
      await delegate(this.database.client, resource).findFirst({
        where: {
          [field]: value,
          ...(excludeId ? { NOT: { id: excludeId } } : {}),
        },
      }),
    );
  }

  async bankBranchCodeExists(bankId: string, code: string, excludeId?: string) {
    return Boolean(
      await this.database.client.masterBankBranch.findFirst({
        where: {
          bankId,
          code,
          ...(excludeId ? { NOT: { id: excludeId } } : {}),
        },
      }),
    );
  }

  async create(
    resource: MasterDataResource,
    data: Record<string, unknown>,
    actorUserId: string,
    actorBranchId: string,
    existingTransaction?: Prisma.TransactionClient,
  ) {
    const work = async (transaction: Prisma.TransactionClient) => {
      const createData = { ...data };
      if (resource === 'organizations') delete createData.agencyCode;
      if (resource === 'hotels') {
        await lockHotelIdentificationCodes(transaction);
        if (
          typeof createData.identificationCode === 'string' &&
          createData.identificationCode
        ) {
          await assertHotelIdentificationCodeAvailable(
            transaction,
            createData.identificationCode,
          );
        } else {
          createData.identificationCode = await allocateHotelIdentificationCode(
            transaction,
            String(createData.cityId),
          );
        }
      }
      const dossier = createData.partnerDossier as
        Record<string, unknown> | undefined;
      delete createData.partnerDossier;
      if (resource === 'suppliers' || resource === 'brokers') {
        if (dossier?.import === true) {
          // Serialize retries of the same import identity without overwriting existing data.
          const identity = `${resource}:${String(createData.name).normalize('NFKC').trim().toLowerCase()}:${createData.countryId}:${createData.cityId}`;
          await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${identity}, 0))::text`;
          const existing = await delegate(transaction, resource).findFirst({
            where: {
              name: { equals: String(createData.name), mode: 'insensitive' },
              countryId: createData.countryId,
              cityId: createData.cityId,
            },
            include: relations(resource),
          });
          if (existing) return { ...existing, dossierImportSkipped: true };
        }
        createData.organizationId = await persistPartnerDossier(
          transaction,
          resource,
          createData,
          dossier ?? {},
          actorUserId,
          actorBranchId,
        );
      }
      const brokerChanges = createData.brokerLeaderChanges;
      delete createData.brokerLeaderChanges;
      if (
        resource === 'manifest-templates' &&
        createData.versionNumber === undefined
      ) {
        const latest = await transaction.masterManifestTemplate.aggregate({
          where: { airlineId: String(createData.airlineId) },
          _max: { versionNumber: true },
        });
        createData.versionNumber = (latest._max.versionNumber ?? 0) + 1;
      }
      let row = await delegate(transaction, resource).create({
        data: {
          ...createData,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
        ...(relations(resource) ? { include: relations(resource) } : {}),
      });
      if (
        resource === 'organizations' &&
        Array.isArray(row.roles) &&
        row.roles.some((role) => role.roleCode === 'AGENCY') &&
        row.isActive
      ) {
        const linked = await syncAgency(
          transaction,
          row.id,
          actorUserId,
          actorBranchId,
        );
        if (linked) row.agencyCode = linked.code;
      }
      if (resource === 'brokers' && brokerChanges) {
        await applyBrokerLeaders(
          transaction,
          row.id,
          brokerChanges,
          actorUserId,
          actorBranchId,
        );
        row = (await delegate(transaction, resource).findUnique({
          where: { id: row.id },
          include: relations(resource),
        }))!;
      }
      await transaction.masterDataAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'master_data.create',
          resource,
          entityId: row.id,
          outcome: AuditOutcome.SUCCESS,
          afterSnapshot: auditSnapshot(resource, row),
        },
      });
      return row;
    };
    return existingTransaction
      ? work(existingTransaction)
      : this.database.client.$transaction(work);
  }

  async update(
    resource: MasterDataResource,
    id: string,
    data: Record<string, unknown>,
    expectedVersion: number,
    actorUserId: string,
    actorBranchId: string,
    existingTransaction?: Prisma.TransactionClient,
  ) {
    const work = async (transaction: Prisma.TransactionClient) => {
      const model = delegate(transaction, resource);
      const writeData = { ...data };
      if (resource === 'organizations') delete writeData.agencyCode;
      const dossier = writeData.partnerDossier as
        Record<string, unknown> | undefined;
      delete writeData.partnerDossier;
      const brokerChanges = writeData.brokerLeaderChanges;
      delete writeData.brokerLeaderChanges;
      const editedHotelCode =
        resource === 'hotels' &&
        typeof writeData.identificationCode === 'string'
          ? writeData.identificationCode
          : undefined;
      if (editedHotelCode) await lockHotelIdentificationCodes(transaction);
      const before = await model.findUnique({
        where: { id },
        ...(resource === 'train-types' || resource === 'brokers'
          ? { include: relations(resource) }
          : {}),
      });
      if (!before || before.version !== expectedVersion) return null;
      if (editedHotelCode && editedHotelCode !== before.identificationCode)
        await assertHotelIdentificationCodeAvailable(
          transaction,
          editedHotelCode,
          id,
        );
      const claimed = await model.updateMany({
        where: { id, version: expectedVersion },
        data: { updatedByUserId: actorUserId, version: { increment: 1 } },
      });
      if (claimed.count !== 1) return null;

      if (
        (resource === 'suppliers' || resource === 'brokers') &&
        (dossier ||
          !before.organizationId ||
          Object.hasOwn(writeData, 'primaryPhoneEncrypted') ||
          Object.hasOwn(writeData, 'address'))
      ) {
        writeData.organizationId = await persistPartnerDossier(
          transaction,
          resource,
          { ...before, ...writeData },
          dossier ?? {},
          actorUserId,
          actorBranchId,
          Object.hasOwn(writeData, 'primaryPhoneEncrypted'),
          Object.hasOwn(writeData, 'address'),
        );
      }

      let row = await model.update({
        where: { id },
        data: {
          ...writeData,
        },
        ...(relations(resource) ? { include: relations(resource) } : {}),
      });
      if (
        resource === 'organizations' &&
        Array.isArray(row.roles) &&
        row.roles.some((role) => role.roleCode === 'AGENCY') &&
        row.isActive
      ) {
        const linked = await syncAgency(
          transaction,
          row.id,
          actorUserId,
          actorBranchId,
        );
        if (linked) row.agencyCode = linked.code;
      }
      if (resource === 'brokers' && brokerChanges) {
        await applyBrokerLeaders(
          transaction,
          id,
          brokerChanges,
          actorUserId,
          actorBranchId,
        );
        row = (await model.findUnique({
          where: { id },
          include: relations(resource),
        }))!;
      }
      await transaction.masterDataAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'master_data.update',
          resource,
          entityId: id,
          outcome: AuditOutcome.SUCCESS,
          beforeSnapshot: auditSnapshot(resource, before),
          afterSnapshot: auditSnapshot(resource, row),
        },
      });
      return row;
    };
    return existingTransaction
      ? work(existingTransaction)
      : this.database.client.$transaction(work);
  }

  async remove(
    resource: MasterDataResource,
    id: string,
    expectedVersion: number,
    actorUserId: string,
    actorBranchId: string,
    beforeCommit?: (record: MasterDataRecord) => Promise<void>,
  ) {
    return this.database.client.$transaction(
      async (transaction) => {
        const model = delegate(transaction, resource);
        const include = beforeCommit ? relations(resource) : undefined;
        const before = await model.findUnique({
          where: { id },
          ...(include ? { include } : {}),
        });
        if (!before)
          throw new NotFoundException('رکورد اطلاعات پایه یافت نشد.');
        assertMasterDataDeletionAllowed(resource, before);
        const conflict = () =>
          new ConflictException({
            code: 'CONCURRENT_MODIFICATION',
            message:
              'رکورد هم‌زمان تغییر کرده است؛ فهرست را تازه‌سازی و دوباره بررسی کنید.',
          });
        if (before.version !== expectedVersion) throw conflict();
        const claimed = await model.updateMany({
          where: {
            id,
            version: expectedVersion,
            ...(resource === 'exchange-rates' ? { status: 'DRAFT' } : {}),
          },
          data: { updatedByUserId: actorUserId, version: { increment: 1 } },
        });
        if (claimed.count !== 1) throw conflict();
        await removeOwnedMasterDataLinks(transaction, resource, id);
        const deleted = await model.deleteMany({
          where: { id, version: expectedVersion + 1 },
        });
        if (deleted.count !== 1) throw conflict();
        await transaction.masterDataAuditEvent.create({
          data: {
            actorUserId,
            actorBranchId,
            action: 'master_data.delete',
            resource,
            entityId: id,
            outcome: AuditOutcome.SUCCESS,
            beforeSnapshot: {
              id,
              version: before.version,
              ...(resource === 'organization-contacts' &&
              typeof before.organizationId === 'string'
                ? { organizationId: before.organizationId }
                : {}),
            },
          },
        });
        if (beforeCommit)
          await beforeCommit(toMasterDataRecord(resource, before));
      },
      beforeCommit ? { timeout: 24_000 } : undefined,
    );
  }

  async setStatus(
    resource: MasterDataResource,
    id: string,
    isActive: boolean,
    expectedVersion: number,
    actorUserId: string,
    actorBranchId: string,
  ) {
    const now = new Date();
    return this.update(
      resource,
      id,
      {
        isActive,
        ...(isMasterTransportFormResource(resource)
          ? { isUnderReview: false }
          : {}),
        deactivatedAt: isActive ? null : now,
        deactivatedByUserId: isActive ? null : actorUserId,
        ...(resource === 'terminals' ? { isUnderMaintenance: false } : {}),
        ...(resource === 'meal-services' ? { isUnderReview: false } : {}),
      },
      expectedVersion,
      actorUserId,
      actorBranchId,
    );
  }

  async createExport(data: {
    resource: MasterDataResource;
    format: 'XLSX' | 'PDF';
    filterSnapshot: Record<string, unknown>;
    columns: string[];
    permissionSnapshot: string[];
    actorUserId: string;
    actorBranchId: string;
    locale: string;
    timezone: string;
    status?: 'COMPLETED';
  }) {
    return this.database.client.$transaction(async (transaction) => {
      const { status, ...payload } = data;
      const request = await transaction.masterDataExportRequest.create({
        data: {
          ...payload,
          filterSnapshot: json(data.filterSnapshot),
          ...(status ? { status } : {}),
        },
      });
      await transaction.masterDataAuditEvent.create({
        data: {
          actorUserId: data.actorUserId,
          actorBranchId: data.actorBranchId,
          action:
            request.status === 'COMPLETED'
              ? 'master_data.export.downloaded'
              : 'master_data.export.requested',
          resource: data.resource,
          entityId: request.id,
          outcome: AuditOutcome.SUCCESS,
          afterSnapshot: json({
            format: data.format,
            filters: data.filterSnapshot,
            columns: data.columns,
            status: request.status,
          }),
        },
      });
      return request;
    });
  }

  findExport(id: string, actorUserId: string) {
    return this.database.client.masterDataExportRequest.findFirst({
      where: { id, actorUserId },
    });
  }

  async leadersForBroker(brokerId: string) {
    return this.database.client.masterLeader.findMany({
      where: { brokerId, isActive: true },
      orderBy: { name: 'asc' },
      take: 100,
      select: { id: true, name: true, primaryPhoneMasked: true },
    });
  }

  async recordLeaderContactRead(input: {
    leaderId: string;
    actorUserId: string;
    actorBranchId: string;
  }) {
    await this.database.client.masterDataAuditEvent.create({
      data: {
        actorUserId: input.actorUserId,
        actorBranchId: input.actorBranchId,
        action: 'master_data.leader.phone_for_voucher',
        resource: 'leaders',
        entityId: input.leaderId,
        outcome: AuditOutcome.SUCCESS,
        afterSnapshot: { disclosure: 'LEADER_PHONE_FOR_VOUCHER' },
      },
    });
  }

  async recordSensitiveContactRead(input: {
    contactId: string;
    actorUserId: string;
    actorBranchId: string;
  }) {
    await this.database.client.masterDataAuditEvent.create({
      data: {
        actorUserId: input.actorUserId,
        actorBranchId: input.actorBranchId,
        action: 'master_data.organization_contact.unmask',
        resource: 'organization-contacts',
        entityId: input.contactId,
        outcome: AuditOutcome.SUCCESS,
        afterSnapshot: { disclosure: 'SENSITIVE_CONTACT_UNMASKED' },
      },
    });
  }

  async salesOrganizationContacts(organizationId: string) {
    return this.database.client.masterOrganizationContact.findMany({
      where: { organizationId, isActive: true },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take: 10,
      select: {
        id: true,
        phoneEncrypted: true,
        phoneEncryptionIv: true,
        phoneEncryptionAuthTag: true,
        phoneEncryptionKeyVersion: true,
      },
    });
  }

  async organizationSupplierSummary() {
    const client = this.database.client;
    const [
      supplierTotal,
      supplierActive,
      supplierProviderConnected,
      brokerTotal,
      brokerActive,
      brokerCities,
      brokerIncomplete,
      contactTotal,
      contactActive,
      contactWhatsapp,
      contactIncomplete,
      supplierCollaboration,
      brokerCollaboration,
    ] = await Promise.all([
      client.masterSupplier.count(),
      client.masterSupplier.count({
        where: { isActive: true, collaborationStatus: 'ACTIVE' },
      }),
      client.masterSupplier.count({
        where: { externalProviderReference: { not: null } },
      }),
      client.masterBroker.count(),
      client.masterBroker.count({ where: { isActive: true } }),
      client.masterBroker.findMany({
        select: { cityId: true, cities: { select: { cityId: true } } },
      }),
      client.masterBroker.count({
        where: {
          OR: [
            { countryId: null },
            { cityId: null },
            { englishName: null },
            { primaryContactId: null },
            { primaryContact: { is: { isActive: false } } },
            { organization: { is: { personType: null } } },
            { services: { none: {} } },
          ],
        },
      }),
      client.masterOrganizationContact.count(),
      client.masterOrganizationContact.count({ where: { isActive: true } }),
      client.masterOrganizationContact.count({ where: { hasWhatsapp: true } }),
      client.masterOrganizationContact.count({
        where: { OR: [{ phoneMasked: null }, { emailMasked: null }] },
      }),
      client.masterSupplier.groupBy({
        by: ['collaborationStatus'],
        _count: { _all: true },
      }),
      client.masterBroker.groupBy({
        by: ['collaborationStatus'],
        _count: { _all: true },
      }),
    ]);
    const collaboration = {
      ACTIVE: 0,
      UNDER_REVIEW: 0,
      PURCHASE_SUSPENDED: 0,
      ENDED: 0,
    };
    for (const entry of [...supplierCollaboration, ...brokerCollaboration])
      collaboration[entry.collaborationStatus] += entry._count._all;
    return {
      suppliers: {
        total: supplierTotal,
        activeCollaboration: supplierActive,
        contracted: null,
        providerConnected: supplierProviderConnected,
      },
      brokers: {
        total: brokerTotal,
        active: brokerActive,
        coveredCities: new Set(
          brokerCities.flatMap((row) => [
            ...(row.cityId ? [row.cityId] : []),
            ...(row.cities ?? []).map((v) => v.cityId),
          ]),
        ).size,
        incomplete: brokerIncomplete,
      },
      contacts: {
        total: contactTotal,
        active: contactActive,
        whatsapp: contactWhatsapp,
        incomplete: contactIncomplete,
      },
      collaboration,
    };
  }

  async accommodationSummary() {
    const client = this.database.client;
    const [
      hotelTotal,
      hotelSaleable,
      hotelLocations,
      hotelIncomplete,
      chainTotal,
      chainActive,
      chainMemberHotels,
      chainIncomplete,
      roomTotal,
      roomActive,
      roomStandardCapacity,
      roomPendingApproval,
      mealTotal,
      mealActive,
      mealPlans,
      mealNeedsReview,
      facilityTotal,
      facilityActive,
      facilityCategories,
      facilityMissingIcon,
      compositeTotal,
      compositeActive,
      compositeMembers,
      compositeNeedsReview,
    ] = await Promise.all([
      client.masterHotel.count(),
      client.masterHotel.count({
        where: { isActive: true, isSaleableReference: true },
      }),
      client.masterHotel.findMany({
        distinct: ['cityId'],
        select: { cityId: true, city: { select: { countryId: true } } },
      }),
      client.masterHotel.count({
        where: {
          OR: [{ englishName: null }, { address: null }, { starRating: null }],
        },
      }),
      client.masterHotelChain.count(),
      client.masterHotelChain.count({ where: { isActive: true } }),
      client.masterHotel.count({ where: { chainId: { not: null } } }),
      client.masterHotelChain.count({
        where: { OR: [{ englishName: null }, { website: null }] },
      }),
      client.masterRoomType.count(),
      client.masterRoomType.count({ where: { isActive: true } }),
      client.masterRoomType.count({
        where: { referenceCapacity: { not: null } },
      }),
      client.masterRoomType.count({ where: { referenceCapacity: null } }),
      client.masterMealService.count(),
      client.masterMealService.count({ where: { isActive: true } }),
      client.masterMealService.count({ where: { category: 'MEAL_PLAN' } }),
      client.masterMealService.count({
        where: { OR: [{ englishName: null }, { isUnderReview: true }] },
      }),
      client.masterFacility.count(),
      client.masterFacility.count({ where: { isActive: true } }),
      client.masterFacility.findMany({
        where: { category: { not: null } },
        distinct: ['category'],
        select: { category: true },
      }),
      client.masterFacility.count({ where: { iconFileReference: null } }),
      client.masterCompositeHotel.count(),
      client.masterCompositeHotel.count({ where: { isActive: true } }),
      client.masterCompositeHotelMember.findMany({
        distinct: ['hotelId'],
        select: { hotelId: true },
      }),
      client.masterCompositeHotel.count({
        where: { OR: [{ isActive: false }, { members: { none: {} } }] },
      }),
    ]);
    return {
      hotels: {
        total: hotelTotal,
        saleable: hotelSaleable,
        countries: new Set(hotelLocations.map(({ city }) => city.countryId))
          .size,
        cities: hotelLocations.length,
        incomplete: hotelIncomplete,
      },
      chains: {
        total: chainTotal,
        active: chainActive,
        memberHotels: chainMemberHotels,
        incomplete: chainIncomplete,
      },
      roomTypes: {
        total: roomTotal,
        active: roomActive,
        standardCapacity: roomStandardCapacity,
        pendingDomainApproval: roomPendingApproval,
      },
      mealServices: {
        total: mealTotal,
        active: mealActive,
        mealPlans,
        needsReview: mealNeedsReview,
      },
      facilities: {
        total: facilityTotal,
        active: facilityActive,
        categories: facilityCategories.length,
        missingIcon: facilityMissingIcon,
      },
      compositeHotels: {
        total: compositeTotal,
        active: compositeActive,
        uniqueMemberHotels: compositeMembers.length,
        needsReview: compositeNeedsReview,
      },
    };
  }

  async insuranceSummary() {
    const client = this.database.client;
    const now = new Date();
    const expiringAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const [
      insurerTotal,
      insurerActive,
      insurerCountries,
      insurerMissingLogo,
      planTotal,
      planActive,
      planExpiringSoon,
      planDestinations,
      coverageTotal,
      coverageActive,
      coverageCurrencies,
      coverageNeedsReview,
    ] = await Promise.all([
      client.masterInsurer.count(),
      client.masterInsurer.count({ where: { isActive: true } }),
      client.masterInsurer.findMany({
        where: { countryId: { not: null } },
        distinct: ['countryId'],
        select: { countryId: true },
      }),
      client.masterInsurer.count({ where: { logoFileReference: null } }),
      client.masterInsurancePlan.count(),
      client.masterInsurancePlan.count({ where: { isActive: true } }),
      client.masterInsurancePlan.count({
        where: {
          isActive: true,
          validTo: { gt: now, lte: expiringAt },
        },
      }),
      client.masterInsurancePlan.findMany({
        distinct: ['destinationRegion'],
        select: { destinationRegion: true },
      }),
      client.masterInsuranceCoverage.count(),
      client.masterInsuranceCoverage.count({ where: { isActive: true } }),
      client.masterInsuranceCoverage.findMany({
        distinct: ['currencyId'],
        select: { currencyId: true },
      }),
      client.masterInsuranceCoverage.count({
        where: { OR: [{ englishName: null }, { description: null }] },
      }),
    ]);
    return {
      insurers: {
        total: insurerTotal,
        active: insurerActive,
        countries: insurerCountries.length,
        missingLogo: insurerMissingLogo,
      },
      plans: {
        total: planTotal,
        active: planActive,
        expiringSoon: planExpiringSoon,
        destinations: planDestinations.length,
      },
      coverages: {
        total: coverageTotal,
        active: coverageActive,
        currencies: coverageCurrencies.length,
        needsReview: coverageNeedsReview,
      },
    };
  }

  async travelServicesSummary() {
    const client = this.database.client;
    const [
      leaderTotal,
      leaderActive,
      leaderDestinations,
      tourTotal,
      tourActive,
      tourDomestic,
      tourInternational,
      transferTotal,
      transferActive,
      transferPrivate,
      transferShared,
      cipTotal,
      cipActive,
      cipAirports,
      cipProviders,
      visaTotal,
      visaActive,
      visaCountries,
      visaIncompleteGuidance,
      busCompanyTotal,
      busCompanyActive,
      busCompanyOrganizations,
      busCompanyProviders,
      busTypeTotal,
      busTypeActive,
      busFacilities,
    ] = await Promise.all([
      client.masterLeader.count(),
      client.masterLeader.count({ where: { isActive: true } }),
      client.masterLeader.findMany({
        select: { destinations: true, languages: true },
      }),
      client.masterTourType.count(),
      client.masterTourType.count({ where: { isActive: true } }),
      client.masterTourType.count({ where: { scope: 'DOMESTIC' } }),
      client.masterTourType.count({ where: { scope: 'INTERNATIONAL' } }),
      client.masterTransferType.count(),
      client.masterTransferType.count({ where: { isActive: true } }),
      client.masterTransferType.count({ where: { serviceMode: 'PRIVATE' } }),
      client.masterTransferType.count({ where: { serviceMode: 'SHARED' } }),
      client.masterCipService.count(),
      client.masterCipService.count({ where: { isActive: true } }),
      client.masterCipService.findMany({
        distinct: ['airportId'],
        select: { airportId: true },
      }),
      client.masterCipService.findMany({
        where: { supplierId: { not: null } },
        distinct: ['supplierId'],
        select: { supplierId: true },
      }),
      client.masterVisaService.count(),
      client.masterVisaService.count({ where: { isActive: true } }),
      client.masterVisaService.findMany({
        distinct: ['countryId'],
        select: { countryId: true },
      }),
      client.masterVisaService.count({
        where: { guidanceFileReference: null },
      }),
      client.masterBusCompany.count(),
      client.masterBusCompany.count({ where: { isActive: true } }),
      client.masterBusCompany.findMany({
        where: { organizationId: { not: null } },
        distinct: ['organizationId'],
        select: { organizationId: true },
      }),
      client.masterBusCompany.findMany({
        where: { supplierId: { not: null } },
        distinct: ['supplierId'],
        select: { supplierId: true },
      }),
      client.masterBusType.count(),
      client.masterBusType.count({ where: { isActive: true } }),
      client.masterBusTypeFacility.findMany({
        distinct: ['facilityId'],
        select: { facilityId: true },
      }),
    ]);
    return {
      leaders: {
        total: leaderTotal,
        active: leaderActive,
        destinations: new Set(
          leaderDestinations.flatMap(({ destinations }) => destinations),
        ).size,
        multilingual: countMultilingualLeaders(leaderDestinations),
        incompleteDocuments: null,
      },
      tourTypes: {
        total: tourTotal,
        active: tourActive,
        domestic: tourDomestic,
        international: tourInternational,
      },
      transferTypes: {
        total: transferTotal,
        active: transferActive,
        private: transferPrivate,
        shared: transferShared,
      },
      cipServices: {
        total: cipTotal,
        active: cipActive,
        airports: cipAirports.length,
        providers: cipProviders.length,
      },
      visaServices: {
        total: visaTotal,
        active: visaActive,
        countries: visaCountries.length,
        incompleteGuidance: visaIncompleteGuidance,
      },
      busCompanies: {
        total: busCompanyTotal,
        active: busCompanyActive,
        organizations: busCompanyOrganizations.length,
        providers: busCompanyProviders.length,
      },
      busTypes: {
        total: busTypeTotal,
        active: busTypeActive,
        amenities: busFacilities.length,
        companies: null,
      },
    };
  }
}

export async function applyBrokerLeaders(
  tx: Prisma.TransactionClient,
  brokerId: string,
  value: unknown,
  actorUserId: string,
  actorBranchId: string,
) {
  const changes = value as {
    items: { id?: string; version?: number; data: Record<string, unknown> }[];
    removed: { id: string; version: number }[];
  };
  for (const item of changes.items) {
    if (item.id) {
      if (!Number.isSafeInteger(item.version) || Number(item.version) < 1)
        throw new ConflictException('نسخه تورلیدر الزامی است.');
      const result = await tx.masterLeader.updateMany({
        where: {
          id: item.id,
          brokerId,
          isActive: true,
          version: Number(item.version),
        },
        data: {
          ...item.data,
          updatedByUserId: actorUserId,
          version: { increment: 1 },
        },
      });
      if (result.count !== 1)
        throw new ConflictException('تورلیدر هم‌زمان تغییر کرده است.');
    } else {
      const row = await tx.masterLeader.create({
        data: {
          ...item.data,
          brokerId,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        } as Prisma.MasterLeaderUncheckedCreateInput,
      });
      await tx.masterDataAuditEvent.create({
        data: {
          actorUserId,
          actorBranchId,
          action: 'master_data.create',
          resource: 'leaders',
          entityId: row.id,
          outcome: AuditOutcome.SUCCESS,
          afterSnapshot: auditSnapshot('leaders', row),
        },
      });
    }
  }
  for (const item of changes.removed) {
    const result = await tx.masterLeader.updateMany({
      where: { id: item.id, brokerId, isActive: true, version: item.version },
      data: {
        isActive: false,
        deactivatedAt: new Date(),
        deactivatedByUserId: actorUserId,
        updatedByUserId: actorUserId,
        version: { increment: 1 },
      },
    });
    if (result.count !== 1)
      throw new ConflictException('تورلیدر هم‌زمان تغییر کرده است.');
  }
}
