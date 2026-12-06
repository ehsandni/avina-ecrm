CREATE TABLE "seo_observations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_id" uuid NOT NULL REFERENCES "seo_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "record_key" text NOT NULL,
  "scope_key" text NOT NULL UNIQUE,
  "kind" text NOT NULL,
  "provider" text NOT NULL,
  "title" text NOT NULL,
  "detail" text NOT NULL,
  "url" text,
  "data" jsonb NOT NULL DEFAULT '{}',
  "observed_at" timestamptz(3) NOT NULL,
  "state" text NOT NULL DEFAULT 'open' CHECK ("state" IN ('open','in_progress','done')),
  "owner_id" uuid REFERENCES "iam_users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "due_date" date,
  CONSTRAINT "seo_observations_job_id_record_key_key" UNIQUE ("job_id","record_key")
);
CREATE INDEX "seo_observations_kind" ON "seo_observations" ("kind","observed_at" DESC);
