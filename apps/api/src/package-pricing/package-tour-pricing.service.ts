import { publishedRateKeys } from './published-period-rates';
import { tourHotelCheckIn } from '@nora/contracts';
import {
  currentHotelDraft,
  currentHotelPublication,
} from './hotel-package-availability';
import { rebaseHotelDraft } from './hotel-rate-draft-rebase';
import {
  checkPriceGroup,
  pairedBatch,
  pairedDraft,
} from './multi-period-pricing';
import type { PackageTourCostGridV1 } from '@nora/contracts';
import { combinedSaleCompanions } from './combined-sale-companions';
import {
  contractPassengerFares,
  hotelStayPriceKinds,
  type HotelPairSourceV1,
  quoteCombinedHotels,
  type CombinedHotelPackageV1,
  type CombinedHotelQuoteV1,
} from '@nora/contracts';
import {
  packageRoomToRial,
  euroHotelPrice,
  hotelRateInEur,
  validUsdPerEur,
  packageFieldsToRial,
  packageAmountToRial,
} from '@nora/contracts';
import { isOptionalOperationReason } from '@nora/contracts';
import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  AuthenticatedActor,
  PackageTourDraftAdjustmentV1,
  PackagePublishedSaleV1,
  SalesContractCreateRequest,
  PackageTourDraftSaveV1,
  PackageTourDraftV1,
  PackageTourPublicationV1,
  PackageTourPublishV1,
  TourPackageInputV1,
} from '@nora/contracts';
import { Prisma } from '@nora/database';
import {
  applyPackageRoomSales,
  validatePackageRoomSales,
  calculateTourRoom,
  buildHotelPackageTable,
  buildHotelOnlyPackageCompositions,
  packageRoomIdentity,
  packageRoomCode,
  packageChildFare,
  childTariffBaseBoard,
  hotelChildBed,
  packageHotelStay,
  packageTourSelectionBatch,
  matchingPublishedRooms,
  publishedSaleTotals,
  validateTourPriceFields,
  tourPriceFields,
  tourPriceFieldValues,
  tourRoomOccupancy,
  type TourRoomCurrencyAmount,
} from '@nora/contracts';
import { DatabaseService } from '../database/database.service';
import {
  passengerRate,
  subtractPassengerAmounts,
  type PassengerRate,
} from './passenger-rates';
import { contractRoomQuote, publishedHotelCosts } from './contract-hotel-cost';
import type { SalesContractDetail, SalesMoney } from '@nora/contracts';
import { charterPassengerRates } from './charter-passenger-rates';
import { PackagePricingService } from './package-pricing.service';
import { CharterExcelPricingService } from './charter-excel-pricing.service';

const roomCodes = [
  'double',
  'single',
  'triple',
  'doubleChild',
  'doubleTwoChildren',
  'family',
] as const;

const amount = (value: string, scale: number) => {
  if (
    typeof value !== 'string' ||
    !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) ||
    (value.split('.')[1]?.length ?? 0) > scale
  )
    throw new BadRequestException('مبلغ یا درصد با دقت نامعتبر وارد شده است.');
  return new Prisma.Decimal(value);
};
const sourceHash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const dateSpan = (start: string, end: string) =>
  (Date.parse(end + 'T00:00:00.000Z') - Date.parse(start + 'T00:00:00.000Z')) /
  86_400_000;

@Injectable()
export class PackageTourPricingService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(PackagePricingService)
    private readonly pricing: PackagePricingService,
    @Optional()
    @Inject(CharterExcelPricingService)
    private readonly charterExcel?: CharterExcelPricingService,
  ) {}

  /** Only the immutable publication referenced by the sale, even after repricing. */
  async contractHotelCosts(
    contracts: readonly SalesContractDetail[],
    branchId: string,
  ) {
    const quotes = contracts.flatMap((contract) => {
      const quote =
        contract.branchId === branchId ? contractRoomQuote(contract) : null;
      return quote ? [{ id: contract.id, quote }] : [];
    });
    const result = new Map<string, SalesMoney[]>();
    if (!quotes.length) return result;
    const ids = [
      ...new Set(
        quotes.flatMap(({ quote }) =>
          quote.items.map((item) => item.publicationId),
        ),
      ),
    ];
    const rows =
      await this.database.client.packagePricingTourPublishedVersion.findMany({
        where: { id: { in: ids }, draft: { branchId } },
        select: {
          id: true,
          draft: { select: { tourDepartureId: true } },
          hotelCombinations: true,
          roomPrices: {
            select: {
              hotelRate: { select: { hotelId: true } },
              roomCode: true,
              hotelPurchase: true,
              currencyCode: true,
            },
          },
        },
      });
    const publications = new Map(rows.map((row) => [row.id, row]));
    for (const { id, quote } of quotes) {
      const costs = publishedHotelCosts(quote, publications);
      if (costs) result.set(id, costs);
    }
    return result;
  }

  async hotelPairSources(
    branchId: string,
    actor: AuthenticatedActor,
  ): Promise<HotelPairSourceV1[]> {
    if (!actor.branchIds.includes(branchId)) throw new ForbiddenException();
    const drafts = await this.database.client.packagePricingTourDraft.findMany({
      where: {
        branchId,
        tour: { branchId, isDeleted: false },
        hotelCombinations: { not: Prisma.DbNull },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        tourDepartureId: true,
        hotelCombinations: true,
        version: true,
        tour: {
          select: {
            startsOn: true,
            endsOn: true,
            package: { select: { name: true } },
          },
        },
        combinationSources: {
          where: { publicationId: null },
          select: {
            hotelRateId: true,
            hotelRate: { select: { hotelId: true } },
          },
        },
        publications: {
          orderBy: { version: 'desc' },
          take: 1,
          select: {
            version: true,
            draftVersion: true,
            hotelCombinations: true,
          },
        },
      },
    });
    const result: HotelPairSourceV1[] = [];
    for (const draft of drafts) {
      const ids = new Map(
        draft.combinationSources.map((r) => [
          r.hotelRateId,
          r.hotelRate.hotelId,
        ]),
      );
      const latest = draft.publications[0];
      const collect = (rows: unknown, publicationVersion: number | null) => {
        if (!Array.isArray(rows)) return;
        const pairs = new Map<string, HotelPairSourceV1['pairs'][number]>();
        for (const row of rows) {
          const definition: CombinedHotelPackageV1 = publicationVersion
            ? row?.definition
            : row;
          const kind = publicationVersion
            ? (row as CombinedHotelQuoteV1)?.kind
            : definition?.registeredRate &&
                /^[a-f0-9]{40}[0-4]$/.test(definition.id)
              ? hotelStayPriceKinds[Number(definition.id.slice(-1))]
              : undefined;
          if (!kind || !hotelStayPriceKinds.includes(kind)) continue;
          const rooms = publicationVersion
            ? (row as CombinedHotelQuoteV1).stays
            : definition.rooms?.map((r) => ({
                hotelId: ids.get(r.rateId),
                roomTypeId: packageRoomIdentity(r.roomCode)?.roomTypeId,
              }));
          if (rooms?.length !== 2) continue;
          const [a, b] = rooms;
          if (!a?.hotelId || !a.roomTypeId || !b?.hotelId || !b.roomTypeId)
            continue;
          const keys: HotelPairSourceV1['pairs'][number]['rooms'] = [
            { hotelId: a.hotelId, roomTypeId: a.roomTypeId },
            { hotelId: b.hotelId, roomTypeId: b.roomTypeId },
          ];
          const key = JSON.stringify(keys);
          const pair = pairs.get(key) ?? {
            rooms: keys,
            kinds: [] as (typeof kind)[],
          };
          if (!pair.kinds.includes(kind)) pair.kinds.push(kind);
          pairs.set(key, pair);
        }
        if (pairs.size)
          result.push({
            id: draft.id + ':' + (publicationVersion ?? 'draft'),
            tourDepartureId: draft.tourDepartureId,
            name: draft.tour.package.name,
            startsOn: draft.tour.startsOn.toISOString().slice(0, 10),
            endsOn: draft.tour.endsOn.toISOString().slice(0, 10),
            publicationVersion,
            pairs: [...pairs.values()],
          });
      };
      if (latest?.draftVersion !== draft.version)
        collect(draft.hotelCombinations, null);
      if (latest) collect(latest.hotelCombinations, latest.version);
    }
    return result;
  }

  async buyRates() {
    const now = new Date();
    const rows = await this.database.client.masterDraftExchangeRate.findMany({
      where: {
        isActive: true,
        status: 'APPROVED',
        rateType: 'BUY',
        fromCurrency: { isActive: true },
        toCurrency: { code: 'IRR', isActive: true },
        validFrom: { lte: now },
        OR: [{ validTo: null }, { validTo: { gt: now } }],
      },
      include: { fromCurrency: true },
      orderBy: [{ validFrom: 'desc' }, { approvedAt: 'desc' }, { id: 'desc' }],
    });
    const rates: Record<string, string> = { IRR: '1' };
    for (const row of rows)
      if (!rates[row.fromCurrency.code] && row.rate.greaterThan(0))
        rates[row.fromCurrency.code] = row.rate.toString();
    return rates;
  }

  async assertContractSale(
    input: SalesContractCreateRequest,
    actor: AuthenticatedActor,
    branchId: string,
    frozenPackageSales?: readonly PackagePublishedSaleV1[],
    onValidatedSale?: (
      fares: ReturnType<typeof contractPassengerFares>,
      stays: PackagePublishedSaleV1['stays'],
    ) => void,
  ) {
    if (input.services.some((s) => s.metadata?.packagePublishedSale))
      return this.validateContractSale(
        input,
        actor,
        branchId,
        frozenPackageSales,
        onValidatedSale,
      );
    const tourId = input.services.find(
      (s) => typeof s.metadata?.tourDepartureId === 'string',
    )?.metadata?.tourDepartureId;
    if (
      typeof tourId === 'string' &&
      (await this.saleCatalog(tourId, actor, branchId)).data.length
    )
      throw new BadRequestException('قیمت فروش معتبر نیست.');
    return undefined;
  }

  async validateContractSale(
    input: SalesContractCreateRequest,
    actor: AuthenticatedActor,
    branchId?: string,
    frozenPackageSales?: readonly PackagePublishedSaleV1[],
    onValidatedSale?: (
      fares: ReturnType<typeof contractPassengerFares>,
      stays: PackagePublishedSaleV1['stays'],
    ) => void,
  ) {
    const values = input.services
      .map((s) => s.metadata?.packagePublishedSale)
      .filter(Boolean);
    const hotel = input.hotelSelection;
    if (
      values.length !== 1 ||
      typeof values[0] !== 'string' ||
      values[0].length > 100000 ||
      !hotel?.rooms?.length
    )
      throw new BadRequestException('قیمت فروش معتبر نیست.');
    let quote: {
      tourDepartureId: string;
      items: { publicationId: string; roomCode: string }[];
      prices: { currencyCode: string; amount: string }[];
    };
    try {
      quote = JSON.parse(values[0]);
    } catch {
      throw new BadRequestException('قیمت فروش معتبر نیست.');
    }
    const tourId = input.services.find((s) => s.metadata?.tourDepartureId)
      ?.metadata?.tourDepartureId;
    if (
      !quote ||
      typeof tourId !== 'string' ||
      quote.tourDepartureId !== tourId ||
      !Array.isArray(quote.items) ||
      quote.items.length !== hotel.rooms.length
    )
      throw new BadRequestException('قیمت فروش معتبر نیست.');
    const catalog = frozenPackageSales
      ? { data: [...frozenPackageSales] }
      : await this.saleCatalog(tourId, actor, branchId);
    const selected = hotel.rooms.map((room, index) =>
      matchingPublishedRooms(catalog.data, {
        ...room,
        hotelId: hotel.hotelId,
        checkIn: hotel.checkInDate,
        checkOut: hotel.checkOutDate,
      }).find(
        (p) =>
          p.publicationId === quote.items[index]?.publicationId &&
          p.roomCode === quote.items[index]?.roomCode,
      ),
    );
    if (selected.some((p) => !p))
      throw new BadRequestException('قیمت فروش معتبر نیست.');
    if (
      JSON.stringify(
        publishedSaleTotals(selected as PackagePublishedSaleV1[]),
      ) !== JSON.stringify(quote.prices)
    )
      throw new BadRequestException('قیمت فروش معتبر نیست.');
    for (const [roomIndex, price] of selected.entries()) {
      if (!price?.stays) {
        if (hotel.additionalStays?.length)
          throw new BadRequestException(
            'اقامت اضافه در پکیج منتشرشده وجود ندارد.',
          );
        continue;
      }
      const actual = [
        {
          hotelId: hotel.hotelId,
          checkInDate: hotel.checkInDate,
          checkOutDate: hotel.checkOutDate,
          rooms: hotel.rooms,
        },
        ...(hotel.additionalStays ?? []),
      ];
      if (actual.length !== price.stays.length)
        throw new BadRequestException(
          'تمام اقامت‌های پکیج ترکیبی باید در قرارداد باشند.',
        );
      price.stays.forEach((stay, i) => {
        const current = actual[i],
          room = current?.rooms?.[roomIndex];
        if (
          !current ||
          current.hotelId !== stay.hotelId ||
          current.checkInDate !== stay.checkIn ||
          current.checkOutDate !== stay.checkOut ||
          !room ||
          !matchingPublishedRooms(
            [
              {
                ...price,
                hotelId: stay.hotelId,
                checkIn: stay.checkIn,
                checkOut: stay.checkOut,
                roomCode: stay.roomCode,
              },
            ],
            {
              ...room,
              hotelId: current.hotelId,
              checkIn: current.checkInDate,
              checkOut: current.checkOutDate,
            },
          ).length
        )
          throw new BadRequestException(
            'هتل، تاریخ و ترکیب اتاق اقامت‌ها با پکیج منتشرشده مطابقت ندارد.',
          );
      });
    }
    this.validateContractAmounts(input, quote.prices);
    onValidatedSale?.(
      contractPassengerFares(
        input,
        selected as PackagePublishedSaleV1[],
        catalog.data,
      ),
      selected[0]?.stays,
    );
    return hotel.hotelId;
  }

  validateContractAmounts(
    input: SalesContractCreateRequest,
    prices: readonly { currencyCode: string; amount: string }[],
  ) {
    if (Array.isArray(input.priceComponents)) {
      const baseline = new Map(
        prices.map((p) => [p.currencyCode, new Prisma.Decimal(p.amount)]),
      );
      for (const service of input.services.filter(
        (s) => s.metadata?.insuranceAgeSurcharge === true,
      )) {
        const extra = String(service.metadata!.extraToman ?? '0');
        if (!/^\d{1,15}$/.test(extra))
          throw new BadRequestException('قیمت فروش معتبر نیست.');
        baseline.set(
          'IRR',
          (baseline.get('IRR') ?? new Prisma.Decimal(0)).add(
            new Prisma.Decimal(extra).mul(10),
          ),
        );
      }
      const currencies = new Set([
        ...baseline.keys(),
        ...input.priceComponents.map((p) => p.currencyCode),
      ]);
      for (const code of currencies) {
        const parts = input.priceComponents.filter(
          (p) => p.currencyCode === code,
        );
        const base = parts
          .filter((p) => p.type === 'BASE')
          .reduce((n, p) => n.add(p.amount), new Prisma.Decimal(0));
        const discount = parts
          .filter((p) => p.type === 'DISCOUNT')
          .reduce((n, p) => n.add(p.amount), new Prisma.Decimal(0));
        const reference = baseline.get(code) ?? new Prisma.Decimal(0);
        if (
          !base.eq(reference) ||
          discount.gt(base) ||
          parts.some((part) => part.type !== 'BASE' && part.type !== 'DISCOUNT')
        )
          throw new BadRequestException('قیمت فروش معتبر نیست.');
      }
    }
  }

  async websitePublicationCandidates(actor: AuthenticatedActor) {
    if (!actor.permissions.includes('ticket_catalog.manage'))
      throw new ForbiddenException();
    const branchId = { in: [...actor.branchIds] };
    const [drafts, charterDepartures] = await Promise.all([
      this.database.client.packagePricingTourDraft.findMany({
        where: {
          branchId,
          publications: { some: {} },
          tour: { isActive: true, isDeleted: false },
        },
        select: {
          tourDepartureId: true,
          tour: { select: { version: true } },
          publications: { select: { tourVersion: true } },
        },
      }),
      this.database.client.tourDeparture.findMany({
        where: {
          branchId,
          isActive: true,
          isDeleted: false,
          package: { archivedAt: null },
          outboundOffer: { supplyType: 'COMPANY' },
          OR: [
            { returnOfferId: null },
            { returnOffer: { supplyType: 'COMPANY' } },
          ],
          excelPriceVersions: { some: {} },
        },
        select: {
          id: true,
          version: true,
          package: { select: { definition: true } },
          excelPriceVersions: {
            orderBy: { version: 'desc' },
            take: 1,
            select: { tourVersion: true },
          },
        },
      }),
    ]);
    const ids = new Set(
      drafts
        .filter((row) =>
          row.publications.some((p) => p.tourVersion === row.tour.version),
        )
        .map((row) => row.tourDepartureId),
    );
    for (const departure of charterDepartures) {
      const definition = departure.package
        .definition as unknown as TourPackageInputV1;
      if (
        departure.excelPriceVersions[0]?.tourVersion === departure.version &&
        definition.publicationStatus !== 'DRAFT' &&
        !definition.details?.isFloating
      )
        ids.add(departure.id);
    }
    return { data: [...ids] };
  }

  /** Sales contract selection requires an actual published hotel tariff for the departure. */
  async saleDepartures(actor: AuthenticatedActor) {
    if (!actor.permissions.includes('sales.contracts.create'))
      throw new ForbiddenException('مجوز ایجاد قرارداد وجود ندارد.');
    const { data: tours } = await this.pricing.pricingTourDepartures(actor);
    const eligible = tours.filter(
      (tour) =>
        actor.branchIds.includes(tour.branchId) &&
        tour.package.publicationStatus !== 'DRAFT' &&
        tour.isActive !== false &&
        tour.isDeleted !== true &&
        tour.outbound.status === 'ACTIVE' &&
        (!tour.returning || tour.returning.status === 'ACTIVE'),
    );
    if (!eligible.length) return { version: 1 as const, data: [] };
    const candidates = await this.database.client.tourDeparture.findMany({
      where: {
        id: { in: eligible.map((tour) => tour.id) },
        branchId: { in: [...actor.branchIds] },
        isActive: true,
        isDeleted: false,
        OR: [
          { pricingDrafts: { some: { publications: { some: {} } } } },
          { excelPriceVersions: { some: {} } },
        ],
      },
      select: { id: true },
    });
    const candidateIds = new Set(candidates.map((tour) => tour.id));
    const priced = eligible.filter((tour) => candidateIds.has(tour.id));
    const result: typeof eligible = [];
    // Limit expensive catalog reads, including shared and imported charter rates.
    for (let offset = 0; offset < priced.length; offset += 8) {
      const confirmed = await Promise.all(
        priced.slice(offset, offset + 8).map(async (tour) => {
          try {
            const { data } = await this.saleCatalog(
              tour.id,
              actor,
              tour.branchId,
            );
            return data.some((rate) => rate.hotelId && rate.prices.length)
              ? tour
              : null;
          } catch (error) {
            if (
              error instanceof NotFoundException ||
              error instanceof BadRequestException ||
              error instanceof ConflictException ||
              error instanceof UnprocessableEntityException
            )
              return null;
            throw error;
          }
        }),
      );
      result.push(...confirmed.filter((tour) => tour !== null));
    }
    return { version: 1 as const, data: result };
  }

  /** Resolve only the saved quote for an already authorized document. */
  async documentPassengerFares(
    input: SalesContractCreateRequest,
    actor: AuthenticatedActor,
    branchId: string,
  ) {
    if (
      !actor.permissions.includes('sales.export') ||
      !actor.branchIds.includes(branchId)
    )
      throw new ForbiddenException();
    const raw = input.services.find((s) => s.metadata?.packagePublishedSale)
      ?.metadata?.packagePublishedSale;
    if (typeof raw !== 'string' || raw.length > 100000) return;
    const quote = JSON.parse(raw) as {
      tourDepartureId: string;
      items: { publicationId: string }[];
    };
    const tourId = input.services.find((s) => s.metadata?.tourDepartureId)
      ?.metadata?.tourDepartureId;
    if (
      typeof tourId !== 'string' ||
      quote?.tourDepartureId !== tourId ||
      !Array.isArray(quote.items) ||
      !quote.items.length ||
      quote.items.length !== input.hotelSelection?.rooms?.length ||
      !quote.items.every((item) => typeof item?.publicationId === 'string')
    )
      return;
    const ids = [...new Set(quote.items.map((item) => item.publicationId))];
    const { data } = await this.readSaleCatalog(
      tourId,
      actor,
      branchId,
      false,
      ids,
    );
    let fares: ReturnType<typeof contractPassengerFares> | undefined;
    await this.validateContractSale(input, actor, branchId, data, (result) => {
      fares = result;
    });
    return fares;
  }

  async saleCatalog(
    tourId: string,
    actor: AuthenticatedActor,
    branchId?: string,
    includePassengerRates = false,
  ): Promise<{
    data: PackagePublishedSaleV1[];
    passengerRates?: PassengerRate[];
  }> {
    if (!actor.permissions.includes('sales.contracts.create'))
      throw new ForbiddenException('مجوز ایجاد قرارداد وجود ندارد.');
    return this.readSaleCatalog(tourId, actor, branchId, includePassengerRates);
  }

  private async readSaleCatalog(
    tourId: string,
    actor: AuthenticatedActor,
    branchId: string | undefined,
    includePassengerRates: boolean,
    publicationIds?: string[],
  ) {
    const grid = await this.pricing.tourCostGrid(
      tourId,
      actor,
      undefined,
      true,
    );
    if (branchId && grid.tour.branchId !== branchId)
      throw new ForbiddenException('مجوز ایجاد قرارداد وجود ندارد.');
    if (
      !publicationIds &&
      (grid.tour.isActive === false || grid.tour.isDeleted === true)
    )
      return { data: [] };
    const drafts = await this.database.client.packagePricingTourDraft.findMany({
      where: { tourDepartureId: tourId, branchId: grid.tour.branchId },
      include: {
        publications: {
          where: publicationIds
            ? { id: { in: publicationIds } }
            : { tourVersion: grid.tour.version },
          orderBy: { version: 'desc' },
          take: 1,
          include: { roomPrices: true },
        },
      },
    });
    const data: PackagePublishedSaleV1[] = [];
    const passengerRates: PassengerRate[] = [];
    for (const draft of drafts) {
      const batch = packageTourSelectionBatch(
        grid,
        draft.combinedPackId ?? draft.batchId ?? '',
      );
      const publication = draft.publications[0];
      if (!publication) continue;
      const combinedQuotes = (Array.isArray(publication.hotelCombinations)
        ? publication.hotelCombinations
        : []) as unknown as CombinedHotelQuoteV1[];
      const combinedPrices = combinedQuotes.map((q) => ({
        hotelRateId:
          (q.kind ? q.definition.hotelGroupId : undefined) ??
          q.definition.registeredRate?.rateId ??
          q.definition.rooms[0]!.rateId,
        roomCode: q.roomCode,
        roomTypeName: q.stays.map((s) => s.roomTypeName).join(' / '),
        currencyAmounts: q.prices.map((p) => ({
          currencyCode: p.currencyCode,
          sale: p.amount,
          priceBasis: 'HOTEL_ONLY',
          ...(q.kind ? { childFare: hotelChildBed(q.kind) } : {}),
        })),
      }));
      const hotelOnlyDoubles = new Set<string>();
      const doubleSales = new Map<string, PackagePublishedSaleV1>();
      const groupSales = new Map<string, PackagePublishedSaleV1[]>();
      const addSale = (group: string, sale: PackagePublishedSaleV1) => {
        data.push(sale);
        const rows = groupSales.get(group) ?? [];
        rows.push(sale);
        groupSales.set(group, rows);
      };
      const hotelCompanions = new Map<
        string,
        Set<'infant' | 'childWithoutBed'>
      >();
      const readFields = () =>
        Array.isArray(publication.priceFields)
          ? validateTourPriceFields(publication.priceFields)
          : tourPriceFields({
              currencyCode: publication.currencyCode,
              adultFlightSale: publication.adultFlightSale.toString(),
              adultFlightSaleCurrencyCode:
                publication.adultFlightSaleCurrencyCode,
              childFlightSale: publication.childFlightSale.toString(),
              childFlightSaleCurrencyCode:
                publication.childFlightSaleCurrencyCode,
              businessUplift: publication.businessUplift.toString(),
              businessUpliftCurrencyCode:
                publication.businessUpliftCurrencyCode,
            });
      let fields: ReturnType<typeof readFields> | undefined;
      const supplements: { group: string; sale: PackagePublishedSaleV1 }[] = [];
      const pricedRooms: {
        group: string;
        identity: NonNullable<ReturnType<typeof packageRoomIdentity>>;
        childFare: TourRoomCurrencyAmount['childFare'];
        info: Pick<
          PassengerRate,
          'hotelId' | 'roomTypeName' | 'checkIn' | 'checkOut'
        >;
        hotel: PassengerRate['hotel'];
        flight: PassengerRate['flight'];
      }[] = [];
      // Hotel tariffs may span infant/child/adult flight boundaries. Preserve
      // their stored hotel band but expose only exact, uniformly priced quotes.
      const roomPrices = publication.roomPrices.flatMap((price) => {
        const identity = packageRoomIdentity(price.roomCode);
        const amounts =
          price.currencyAmounts as unknown as TourRoomCurrencyAmount[];
        if (
          !identity ||
          !Array.isArray(amounts) ||
          !amounts.length ||
          !amounts.every((p) => p.priceBasis === 'HOTEL_ONLY')
        )
          return [price];
        let variants: (typeof identity.childAges)[] = [[]];
        for (const band of identity.childAges) {
          const boundaries = [
            band.min,
            ...[2, 12].filter(
              (age) => age > band.min && age < band.maxExclusive,
            ),
            band.maxExclusive,
          ];
          const options = boundaries.slice(0, -1).map((min, index) => ({
            min,
            maxExclusive: boundaries[index + 1]!,
          }));
          if (variants.length * options.length > 4096)
            throw new BadRequestException('Too many age combinations');
          variants = variants.flatMap((prefix) =>
            options.map((option) => [...prefix, option]),
          );
        }
        return variants.map((childAges) => ({
          ...price,
          roomCode: packageRoomCode({ ...identity, childAges }),
        }));
      });
      for (const price of [...roomPrices, ...combinedPrices]) {
        const combination = combinedQuotes.find(
          (q) => q.roomCode === price.roomCode,
        );
        const row = combination
          ? {
              batchId: '',
              hotelId: combination.stays[0]!.hotelId,
              hotelName: combination.stays.map((s) => s.hotelName).join(' / '),
            }
          : batch?.rows.find((r) => r.id === price.hotelRateId);
        const identity = packageRoomIdentity(price.roomCode);
        if (!row || !identity) continue;
        const availableRooms = batch?.rows.find(
          (r) => r.id === price.hotelRateId,
        )?.roomRates;
        if (
          !publicationIds &&
          !combination &&
          availableRooms &&
          !availableRooms.some(
            (room) => room.roomTypeId === identity.roomTypeId,
          )
        )
          continue;

        let publishedRoomCode = price.roomCode;
        const hotelStay = packageHotelStay(grid, row.batchId);
        const amounts =
          price.currencyAmounts as unknown as TourRoomCurrencyAmount[];
        if (!Array.isArray(amounts)) continue;
        const group = JSON.stringify([
          price.hotelRateId,
          identity.roomTypeId,
          identity.adults === 0
            ? childTariffBaseBoard(identity.board)
            : identity.board,
          combination?.stays.map((stay) => [
            stay.hotelId,
            stay.roomTypeId,
            stay.checkIn,
            stay.checkOut,
          ]),
        ]);
        let prices = amounts.map((p) => ({
          currencyCode: p.currencyCode,
          amount: p.sale,
        }));
        // The marker is immutable with each new row. Old combined publications
        // have no marker and must never receive their airfare a second time.
        if (
          amounts.length &&
          amounts.every((p) => p.priceBasis === 'HOTEL_ONLY')
        ) {
          fields ??= readFields();
          if (
            !combination &&
            identity.adults === 2 &&
            !identity.childAges.length
          )
            hotelOnlyDoubles.add(group);
          const values = tourPriceFieldValues(fields);
          const hotel = batch?.rows.find((r) => r.id === price.hotelRateId);
          const childFare =
            amounts[0]?.childFare ??
            (hotel && !combination
              ? packageChildFare(
                  identity,
                  hotel.roomRates?.find(
                    (room) => room.roomTypeId === identity.roomTypeId,
                  )?.occupancyRates ?? [],
                  hotel.currencyCode ??
                    batch?.currencyCode ??
                    publication.currencyCode,
                  hotelStay.checkIn,
                  hotelStay.checkOut,
                )
              : undefined);
          // Restrict published no-bed fares without mutating the hotel tariff.
          if (
            (childFare === 'WITHOUT_BED' ||
              childFare === 'WITHOUT_BED_FLIGHT_INCLUDED') &&
            identity.childAges.length === 1
          ) {
            const band = identity.childAges[0]!;
            if (band.min >= 6 || band.maxExclusive <= 2) continue;
            identity.childAges = [
              {
                min: Math.max(2, band.min),
                maxExclusive: Math.min(6, band.maxExclusive),
              },
            ];
            if (!combination) publishedRoomCode = packageRoomCode(identity);
          }
          if (
            identity.childAges.length === 1 &&
            [0, 2].includes(identity.adults)
          ) {
            const covered = hotelCompanions.get(group) ?? new Set();
            if (identity.childAges[0]!.maxExclusive <= 2) covered.add('infant');
            if (
              childFare === 'WITHOUT_BED' ||
              childFare === 'WITHOUT_BED_FLIGHT_INCLUDED'
            )
              covered.add('childWithoutBed');
            hotelCompanions.set(group, covered);
          }
          const airfare = calculateTourRoom({
            childSupplement: identity.adults === 0,
            basePerNight: '0',
            factor: '1',
            nights: 1,
            hotelCurrency: publication.currencyCode,
            adjustment: { direction: 'increase', mode: 'percent', value: '0' },
            adults:
              identity.adults +
              identity.childAges.filter((a) => a.min >= 12).length,
            children:
              childFare === 'WITHOUT_BED_FLIGHT_INCLUDED'
                ? 0
                : identity.childAges.filter(
                    (a) => a.min >= 2 && a.maxExclusive <= 12,
                  ).length,
            infants: identity.childAges.filter((a) => a.maxExclusive <= 2)
              .length,
            infantFlight: fields.find((f) => f.kind === 'infantFlight'),
            adultFlight: {
              amount: values.adultFlightSale,
              currencyCode: values.adultFlightSaleCurrencyCode,
            },
            childFlight: {
              amount: values.childFlightSale,
              currencyCode: values.childFlightSaleCurrencyCode,
            },
            businessUplift: {
              amount: values.businessUplift,
              currencyCode: values.businessUpliftCurrencyCode,
            },
            businessCabin:
              grid.tour.outbound.cabinClassCode === 'BUSINESS' ||
              grid.tour.returning?.cabinClassCode === 'BUSINESS',
            commissionPercent: '0',
          }).currencyAmounts;
          const flight = airfare
            .filter((p) => !/^0(?:\.0+)?$/.test(p.sale))
            .map((p) => ({ currencyCode: p.currencyCode, amount: p.sale }));
          if (includePassengerRates && !combination) {
            pricedRooms.push({
              group,
              identity,
              childFare,
              info: {
                hotelId: row.hotelId,
                roomTypeName: price.roomTypeName ?? '',
                ...hotelStay,
              },
              hotel: prices,
              flight,
            });
          }
          prices = publishedSaleTotals([{ prices }, { prices: flight }]);
        }
        const sale: PackagePublishedSaleV1 = {
          publicationId: publication.id,
          hotelId: row.hotelId,
          hotelName: row.hotelName,
          roomTypeName: price.roomTypeName ?? '',
          roomCode: publishedRoomCode,
          checkIn: combination?.stays[0]?.checkIn ?? hotelStay.checkIn,
          checkOut: combination?.stays[0]?.checkOut ?? hotelStay.checkOut,
          ...(combination ? { stays: combination.stays } : {}),
          prices,
        };
        if (identity.adults === 0) {
          const roomCode = packageRoomCode({ ...identity, adults: 2 });
          supplements.push({
            group,
            sale: {
              ...sale,
              roomCode: combination
                ? JSON.stringify({
                    ...JSON.parse(sale.roomCode),
                    identity: roomCode,
                  })
                : roomCode,
              ...(combination
                ? {
                    stays: combination.stays.map((stay) => ({
                      ...stay,
                      roomCode: packageRoomCode({
                        ...identity,
                        roomTypeId: stay.roomTypeId,
                        adults: 2,
                      }),
                    })),
                  }
                : {}),
            },
          });
        } else {
          addSale(group, sale);
          if (identity.adults === 2 && !identity.childAges.length)
            doubleSales.set(group, sale);
        }
      }
      for (const { group, sale } of supplements) {
        const double = doubleSales.get(group);
        if (double)
          addSale(group, {
            ...sale,
            prices: publishedSaleTotals([double, sale]),
          });
      }
      // Website and booking use the same published quote, even when the
      // operator set a package supplement without a corresponding hotel tariff.
      const configuredCompanions = [
        {
          field: 'childNoBed',
          kind: 'childWithoutBed',
          label: 'کودک بدون تخت',
          min: 2,
          maxExclusive: 6,
        },
        {
          field: 'infantFlight',
          kind: 'infant',
          label: 'نوزاد',
          min: 0,
          maxExclusive: 2,
        },
      ] as const;
      for (const [group, double] of doubleSales) {
        if (!hotelOnlyDoubles.has(group)) continue;
        const identity = packageRoomIdentity(double.roomCode)!;
        for (const companion of configuredCompanions) {
          const field = fields?.find((f) => f.kind === companion.field);
          if (
            !field?.amount ||
            (companion.kind === 'infant' && !/[1-9]/.test(field.amount)) ||
            hotelCompanions.get(group)?.has(companion.kind)
          )
            continue;
          const prices = publishedSaleTotals([{ prices: [field] }]);
          addSale(group, {
            ...double,
            roomCode: packageRoomCode({
              ...identity,
              board: identity.board + ' · ' + companion.label,
              childAges: [
                { min: companion.min, maxExclusive: companion.maxExclusive },
              ],
            }),
            prices: publishedSaleTotals([double, { prices }]),
          });
          if (includePassengerRates)
            passengerRates.push({
              kind: companion.kind,
              hotelId: double.hotelId,
              roomTypeName: double.roomTypeName,
              checkIn: double.checkIn,
              checkOut: double.checkOut,
              childAgeMin: companion.min,
              childAgeMaxExclusive: companion.maxExclusive,
              hotel: [],
              flight: [],
              total: prices,
            });
        }
      }
      for (const [group, double] of doubleSales) {
        if (!hotelOnlyDoubles.has(group)) continue;
        const rooms = groupSales.get(group)!.filter((row) => !row.stays);
        const existing = new Set(rooms.map((room) => room.roomCode));
        const companions = rooms.flatMap((sale) => {
          const identity = packageRoomIdentity(sale.roomCode)!;
          const [band] = identity.childAges;
          return identity.adults === 2 &&
            identity.childAges.length === 1 &&
            band
            ? [{ sale, identity, band }]
            : [];
        });
        const children = companions.filter(
          (r) => r.band.min >= 2 && r.band.maxExclusive <= 12,
        );
        const isWithoutBed = (child: (typeof children)[number]) =>
          child.identity.board.endsWith(' · کودک بدون تخت');
        const withBed = children.filter((child) => !isWithoutBed(child));
        for (const withoutBed of children.filter(isWithoutBed)) {
          const supplement = subtractPassengerAmounts(
            withoutBed.sale.prices,
            double.prices,
          );
          if (!supplement) continue;
          for (const child of withBed) {
            const roomCode = packageRoomCode({
              ...child.identity,
              board:
                childTariffBaseBoard(child.identity.board) +
                ' · کودک با تخت + کودک بدون تخت',
              childAges: [child.band, withoutBed.band],
            });
            if (existing.has(roomCode)) continue;
            existing.add(roomCode);
            data.push({
              ...child.sale,
              roomCode,
              prices: publishedSaleTotals([child.sale, { prices: supplement }]),
            });
          }
        }
        for (const infant of companions.filter(
          (r) => r.band.maxExclusive <= 2,
        )) {
          const supplement = subtractPassengerAmounts(
            infant.sale.prices,
            double.prices,
          );
          if (!supplement) continue;
          for (const child of children) {
            const roomCode = packageRoomCode({
              ...child.identity,
              childAges: [infant.band, child.band],
            });
            if (existing.has(roomCode)) continue;
            existing.add(roomCode);
            data.push({
              ...child.sale,
              roomCode,
              prices: publishedSaleTotals([child.sale, { prices: supplement }]),
            });
          }
        }
      }
      for (const rows of groupSales.values())
        data.push(...combinedSaleCompanions(rows, fields ?? []));
      const doubles = new Map(
        pricedRooms
          .filter(
            (row) =>
              row.identity.adults === 2 && !row.identity.childAges.length,
          )
          .map((row) => [row.group, row]),
      );
      for (const row of pricedRooms) {
        const { adults, childAges } = row.identity;
        const base = doubles.get(row.group);
        let rate: PassengerRate | null = null;
        if (!childAges.length && adults === 1)
          rate = passengerRate(
            { ...row.info, kind: 'single' },
            row.hotel,
            row.flight,
          );
        if (!childAges.length && adults === 2)
          rate = passengerRate(
            { ...row.info, kind: 'double' },
            row.hotel,
            row.flight,
            undefined,
            2,
          );
        if (!childAges.length && adults === 3 && base)
          rate = passengerRate(
            { ...row.info, kind: 'extra' },
            row.hotel,
            row.flight,
            base,
          );
        const childKind =
          childAges[0]?.maxExclusive !== undefined &&
          childAges[0].maxExclusive <= 2
            ? 'infant'
            : row.childFare === 'WITH_BED'
              ? 'childWithBed'
              : row.childFare === 'WITHOUT_BED' ||
                  row.childFare === 'WITHOUT_BED_FLIGHT_INCLUDED'
                ? 'childWithoutBed'
                : undefined;
        if (
          (adults === 0 || (adults === 2 && base)) &&
          childAges.length === 1 &&
          childKind
        )
          rate = passengerRate(
            {
              ...row.info,
              kind: childKind,
              childAgeMin: childAges[0]!.min,
              childAgeMaxExclusive: childAges[0]!.maxExclusive,
            },
            row.hotel,
            row.flight,
            adults === 0 ? undefined : base,
          );
        // The website receives the same final per-traveler representation as
        // charter Excel. Consumers must not append the flight footer again.
        if (rate)
          passengerRates.push({
            ...rate,
            hotel: [],
            flight: [],
            total: [...rate.total].sort((a, b) =>
              a.currencyCode.localeCompare(b.currencyCode),
            ),
          });
      }
    }
    if (publicationIds && !data.length) {
      const versions =
        await this.database.client.packagePricingCharterExcelVersion.findMany({
          where: { tourDepartureId: tourId, id: { in: publicationIds } },
          select: { id: true, rows: true },
        });
      for (const version of versions) {
        const saved = (
          version.rows as unknown as { sales?: PackagePublishedSaleV1[] }
        )?.sales;
        if (Array.isArray(saved))
          data.push(
            ...saved.map((sale) => ({ ...sale, publicationId: version.id })),
          );
      }
    }
    const catalog =
      publicationIds || data.length || !this.charterExcel
        ? data
        : await this.charterExcel.catalog(grid.tour);
    return includePassengerRates
      ? {
          data: catalog,
          passengerRates: data.length
            ? passengerRates
            : charterPassengerRates(catalog),
        }
      : { data: catalog };
  }

  async get(
    tourId: string,
    batchId: string,
    actor: AuthenticatedActor,
  ): Promise<PackageTourDraftV1 | null> {
    const grid = await this.pricing.tourCostGrid(tourId, actor);
    const draft = await this.database.client.packagePricingTourDraft.findFirst({
      where: {
        tourDepartureId: tourId,
        branchId: grid.tour.branchId,
        OR: [{ batchId }, { combinedPackId: batchId }],
      },
      include: { adjustments: { orderBy: { hotelRateId: 'asc' } } },
    });
    const target = packageTourSelectionBatch(grid, batchId);
    if (draft) return currentHotelDraft(this.toDraft(draft), target);
    if (!target || target.registeredHotelRates) return null;
    const source =
      await this.database.client.reservationHotelRateBatch.findUnique({
        where: { id: batchId },
        select: { packId: true, version: true },
      });
    if (!source?.packId) return null;
    const prior = await this.database.client.packagePricingTourDraft.findFirst({
      where: {
        tourDepartureId: tourId,
        branchId: grid.tour.branchId,
        batch: { packId: source.packId, version: { lt: source.version } },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        adjustments: true,
        batch: { include: { rows: { include: { roomRates: true } } } },
      },
    });
    if (
      !prior?.batch ||
      (prior.hotelCombinations &&
        Array.isArray(prior.hotelCombinations) &&
        prior.hotelCombinations.length)
    )
      return null;
    const references = new Set<string>([
      ...(Array.isArray(prior.selectedHotelRateIds)
        ? (prior.selectedHotelRateIds as string[])
        : []),
      ...(Array.isArray(prior.roomSaleOverrides)
        ? (prior.roomSaleOverrides as unknown as { hotelRateId: string }[]).map(
            (s) => s.hotelRateId,
          )
        : []),
      ...prior.adjustments.map((a) => a.hotelRateId),
    ]);
    const sources =
      await this.database.client.reservationHotelRateBatch.findMany({
        where: {
          branchId: grid.tour.branchId,
          OR: [
            { id: prior.batch.id },
            { rows: { some: { id: { in: [...references] } } } },
          ],
        },
        include: {
          rows: { include: { roomRates: true } },
          pack: { select: { currentVersion: true } },
        },
      });
    const versions =
      await this.database.client.reservationHotelRateBatch.findMany({
        where: {
          packId: { in: sources.flatMap((b) => (b.packId ? [b.packId] : [])) },
        },
        select: { id: true, packId: true, version: true },
      });
    const successors = new Map(
      sources.flatMap((b) => {
        const current = versions.find(
          (v) => v.packId === b.packId && v.version === b.pack?.currentVersion,
        );
        return current ? [[b.id, current.id] as const] : [];
      }),
    );
    const previousBatches: (typeof target)[] = sources.map((source) => ({
      ...target,
      id: source.id,
      checkIn: source.checkIn.toISOString().slice(0, 10),
      checkOut: source.checkOut.toISOString().slice(0, 10),
      rows: source.rows.map((row) => ({
        ...row,
        brokerId: row.registeredBrokerId ?? row.brokerId,
        version: 1 as const,
        observedAt: source.createdAt.toISOString(),
        basePerNight: row.base.toString(),
        currencyCode: row.currency,
        factors:
          row.factors as unknown as (typeof target.rows)[number]['factors'],
        roomRates: row.roomRates.map((room) => ({
          ...room,
          factor: room.factor.toString(),
          occupancyRates: (Array.isArray(room.occupancyRates)
            ? room.occupancyRates
            : []) as unknown as NonNullable<
            (typeof target.rows)[number]['roomRates'][number]['occupancyRates']
          >,
        })),
      })),
    }));
    const old = {
      ...target,
      id: prior.batch.id,
      rows: previousBatches.flatMap((b) => b.rows),
    };
    try {
      return rebaseHotelDraft(
        this.toDraft(prior),
        old,
        target,
        grid,
        previousBatches,
        successors,
      );
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'بازیابی تعدیل معتبر نیست.',
      );
    }
  }

  private saleCurrencies(input: PackageTourDraftSaveV1) {
    const adultCurrency =
      input.adultFlightSaleCurrencyCode ?? input.currencyCode;
    const childCurrency =
      input.childFlightSaleCurrencyCode ?? input.currencyCode;
    const businessCurrency =
      input.businessUpliftCurrencyCode ?? input.currencyCode;
    const commissionMode = input.commissionMode ?? 'percent';
    const commissionCurrency =
      input.commissionCurrencyCode ?? input.currencyCode;
    return {
      adultCurrency,
      childCurrency,
      businessCurrency,
      commissionMode,
      commissionCurrency,
    };
  }

  async save(
    input: PackageTourDraftSaveV1,
    actor: AuthenticatedActor,
  ): Promise<PackageTourDraftV1> {
    if (!input || typeof input !== 'object')
      throw new BadRequestException('پیش‌نویس قیمت معتبر نیست.');
    let priceFields: PackageTourDraftSaveV1['priceFields'];
    if (input.priceFields !== undefined) {
      try {
        priceFields = validateTourPriceFields(input.priceFields);
      } catch (error) {
        throw new BadRequestException(
          error instanceof Error ? error.message : 'ردیف قیمت معتبر نیست.',
        );
      }
      input = { ...input, ...tourPriceFieldValues(priceFields), priceFields };
    }
    const {
      adultCurrency,
      childCurrency,
      businessCurrency,
      commissionMode,
      commissionCurrency,
    } = this.saleCurrencies(input);
    if (
      input?.version !== 1 ||
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 0 ||
      !/^[A-Z]{3}$/.test(input.currencyCode ?? '') ||
      !/^[A-Z]{3}$/.test(adultCurrency) ||
      !/^[A-Z]{3}$/.test(childCurrency) ||
      !/^[A-Z]{3}$/.test(businessCurrency) ||
      !['percent', 'fixed'].includes(commissionMode) ||
      !/^[A-Z]{3}$/.test(commissionCurrency)
    )
      throw new BadRequestException('پیش‌نویس قیمت معتبر نیست.');
    const peers: PackageTourCostGridV1[] = [];
    const grid = await this.pricing.tourCostGrid(
      input.tourDepartureId,
      actor,
      peers,
    );
    if (
      input.usdPerEur != null &&
      (typeof input.usdPerEur !== 'string' ||
        !validUsdPerEur(input.usdPerEur) ||
        input.convertToRial ||
        !Array.isArray(input.selectedRoomKeys) ||
        !input.selectedHotelRateIds?.length)
    )
      throw new BadRequestException('نرخ تبدیل دلار به یورو معتبر نیست.');
    const rialConversion = input.convertToRial
      ? await this.buyRates()
      : input.usdPerEur
        ? { EUR_PER_USD: input.usdPerEur }
        : null;
    const separate = input.singlePeriodGroupId !== undefined;
    const expected = input.expectedPeriodIds;
    const members = (grid.tour.pricePeriods ?? []).map((p) => p.id);
    if (
      (separate &&
        (!grid.tour.priceGroupId ||
          input.singlePeriodGroupId !== grid.tour.priceGroupId ||
          !members.includes(grid.tour.id))) ||
      (expected !== undefined &&
        (!Array.isArray(expected) ||
          expected.length !== members.length ||
          members.some((id) => !expected.includes(id))))
    )
      throw new ConflictException(
        'بازه‌های گروه تغییر کرده‌اند. نوبت را دوباره انتخاب کنید.',
      );
    const setKey = grid.tour.priceGroupId && !separate ? randomUUID() : null;
    const write = this.prepareSave(input, grid, actor, rialConversion, setKey);
    const versions =
      !separate && peers.length && expected
        ? await this.database.client.packagePricingTourDraft.findMany({
            where: {
              branchId: grid.tour.branchId,
              tourDepartureId: { in: peers.map((p) => p.tour.id) },
            },
            select: {
              tourDepartureId: true,
              combinedPackId: true,
              batchId: true,
              version: true,
            },
          })
        : null;
    const siblings = (separate ? [] : peers).map((peer) => {
      const mapped = pairedDraft(input, grid, peer);
      const version = versions?.find(
        (p) =>
          p.tourDepartureId === peer.tour.id &&
          (p.combinedPackId ?? p.batchId) === mapped.batchId,
      )?.version;
      return this.prepareSave(
        versions ? { ...mapped, expectedVersion: version ?? 0 } : mapped,
        peer,
        actor,
        rialConversion,
        setKey,
      );
    });
    return this.writeGroup(grid, write, siblings, peers);
  }

  private prepareSave(
    input: PackageTourDraftSaveV1,
    grid: PackageTourCostGridV1,
    actor: AuthenticatedActor,
    rialConversion: Record<string, string> | null,
    setKey: string | null,
  ) {
    const priceFields = input.priceFields;
    const {
      adultCurrency,
      childCurrency,
      businessCurrency,
      commissionMode,
      commissionCurrency,
    } = this.saleCurrencies(input);
    const combined = grid.tour.package.details?.destinations?.length
      ? (() => {
          try {
            const q = quoteCombinedHotels(grid, input.hotelCombinations ?? []);
            if (!q.length) throw Error('حداقل یک ترکیب کامل هتل لازم است.');
            return q;
          } catch (e) {
            throw new BadRequestException(
              e instanceof Error ? e.message : 'ترکیب معتبر نیست.',
            );
          }
        })()
      : undefined;
    if (combined)
      input = {
        ...input,
        selectedHotelRateIds: [],
        selectedRoomKeys: [],
        roomSaleOverrides: [],
        adjustments: [],
      };
    if (!combined && input.hotelCombinations?.length)
      throw new BadRequestException('این تور ترکیبی نیست.');
    const batch = packageTourSelectionBatch(
      grid,
      input.batchId,
      Array.isArray(input.selectedRoomKeys),
    );
    if (!batch || input.currencyCode !== batch.currencyCode)
      throw new BadRequestException('بازه خرید و ارز همان نوبت تور لازم است.');
    if (
      combined?.some(({ definition }) =>
        batch.registeredHotelRates
          ? definition.registeredRate?.packId !== batch.id
          : Boolean(definition.registeredRate),
      )
    )
      throw new BadRequestException(
        'بستهٔ نرخ ترکیبی برای این نوبت معتبر نیست.',
      );
    if (
      input.selectedHotelRateIds !== undefined &&
      (!Array.isArray(input.selectedHotelRateIds) ||
        input.selectedHotelRateIds.length > 500 ||
        new Set(input.selectedHotelRateIds).size !==
          input.selectedHotelRateIds.length ||
        input.selectedHotelRateIds.some(
          (id) =>
            typeof id !== 'string' || !batch.rows.some((row) => row.id === id),
        ))
    )
      throw new BadRequestException(
        'هتل‌های منتخب باید متعلق به همین بازه باشند.',
      );
    if (
      input.selectedRoomKeys !== undefined &&
      (!Array.isArray(input.selectedRoomKeys) ||
        input.selectedRoomKeys.length > 1500 ||
        new Set(input.selectedRoomKeys).size !==
          input.selectedRoomKeys.length ||
        input.selectedRoomKeys.some(
          (k) => typeof k !== 'string' || k.length > 2000,
        ))
    )
      throw new BadRequestException('قیمت فروش معتبر نیست.');
    if (
      input.convertToRial !== undefined &&
      typeof input.convertToRial !== 'boolean'
    )
      throw new BadRequestException('پیش‌نویس قیمت معتبر نیست.');
    const event = input.hotelEvent;
    if (
      event != null &&
      (combined ||
        !['CHRISTMAS', 'HALLOWEEN'].includes(event.kind) ||
        !Array.isArray(event.hotelRateIds) ||
        event.hotelRateIds.length > 500 ||
        new Set(event.hotelRateIds).size !== event.hotelRateIds.length ||
        event.hotelRateIds.some(
          (id) =>
            typeof id !== 'string' || !input.selectedHotelRateIds?.includes(id),
        ))
    )
      throw new BadRequestException(
        'هتل‌های منتخب باید متعلق به همین بازه باشند.',
      );
    if (rialConversion && !rialConversion.EUR_PER_USD) {
      try {
        packageFieldsToRial(tourPriceFields(input), rialConversion);
        for (const row of batch.rows.filter(
          (r) =>
            !input.selectedHotelRateIds ||
            input.selectedHotelRateIds.includes(r.id),
        ))
          packageAmountToRial(
            '1',
            row.currencyCode ?? batch.currencyCode,
            rialConversion,
          );
      } catch (error) {
        throw new BadRequestException(
          error instanceof Error ? error.message : 'نرخ خرید ارز موجود نیست.',
        );
      }
    }
    let roomSaleOverrides;
    try {
      roomSaleOverrides =
        input.roomSaleOverrides === undefined
          ? undefined
          : validatePackageRoomSales(input.roomSaleOverrides);
      for (const item of roomSaleOverrides ?? []) {
        const row = batch.rows.find((row) => row.id === item.hotelRateId);
        if (!row) throw Error('قیمت فروش باید متعلق به همین بازه باشد.');
        const allowed = new Set([
          row.currencyCode ?? batch.currencyCode,
          ...(rialConversion?.EUR_PER_USD
            ? ['EUR']
            : rialConversion
              ? ['IRR']
              : []),
          adultCurrency,
          childCurrency,
          businessCurrency,
          commissionCurrency,
          ...(priceFields ?? []).map((field) => field.currencyCode),
        ]);
        if (!allowed.has(item.currencyCode))
          throw Error('ارز قیمت فروش متعلق به این پکیج نیست.');
      }
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'قیمت فروش معتبر نیست.',
      );
    }
    const adult = amount(
      input.adultFlightSale,
      adultCurrency === 'IRR' ? 0 : 2,
    );
    const child = amount(
      input.childFlightSale,
      childCurrency === 'IRR' ? 0 : 2,
    );
    const business = amount(
      input.businessUplift,
      businessCurrency === 'IRR' ? 0 : 2,
    );
    if (
      (input.familyAdults !== undefined &&
        (!Number.isSafeInteger(input.familyAdults) ||
          input.familyAdults < 1 ||
          input.familyAdults > 20)) ||
      (input.familyChildren !== undefined &&
        (!Number.isSafeInteger(input.familyChildren) ||
          input.familyChildren < 0 ||
          input.familyChildren > 20))
    )
      throw new BadRequestException('ترکیب مسافر اتاق خانوادگی معتبر نیست.');
    const commissionPercent = amount(input.commissionPercent, 2);
    if (commissionMode === 'percent' && commissionPercent.gt(100))
      throw new BadRequestException('کمیسیون نمی‌تواند بیش از ۱۰۰ درصد باشد.');
    const commissionAmount = amount(
      input.commissionAmount ?? '0',
      commissionCurrency === 'IRR' ? 0 : 2,
    );
    if (!Array.isArray(input.adjustments) || input.adjustments.length > 500)
      throw new BadRequestException('ردیف‌های تغییر قیمت معتبر نیستند.');
    const rowIds = new Set(batch.rows.map((row) => row.id));
    const seen = new Set<string>();
    const adjustments = input.adjustments.map((item) => {
      if (
        !rowIds.has(item.hotelRateId) ||
        seen.has(item.hotelRateId) ||
        !['increase', 'decrease'].includes(item.direction) ||
        !['percent', 'fixed'].includes(item.mode)
      )
        throw new BadRequestException(
          'تغییر قیمت باید متعلق به یک ردیف همین بازه باشد.',
        );
      seen.add(item.hotelRateId);
      const rowCurrency =
        batch.rows.find((row) => row.id === item.hotelRateId)?.currencyCode ??
        batch.currencyCode;
      const value = amount(
        item.value,
        item.mode === 'fixed' && rowCurrency === 'IRR' ? 0 : 2,
      );
      if (item.mode === 'percent' && value.gt(100))
        throw new BadRequestException('درصد تغییر قیمت بیش از ۱۰۰ مجاز نیست.');
      return {
        hotelRateId: item.hotelRateId,
        direction: item.direction,
        mode: item.mode,
        value,
      };
    });
    return async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${input.tourDepartureId + ':' + input.batchId}, 0))`,
      );
      const existing = await tx.packagePricingTourDraft.findUnique({
        where: {
          ...(batch.registeredHotelRates &&
          !batch.registeredHotelRates.independent
            ? {
                tourDepartureId_combinedPackId: {
                  tourDepartureId: input.tourDepartureId,
                  combinedPackId: batch.id,
                },
              }
            : {
                tourDepartureId_batchId: {
                  tourDepartureId: input.tourDepartureId,
                  batchId: batch.id,
                },
              }),
        },
      });
      if ((existing?.version ?? 0) !== input.expectedVersion)
        throw new ConflictException(
          'پیش‌نویس هم‌زمان تغییر کرده است؛ دوباره بارگذاری کنید.',
        );
      const storedFields =
        priceFields ??
        (Array.isArray(existing?.priceFields)
          ? validateTourPriceFields(existing.priceFields).map((field) => {
              if (
                field.kind === 'custom' ||
                field.kind === 'infantFlight' ||
                field.kind === 'childNoBed'
              )
                return field;
              const legacy = tourPriceFields({
                ...input,
                priceFields: undefined,
              }).find((item) => item.kind === field.kind)!;
              return {
                ...field,
                amount: legacy.amount,
                currencyCode: legacy.currencyCode,
                mode: legacy.mode,
              };
            })
          : undefined);
      const combinationData = combined
        ? {
            hotelCombinations: combined.map(
              (q) => q.definition,
            ) as unknown as Prisma.InputJsonValue,
          }
        : {};
      const priorEvent =
        existing?.hotelEvent as PackageTourDraftSaveV1['hotelEvent'];
      const nextEvent = event === undefined ? priorEvent : event;
      const hotelEvent =
        !combined && nextEvent?.hotelRateIds
          ? {
              kind: nextEvent.kind,
              hotelRateIds: nextEvent.hotelRateIds.filter(
                (id) =>
                  !input.selectedHotelRateIds ||
                  input.selectedHotelRateIds.includes(id),
              ),
            }
          : Prisma.DbNull;
      const fieldsData =
        storedFields === undefined
          ? {}
          : {
              ...tourPriceFieldValues(storedFields),
              priceFields: storedFields as unknown as Prisma.InputJsonValue,
            };
      const selectedData =
        input.selectedHotelRateIds === undefined
          ? {}
          : {
              ...(input.selectedRoomKeys === undefined
                ? {}
                : {
                    selectedRoomKeys: [
                      ...input.selectedRoomKeys,
                    ] as Prisma.InputJsonValue,
                  }),
              selectedHotelRateIds: [
                ...input.selectedHotelRateIds,
              ] as Prisma.InputJsonValue,
            };
      const roomSalesData =
        roomSaleOverrides === undefined
          ? {}
          : {
              roomSaleOverrides:
                roomSaleOverrides as unknown as Prisma.InputJsonValue,
            };
      const now = new Date();
      const draft = existing
        ? await tx.packagePricingTourDraft.update({
            where: { id: existing.id },
            data: {
              version: { increment: 1 },
              priceSetKey: setKey,
              currencyCode: input.currencyCode,
              adultFlightSale: adult,
              adultFlightSaleCurrencyCode: adultCurrency,
              childFlightSale: child,
              childFlightSaleCurrencyCode: childCurrency,
              businessUplift: business,
              businessUpliftCurrencyCode: businessCurrency,
              commissionPercent,
              commissionMode,
              commissionAmount,
              commissionCurrencyCode: commissionCurrency,
              familyAdults: input.familyAdults ?? null,
              familyChildren: input.familyChildren ?? null,
              hotelEvent,
              rialConversion: rialConversion ?? Prisma.DbNull,
              ...fieldsData,
              ...combinationData,
              ...roomSalesData,
              ...selectedData,
              updatedByUserId: actor.userId,
              updatedAt: now,
            },
          })
        : await tx.packagePricingTourDraft.create({
            data: {
              id: randomUUID(),
              tourDepartureId: input.tourDepartureId,
              priceSetKey: setKey,
              ...(batch.registeredHotelRates &&
              !batch.registeredHotelRates.independent
                ? { combinedPackId: batch.id }
                : { batchId: batch.id }),
              branchId: grid.tour.branchId,
              currencyCode: input.currencyCode,
              adultFlightSale: adult,
              adultFlightSaleCurrencyCode: adultCurrency,
              childFlightSale: child,
              childFlightSaleCurrencyCode: childCurrency,
              businessUplift: business,
              businessUpliftCurrencyCode: businessCurrency,
              commissionPercent,
              commissionMode,
              commissionAmount,
              commissionCurrencyCode: commissionCurrency,
              familyAdults: input.familyAdults ?? null,
              familyChildren: input.familyChildren ?? null,
              hotelEvent,
              rialConversion: rialConversion ?? Prisma.DbNull,
              ...fieldsData,
              ...combinationData,
              ...roomSalesData,
              ...selectedData,
              createdByUserId: actor.userId,
              updatedByUserId: actor.userId,
              updatedAt: now,
            },
          });
      if (
        combined &&
        (!batch.registeredHotelRates || batch.registeredHotelRates.independent)
      ) {
        await tx.packagePricingTourCombinationSource.deleteMany({
          where: { draftId: draft.id, publicationId: null },
        });
        await tx.packagePricingTourCombinationSource.createMany({
          data: combined.flatMap((q) =>
            q.definition.rooms.map((room, i) => ({
              id: randomUUID(),
              draftId: draft.id,
              hotelRateId: room.rateId,
              combinationKey: q.definition.id,
              ordinal: i + 1,
            })),
          ),
        });
      }
      if (existing)
        await tx.packagePricingTourAdjustment.deleteMany({
          where: { draftId: draft.id },
        });
      if (adjustments.length)
        await tx.packagePricingTourAdjustment.createMany({
          data: adjustments.map((item) => ({
            id: randomUUID(),
            draftId: draft.id,
            ...item,
          })),
        });
      const saved = await tx.packagePricingTourDraft.findUniqueOrThrow({
        where: { id: draft.id },
        include: { adjustments: { orderBy: { hotelRateId: 'asc' } } },
      });
      return this.toDraft(saved);
    };
  }

  async detachPeriods(
    tourId: string,
    body: { groupId: string; periodIds: string[]; selectedIds: string[] },
    actor: AuthenticatedActor,
  ) {
    const tour = await this.database.client.tourDeparture.findFirst({
      where: {
        id: tourId,
        branchId: { in: actor.branchIds },
        isDeleted: false,
        isActive: true,
      },
      select: { id: true, branchId: true, packageId: true, priceGroupId: true },
    });
    if (
      !tour?.priceGroupId ||
      body?.groupId !== tour.priceGroupId ||
      !Array.isArray(body.periodIds) ||
      !body.periodIds.includes(tourId) ||
      new Set(body.periodIds).size !== body.periodIds.length ||
      !Array.isArray(body.selectedIds) ||
      !body.selectedIds.length
    )
      throw new ConflictException(
        'بازه‌های گروه تغییر کرده‌اند. نوبت را دوباره انتخاب کنید.',
      );
    const group = tour.priceGroupId;
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${group}, 0))`,
      );
      await checkPriceGroup(
        tx,
        { ...tour, priceGroupId: group },
        body.periodIds.filter((id) => id !== tourId),
        body.selectedIds,
      );
      return { ok: true };
    });
  }

  private writeGroup<T>(
    grid: PackageTourCostGridV1,
    write: (tx: Prisma.TransactionClient) => Promise<T>,
    siblings: ((tx: Prisma.TransactionClient) => Promise<T>)[],
    peers: PackageTourCostGridV1[],
  ) {
    return this.database.client.$transaction(
      async (tx) => {
        const group = grid.tour.priceGroupId;
        if (group)
          await tx.$queryRaw(
            Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${group}, 0))`,
          );
        if (group)
          await checkPriceGroup(
            tx,
            grid.tour,
            peers.map((peer) => peer.tour.id),
          );
        const result = await write(tx);
        for (const sibling of siblings) await sibling(tx);
        return result;
      },
      siblings.length ? { timeout: 60000 } : undefined,
    );
  }

  async publish(
    draftId: string,
    input: PackageTourPublishV1,
    actor: AuthenticatedActor,
  ): Promise<PackageTourPublicationV1> {
    if (
      input?.version !== 1 ||
      !Number.isSafeInteger(input.expectedDraftVersion) ||
      input.expectedDraftVersion < 1 ||
      !isOptionalOperationReason(input.reason) ||
      (input.reason ?? '').trim().length > 500
    )
      throw new BadRequestException(
        'دلیل و نسخه پیش‌نویس برای انتشار لازم است.',
      );
    const draft = await this.database.client.packagePricingTourDraft.findFirst({
      where: { id: draftId, branchId: { in: actor.branchIds } },
      include: { adjustments: true },
    });
    if (!draft) throw new NotFoundException('پیش‌نویس تور یافت نشد.');
    if (draft.version !== input.expectedDraftVersion)
      throw new ConflictException('نسخه پیش‌نویس قیمت تغییر کرده است.');
    const peers: PackageTourCostGridV1[] = [];
    const grid = await this.pricing.tourCostGrid(
      draft.tourDepartureId,
      actor,
      peers,
    );
    const write = this.preparePublication(draft, grid, input, actor);
    const siblings = await Promise.all(
      (draft.priceSetKey ? peers : []).map(async (peer) => {
        const batch = pairedBatch(
          grid,
          peer,
          draft.combinedPackId ?? draft.batchId ?? '',
        );
        const sibling =
          await this.database.client.packagePricingTourDraft.findFirst({
            where: {
              branchId: peer.tour.branchId,
              tourDepartureId: peer.tour.id,
              ...(batch.registeredHotelRates &&
              !batch.registeredHotelRates.independent
                ? { combinedPackId: batch.id }
                : { batchId: batch.id }),
            },
            include: { adjustments: true },
          });
        if (
          !sibling ||
          !draft.priceSetKey ||
          sibling.priceSetKey !== draft.priceSetKey
        )
          throw new ConflictException('نسخه پیش‌نویس قیمت تغییر کرده است.');
        return this.preparePublication(sibling, peer, input, actor);
      }),
    );
    return this.writeGroup(grid, write, siblings, peers);
  }

  private preparePublication(
    draft: Prisma.PackagePricingTourDraftGetPayload<{
      include: { adjustments: true };
    }>,
    grid: PackageTourCostGridV1,
    input: PackageTourPublishV1,
    actor: AuthenticatedActor,
  ) {
    const draftId = draft.id;
    let combined: CombinedHotelQuoteV1[] | undefined;
    if (grid.tour.package.details?.destinations?.length) {
      try {
        combined = quoteCombinedHotels(
          grid,
          (draft.hotelCombinations as unknown as CombinedHotelPackageV1[]).map(
            (combination) => {
              const definition = { ...combination };
              delete definition.staySales;
              return definition;
            },
          ),
        );
        if (!combined.length) throw Error('حداقل یک ترکیب کامل هتل لازم است.');
      } catch (e) {
        throw new UnprocessableEntityException(
          e instanceof Error ? e.message : 'ترکیب معتبر نیست.',
        );
      }
    }
    const batch = packageTourSelectionBatch(
      grid,
      draft.combinedPackId ?? draft.batchId ?? '',
      Array.isArray(draft.selectedRoomKeys),
    );
    if (
      !batch ||
      batch.currencyCode !== draft.currencyCode ||
      (!combined &&
        (batch.method === 'CHECK_IN'
          ? batch.checkIn > tourHotelCheckIn(grid.tour) ||
            batch.checkOut <= tourHotelCheckIn(grid.tour)
          : !(
              (batch.checkIn <= tourHotelCheckIn(grid.tour) &&
                batch.checkOut >= grid.tour.endsOn) ||
              (batch.checkIn >= tourHotelCheckIn(grid.tour) &&
                batch.checkOut <= grid.tour.endsOn &&
                batch.checkIn < batch.checkOut)
            ))) ||
      dateSpan(tourHotelCheckIn(grid.tour), grid.tour.endsOn) !== grid.nights
    )
      throw new UnprocessableEntityException(
        'بازه خرید هتل یا ارز آن دیگر معتبر نیست.',
      );

    const rateIds = new Set(batch.rows.map((row) => row.id));
    if (!rateIds.size && !batch.registeredHotelRates)
      throw new UnprocessableEntityException(
        'حداقل یک هتل منتخب با قیمت خرید لازم است.',
      );
    if (draft.adjustments.some((item) => !rateIds.has(item.hotelRateId)))
      throw new UnprocessableEntityException(
        'ردیف قیمت خرید هتلِ پیش‌نویس دیگر در این بازه نیست.',
      );

    if (grid.tour.remainingCapacity < 1)
      throw new UnprocessableEntityException(
        'ظرفیت تور برای انتشار قیمت کافی نیست.',
      );
    const outbound = grid.flightPurchaseCosts.find(
      (cost) => cost.offerId === grid.tour.outboundOfferId,
    );
    const returning = grid.tour.returnOfferId
      ? grid.flightPurchaseCosts.find(
          (cost) => cost.offerId === grid.tour.returnOfferId,
        )
      : undefined;
    const flightCosts =
      !grid.missingFlightOfferIds.length &&
      outbound &&
      (!grid.tour.returnOfferId || returning)
        ? [outbound, ...(returning ? [returning] : [])]
        : undefined;
    const businessCabin =
      grid.tour.outbound.cabinClassCode === 'BUSINESS' ||
      grid.tour.returning?.cabinClassCode === 'BUSINESS';
    const byRow = new Map(
      draft.adjustments.map((item) => [item.hotelRateId, item]),
    );
    const savedConversion =
      draft.rialConversion &&
      typeof draft.rialConversion === 'object' &&
      !Array.isArray(draft.rialConversion)
        ? (draft.rialConversion as Record<string, string>)
        : null;
    const usdPerEur =
      savedConversion?.EUR_PER_USD ?? savedConversion?.USD_PER_EUR;
    const rialRates = usdPerEur ? null : savedConversion;
    const publicationFields = rialRates
      ? packageFieldsToRial(
          tourPriceFields({
            ...draft,
            commissionMode: (draft.commissionMode ?? 'percent') as
              'percent' | 'fixed',
            adultFlightSale: draft.adultFlightSale.toString(),
            childFlightSale: draft.childFlightSale.toString(),
            businessUplift: draft.businessUplift.toString(),
            commissionPercent: draft.commissionPercent.toString(),
            commissionAmount: draft.commissionAmount?.toString() ?? '0',
            priceFields: Array.isArray(draft.priceFields)
              ? validateTourPriceFields(draft.priceFields)
              : undefined,
          }),
          rialRates,
        )
      : null;
    if (combined && rialRates)
      combined = combined.map((q) => ({
        ...q,
        purchase: publishedSaleTotals([
          {
            prices: q.purchase.map((p) => ({
              currencyCode: 'IRR',
              amount: packageAmountToRial(p.amount, p.currencyCode, rialRates),
            })),
          },
        ]),
        prices: publishedSaleTotals([
          {
            prices: q.prices.map((p) => ({
              currencyCode: 'IRR',
              amount: packageAmountToRial(p.amount, p.currencyCode, rialRates),
            })),
          },
        ]),
      }));
    const legacyPrices = () =>
      batch.rows.flatMap((row) => {
        const sellableRooms =
          !Object.values(row.factors).some(Boolean) && row.roomRates.length
            ? row.roomRates.map((room) => ({
                roomCode: room.roomTypeId,
                factor: room.factor,
                passengers: {
                  adults: room.maxAdults,
                  children: room.maxChildren,
                },
              }))
            : roomCodes
                .filter((roomCode) => Boolean(row.factors[roomCode]))
                .map((roomCode) => ({
                  roomCode,
                  factor: row.factors[roomCode]!,
                  passengers: tourRoomOccupancy(
                    roomCode,
                    draft.familyAdults ?? undefined,
                    draft.familyChildren ?? undefined,
                  ),
                }));
        return sellableRooms.map(({ roomCode, factor, passengers }) => {
          if (!passengers)
            throw new UnprocessableEntityException(
              'تعداد بزرگسال و کودک اتاق خانوادگی را مشخص کنید.',
            );
          const adjustment = byRow.get(row.id);
          try {
            const originalCalculated = calculateTourRoom({
              infantFlight: Array.isArray(draft.priceFields)
                ? validateTourPriceFields(draft.priceFields).find(
                    (field) => field.kind === 'infantFlight',
                  )
                : undefined,
              extraSaleFields: Array.isArray(draft.priceFields)
                ? validateTourPriceFields(draft.priceFields).filter(
                    (field) => field.kind === 'custom',
                  )
                : [],
              basePerNight: row.basePerNight,
              factor,
              nights: dateSpan(
                packageHotelStay(grid, row.batchId).checkIn,
                packageHotelStay(grid, row.batchId).checkOut,
              ),
              hotelCurrency: row.currencyCode ?? batch.currencyCode,
              adjustment: {
                direction:
                  (adjustment?.direction as 'increase' | 'decrease') ??
                  'increase',
                mode: (adjustment?.mode as 'percent' | 'fixed') ?? 'percent',
                value: adjustment?.value.toString() ?? '0',
              },
              ...passengers,
              adultFlight: {
                amount: draft.adultFlightSale.toString(),
                currencyCode: draft.adultFlightSaleCurrencyCode,
              },
              childFlight: {
                amount: draft.childFlightSale.toString(),
                currencyCode: draft.childFlightSaleCurrencyCode,
              },
              businessUplift: {
                amount: draft.businessUplift.toString(),
                currencyCode: draft.businessUpliftCurrencyCode,
              },
              businessCabin,
              commissionPercent: draft.commissionPercent.toString(),
              commissionMode: (draft.commissionMode ?? 'percent') as
                'percent' | 'fixed',
              commissionAmount: {
                amount: draft.commissionAmount?.toString() ?? '0',
                currencyCode:
                  draft.commissionCurrencyCode ?? draft.currencyCode,
              },
              flightCosts,
            });
            const calculated = rialRates
              ? packageRoomToRial(
                  {
                    ...originalCalculated,
                    currencyCode: row.currencyCode ?? batch.currencyCode,
                  },
                  rialRates,
                )
              : originalCalculated;
            const single =
              calculated.currencyAmounts.length === 1
                ? calculated.currencyAmounts[0]
                : undefined;
            return {
              hotelRateId: row.id,
              roomCode,
              hotelPurchase: new Prisma.Decimal(calculated.hotelPurchase),
              hotelSale: new Prisma.Decimal(calculated.hotelSale),
              packagePurchase: single?.purchase ?? null,
              packageSale: single?.sale ?? null,
              commissionAmount: single?.commission ?? null,
              netProfit: single?.profit ?? null,
              currencyCode: rialRates
                ? 'IRR'
                : (row.currencyCode ?? batch.currencyCode),
              currencyAmounts:
                calculated.currencyAmounts as unknown as Prisma.InputJsonValue,
            };
          } catch (error) {
            throw new BadRequestException(
              error instanceof Error
                ? error.message
                : 'محاسبه قیمت معتبر نیست.',
            );
          }
        });
      });
    const prices = combined
      ? []
      : Array.isArray(draft.selectedHotelRateIds)
        ? (() => {
            const ids = draft.selectedHotelRateIds;
            if (
              !ids.length ||
              ids.some((id) => typeof id !== 'string' || !rateIds.has(id)) ||
              new Set(ids).size !== ids.length
            )
              throw new UnprocessableEntityException(
                'هتل‌های منتخب این بازه معتبر نیستند.',
              );
            return batch.rows
              .filter((row) => ids.includes(row.id))
              .flatMap((row) => {
                const adjustment = byRow.get(row.id);
                const calculated = (() => {
                  try {
                    return (
                      Array.isArray(draft.selectedRoomKeys)
                        ? buildHotelOnlyPackageCompositions
                        : buildHotelPackageTable
                    )({
                      row: hotelRateInEur(
                        row,
                        batch.currencyCode,
                        savedConversion?.USD_PER_EUR,
                      ),
                      ...packageHotelStay(grid, row.batchId),
                      currencyCode: batch.currencyCode,
                      calculation: {
                        adjustment: {
                          direction:
                            (adjustment?.direction as
                              'increase' | 'decrease') ?? 'increase',
                          mode:
                            (adjustment?.mode as 'fixed' | 'percent') ??
                            'percent',
                          value: adjustment?.value.toString() ?? '0',
                        },
                        adultFlight: {
                          amount: draft.adultFlightSale.toString(),
                          currencyCode: draft.adultFlightSaleCurrencyCode,
                        },
                        childFlight: {
                          amount: draft.childFlightSale.toString(),
                          currencyCode: draft.childFlightSaleCurrencyCode,
                        },
                        businessUplift: {
                          amount: draft.businessUplift.toString(),
                          currencyCode: draft.businessUpliftCurrencyCode,
                        },
                        businessCabin,
                        commissionPercent: draft.commissionPercent.toString(),
                        commissionMode: (draft.commissionMode ?? 'percent') as
                          'percent' | 'fixed',
                        commissionAmount: {
                          amount: draft.commissionAmount?.toString() ?? '0',
                          currencyCode:
                            draft.commissionCurrencyCode ?? draft.currencyCode,
                        },
                        infantFlight: Array.isArray(draft.priceFields)
                          ? validateTourPriceFields(draft.priceFields).find(
                              (field) => field.kind === 'infantFlight',
                            )
                          : undefined,
                        extraSaleFields: Array.isArray(draft.priceFields)
                          ? validateTourPriceFields(draft.priceFields).filter(
                              (field) => field.kind === 'custom',
                            )
                          : [],
                        flightCosts,
                      },
                    });
                  } catch (error) {
                    throw new BadRequestException(
                      error instanceof Error
                        ? error.message
                        : 'محاسبه قیمت معتبر نیست.',
                    );
                  }
                })();
                if (
                  !calculated.length ||
                  (!Array.isArray(draft.selectedRoomKeys) &&
                    calculated.length !== 3)
                )
                  throw new UnprocessableEntityException(
                    'تعرفه سینگل، دبل و کودک با تخت برای تمام شب‌ها لازم است.',
                  );
                const overrides = Array.isArray(draft.roomSaleOverrides)
                  ? validatePackageRoomSales(draft.roomSaleOverrides)
                  : [];
                return calculated
                  .filter(
                    (raw) =>
                      !Array.isArray(draft.selectedRoomKeys) ||
                      draft.selectedRoomKeys.includes(
                        JSON.stringify([row.id, raw.roomCode]),
                      ),
                  )
                  .map((source) => {
                    const raw = euroHotelPrice(
                      source,
                      savedConversion?.EUR_PER_USD,
                    );
                    const item = applyPackageRoomSales(
                      rialRates
                        ? packageRoomToRial(
                            applyPackageRoomSales(
                              raw,
                              overrides,
                              'percent',
                              '0',
                            ),
                            rialRates,
                          )
                        : raw,
                      overrides,
                      (draft.commissionMode ?? 'percent') as
                        'percent' | 'fixed',
                      Array.isArray(draft.selectedRoomKeys)
                        ? '0'
                        : draft.commissionPercent.toString(),
                    );
                    const single =
                      item.currencyAmounts.length === 1
                        ? item.currencyAmounts[0]
                        : undefined;
                    return {
                      ...item,
                      hotelPurchase: new Prisma.Decimal(item.hotelPurchase),
                      hotelSale: new Prisma.Decimal(item.hotelSale),
                      packagePurchase: single?.purchase ?? null,
                      packageSale: single?.sale ?? null,
                      commissionAmount: single?.commission ?? null,
                      netProfit: single?.profit ?? null,
                      currencyAmounts:
                        item.currencyAmounts as unknown as Prisma.InputJsonValue,
                    };
                  });
              });
          })()
        : legacyPrices();
    if (
      !combined &&
      Array.isArray(draft.selectedRoomKeys) &&
      (prices.length !== draft.selectedRoomKeys.length || !prices.length)
    )
      throw new UnprocessableEntityException('قیمت فروش معتبر نیست.');
    if (!combined && !prices.length)
      throw new UnprocessableEntityException('قیمت فروش معتبر نیست.');
    const frozenSales = Array.isArray(draft.roomSaleOverrides)
      ? validatePackageRoomSales(draft.roomSaleOverrides)
      : [];
    for (const sale of frozenSales) {
      if (
        rialRates &&
        sale.currencyCode !== 'IRR' &&
        prices.some(
          (p) =>
            p.hotelRateId === sale.hotelRateId && p.roomCode === sale.roomCode,
        ) &&
        (batch.rows.find((r) => r.id === sale.hotelRateId)?.currencyCode ??
          batch.currencyCode) === sale.currencyCode
      )
        continue;
      const price = prices.find(
        (item) =>
          item.hotelRateId === sale.hotelRateId &&
          item.roomCode === sale.roomCode,
      );
      if (
        !price ||
        !Array.isArray(price.currencyAmounts) ||
        !price.currencyAmounts.some(
          (part) =>
            part &&
            typeof part === 'object' &&
            'currencyCode' in part &&
            part.currencyCode === sale.currencyCode,
        )
      )
        throw new UnprocessableEntityException(
          'قیمت دستی با ترکیب‌های فعلی پکیج سازگار نیست؛ پیش‌نویس را دوباره ذخیره کنید.',
        );
    }
    const fingerprint = sourceHash({
      tour: grid.tour,
      hotelCombinations: combined,
      batch,
      costs: grid.flightPurchaseCosts,
      draftVersion: draft.version,
      adjustments: draft.adjustments,
      hotelEvent: draft.hotelEvent,
      roomSaleOverrides: draft.roomSaleOverrides,
      selectedRoomKeys: draft.selectedRoomKeys,
      rialConversion: draft.rialConversion,
      priceFields: draft.priceFields,
      selectedHotelRateIds: draft.selectedHotelRateIds,
      prices: prices.map((item) => ({
        ...item,
        hotelPurchase: item.hotelPurchase.toString(),
        hotelSale: item.hotelSale.toString(),
      })),
    });
    return async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${draftId}, 0))`,
      );
      const current = await tx.packagePricingTourDraft.findUnique({
        where: { id: draftId },
      });
      if (current?.version !== draft.version)
        throw new ConflictException('پیش‌نویس هنگام انتشار تغییر کرده است.');
      const latest = await tx.packagePricingTourPublishedVersion.findFirst({
        where: { draftId },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const published = await tx.packagePricingTourPublishedVersion.create({
        data: {
          id: randomUUID(),
          draftId,
          ...(combined
            ? {
                combinationSources: {
                  create: combined.flatMap((q) =>
                    q.definition.rooms.map((room, i) => ({
                      id: randomUUID(),
                      draftId: draft.id,
                      hotelRateId: room.rateId,
                      combinationKey: q.definition.id,
                      ordinal: i + 1,
                    })),
                  ),
                },
                hotelCombinations: combined as unknown as Prisma.InputJsonValue,
              }
            : {}),
          ...(draft.hotelEvent
            ? { hotelEvent: draft.hotelEvent as Prisma.InputJsonValue }
            : {}),
          ...(Array.isArray(draft.selectedHotelRateIds)
            ? {
                selectedHotelRateIds:
                  draft.selectedHotelRateIds as Prisma.InputJsonValue,
              }
            : {}),
          ...(draft.priceFields != null
            ? { priceFields: draft.priceFields as Prisma.InputJsonValue }
            : {}),
          version: (latest?.version ?? 0) + 1,
          draftVersion: draft.version,
          tourVersion: grid.tour.version,
          sourceFingerprint: fingerprint,
          reason: (input.reason ?? '').trim(),
          outboundCostRevisionId: outbound?.costRevisionId ?? null,
          returnCostRevisionId: returning?.costRevisionId ?? null,
          adultFlightSale: draft.adultFlightSale,
          adultFlightSaleCurrencyCode: draft.adultFlightSaleCurrencyCode,
          childFlightSale: draft.childFlightSale,
          childFlightSaleCurrencyCode: draft.childFlightSaleCurrencyCode,
          businessUplift: draft.businessUplift,
          businessUpliftCurrencyCode: draft.businessUpliftCurrencyCode,
          commissionPercent: draft.commissionPercent,
          commissionMode: draft.commissionMode ?? 'percent',
          commissionAmount: draft.commissionAmount ?? new Prisma.Decimal(0),
          commissionCurrencyCode:
            draft.commissionCurrencyCode ?? draft.currencyCode,
          familyAdults: draft.familyAdults,
          familyChildren: draft.familyChildren,
          currencyCode: draft.currencyCode,
          ...(rialRates
            ? {
                rialConversion: rialRates as Prisma.InputJsonValue,
                currencyCode: 'IRR',
                priceFields:
                  publicationFields as unknown as Prisma.InputJsonValue,
                ...tourPriceFieldValues(publicationFields!),
              }
            : {}),
          ...(usdPerEur
            ? {
                rialConversion: savedConversion!,
                ...(draft.currencyCode === 'USD'
                  ? { currencyCode: 'EUR' }
                  : {}),
              }
            : {}),
          publishedByUserId: actor.userId,
          roomPrices: {
            create: prices.map((item) => ({ id: randomUUID(), ...item })),
          },
        },
        include: {
          roomPrices: {
            orderBy: [{ hotelRateId: 'asc' }, { roomCode: 'asc' }],
          },
        },
      });
      return this.toPublication(published);
    };
  }

  async publications(
    tourId: string,
    batchId: string,
    actor: AuthenticatedActor,
  ): Promise<readonly PackageTourPublicationV1[]> {
    const grid = await this.pricing.tourCostGrid(tourId, actor);
    const draft = await this.database.client.packagePricingTourDraft.findFirst({
      where: {
        tourDepartureId: tourId,
        branchId: grid.tour.branchId,
        OR: [{ batchId }, { combinedPackId: batchId }],
      },
    });
    if (!draft) return [];
    const rows =
      await this.database.client.packagePricingTourPublishedVersion.findMany({
        where: { draftId: draft.id },
        orderBy: { version: 'desc' },
        include: {
          roomPrices: {
            orderBy: [{ hotelRateId: 'asc' }, { roomCode: 'asc' }],
          },
        },
      });
    // Resolve names for the package designer without rewriting published prices or contracts.
    const names = new Map(
      grid.purchaseBatches.flatMap((batch) =>
        batch.rows.map((rate) => [rate.hotelId, rate.hotelName] as const),
      ),
    );
    const available = packageTourSelectionBatch(grid, batchId);
    let bannerPeriodIds: string[] | undefined;
    if (
      grid.tour.priceGroupId &&
      grid.tour.pricePeriods?.length &&
      rows.length
    ) {
      const tours = await this.database.client.tourDeparture.findMany({
        where: {
          id: { in: grid.tour.pricePeriods.map((p) => p.id) },
          branchId: grid.tour.branchId,
          priceGroupId: grid.tour.priceGroupId,
          isDeleted: false,
          isActive: true,
        },
        select: {
          id: true,
          version: true,
          pricingDrafts: {
            select: {
              publications: {
                orderBy: { version: 'desc' },
                take: 1,
                select: { id: true, tourVersion: true, publishedAt: true },
              },
            },
          },
        },
      });
      const releases = tours.flatMap((t) => {
        const last = t.pricingDrafts
          .flatMap((d) => d.publications)
          .filter((p) => p.tourVersion === t.version)
          .sort((a, b) => +b.publishedAt - +a.publishedAt)[0];
        return last ? [{ tourId: t.id, id: last.id }] : [];
      });
      const keys = await publishedRateKeys(
        this.database,
        releases.map((r) => r.id),
      );
      const key = keys.get(rows[0]!.id);
      bannerPeriodIds = key
        ? releases.filter((r) => keys.get(r.id) === key).map((r) => r.tourId)
        : [tourId];
    }
    return rows.map((row) => {
      const publication = currentHotelPublication(
        this.toPublication(row),
        available,
      );
      if (bannerPeriodIds)
        publication.bannerPeriodIds =
          row === rows[0] && bannerPeriodIds.includes(tourId)
            ? bannerPeriodIds
            : [tourId];
      if (!publication.hotelCombinations?.length) return publication;
      return {
        ...publication,
        hotelCombinations: publication.hotelCombinations.map((quote) => ({
          ...quote,
          stays: quote.stays.map((stay) => ({
            ...stay,
            hotelName: names.get(stay.hotelId) || stay.hotelName,
          })),
        })),
      };
    });
  }

  private toDraft(
    row: Prisma.PackagePricingTourDraftGetPayload<{
      include: { adjustments: true };
    }>,
  ): PackageTourDraftV1 {
    return {
      version: 1,
      ...(Array.isArray(row.hotelCombinations)
        ? {
            hotelCombinations:
              row.hotelCombinations as unknown as CombinedHotelPackageV1[],
          }
        : {}),
      convertToRial: !!row.rialConversion && !hotelEuroRate(row.rialConversion),
      usdPerEur: hotelEuroRate(row.rialConversion) ?? null,
      hotelEvent:
        (row.hotelEvent as PackageTourDraftSaveV1['hotelEvent']) ?? null,
      rialConversion: hotelEuroRate(row.rialConversion)
        ? null
        : (row.rialConversion as Record<string, string> | null),
      individualDraft: row.priceSetKey === null,
      expectedVersion: row.version,
      id: row.id,
      draftVersion: row.version,
      lastEditorUserId: row.updatedByUserId,
      tourDepartureId: row.tourDepartureId,
      ...(Array.isArray(row.roomSaleOverrides)
        ? { roomSaleOverrides: validatePackageRoomSales(row.roomSaleOverrides) }
        : {}),
      batchId: (row.combinedPackId ?? row.batchId)!,
      ...(Array.isArray(row.priceFields)
        ? { priceFields: validateTourPriceFields(row.priceFields) }
        : {}),
      ...(Array.isArray(row.selectedRoomKeys)
        ? { selectedRoomKeys: row.selectedRoomKeys as string[] }
        : {}),
      ...(Array.isArray(row.selectedHotelRateIds)
        ? { selectedHotelRateIds: row.selectedHotelRateIds as string[] }
        : {}),
      currencyCode: row.currencyCode,
      adultFlightSale: row.adultFlightSale.toString(),
      adultFlightSaleCurrencyCode: row.adultFlightSaleCurrencyCode,
      childFlightSale: row.childFlightSale.toString(),
      childFlightSaleCurrencyCode: row.childFlightSaleCurrencyCode,
      businessUplift: row.businessUplift.toString(),
      businessUpliftCurrencyCode: row.businessUpliftCurrencyCode,
      commissionPercent: row.commissionPercent.toString(),
      commissionMode: (row.commissionMode ?? 'percent') as 'percent' | 'fixed',
      commissionAmount: row.commissionAmount?.toString() ?? '0',
      commissionCurrencyCode: row.commissionCurrencyCode ?? row.currencyCode,
      ...(row.familyAdults != null ? { familyAdults: row.familyAdults } : {}),
      ...(row.familyChildren != null
        ? { familyChildren: row.familyChildren }
        : {}),
      adjustments: row.adjustments.map(
        (item): PackageTourDraftAdjustmentV1 => ({
          hotelRateId: item.hotelRateId,
          direction: item.direction as 'increase' | 'decrease',
          mode: item.mode as 'percent' | 'fixed',
          value: item.value.toString(),
        }),
      ),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toPublication(
    row: Prisma.PackagePricingTourPublishedVersionGetPayload<{
      include: { roomPrices: true };
    }>,
  ): PackageTourPublicationV1 {
    return {
      version: 1,
      id: row.id,
      draftId: row.draftId,
      ...(Array.isArray(row.hotelCombinations)
        ? {
            hotelCombinations:
              row.hotelCombinations as unknown as CombinedHotelQuoteV1[],
          }
        : {}),
      hotelEvent:
        (row.hotelEvent as PackageTourDraftSaveV1['hotelEvent']) ?? null,
      usdPerEur: hotelEuroRate(row.rialConversion) ?? null,
      rialConversion: hotelEuroRate(row.rialConversion)
        ? null
        : (row.rialConversion as Record<string, string> | null),
      priceVersion: row.version,
      draftVersion: row.draftVersion,
      tourVersion: row.tourVersion,
      ...(Array.isArray(row.priceFields)
        ? { priceFields: validateTourPriceFields(row.priceFields) }
        : {}),
      ...(Array.isArray(row.selectedHotelRateIds)
        ? { selectedHotelRateIds: row.selectedHotelRateIds as string[] }
        : {}),
      currencyCode: row.currencyCode,
      adultFlightSale: row.adultFlightSale.toString(),
      adultFlightSaleCurrencyCode: row.adultFlightSaleCurrencyCode,
      childFlightSale: row.childFlightSale.toString(),
      childFlightSaleCurrencyCode: row.childFlightSaleCurrencyCode,
      businessUplift: row.businessUplift.toString(),
      businessUpliftCurrencyCode: row.businessUpliftCurrencyCode,
      commissionPercent: row.commissionPercent.toString(),
      commissionMode: (row.commissionMode ?? 'percent') as 'percent' | 'fixed',
      commissionAmount: row.commissionAmount?.toString() ?? '0',
      commissionCurrencyCode: row.commissionCurrencyCode ?? row.currencyCode,
      ...(row.familyAdults != null ? { familyAdults: row.familyAdults } : {}),
      ...(row.familyChildren != null
        ? { familyChildren: row.familyChildren }
        : {}),
      outboundCostRevisionId: row.outboundCostRevisionId,
      returnCostRevisionId: row.returnCostRevisionId,
      roomPrices: row.roomPrices.map((item) => ({
        hotelRateId: item.hotelRateId,
        roomCode: item.roomCode,
        ...(item.roomTypeName
          ? { roomTypeName: item.roomTypeName, board: item.board ?? '' }
          : {}),
        ...(item.childAgeMin == null || item.childAgeMaxExclusive == null
          ? {}
          : {
              childAgeMin: item.childAgeMin,
              childAgeMaxExclusive: item.childAgeMaxExclusive,
            }),
        hotelPurchase: item.hotelPurchase.toString(),
        hotelSale: item.hotelSale.toString(),
        packagePurchase: item.packagePurchase?.toString() ?? null,
        packageSale: item.packageSale?.toString() ?? null,
        commissionAmount: item.commissionAmount?.toString() ?? null,
        netProfit: item.netProfit?.toString() ?? null,
        currencyCode: item.currencyCode,
        ...(Array.isArray(item.currencyAmounts)
          ? {
              currencyAmounts:
                item.currencyAmounts as unknown as TourRoomCurrencyAmount[],
            }
          : {}),
      })),
      publishedAt: row.publishedAt.toISOString(),
    };
  }
}

function hotelEuroRate(value: unknown) {
  const rates = value as Record<string, string> | null;
  if (rates?.EUR_PER_USD) return rates.EUR_PER_USD;
  return rates?.USD_PER_EUR
    ? new Prisma.Decimal(1)
        .div(rates.USD_PER_EUR)
        .toFixed(8)
        .replace(/\.?0+$/, '')
    : null;
}
