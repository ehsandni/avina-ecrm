BEGIN;
ALTER TABLE "FinanceTicketPurchaseCostRevision"
  ADD COLUMN "bookId" uuid REFERENCES accounting_books(id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "FinanceTicketPurchaseCostRevision_bookId_requestId_idx"
  ON "FinanceTicketPurchaseCostRevision" ("bookId", "requestId");
ALTER TABLE finance_operational_requests
  ADD COLUMN "servicePurchaseId" uuid REFERENCES "ReservationServicePurchase"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "ticketCostId" uuid REFERENCES "FinanceTicketPurchaseCostRevision"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT finance_purchase_review_source CHECK (
    (kind = 'PURCHASE_REVIEW' AND num_nonnulls("servicePurchaseId", "ticketCostId") = 1
      AND "sourceVersion" IS NOT NULL AND "sourceVersion" > 0 AND "fiscalPeriodId" IS NOT NULL
      AND status IN ('APPROVED','REJECTED','CORRECTION_REQUIRED'))
    OR (kind <> 'PURCHASE_REVIEW' AND "servicePurchaseId" IS NULL AND "ticketCostId" IS NULL));
CREATE UNIQUE INDEX "finance_operational_requests_servicePurchaseId_key" ON finance_operational_requests ("servicePurchaseId");
CREATE UNIQUE INDEX "finance_operational_requests_ticketCostId_key" ON finance_operational_requests ("ticketCostId");
COMMIT;
