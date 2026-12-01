import { FinanceContractCases } from './contract-cases.service';
import { Module } from '@nestjs/common';
import { FinanceContractWorkflow } from './contract-workflow.service';
import { LegalEntitiesModule } from '../../legal-entities/legal-entities.module';
import { MasterDataModule } from '../../master-data/master-data.module';
@Module({
  imports: [LegalEntitiesModule, MasterDataModule],
  providers: [FinanceContractWorkflow, FinanceContractCases],
  exports: [FinanceContractWorkflow, FinanceContractCases],
})
export class FinanceContractWorkflowModule {}
