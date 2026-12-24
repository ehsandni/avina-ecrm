CREATE TABLE "messaging_read_receipts" (
  "conversationId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "messageId" UUID NOT NULL,
  PRIMARY KEY ("conversationId", "userId", "messageId"),
  FOREIGN KEY ("conversationId", "userId") REFERENCES "messaging_members" ("conversationId", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY ("messageId") REFERENCES "messaging_messages" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "messaging_read_receipts_messageId_idx" ON "messaging_read_receipts" ("messageId");
