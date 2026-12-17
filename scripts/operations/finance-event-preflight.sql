-- psql -X -v ON_ERROR_STOP=1 -v branch_id=<uuid> -f scripts/operations/finance-event-preflight.sql
-- Diagnostic only. Residual candidates still need approval, period, account and rule checks.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
WITH facts AS (
  SELECT e.*, s.id AS contract, s.legal_entity_id AS issuer, s.status AS contract_status,
         p.status AS payment_status, p.id AS payment,
         p.amount = e.amount AND p.currency_code = e.currency
           AND p.finance_confirmed_at IS NOT NULL AND p.finance_confirmed_by_ref IS NOT NULL
           AND p.finance_receipt_account_id IS NOT DISTINCT FROM e."settlementAccountId" AS matched,
         a.id AS account,
         CASE WHEN e.kind = 'SALES_CONTRACT_CONFIRMED' THEN
           concat(e.kind, ':', e."requestId", ':', e.currency)
           ELSE e."sourceKey" END AS identity
  FROM finance_accounting_events e
  LEFT JOIN sales_contracts s ON s.id=e."requestId" AND s.branch_id=e."branchId"
  LEFT JOIN sales_contract_payment_entries p ON e.kind='CUSTOMER_RECEIPT'
    AND p.id=e."recordId" AND p.contract_id=s.id
  LEFT JOIN "FinanceSettlementAccount" a ON a.id=e."settlementAccountId"
    AND a."branchId"=e."branchId" AND a."currencyCode"=e.currency
    AND a."isActive" AND a."deletedAt" IS NULL
  WHERE e."branchId"=:'branch_id'::uuid AND e.source='SALES'
    AND e.kind IN ('SALES_CONTRACT_CONFIRMED','CUSTOMER_RECEIPT')
), classified AS (
  SELECT f.kind, f.currency, f.identity,
    CASE
      WHEN f."journalId" IS NOT NULL OR EXISTS (
        SELECT FROM accounting_journals j WHERE j."sourceKey"=f."sourceKey"
      ) OR EXISTS (
        SELECT FROM finance_accounting_workflows w WHERE w."sourceEventId"=f.id
          OR (f.kind='SALES_CONTRACT_CONFIRMED' AND w.kind='REVENUE' AND NOT w.cancelled
              AND w."contractId"=f.contract AND w.currency=f.currency)
      ) THEN 'existing_journal_or_workflow'
      WHEN EXISTS (SELECT FROM accounting_posting_effects d WHERE d."eventId"=f.id OR d.identity=f.identity)
        OR EXISTS (SELECT FROM accounting_posting_reservations r WHERE r."eventId"=f.id OR r.identity=f.identity)
        THEN 'already_claimed'
      WHEN count(*) OVER (PARTITION BY f.identity)>1 THEN 'multiple_source_versions'
      WHEN f.contract IS NULL THEN 'missing_or_foreign_contract'
      WHEN f.payment_status='FINANCE_VOIDED' THEN 'voided'
      WHEN f.issuer IS NULL OR f.contract_status NOT IN ('CONFIRMED','SENT_TO_RESERVATIONS','IN_PROGRESS','COMPLETED')
        THEN 'check_contract'
      WHEN f.kind='CUSTOMER_RECEIPT' AND (f.payment IS NULL OR f.payment_status<>'FINANCE_CONFIRMED' OR f.matched IS NOT TRUE)
        THEN 'check_payment'
      WHEN f.kind='CUSTOMER_RECEIPT' AND f.account IS NULL THEN 'check_receipt_account'
      WHEN f.kind='SALES_CONTRACT_CONFIRMED' THEN 'review_sale_approval_and_totals'
      ELSE 'review_receipt_rules_and_period'
    END AS disposition
  FROM facts f
)
SELECT kind, currency, disposition, count(*) AS events, count(DISTINCT identity) AS identities
FROM classified GROUP BY 1,2,3 ORDER BY 1,2,3;

-- Compare issuer ownership on both sides of the company routing rollout.
-- This does not claim that a deployed API has the new database guard.
SELECT to_regprocedure('accounting_event_matches_book(finance_accounting_events,accounting_books)') IS NOT NULL AS company_routing_installed;
WITH owners AS (
  SELECT DISTINCT CASE WHEN l.code='JAHAN_ACADEMIA' THEN 'JAHAN_BASTAN' ELSE l.code END AS code
  FROM finance_accounting_events e
  JOIN sales_contracts s ON s.id=e."requestId" AND s.branch_id=e."branchId"
  JOIN legal_entities l ON l.id=s.legal_entity_id
  WHERE e."branchId"=:'branch_id'::uuid AND e.source='SALES'
    AND e.kind IN ('SALES_CONTRACT_CONFIRMED','CUSTOMER_RECEIPT')
)
SELECT o.code, count(b.id) AS posting_books,
       count(b.id) FILTER (WHERE b."branchId"=:'branch_id'::uuid) AS same_branch,
       count(p."bookId") FILTER (WHERE p.enabled) AS enabled,
       count(p."bookId") FILTER (WHERE p.enabled AND p.automatic) AS automatic
FROM owners o
LEFT JOIN legal_entities l ON l.code=o.code AND l."isActive"
LEFT JOIN accounting_books b ON l.id=b."legalEntityId" AND b.active AND b."allowsPosting"
LEFT JOIN accounting_posting_policies p ON p."bookId"=b.id
GROUP BY o.code ORDER BY o.code;
ROLLBACK;
