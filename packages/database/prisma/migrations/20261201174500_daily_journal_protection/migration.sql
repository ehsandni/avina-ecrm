BEGIN;
ALTER TABLE accounting_posting_effects ADD COLUMN "correctionProofId" uuid REFERENCES document_versions(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX posting_correction_proof ON accounting_posting_effects ("originalId","correctionProofId") WHERE "originalId" IS NOT NULL;
ALTER TABLE accounting_posting_effects ADD CONSTRAINT posting_correction_origin CHECK (("originalId" IS NULL)=("correctionProofId" IS NULL));
CREATE FUNCTION accounting_daily_journal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
 IF current_setting('nora.daily_posting',true) IS DISTINCT FROM 'on' THEN
   IF TG_TABLE_NAME='accounting_journals' THEN
     IF TG_OP<>'INSERT' AND OLD."sourceKey" LIKE 'DAILY:%' THEN RAISE EXCEPTION 'Daily journal changes require the owning operation'; END IF;
     IF TG_OP<>'DELETE' AND (NEW."sourceKey" LIKE 'DAILY:%' OR EXISTS(SELECT 1 FROM accounting_journals j WHERE j.id=NEW."reversalOfId" AND j."sourceKey" LIKE 'DAILY:%'))
     THEN RAISE EXCEPTION 'Daily journal changes require the owning operation'; END IF;
   ELSE
     IF TG_OP='DELETE' THEN target=OLD."journalId"; ELSE target=NEW."journalId"; END IF;
     IF EXISTS(SELECT 1 FROM accounting_journals j WHERE j.id=target AND j."sourceKey" LIKE 'DAILY:%')
     THEN RAISE EXCEPTION 'Daily journal lines require the owning operation'; END IF;
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER daily_journal_owner BEFORE INSERT OR UPDATE OR DELETE ON accounting_journals FOR EACH ROW EXECUTE FUNCTION accounting_daily_journal_guard();
CREATE TRIGGER daily_line_owner BEFORE INSERT OR UPDATE OR DELETE ON accounting_journal_lines FOR EACH ROW EXECUTE FUNCTION accounting_daily_journal_guard();
CREATE FUNCTION accounting_daily_company_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (OLD."legalEntityId" IS DISTINCT FROM NEW."legalEntityId" OR OLD."branchId" IS DISTINCT FROM NEW."branchId")
 AND EXISTS(SELECT 1 FROM accounting_posting_policies WHERE "bookId"=OLD.id)
 THEN RAISE EXCEPTION 'A configured posting book cannot change ownership'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER daily_company_guard BEFORE UPDATE OF "legalEntityId","branchId" ON accounting_books FOR EACH ROW EXECUTE FUNCTION accounting_daily_company_guard();
COMMIT;
