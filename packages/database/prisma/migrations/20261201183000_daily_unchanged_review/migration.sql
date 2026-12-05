BEGIN;
ALTER TABLE accounting_posting_effects DROP CONSTRAINT posting_effect_origin;
ALTER TABLE accounting_posting_effects ADD CONSTRAINT posting_effect_origin CHECK (
  num_nonnulls("eventId","saleDecisionId","decisionId","checkEventId","settlementId","originalId")>=1
  AND (amount>0 OR (amount=0 AND state='NO_ENTRY' AND kind='TRADE_CORRECTION' AND "decisionId" IS NOT NULL AND "originalId" IS NOT NULL AND facts->>'subtype' IS NOT DISTINCT FROM 'UNCHANGED'))
  AND category IN ('TRADE','FUNDS') AND currency ~ '^[A-Z]{3}$');
COMMIT;
