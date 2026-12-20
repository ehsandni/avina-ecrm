SET lock_timeout = '2s';
SET statement_timeout = '10s';

CREATE INDEX integration_telephony_inbox_payload_retention_idx
ON integration_telephony_inbox (status, "processedAt")
WHERE "encryptedPayload" IS NOT NULL;

RESET statement_timeout;
RESET lock_timeout;
