ALTER TABLE "FinanceTicketPurchaseCostRevision" ADD COLUMN "childRebate" DECIMAL(24,4) NOT NULL DEFAULT 0 CHECK ("childRebate" >= 0);
