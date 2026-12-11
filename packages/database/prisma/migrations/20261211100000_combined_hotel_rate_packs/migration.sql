CREATE TABLE "reservation_combined_hotel_rate_packs" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "firstCityId" UUID NOT NULL,
    "secondCityId" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "checkIn" DATE NOT NULL,
    "checkOut" DATE NOT NULL,
    "currencyCode" VARCHAR(3) NOT NULL,
    "pairs" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "fingerprint" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "reservation_combined_hotel_rate_packs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reservation_combined_hotel_rate_pack_city_check" CHECK ("firstCityId" <> "secondCityId"),
    CONSTRAINT "reservation_combined_hotel_rate_pack_dates_check" CHECK ("checkIn" < "checkOut"),
    CONSTRAINT "reservation_combined_hotel_rate_packs_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reservation_combined_hotel_rate_packs_firstCityId_fkey" FOREIGN KEY ("firstCityId") REFERENCES "master_cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "reservation_combined_hotel_rate_packs_secondCityId_fkey" FOREIGN KEY ("secondCityId") REFERENCES "master_cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "reservation_combined_hotel_rate_packs_branchId_checkIn_idx" ON "reservation_combined_hotel_rate_packs"("branchId", "checkIn");
