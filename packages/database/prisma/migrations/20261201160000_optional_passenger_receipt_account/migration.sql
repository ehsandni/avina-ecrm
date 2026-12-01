-- Preserve a destination already declared by Sales when Finance confirms the receipt.
ALTER TABLE "sales_contract_payment_entries"
  DROP CONSTRAINT "sales_contract_payment_entries_confirmed_account_check",
  ADD CONSTRAINT "sales_receipt_confirmed_destination_check"
    CHECK ("status" <> 'FINANCE_CONFIRMED'
      OR "destination_account_id" IS NULL
      OR "finance_receipt_account_id" IS NOT DISTINCT FROM "destination_account_id") NOT VALID;
