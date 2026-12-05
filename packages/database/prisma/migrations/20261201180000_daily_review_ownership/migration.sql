BEGIN;
CREATE TABLE accounting_posting_reservations (
 "eventId" uuid PRIMARY KEY REFERENCES finance_accounting_events(id) ON DELETE RESTRICT,
 "bookId" uuid NOT NULL REFERENCES accounting_books(id) ON DELETE RESTRICT,
 identity varchar(240) NOT NULL, "createdAt" timestamptz(3) NOT NULL DEFAULT current_timestamp);
CREATE INDEX "accounting_posting_reservations_bookId_identity_idx" ON accounting_posting_reservations("bookId",identity);
CREATE TRIGGER posting_reservation_immutable BEFORE UPDATE OR DELETE ON accounting_posting_reservations FOR EACH ROW EXECUTE FUNCTION accounting_posting_immutable();
CREATE OR REPLACE FUNCTION accounting_event_route_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."journalId" IS NOT NULL AND NEW."journalId" IS DISTINCT FROM OLD."journalId" AND (
 EXISTS(SELECT 1 FROM accounting_posting_effects e WHERE e."eventId"=NEW.id) OR EXISTS(SELECT 1 FROM accounting_posting_reservations r WHERE r."eventId"=NEW.id))
 THEN RAISE EXCEPTION 'Event belongs to daily posting'; END IF;
 RETURN NEW;
END $$;
COMMIT;
