import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@nora/database';
import { standaloneHotelSaleAmount } from '@nora/contracts';
import type {
  AuthenticatedActor,
  HotelOccupancyRateV1,
  HotelRoomRateV1,
  StandaloneHotelSaleV1,
  StandaloneHotelSalePublishV1,
  StandaloneHotelSaleRateV1,
} from '@nora/contracts';
import { DatabaseService } from '../database/database.service';
import { HotelPurchaseRatesPublicService } from '../reservations/hotel-purchase-rates.public';
import { randomUUID } from 'node:crypto';

type Publication = {
  revision: number;
  publishedAt: Date;
  prices: StandaloneHotelSaleRateV1[];
};

@Injectable()
export class StandaloneHotelSalesService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(HotelPurchaseRatesPublicService)
    private readonly purchase: HotelPurchaseRatesPublicService,
  ) {}

  private async latest(
    id: string,
    db: Prisma.TransactionClient = this.database.client,
  ): Promise<Publication | undefined> {
    const rows = await db.$queryRaw<
      Publication[]
    >`SELECT revision, "publishedAt", prices FROM package_pricing_hotel_sale_publications WHERE "hotelRateId"=${id}::uuid ORDER BY revision DESC LIMIT 1`;
    return rows[0];
  }

  async detail(
    id: string,
    actor: AuthenticatedActor,
  ): Promise<StandaloneHotelSaleV1> {
    const source = await this.purchase.standaloneSaleSource(
      id,
      actor.branchIds,
    );
    if (!source) throw new NotFoundException('نرخ مستقل هتل در دسترس نیست.');
    const published = await this.latest(id);
    const prices = new Map(
      published?.prices.map((rate) => [rate.key, rate.saleAmount]),
    );
    const rates = source.roomRates.flatMap((room) =>
      (Array.isArray(room.occupancyRates)
        ? (room.occupancyRates as unknown as HotelOccupancyRateV1[])
        : []
      ).map((tariff, index) => {
        const key = `${room.id}:${index}`;
        return {
          key,
          roomTypeId: room.roomTypeId,
          roomTypeName: room.roomTypeName,
          tariff,
          saleAmount:
            standaloneHotelSaleAmount(
              prices.get(key) ?? tariff.amount,
              tariff.currencyCode,
            ) ?? tariff.amount,
        };
      }),
    );
    return {
      hotelRateId: id,
      hotelName: source.hotelName,
      revision: published?.revision ?? 0,
      publishedAt: published?.publishedAt.toISOString() ?? null,
      rates,
    };
  }

  async publish(
    id: string,
    input: StandaloneHotelSalePublishV1,
    actor: AuthenticatedActor,
  ): Promise<StandaloneHotelSaleV1> {
    if (
      !input ||
      !Number.isInteger(input.expectedRevision) ||
      input.expectedRevision < 0 ||
      !Array.isArray(input.prices)
    )
      throw new BadRequestException('قیمت فروش نامعتبر است.');
    const source = await this.detail(id, actor);
    if (!source.rates.length || source.rates.length !== input.prices.length)
      throw new BadRequestException('تمام نرخ‌های اتاق را وارد کنید.');
    const submitted = new Map(
      input.prices.map((row) => [row?.key, row?.saleAmount]),
    );
    const rates = source.rates.map((rate) => {
      const amount = submitted.get(rate.key);
      const saleAmount =
        typeof amount === 'string'
          ? standaloneHotelSaleAmount(amount, rate.tariff.currencyCode)
          : null;
      if (saleAmount === null)
        throw new BadRequestException('قیمت فروش نامعتبر است.');
      return { ...rate, saleAmount };
    });
    return this.database.client.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`standalone-hotel-sale:${id}`}, 0))`;
      const previous = await this.latest(id, tx);
      if ((previous?.revision ?? 0) !== input.expectedRevision)
        throw new ConflictException(
          'نسخه قیمت تغییر کرده است. دوباره دریافت کنید.',
        );
      const revision = input.expectedRevision + 1;
      const publishedAt = new Date();
      await tx.$executeRaw`INSERT INTO package_pricing_hotel_sale_publications (id, "hotelRateId", revision, "actorId", prices, "publishedAt") VALUES (${randomUUID()}::uuid, ${id}::uuid, ${revision}, ${actor.userId}::uuid, ${JSON.stringify(rates)}::jsonb, ${publishedAt})`;
      return {
        ...source,
        rates,
        revision,
        publishedAt: publishedAt.toISOString(),
      };
    });
  }

  /** Only published rates from currently applicable independent purchase versions. */
  async available(
    input: {
      branchId: string;
      hotelId: string;
      checkIn: string;
      checkOut: string;
    },
    rooms: readonly HotelRoomRateV1[],
  ): Promise<readonly HotelRoomRateV1[]> {
    const batches = (
      await this.purchase.forTour(
        input.branchId,
        [input.hotelId],
        input.checkIn,
        input.checkOut,
        undefined,
        undefined,
        true,
        true,
      )
    ).filter((batch) => !batch.tourDepartureId && !batch.sharedPeriod);
    const sources = batches.flatMap((batch) =>
      batch.rows
        .filter((row) => row.hotelId === input.hotelId)
        .map((row) => ({ batch, row })),
    );
    if (!sources.length) return rooms;
    const publications = await this.database.client.$queryRaw<
      (Publication & { hotelRateId: string })[]
    >`SELECT DISTINCT ON ("hotelRateId") "hotelRateId", revision, "publishedAt", prices FROM package_pricing_hotel_sale_publications WHERE "hotelRateId" IN (${Prisma.join(sources.map(({ row }) => Prisma.sql`${row.id}::uuid`))}) ORDER BY "hotelRateId", revision DESC`;
    const byId = new Map(publications.map((p) => [p.hotelRateId, p]));
    return rooms.map((room) => {
      const publishedRates = sources.flatMap(({ batch, row }) =>
        (byId.get(row.id)?.prices ?? [])
          .filter(
            (rate) =>
              rate.roomTypeId === room.roomTypeId &&
              (!batch.flexibleNights ||
                (rate.tariff.exactStay &&
                  rate.tariff.amountBasis === 'PERSON_STAY' &&
                  rate.tariff.startsOn === batch.checkIn &&
                  rate.tariff.endsOnExclusive === batch.checkOut)),
          )
          .map(({ tariff, saleAmount }) => ({
            ...tariff,
            amount: saleAmount,
            saleAmount,
            ...(batch.flexibleNights
              ? { startsOn: input.checkIn, endsOnExclusive: input.checkOut }
              : {}),
          })),
      );
      return publishedRates.length
        ? { ...room, occupancyRates: publishedRates }
        : room;
    });
  }
}
