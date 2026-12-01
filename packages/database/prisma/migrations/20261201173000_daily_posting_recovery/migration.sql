BEGIN;
ALTER TABLE accounting_posting_effects
 ADD COLUMN "nextDate" varchar(10), ADD COLUMN "nextDueAt" timestamptz(3),
 ADD COLUMN attempts integer NOT NULL DEFAULT 0, ADD COLUMN "lastAttemptAt" timestamptz(3);
ALTER TABLE accounting_posting_effects ADD CONSTRAINT posting_effect_state CHECK (
 state IN ('READY','PREPARED','ERROR','BLOCKED','POSTED','NO_ENTRY') AND
 (("nextDate" IS NULL AND "nextDueAt" IS NULL) OR ("nextDate">"targetDate" AND "nextDueAt" IS NOT NULL)));
CREATE FUNCTION accounting_posting_effect_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Source evidence is immutable'; END IF;
 IF TG_OP='UPDATE' AND (
   (to_jsonb(OLD) - ARRAY['state','version','error','override','ruleId','slotId','eventId','checkEventId','nextDate','nextDueAt','attempts','lastAttemptAt'])
   IS DISTINCT FROM
   (to_jsonb(NEW) - ARRAY['state','version','error','override','ruleId','slotId','eventId','checkEventId','nextDate','nextDueAt','attempts','lastAttemptAt'])
   OR (OLD."eventId" IS NOT NULL AND NEW."eventId" IS DISTINCT FROM OLD."eventId")
   OR (OLD."checkEventId" IS NOT NULL AND NEW."checkEventId" IS DISTINCT FROM OLD."checkEventId")
   OR (OLD.state IN ('POSTED','NO_ENTRY') AND (to_jsonb(OLD)-ARRAY['eventId','checkEventId']) IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['eventId','checkEventId']))
 ) THEN RAISE EXCEPTION 'Source evidence is immutable'; END IF;
 IF NEW."ruleId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounting_posting_rules WHERE id=NEW."ruleId" AND "bookId"=NEW."bookId" AND kind=NEW.kind AND currency=NEW.currency)
 THEN RAISE EXCEPTION 'Rule scope does not match effect'; END IF;
 IF NEW."slotId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM accounting_posting_slots WHERE id=NEW."slotId" AND "bookId"=NEW."bookId" AND category=NEW.category AND "documentDate"=coalesce(NEW."nextDate",NEW."targetDate"))
 THEN RAISE EXCEPTION 'Slot scope does not match effect'; END IF;
 IF NEW."eventId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM finance_accounting_events f JOIN accounting_books b ON b.id=NEW."bookId" WHERE f.id=NEW."eventId" AND f."branchId"=b."branchId" AND f."journalId" IS NULL AND f.currency=NEW.currency AND f.amount=NEW.amount)
 THEN RAISE EXCEPTION 'Legacy event has a different owner or amount'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER posting_effect_guard BEFORE INSERT OR UPDATE OR DELETE ON accounting_posting_effects FOR EACH ROW EXECUTE FUNCTION accounting_posting_effect_guard();
COMMIT;
