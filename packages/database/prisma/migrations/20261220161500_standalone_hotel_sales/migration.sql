CREATE TABLE "package_pricing_hotel_sale_publications" (
  "id" UUID NOT NULL,
  "hotelRateId" UUID NOT NULL,
  "revision" INTEGER NOT NULL,
  "actorId" UUID NOT NULL,
  "prices" JSONB NOT NULL,
  "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "package_pricing_hotel_sale_publications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "package_pricing_hotel_sale_publications_hotelRateId_fkey" FOREIGN KEY ("hotelRateId") REFERENCES "reservation_hotel_group_rates"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "package_pricing_hotel_sale_publications_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "package_pricing_hotel_sale_publications_hotelRateId_revision_key" ON "package_pricing_hotel_sale_publications"("hotelRateId", "revision");
