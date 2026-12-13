CREATE TABLE "reservation_hotel_coefficient_defaults" (
  "branchId" UUID NOT NULL,
  "hotelId" UUID NOT NULL,
  "roomTypeId" UUID NOT NULL,
  "combinations" JSONB NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "updatedByUserId" UUID NOT NULL,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "reservation_hotel_coefficient_defaults_pkey" PRIMARY KEY ("branchId", "hotelId", "roomTypeId"),
  CONSTRAINT "reservation_hotel_coefficient_defaults_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "reservation_hotel_coefficient_defaults_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "master_hotels"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "reservation_hotel_coefficient_defaults_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "master_room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "reservation_hotel_coefficient_defaults_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "hotel_coefficient_defaults_version_positive" CHECK ("version" > 0),
  CONSTRAINT "hotel_coefficient_defaults_combinations_array" CHECK (jsonb_typeof("combinations") = 'array' AND jsonb_array_length("combinations") BETWEEN 1 AND 100)
);
CREATE INDEX "reservation_hotel_coefficient_defaults_hotelId_roomTypeId_idx" ON "reservation_hotel_coefficient_defaults"("hotelId", "roomTypeId");
CREATE INDEX "reservation_hotel_coefficient_defaults_updatedByUserId_idx" ON "reservation_hotel_coefficient_defaults"("updatedByUserId");
