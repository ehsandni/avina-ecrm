## KL-PAIR-PERIODS / PC-A

Implemented shared multi-period pricing across destinations using the reservations stay windows, hotel pairs and matched per-period selections.

## CI-YEAR-ROLLOVER / PC-A

Aligned accounting workflow, completion and exchange office fiscal fixtures, fixed the proof polling clock and synced English poster labels for develop CI. No database or dependency change.

## KUALA-DAILY-RATINGS / PC-A

Fill missing daily poster ratings from the published hotel directory.

## KUALA-DAILY-PAIRS / PC-A

Implemented matching unbranded daily exports for Kuala Lumpur with Singapore, Penang or Langkawi.

## KUALA-DAILY-UNBRANDED / PC-A

Implemented single-destination Kuala Lumpur daily unbranded output with shared Antalya styling.

## DAILY-DOWNLOAD-RECOVERY / PC-A

Fixed version detection in the daily package frame. Browser-tested five output combinations.

## MULTI-PERIOD-SPLIT / PC-A

Implemented shared and individual pricing, explicit separation, per-date deletion and published-rate banner grouping. Ready for develop.

## DAILY-PACKAGE-HISTORY / PC-A

Implemented upcoming daily sales, one-month publication history and private persistent download reuse. Pending review for develop.

## COMBINED-COMMON-FARES / PC-A

Completed and released combined package pricing, layout and common-rate coverage. Web only in production. Reserve the two PostgreSQL fixture date windows needed by the failing CI gate.

## WORKBENCH-REQUEST-RELEASE-1230 / PC-C — APPROVED RELEASE

Owner approved push, PR to develop, resolving CI/conflicts, merge after all checks and deploying final develop. Reserve scoped request changes, their task/status notes, additive English catalogue repairs, the workspace-independent English inventory guard and the lint-only publication mapping repair exposed by the integrated CI run and generated assistant workflow/atlas fingerprints. Latest develop integrated without dropping Finance/pricing changes. Producer and consumer deploy together. Existing approved local samples remain outside production. No schema, migration or dependency changes. Preserve live overlays, mounted public assets and data services; use the existing bounded build/deploy lock and a verified encrypted rollback checkpoint.

## WORKBENCH-REQUEST-DATES-1230 / PC-C — LOCAL REVIEW

Owner-requested registration-date filters on the accepted localhost3121 preview. Branch codex/pc-c-workbench-request-dates-1230, base 308d3f4b1 plus owned local request actions. Reserve scoped Workbench request filter UI/CSS, Customer Affairs Web client, requests controller/service/repository and focused tests, three scoped Web English labels, status and task notes. Producer accepts optional createdFrom/createdBefore timestamps; Web consumer sends inclusive Tehran-day bounds via optional third argument. Apply date conditions before request limits, preserve branch/user/finance ordering and old unfiltered callers. No schema, migration, dependency or shared contract package changes. Preserve all earlier preview/action changes. 31 focused tests, lint, types, API/Web builds and desktop/mobile browser checks passed. Local review before push.

## WORKBENCH-REQUEST-ACTIONS-1230 / PC-C — LOCAL REVIEW

Owner-requested local request-card actions on the accepted preview at develop 308d3f4b1. Branch codex/pc-c-workbench-request-actions-1230. Reserve workbench-own-requests.tsx, scoped cancellation eligibility in workbench-policy.domain.ts and focused permission/side-effect tests. Cancellation replaces the hidden delete action during review, and delete is shown only for APPROVED, REJECTED and CANCELLED. Retain sender, HR and finance safeguards. No migration, dependency or shared contract changes. Preserve other preview and mobile work. Local review before any push.

## WORKBENCH-DEMO-1230 / PC-C — LOCAL PREVIEW READY

Owner-requested local preview of develop 308d3f4b1 with synthetic Workbench states. Branch codex/pc-c-workbench-demo-1230. Reserve isolated local runtime scripts under .worktrees/workbench-demo-runtime-1230, scoped preview fixtures only if needed, and this work item and project status. Preserve existing previews and colleague files. No production writes, migration edits, dependency or shared API contract changes. Use separate loopback API/Web/database and the existing production components.

## ERP-HANDSET-CALENDAR-1230 / PC-C — READY FOR REVIEW

Integrated the new pricing workspace fingerprint and hotel pair source route from #2393, and the 11 additional English labels. Preserved the upstream fare copy implementation and #2394 manual sync change. Normalized the handoff heading spacing. File reservations released.

Follow up #2383 on `codex/pc-c-erp-handset-calendar-cost-1230`. Deferred hidden Web DatePicker grid calculations, added focused render tests and refreshed the generated source inventory. Preserved public props, calendar arithmetic, markup, styling and desktop behaviour. No API, accounting logic, dependency or migration changes.

Updated docs/PROJECT_STATUS.md and only the eleven English hotel pricing entries required by the integrated base through #2391.

Integrated the existing PC-C lint fixes from dab6d251b and 2297c06eb on identical base blobs. The scoped fixes are retained after incorporating the newer API additions. No independent pricing changes or backend release.

## ACCOUNTING-FIXTURE-ISOLATION / PC-D — READY

Owner-requested audit after merged toast acceptance #2319. Reserve AccountingService command and snapshot, Finance fiscal context, Web ledger allocation and detail selectors, tests, scoped English catalog entries and optional AccountingConfigurationV1 provenance flag. API and Web ship together. New calendar codes via save-period require explicit creation intent. Existing allocations, year IDs and command replay retain compatibility. No live writes, migrations or dependency changes.

## QA-FINANCE-1230 / PC-D — READY

Owner-requested Finance receipt trace, Sales inbox projection and accounting event eligibility safeguards on codex/pc-d-qa-finance-1230. Reserve Finance receipt dispatcher and eligibility helpers, Sales finance projections, optional inbox receipt metadata in contracts, Web inbox and tests. Existing public clients keep working. No schema, permissions, dependency or migration changes.

## DETAIL-CODE-TAB-1229 / PC-D — DONE

Completed and released the shared PC-B/PC-D accounting detail code suggestion, editor, focused tests, English labels and [numbering notes](docs/tasks/FIN-CODING-001.md) on `codex/pc-d-detail-code-tab-1229`. Preserved the API shape, global issuance checks and bank numbering. No migration or dependency change.

## ERP-HANDSET-VIEWPORT-1230 / PC-C — MERGED #2383

PR #2383 verification follow-up reserved and released on the same branch. Restored six missing Web English entries in `apps/web/src/i18n/en-catalog.json` after #2381 and #2382. Integration retains the complete upstream test helper and independent-pair coverage from #2387. No pricing, accounting or API behavior changes. The phone deployment excludes the catalog synchronization.

Corrected the shared Web layout for phones reporting a wide viewport on `codex/pc-c-erp-handset-viewport-1230`. Scope includes sign-in, responsive styles, touch coordinates, popovers, keyboard handling and regression tests. No migration, dependency, API or business rule change.

Regenerated the four reviewed fingerprints in `docs/assistant/workflow-coverage.jsonl` for PR #2383. All workflow definitions are unchanged. Inventory checks passed and the shared file is released.

## Hotel search / PC-A 1229

Compact search above package composition prices. Bulk edits target visible rows only. No schema or API changes.

## Agency activation / PC-A 1229 — READY FOR REVIEW

Reserve B2B signs, agency storefront, additive OTP fields and migration. ERP provides invitation and activation-code POST, activate requires code and issues a site session. Deploy storefront with API. No new dependencies.

## WORKBENCH-ROUTING-1229 / PC-C — READY FOR REVIEW

Owner-requested executive direct-report routing, reviewer role labels and optional advance description. Reserve scoped IAM/HR/Customer Affairs request code, Workbench form and shared additive route metadata, targeted tests and translations, workflow inventory, status and task notes. No Finance, migration, dependency or permission changes.

## BANK-AUTOMATIC-DETAIL-1229 / PC-D — READY

Owner-requested Finance bank save and Accounting detail integration (PC-A/PC-B/PC-D), company bank dialog, tests and scoped i18n on codex/pc-d-bank-automatic-detail-1229. Reuse existing treasury references and active book, optional response fields for the ledger on options and linked detail on save (Finance producer, Treasury, Master Data and accounting editor consumers). No migration or dependency changes.

## Shared sales coupons / PC-A 1228

Owner requested ERP sales codes and three site checkout adapters. PC-A reserves Sales, site commerce, additive coupon migration and generated inventories. Existing authenticated site orders remain compatible. Site backends supply code and authenticated customer identity, ERP validates gross and quota and records a discount in the native transaction. No direct Finance writes.

## PC-A TICKET-XLSX-1228

Compact eight-column filtered flight pricing export in Sales. UI, workbook and tests only. No schema changes.

## BANK-CODES-BY-BOOK-1228 / PC-D — READY

Owner-requested Finance (PC-A) and Accounting (PC-B) integration on codex/pc-d-bank-codes-by-book-1228. Delivered the bank code migration, Prisma schema, bank detail coding contract, API, Web, English catalogs, data atlas and regression tests. Release the migration lock upon integration. No dependency or production changes.

## FLIGHT-SUMMARY-1228 / PC-A

Sales flight load grid footer and focused UI regression. No schema changes.

## HR-WORKBENCH-POLICY-1228 / PC-C — READY FOR REVIEW

Owner-assigned Workbench and HR implementation on `codex/pc-c-hr-workbench-policy-1228`. [Policy and handoff](docs/tasks/HR-WORKBENCH-POLICY-1228.md). Scoped Customer Affairs request orchestration, IAM personnel routing, HR attendance, balances and closed-period differences, Web, additive contracts, tests, translations and generated inventories. Previous request workflows remain readable. Salary advances and Finance are excluded. No locks on migrations, dependencies or financial files.

## PC-A AGENCY-B2B-1229

Owner-approved mixed-currency extension on `codex/pc-a-agency-rial-1229` follows the agency release. Same B2B, website holds and storefront scope. Use the existing approved website sell-rate feed. No new schema, permission, master-rate or provider changes.

Implementation ready for integration. Real PostgreSQL verification covers paid orders, single-use receipts, balances and cancellations. Site rollout uses a per-brand service at /agency-sales. Handoff for other workstations: pull develop, regenerate Prisma, rebuild database and contracts, then run migrations on the intended database.

Owner-authorized B2B sales and agency site access from develop 24c2c6c4bdc. Reserve Organizations, B2B, Sales, Pricing and site integration scopes, additive B2B migration, Prisma schema, contract exports, scoped translations, inventory and tests. ERP produces staff-only grade settings and site-bound passenger quotes for authorized branded site consumers. Preserve existing identities, issued contracts and API compatibility. No dependency changes.

## PC-A HOTEL-CURRENCY-RIGHT-1228

Align the per-hotel currency selector immediately to the right of temporary save in the RTL rate panel. No schema changes.

## HOTEL-EURO-1228 / PC-A

Reserve Sales package currency calculation, editor, publication, tests and inventory.

## FINANCE-INBOX-JOURNALS-1227 / PC-D

Owner-requested Finance and Accounting inbox presentation, shared event editor, Sales balance summary diagnostics, focused tests and scoped English catalog/status updates and the finance workspace fingerprint in docs/assistant/workflow-coverage.jsonl. Existing public contracts retained. No dependency, schema, posting rule or live data changes. Completed and released.

## PC-A / Preserve ticket publication scroll

Keep the grid mounted during publication refresh and center linked offers only on navigation. Web only.

## PC-A / Flight publication and fare visibility

Ticket publication rereads the commission trigger result, preserves version checks and shows per-route adult prices. Scope includes website ticket filters, scoped action feedback, translations and tests. No migration.

## PAIRED-SITE-PUBLICATION-1227 / PC-A

Reserve ticket publication transaction and paired fare tests, integration status for missing return fares. No schema or permission changes.

## ERP-TOAST-LIVE-FIXTURES-1226 / PC-C — ACTIVE

User-authorized completion of the 26 blocked or form-only acceptance cases from PR #2315 on Avina using synthetic, clearly identified test data and the existing demo account. Base develop 055cb0d1b. Scope reserves scripts/operations/toast-live-fixtures-1226, docs/tasks/ERP-TOAST-LIVE-ACCEPTANCE-1226.md, and scoped updates to WORK_ASSIGNMENTS.md and docs/PROJECT_STATUS.md. Prepare samples through public domain services and existing permissions. Identify a distinct non-default fiscal period before accounting mutations. No schema, migration, dependency or existing IAM permission expansion. Product fix reservation extends to apps/web/src/modules/finance/components/accounting-standard-mapping.tsx, accounting-standard-report.tsx and accounting-standard-cache.spec.tsx. Root invalidation currently misses standard caches after metadata saves, yielding stale entity versions. Existing API contracts and permissions are preserved. Also reserve the Finance subsidiary mapping component, Web API client, API accounting controller/service/accounts handler and focused tests. Add a minimal authorized destination directory because company-scoped books intentionally exclude other ledgers. Producer and consumer ship together, ordinary snapshot scoping stays intact, and the same branch and selectable-company allowlist is enforced when saving. No new IAM grants or shared database contracts. Reserve generated docs/assistant/data-atlas outputs and docs/assistant/source-inventory.json for regeneration required by the source-atlas gate after adding the Finance endpoint; no parallel owner is active. Existing user and colleague changes remain untouched.

## FLIGHT-CLEAR-PUBLISH / PC-A

Completed flight sale price removal and explicit site publication defaults. PC-A releases migration ownership on merge of 20261226210000_ticket_sale_clear. Deploy migration before API.

## ERP-TOAST-CHARTER-1226 / PC-C — DONE

Integrated the updated base of PR #2315 after #2316. Released charter export feedback in the three existing editor controls, host mapping, matching labels and Web tests. Preserved workbook creation and import. Verified three real workbooks and three failed export attempts with synthetic data. No change to production, access or dependencies.

## ERP-TOAST-GAPS-1226 / PC-C — DONE

Completed [39 audited outcomes](docs/tasks/ERP-ACTION-TOASTS-1224.md#follow-up-audit-of-39-outcomes) on `codex/pc-c-erp-toast-gaps-1226` from develop `e497117b7`. Released the scoped Web observer, form handlers, package export result callbacks, labels, tests and inventory. Local checks passed with one existing Dashboard skip. No API, data, migration, access or dependency changes. No merge or deployment performed.

## ERP-ACTION-TOASTS-WORKBENCH-1226 / PC-C — DONE

Integrated #2310 into PR #2299. Commit `5f3802fd3` covers approval at the current step, rejection, return for revision and deletion. Commit `6168138f9` prevents requests with short or blank text after trimming. Verified the HR inbox keeps its own feedback. Released the Workbench UI, Web client options, tests, English labels, workflow inventory and verification notes. No new API, schema, migration, dependency or deployment work.

## ERP-ACTION-TOASTS-ENTRY-1226 / PC-C — DONE

Integrated #2309 into the PR #2299 branch. Kept check-in locks and date range validation. Past-only and invalid hotel rate files now explain the block, and users see one warning for skipped dates after a mixed import. Added seven Web tests in `625b48b06` and rechecked the active and archived views. Released the package browser, hotel importer, Web labels, tests, workflow inventory and verification notes. No new API, schema, migration, dependency or deployment work.

## ERP-ACTION-TOASTS-TITLES-1226 / PC-C — DONE

Completed the PR #2299 follow-up on `codex/pc-c-erp-action-toasts-1224` through develop at `a4dfb0100`. Refined 133 route titles and named all 64 supported accounting commands. Combined #2305–#2308 with the existing form feedback. The hotel spreadsheet now produces a single batch outcome for closed periods. Archive filters use the ERP calendar with the same lower bound and reset behavior. Released the action labels, English catalogue, hotel import and archive controls, tests, generated inventory and verification notes. No migration, access or API change.

## ERP-ACTION-TOASTS-FILTERS-1226 / PC-C — DONE

Completed PR #2299 cases 44 and 45 on `codex/pc-c-erp-action-toasts-1224`. Reproduced a blocked browser storage read. HR and accounting now report applied, absent, unreadable and invalid saved filters on explicit restore. Rechecked failed writes, retry and removal. Added 13 tests and released the saved-filter controls, tests, English translations and verification notes. No change to the Workbench preview, server, access, contracts, dependencies or migrations.

## ERP-ACTION-TOASTS-SYNC-1224 / PC-C — DONE

Integrated Workbench #2300 and the latest purchase and attendance updates through develop at `f41cdf771` into the notification branch only. Preserved all translations and concurrent work. The updated Web build, tests and checks passed. Released the catalogue, workflow inventory and verification notes. No change to protected branches or deployed systems.

## ERP-ACTION-TOASTS-AUDIT-1224 / PC-C — DONE

Completed the 45 Web cases on `codex/pc-c-erp-action-toasts-1224` for PR #2299. The follow-up also covers related ticket and insurance files, purchase assignment, exports and browser links. The existing recording action uses transient results and keeps the [approved control](docs/tasks/CALL-CENTER-UI-PRESERVATION.md). Released client handlers, shared feedback and observer, English entries, tests, status and workflow inventory. No migration, API, access, dependency or server change. [Scope and verification](docs/tasks/ERP-ACTION-TOASTS-1224.md#follow-up-audit-of-45-operations).

## ERP-ACTION-TOASTS-1224 / PC-C — DONE

Branch `codex/pc-c-erp-action-toasts-1224` from `c0b8091b8`. Shared action feedback now covers the authenticated Web shell, form completion and file outcomes. The dedicated Sales search popover has been folded into the shared viewport. The inbox and call center controls are unchanged. Released the Web UI, English catalogue, status and generated inventory reservations. No migration, dependency or shared API contract change. [Implementation and checks](docs/tasks/ERP-ACTION-TOASTS-1224.md).

## ENTRY-RATE-LOCK / PC-A

Reservation hotel rate archive and write guards in API and Web. No migration.

## SPO-WORKFLOW-INVENTORY / PC-A

Refresh Nora coverage for the rate import and archive screens after #2306 and #2307. No runtime changes.

## SPO-PERIOD-REPLACE / PC-A

Implemented fixed-stay Excel replacement in Web reservations and tests. No migration or shared locks.

## CHILD-REBATE-TRANSLATION / PC-A

Synchronize the child rebate validation message in the API offline catalog with Web. No migration.

## CHILD-SEAT-REBATE / PC-A

Implemented ticket purchase revisions, optional childRebate amount in purchase contracts, Finance, Sales profit and ticket workspace. PC-A releases the additive migration and schema lock on integration. Existing callers omit the amount.

## SALES-INSURANCE-GUIDE-1220 / PC-A

Remove the insurance requirements disclosure in the Sales passenger document matrix only; reserve its UI, existing regression test and generated workflow metadata. No schema or dependency changes.

## INSURANCE-PROVIDER-CANCEL / PC-A

Reserve insurance provider cancellation, Reservations policy lifecycle and display, optional row actor display field, focused tests and translations. Verified synthetic sandbox cancellation against official Swagger. No database migration.

## PURCHASE-DEFAULT-PERIOD-1220 / PC-D

Completed Finance and Accounting event routing, daily approval and journal year checks. Verified 72 PostgreSQL integration tests, 35 finance unit tests, 3 localization checks, lint, formatting, types, API build and inventory checks. No schema or dependency changes. Reservation released.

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

## HOTEL-DBL-CURRENT-1227 / PC-A

Implemented saved hotel rate display and current hotel names in reservation and package pricing reads including package-tour-pricing.service.ts, tests, status and generated workflow inventory. No migration or contract change.

## Hotel directory layout (PC-A, 2026-12-28)

Compact accommodation workspace hotel columns, responsive styles and column alignment checks. Keep profile and actions available.

## Antalya Niyayesh child fare (PC-A, 2026-12-28)

Center a smiling child with side-swept hair on the teal no-bed price card. Refresh the generator entry and asset versions and verify PNG output.

## ERP hotel captions (PC-A, 2026-12-28)

Package pricing bridge and Antalya districts, template revisions and focused checks. Use uppercase ERP hotel labels with unified Deluxe spelling and display Kundu as Lara in Antalya posters.

## Jahan Antalya infant fare (PC-A, 2026-12-28)

Align the optional infant price with the return time card in the Jahan poster. Scope covers the template, stylesheet, asset revisions and poster check.

## Antalya child without bed (PC-A, 2026-12-27)

Niyayesh Antalya footer icon, cache revision and poster test. Center the baby face inside the fare card.

## Antalya child bed header (PC-A, 2026-12-27)

Niyayesh Antalya reference artwork and export header. Replace the child face with a child in bed and respect custom columns. No data changes.

## Flight detail cards (PC-A, 2026-12-27)

Flight load grid and its CSS module. Responsive selected flight summaries, fares and actions with natural height. No API or schema changes.

## SAVED-HOTEL-RATES-COMPACT-1220 / PC-A

Reserve the saved hotel package directory presentation, compact responsive cards and scoped tests. User requests develop merge. No pricing, API, schema or dependency changes.

## USER-MANAGEMENT-DESIGN-1220 / PC-A

Reserve the user management workspace layout, editor tab visibility and responsive styles, plus scoped regression tests. User selected design 1 and authorizes develop merge. No API, permission, schema or dependency changes.

## B2B-FINANCE-FLOW-1220 / PC-D

Owner-requested integration across B2B and Finance (PC-B/PC-A boundaries). Reserve agency code allocation and public detail sync, settlement scope, purchase and posting diagnostics, isolated tests, project status. No edits to PC-A inbox presentation or dependencies. PC-D reserves migration 20261220120000_agency_ledger_identity and schema for additive nullable agency code and FK, after PC-A index merge #2279. Existing public API shapes retained.

Completed the isolated checks and implementation. Release the migration lock after integration. The production backfill is a separate authorized operation with explicit checks.

## WORKBENCH-INBOX-1220 / PC-C — LOCAL PREVIEW

Workbench request surfaces, HR notice summaries, leave field and scoped tests. No migration or dependency changes.

## PC-C WORKBENCH-ACCOUNT-1220 — local preview

Account tab, profile navigation, request toolbar and local demo review. No database or dependency changes.

PC-C local review ready. Web scope only, 127 focused tests passed. No deployment.

## WORKBENCH-CALENDAR-1220 / PC-C — local preview

Continue wb1220 workspace, calendar components, Today week direction, i18n labels and tests only. No dependency or migration changes.

WORKBENCH-CALENDAR-1220 / PC-C — Local review ready. No migration or dependency lock.

PC-C WORKBENCH-TRACK-1220 — local request status, leave details, scoped tests and labels.

WORKBENCH-TRACK-1220 PC-C ready for local review. No database changes.

PC-C ACCOUNT-INLINE-1220 — continue local profile, workbench account, translations.

ACCOUNT-INLINE-1220 PC-C local review. No migrations.

PC-C WORKBENCH-TRACK-1220 follow-up — leave layout and reviewer labels.

PC-C ACCOUNT-INLINE-1220 follow-up: align form actions.

PC-C WORKBENCH-TRACK-1220 follow-up: display directory job titles in request detail.

PC-C WORKBENCH-TRACK-1220 follow-up: shared participant display across request surfaces.

PC-C WORKBENCH-LEAVE-DEADLINE-1220 — customer affairs leave review and workbench/HR UI only, no migration.

WORKBENCH-LEAVE-DEADLINE-1220 PC-C: 51 targeted API tests (including 5 PostgreSQL) and 136 targeted web tests passed. Local review.

WORKBENCH-LEAVE-DEADLINE-1220 PC-C: validity deadline display follow-up.

PC-C WORKBENCH-RELEASE-1220 — consolidated approved Workbench changes on codex/pc-c-workbench-release-1220, merge to develop requested. Local preview files excluded.

PC-C WORKBENCH-RELEASE-1220 — regenerate source inventory artefacts from integrated develop and Workbench changes for CI.

PC-C WORKBENCH-RELEASE-1220 — reconcile Workbench RTL calendar regression and missing English messages from integrated B2B/accounting changes. Shared translation and test files only.

PC-C WORKBENCH-RELEASE-1220 — split the ticket purchase rendering assertion into independent test cases for CI. No purchase implementation change.

PC-C WORKBENCH-RELEASE-1220 — reconcile consumer search privacy assertion after concurrent develop merges. Retain the producer restriction to the authorized B2B lists.

## STANDALONE-HOTEL-SALES-1220 / PC-A

Reserve Sales standalone hotel publication, Reservations purchase-rate public projection, package pricing contract/UI and additive migration. Migration owner PC-A for this task.

## FUTURE-PRICING-DEPARTURES-1220 / PC-A

Reserve the package-closing tour selection and pricing departure query. No schema or dependency changes.

PC-C WORKBENCH-REQUEST-CARD-1220 — request card UI, HR participant title projection to Customer Affairs and additive optional Workbench response fields; no migrations or dependency changes.

WORKBENCH-REQUEST-CARD-1220 PC-C: local review ready, targeted tests passed; additive contract only.

PC-C WORKBENCH-REQUEST-FORM-1220 — follow-up on existing Workbench request form and shared leave field presentation; no schema or dependency changes.

- PC-C | WB-1220-POLICY | codex/pc-c-workbench-request-card-1220 | locally verified | Workbench web + Customer Affairs + IAM directory + HR leave policy. Additive contracts producer CA, consumer web, optional discriminators for legacy clients. No migration or dependency lock.

## HR-DIRECT-VPN-1222 — PC-D — DEPLOYED / VERIFIED

Owner explicitly requests replacing both company-workstation attendance tunnels with direct production-server VPN access to the supplied internal provider hosts. Branch `codex/pc-d-hr-direct-vpn-1222`, base `origin/develop` a155b7a38. Reserve the new bounded operations scripts under `scripts/operations/hr-direct-vpn/`, task documentation and own status/assignment entries. Production reservation: attendance destination host routes/persistence, provider endpoint env configuration, and API/namespace-dependent Worker activation under `/opt/rubi/avina-deploy.lock`. Preserve the existing VPN/Issabel route, credentials, HR provider source identities, personnel mappings, dates, source allowlist, images and unrelated workloads. Prove provider identity through read-only comparisons before cutover. No HR source/API contract/UI/schema/migration/dependency changes; no overlapping producer writer is needed. Release this reservation after verification or rollback.

Direct source identity proved: primary is `.13:2222`, secondary `.15:2222`. Encrypted DB/config checkpoint and off-server digest verification precede locked API/Worker configuration activation with image IDs preserved. Full and recent native synchronization passes report both sources ready with zero created/updated/duplicate punches. Legacy workstation sockets/proxy services stopped and recovery timer disabled. Six route safety/reconnect regressions and systemd/Node validation pass. Only the two attendance origin env keys changed; HR source identities, allowlist, dates, IAM scope, existing VPN/PBX route and protected data/Web services are preserved. Reservation released. See [production evidence and rollback](docs/tasks/HR-DIRECT-VPN-1222.md).

## SERVER-DEVELOP-1222 — PC-D — DEPLOYED / VERIFIED

Owner explicitly authorizes updating production to the current develop revision and explicitly prohibits taking any backup for this update. Base `origin/develop` 47642687cebf52bc214de18f317c9ae141aa9593; branch `codex/pc-d-server-develop-1222`. Reserve this release's scripts/notes, exact-revision build/test inputs, additive migration deployment and the production Compose API/Web/Worker/namespace-dependent sidecar activation under `/opt/rubi/avina-deploy.lock`. Preserve existing private env/mounts, live source overlays, provider state and the direct attendance VPN routes/origins. No backup export, database dump or configuration-copy checkpoint may be created by this release. No destructive migration, VPN restart, dependency changes or manual GitHub workflow start/rerun. Release the deployment reservation after final acceptance.

SERVER-DEVELOP-1222 integration repair: the candidate's existing English coverage gate exposed 34 missing modern catalogue labels from the merged Workbench changes and preserved live overlays, including three existing legacy labels absent from the modern catalogue. Reserve additive entries in `apps/web/src/i18n/en-overrides.json` and its API display mirror only; retain all existing catalogue entries and translations. No active catalogue writer or local edits overlap this bounded repair. Persian UI, request rules, grants and provider behavior are unchanged. The real candidate's three completeness/synchronization tests pass with these two catalogues mounted; publish the repair and rebuild the affected translation bundles before activation.

Production now runs develop `64d9a757de763f2d124efd3023f1941cfbc5ed62`, including the catalogue repair in #2297. Shared/API/Worker/Web builds and TypeScript pass; 149 API and 133 Web checks pass on the unchanged business source, with final-artifact empty-PG migrations, 9 PostgreSQL/HTTP, 2 contracts and 3 catalogue checks passing. One additive hotel-sale publication migration applied with airline rows preserved. Source hashes, API display JSON mirror and current env inputs verified. Health, static assets, Worker auth/namespaces, AMI/recording and preserved data services pass after rollout. No backup or export was created. Reservation released. [Release evidence](docs/tasks/SERVER-DEVELOP-1222.md).
PC-C / Workbench performance 1224 / codex/pc-c-workbench-performance-1224 / Performance tab, scoped styles and rendering checks. Include only the two existing optional HR response fields (todayShift and monthlyLeave) from PC-C for the self-performance consumer. Older API responses are supported. No migration or permission changes. Other local changes remain separate. Completed. Eight tests, lint, types and targeted Workbench build passed. Reservation released.

## HR-ATTENDANCE-SCHEDULE-1224 — PC-D — DEPLOYED / VERIFIED

Owner requests direct Avina reads from both Jahan Gostar sources on Tehran clock slots: every five minutes during 08:00–10:00 and 16:00–18:00, every thirty minutes during 10:00–16:00. Add the owner's subsequent daily 23:50 read and preserve the active hourly policy outside those windows. Branch `codex/pc-d-hr-attendance-5-30-1224`, base `origin/develop` 67c3f640c. Reserve only the HR schedule helper/spec, related service lifecycle assertions, own task/status notes and a bounded production schedule-module image overlay plus API/namespace-dependent Worker activation under `/opt/rubi/avina-deploy.lock`. No overlapping schedule owner is active. Preserve current provider origins, VPN routes, credentials, actor scope, source IDs, import/calculation behavior, other active source overlays and unrelated Workbench changes. No schema, dependency or lockfile change, provider write, database dump or config-copy backup. Validate exact boundaries and the deployed source/compiled helper before completing. Lifecycle tests cover the existing repository catch-up startup and deployed wait-for-slot startup variants without changing either service implementation.

HR-ATTENDANCE-SCHEDULE-1224 acceptance: daily 23:50 included, 75 Tehran slots/day. Forty-two tests pass for each service variant, scoped lint and TypeScript build pass. Activated source 3516a1b2e on the then-current develop-fbfe2f8bd production API at 2026-12-24 10:52 UTC. Worker retained its image and rejoined the new API namespace; other services, environment and mounts were preserved. Health, Worker authentication, direct VPN settings and compiled schedule boundaries pass. This schedule task created no backup and applied no migration. Reservation released.
PC-C / Workbench all-section local preview 1226 / reserve localized-fetch development hook and workbench preview fixture; existing tab UI. No migration.
PC-C / Workbench request actions 1226 / reserve request form, request inbox, scoped customer affairs review service and tests. Existing local preview files belong to same PC-C and are preserved. No migration. Completed. Local tests, builds and browser checks pass. Reservation released.
PC-C / Workbench request action placement 1226 / request inbox action layout only, following owner annotations. No workflow changes. Completed. Reservation released.
PC-C / Detail status inline decisions 1226 / reserve request detail header layout and labels. No workflow changes. Completed. Reservation released.
PC-C / Workbench routing 1226 / reserve IAM request directory, HR unit projection, customer affairs request DTO/service/specs, request dialog and contracts/workbench/requests.ts. API produces optional requestBranchId for Web uploads and explicit other discriminator from Web to API, legacy clients supported. No schema or dependency changes.
PC-C / Workbench routing 1226 / Completed on task branch. 85 API tests including isolated PostgreSQL/HTTP and 118 Workbench tests passed. PR only per owner. Reservation released.
PC-C / Workbench quota 1226 / owner-directed alignment of HR and Workbench leave, attendance approval handoff, scoped tests and production verification. Reserve HR service, leave policy, customer affairs request service, request dialog and shared optional correction payload (Web producer and API consumer, legacy tickets remain readable). No migration or dependency lock.
PC-C / Workbench quota 1226 / API-only implementation and integration tests complete. Existing Web header format retained without contract changes. Release pending checks.
PC-C / Workbench quota 1226 / reserve HR self performance projection and tests to return only own quota summary for Workbench accounts, plus generated workflow coverage. No added IAM grants.
PC-C / Workbench quota 1226 / reserve three additive correction errors in Web en-overrides and the API offline catalog mirror.

PC-C / Workbench Jalali period 1226 / reserve overview-performance.tsx and display-only period helper. Convert existing ISO range to Persian dates, preserving the reporting interval. No API, schema, dependencies or policy changes.

PC-C / Performance filters 1226 / reserve Workbench performance UI, CSS, personal API, controller/service, HR self projection and scoped tests. Add validated Tehran date bounds without widening user scope. No migration or dependency changes.
PC-C / Performance filters 1226 / Complete. 33 targeted API tests and 9 Web tests pass; final Sales UTC-boundary rerun 14/14. Web typecheck and API build pass. Browser verified today and 1405/10/01 through 1405/10/04. No production deployment.

PC-C / Performance schedule and leave readability 1226 / reserve personal performance sections, CSS and Persian ledger period formatter. Preserve existing ledger allocation semantics; show its real year bounds in Persian dates. No migration or database writes.
PC-C / Performance detail readability 1226 / Complete. Ten focused display tests pass. Browser verified expanded shifts and leave metrics at mobile width. Gregorian allocation bounds shown faithfully in Persian dates.

PC-C / Performance inline filter labels 1226 / reserve performance toolbar and optional display prefix in WorkbenchSelect. Move visible field titles into controls while retaining accessible names. No API or data changes.

PC-C / Performance clock durations 1226 / reserve extra-card duration presentation and CSS. Format accumulated minutes as HHH:mm without 24-hour wrapping; preserve unknown values and monetary fields.

PC-C / Package download contrast 1226 / reserve daily-package dialog download link only. Set requested white foreground locally at every viewport. No API or data changes.

PC-C / Work duration foreground 1226 / reserve performance clockDuration CSS only. Apply the existing foreground token to all three work duration values across viewports; preserve attendance styling.

PC-C / Monthly multi-currency totals 1226 / reserve personal monthly comparison amount cells only. Show every currency using the existing amount group; keep chart currency selection scoped to chart. No API changes.

PC-C / Route multi-currency amounts 1226 / reserve route comparison amount cells in Workbench performance. Reuse CurrencyAmounts for current/previous route totals, preserving unavailable state. No API changes.

PC-C / Chart currency verification 1226 / reserve cumulative sales legend/tooltips and focused currency regression. Confirm selected currency controls series and percentage; display symbols in legend and tooltips.

PC-C / Route count clarity 1226 / reserve route contract and passenger count cells and local CSS. Replace ambiguous slash-separated counts with individually labelled Persian month rows. No calculation or API changes.

PC-C / Route comparison redesign 1226 / reserve route presentation and CSS. Replace the wide ambiguous table with per-route cards containing paired labelled month summaries. No data or API changes.

PC-C / Cumulative comparison wording 1226 / reserve chart caption and focused assertions. Explain growth/decline against equal elapsed days and zero denominator explicitly. Calculations unchanged.

PC-C / Independent preview currency series 1226 / reserve performance preview and regression. Replace proportional daily USD sample with an independent deterministic distribution; reconcile monthly and route sample totals. Live API data and chart scaling unchanged.

PC-C / Cumulative title suffix 1226 / reserve chart caption wording only; preserve dynamic elapsed day.

## TICKET-SITES-1227 / PC-A

Reserve integration ticket destinations, bulk review, scoped publication results and focused tests. No schema or permission changes.

## Ticket origin / PC-A 1227

Reserved ticket-catalog new flight schedule defaults and tests. No shared locks.

## PC-A / SALE-TARGETS-1228

Reserve sales ticket pricing workspace and ticket catalog destination creation for branch-scoped duplicate prevention and centralized commission editing. No migration or dependency lock.

## PC-A HOTEL-DRAFTS-1228

Reserve manual hotel rates, scoped draft endpoint and additive hotel draft table, schema and migration 20261228120000. No dependencies.

## PC-A HOTEL-TEMP-CURRENCY-1228

Move the hotel temporary-save control into the currency row without increasing panel dimensions. Owner requested no tests and immediate merge and deployment. No migration or dependency changes.

## PC-A / STAY-LAYOUT-1228

Reserve the stay setup grid in reservations hotel-rates/rates.module.css for responsive date controls in fixed, flexible and additional periods. No migration or dependency lock.

## PC-A PACKAGE-EXCEL-DETAILS-1228

Reserve generator charter workbook export, metadata bridge and price model for travel footer, hotel area/stars and grouped currency amounts. Preserve charter re-import by ignoring explicit footer metadata rows. No migration or dependency lock.

## PC-A / FLIGHT-WEB-1228

Reserve the management flight load web column, read-only ticket management projection, optional TicketOfferV1 webPublished flag and focused tests. No migration or dependency lock.

## LEAVE-RESERVATIONS-1229 / PC-C — ACTIVE

Local extension of routing preview. Reserve HR leave policy, Customer Affairs decisions, additive contracts, Workbench UI, tests, translations and status. No schema or dependency changes.

## MESSAGE-DELETE-1229 / PC-C — LOCAL PREVIEW, schema lock released

Reserve notification service for scoped messaging preview retirement, messaging API, Workbench chat and tests, catalogs, inventory, Prisma migration/schema lock for per-user and shared visibility. Add POST conversations/:id/messages/delete for Web, old clients keep existing filtered reads. No dependency changes.

## WB-CARDS-1229 PC-C LOCAL PREVIEW — Workbench local UI, additive performance styling on shared preview, HR/report ranges, dates and finance request ordering, translations, tests. No migration.

WB-CARDS reserves shared DatePicker optional maximumDate, employee leave mode picker, Workbench request optional createdAt and financeAwaitingPayment (Customer Affairs to Web), optional custom date bounds (Workbench to HR). Older clients retain existing fields.

## WB-REVISION-1229 PC-C LOCAL PREVIEW — Customer Affairs review note, optional revisionNote on WorkbenchRequestItemV1 for sender, Web review UI, translations, tests and inventory. No migration.

## WB-FILTERS-1230 PC-C LOCAL PREVIEW — Workbench status, chronological requests, people, leave layout, attendance summaries, pagination, translations and tests. No migration. Customer Affairs emits optional financePaid for assigned finance reviewer to Workbench, absent on older APIs.

## WB-MONTH-1230 PC-C LOCAL — OverviewPerformance calendar month and period boundary tests. No shared API or schema changes.

## WB-TYPE-1230 PC-C LOCAL — OverviewPerformance leave card numeric typography only.

## PC-A / SALES-BUYER-1229

Reserve Sales contract customer references, Master Sales Directory internal role filter, its repository query and regression tests. No migration or external contract change.

## PC-A HOTEL-PACK-READ-EXPORT-1228

Read-only saved regular/combined package XLSX export uses authorized GET requests and preserves stored purchase amounts. No write permission added. At the owner's latest instruction both Sadaf Alizadeh and Mahsa Alaei have read-only package access on production. Export requires only authorized GET access. Browser regression tests and workbook tests passed.

## PC-A PRESERVE-PACKAGE-RATE-MARKUPS-1229

Owner-authorized urgent recovery of Antalya sales drafts after purchase-rate Excel re-import. Rebase legacy sales differences onto matching latest hotel/room rates, retain explicit fixed-price policy for new edits, preserve old publications, and archive future original source workbooks with branch-scoped read access. Migration owner for reservation_hotel_rate_import_files, no dependency change.

## PC-A HOTEL-DELTA-1229

Package pricing compares matched hotel and broker purchases with the preceding revision of the same pack and stay window. Optional previousPurchase from Reservations to Pricing is omitted for unchanged inputs and legacy sources. Only changed room/board combinations appear above sales cards. No migration or dependency change. API and web focused tests passed. Target develop only.

## PC-A IMPORT-SALE-POLICY-1230

Reserve import replacement, sale policy contracts and pricing producer/consumer to preserve percentage and amount steps and exclude removed/closed hotels. Base origin/develop; no migration/dependency change. Backward compatible optional rebasePolicy; old differences remain supported.

## PC-A DELPHIN-STAY-1229

Exact hotel matrix period matching, exclusion of closed and unpriced rooms from package and banner, focused tests and a read-only draft review flag. No schema or dependency changes.

- PC-A | codex/pc-a-ticket-entry-1229 | ticket-workspace: restore local flights without automatic publication on page entry.

## PC-A EXCEL-BLUE-1229

Reserve reservations hotel rates Excel import layout, uploaded source files and related tests. No migration or dependency lock.
Implemented compact Excel entry and permission-scoped history, focused tests and generated inventories. Ready for develop.

## WB-PERIOD-LABEL-1230 PC-C LOCAL — Remove only the period selection display prefix in workbench-performance.tsx. No reporting behavior changes.

## WB-PICKERS-1230 PC-C LOCAL — Workbench bank heading, full-row message selection, request-only time picker layout and optional RTL calendar prop. Reserve shared TimePicker, form-controls and DatePicker for backward-compatible optional props, plus request consumers, catalogs and focused tests. No migration or dependency change.

## PC-A DAILY-DOWNLOADS-1229

Workbench published package feed and sale-only Excel and branded downloads. No schema changes.

## PC-A HOTEL-ALERTS-1230

Hotel additions/removals in purchase comparison and persistent permission-scoped new-rate alerts. No schema or lock change.
Implemented purchase membership comparison, atomic notifications and persistent toast acknowledgement. No schema or dependency changes.

## PC-A COMPACT-INFANT

Reserve the tour price field grid alignment only. No pricing, API or schema changes.

## ERP-MOBILE-1229 / PC-C — DONE

Phone presentation, navigation, field sizing, touch targets and regression checks are complete. The shared demo includes Workbench PR #2373. PR #2376 supplied the missing English labels and document formatting from #2377. The release is Web only. No migration, dependency or schema changes. Merge and release only after successful checks.

Owner-requested phone layout across all ERP Web areas on `codex/pc-c-erp-mobile-1229` from develop `407a1bb0c`. Reserve the mobile Web styles, scoped UI and layout hooks, module-local phone layouts and tests, embedded editor phone presentation, affected workflow inventory fingerprints if required, and this item's status and verification notes. Coordinate the shared 3111 preview with the Workbench thread. Preserve its edits, existing desktop and print views, approved call controls and all business logic. No data, API, schema, dependencies or permission changes. Owner requests PR to develop, merge after successful checks and a scoped Web release under the existing deployment lock.

## PC-A UNBRANDED-1230

Completed Antalya-only daily download UI, destination flag and unbranded renderer on codex/pc-a-unbranded-1230. No migration or dependency changes. Released.

## PC-A AUTO-KL-SG

Completed combined hotel quote, pricing workspace and draft anchors for flexible KL/SG stays. Optional source field on registered rates.

## PC-A TOUR-NIGHTS-1230

Pricing departure labels replace the short id with stay nights. No schema or dependency changes.

## PC-A VISIBLE-KL-SG

Reserved sales grid filter and pair price regression tests.
Completed sales filtering and selection regression checks. Released.

## PC-A STAY-SALES

Reserved independent stay sales and selected combined quotes. Web, draft storage and tests.
Shared combined-hotel definition adds optional draft sales for pricing web and API. Release after focused coverage. Completed.

## HR-SYNC-NOW-1230 PC-D COMPLETE - reservation released

Owner-directed manual sync action in the employee attendance header. Reserve hr-unified-section.tsx, scoped HR sync helper/tests and own status notes on codex/pc-d-hr-sync-now-1230. Existing HR permissions, endpoint, schedule and data scope. No migration, dependencies or Workbench edits.

## PC-A STAY-MATRIX

Reserved independent destination price table layout and tests.
Completed independent destination price matrix. Released.

## HR-SYNC-TIMEOUT-1230 PC-D VERIFIED - reservation released

Reserve the manual sync helper, HR request options and sync regression test for the production 30s abort, plus bounded web activation and live verification. No other request timeout changes.

## PC-A COPY-STAY-PAIRS

Reserved pricing web selected pair copy across departures and tests.
Scoped shared source interface to pricing API and web. Completed and released.

## PC-A ARRIVAL-HOTEL

Completed shared tour hotel check-in helper, API pricing, floating checkout and web hotel consumers. No wire or schema change.

## PC-A FLEXIBLE-TABLE

Pricing workspace and tour publication model now auto-select matching flexible packs. Completed.
