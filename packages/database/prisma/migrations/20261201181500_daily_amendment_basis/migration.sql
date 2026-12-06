BEGIN;
ALTER TABLE accounting_posting_effects DROP CONSTRAINT posting_correction_origin;
ALTER TABLE accounting_posting_effects ADD CONSTRAINT posting_correction_origin CHECK (
 ("originalId" IS NULL AND "correctionProofId" IS NULL) OR
 ("originalId" IS NOT NULL AND num_nonnulls("correctionProofId","decisionId")=1));
CREATE UNIQUE INDEX posting_correction_revision ON accounting_posting_effects ("originalId","decisionId") WHERE "originalId" IS NOT NULL;
CREATE FUNCTION accounting_check_original_group() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."originalId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounting_posting_effects o WHERE o.id=NEW."originalId" AND o.state='POSTED'
 AND o."originalId" IS NULL AND o."bookId"=NEW."bookId" AND o.currency=NEW.currency AND o.category=NEW.category AND o."contractId" IS NOT DISTINCT FROM NEW."contractId")
 THEN RAISE EXCEPTION 'Invalid original accounting group'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER posting_original_guard BEFORE INSERT ON accounting_posting_effects FOR EACH ROW EXECUTE FUNCTION accounting_check_original_group();
CREATE FUNCTION accounting_posting_clock(at_time timestamptz, tz text, cutoff_time time)
RETURNS TABLE("approvedAt" timestamptz,"targetDate" text,"dueAt" timestamptz) LANGUAGE sql STABLE AS $$
 WITH local_stamp AS (SELECT at_time AT TIME ZONE tz AS t),
 target AS (SELECT t::date+(t::time>cutoff_time)::int AS day FROM local_stamp)
 SELECT at_time,to_char(day,'YYYY-MM-DD'),(day+cutoff_time) AT TIME ZONE tz FROM target;
$$;
COMMIT;
