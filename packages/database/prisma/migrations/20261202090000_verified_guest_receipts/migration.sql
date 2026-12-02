BEGIN;
-- AlterTable
ALTER TABLE "accounting_posting_effects" ADD COLUMN     "guestAllocationId" UUID,
ADD COLUMN     "guestReceiptId" UUID;

-- AlterTable
ALTER TABLE "sales_receipt_allocations" ADD COLUMN     "bookId" UUID,
ADD COLUMN     "matchedCustomerId" UUID,
ADD COLUMN     "proofVersionId" UUID,
ADD COLUMN     "websiteReceiptId" UUID,
ALTER COLUMN "sourcePaymentId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "website_contract_payments" ADD COLUMN     "destinationAccountId" UUID,
ADD COLUMN     "proofSignature" CHAR(64);

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_effects_guestReceiptId_key" ON "accounting_posting_effects"("guestReceiptId");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_effects_guestAllocationId_key" ON "accounting_posting_effects"("guestAllocationId");

-- CreateIndex
CREATE INDEX "sales_receipt_allocations_websiteReceiptId_createdAt_idx" ON "sales_receipt_allocations"("websiteReceiptId", "createdAt");

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_guestReceiptId_fkey" FOREIGN KEY ("guestReceiptId") REFERENCES "website_contract_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_guestAllocationId_fkey" FOREIGN KEY ("guestAllocationId") REFERENCES "sales_receipt_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_receipt_allocations" ADD CONSTRAINT "sales_receipt_allocations_websiteReceiptId_fkey" FOREIGN KEY ("websiteReceiptId") REFERENCES "website_contract_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_receipt_allocations" ADD CONSTRAINT "sales_receipt_allocations_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_receipt_allocations" ADD CONSTRAINT "sales_receipt_allocations_matchedCustomerId_fkey" FOREIGN KEY ("matchedCustomerId") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_receipt_allocations" ADD CONSTRAINT "sales_receipt_allocations_proofVersionId_fkey" FOREIGN KEY ("proofVersionId") REFERENCES "document_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "website_contract_payments" ADD CONSTRAINT "website_contract_payments_destinationAccountId_fkey" FOREIGN KEY ("destinationAccountId") REFERENCES "FinanceSettlementAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE sales_receipt_allocations ADD CONSTRAINT receipt_allocation_owner CHECK (
  num_nonnulls("sourcePaymentId","websiteReceiptId")=1 AND
  (("websiteReceiptId" IS NULL AND num_nonnulls("bookId","matchedCustomerId","proofVersionId")=0) OR
   ("websiteReceiptId" IS NOT NULL AND "matchedCustomerId" IS NOT NULL AND "bookId" IS NOT NULL
     AND "reversalOfId" IS NULL AND "currencyCode"='IRR' AND trunc(amount)=amount))
);
-- Preserve the existing native-allocation and reversal validations and append-only history.
DROP TRIGGER sales_receipt_allocation_guard ON sales_receipt_allocations;
CREATE TRIGGER sales_receipt_allocation_guard BEFORE INSERT ON sales_receipt_allocations
  FOR EACH ROW WHEN (NEW."websiteReceiptId" IS NULL) EXECUTE FUNCTION guard_sales_receipt_allocation();
CREATE TRIGGER sales_receipt_allocation_immutable BEFORE UPDATE OR DELETE ON sales_receipt_allocations
  FOR EACH ROW EXECUTE FUNCTION guard_sales_receipt_allocation();
CREATE FUNCTION guard_guest_receipt_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE receipt website_contract_payments; used numeric;
BEGIN
  SELECT * INTO STRICT receipt FROM website_contract_payments WHERE id=NEW."websiteReceiptId" FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM accounting_books b JOIN legal_entities l ON l.id=b."legalEntityId"
     JOIN sales_contracts t ON t.id=NEW."targetContractId" AND t.legal_entity_id=b."legalEntityId"
     WHERE b.id=NEW."bookId" AND b.active AND l.code='NIYAYESH_SEIR_SAHAR'
       AND b."branchId"=receipt."branchId" AND t.branch_id=b."branchId" AND NEW."branchId"=t.branch_id
       AND t.customer_id=NEW."matchedCustomerId" AND t.finance_hidden_at IS NULL AND t.status<>'CANCELLED')
  THEN RAISE EXCEPTION 'Guest receipt and reviewed contract have incompatible scope'; END IF;
  SELECT coalesce(sum(amount),0) INTO used FROM sales_receipt_allocations WHERE "websiteReceiptId"=receipt.id;
  IF used+NEW.amount>receipt."amountRial" THEN RAISE EXCEPTION 'Guest receipt free amount exceeded'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guest_receipt_allocation_guard BEFORE INSERT ON sales_receipt_allocations
  FOR EACH ROW WHEN (NEW."websiteReceiptId" IS NOT NULL) EXECUTE FUNCTION guard_guest_receipt_allocation();
ALTER TABLE accounting_posting_effects DROP CONSTRAINT posting_effect_origin;
ALTER TABLE accounting_posting_effects ADD CONSTRAINT posting_effect_origin CHECK (
  ((num_nonnulls("guestReceiptId","guestAllocationId")=0 AND
    num_nonnulls("eventId","saleDecisionId","decisionId","checkEventId","settlementId","originalId")>=1
    AND kind NOT IN ('GUEST_GATEWAY_RECEIPT','GUEST_RECEIPT_ALLOCATION'))
   OR (num_nonnulls("guestReceiptId","guestAllocationId")=1 AND
    num_nonnulls("eventId","saleDecisionId","decisionId","checkEventId","settlementId","originalId")=0
    AND category='FUNDS' AND currency='IRR' AND
    (("guestReceiptId" IS NOT NULL AND kind='GUEST_GATEWAY_RECEIPT' AND "contractId" IS NULL)
     OR ("guestAllocationId" IS NOT NULL AND kind='GUEST_RECEIPT_ALLOCATION' AND "contractId" IS NOT NULL))))
  AND (amount>0 OR (amount=0 AND state='NO_ENTRY' AND kind='TRADE_CORRECTION' AND "decisionId" IS NOT NULL AND "originalId" IS NOT NULL AND facts->>'subtype' IS NOT DISTINCT FROM 'UNCHANGED'))
  AND category IN ('TRADE','FUNDS') AND currency ~ '^[A-Z]{3}$');
COMMIT;
