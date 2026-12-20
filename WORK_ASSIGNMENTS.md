## B2B-SEARCH-SCOPE-1220 / PC-D

Reserve the master repository selection filter and test to keep shared agency code lookups scoped to full organization access. No shared contracts or database changes.

## B2B-FINANCE-I18N-1220 / PC-D

Reserve the shared web and API English catalogs for the new agency, book and finance inbox messages only. No schema or dependency changes.

## B2B-FINANCE-ATLAS-1220 / PC-D

Reserve the generated data atlas and workflow coverage for the agency identity migration in #2284. No schema or runtime changes.

## TOUR-CHILD-BAND / PC-A

Reserve package pricing fields, hotel labels, no-bed publication for manual, combined and charter rates, floating checkout validation, tests, translations and generated workflow metadata. Align master-selection test expectation with the explicit develop agencyCode search allowlist. No schema changes.

## DELIVERY-MATRIX / PC-A

Reserve Sales travel document table, reservation PDF helpers and focused tests. Include corresponding English overrides and generated workflow fingerprints. Existing financial gates and service scope preserved.

## ERP-PERFORMANCE-SAFE / PC-A

User requests safe performance improvements and develop merge. Reserve two additive index-only migrations (Integration Telephony retention, Master Data audit read path) and corresponding schema comment/index, global notification polling, tests, and generated source inventory. Migration Owner PC-A for this bounded change. Preserve all timing in visible tabs, access controls, retention and data. Release migration ownership after merge.

## FINANCE-INBOX-CLEANUP-1220 / PC-A

Reserve presentation-only finance inbox, broker header, gateway settlement controls and focused tests. No schema or dependency changes.

## SAVED-HOTEL-RATES-COMPACT-1220 / PC-A

Reserve the saved hotel package directory presentation, compact responsive cards and scoped tests. User requests develop merge. No pricing, API, schema or dependency changes.

## USER-MANAGEMENT-DESIGN-1220 / PC-A

Reserve the user management workspace layout, editor tab visibility and responsive styles, plus scoped regression tests. User selected design 1 and authorizes develop merge. No API, permission, schema or dependency changes.

## B2B-FINANCE-FLOW-1220 / PC-D

Owner-requested integration across B2B and Finance (PC-B/PC-A boundaries). Reserve agency code allocation and public detail sync, settlement scope, purchase and posting diagnostics, isolated tests, project status. No edits to PC-A inbox presentation or dependencies. PC-D reserves migration 20261220120000_agency_ledger_identity and schema for additive nullable agency code and FK, after PC-A index merge #2279. Existing public API shapes retained.

Completed the isolated checks and implementation. Release the migration lock after integration. The production backfill is a separate authorized operation with explicit checks.
