ALTER TABLE "reservation_hotel_rate_packs"
  ADD COLUMN "flexibleNights" SMALLINT,
  ADD CONSTRAINT "reservation_hotel_rate_packs_flexible_nights"
    CHECK ("flexibleNights" IS NULL OR ("flexibleNights" BETWEEN 1 AND 365 AND "checkOut" - "checkIn" >= "flexibleNights" AND method = 'STAY' AND "tourDepartureId" IS NULL));

ALTER TABLE "reservation_hotel_rate_batches"
  ADD COLUMN "flexibleNights" SMALLINT,
  ADD CONSTRAINT "reservation_hotel_rate_batches_flexible_nights"
    CHECK ("flexibleNights" IS NULL OR ("flexibleNights" BETWEEN 1 AND 365 AND "checkOut" - "checkIn" >= "flexibleNights" AND method = 'STAY' AND "tourDepartureId" IS NULL));

ALTER TABLE "reservation_combined_hotel_rate_packs"
  ADD COLUMN "flexibleNights" SMALLINT,
  ADD CONSTRAINT "reservation_combined_hotel_rate_packs_flexible_nights"
    CHECK ("flexibleNights" IS NULL OR ("flexibleNights" BETWEEN 1 AND 365 AND "checkOut" - "checkIn" >= "flexibleNights"));
