import { DailySalesController } from './daily-sales.controller';
import { StandaloneHotelSalesService } from './standalone-hotel-sales.service';
import { FloatingTourPricingController } from './floating-tour-pricing.controller';
import { FloatingTourPricingService } from './floating-tour-pricing.service';
import { CharterExcelPricingService } from './charter-excel-pricing.service';
import { Module } from '@nestjs/common';

import { AuthGuard } from '../iam/auth.guard';
import { IamModule } from '../iam/iam.module';
import { PermissionGuard } from '../iam/permission.guard';
import { LegalEntitiesModule } from '../legal-entities/legal-entities.module';
import { MasterDataModule } from '../master-data/master-data.module';
import { HotelRatesModule } from '../reservations/hotel-rates.module';
import { TicketRuntimeModule } from '../ticket-catalog/ticket-runtime.module';
import { FinanceTicketCostModule } from '../finance/finance-ticket-cost.module';
import { PackagePricingController } from './package-pricing.controller';
import { PackagePricingService } from './package-pricing.service';
import { PackageTourPricingController } from './package-tour-pricing.controller';
import { PackageTourPricingService } from './package-tour-pricing.service';
import {
  FailClosedPackagePricingSourceAdapter,
  PACKAGE_PRICING_SOURCE_PORT,
  VersionedPackagePricingSourceAdapter,
} from './package-pricing-source.port';

@Module({
  imports: [
    IamModule,
    LegalEntitiesModule,
    MasterDataModule,
    HotelRatesModule,
    TicketRuntimeModule,
    FinanceTicketCostModule,
  ],
  controllers: [
    DailySalesController,
    PackagePricingController,
    PackageTourPricingController,
    FloatingTourPricingController,
  ],
  providers: [
    AuthGuard,
    PermissionGuard,
    PackagePricingService,
    StandaloneHotelSalesService,
    PackageTourPricingService,
    CharterExcelPricingService,
    FloatingTourPricingService,
    FailClosedPackagePricingSourceAdapter,
    VersionedPackagePricingSourceAdapter,
    {
      provide: PACKAGE_PRICING_SOURCE_PORT,
      useExisting: VersionedPackagePricingSourceAdapter,
    },
  ],
  exports: [
    PackagePricingService,
    StandaloneHotelSalesService,
    PackageTourPricingService,
    FloatingTourPricingService,
  ],
})
export class PackagePricingModule {}
