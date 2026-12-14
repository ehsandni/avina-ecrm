ALTER TABLE "master_currencies"
  ADD COLUMN "exchangeUnit" integer NOT NULL DEFAULT 1 CHECK ("exchangeUnit" > 0),
  ADD COLUMN "roundingMethod" varchar(8) NOT NULL DEFAULT 'AUTO' CHECK ("roundingMethod" IN ('AUTO','UP','DOWN')),
  ADD COLUMN "minorName" varchar(160),
  ADD COLUMN "minorEnglishName" varchar(160),
  ADD COLUMN "accountingNote" varchar(2000);
ALTER TABLE "master_draft_exchange_rates" ADD COLUMN "allowInverse" boolean NOT NULL DEFAULT false;
ALTER TABLE "accounting_fx_snapshots" ADD COLUMN "referenceRateId" uuid REFERENCES "master_draft_exchange_rates"(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "accounting_fx_snapshots" ADD COLUMN "currencyPolicy" jsonb;
