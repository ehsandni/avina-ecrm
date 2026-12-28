CREATE TABLE "reservation_hotel_rate_drafts" (
  "userId" UUID NOT NULL REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "branchId" UUID NOT NULL REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "cityId" UUID NOT NULL,
  "hotelId" UUID NOT NULL REFERENCES "master_hotels"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "checkIn" VARCHAR(10) NOT NULL,
  "checkOut" VARCHAR(10) NOT NULL,
  "nights" INTEGER NOT NULL,
  "mode" VARCHAR(16) NOT NULL,
  "content" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "hotel_rate_draft_pk" PRIMARY KEY ("userId","branchId","cityId","checkIn","checkOut","nights","mode","hotelId")
);
CREATE INDEX "reservation_hotel_rate_drafts_hotelId_idx" ON "reservation_hotel_rate_drafts"("hotelId");
CREATE INDEX "reservation_hotel_rate_drafts_branchId_idx" ON "reservation_hotel_rate_drafts"("branchId");
