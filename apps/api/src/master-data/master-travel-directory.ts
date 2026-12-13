import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MasterDataService } from './master-data.service';
import { brokerEnglishDisplayName } from '@nora/contracts';
import { Prisma } from '@nora/database';
import { createHash } from 'node:crypto';

/** Public, non-PII reference validation for Ticket Catalog consumers. */
@Injectable()
export class MasterTravelDirectory {
  constructor(
    @Inject(MasterDataService) private readonly master: MasterDataService,
  ) {}

  async hotelStarRatings(ids: string[]) {
    const profiles = await this.master.publishedHotelProfiles(ids);
    return new Map(profiles.map((profile) => [profile.id, profile.starRating]));
  }

  async voucherBrokers(search: string, page: number) {
    const result = await this.master.list('brokers', {
      search,
      page,
      pageSize: 100,
      status: 'active',
      sortBy: 'name',
      sortDirection: 'asc',
    });
    return {
      data: result.data.map((row) => ({
        id: row.id,
        name: row.name,
        englishName:
          typeof row.attributes.englishName === 'string'
            ? row.attributes.englishName.trim()
            : '',
      })),
      meta: result.meta,
    };
  }
  async voucherCurrencies(page: number) {
    const result = await this.master.list('currencies', {
      search: '',
      page,
      pageSize: 100,
      status: 'active',
      sortBy: 'name',
      sortDirection: 'asc',
    });
    return {
      data: result.data.map(({ id, code, name }) => ({ id, code, name })),
      meta: result.meta,
    };
  }

  /** Registered broker contacts for a permission-scoped voucher workflow. */
  voucherLeaders(brokerId: string) {
    return this.master.voucherLeaders(brokerId);
  }

  voucherLeaderContact(
    brokerId: string,
    leaderId: string,
    actor: Parameters<MasterDataService['voucherLeaderContact']>[2],
  ) {
    return this.master.voucherLeaderContact(brokerId, leaderId, actor);
  }

  async voucherBrokerName(brokerId: string) {
    const { data } = await this.master.detail('brokers', brokerId);
    if (data.status !== 'active')
      throw new BadRequestException('کارگزار فعال لازم است.');
    return data.name;
  }

  async addVoucherLeader(
    brokerId: string,
    cityId: string | undefined,
    name: string,
    phone: string,
    actor: Parameters<MasterDataService['create']>[2],
  ) {
    const { data: broker } = await this.master.detail('brokers', brokerId);
    if (broker.status !== 'active')
      throw new BadRequestException('کارگزار فعال لازم است.');
    const resolvedCityId = String(broker.attributes.cityId || cityId || '');
    if (!resolvedCityId)
      throw new BadRequestException(
        'برای ثبت تورلیدر، شهر کارگزار یا شهر قرارداد لازم است.',
      );
    const { data: city } = await this.master.detail('cities', resolvedCityId);
    if (city.status !== 'active')
      throw new BadRequestException('شهر فعال لازم است.');
    return this.master.create(
      'leaders',
      {
        brokerId,
        cityId: resolvedCityId,
        name: name.trim(),
        primaryPhone: phone.trim(),
        languages: ['Persian'],
        destinations: [city.name],
      },
      actor,
    );
  }

  /** Public non-sensitive choices for Reservations purchase rate capture. */
  async hotelRateChoices(
    kind: 'hotels' | 'organizations' | 'brokers' | 'currencies',
    search: string,
    page: number,
  ) {
    const result = await this.master.list(kind, {
      page,
      pageSize: 50,
      sortBy: 'name',
      sortDirection: 'asc',
      search,
      status: 'active',
      ...(kind === 'organizations'
        ? { organizationRole: 'BROKER' as const }
        : {}),
    });
    return {
      data: result.data.map((row) => ({
        id: kind === 'currencies' ? row.code : row.id,
        name:
          kind === 'brokers'
            ? brokerEnglishDisplayName({
                name: row.name,
                englishName: row.attributes?.englishName,
                code: row.code,
              })
            : kind === 'hotels'
              ? String(row.attributes.englishName || row.name)
              : kind === 'currencies'
                ? `${row.name} (${row.code})`
                : row.name,
      })),
      meta: result.meta,
    };
  }

  private hotelRoomTypes(attributes: Readonly<Record<string, unknown>>) {
    const ids = String(attributes.roomTypeIds ?? '')
      .split(',')
      .filter(Boolean);
    const names = String(attributes.roomTypeNames ?? '').split(',');
    const codes = String(attributes.roomTypeCodes ?? '').split(',');
    return ids.map((id, index) => ({
      id,
      name: names[index] || codes[index] || 'نوع اتاق',
      code: codes[index] || '',
    }));
  }

  /** Active city / saleable hotel choices for a Reservations-owned rate pack. */
  /** Active saleable references for floating imports, including their owning city. */
  async floatingHotelReferences(page: number) {
    const result = await this.master.list('hotels', {
      search: '',
      page,
      pageSize: 100,
      sortBy: 'name',
      sortDirection: 'asc',
      status: 'active',
      saleableOnly: true,
    });
    return {
      data: result.data.map((row) => ({
        id: row.id,
        name: row.name,
        englishName: String(row.attributes.englishName ?? ''),
        cityId: String(row.attributes.cityId ?? ''),
      })),
      meta: result.meta,
    };
  }

  async hotelRatePackChoices(
    kind: 'countries' | 'cities' | 'hotels',
    search: string,
    page: number,
    cityId?: string,
    countryId?: string,
  ) {
    if (kind === 'hotels' && !cityId)
      throw new BadRequestException('ابتدا شهر را انتخاب کنید.');
    if (kind === 'cities' && cityId) {
      const city = await this.cityReference(cityId);
      const data = !countryId || city.countryId === countryId ? [city] : [];
      return { data, meta: { total: data.length, page: 1, pageSize: 100 } };
    }
    const result = await this.master.list(kind, {
      page,
      pageSize: 100,
      sortBy: 'name',
      sortDirection: 'asc',
      search,
      status: 'active',
      ...(kind === 'cities' && countryId ? { countryId } : {}),
      ...(kind === 'hotels' && cityId ? { cityId, saleableOnly: true } : {}),
    });
    return {
      data: result.data.map((row) => ({
        id: row.id,
        name: row.name,
        englishName: String(row.attributes.englishName ?? ''),
        ...(kind === 'cities'
          ? { countryId: String(row.attributes.countryId ?? '') }
          : {}),
        ...(kind === 'hotels'
          ? { roomTypes: this.hotelRoomTypes(row.attributes) }
          : {}),
      })),
      meta: result.meta,
    };
  }

  /** Called by the confirmed charter price import inside its publication transaction. */
  async assignImportedRoomTypes(
    tx: Prisma.TransactionClient,
    rooms: readonly { hotelId: string; name: string; context?: string }[],
    userId: string,
  ) {
    await tx.$queryRaw(
      Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended('charter-excel-room-types', 0))`,
    );
    const key = (name: string) =>
      name
        .normalize('NFKC')
        .trim()
        .replace(/\s+/g, ' ')
        .toLocaleLowerCase('en');
    const catalog = await tx.masterRoomType.findMany({
      select: {
        id: true,
        name: true,
        englishName: true,
        code: true,
        isActive: true,
      },
    });
    const assigned: { id: string }[] = [];
    for (const { hotelId, name, context } of rooms) {
      const roomKey = key(name);
      const matches = catalog.filter((room) =>
        [room.name, room.englishName ?? '', room.code].some(
          (value) => key(value) === roomKey,
        ),
      );
      const active = matches.filter((room) => room.isActive);
      // A stable catalog code is more specific than duplicated display names.
      const coded = active.filter(
        (room) => key(room.code.replace(/[_-]+/g, ' ')) === roomKey,
      );
      const candidates = coded.length === 1 ? coded : active;
      if (candidates.length > 1)
        throw new BadRequestException(
          `${context ? context + ': ' : ''}برای نوع اتاق «${name}» چند تعریف فعال وجود دارد: ${candidates.map((room) => room.code).join('، ')}. کد نوع اتاق موردنظر را در ستون room وارد کنید.`,
        );
      if (!active.length && matches.length)
        throw new BadRequestException(
          `${context ? context + ': ' : ''}نوع اتاق «${name}» غیرفعال است. در اطلاعات پایه فعالش کنید یا کد یک نوع اتاق فعال را در ستون room وارد کنید.`,
        );
      let room = candidates[0];
      if (!room) {
        const code =
          'XLS_' +
          createHash('sha256')
            .update(roomKey)
            .digest('hex')
            .slice(0, 28)
            .toUpperCase();
        room = await tx.masterRoomType.upsert({
          where: { code },
          update: {},
          create: {
            code,
            name,
            englishName: name,
            createdByUserId: userId,
            updatedByUserId: userId,
          },
        });
        if (!room.isActive)
          throw new BadRequestException(`نوع اتاق «${name}» غیرفعال است.`);
        catalog.push(room);
      }
      await tx.masterHotelRoomType.createMany({
        data: [{ hotelId, roomTypeId: room.id, assignedByUserId: userId }],
        skipDuplicates: true,
      });
      assigned.push({ id: room.id });
    }
    return assigned;
  }

  /** Resolve every selected row through Master Data's public boundary. */
  async hotelRatePackReference(
    cityId: string,
    hotelId: string,
    brokerId: string | null,
    roomTypeIds: readonly string[] = [],
  ) {
    const [{ data: hotel }, reference] = await Promise.all([
      this.master.detail('hotels', hotelId),
      this.hotelRateReference(hotelId, brokerId),
    ]);
    if (
      hotel.status !== 'active' ||
      hotel.attributes.cityId !== cityId ||
      hotel.attributes.isSaleableReference !== true
    )
      throw new BadRequestException(
        'هتل منتخب باید فعال، قابل فروش و متعلق به شهر این بازه باشد.',
      );
    const assignedRooms = this.hotelRoomTypes(hotel.attributes);
    const names = new Map(assignedRooms.map((room) => [room.id, room.name]));
    if (roomTypeIds.some((id) => !names.has(id)))
      throw new BadRequestException(
        'نوع اتاق انتخاب‌شده باید فعال و به همین هتل متصل باشد.',
      );
    return {
      ...reference,
      availableRoomTypes: assignedRooms,
      roomTypes: roomTypeIds.map((id) => ({ id, name: names.get(id)! })),
    };
  }

  async hotelRateReference(hotelId: string, brokerId: string | null) {
    const [{ data: hotel }, broker] = await Promise.all([
      this.master.detail('hotels', hotelId),
      brokerId ? this.brokerReference(brokerId) : Promise.resolve(null),
    ]);
    if (hotel.status !== 'active')
      throw new BadRequestException(
        'هتل و کارگزار باید فعال و کارگزار دارای نقش مربوط باشد.',
      );
    return {
      hotelName: String(hotel.attributes.englishName || hotel.name),
      brokerName: broker?.name ?? '',
      brokerSource: broker?.source,
    };
  }

  async hotelCoefficientReference(hotelId: string, roomTypeId: string) {
    const { data: hotel } = await this.master.detail('hotels', hotelId);
    if (
      hotel.status !== 'active' ||
      hotel.attributes.isSaleableReference !== true ||
      !this.hotelRoomTypes(hotel.attributes).some(
        (room) => room.id === roomTypeId,
      )
    )
      throw new BadRequestException(
        'نوع اتاق انتخاب‌شده باید فعال و به همین هتل متصل باشد.',
      );
  }

  /** Public non-sensitive validation for a broker selected on a service purchase. */
  async brokerReference(brokerId: string) {
    try {
      const { data: broker } = await this.master.detail('brokers', brokerId);
      if (broker.status !== 'active')
        throw new BadRequestException('کارگزار باید فعال باشد.');
      return { id: broker.id, name: broker.name, source: 'BROKER' as const };
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
    const { data: broker } = await this.master.detail(
      'organizations',
      brokerId,
    );
    if (
      broker.status !== 'active' ||
      !String(broker.attributes.roleCodes ?? '')
        .split(',')
        .includes('BROKER')
    )
      throw new BadRequestException(
        'کارگزار باید فعال و دارای نقش کارگزار باشد.',
      );
    return {
      id: broker.id,
      name: broker.name,
      source: 'ORGANIZATION' as const,
    };
  }

  async currencyReference(code: string) {
    const result = await this.master.list('currencies', {
      page: 1,
      pageSize: 1,
      sortBy: 'name',
      sortDirection: 'asc',
      search: code,
      status: 'active',
    });
    const currency = result.data.find((row) => row.code === code);
    if (!currency)
      throw new BadRequestException(
        'ارز خرید باید از ارزهای فعال اطلاعات پایه باشد.',
      );
    return { code: currency.code, name: currency.name };
  }

  /** Historical rate metadata can refer to inactive cities; never mutates them. */
  async hotelRatePeriodCityNames(ids: readonly string[]) {
    return Promise.all(
      [...new Set(ids)].map(async (id) => {
        const { data } = await this.master.detail('cities', id);
        return {
          id: data.id,
          name: data.name,
          englishName: String(data.attributes.englishName ?? ''),
        };
      }),
    );
  }

  async cityReference(cityId: string) {
    const { data } = await this.master.detail('cities', cityId);
    if (data.status !== 'active')
      throw new BadRequestException('شهر مقصد فعال نیست.');
    return {
      id: data.id,
      name: data.name,
      englishName: String(data.attributes.englishName ?? ''),
      countryId: String(data.attributes.countryId ?? ''),
    };
  }

  /** Public operational lookup; callers receive only the approved template reference. */
  async manifestTemplate(
    carrierName: string,
    destinationCityId: string,
    travelDay: string,
    serviceNumber?: string,
  ) {
    const normalize = (value: unknown) =>
      String(value ?? '')
        .normalize('NFKC')
        .replace(/[يى]/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/[^A-Za-z0-9آ-ی]/g, '')
        .toUpperCase();
    const carrier = normalize(carrierName);
    const carrierCode = String(serviceNumber ?? '')
      .trim()
      .split(/[\s-]+/, 1)[0]
      ?.toUpperCase();
    const rows = [];
    let page = 1;
    for (;;) {
      const result = await this.master.list('manifest-templates', {
        page,
        pageSize: 100,
        sortBy: 'updatedAt',
        sortDirection: 'desc',
        search: '',
        status: 'active',
      });
      rows.push(...result.data);
      if (rows.length >= result.meta.total) break;
      page += 1;
    }
    const record = rows.find((row) => {
      const attributes = row.attributes;
      const validFrom = String(attributes.validFrom ?? '');
      const validTo = String(attributes.validTo ?? '');
      const airlineMatches = [
        attributes.airlineName,
        attributes.airlineCode,
      ].some((value) => {
        const candidate = normalize(value);
        return (
          candidate.length > 0 &&
          (carrier === candidate ||
            carrier.includes(candidate) ||
            candidate.includes(carrier) ||
            (Boolean(carrierCode) && carrierCode === candidate))
        );
      });
      return (
        String(attributes.publicationStatus).toUpperCase() === 'ACTIVE' &&
        String(attributes.fileFormat).toUpperCase() === 'XLSX' &&
        String(attributes.destinationCityId) === destinationCityId &&
        typeof attributes.fileReferenceId === 'string' &&
        attributes.fileReferenceId.length > 0 &&
        airlineMatches &&
        (!validFrom || validFrom <= travelDay) &&
        (!validTo || validTo >= travelDay)
      );
    });
    if (!record) return null;
    return {
      id: record.id,
      name: record.name,
      versionNumber: Number(record.attributes.versionNumber ?? 1),
      fileReferenceId: String(record.attributes.fileReferenceId),
    };
  }

  /** Explicit selection: validate through Master Data, never its tables. */
  async manifestTemplateById(id: string, travelDay?: string) {
    const { data } = await this.master.detail('manifest-templates', id);
    const a = data.attributes;
    if (
      data.status !== 'active' ||
      String(a.publicationStatus).toUpperCase() !== 'ACTIVE' ||
      String(a.fileFormat).toUpperCase() !== 'XLSX' ||
      !a.fileReferenceId ||
      (travelDay &&
        ((a.validFrom && String(a.validFrom) > travelDay) ||
          (a.validTo && String(a.validTo) < travelDay)))
    )
      throw new BadRequestException(
        'قالب منیفست انتخاب‌شده فعال یا معتبر نیست.',
      );
    return {
      id: data.id,
      name:
        [a.airlineName, a.destinationCityName].filter(Boolean).join(' — ') ||
        data.name,
      versionNumber: Number(a.versionNumber ?? 1),
      fileReferenceId: String(a.fileReferenceId),
    };
  }

  async manifestTemplateChoices(search: string, page: number) {
    // Search the public labels as well as stored names; uploaded file names may not contain the route.
    const rows = [];
    for (let sourcePage = 1; ; sourcePage++) {
      const result = await this.master.list('manifest-templates', {
        page: sourcePage,
        pageSize: 100,
        sortBy: 'name',
        sortDirection: 'asc',
        search: '',
        status: 'active',
      });
      rows.push(...result.data);
      if (rows.length >= result.meta.total || !result.data.length) break;
    }
    const normalize = (value: string) =>
      value
        .normalize('NFKC')
        .replace(/[يى]/g, 'ی')
        .replace(/ك/g, 'ک')
        .toLocaleLowerCase();
    const terms = normalize(search).trim().split(/\s+/).filter(Boolean);
    const choices = rows
      .filter(
        (row) =>
          Boolean(row.attributes.fileReferenceId) &&
          String(row.attributes.publicationStatus).toUpperCase() === 'ACTIVE' &&
          String(row.attributes.fileFormat).toUpperCase() === 'XLSX',
      )
      .map((row) => ({
        id: row.id,
        name:
          [row.attributes.airlineName, row.attributes.destinationCityName]
            .filter(Boolean)
            .join(' — ') || row.name,
        searchText: normalize(
          [
            row.name,
            row.code,
            row.attributes.airlineName,
            row.attributes.airlineCode,
            row.attributes.destinationCityName,
          ].join(' '),
        ),
      }))
      .filter((row) => terms.every((term) => row.searchText.includes(term)));
    const offset = (page - 1) * 25;
    return {
      data: choices
        .slice(offset, offset + 25)
        .map(({ id, name }) => ({ id, name })),
      hasMore: offset + 25 < choices.length,
    };
  }

  async assertTourReferences(input: {
    originId: string;
    destinationId: string;
    hotelIds: readonly string[];
    insuranceId?: string;
    details?: {
      originAirportCode?: string;
      destinationAirportCode?: string;
      isCombined?: boolean;
      destinations?: { cityId: string; nights?: number }[] | undefined;
    };
  }) {
    const destinations = [
      input.destinationId,
      ...(input.details?.isCombined
        ? (input.details.destinations?.map((s) => s.cityId) ?? [])
        : []),
    ];
    for (const cityId of [input.originId, ...destinations].filter(Boolean)) {
      const { data } = await this.master.detail('cities', cityId);
      if (data.status !== 'active')
        throw new BadRequestException('شهر تور غیرفعال است.');
    }
    for (const hotelId of input.hotelIds) {
      const { data } = await this.master.detail('hotels', hotelId);
      if (
        data.status !== 'active' ||
        !destinations.includes(String(data.attributes.cityId))
      )
        throw new BadRequestException(
          'هتل باید فعال و متعلق به شهر مقصد تور باشد.',
        );
    }
    if (input.insuranceId) {
      const { data } = await this.master.detail(
        'insurance-plans',
        input.insuranceId,
      );
      if (data.status !== 'active')
        throw new BadRequestException('بیمه انتخاب‌شده فعال نیست.');
    }
    for (const [cityId, code] of [
      [input.originId, input.details?.originAirportCode],
      [input.destinationId, input.details?.destinationAirportCode],
    ] as const) {
      if (!code) continue;
      if (!cityId)
        throw new BadRequestException('ابتدا شهر فرودگاه را انتخاب کنید.');
      const { data: city } = await this.master.detail('cities', cityId);
      let matched = false;
      for (let page = 1; ; page++) {
        const result = await this.master.list('airports', {
          search: code,
          status: 'active',
          page,
          pageSize: 100,
          sortBy: 'name',
          sortDirection: 'asc',
        });
        for (const airport of result.data) {
          if (
            airport.status !== 'active' ||
            airport.attributes.iataCode !== code
          )
            continue;
          if (airport.attributes.cityId === cityId) {
            matched = true;
            break;
          }
          let countryId = airport.attributes.countryId;
          if (!countryId && typeof airport.attributes.cityId === 'string') {
            const linked = await this.master.detail(
              'cities',
              airport.attributes.cityId,
            );
            countryId = linked.data.attributes.countryId;
          }
          if (
            city.attributes.countryId &&
            countryId === city.attributes.countryId
          ) {
            matched = true;
            break;
          }
        }
        if (matched || !result.data.length || page * 100 >= result.meta.total)
          break;
      }
      if (!matched)
        throw new BadRequestException(
          'فرودگاه باید فعال و متعلق به کشور شهر انتخاب‌شده باشد.',
        );
    }
  }
}
