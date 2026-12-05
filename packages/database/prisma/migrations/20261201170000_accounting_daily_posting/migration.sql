BEGIN;
-- AlterTable
ALTER TABLE "accounting_journals" ADD COLUMN     "selfApprovalId" UUID;

-- CreateTable
CREATE TABLE "accounting_posting_policies" (
    "bookId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "automatic" BOOLEAN NOT NULL,
    "timeZone" VARCHAR(80) NOT NULL,
    "cutoff" VARCHAR(5) NOT NULL,
    "kinds" TEXT[],
    "actorId" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounting_posting_policies_pkey" PRIMARY KEY ("bookId")
);

-- CreateTable
CREATE TABLE "accounting_posting_rules" (
    "id" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL,
    "kind" VARCHAR(64) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "effectiveFrom" TIMESTAMPTZ(3) NOT NULL,
    "definition" JSONB NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounting_posting_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_posting_effects" (
    "id" UUID NOT NULL,
    "identity" VARCHAR(240) NOT NULL,
    "bookId" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "sourceVersion" VARCHAR(100) NOT NULL,
    "eventId" UUID,
    "decisionId" UUID,
    "saleDecisionId" UUID,
    "checkEventId" UUID,
    "settlementId" UUID,
    "contractId" UUID,
    "originalId" UUID,
    "kind" VARCHAR(64) NOT NULL,
    "category" VARCHAR(12) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "amount" DECIMAL(24,4) NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "approvedAt" TIMESTAMPTZ(3) NOT NULL,
    "targetDate" VARCHAR(10) NOT NULL,
    "dueAt" TIMESTAMPTZ(3) NOT NULL,
    "settings" JSONB NOT NULL,
    "facts" JSONB NOT NULL,
    "state" VARCHAR(24) NOT NULL DEFAULT 'READY',
    "version" INTEGER NOT NULL DEFAULT 1,
    "error" VARCHAR(2000),
    "override" JSONB,
    "ruleId" UUID,
    "slotId" UUID,

    CONSTRAINT "accounting_posting_effects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_posting_slots" (
    "id" UUID NOT NULL,
    "bookId" UUID NOT NULL,
    "documentDate" VARCHAR(10) NOT NULL,
    "category" VARCHAR(12) NOT NULL,
    "journalId" UUID,
    "automatic" BOOLEAN NOT NULL,
    "settings" JSONB NOT NULL,

    CONSTRAINT "accounting_posting_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_posting_lines" (
    "lineId" UUID NOT NULL,
    "effectId" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "accounting_posting_lines_pkey" PRIMARY KEY ("lineId")
);

-- CreateTable
CREATE TABLE "accounting_posting_runs" (
    "id" UUID NOT NULL,
    "slotId" UUID NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "result" JSONB NOT NULL,

    CONSTRAINT "accounting_posting_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounting_self_approvals" (
    "id" UUID NOT NULL,
    "journalId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "policyVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accounting_self_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accounting_posting_rules_bookId_kind_currency_effectiveFrom_idx" ON "accounting_posting_rules"("bookId", "kind", "currency", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_rules_bookId_code_version_key" ON "accounting_posting_rules"("bookId", "code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_effects_identity_key" ON "accounting_posting_effects"("identity");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_effects_eventId_key" ON "accounting_posting_effects"("eventId");

-- CreateIndex
CREATE INDEX "accounting_posting_effects_bookId_state_dueAt_idx" ON "accounting_posting_effects"("bookId", "state", "dueAt");

-- CreateIndex
CREATE INDEX "accounting_posting_effects_contractId_bookId_idx" ON "accounting_posting_effects"("contractId", "bookId");

-- CreateIndex
CREATE INDEX "accounting_posting_effects_originalId_idx" ON "accounting_posting_effects"("originalId");

-- CreateIndex
CREATE INDEX "accounting_posting_effects_slotId_idx" ON "accounting_posting_effects"("slotId");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_slots_journalId_key" ON "accounting_posting_slots"("journalId");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_slots_bookId_documentDate_category_key" ON "accounting_posting_slots"("bookId", "documentDate", "category");

-- CreateIndex
CREATE UNIQUE INDEX "accounting_posting_lines_effectId_position_key" ON "accounting_posting_lines"("effectId", "position");

-- CreateIndex
CREATE INDEX "accounting_posting_runs_slotId_startedAt_idx" ON "accounting_posting_runs"("slotId", "startedAt");

-- AddForeignKey
ALTER TABLE "accounting_journals" ADD CONSTRAINT "accounting_journals_selfApprovalId_fkey" FOREIGN KEY ("selfApprovalId") REFERENCES "accounting_self_approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_policies" ADD CONSTRAINT "accounting_posting_policies_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_policies" ADD CONSTRAINT "accounting_posting_policies_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rules" ADD CONSTRAINT "accounting_posting_rules_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_rules" ADD CONSTRAINT "accounting_posting_rules_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_periodId_bookId_fkey" FOREIGN KEY ("periodId", "bookId") REFERENCES "accounting_periods"("id", "bookId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "finance_accounting_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "finance_operational_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_saleDecisionId_fkey" FOREIGN KEY ("saleDecisionId") REFERENCES "sales_contract_audit_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_checkEventId_fkey" FOREIGN KEY ("checkEventId") REFERENCES "finance_check_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "finance_gateway_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "sales_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_originalId_fkey" FOREIGN KEY ("originalId") REFERENCES "accounting_posting_effects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "accounting_posting_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_effects" ADD CONSTRAINT "accounting_posting_effects_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "accounting_posting_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_slots" ADD CONSTRAINT "accounting_posting_slots_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "accounting_books"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_slots" ADD CONSTRAINT "accounting_posting_slots_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "accounting_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_lines" ADD CONSTRAINT "accounting_posting_lines_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "accounting_journal_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_lines" ADD CONSTRAINT "accounting_posting_lines_effectId_fkey" FOREIGN KEY ("effectId") REFERENCES "accounting_posting_effects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_posting_runs" ADD CONSTRAINT "accounting_posting_runs_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "accounting_posting_slots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_self_approvals" ADD CONSTRAINT "accounting_self_approvals_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "accounting_journals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_self_approvals" ADD CONSTRAINT "accounting_self_approvals_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "iam_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounting_self_approvals" ADD CONSTRAINT "accounting_self_approvals_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "accounting_configurations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Apply the evidence table, the replacement check and its guards atomically.
CREATE FUNCTION accounting_posting_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Published accounting evidence cannot be changed';
END $$;
CREATE TRIGGER posting_rule_immutable BEFORE UPDATE OR DELETE ON accounting_posting_rules FOR EACH ROW EXECUTE FUNCTION accounting_posting_immutable();
CREATE TRIGGER self_approval_immutable BEFORE UPDATE OR DELETE ON accounting_self_approvals FOR EACH ROW EXECUTE FUNCTION accounting_posting_immutable();
CREATE TRIGGER posting_line_immutable BEFORE UPDATE OR DELETE ON accounting_posting_lines FOR EACH ROW EXECUTE FUNCTION accounting_posting_immutable();
CREATE FUNCTION accounting_self_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."selfApprovalId" IS NOT NULL AND NEW.status IN ('APPROVED','POSTED') AND NOT EXISTS (
    SELECT 1 FROM accounting_self_approvals a JOIN accounting_configurations p ON p.id=a."policyId"
    WHERE a.id=NEW."selfApprovalId" AND a."journalId"=NEW.id AND a."actorId"=NEW."makerId" AND a."actorId"=NEW."approverId"
      AND p."bookId"=NEW."bookId" AND p.kind='approval-policies' AND p.active AND p.version=a."policyVersion"
      AND p.attributes->'allowSelfApproval'='true'::jsonb
  ) THEN RAISE EXCEPTION 'Invalid self approval evidence'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounting_check_self_approval BEFORE INSERT OR UPDATE ON accounting_journals FOR EACH ROW EXECUTE FUNCTION accounting_self_approval_guard();
ALTER TABLE accounting_journals ADD CONSTRAINT accounting_journal_checker_v2 CHECK
  (status NOT IN ('APPROVED','POSTED') OR ("approverId" IS NOT NULL AND ("approverId"<>"makerId" OR "selfApprovalId" IS NOT NULL))) NOT VALID;
ALTER TABLE accounting_journals VALIDATE CONSTRAINT accounting_journal_checker_v2;
ALTER TABLE accounting_journals DROP CONSTRAINT accounting_journal_checker;

ALTER TABLE accounting_posting_effects ADD CONSTRAINT posting_effect_origin CHECK
  (num_nonnulls("eventId","saleDecisionId","decisionId","checkEventId","settlementId","originalId")>=1
   AND amount>0 AND category IN ('TRADE','FUNDS') AND currency ~ '^[A-Z]{3}$');
ALTER TABLE accounting_posting_slots ADD CONSTRAINT posting_slot_category CHECK (category IN ('TRADE','FUNDS'));
CREATE FUNCTION accounting_posting_link_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM accounting_posting_effects e JOIN accounting_posting_slots s ON s.id=e."slotId" AND s."bookId"=e."bookId"
    JOIN accounting_journal_lines l ON l."journalId"=s."journalId" JOIN accounting_journals j ON j.id=l."journalId" AND j."bookId"=e."bookId"
    WHERE e.id=NEW."effectId" AND l.id=NEW."lineId" AND j.status='DRAFT') THEN RAISE EXCEPTION 'Posting group and journal do not match'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER posting_line_guard BEFORE INSERT ON accounting_posting_lines FOR EACH ROW EXECUTE FUNCTION accounting_posting_link_guard();
CREATE FUNCTION accounting_event_route_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."journalId" IS NOT NULL AND NEW."journalId" IS DISTINCT FROM OLD."journalId" AND EXISTS
    (SELECT 1 FROM accounting_posting_effects e WHERE e."eventId"=NEW.id) THEN RAISE EXCEPTION 'Event belongs to daily posting'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER posting_event_owner BEFORE UPDATE OF "journalId" ON finance_accounting_events FOR EACH ROW EXECUTE FUNCTION accounting_event_route_guard();

COMMIT;
