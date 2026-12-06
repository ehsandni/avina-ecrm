-- Floating periods already have their own publication identity. Keep existing
-- rows and uniqueness intact while allowing the application-supported kind.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "website_publications"
  DROP CONSTRAINT "website_publications_kind_check",
  ADD CONSTRAINT "website_publications_kind_check"
    CHECK ("kind" IN ('ticket', 'tour', 'floating-tour'));
COMMIT;
