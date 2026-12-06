ALTER TYPE "SalesPaymentStatus" ADD VALUE 'CHECK_INSTRUMENT';
ALTER TABLE "finance_checks" ADD COLUMN "settlesByMovement" boolean NOT NULL DEFAULT false;
ALTER TABLE "finance_check_events"
  ADD COLUMN "bankAccountId" uuid REFERENCES "FinanceSettlementAccount"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "bankAmount" decimal(24,4),
  ADD COLUMN "receiptId" uuid UNIQUE REFERENCES "sales_contract_payment_entries"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "supplierPaymentId" uuid UNIQUE REFERENCES "FinanceSupplierPaymentRevision"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "statementRowId" uuid UNIQUE REFERENCES "finance_bank_statement_rows"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "check_movement_source" CHECK (
    ("bankAmount" IS NULL AND "bankAccountId" IS NULL AND "receiptId" IS NULL AND "supplierPaymentId" IS NULL AND "statementRowId" IS NULL)
    OR ("bankAmount" IS NOT NULL AND "bankAccountId" IS NOT NULL AND (
      ("bankAmount" > 0 AND action IN ('PARTIALLY_CLEARED','CLEARED') AND "receiptId" IS NOT NULL AND "supplierPaymentId" IS NULL)
      OR ("bankAmount" < 0 AND action = 'BANK_DEBIT' AND "receiptId" IS NULL AND "supplierPaymentId" IS NOT NULL)
    ))
  );
CREATE INDEX "finance_check_events_bankAccountId_bankAmount_occurredAt_idx"
  ON "finance_check_events"("bankAccountId","bankAmount","occurredAt");
