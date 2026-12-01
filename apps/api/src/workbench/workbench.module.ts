import { Module } from '@nestjs/common';
import { CustomerAffairsModule } from '../customer-affairs/customer-affairs.module';
import { DocumentsModule } from '../documents/documents.module';
import { AuthGuard } from '../iam/auth.guard';
import { IamModule } from '../iam/iam.module';
import { WorkbenchController } from './workbench.controller';
import { WorkbenchDailyPackagesController } from './workbench-daily-packages.controller';
import { WorkbenchService } from './workbench.service';
import { WorkbenchPerformanceService } from './workbench-performance.service';
import { HrModule } from '../hr/hr.module';
import { SalesModule } from '../sales/sales.module';
import { CustomersModule } from '../customers/customers.module';
import { SettingsModule } from '../settings/settings.module';
import { TasksModule } from '../tasks/tasks.module';
import { ProcurementModule } from '../procurement/procurement.module';
import { WorkbenchOpenAssignmentsService } from './workbench-open-assignments.service';

@Module({
  imports: [
    IamModule,
    DocumentsModule,
    CustomerAffairsModule,
    HrModule,
    SalesModule,
    CustomersModule,
    SettingsModule,
    TasksModule,
    ProcurementModule,
  ],
  controllers: [WorkbenchController, WorkbenchDailyPackagesController],
  providers: [
    AuthGuard,
    WorkbenchService,
    WorkbenchPerformanceService,
    WorkbenchOpenAssignmentsService,
  ],
})
export class WorkbenchModule {}
