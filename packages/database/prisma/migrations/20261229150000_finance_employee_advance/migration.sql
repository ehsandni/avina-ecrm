-- Only new Finance-owned links. Existing requests and immutable PAY records are untouched.
BEGIN;
CREATE TABLE finance_employee_advances (
  "requestId" UUID PRIMARY KEY REFERENCES finance_operational_requests(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "workbenchRequestId" UUID NOT NULL UNIQUE REFERENCES customer_affairs_tickets(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "idempotencyKey" VARCHAR(160) NOT NULL UNIQUE,
  "companyId" UUID NOT NULL REFERENCES legal_entities(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "companyName" VARCHAR(200) NOT NULL,
  "branchName" VARCHAR(200) NOT NULL,
  "organizationUnitId" UUID NOT NULL REFERENCES hr_records(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "unitName" VARCHAR(200) NOT NULL,
  "personnelCode" VARCHAR(100) NOT NULL,
  "requestedAmount" DECIMAL(24,4) NOT NULL CHECK ("requestedAmount" > 0 AND "requestedAmount" = trunc("requestedAmount")),
  "requestedAt" TIMESTAMPTZ(3) NOT NULL,
  "approvedAt" TIMESTAMPTZ(3) NOT NULL CHECK ("approvedAt" >= "requestedAt"),
  "approvedByUserId" UUID NOT NULL REFERENCES iam_users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "approvedByName" VARCHAR(200) NOT NULL,
  "workbenchDeliveredVersion" INTEGER NOT NULL DEFAULT 0 CHECK ("workbenchDeliveredVersion" >= 0),
  "hrDeliveredVersion" INTEGER NOT NULL DEFAULT 0 CHECK ("hrDeliveredVersion" >= 0)
);
CREATE INDEX "finance_employee_advances_companyId_approvedAt_idx" ON finance_employee_advances ("companyId","approvedAt");

ALTER TABLE finance_operational_revisions
  ADD COLUMN "reversesPaymentId" UUID REFERENCES finance_operational_revisions(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT finance_revision_reversal_not_self CHECK ("reversesPaymentId" IS NULL OR (action='REVERSE' AND id <> "reversesPaymentId"));
CREATE UNIQUE INDEX "finance_operational_revisions_reversesPaymentId_key" ON finance_operational_revisions ("reversesPaymentId");

-- Legacy generic payment handlers must not process a new kind after a binary rollback.
-- Only the Finance handler sets the local transaction marker, after its access checks.
CREATE FUNCTION finance_guard_employee_advance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind='EMPLOYEE_ADVANCE' OR (TG_OP='UPDATE' AND OLD.kind='EMPLOYEE_ADVANCE') THEN
    IF current_setting('rubi.employee_advance', true) IS DISTINCT FROM 'on'
       OR NEW.kind <> 'EMPLOYEE_ADVANCE' OR NEW."payrollEmployeeId" IS NULL
       OR NEW."payrollPeriod" IS NOT NULL OR NEW."fiscalPeriodId" IS NULL
       OR NEW."hrRecordId" IS NOT NULL OR NEW."currencyCode" <> 'IRR' OR NEW.amount <> trunc(NEW.amount) THEN
      RAISE EXCEPTION 'Employee advance requires a scoped Finance transaction' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER finance_guard_employee_advance
  BEFORE INSERT OR UPDATE ON finance_operational_requests
  FOR EACH ROW EXECUTE FUNCTION finance_guard_employee_advance();
-- A posted compensating movement already accounts for this refund. Reject a second
-- journal reversal, including one requested after switching to an older binary.
CREATE FUNCTION finance_guard_advance_double_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM finance_accounting_events original
      JOIN finance_operational_revisions r ON r."reversesPaymentId" = original."recordId"
      JOIN finance_accounting_events compensation
        ON compensation."recordId" = r.id AND compensation."requestId" = original."requestId"
          AND compensation.kind = 'EMPLOYEE_ADVANCE_REVERSAL'
      LEFT JOIN accounting_posting_effects e ON e."eventId" = original.id
      LEFT JOIN accounting_posting_slots s ON s.id = e."slotId"
    WHERE original.kind = 'EMPLOYEE_ADVANCE_PAYMENT'
      AND (original."journalId" = NEW."reversalOfId" OR s."journalId" = NEW."reversalOfId")
  ) THEN
    RAISE EXCEPTION 'Advance already compensated' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER finance_guard_advance_double_reversal
  BEFORE INSERT OR UPDATE OF "reversalOfId" ON accounting_journals
  FOR EACH ROW WHEN (NEW."reversalOfId" IS NOT NULL)
  EXECUTE FUNCTION finance_guard_advance_double_reversal();
COMMIT;
