BEGIN;

-- Keep previous numbers for audit. Existing book-bound identities stay stable.
LOCK TABLE "FinanceSettlementAccount" IN ACCESS EXCLUSIVE MODE;
DROP TRIGGER bank_accounting_code ON "FinanceSettlementAccount";
DROP INDEX "FinanceSettlementAccount_accountingCode_key";
ALTER TABLE "FinanceSettlementAccount"
  DROP CONSTRAINT bank_accounting_code_format,
  ADD COLUMN "legacyAccountingCode" varchar(7);
UPDATE "FinanceSettlementAccount"
SET "legacyAccountingCode" = "accountingCode",
    "accountingCode" = CASE WHEN "treasuryBookId" IS NOT NULL THEN "accountingCode" END
WHERE kind = 'BANK';

CREATE UNIQUE INDEX "FinanceSettlementAccount_treasuryBookId_accountingCode_key"
  ON "FinanceSettlementAccount" ("treasuryBookId", "accountingCode");
ALTER TABLE "FinanceSettlementAccount" ADD CONSTRAINT bank_accounting_code_format CHECK (
  ("treasuryBookId" IS NULL AND "accountingCode" IS NULL) OR
  (kind = 'BANK' AND "treasuryBookId" IS NOT NULL AND "accountingCode" IS NOT NULL
   AND "accountingCode" ~ '^5[0-9]{6}$' AND "accountingCode" <> '5000000')
);

CREATE OR REPLACE FUNCTION assign_bank_accounting_code() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  candidate integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.kind IS DISTINCT FROM OLD.kind
       OR NEW."accountingCode" IS DISTINCT FROM OLD."accountingCode"
       OR NEW."legacyAccountingCode" IS DISTINCT FROM OLD."legacyAccountingCode"
       OR (OLD."treasuryBookId" IS NOT NULL AND NEW."treasuryBookId" IS DISTINCT FROM OLD."treasuryBookId") THEN
      RAISE EXCEPTION 'Accounting identity is immutable';
    END IF;
    IF OLD."treasuryBookId" IS NOT NULL THEN RETURN NEW; END IF;
  ELSIF NEW."accountingCode" IS NOT NULL OR NEW."legacyAccountingCode" IS NOT NULL THEN
    RAISE EXCEPTION 'Accounting code must be generated';
  END IF;
  IF NEW.kind <> 'BANK' OR NEW."treasuryBookId" IS NULL THEN RETURN NEW; END IF;

  -- Serialize allocation within one ledger, including first attachment of old accounts.
  -- Keep soft-deleted/inactive codes reserved. Skip any pre-existing seven-digit details.
  PERFORM pg_advisory_xact_lock(hashtextextended('bank-code:' || NEW."treasuryBookId"::text, 0));
  WITH reserved AS (
    SELECT "accountingCode"::integer AS n FROM "FinanceSettlementAccount"
    WHERE "treasuryBookId" = NEW."treasuryBookId"
    UNION
    SELECT code::integer FROM accounting_details
    WHERE "bookId" = NEW."treasuryBookId" AND code ~ '^5[0-9]{6}$'
    UNION SELECT 5000000
  )
  SELECT min(r.n + 1) INTO candidate FROM reserved r
  WHERE NOT EXISTS (SELECT FROM reserved used WHERE used.n = r.n + 1);
  IF candidate IS NULL OR candidate > 5999999 THEN
    RAISE EXCEPTION 'Bank accounting code range exhausted';
  END IF;
  NEW."accountingCode" := candidate::text;
  RETURN NEW;
END $$;
CREATE TRIGGER bank_accounting_code BEFORE INSERT OR UPDATE ON "FinanceSettlementAccount"
  FOR EACH ROW EXECUTE FUNCTION assign_bank_accounting_code();

-- Only the system bank type changes. Existing saved detail codes and journals are untouched.
UPDATE accounting_configurations
SET attributes = attributes || '{"classificationNumberLength":"7","defaultFirstCode":"5000001"}'::jsonb,
    version = version + 1
WHERE kind = 'detail-types' AND code = 'FIN-CODING-001-5';
COMMIT;
