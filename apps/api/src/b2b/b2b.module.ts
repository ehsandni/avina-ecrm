import { Module } from '@nestjs/common';
import { WebsiteAgencyTermsController } from './website-agency-terms.controller';
import {
  FinancePartnerModule,
  FinancePartnerService,
} from '../finance/partner-finance.module';
import { AgencyPassengerAccessService } from './agency-passenger-access.service';
import { B2bActivityController } from './b2b-activity.controller';
import { B2bActivityService } from './b2b-activity.service';
import { B2bActivityRepository } from './b2b-activity.repository';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { B2bOrganizationUserRepository } from './b2b-organization-user.repository';
import { B2bOrganizationUserService } from './b2b-organization-user.service';
import {
  B2bOrganizationUserController,
  B2bPortalController,
} from './b2b-organization-user.controller';
import { B2bPortalBoundaryInterceptor } from './b2b-portal-boundary.interceptor';

import { AuthGuard } from '../iam/auth.guard';
import { IamModule } from '../iam/iam.module';
import { PermissionGuard } from '../iam/permission.guard';
import { MasterDataModule } from '../master-data/master-data.module';
import { DocumentsModule } from '../documents/documents.module';
import { CustomersModule } from '../customers/customers.module';
import { ReservationsRuntimeModule } from '../reservations/reservations-runtime.module';
import { SalesModule } from '../sales/sales.module';
import { B2bAgreementDocuments } from './b2b-agreement-documents';
import { B2bCrmConnectionsController } from './b2b-crm-connections.controller';
import { B2bCrmConnectionsService } from './b2b-crm-connections.service';
import { B2bController } from './b2b.controller';
import { B2bRepository } from './b2b.repository';
import { B2bService } from './b2b.service';
import { B2bSignatoryService } from './b2b-signatory.service';
import { B2bSignatoryRepository } from './b2b-signatory.repository';
import { B2bAgreementWorkflowRepository } from './b2b-agreement-workflow.repository';
import { B2bAgreementWorkflowService } from './b2b-agreement-workflow.service';
import {
  FINANCE_PARTY_EXPOSURE_PORT,
  FINANCE_PARTNER_EXPOSURE_PORT,
  UnavailableFinanceExposureAdapter,
} from './finance-exposure.port';
import { B2bPhoneVerificationController } from './b2b-phone-verification.controller';
import {
  B2B_PHONE_DELIVERY_PORT,
  DevelopmentB2bPhoneDelivery,
} from './b2b-phone-verification.delivery';
import { B2bPhoneVerificationService } from './b2b-phone-verification.service';
import { B2bPhoneVerificationStore } from './b2b-phone-verification.store';

import { AgencyCommissionPublic } from './agency-commission.public';
import { AgencyBookingPrice } from './agency-booking-price';
import { AgencyBookingService } from './agency-booking.service';
import { AgencyAdministrationController } from './agency-administration.controller';
import { AgencySiteController } from './agency-site.controller';
import { AgencyCooperationService } from './agency-cooperation.service';
import { AgencyRequestsService } from './agency-requests.service';
import { AgencySignService } from './agency-sign.service';
import { AgencyWalletService } from './agency-wallet.service';
import { SalesReceiptAccountsModule } from '../finance/payments/sales-receipt-accounts.public';
import { LegalEntitiesModule } from '../legal-entities/legal-entities.module';
import { SiteCommerceWriteGuard } from '../site-commerce/site-commerce-write.guard';

@Module({
  imports: [
    LegalEntitiesModule,
    SalesReceiptAccountsModule,
    FinancePartnerModule,
    IamModule,
    MasterDataModule,
    DocumentsModule,
    CustomersModule,
    SalesModule,
    ReservationsRuntimeModule,
  ],
  controllers: [
    AgencyAdministrationController,
    AgencySiteController,
    WebsiteAgencyTermsController,
    B2bActivityController,
    B2bCrmConnectionsController,
    B2bController,
    B2bOrganizationUserController,
    B2bPortalController,
    B2bPhoneVerificationController,
  ],
  providers: [
    AgencyCommissionPublic,
    AgencyBookingPrice,
    AgencyBookingService,
    AgencyCooperationService,
    AgencyRequestsService,
    AgencySignService,
    AgencyWalletService,
    SiteCommerceWriteGuard,
    {
      provide: FINANCE_PARTNER_EXPOSURE_PORT,
      useExisting: FinancePartnerService,
    },
    AgencyPassengerAccessService,
    B2bActivityService,
    B2bCrmConnectionsService,
    B2bActivityRepository,
    B2bOrganizationUserRepository,
    B2bOrganizationUserService,
    { provide: APP_INTERCEPTOR, useClass: B2bPortalBoundaryInterceptor },
    AuthGuard,
    PermissionGuard,
    B2bRepository,
    B2bService,
    B2bSignatoryService,
    B2bSignatoryRepository,
    B2bAgreementWorkflowRepository,
    B2bAgreementWorkflowService,
    B2bAgreementDocuments,
    B2bPhoneVerificationStore,
    B2bPhoneVerificationService,
    DevelopmentB2bPhoneDelivery,
    {
      provide: B2B_PHONE_DELIVERY_PORT,
      useExisting: DevelopmentB2bPhoneDelivery,
    },
    UnavailableFinanceExposureAdapter,
    {
      provide: FINANCE_PARTY_EXPOSURE_PORT,
      useExisting: UnavailableFinanceExposureAdapter,
    },
  ],
  exports: [B2bService, FINANCE_PARTY_EXPOSURE_PORT],
})
export class B2bModule {}
