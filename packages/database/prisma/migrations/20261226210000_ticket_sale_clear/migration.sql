ALTER TABLE "TicketOfferStandaloneSalePrice" ADD COLUMN "isCleared" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TicketOfferRoundTripSalePrice" ADD COLUMN "isCleared" BOOLEAN NOT NULL DEFAULT false;
