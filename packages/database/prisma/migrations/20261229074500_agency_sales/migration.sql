-- AlterTable
ALTER TABLE "sales_contracts" ADD COLUMN     "agency_commission" JSONB;

-- CreateTable
CREATE TABLE "b2b_cooperation" (
    "organizationId" UUID NOT NULL,
    "grade" VARCHAR(8) NOT NULL DEFAULT 'NORMAL',
    "usernameBase" VARCHAR(40),
    "nextNumber" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "b2b_cooperation_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "b2b_company_access" (
    "organizationId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "b2b_company_access_pkey" PRIMARY KEY ("organizationId","companyId")
);

-- CreateTable
CREATE TABLE "b2b_commission_rules" (
    "id" UUID NOT NULL,
    "grade" VARCHAR(8) NOT NULL,
    "organizationId" UUID,
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'IRR',
    "adult" DECIMAL(20,0) NOT NULL DEFAULT 0,
    "childWithBed" DECIMAL(20,0) NOT NULL DEFAULT 0,
    "childNoBed" DECIMAL(20,0) NOT NULL DEFAULT 0,
    "infant" DECIMAL(20,0) NOT NULL DEFAULT 0,
    "validFrom" DATE,
    "validTo" DATE,
    "departureFrom" DATE,
    "departureTo" DATE,
    "destinationId" UUID,
    "tourId" UUID,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "b2b_commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "b2b_agency_signs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "username" VARCHAR(64) NOT NULL,
    "fullName" VARCHAR(120) NOT NULL,
    "mobile" VARCHAR(11) NOT NULL,
    "role" VARCHAR(12) NOT NULL,
    "passwordHash" VARCHAR(255),
    "activationDigest" VARCHAR(64),
    "activationUntil" TIMESTAMPTZ(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "failedAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "b2b_agency_signs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "b2b_agency_sessions" (
    "digest" VARCHAR(64) NOT NULL,
    "signId" UUID NOT NULL,
    "site" VARCHAR(24) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "b2b_agency_sessions_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "b2b_agency_requests" (
    "id" UUID NOT NULL,
    "site" VARCHAR(24) NOT NULL,
    "branchId" UUID NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "organizationId" UUID,
    "requesterId" UUID,
    "agencyName" VARCHAR(160) NOT NULL,
    "fullName" VARCHAR(120) NOT NULL,
    "mobile" VARCHAR(11) NOT NULL,
    "requestedRole" VARCHAR(12) NOT NULL,
    "note" VARCHAR(700) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "b2b_agency_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "b2b_agency_wallets" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'IRR',
    "onlineIn" DECIMAL(24,0) NOT NULL DEFAULT 0,
    "manualIn" DECIMAL(24,0) NOT NULL DEFAULT 0,
    "onlineBalance" DECIMAL(24,0) NOT NULL DEFAULT 0,
    "manualBalance" DECIMAL(24,0) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "b2b_agency_wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "b2b_wallet_entries" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "commandKey" VARCHAR(128) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "onlineDelta" DECIMAL(24,0) NOT NULL,
    "manualDelta" DECIMAL(24,0) NOT NULL,
    "orderId" UUID,
    "actorUserId" UUID NOT NULL,
    "note" VARCHAR(300) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "b2b_wallet_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "b2b_agency_orders" (
    "id" UUID NOT NULL,
    "site" VARCHAR(24) NOT NULL,
    "externalId" VARCHAR(100) NOT NULL,
    "organizationId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "signId" UUID NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "amount" DECIMAL(24,0) NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'IRR',
    "commission" JSONB,
    "contractId" UUID,
    "gatewayReference" VARCHAR(160),
    "fingerprint" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "b2b_agency_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "b2b_cooperation_usernameBase_key" ON "b2b_cooperation"("usernameBase");

-- CreateIndex
CREATE INDEX "b2b_cooperation_grade_idx" ON "b2b_cooperation"("grade");

-- CreateIndex
CREATE INDEX "b2b_company_access_companyId_enabled_idx" ON "b2b_company_access"("companyId", "enabled");

-- CreateIndex
CREATE INDEX "b2b_commission_rules_grade_organizationId_enabled_idx" ON "b2b_commission_rules"("grade", "organizationId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_agency_signs_username_key" ON "b2b_agency_signs"("username");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_agency_signs_mobile_key" ON "b2b_agency_signs"("mobile");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_agency_signs_activationDigest_key" ON "b2b_agency_signs"("activationDigest");

-- CreateIndex
CREATE INDEX "b2b_agency_signs_organizationId_active_idx" ON "b2b_agency_signs"("organizationId", "active");

-- CreateIndex
CREATE INDEX "b2b_agency_sessions_signId_idx" ON "b2b_agency_sessions"("signId");

-- CreateIndex
CREATE INDEX "b2b_agency_sessions_expiresAt_idx" ON "b2b_agency_sessions"("expiresAt");

-- CreateIndex
CREATE INDEX "b2b_agency_requests_branchId_status_createdAt_idx" ON "b2b_agency_requests"("branchId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "b2b_agency_requests_organizationId_idx" ON "b2b_agency_requests"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_agency_wallets_organizationId_companyId_key" ON "b2b_agency_wallets"("organizationId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_wallet_entries_commandKey_key" ON "b2b_wallet_entries"("commandKey");

-- CreateIndex
CREATE INDEX "b2b_wallet_entries_walletId_createdAt_idx" ON "b2b_wallet_entries"("walletId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_wallet_entries_orderId_kind_key" ON "b2b_wallet_entries"("orderId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_agency_orders_contractId_key" ON "b2b_agency_orders"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_agency_orders_gatewayReference_key" ON "b2b_agency_orders"("gatewayReference");

-- CreateIndex
CREATE INDEX "b2b_agency_orders_organizationId_companyId_createdAt_idx" ON "b2b_agency_orders"("organizationId", "companyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "b2b_agency_orders_site_externalId_key" ON "b2b_agency_orders"("site", "externalId");

-- AddForeignKey
ALTER TABLE "b2b_cooperation" ADD CONSTRAINT "b2b_cooperation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "master_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_company_access" ADD CONSTRAINT "b2b_company_access_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "b2b_cooperation"("organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_company_access" ADD CONSTRAINT "b2b_company_access_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "legal_entities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_commission_rules" ADD CONSTRAINT "b2b_commission_rules_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "master_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_commission_rules" ADD CONSTRAINT "b2b_commission_rules_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "master_cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_commission_rules" ADD CONSTRAINT "b2b_commission_rules_tourId_fkey" FOREIGN KEY ("tourId") REFERENCES "TourPackage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_signs" ADD CONSTRAINT "b2b_agency_signs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "b2b_cooperation"("organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_sessions" ADD CONSTRAINT "b2b_agency_sessions_signId_fkey" FOREIGN KEY ("signId") REFERENCES "b2b_agency_signs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_requests" ADD CONSTRAINT "b2b_agency_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "master_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_requests" ADD CONSTRAINT "b2b_agency_requests_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "b2b_agency_signs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_requests" ADD CONSTRAINT "b2b_agency_requests_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_wallets" ADD CONSTRAINT "b2b_agency_wallets_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "b2b_company_access"("organizationId", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_wallet_entries" ADD CONSTRAINT "b2b_wallet_entries_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_wallet_entries" ADD CONSTRAINT "b2b_wallet_entries_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "b2b_agency_wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_wallet_entries" ADD CONSTRAINT "b2b_wallet_entries_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "b2b_agency_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_orders" ADD CONSTRAINT "b2b_agency_orders_organizationId_companyId_fkey" FOREIGN KEY ("organizationId", "companyId") REFERENCES "b2b_company_access"("organizationId", "companyId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_orders" ADD CONSTRAINT "b2b_agency_orders_signId_fkey" FOREIGN KEY ("signId") REFERENCES "b2b_agency_signs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "b2b_agency_orders" ADD CONSTRAINT "b2b_agency_orders_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The zero tier is implicit; only incremental fixed amounts can be configured.
ALTER TABLE "b2b_cooperation" ADD CONSTRAINT "cooperation_tiers"
 CHECK ("grade" IN ('NORMAL','SILVER','GOLD','CUSTOM') AND "nextNumber" >= 0);
ALTER TABLE "b2b_commission_rules" ADD CONSTRAINT "cooperation_rule_scope"
 CHECK ("grade" IN ('SILVER','GOLD','CUSTOM') AND (("grade"='CUSTOM') = ("organizationId" IS NOT NULL))
    AND "currencyCode"='IRR' AND LEAST("adult","childWithBed","childNoBed","infant") >= 0
    AND ("validFrom" IS NULL OR "validTo" IS NULL OR "validFrom" <= "validTo")
    AND ("departureFrom" IS NULL OR "departureTo" IS NULL OR "departureFrom" <= "departureTo"));
CREATE UNIQUE INDEX "b2b_distinct_rate_scope" ON "b2b_commission_rules"
 ("grade","organizationId","destinationId","tourId","validFrom","validTo","departureFrom","departureTo") NULLS NOT DISTINCT WHERE "enabled";
ALTER TABLE "b2b_agency_signs" ADD CONSTRAINT "agency_sign_roles"
 CHECK ("role" IN ('MANAGER','SALES','FINANCE'));
ALTER TABLE "b2b_agency_requests" ADD CONSTRAINT "agency_request_type"
 CHECK ("kind" IN ('JOIN','STAFF') AND "status" IN ('PENDING','APPROVED','REJECTED')
    AND ("kind" <> 'STAFF' OR ("organizationId" IS NOT NULL AND "requesterId" IS NOT NULL)));
CREATE UNIQUE INDEX "b2b_open_mobile_request" ON "b2b_agency_requests" ("site","mobile","kind") WHERE "status"='PENDING';
ALTER TABLE "b2b_agency_wallets" ADD CONSTRAINT "wallet_balances"
 CHECK ("currencyCode"='IRR' AND "onlineBalance" BETWEEN 0 AND "onlineIn" AND "manualBalance" BETWEEN 0 AND "manualIn");
ALTER TABLE "b2b_wallet_entries" ADD CONSTRAINT "wallet_entry_kind"
 CHECK (("kind"='TOPUP' AND "onlineDelta">0 AND "manualDelta"=0 AND "orderId" IS NOT NULL)
    OR ("kind"='GRANT' AND "onlineDelta"=0 AND "manualDelta">0 AND "orderId" IS NULL)
    OR ("kind"='SPEND' AND "onlineDelta"<=0 AND "manualDelta"<=0 AND "onlineDelta"+"manualDelta"<0 AND "orderId" IS NOT NULL)
    OR ("kind"='REFUND' AND "onlineDelta">=0 AND "manualDelta">=0 AND "onlineDelta"+"manualDelta">0 AND "orderId" IS NOT NULL));
ALTER TABLE "b2b_agency_orders" ADD CONSTRAINT "agency_order_currency"
 CHECK ("amount">0 AND "currencyCode"='IRR' AND "kind" IN ('TOPUP','WALLET','DIRECT'));
