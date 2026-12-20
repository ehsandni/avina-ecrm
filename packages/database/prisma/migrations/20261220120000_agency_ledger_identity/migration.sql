-- Keep the seven-digit identity shared with suppliers and brokers intact.
BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '30s';
ALTER TABLE master_organizations ADD COLUMN "agencyCode" varchar(8)
  CHECK ("agencyCode" ~ '^3[0-9]{7}$' AND "agencyCode" <> '30000000');
CREATE UNIQUE INDEX "master_organizations_agencyCode_key" ON master_organizations ("agencyCode");
ALTER TABLE accounting_details ADD COLUMN "agencyOrganizationId" uuid
  REFERENCES master_organizations(id) ON UPDATE CASCADE ON DELETE RESTRICT;
CREATE UNIQUE INDEX "accounting_details_agencyOrganizationId_bookId_key"
  ON accounting_details ("agencyOrganizationId", "bookId");
CREATE FUNCTION protect_agency_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."agencyCode" IS NOT NULL AND NEW."agencyCode" IS DISTINCT FROM OLD."agencyCode" THEN
   RAISE EXCEPTION 'Agency ledger code is immutable';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_agency_code BEFORE UPDATE OF "agencyCode" ON master_organizations
 FOR EACH ROW EXECUTE FUNCTION protect_agency_code();
-- Validate the denormalized search key only after the allocator and the three
-- book projections have finished in the same transaction.
CREATE FUNCTION check_agency_detail_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM master_organizations o
   JOIN customers c ON c."organizationId"=o.id
   JOIN accounting_configurations t ON t.id=NEW."typeId" AND t."bookId"=NEW."bookId"
   WHERE o.id=NEW."agencyOrganizationId" AND o."agencyCode"=NEW.code
   AND c.id=NEW."customerId" AND t.kind='detail-types' AND t.code='FIN-CODING-001-3') THEN
   RAISE EXCEPTION 'Invalid corporate customer detail identity';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER agency_detail_identity AFTER INSERT OR UPDATE ON accounting_details
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW."agencyOrganizationId" IS NOT NULL)
 EXECUTE FUNCTION check_agency_detail_identity();
COMMIT;
