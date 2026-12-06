BEGIN;
ALTER TABLE finance_operational_requests
  ALTER COLUMN "dueAt" DROP NOT NULL,
  ADD CONSTRAINT finance_operational_required_due CHECK (kind = 'PURCHASE_REVIEW' OR "dueAt" IS NOT NULL);
COMMIT;
