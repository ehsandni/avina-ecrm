-- AlterTable
ALTER TABLE "finance_operational_requests" ADD COLUMN     "contractId" UUID;

-- CreateTable
CREATE TABLE "finance_contract_authorizations" (
    "id" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "action" VARCHAR(16) NOT NULL,
    "version" INTEGER NOT NULL,
    "contractVersion" INTEGER NOT NULL,
    "sourceFingerprint" CHAR(64) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_contract_authorizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_guarantee_cycles" (
    "id" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "sourceFingerprint" CHAR(64) NOT NULL,
    "contractVersion" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "startedAt" TIMESTAMPTZ(3),
    "deadlineAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_guarantee_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_checks" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "contractId" UUID,
    "paymentId" UUID,
    "cycleId" UUID,
    "purchaseId" UUID,
    "ticketCostId" UUID,
    "bankId" UUID NOT NULL,
    "bankBranchId" UUID,
    "number" VARCHAR(160) NOT NULL,
    "secureIdentifier" VARCHAR(160),
    "issuer" VARCHAR(200) NOT NULL,
    "beneficiary" VARCHAR(200) NOT NULL,
    "amount" DECIMAL(24,4) NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "issueDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "type" VARCHAR(16) NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "location" VARCHAR(250) NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'REGISTERED',
    "imageStatus" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "originalStatus" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "imageDocumentId" UUID,
    "imageVersionId" UUID,
    "imageApprovedAt" TIMESTAMPTZ(3),
    "originalReceivedAt" TIMESTAMPTZ(3),
    "originalApprovedAt" TIMESTAMPTZ(3),
    "replacementOfId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_check_events" (
    "id" UUID NOT NULL,
    "checkId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "action" VARCHAR(32) NOT NULL,
    "actorId" UUID NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_check_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_gateway_settlements" (
    "id" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "amount" DECIMAL(24,4) NOT NULL,
    "fee" DECIMAL(24,4),
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "documentId" UUID NOT NULL,
    "documentVersionId" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'NEW',
    "version" INTEGER NOT NULL DEFAULT 1,
    "fingerprint" CHAR(64) NOT NULL,
    "actorId" UUID NOT NULL,
    "reason" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_gateway_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_gateway_settlement_allocations" (
    "id" UUID NOT NULL,
    "settlementId" UUID NOT NULL,
    "paymentId" UUID,
    "websiteReceiptId" UUID,
    "amount" DECIMAL(24,4) NOT NULL,

    CONSTRAINT "finance_gateway_settlement_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "finance_contract_authorizations_bookId_createdAt_idx" ON "finance_contract_authorizations"("bookId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "finance_contract_authorizations_contractId_type_version_key" ON "finance_contract_authorizations"("contractId", "type", "version");

-- CreateIndex
CREATE UNIQUE INDEX "finance_guarantee_cycles_contractId_sourceFingerprint_key" ON "finance_guarantee_cycles"("contractId", "sourceFingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "finance_checks_paymentId_key" ON "finance_checks"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_checks_replacementOfId_key" ON "finance_checks"("replacementOfId");

-- CreateIndex
CREATE INDEX "finance_checks_contractId_type_status_idx" ON "finance_checks"("contractId", "type", "status");

-- CreateIndex
CREATE INDEX "finance_checks_cycleId_required_idx" ON "finance_checks"("cycleId", "required");

-- CreateIndex
CREATE UNIQUE INDEX "finance_checks_bookId_bankId_number_key" ON "finance_checks"("bookId", "bankId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "finance_check_events_checkId_version_key" ON "finance_check_events"("checkId", "version");

-- CreateIndex
CREATE INDEX "finance_gateway_settlements_bookId_occurredAt_idx" ON "finance_gateway_settlements"("bookId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "finance_gateway_settlements_accountId_reference_key" ON "finance_gateway_settlements"("accountId", "reference");

-- CreateIndex
CREATE INDEX "finance_gateway_settlement_allocations_paymentId_idx" ON "finance_gateway_settlement_allocations"("paymentId");

-- CreateIndex
CREATE INDEX "finance_gateway_settlement_allocations_websiteReceiptId_idx" ON "finance_gateway_settlement_allocations"("websiteReceiptId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_gateway_settlement_allocations_settlementId_payment_key" ON "finance_gateway_settlement_allocations"("settlementId", "paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_gateway_settlement_allocations_settlementId_website_key" ON "finance_gateway_settlement_allocations"("settlementId", "websiteReceiptId");

-- CreateIndex
CREATE UNIQUE INDEX "finance_operational_requests_contractId_kind_sourceVersion_key" ON "finance_operational_requests"("contractId", "kind", "sourceVersion");

-- AddForeignKey
ALTER TABLE "finance_operational_requests" ADD CONSTRAINT "finance_operational_requests_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_contract_authorizations" ADD CONSTRAINT "finance_contract_authorizations_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_contract_authorizations" ADD CONSTRAINT "finance_contract_authorizations_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_contract_authorizations" ADD CONSTRAINT "finance_contract_authorizations_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_guarantee_cycles" ADD CONSTRAINT "finance_guarantee_cycles_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_guarantee_cycles" ADD CONSTRAINT "finance_guarantee_cycles_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "sales_contract_payment_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "finance_guarantee_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "ReservationServicePurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_ticketCostId_fkey" FOREIGN KEY ("ticketCostId") REFERENCES "FinanceTicketPurchaseCostRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_bankId_fkey" FOREIGN KEY ("bankId") REFERENCES "master_banks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_bankBranchId_fkey" FOREIGN KEY ("bankBranchId") REFERENCES "master_bank_branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_imageDocumentId_fkey" FOREIGN KEY ("imageDocumentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_imageVersionId_fkey" FOREIGN KEY ("imageVersionId") REFERENCES "document_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_checks" ADD CONSTRAINT "finance_checks_replacementOfId_fkey" FOREIGN KEY ("replacementOfId") REFERENCES "finance_checks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_check_events" ADD CONSTRAINT "finance_check_events_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "finance_checks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_check_events" ADD CONSTRAINT "finance_check_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_gateway_settlements" ADD CONSTRAINT "finance_gateway_settlements_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_gateway_settlements" ADD CONSTRAINT "finance_gateway_settlements_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "FinanceSettlementAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_gateway_settlements" ADD CONSTRAINT "finance_gateway_settlements_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_gateway_settlements" ADD CONSTRAINT "finance_gateway_settlements_documentVersionId_fkey" FOREIGN KEY ("documentVersionId") REFERENCES "document_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_gateway_settlements" ADD CONSTRAINT "finance_gateway_settlements_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_gateway_settlement_allocations" ADD CONSTRAINT "finance_gateway_settlement_allocations_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "finance_gateway_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_gateway_settlement_allocations" ADD CONSTRAINT "finance_gateway_settlement_allocations_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "sales_contract_payment_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finance_gateway_settlement_allocations" ADD CONSTRAINT "finance_gateway_settlement_allocations_websiteReceiptId_fkey" FOREIGN KEY ("websiteReceiptId") REFERENCES "website_contract_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
