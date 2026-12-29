import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  MasterDataRecord,
  MasterDataResource,
} from '@nora/contracts';
import { MasterDataService } from './master-data.service';
import { MasterOrganizationDirectory } from './master-organization-directory';

/** Public contract picker projection, not a Master Data administration API. */
const fields: Partial<Record<MasterDataResource, readonly string[]>> = {
  countries: ['englishName', 'iso2Code'],
  cities: ['englishName', 'countryId'],
  hotels: ['englishName', 'cityId', 'roomTypeIds', 'starRating', 'website'],
  'composite-hotels': ['memberHotels', 'memberHotelIds'],
  'room-types': ['englishName'],
  'visa-services': ['countryId'],
  banks: [],
  currencies: ['englishName', 'symbol', 'decimalPlaces'],
  airlines: ['englishName'],
  'insurance-plans': ['insurerId', 'insurerName'],
  'acquaintance-methods': [],
  organizations: [],
};

const buyerRoles = ['AGENCY', 'CORPORATE_CUSTOMER'] as const;

function eligibleReference(
  row: MasterDataRecord,
  resource: MasterDataResource,
) {
  if (row.status !== 'active' || row.resource !== resource) return false;
  if (resource !== 'organizations') return true;
  const roles = String(row.attributes.roleCodes ?? '').split(',');
  return buyerRoles.some((role) => roles.includes(role));
}

@Injectable()
export class MasterSalesDirectory {
  constructor(
    @Inject(MasterDataService) private readonly master: MasterDataService,
    @Inject(MasterOrganizationDirectory)
    private readonly organizations: MasterOrganizationDirectory,
  ) {}

  private resource(value: string): MasterDataResource {
    if (!Object.hasOwn(fields, value))
      throw new BadRequestException('Unsupported contract reference');
    return value as MasterDataResource;
  }

  private project(row: MasterDataRecord): MasterDataRecord {
    return {
      id: row.id,
      resource: row.resource,
      code: row.code,
      name: row.name,
      status: row.status,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      attributes: Object.fromEntries(
        (fields[row.resource] ?? [])
          .filter((key) => Object.hasOwn(row.attributes, key))
          .map((key) => [key, row.attributes[key]!]),
      ),
    };
  }

  async list(value: string, search: string, page: number, pageSize: number) {
    const resource = this.resource(value);
    const result = await this.master.list(resource, {
      search,
      page,
      pageSize,
      status: 'active',
      sortBy: 'name',
      sortDirection: 'asc',
      ...(resource === 'organizations'
        ? { organizationRoles: buyerRoles }
        : {}),
    });
    return {
      data: result.data
        .filter((row) => eligibleReference(row, resource))
        .map((row) => this.project(row)),
      meta: result.meta,
    };
  }

  async detail(value: string, id: string) {
    const resource = this.resource(value);
    const { data } = await this.master.detail(resource, id);
    if (!eligibleReference(data, resource)) throw new NotFoundException();
    return { data: this.project(data) };
  }

  /** Purchase-only public agency references: no phones, balances or dossiers. */
  async agencyPurchaseOptions(search: string, page: number) {
    const result = await this.master.list('organizations', {
      search,
      page,
      pageSize: 100,
      status: 'active',
      sortBy: 'name',
      sortDirection: 'asc',
      organizationRole: 'AGENCY',
    });
    return {
      data: result.data.map((row) => ({ id: row.id, name: row.name })),
      meta: result.meta,
    };
  }
  async agencyPurchaseReference(id: string) {
    const { data } = await this.master.detail('organizations', id);
    const roles = String(data.attributes.roleCodes ?? '').split(',');
    if (data.status !== 'active' || !roles.includes('AGENCY'))
      throw new NotFoundException();
    return { id: data.id, name: data.name, source: 'ORGANIZATION' as const };
  }

  async agencyBuyerContact(
    id: string,
    actor: AuthenticatedActor,
    branchId?: string,
  ) {
    const { data: organization } = await this.detail('organizations', id);
    const [values, addresses] = await Promise.all([
      this.master.salesOrganizationPhones(id, actor, branchId),
      this.organizations.addresses(id),
    ]);
    const phones = values.filter((value): value is string =>
      Boolean(value && !value.includes('*')),
    );
    const mobile = phones.find((value) => /^(\+98|0)?9/.test(value));
    const office = phones.find((value) => !/^(\+98|0)?9/.test(value));
    const active = addresses.filter((address) => address.isActive);
    const address = active.find((value) => value.isPrimary) ?? active[0];
    return {
      data: {
        name: organization.name,
        phone: mobile ?? office ?? '',
        landline: office ?? '',
        address: address?.addressLine ?? '',
        postalCode: address?.postalCode ?? '',
      },
    };
  }
}
