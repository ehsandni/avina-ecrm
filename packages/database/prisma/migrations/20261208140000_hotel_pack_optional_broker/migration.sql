-- Rate packs may be brokerless. Existing foreign keys and historical rows remain intact.
ALTER TABLE "reservation_hotel_group_rates"
  DROP CONSTRAINT "reservation_hotel_group_rates_broker_source_check",
  ADD CONSTRAINT "reservation_hotel_group_rates_broker_source_check"
  CHECK (NOT ("brokerId" IS NOT NULL AND "registeredBrokerId" IS NOT NULL));

CREATE UNIQUE INDEX "reservation_hotel_group_rates_batch_hotel_no_broker_key"
  ON "reservation_hotel_group_rates"("batchId", "hotelId")
  WHERE "brokerId" IS NULL AND "registeredBrokerId" IS NULL;
