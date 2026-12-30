import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Inject,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  packageDestinationTemplate,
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
  @Get()
  @Header('Cache-Control', 'private, no-store')
  async list(
    @Req() req: AuthenticatedRequest,
    @Query('date') date: string,
    @Query('output') output?: string,
  ) {
    const actor = req.actor,
      branchId = { in: [...actor.branchIds] },
      range = dailyRange(date);
    const [tours, floating] = await Promise.all([
      this.db.client.tourDeparture.findMany({
        where: {
          branchId,
          isActive: true,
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
          startsOn: true,
          endsOn: true,
          version: true,
          package: { select: { name: true, definition: true } },
          pricingDrafts: {
            where: { branchId },
            select: {
              combinedPackId: true,
              batchId: true,
              publications: {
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
    if (!output) {
      const ids = tours
        .map(
          (t) =>
            (t.package.definition as unknown as TourPackageV1)?.destinationId,
        )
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
      nights: number;
      publishedAt: string;
    }[] = [];
    for (const t of tours) {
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
      if (!last || last.publishedAt < range.gte || last.publishedAt >= range.lt)
        continue;
      const definition = t.package.definition as unknown as TourPackageV1;
      items.push({
        antalyaBanner:
          !definition?.details?.isCombined &&
          packageDestinationTemplate(
            destinations.get(definition?.destinationId) ?? t.package.name,
          ) === 'antalya-niyayesh',
        id: last.id,
        title: t.package.name,
        startsOn: t.startsOn.toISOString().slice(0, 10),
        nights: Math.round((+t.endsOn - +t.startsOn) / 86400000),
        publishedAt: last.publishedAt.toISOString(),
      });
      if (output !== last.id) continue;
      const grid = await this.pricing.tourCostGrid(t.id, actor);
      if (last.batch) {
        const batch = packageTourSelectionBatch(grid, last.batch);
        const pub = (
          await this.drafts.publications(t.id, last.batch, actor)
        )[0];
        if (batch && pub?.id === output)
          return saleOutput(packageGeneratorData(grid, batch, pub));
      } else {
        const result = await this.excel.read(t.id, actor);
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
          const id = [f.packageId, f.version, kind, i].join('-');
          items.push({
            id,
            antalyaBanner:
              group.every((row) => row.stays.length === 1) &&
              packageDestinationTemplate(f.package.name) === 'antalya-niyayesh',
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
