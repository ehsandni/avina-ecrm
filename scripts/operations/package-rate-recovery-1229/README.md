# Antalya rate import recovery

This bounded maintenance script repairs the 29 December 2026 import cohort. It compares every prior saved sale and recomputed purchase with the latest immutable publication before preparing a new draft for the current purchase batch. It preserves source-period identity when a package selected rows from several stay periods.

Run inside the authorized API container with its existing database environment. The default mode is read-only. The apply mode requires exactly seven eligible drafts, checks concurrent draft and purchase versions, creates new drafts in one transaction, and records recovery audit events. Existing drafts and publications remain available.

The production run restored 558 matching overrides in seven new drafts. All 579 original overrides matched the published sale and purchase references. Twenty-one Concorde De Luxe prices had no corresponding purchase rows in the new import and remain in their prior versions.

Future workbook originals are retained under branch and city scope. Earlier imports stored extracted rates without original file bytes, so their exact uploaded workbook cannot be recovered from those records. The existing generated rate export remains available.

Validation passed 21 API tests, 45 UI/model tests and five exact-price policy tests. Two additive migrations retain source files up to the existing 15 MiB import limit.
