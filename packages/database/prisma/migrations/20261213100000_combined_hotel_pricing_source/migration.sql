ALTER TABLE "PackagePricingTourDraft"
  ALTER COLUMN "batchId" DROP NOT NULL,
  ADD COLUMN "combinedPackId" UUID,
  ADD CONSTRAINT "PackagePricingTourDraft_combinedPackId_fkey"
    FOREIGN KEY ("combinedPackId") REFERENCES "reservation_combined_hotel_rate_packs"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "PackagePricingTourDraft_exactly_one_purchase_source"
    CHECK (num_nonnulls("batchId", "combinedPackId") = 1);

CREATE UNIQUE INDEX "PackagePricingTourDraft_departure_combined_pack_key"
  ON "PackagePricingTourDraft"("tourDepartureId", "combinedPackId");
