CREATE INDEX CONCURRENTLY "master_audit_events_outcome_occurredAt_id_idx"
ON master_audit_events (outcome, "occurredAt" DESC, id DESC);
