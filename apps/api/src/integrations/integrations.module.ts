import { SeoController, SeoWorkerController } from '../seo/seo.controller';
import { SeoJobs } from '../seo/seo-jobs';
import { SeoExecutor } from '../seo/seo-executor';
import { CustomerAffairsModule } from '../customer-affairs/customer-affairs.module';
import { TelephonyIntegrationService } from './telephony.service';
import {
  TelephonyIntegrationController,
  TelephonyWorkerController,
  TelephonyWorkerGuard,
} from './telephony.controller';
import { Module } from '@nestjs/common';
import { IamModule } from '../iam/iam.module';
import { ProcurementModule } from '../procurement/procurement.module';
import { IntegrationsController } from './integrations.controller';
import { ProcurementSupplierIntegrationService } from './procurement-supplier.integration';
import { SystemManagementModule } from '../system-management/system-management.module';
import { IntegrationRegistryController } from './integration-registry.controller';
import { IntegrationRegistryService } from './integration-registry.service';
import { NiyayeshController } from './niyayesh.controller';
import { NiyayeshService } from './niyayesh.service';
import { SiteConnectionController } from './site-connection.controller';
import { SiteConnectionService } from './site-connection.service';
import { NiyayeshSsoService } from './niyayesh-sso.service';
import { NiyayeshSsoController } from './niyayesh-sso.controller';
import { GhestirooService } from './ghestiroo.service';
import { GhestirooController } from './ghestiroo.controller';
import { IssabelService } from './issabel/issabel.service';
import { IssabelRecoveryService } from './issabel/recovery.service';
import { IssabelRecordingsService } from './issabel/recordings.service';
import {
  TelephonyRelayController,
  TelephonyRelayGuard,
} from './telephony-relay.controller';
import {
  IssabelController,
  IssabelRecordingController,
  IssabelRecordingGuard,
  TelephonyRecordingReadController,
} from './issabel/issabel.controller';

@Module({
  imports: [
    CustomerAffairsModule,
    IamModule,
    ProcurementModule,
    SystemManagementModule,
  ],
  controllers: [
    SeoController,
    SeoWorkerController,
    TelephonyRelayController,
    TelephonyRecordingReadController,
    GhestirooController,
    IssabelController,
    IssabelRecordingController,
    TelephonyIntegrationController,
    TelephonyWorkerController,
    IntegrationsController,
    IntegrationRegistryController,
    NiyayeshController,
    SiteConnectionController,
    NiyayeshSsoController,
  ],
  providers: [
    SeoJobs,
    SeoExecutor,
    TelephonyRelayGuard,
    GhestirooService,
    IssabelService,
    IssabelRecoveryService,
    IssabelRecordingsService,
    IssabelRecordingGuard,
    TelephonyIntegrationService,
    TelephonyWorkerGuard,
    ProcurementSupplierIntegrationService,
    IntegrationRegistryService,
    NiyayeshService,
    SiteConnectionService,
    NiyayeshSsoService,
  ],
})
export class IntegrationsModule {}
