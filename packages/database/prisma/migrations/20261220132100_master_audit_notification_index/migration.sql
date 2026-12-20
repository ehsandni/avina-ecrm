SET lock_timeout = '2s';
SET statement_timeout = '10s';

CREATE INDEX "master_audit_events_outcome_occurredAt_id_idx"
ON master_audit_events (outcome, "occurredAt" DESC, id DESC);

RESET statement_timeout;
RESET lock_timeout;
