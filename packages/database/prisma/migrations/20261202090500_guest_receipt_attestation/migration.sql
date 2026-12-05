-- Preserve the exact bytes covered by the gateway signature, including the original timestamp spelling.
ALTER TABLE website_contract_payments ADD COLUMN "signedMessage" TEXT;
