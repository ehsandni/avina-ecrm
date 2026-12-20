CREATE INDEX CONCURRENTLY integration_telephony_inbox_payload_retention_idx
ON integration_telephony_inbox (status, "processedAt")
WHERE "encryptedPayload" IS NOT NULL;
