import { publishedRateKeys } from './published-period-rates';
import { createHash } from 'node:crypto';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { DailyOutputCache, outputType } from './daily-output-cache';
import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  Query,
  Req,
  UseGuards,
  Post,
  UploadedFile,
  UseInterceptors,
  StreamableFile,
  Res,
} from '@nestjs/common';
import {
  dailyPackageHistoryStart,
  ticketCalendarDate,
  packageDestinationTemplate,
  kualaPairRoute,
  excelBannerPeriods,
  excelPackageGeneratorData,
  packageGeneratorData,
  packageTourSelectionBatch,
  bannerRows,
  type FloatingTourSaleSet,
  type TourPackageV1,
  type PackageGeneratorData,
  type ExcelPackageGeneratorData,
} from '@nora/contracts';
import { MasterTravelDirectory } from '../master-data/master-travel-directory';
import { AuthGuard } from '../iam/auth.guard';
import type { AuthenticatedRequest } from '../iam/iam.types';
import { DatabaseService } from '../database/database.service';
import { PackageTourPricingService } from './package-tour-pricing.service';
import { PackagePricingService } from './package-pricing.service';
import { CharterExcelPricingService } from './charter-excel-pricing.service';

// The existing workbench consumes antalyaBanner as the unbranded download flag.
function supportsUnbranded(destination: string) {
  return ['antalya-niyayesh', 'kuala-niyayesh'].includes(
    packageDestinationTemplate(destination),
  );
}

export function dailyRange(day: string) {
  const start = new Date(day + 'T00:00:00+03:30');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(+start) ||
    new Date(+start + 12600000).toISOString().slice(0, 10) !== day
  )
    throw new BadRequestException('تاریخ انتشار معتبر نیست.');
  return { gte: start, lt: new Date(+start + 86400000) };
}
export async function fillDailyHotelStars(
  groups: readonly {
    hotels: readonly { hotelId?: string; stars?: string }[];
  }[],
  directory: Pick<MasterTravelDirectory, 'hotelStarRatings'>,
) {
  const missing = groups
    .flatMap((g) => g.hotels)
    .filter((h) => h.hotelId && !h.stars);
  if (!missing.length) return;
  const ids = [...new Set(missing.map((h) => h.hotelId!))];
  const ratings = await directory.hotelStarRatings(ids);
  for (const hotel of missing) {
    const stars = ratings.get(hotel.hotelId!);
    if (stars) hotel.stars = stars + '*';
  }
}
export function saleOutput(
  data: PackageGeneratorData | ExcelPackageGeneratorData | null,
) {
  if (!data?.groups.length)
    throw new BadRequestException('قیمت فروش قابل نمایش نیست.');
  const groups = bannerRows<(typeof data.groups)[number]>(data.groups, {}).map(
    (g) => {
      const row = { ...g };
      Reflect.deleteProperty(row, 'purchaseDoubleParts');
      Reflect.deleteProperty(row, 'bannerHotelKey');
      return row;
    },
  );
  return { ...data, groups };
}
@Controller('workbench/published-packages')
@UseGuards(AuthGuard)
export class DailySalesController {
  constructor(
    @Inject(DatabaseService) private db: DatabaseService,
    @Inject(PackageTourPricingService)
    private drafts: PackageTourPricingService,
    @Inject(PackagePricingService) private pricing: PackagePricingService,
    @Inject(CharterExcelPricingService)
    private excel: CharterExcelPricingService,
    @Inject(MasterTravelDirectory) private directory: MasterTravelDirectory,
  ) {}
  private readonly files = new DailyOutputCache();
  private timer?: NodeJS.Timeout;
  onModuleInit() {
    void this.files.clean();
    this.timer = setInterval(() => void this.files.clean(), 3600000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async fileKey(
    req: AuthenticatedRequest,
    date: string,
    output: string,
    kind: string,
  ) {
    if (!output || !['excel', 'niyayesh', 'jahan', 'unbranded'].includes(kind))
      throw new BadRequestException();
    const releases = await this.releases(
      req,
      date,
      undefined,
      kind === 'unbranded',
    );
    const row =
      'data' in releases && releases.data.find((item) => item.id === output);
    if (!row || (kind === 'unbranded' && !row.antalyaBanner))
      throw new BadRequestException('نسخه در دسترس نیست.');
    return this.files.key(
      req.actor.userId,
      output,
      kind !== 'excel' && /کوالا|kuala/i.test(row.title)
        ? kind + '-stars-v1'
        : kind,
      row.departureDates?.at(-1) ?? row.startsOn,
    );
  }
  @Get('file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(
    @Req() req: AuthenticatedRequest,
    @Query('date') date: string,
    @Query('output') output: string,
    @Query('kind') kind: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const file = await this.files.read(
      await this.fileKey(req, date, output, kind),
    );
    if (!file) {
      res.status(204);
      return;
    }
    return new StreamableFile(file, {
      type: outputType(kind, file),
      disposition: 'attachment',
    });
  }
  @Post('file')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 0 },
    }),
  )
  async store(
    @Req() req: AuthenticatedRequest,
    @Query('date') date: string,
    @Query('output') output: string,
    @Query('kind') kind: string,
    @UploadedFile() file?: { buffer: Buffer },
  ) {
    if (!file?.buffer) throw new BadRequestException();
    outputType(kind, file.buffer);
    await this.files.save(
      await this.fileKey(req, date, output, kind),
      file.buffer,
    );
    return { saved: true };
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('date') date: string,
    @Query('output') output?: string,
  ) {
    const result = await this.releases(req, date, output, !output);
    if ('groups' in result && result.template?.startsWith('kuala-')) {
      await fillDailyHotelStars(result.groups, this.directory);
    }
    return result;
  }
  private async releases(
    req: AuthenticatedRequest,
    date: string,
    output: string | undefined,
    resolveCities: boolean,
  ) {
    const actor = req.actor,
      branchId = { in: [...actor.branchIds] },
      day = dailyRange(date),
      today = ticketCalendarDate(new Date()),
      live = date === today,
      range = live ? { lt: day.lt } : day;
    if (date > today || date < dailyPackageHistoryStart(today))
      throw new BadRequestException('تاریخ خارج از محدوده آرشیو است.');
    const [tours, floating] = await Promise.all([
      this.db.client.tourDeparture.findMany({
        where: {
          branchId,
          isActive: true,
          ...(live ? { startsOn: { gte: new Date(date) } } : {}),
          isDeleted: false,
          package: { archivedAt: null },
          OR: [
            {
              pricingDrafts: {
                some: { publications: { some: { publishedAt: range } } },
              },
            },
            { excelPriceVersions: { some: { publishedAt: range } } },
          ],
        },
        select: {
          id: true,
          priceGroupId: true,
          branchId: true,
          packageId: true,
          startsOn: true,
          outboundOffer: { select: { arrivalAt: true } },
          endsOn: true,
          version: true,
          package: { select: { name: true, definition: true } },
          pricingDrafts: {
            where: { branchId },
            select: {
              combinedPackId: true,
              batchId: true,
              publications: {
                where: { publishedAt: range },
                orderBy: { version: 'desc' },
                take: 1,
                select: {
                  id: true,
                  version: true,
                  tourVersion: true,
                  publishedAt: true,
                },
              },
            },
          },
          excelPriceVersions: {
            where: { publishedAt: range },
            orderBy: { version: 'desc' },
            take: 1,
            select: {
              id: true,
              version: true,
              tourVersion: true,
              publishedAt: true,
            },
          },
        },
      }),
      this.db.client.floatingTourSaleCatalog.findMany({
        where: {
          branchId,
          updatedAt: range,
          package: { branchId, archivedAt: null },
        },
        select: {
          packageId: true,
          version: true,
          updatedAt: true,
          payload: true,
          package: { select: { name: true, definition: true } },
        },
      }),
    ]);
    const destinations = new Map<string, string>();
    if (resolveCities) {
      const ids = tours
        .flatMap((t) => {
          const def = t.package.definition as unknown as TourPackageV1;
          return [
            def?.destinationId,
            ...(def?.details?.destinations ?? []).map((d) => d.cityId),
          ];
        })
        .filter(Boolean);
      await Promise.all(
        [...new Set(ids)].map(async (id) => {
          const cities = await this.directory
            .hotelRatePeriodCityNames([id])
            .catch(() => []);
          if (cities[0]) destinations.set(id, cities[0].name);
        }),
      );
    }
    const items: {
      antalyaBanner: boolean;
      id: string;
      title: string;
      startsOn: string;
      departureDates?: string[];
      nights: number;
      publishedAt: string;
    }[] = [];
    const releases = tours.flatMap((t) => {
      const last = [
        ...t.pricingDrafts.flatMap((d) =>
          d.publications.map((p) => ({
            ...p,
            batch: d.combinedPackId ?? d.batchId,
          })),
        ),
        ...t.excelPriceVersions.map((p) => ({ ...p, batch: null })),
      ]
        .filter((p) => p.tourVersion === t.version)
        .sort((a, b) => +b.publishedAt - +a.publishedAt)[0];
      if (
        !last ||
        (!live && last.publishedAt < day.gte) ||
        last.publishedAt >= day.lt ||
        (live && t.startsOn < new Date(date))
      )
        return [];
      return [{ t, last }];
    });
    const rates = await publishedRateKeys(
      this.db,
      releases
        .filter(({ t, last }) => t.priceGroupId && last.batch)
        .map(({ last }) => last.id),
    );
    const sets = new Map<string, typeof releases>();
    for (const entry of releases) {
      const { t, last } = entry;
      const key =
        t.priceGroupId && last.batch
          ? JSON.stringify([
              t.branchId,
              t.packageId,
              t.priceGroupId,
              rates.get(last.id) ?? last.id,
            ])
          : last.id;
      const group = sets.get(key) ?? [];
      group.push(entry);
      sets.set(key, group);
    }
    for (const group of sets.values()) {
      group.sort(
        (a, b) => +a.t.startsOn - +b.t.startsOn || a.t.id.localeCompare(b.t.id),
      );
      const { t, last } = group[0]!;
      const departureDates = group.map((member) =>
        member.t.startsOn.toISOString().slice(0, 10),
      );
      const id =
        group.length === 1
          ? last.id
          : 'periods-' +
            createHash('sha256')
              .update(JSON.stringify(group.map((m) => m.last.id)))
              .digest('hex');
      const definition = t.package.definition as unknown as TourPackageV1;
      const route = definition?.details?.destinations ?? [];
      const pair =
        kualaPairRoute(
          route.map((d) => destinations.get(d.cityId) ?? '').join(' / '),
        ) ?? kualaPairRoute(t.package.name);
      items.push({
        antalyaBanner: definition?.details?.isCombined
          ? (!route.length || route.length === 2) && !!pair
          : supportsUnbranded(
              destinations.get(definition?.destinationId) ?? t.package.name,
            ),
        id,
        ...(group.length > 1 ? { departureDates } : {}),
        title: t.package.name,
        startsOn: t.startsOn.toISOString().slice(0, 10),
        nights: Math.round(
          (+t.endsOn -
            +(t.outboundOffer?.arrivalAt
              ? new Date(ticketCalendarDate(t.outboundOffer.arrivalAt))
              : t.startsOn)) /
            86400000,
        ),
        publishedAt: new Date(
          Math.max(...group.map((m) => +m.last.publishedAt)),
        ).toISOString(),
      });
      if (output !== id) continue;
      const grid = await this.pricing.tourCostGrid(t.id, actor);
      if (last.batch) {
        if (grid.tour.pricePeriods) {
          const ids = new Set(group.map((m) => m.t.id));
          const periods = grid.tour.pricePeriods.filter((p) => ids.has(p.id));
          if (periods.length !== ids.size)
            throw new BadRequestException('نسخه در دسترس نیست.');
          grid.tour = { ...grid.tour, pricePeriods: periods };
        } else if (group.length > 1)
          throw new BadRequestException('نسخه در دسترس نیست.');
        const batch = packageTourSelectionBatch(grid, last.batch);
        const pub = (
          await this.drafts.publications(t.id, last.batch, actor)
        ).find((p) => p.id === last.id);
        if (batch && pub)
          return saleOutput(
            packageGeneratorData(grid, batch, {
              ...pub,
              bannerPeriodIds: group.map((m) => m.t.id),
            }),
          );
      } else {
        const result = await this.excel.read(t.id, actor, last.id);
        if (result.version === last.version)
          return saleOutput(
            excelPackageGeneratorData(
              grid.tour.package,
              result.rows,
              last.id,
              undefined,
              grid.tour,
              grid.destinationName,
            ),
          );
      }
    }
    for (const f of floating) {
      const sale = f.payload as unknown as FloatingTourSaleSet;
      for (const [kind, rows] of [
        ['dated', sale.dated],
        ['monthly', sale.monthly?.rows ?? []],
      ] as const) {
        for (const [i, group] of excelBannerPeriods(rows).entries()) {
          if (live && group[0]?.startsOn && group[0].startsOn < date) continue;
          const id = [f.packageId, f.version, kind, i].join('-');
          items.push({
            id,
            antalyaBanner:
              (group.every((row) => row.stays.length === 1) &&
                supportsUnbranded(f.package.name)) ||
              (group.every((row) => row.stays.length === 2) &&
                !!(
                  kualaPairRoute(
                    group[0]!.stays.map((s) => s.location).join(' / '),
                  ) ?? kualaPairRoute(f.package.name)
                )),
            title: f.package.name,
            startsOn: group[0]!.startsOn ?? '',
            nights: group[0]!.nights,
            publishedAt: f.updatedAt.toISOString(),
          });
          if (id === output)
            return saleOutput(
              excelPackageGeneratorData(
                {
                  ...(f.package.definition as unknown as TourPackageV1),
                  id: f.packageId,
                  name: f.package.name,
                },
                group,
                id,
                kind === 'monthly' ? sale.monthly : null,
              ),
            );
        }
      }
    }
    if (output)
      throw new BadRequestException(
        'نسخه تغییر کرده یا در دسترس نیست. فهرست را به‌روز کنید.',
      );
    return {
      data: items.sort(
        (a, b) =>
          b.publishedAt.localeCompare(a.publishedAt) ||
          a.id.localeCompare(b.id),
      ),
    };
  }
}
