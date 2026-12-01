-- An unassigned receipt must carry the confirmation reference and time.
-- If Sales declared a destination, Finance must preserve it.
ALTER TABLE "sales_contract_payment_entries"
  DROP CONSTRAINT "sales_contract_payment_entries_confirmed_account_check",
  ADD CONSTRAINT "sales_receipt_confirmed_destination_check"
    CHECK ("status" <> 'FINANCE_CONFIRMED' OR (
      ("finance_receipt_account_id" IS NOT NULL OR
        ("finance_confirmed_by_ref" IS NOT NULL AND "finance_confirmed_at" IS NOT NULL))
      AND ("destination_account_id" IS NULL OR
        "finance_receipt_account_id" IS NOT DISTINCT FROM "destination_account_id")
    )) NOT VALID;
