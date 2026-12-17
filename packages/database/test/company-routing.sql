-- Execute only on an isolated migrated test database. All fixtures shadow real tables.
BEGIN;
CREATE TEMP TABLE legal_entities AS SELECT * FROM public.legal_entities WITH NO DATA;
CREATE TEMP TABLE sales_contracts AS SELECT * FROM public.sales_contracts WITH NO DATA;
CREATE TEMP TABLE sales_contract_payment_entries AS SELECT * FROM public.sales_contract_payment_entries WITH NO DATA;
CREATE TEMP TABLE "ReservationIntake" AS SELECT * FROM public."ReservationIntake" WITH NO DATA;
CREATE TEMP TABLE "ReservationServicePurchase" AS SELECT * FROM public."ReservationServicePurchase" WITH NO DATA;
CREATE TEMP TABLE "FinanceSupplierPaymentRevision" AS SELECT * FROM public."FinanceSupplierPaymentRevision" WITH NO DATA;
CREATE TEMP TABLE "FinanceTicketPurchaseCostRevision" AS SELECT * FROM public."FinanceTicketPurchaseCostRevision" WITH NO DATA;
CREATE TEMP TABLE "FinanceTicketPurchasePaymentRevision" AS SELECT * FROM public."FinanceTicketPurchasePaymentRevision" WITH NO DATA;
CREATE TEMP TABLE accounting_periods AS SELECT * FROM public.accounting_periods WITH NO DATA;
DO $$
DECLARE
  f public.finance_accounting_events;
  b public.accounting_books;
  other public.accounting_books;
  cid uuid;
  issuer text;
  owner_id uuid;
  cost uuid;
  intake uuid;
  service uuid;
BEGIN
  INSERT INTO legal_entities(id,code) SELECT gen_random_uuid(), x FROM unnest(ARRAY['NIYAYESH_SEIR_SAHAR','JAHAN_BASTAN','JAHAN_ACADEMIA','GHESATI_RO']) x;
  FOREACH issuer IN ARRAY ARRAY['NIYAYESH_SEIR_SAHAR','JAHAN_BASTAN','JAHAN_ACADEMIA','GHESATI_RO'] LOOP
    SELECT id INTO owner_id FROM legal_entities WHERE code=issuer;
    SELECT id INTO b."legalEntityId" FROM legal_entities WHERE code=CASE WHEN issuer='JAHAN_ACADEMIA' THEN 'JAHAN_BASTAN' ELSE issuer END;
    b.id:=gen_random_uuid(); b."branchId":=gen_random_uuid();
    other.id:=gen_random_uuid();other."branchId":=gen_random_uuid();other."legalEntityId":=gen_random_uuid();
    f."branchId":=other."branchId"; f."fiscalPeriodId":=NULL;
    cid:=gen_random_uuid();cost:=gen_random_uuid();intake:=gen_random_uuid();service:=gen_random_uuid();
    INSERT INTO sales_contracts(id,branch_id,legal_entity_id) VALUES(cid,f."branchId",owner_id);
    INSERT INTO "ReservationIntake"(id,"contractId","branchId") VALUES(intake,cid,f."branchId");
    INSERT INTO "ReservationServicePurchase"(id,"intakeId") VALUES(service,intake);
    f.source:='SALES'; f.kind:='SALES_CONTRACT_CONFIRMED'; f."requestId":=cid;
    ASSERT accounting_event_matches_book(f,b) AND NOT accounting_event_matches_book(f,other),'sale';
    f.kind:='CUSTOMER_RECEIPT'; f."recordId":=gen_random_uuid();
    ASSERT NOT accounting_event_matches_book(f,b),'missing payment';
    INSERT INTO sales_contract_payment_entries(id,contract_id) VALUES(f."recordId",cid);
    ASSERT accounting_event_matches_book(f,b) AND NOT accounting_event_matches_book(f,other),'receipt';
    f.source:='RESERVATIONS';f.kind:='RESERVATION_PAYABLE';f."recordId":=service;f."requestId":=service;
    ASSERT accounting_event_matches_book(f,b) AND NOT accounting_event_matches_book(f,other),'service';
    f.kind:='RESERVATION_PAYMENT';f."recordId":=gen_random_uuid();
    INSERT INTO "FinanceSupplierPaymentRevision"(id,"purchaseId") VALUES(f."recordId",service);
    ASSERT accounting_event_matches_book(f,b) AND NOT accounting_event_matches_book(f,other),'service payment';
    f.source:='TICKET';f.kind:='TICKET_PAYABLE';f."requestId":=gen_random_uuid();f."recordId":=cost;
    INSERT INTO "FinanceTicketPurchaseCostRevision"(id,"requestId","branchId","bookId") VALUES(cost,f."requestId",f."branchId",b.id);
    ASSERT accounting_event_matches_book(f,b) AND NOT accounting_event_matches_book(f,other),'ticket';
    f.kind:='TICKET_PAYMENT';f."recordId":=gen_random_uuid();
    INSERT INTO "FinanceTicketPurchasePaymentRevision"(id,"costRevisionId") VALUES(f."recordId",cost);
    ASSERT accounting_event_matches_book(f,b) AND NOT accounting_event_matches_book(f,other),'ticket payment';
    f."fiscalPeriodId":=gen_random_uuid();
    INSERT INTO accounting_periods(id,"bookId") VALUES(f."fiscalPeriodId",other.id);
    ASSERT NOT accounting_event_matches_book(f,b),'foreign period';
  END LOOP;
END $$;
ROLLBACK;
