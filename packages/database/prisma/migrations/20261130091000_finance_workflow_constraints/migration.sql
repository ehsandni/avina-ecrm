BEGIN;
ALTER TABLE finance_contract_authorizations
  ADD CONSTRAINT finance_authorization_action CHECK (action IN ('GRANT','REVOKE') AND version > 0 AND "contractVersion" > 0),
  ADD CONSTRAINT finance_authorization_type CHECK (type IN ('RESERVATION_START','RESERVATION_WITHOUT_DEPOSIT','INSTALLMENTS_WITHOUT_DEPOSIT','DOCUMENT_ISSUE','DOCUMENT_RELEASE','CHECK_DEADLINE_EXTENSION','TRAVEL_WITHOUT_ORIGINAL','CANCELLATION','REACTIVATION'));
ALTER TABLE finance_guarantee_cycles
  ADD CONSTRAINT finance_guarantee_deadline CHECK (("startedAt" IS NULL AND "deadlineAt" IS NULL) OR ("startedAt" IS NOT NULL AND "deadlineAt" = "startedAt" + INTERVAL '24 hours'));
ALTER TABLE finance_checks
  ADD CONSTRAINT finance_check_type CHECK (type IN ('GUARANTEE','RECEIVABLE','PAYABLE')),
  ADD CONSTRAINT finance_check_value CHECK (amount > 0 AND "currencyCode" ~ '^[A-Z]{3}$' AND "dueDate" >= "issueDate" AND version > 0),
  ADD CONSTRAINT finance_check_states CHECK (status IN ('REGISTERED','REPLACED','RETURNED','CANCELLED','DEPOSITED','PARTIALLY_CLEARED','CLEARED','BOUNCED') AND "imageStatus" IN ('PENDING','APPROVED','REJECTED') AND "originalStatus" IN ('PENDING','APPROVED','REJECTED')),
  ADD CONSTRAINT finance_check_guarantee_source CHECK (type <> 'GUARANTEE' OR ("cycleId" IS NOT NULL AND "contractId" IS NOT NULL)),
  ADD CONSTRAINT finance_check_replacement CHECK ("replacementOfId" IS NULL OR "replacementOfId" <> id),
  ADD CONSTRAINT finance_check_original_review CHECK ("originalStatus" <> 'APPROVED' OR ("originalReceivedAt" IS NOT NULL AND "originalApprovedAt" IS NOT NULL));
ALTER TABLE finance_gateway_settlements
  ADD CONSTRAINT finance_gateway_settlement_value CHECK (amount > 0 AND (fee IS NULL OR fee >= 0) AND "currencyCode" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT finance_gateway_settlement_state CHECK (status IN ('NEW','APPROVED','REJECTED') AND version > 0);
ALTER TABLE finance_gateway_settlement_allocations
  ADD CONSTRAINT finance_gateway_allocation_source CHECK (num_nonnulls("paymentId","websiteReceiptId") = 1 AND amount > 0);
COMMIT;
