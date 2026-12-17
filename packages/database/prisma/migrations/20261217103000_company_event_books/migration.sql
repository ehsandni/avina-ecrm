BEGIN;
-- Operational branches remain immutable. A contract issuer or an assigned cost owns
-- the money even when a shared sales office captured the source.
CREATE FUNCTION accounting_event_matches_book(f finance_accounting_events, b accounting_books)
RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE issuer text;
BEGIN
 IF f."fiscalPeriodId" IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM accounting_periods p WHERE p.id=f."fiscalPeriodId" AND p."bookId"=b.id
 ) THEN RETURN false; END IF;
 IF f.source='TICKET' AND f.kind IN ('TICKET_PAYABLE','TICKET_PAYMENT') THEN
   RETURN EXISTS (
     SELECT 1 FROM "FinanceTicketPurchaseCostRevision" c
     WHERE c."requestId"=f."requestId" AND c."branchId"=f."branchId" AND c."bookId"=b.id
       AND b."legalEntityId" IS NOT NULL AND (
         (f.kind='TICKET_PAYABLE' AND c.id=f."recordId") OR
         (f.kind='TICKET_PAYMENT' AND EXISTS (
           SELECT 1 FROM "FinanceTicketPurchasePaymentRevision" pay
           WHERE pay.id=f."recordId" AND pay."costRevisionId"=c.id))
       )
   );
 ELSIF f.source='SALES' AND f.kind IN ('SALES_CONTRACT_CONFIRMED','CUSTOMER_RECEIPT') THEN
   SELECT l.code INTO issuer FROM sales_contracts s JOIN legal_entities l ON l.id=s.legal_entity_id
   WHERE s.id=f."requestId" AND s.branch_id=f."branchId"
     AND (f.kind='SALES_CONTRACT_CONFIRMED' OR EXISTS (
       SELECT 1 FROM sales_contract_payment_entries pay WHERE pay.id=f."recordId" AND pay.contract_id=s.id));
 ELSIF f.source='RESERVATIONS' AND f.kind IN ('RESERVATION_PAYABLE','RESERVATION_PAYMENT') THEN
   SELECT l.code INTO issuer FROM "ReservationServicePurchase" p
   JOIN "ReservationIntake" i ON i.id=p."intakeId"
   JOIN sales_contracts s ON s.id=i."contractId" AND s.branch_id=i."branchId"
   JOIN legal_entities l ON l.id=s.legal_entity_id
   WHERE p.id=f."requestId" AND i."branchId"=f."branchId" AND (
     (f.kind='RESERVATION_PAYABLE' AND p.id=f."recordId") OR
     (f.kind='RESERVATION_PAYMENT' AND EXISTS (
       SELECT 1 FROM "FinanceSupplierPaymentRevision" pay WHERE pay.id=f."recordId" AND pay."purchaseId"=p.id))
   );
 ELSE
   RETURN f."branchId"=b."branchId";
 END IF;
 RETURN EXISTS (SELECT 1 FROM legal_entities l WHERE l.id=b."legalEntityId"
   AND l.code=CASE WHEN issuer='JAHAN_ACADEMIA' THEN 'JAHAN_BASTAN' ELSE issuer END);
END $$;

CREATE OR REPLACE FUNCTION guard_financial_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Financial source events cannot be deleted'; END IF;
  IF (to_jsonb(NEW) - ARRAY['journalId','lastError','attemptedAt']) IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['journalId','lastError','attemptedAt']) THEN
    RAISE EXCEPTION 'Financial source event is immutable';
  END IF;
  IF OLD."journalId" IS NOT NULL AND NEW."journalId" IS DISTINCT FROM OLD."journalId" THEN
    RAISE EXCEPTION 'Financial journal association is immutable';
  END IF;
  IF NEW."journalId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM accounting_journals j JOIN accounting_books b ON b.id=j."bookId"
    WHERE j.id=NEW."journalId" AND accounting_event_matches_book(NEW::finance_accounting_events,b) AND j."sourceKey"=NEW."sourceKey"
  ) THEN RAISE EXCEPTION 'Financial journal must match source and company'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION accounting_posting_effect_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
 IF NEW."eventId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM finance_accounting_events f JOIN accounting_books b ON b.id=NEW."bookId" WHERE f.id=NEW."eventId" AND accounting_event_matches_book(f,b) AND f."journalId" IS NULL AND f.currency=NEW.currency AND f.amount=NEW.amount)
 THEN RAISE EXCEPTION 'Legacy event has a different owner or amount'; END IF;
 RETURN NEW;
END $$;
COMMIT;
