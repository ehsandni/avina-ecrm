ALTER TABLE "accounting_journal_lines"
  ADD COLUMN "reportingFxSnapshotId" UUID REFERENCES "accounting_fx_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "reportingCurrency" VARCHAR(3),
  ADD COLUMN "reportingRate" DECIMAL(38,18),
  ADD COLUMN "reportingAmount" DECIMAL(38,18),
  ADD CONSTRAINT "journal_reporting_amount_complete" CHECK (
    num_nonnulls("reportingFxSnapshotId", "reportingCurrency", "reportingRate", "reportingAmount") IN (0, 4)
    AND "reportingRate" > 0 AND "reportingAmount" >= 0
  );
