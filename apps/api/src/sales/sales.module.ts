import { SalesAgencyPricing } from './sales-agency-pricing';
import { AgencyCommissionPublic } from '../b2b/agency-commission.public';
import { AgencyCheckoutPublic } from '../site-commerce/agency-checkout.public';
import { SalesCouponsController } from './sales-coupons.controller';
import { SettingsModule } from '../settings/settings.module';
import { SalesFinanceReview } from './finance-sale-review.public';
import {
  WebsiteContractPayments,
  WebsiteContractPaymentIntakeController,
  WebsiteContractPaymentListController,
} from '../site-commerce/website-contract-payments';
import { WebsiteCheckoutHoldsService } from '../site-commerce/website-checkout-holds.service';
import { WebsiteCheckoutHoldsController } from '../site-commerce/website-checkout-holds.controller';
import { SalesDocumentBrandingController } from './sales-document-branding.controller';
import { WebsiteOrderReportController } from '../site-commerce/website-order-report.controller';
import { SiteCommerceController } from '../site-commerce/site-commerce.controller';
import { WebsiteCatalogDispatcher } from '../site-commerce/catalog-dispatcher';
import { SiteCommerceService } from '../site-commerce/site-commerce.service';
import { SiteCommerceWriteGuard } from '../site-commerce/site-commerce-write.guard';
import {
  SalesFloatingPurchases,
  SalesFloatingPurchasesController,
  SalesPurchaseDraftController,
} from './sales-floating-purchases';
import { PurchaseFxModule } from '../finance/purchase-fx/purchase-fx.service';
import { DocumentsModule } from '../documents/documents.module';
import { SalesReceiptAccountsModule } from '../finance/payments/sales-receipt-accounts.public';
import { FlightLoadService } from './flight-load.service';
import { FlightLoadController } from './flight-load.controller';
import {
  SalesPaymentReceiptsController,
  SalesPaymentReceiptsService,
} from './sales-payment-receipts';
import { SalesAgencyCustomerController } from './sales-agency-customer.controller';
import { PackagePricingModule } from '../package-pricing/package-pricing.module';
import { SalesPartyCorrectionService } from './sales-party-correction.service';
import { PassengerCorrectionModule } from './corrections/passenger-correction.module';
import { SalesListProfitService } from './sales-list-profit.service';
import { SalesProfitService } from './sales-profit.service';
import { FinanceTicketCostModule } from '../finance/finance-ticket-cost.module';
import { SalesBuyerContactCrypto } from './sales-buyer-contact.crypto';
import { Module } from '@nestjs/common';
import { SalesReferencesController } from './sales-references.controller';
import { MasterDataLogoModule } from '../master-data/master-data-logo.module';
import { MasterDataModule } from '../master-data/master-data.module';

import { CustomersModule } from '../customers/customers.module';
import { IamModule } from '../iam/iam.module';
import { AuthGuard } from '../iam/auth.guard';
import {
  SalesTicketsPublicAdapter,
  SALES_TICKET_AVAILABILITY_PORT,
  SalesCustomersPublicAdapter,
} from './sales.adapters';
import { SalesController } from './sales.controller';
import { SalesInsuranceDocumentsController } from './sales-insurance-documents.controller';
import { SalesAssistantController } from './sales-assistant.controller';
import { SalesAssistantConfirmationService } from './sales-assistant-confirmation.service';
import { SalesRepository } from './sales.repository';
import { SalesService } from './sales.service';
import { SalesOutputService } from './sales-output.service';
import { LegalEntitiesModule } from '../legal-entities/legal-entities.module';
import { TicketRuntimeModule } from '../ticket-catalog/ticket-runtime.module';
import { ReservationsRuntimeModule } from '../reservations/reservations-runtime.module';
import { SalesReservationDispatcher } from './sales-reservation-dispatcher';

@Module({
  imports: [
    SettingsModule,
    PurchaseFxModule,
    SalesReceiptAccountsModule,
    DocumentsModule,
    PackagePricingModule,
    PassengerCorrectionModule,
    FinanceTicketCostModule,
    MasterDataModule,
    MasterDataLogoModule,
    IamModule,
    LegalEntitiesModule,
    CustomersModule,
    TicketRuntimeModule,
    ReservationsRuntimeModule,
  ],
  controllers: [
    SalesCouponsController,
    SiteCommerceController,
    WebsiteOrderReportController,
    WebsiteContractPaymentIntakeController,
    WebsiteContractPaymentListController,
    WebsiteCheckoutHoldsController,
    SalesDocumentBrandingController,
    SalesInsuranceDocumentsController,
    SalesPurchaseDraftController,
    SalesFloatingPurchasesController,
    FlightLoadController,
    SalesPaymentReceiptsController,
    SalesController,
    SalesAssistantController,
    SalesReferencesController,
    SalesAgencyCustomerController,
  ],
  providers: [
    SalesAgencyPricing,
    AgencyCommissionPublic,
    AgencyCheckoutPublic,
    WebsiteCatalogDispatcher,
    SiteCommerceService,
    WebsiteContractPayments,
    WebsiteCheckoutHoldsService,
    SiteCommerceWriteGuard,
    SalesFloatingPurchases,
    FlightLoadService,
    SalesFinanceReview,
    SalesPaymentReceiptsService,
    AuthGuard,
    SalesRepository,
    SalesPartyCorrectionService,
    SalesAssistantConfirmationService,
    SalesBuyerContactCrypto,
    SalesService,
    SalesProfitService,
    SalesListProfitService,
    SalesOutputService,
    SalesCustomersPublicAdapter,
    SalesTicketsPublicAdapter,
    SalesReservationDispatcher,
    {
      provide: SALES_TICKET_AVAILABILITY_PORT,
      useExisting: SalesTicketsPublicAdapter,
    },
  ],
  exports: [
    AgencyCheckoutPublic,
    SiteCommerceService,
    WebsiteCheckoutHoldsService,
    SalesService,
    SalesAssistantConfirmationService,
    SalesFinanceReview,
    SalesPaymentReceiptsService,
  ],
})
export class SalesModule {}
