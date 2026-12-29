ALTER TABLE messaging_messages ADD COLUMN deleted_at TIMESTAMPTZ(3);
CREATE TABLE messaging_message_hidden (
  "messageId" UUID NOT NULL REFERENCES messaging_messages(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" UUID NOT NULL REFERENCES iam_users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "hiddenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("messageId", "userId")
);
CREATE INDEX "messaging_message_hidden_userId_idx" ON messaging_message_hidden ("userId");
