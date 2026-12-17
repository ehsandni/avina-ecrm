ALTER TABLE "TourDeparture" ADD COLUMN "priceGroupId" UUID;
CREATE INDEX "TourDeparture_priceGroupId_idx" ON "TourDeparture"("priceGroupId");
ALTER TABLE "TourDeparture" ADD CONSTRAINT "TourDeparture_priceGroupId_fkey"
FOREIGN KEY ("priceGroupId") REFERENCES "TourDeparture"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "PackagePricingTourDraft" ADD COLUMN "priceSetKey" UUID;
