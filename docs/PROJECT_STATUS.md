## Shared departure periods for combined itineraries (PC-A, 2027-01-01)

Independent two-city rates now use configured nights or compatible active purchase windows for either city, starting on arrival. The pricing service intersects room tariffs across departures and translates pair and sale keys to each departure. Registered multi-city packages keep their own itinerary. API only. No migration.

## Develop CI calendar rollover (PC-A, 2027-01-01)

The pending sales event assertions use the same end date as the test ledger period. The broker and exchange tests include live purchase timestamps in the test period. The reservation test checks that one payable exists after replay. Signatory polling tests now control the clock and check an expired clean document. Web and standalone English catalogues include the new Kuala Lumpur poster labels. No production financial or eligibility rules, schema or dependencies changed.

## Daily Kuala Lumpur hotel ratings (PC-A, 2027-01-01)

Fill missing Kuala Lumpur poster stars from published hotel profiles by ID, without overriding a supplied rating. Version the cached Kuala banner files so previously rendered blanks are regenerated. After adding public assets to a running Next.js mount, restart web and its network-dependent SEO assistant to register new files. No migration.

## Kuala Lumpur combined daily unbranded export (PC-A, 2027-01-01)

The daily unbranded option now covers Kuala Lumpur with Singapore, Penang or Langkawi. Each row keeps the selected hotel pair, both star ratings and the combined rates. The renderer uses destination artwork and a shared Antalya-style layout. Deploy the API and public generator files together. No migration.

## Kuala Lumpur daily unbranded export (PC-A, 2027-01-01)

Standalone Kuala Lumpur uses the daily unbranded download option with the Antalya poster layout, a generated skyline background, star and room columns, infant fare and commission. One PNG accommodates up to 80 rows by extending the table. Combined destinations remain excluded. The existing antalyaBanner field controls this option for compatibility. Deploy API and generator assets together. No migration.

## Workbench daily download recovery (PC-A, 2027-01-01)

The generator now accepts versioned daily cache frames and returns each file through the same-origin parent message channel. Publish both public/package-generator/app.js and index.html together. No migration or application restart needed for the mounted assets. Chrome generated five files with test data, including Kuala Lumpur Jahan and Niyayesh banners, Excel, a combined banner and unbranded Antalya.

## Multi-period departures and banners (PC-A, 2027-01-01)

The pricing workspace lists each departure in the selected group. Save and publish one date or the full set. After an individual edit, save the full set again before publishing a new shared rate. Matching published selling terms share a banner within the original group. The workbench and pricing previews filter dates by publication. Manual separation unlinks checked departures even at equal rates. The existing deletion flow removes just one departure from new sales and keeps history.

No migration. Daily output cache namespace and frame revision moved to v2. Targeted tests passed (203 API and 241 web). Verify with future inventory in a test branch before creating any real multi-period offer.

## Daily sales history and downloads (PC-A, 2027-01-01)

Today includes valid upcoming departures published earlier. Earlier Tehran dates list that day's publications within one calendar month. Existing branch, tour revision and active package filters still apply. Floating catalogs expose their current revision only.

Generated workbench files are stored per account, publication and format in DOCUMENTS_STORAGE_ROOT/daily-sales-outputs. Mount writable persistent storage on each API instance (shared for multiple replicas). Cleanup runs at startup and hourly, based on departure or file creation for undated outputs. Pricing, source publications and contracts are retained. Bump the daily-v1 cache namespace and daily-cache-v1 frame revision when changing output rendering. No database migration. Tested 18 API and 27 generator cases.

## Combined stay prices (PC-A, 2026-12-30)

The pricing preview keeps the shared categories in one scrollable row with currency symbols. Per-room fields override the mobile table minimum width. Rechecking stored and copied selections excludes missing categories and stale overrides while retaining explicit free rates. Web pricing and translation tests passed (235). No migration or API change.

## WORKBENCH-REQUEST-RELEASE-1230 / PC-C — approved release

The owner approved PR2386 to develop and publication after every CI check passes. Latest develop, including the producer combined-hotel fix in PR2387, is integrated. Six missing modern English labels exposed by the full suite are added without changing pricing or Finance behavior. The 16 focused integration tests and both regenerated assistant inventories pass. The original request-action and date-filter local validation remains recorded below. API/Web must be published together; local synthetic data is excluded. No migration or dependency changes. Deployment uses the existing serialized resource guard, source reconciliation, encrypted rollback checkpoint, candidate checks and service health verification. The final revision and production acceptance are recorded with PR2386 and the private server release receipt.

## WORKBENCH-REQUEST-DATES-1230 — local review

PC-C added shared from/to calendars to the request toolbar on localhost3121. Registration dates are converted to inclusive Tehran-day UTC boundaries and applied by the Customer Affairs repository before native request limits, including finance-priority queries. Search, status, ownership mode and archive behavior are retained. The selected status remains active even when the new date range has no matching records. Unknown legacy registration dates are excluded only while date filtering is active. Producer and Web consumer ship together; old calls and response shapes remain compatible. Local verification and final check results are recorded in [task notes](tasks/WORKBENCH-REQUEST-DATES-1230.md). 31 focused tests, API/Web lint and type checks, the API build and isolated Web production build passed. Desktop, 390px and keyboard browser checks passed without errors. No migration or dependency changes; no push or production changes.

## WORKBENCH-REQUEST-ACTIONS-1230 — local review

PC-C updated the accepted localhost3121 preview on codex/pc-c-workbench-request-actions-1230. Delete is rendered only for APPROVED, REJECTED and CANCELLED requests. Eligible pending requests show a labeled amber CircleX cancellation action in the former delete position, using the existing confirmation flow. Owner cancellation now also supports IN_PROGRESS while preserving permission, version, applied-HR and finance safeguards. 67 focused tests, API/Web lint and type checking passed. Browser checks cover 16 distinct cards in seven states, actual NEW and IN_PROGRESS cancellation, desktop placement, 390px reflow and 8.79:1 text contrast. The isolated production build passed; verification is recorded in the [task notes](tasks/WORKBENCH-REQUEST-ACTIONS-1230.md). No migration, dependency or shared API shape change. No push or deployment; awaiting local design review.

## WORKBENCH-DEMO-1230 — local review preview

PC-C prepared an isolated owner-requested preview from develop `308d3f4b1ceb6395eee4b3ffc9cd2ba9f601e991` at http://localhost:3121/workbench. The application components are unchanged. Synthetic local data covers all seven Workbench tabs, seven request statuses, incoming/outgoing requests and revision notes, calendar states, private/group messaging, account profile, HR/Sales performance and current published-package response/export contracts. API4213, PostgreSQL58435 and Redis58436 are loopback-only. Existing previews and production are unchanged. See [preview notes](tasks/WORKBENCH-DEMO-1230.md).

## ERP-HANDSET-CALENDAR-1230 / PC-C

The shared Web date picker now builds day cells only when the day grid is visible and month labels only while selecting a month. Closed Persian and Gregorian controls keep their formatted values without doing hidden grid work. The existing fiscal form test moved from 3.68–4.63 seconds to 17–39 ms in three local runs with the original timeout. The 59 focused Web tests passed. Browser checks covered Persian and Gregorian year, month and day selection at 320, 393, 430 and 1440 pixels. Restored eleven English hotel pricing strings required by the merged base through #2391. No API, accounting, date rules, dependencies or migrations changed.

The viewport correction was merged to develop in #2383. The push, PR and independent verification of the same Git tree passed, including the rerun of the Web test job.

The #2392 quality gate also exposed two unused destructuring bindings from the merged pricing change. Reused the same PC-C patches as #2386 to omit draft rates from a copy, preserving both inputs and results. The 36 API pricing tests, 12 Web hotel tests and both inventory checks passed. The mobile release is Web only.

The integration with #2393 adds only its missing pricing workspace fingerprint, the inventory entry for hotelPairSources, the matching English labels and document formatting. The mobile release does not replace the independently released pricing files.

## ACCOUNTING-FIXTURE-ISOLATION / PC-D

The toast acceptance runner submitted explicit Accounting commands. A period in the live ledger cannot isolate test data. Configurations (including detail types) apply to the book across years. Use the disposable PostgreSQL accounting test suites for synthetic writes. Live checks for this task are read-only.

Accounting rejects reserved QA, fixture and E2E command keys and numeric QA detail type codes. Only allocating an unknown year code with save-period needs createFiscalYear=true, with a matching Web confirmation reset on code change. Existing IDs and existing codes still work directly. Ship API, contracts and Web together.

Historical detection checks the original numbered QA command and first-version result in the same book. The ordinary calendar excludes those matching non-default allocations only while they have no non-draft journals. Keep admin history and source rows. Do not select test types for new detail accounts or assign a test period as default. Normal permissions still allow ordinary unmarked operations. No migration, deletion, posting or deployment.

Verified 38 API tests including isolated PostgreSQL coverage for explicit creation, legacy command provenance, draft and pending-approval visibility, blocked defaults and detail assignment. 51 Web tests passed for ledger, detail and fiscal workflows.

## QA-FINANCE-1230 / PC-D

Sales and Finance distinguish cancelled contracts from confirmed receipts. The inbox carries the payment reference and resolves active customer details by ID in the selected book for journal readers. Direct receipt approvals recheck contract status under lock. The legacy automatic dispatcher skips receipts of cancelled contracts while preserving the original receipt, journal links and manual Finance review. Existing confirmed money is never automatically voided. Existing daily-posting reservations remain under their own workflow.

Verified 115 API tests including cancellation, review and void on disposable PostgreSQL and 28 Web checks. Reproduce in the isolated finance-contract-workflow PostgreSQL suite. A non-default fiscal period does not isolate book-wide configurations or receipts created in the current year. No new production fixture, data cleanup, migration or deployment. Ship contracts, API and Web together.

## ERP mobile layouts / PC-C 1229 — Ready for review

Handset layouts cover screens below 48rem and short touch landscape displays below 64rem. Shared inputs, date and time pickers, dialogs, actions and navigation now adapt to available space. HR and customer lists expose labeled records. Search remains visible while supplementary filters can collapse. Accounting, dashboard and document navigation start compact. Table scrolling, existing record actions, print views and desktop layouts are preserved.

Verification used local sample data, including a simulated fiscal year for otherwise gated accounting screens. A browser pass covered 365 routes at 320, 390, 430 and 844 pixels, including empty states and redirects. A pricing row overflow was fixed and checked again. Mobile interaction checks passed at three portrait widths. Desktop geometry matched the reference in 279 comparisons across 93 routes. The Web build, lint, targeted tests and assistant inventories passed. The integration retains the translations supplied by #2376. No API, migration or dependency changes.

## Phone viewport correction / PC-C 1230

On a 393px phone emulating a 980px layout, login fields previously appeared about 18px high and the workbench used multiple columns. The shared client now adjusts the layout and responsive styles on small touch displays before hydration, including styles loaded on navigation. Fixed overlays, pointer positions and tab scrolling use the same coordinate system. Pinch zoom stays available. A tall touch display that reports both screen and viewport as 980px at unit scale uses a 390px fallback.

Regression checks cover ordinary displays, virtual widths, rotation, pinch zoom and CSS units. Local verification uses sample records and a browser with separate screen and layout widths. Check control sizes and touch placement as well as horizontal overflow. No API or schema changes.

The compact currency and date controls use the phone minimum in the same CSS layer as their desktop utilities. The check on a 393px screen measured 48px controls and 16px text. All 30 touch interaction checks at 320px, 393px and 430px passed. Desktop measurements matched in 279 checks across 93 routes after waiting for data and reproducing the same accounting tabs. PR #2383 restores six missing English entries after #2381 and #2382. The integration keeps the complete upstream test helper from #2387. Production rollout is limited to the handset UI files.

## DETAIL-CODE-TAB-1229 / PC-D

The Accounting detail editor now includes personnel title codes in the first available staff code. A single forward Tab accepts the displayed suggestion in an empty editable code field and advances focus. Manual input and saved codes are preserved. Verified 17 API and 32 Web tests, type checks, both builds and a Chrome exercise against isolated PostgreSQL with synthetic data. Deploy API and Web together. No migration or production data changes.

## Hotel search / PC-A 1229

Compact search above package composition prices. Bulk edits target visible rows only. No schema or API changes.

## Agency activation / PC-A 1229 — Ready for review

Invitation lookup exposes only the assigned username. Agency link setup accepts 5–200 characters and requires a one-use SMS code (3 minutes, five attempts, 60s resend). Successful activation opens the site session atomically and goes straight to the panel. Internal ERP password policy unchanged. Apply 20261229140000_agency_activation_otp before deploying API and agency storefront together. Configure ERP API SMSIR_API_KEY, SMSIR_LOGIN_TEMPLATE_ID (Niayesh login), SMSIR_CODE_PARAMETER_NAME (default Code). No credentials in source. All sites sharing this storefront use that template. Verify delivery on a controlled number after deployment.

Local validation: API build, isolated PostgreSQL migrations and 4 agency tests, mocked SMS.ir test, 6 storefront tests and mocked mobile Chrome flow. No live SMS or rollout.

## LEAVE-RESERVATIONS-1229 / PC-C — Local preview

Workbench separates approved balances from reservations, exposes the sender’s removed requests and provides cancellation on eligible cards. [Scope and validation](tasks/LEAVE-RESERVATIONS-1229.md). Preview approval pending.

## WORKBENCH-ROUTING-1229 / PC-C

Workbench now uses role labels for automatic recipients. Active direct reports to the senior director route to HR without a substitute. Advance description is optional in both UI and API. [Implementation and validation](tasks/WORKBENCH-ROUTING-1229.md). No Finance, schema or permission change.
## BANK-AUTOMATIC-DETAIL-1229 / PC-D

Saving a company bank account in Treasury or Master Data now attaches it to the selected company's active book and creates or updates the linked bank detail in the same transaction. The accounting editor reuses the saved detail. The scope of numbering remains per book. Shared beneficiaries are excluded. Existing accounts require a validated save with a bank branch and account type. Conflicting historical links and duplicate identifiers block attachment.

No schema change, bulk backfill, production data changes or vouchers. Deploy API and Web together with the rebuilt contracts. Verified 38 API tests including isolated PostgreSQL concurrency and rollback cases, and 43 Web tests.

## Agency sales / PC-A 1229

Agency tour checkout now shows original components when an approved website sell rate is unavailable and declines the quote. With valid rates it shows the conversion, rechecks before purchase and freezes the original prices, SELL rates and rial amount in the checkout. Wallet and verified bank settlement use the same snapshot. No exchange rate records were created or changed.

The Organizations workspace now owns agency grade settings, company grants, staff requests, sign activation and manual wallet credit. Four shared grades, zero default supplements, fixed IRR by priced passenger, only once when an eligible base exists. Company balances remain separate. Only the authenticated brand adapter initiates site orders. See services/agency-storefront for the three deployment targets. No automatic sign creation or change to existing sales. Deploy additive 20261229074500_agency_sales before the API and worker, then the ERP web and site adapters. Never enable a payment gateway without an ERP settlement binding and verified provider configuration.

## Shared sales coupons / PC-A 1228

Owner requested ERP sales codes and three site checkout adapters. PC-A reserves Sales, site commerce, additive coupon migration and generated inventories. Existing authenticated site orders remain compatible. Site backends supply code and authenticated customer identity, ERP validates gross and quota and records a discount in the native transaction. No direct Finance writes.

## PC-A TICKET-XLSX-1228

Compact eight-column filtered flight pricing export in Sales. UI, workbook and tests only. No schema changes.

## BANK-CODES-BY-BOOK-1228 / PC-D

Each ledger starts its own bank account series at `5000001`. Creating a linked account or assigning an unlinked account reserves the first available code in that ledger. New bank details inherit the account code. Personnel and customer numbering remains shared.

Release the API and Web together with migration `20261228201500_bank_codes_by_book`. Pause bank edits during migration. The old numbers remain in `legacyAccountingCode`, linked accounts keep their codes and unassigned accounts wait for an explicit ledger selection. Existing details and journals keep their identities. Review any conflicting historical events before assigning an account. No production assignments or journal writes were performed.

## FLIGHT-SUMMARY-1228 / PC-A

Removed the totals strip below outbound and return flight tables. Individual capacity cells and contract reports retained.

## HR-WORKBENCH-POLICY-1228 / PC-C

The [Workbench and HR change](tasks/HR-WORKBENCH-POLICY-1228.md) covers staged leave decisions, shared Jalali leave minutes, hourly and daily missions, immutable punch corrections, the HR exception panel, attendance and payroll reconciliation effective 1405/10/01. New requests use current HR membership. A withdrawal releases reservations, and HR cancellation returns the original allocations. Approved historical worksheets keep their saved values. Open worksheets calculate employee-linked differences.

Isolated PostgreSQL exercises actual API decisions, duplicate submissions, scope, employee changes, payroll and schedule regressions. Local browser checks use synthetic data. Deployment should include the API, Web and shared contracts together. Verify the manager directory, holiday calendar and initial balances, then replay existing days in HR. No schema, dependency, Finance or salary-advance change. No live data or deployment.

## PC-A HOTEL-CURRENCY-RIGHT-1228

Align the per-hotel currency selector immediately to the right of temporary save in the RTL rate panel. No schema changes.

## HOTEL-EURO-1228 / PC-A

Multiply USD hotel totals by EUR per dollar after stay calculation. Keep source tariffs intact.

## FINANCE-INBOX-JOURNALS-1227 / PC-D

Distinct keys keep the contract balance and profit panels separate on refresh. Finance now shows the period and the purpose of each transaction, with a link to daily posting for the current book. The shared editor labels both sides, limits details to the selected account and clears old selections on account change. No production writes or rule changes. Verified 34 Web and 38 API tests (isolated PostgreSQL), Web lint, typecheck, build, formatting and workflow/atlas checks. The production dialog was inspected before the fix. The updated preview was checked through rendered HTML because the browser disconnected.

## PC-A / Preserve ticket publication scroll

Keep the grid mounted during publication refresh and center linked offers only on navigation. Web only.

## PC-A / Flight publication and fare visibility

Ticket publication rereads the commission trigger result, preserves version checks and shows per-route adult prices. Scope includes website ticket filters, scoped action feedback, translations and tests. No migration.
## Paired flight publication (PC-A, 2026-12-27)

Site ticket publication checks the initial version under the delivery lock and uses the publication produced by fare triggers. Site-specific disabled and stopped returns are excluded from default rate creation. Checked cards with missing paired rates expose a refresh action. No database or API schema changes.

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

## Hotel rate names and double occupancy (PC-A, 2026-12-27)

Saved manual per-person doubles display the effective two-person purchase factor. Rate details, rate search and tour pricing use current English or local hotel names by ID. Combined package previews refresh stay labels when current rates are available. No database or price changes.

## Avina live notification follow-up (PC-C, 2026-12-26)

Live testing with the user-confirmed demo account reproduced stale coding-standard entity versions after a metadata save and an empty subsidiary destination list caused by using the ordinary current-company book query. The [follow-up](tasks/ERP-TOAST-LIVE-ACCEPTANCE-1226.md) records the fixes, the additive Finance directory contract, its matching write allowlist, and the synthetic data approach. Ordinary company scoping and dual-control approval remain intact. Converter save, leave evidence and mission evidence uploads now have confirmed live outcomes. The remaining live acceptance work is in progress and all 39 outcomes are not yet certified.

## Flight sale price removal and publication (PC-A, 2026-12-26)

Clearing a saved one-way or paired base fare appends a cleared revision. The additive 20261226210000_ticket_sale_clear migration must precede the API rollout. Existing revisions remain available for history. Explicit website publication initializes missing destination commissions at zero under the publication lock. Existing percentages, including hidden fares, are preserved. No catalog read writes commission data. Operators can refresh an enabled ticket. Bulk publication revisits enabled tickets with missing site rates and respects sales stops. API and Web targeted tests passed (637 passed, 36 skipped).

## ERP action notifications across nine navigation groups (PC-C, 2026-12-26)

The [39 follow-up outcomes](tasks/ERP-ACTION-TOASTS-1224.md#follow-up-audit-of-39-outcomes) now use the shared toast viewport. The Web changes cover accounting, holds, Workbench, HR, Sales, B2B, header actions, documents and master data. A second review isolated child editor controls from their parent forms and connected file export results from the embedded package generator.

Local checks on develop base `70f857b6e` passed 698 targeted Web tests, 27 API workbook tests and 7,141 tests across the full Web suite. One pre-existing Dashboard test remains skipped. Verified the production build, types, lint, assistant inventories, 438 URLs, all 39 interaction paths at desktop and mobile widths, the three new charter workbook controls and six visual configurations with local synthetic data. No schema, dependency, access policy, credential or migration changes. Integration and deployment remain separate approval steps.

## Follow-up on ERP action notifications (PC-C, 2026-12-24)

PR #2299 now covers the [45 audited operations](tasks/ERP-ACTION-TOASTS-1224.md#follow-up-audit-of-45-operations). Web commits `d2b233aca`, `3b6b3516e`, `2da47bb48` and `b95c1e482` add one final result for multi-step forms, show partial saves separately, and distinguish downloads from file preparation, queued work and browser requests. The call recording control, notification inbox and server permissions remain unchanged.

The branch was rechecked on 2026-12-26 against develop at `f8f6e4097`. Route titles now identify operations such as cancelling a receipt, deleting a hotel package and confirming a journal. Importing closed hotel periods produces one result, including a partial-save warning after a successful archive. The hotel archive uses the shared calendar. After #2309, `625b48b06` preserves past-date locks, warns about skipped check-ins and explains a blocked workbook with both valid and invalid prices. After #2310, `5f3802fd3` reports confirmed Workbench decisions once and `6168138f9` catches incomplete request text before sending. Commit `5990fbea0` handles blocked reads and distinguishes missing, invalid and restored filters in HR and accounting. Web lint, type checking, production build, formatting and the assistant inventories passed. Vitest reported 7,096 passed in 994 files, with one pre-existing disabled Dashboard test. The run enabled the optional PDF checks and used a synthetic spreadsheet. A local production build showed all four outcomes through the observer at 421 URLs with simulated responses. Additional handler and browser tests used synthetic data. This PR adds no migration or dependency and made no live transactions. Awaiting review for develop.

## ERP action notifications (PC-C, 2026-12-24)

Web commits `e5eda72f1`, `12ae1d5c0`, `29291270e` and `c2fef4311` on `codex/pc-c-erp-action-toasts-1224` extend the Sales lookup design to transient action results across the authenticated app. A successful Workbench request keeps its tracking code visible after the dialog closes. Forms retain field errors and distinguish partial saves, queued exports and spreadsheet results. Background reads, previews and notification polling stay quiet.

Web ESLint, TypeScript, production build with 72 static pages and Vitest passed (6,975 passed, 9 skipped). Verified Sales lookup and Workbench cancellation in the local ERP. Used simulated responses for Workbench submission, mobile layouts, keyboard and theme checks. Refreshed the workflow source fingerprints and the missing existing leave-usage producer entry. Both inventory checks pass. No database or dependency change. [Guide for other teams](docs/tasks/ERP-ACTION-TOASTS-1224.md).

## Check-in archive (PC-A)

The hotel rate browser archives stays after their Tehran check-in day. Past rates remain readable, with edits and removal blocked on the Web and API. Spreadsheet preview excludes started stays. No database changes. Web and reservation API tests cover midnight and ongoing stays.

## Rate workflow inventory (PC-A)

Refreshed the two Web source fingerprints for rate archive and spreadsheet preview.

## Hotel rate matrix replacement (PC-A)

Each valid SPO column replaces the matching fixed stay in the selected branch and city. A fully closed column archives the matching package. Missing dates and flexible or tour-specific packages stay untouched. Invalid matrix rows block submission. Existing data changes only on import. The row-based import remains incremental.

## Child rebate localization (PC-A)

The API and Web share the same English validation message for invalid child refunds.

## Child seat rebates (PC-A)

Flight purchase revisions accept an optional fixed childRebate per seat in the invoice currency, including grouped departures. Apply 20261224170000_ticket_child_rebate before deploying the API. Existing revisions default to zero. Sales profit deducts the refund for children assigned to each flight, or the legacy flight party count. Gross supplier invoices, payments, infant treatment and unsold capacity cost are unchanged. No automatic credit posting.

## Sales insurance guide cleanup (PC-A, 2026-12-20)

Removed the insurance requirements disclosure from the Sales passenger documents dialog; downloads and the Reservations insurance guidance remain available.

## Insurance provider cancellation / PC-A

Cancellation requests use the official Travis sandbox PUT Policies/Cancel endpoint and verify exact policy number and Cancel status. Local cancellation and actor revision follow confirmation. User-entered reason and confirmation removed. No migration.

## PURCHASE-DEFAULT-PERIOD-1220 / PC-D

Website sales, gateway receipts and supplier purchase or payment events captured outside a selected fiscal session now use the owning company's active, open default year when the Tehran source date is within its boundaries. A missing owner or invalid default retains the source with a diagnostic and prevents automatic posting into an arbitrary open year. Explicit fiscal selections remain validated. Replay, daily approval and journal creation preserve a bound period. No migration, backfill, bank mapping or posting rule change.

## B2B-SEARCH-SCOPE-1220 / PC-D

Keep shared agency code search available in the full B2B list. The consumer reference picker retains its original field allowlist.

## B2B-FINANCE-I18N-1220 / PC-D

Add English translations for the 17 new B2B detail sync, bank linking and manual journal labels and errors surfaced by the full application inventory.

## B2B-FINANCE-ATLAS-1220 / PC-D

Refresh the generated source inventory for the shared agency identity columns and relation added in #2284. No additional migration.

## Package tour child without bed / PC-A

No-bed rates use ages 2 to under 6 for manual, combined and charter packages. Floating checkout validates exact birthdays. Removed redundant per-hotel dates and stay explanation while preserving selected stay data. No migration.

## Sales passenger document delivery / PC-A

Grouped contracted services by passenger, with shared voucher and terms. Ticket batches use one sales-scoped PDF. Insurance batches save separate ready policies. Authorization and sandbox warnings retained. No migration.

## Safe server and notification performance improvements (PC-A, 2026-12-20)

Production read-only plans revealed a repeated full telephony retention scan of 11,953 rows and an audit feed scan/sort. Added indexes with bounded lock and statement timeouts to preserve retention and improve those lookups. Global HR and Master Data notifications pause periodic reads when a tab is hidden and refresh on visibility/focus. Event-driven refreshes are preserved.

## Finance inbox cleanup (PC-A, 2026-12-20)

Removed the redundant finance control summary and selected help copy. Retained the inbox refresh with the existing filters, settlement creation and error retry, and other financial actions. No schema or dependency changes.

## Saved hotel rate directory (PC-A, 2026-12-20)

Saved package hotel cards use a compact two-column layout when space permits, with tighter headers and manual price rows. Full occupancy editors use the available width. Mobile stacks the cards and retains access to all price columns. Verified in the browser with eight synthetic hotels and 390px mobile width; 171 focused tests and local Web build passed.

## User management design 1 (PC-A, 2026-12-20)

The compact directory and tabbed editor separate profile details, branch access, manual permissions and account security. The selected user and existing save flows persist across tabs; mobile stacks the directory and editor. Verified the actual component with synthetic records at 390px, including tab visibility and preserved branch selection.

## Shared accounting identities and financial posting (PC-D, 2026-12-20)

B2B agencies use the first available global corporate detail number. A new nullable search key mirrors that issued number. The legacy seven-digit identifier and the internal organization key stay intact. Agency, staff and customer details have book-local IDs and a shared code in the three operational books. Bank accounts keep their original branch and require explicit assignment by a finance manager. Mixed or unresolved history blocks assignment.

Only an operator-approved reconciliation may link existing agencies. Run it in a transaction after a verified backup, with both exclusions, count, code order, three-book parity and unchanged journals checked before commit. No automatic financial rules or historical vouchers are created. Synthetic PostgreSQL checks cover 191 agencies, repeat provisioning, unpaid purchase recognition, partial settlement and posted-only turnover.

## PC-C WORKBENCH-INBOX-1220 — local preview
Workbench requests, feedback, leave and attendance layout. HR summaries use scoped records, hide employee names on sensitive notices and preserve specific titles. Unknown events keep their original title. No migration. 117 web and 2 HR tests passed.

## Workbench account preview (PC-C, 2026-12-20)

Account identity, branch list, profile settings and sign-in activity are grouped by task. The inbox shows one create action per panel. Local demo snapshots stay outside Git and are read only in development. No migrations.

## Workbench calendar (PC-C, 2026-12-20)
RTL Saturday-first overview and month/week, selected-day panel, agenda, status search and event form. Local preview only. 128 web tests passed, TypeScript and scoped lint clean. No database or API changes.

PC-C Workbench tracking preview 1220: structured leave fields, current recipient in status, timeline based on recorded approvals only. No workflow changes.

PC-C Inline account 1220: profile links redirect to Workbench Account. Personal editing, MFA status and company remain available. No changes to session recording.

PC-C Leave details: grouped dates, full-width reason and role-based pending labels. Local only.

PC-C Account actions aligned to RTL start.

PC-C Request detail shows available HR directory job titles alongside participant names; local demo HR reviewer title supplied by the user.

PC-C Shared participant display across workbench cards, detail and overview.

## Workbench leave approval deadline (PC-C, 2026-12-20)
Final approval before Tehran midnight starting the first leave date, with 23:59 shown in UI. Pending requests expire automatically and all review mutations reject expired requests. Periodic sweep persists expiration and corrects legacy deadlines. Actual PostgreSQL test suite passed. No database migration.

PC-C Workbench leave detail and card show request validity deadline computed from leave start, with Tehran time label in details.

## Standalone hotel sales (PC-A, 2026-12-20)

Added hotel sales as a fourth pricing workspace with independent hotel purchase-period selection, tariff-level sale prices, percentage increase and versioned publication. Published tariffs feed standalone contract sale defaults. Added standalone hotel publication table; purchase rates stay intact. Legacy rows without explicit occupancy tariffs require a registered room tariff before publication.

## Future package-closing departures (PC-A, 2026-12-20)

Package closing requests only tours whose outbound departure is strictly in the future, applying the query before pagination and price group aggregation. The existing general pricing and historical consumers retain their original scope.

WORKBENCH-REQUEST-CARD-1220 (PC-C): request cards display summary and leave dates, deadline, status, and HR-linked participant job titles. Optional response fields preserve compatibility. Local review; targeted API 18 and web 120 tests passed. No migrations.

WB-1220-POLICY supersedes the earlier approval deadline. Open requests stay open until a decision. Previously expired records remain terminal. Daily leave closes for filing at the start of the first day, hourly leave at the start of the second day after leave (Tehran). Active and approved requests count against Persian-month quotas. Advances, corrections and missions go to the HR manager, with approved advances forwarded to the unique linked finance recipient. No migration. Verified on disposable PostgreSQL and HTTP.

## HR-DIRECT-VPN-1222 — production attendance connection

Both attendance sources now use the server's existing company VPN directly: primary `.13:2222`, secondary `.15:2222`. Read-only source identity comparison and full/recent native synchronization succeeded with no new or changed punches. The old workstation proxy sockets/services and their recovery timer are stopped/disabled. Destination-specific persistent routes recover on the existing VPN; source identities, permissions, personnel allowlist, date policy and current API/Worker images are preserved. Encrypted DB/config checkpoints were validated and copied off-server. See [acceptance and rollback](tasks/HR-DIRECT-VPN-1222.md).

## SERVER-DEVELOP-1222 — production update

Production API/Web/Worker now run develop `64d9a757de763f2d124efd3023f1941cfbc5ed62`. Preserved 41 live overlays and current private configuration, fixed 34 missing English labels in #2297, and applied the additive standalone hotel-sale publication migration. Builds/types, 149 API and 133 Web checks, plus final-artifact empty-PostgreSQL migrations, 9 PostgreSQL/HTTP, 2 contract and 3 catalogue checks pass. Runtime health, retained assets, Worker/SEO namespaces, AMI and recording are verified. The direct attendance VPN configuration is preserved. No backup was taken for this update, as explicitly requested. [Release evidence](tasks/SERVER-DEVELOP-1222.md).

## Workbench personal performance (PC-C, 2026-12-24)

Reorganized the employee dashboard into attendance, leave, pay, sales by selected range and a distinct Persian-month comparison. The profile notice appears only after HR confirms a missing employee. The authenticated self endpoint and payroll permissions are unchanged. The UI accepts the optional PC-C HR fields for today's shift and monthly leave. An older API displays unavailable values until its HR update is present. No migration. Local verification covers desktop and narrow screens on an unlinked account, plus a linked profile in rendering tests.
## HR-ATTENDANCE-SCHEDULE-1224 — schedule policy

Owner-requested Tehran attendance reads are active: five-minute slots at 08:00-10:00 and 16:00-18:00, half-hour slots at 10:00-16:00, an additional daily 23:50 read, and existing hourly slots otherwise. Forty-two checks pass against both deployed and repository service variants; scoped lint/typecheck/build pass. Activated at 2026-12-24 10:52 UTC as a bounded overlay of the completed fbfe2f8bd release; public health, Worker authentication/namespace and direct VPN settings pass. No migration or backup was created by this schedule task. [Task and acceptance](tasks/HR-ATTENDANCE-SCHEDULE-1224.md).

## Workbench request decisions / PC-C 2026-12-26

The Other request form accepts a required subject and uses it as the recipient card title. Deletion requires a confirmation with initial focus on Cancel. Assigned recipients receive explicit approve, reject and revision actions with version checks and duplicate submission protection. Manual internal requests now use the same assigned-recipient decision path with audit and sender notifications. Leave, mission and advance stages retain their existing routing. Local preview supports the same card and dialog states. Local verification passed 59 API and 13 Web tests, including non-owner/self decisions and stale versions, plus TypeScript, lint and an API build. Browser checks cover custom subject, deletion cancellation and confirmation, approval/rejection and mobile/desktop dialogs.
The isolated Web production build for /workbench also passes. The live local API was rebuilt and its health endpoint verified.

## Workbench request action placement / PC-C 2026-12-26

Moved approval and rejection to the lower-left of the request detail header. Card footer actions now follow the requested physical left-to-right order: Details, Approve, Reject, Delete. Retained revision as a secondary detail action. Browser geometry confirms same-row card order and header placement. Five focused tests and scoped ESLint pass.
Workbench detail decisions now share one horizontal desktop row with the status badge, with full Approve request and Reject request labels. Browser geometry confirms identical vertical centers and left-side action placement. Scoped lint passes.

## PC-C Workbench routing 1226 — review only
Use the unique authorized employee branch for options, attachments and submission. Explicit direct managers can belong to another unit. Their approval precedes HR, except for the HR manager whose own executive is final. Advance handoff supports the designated internal Finance login with an active matching unit when there is no HR file. Manual subjects are not routing instructions. API accepts an optional explicit other discriminator, and options return an additive requestBranchId. Update API before Web. No migration, grant changes or production writes.
Read-only HR/IAM projection replay found a route for 16/16 linked active accounts. Two inactive logins and one unlinked file were excluded. 85 API/HTTP/Postgres and 118 Web tests passed. Attendance decisions do not edit clock data. Finance handoff does not issue payment.

## PC-C Workbench quota and attendance 1226
HR reads nine-column leave policies, enforces quota at filing and approval, and aligns remaining counts with the personal dashboard. Set the active earned policy to 2 days, 16 hours, 240 minutes per filing after deployment. No retroactive ledger edits. Assigned reviewers with manual attendance rights can approve an unambiguous same-day correction atomically with the attendance recalculation. Ambiguous, stale and cross-day changes require HR review. No IAM changes or migration. 70 targeted unit tests and 21 checks with disposable PostgreSQL passed. Real-account acceptance pending.
Workbench-only users now receive their own monthly leave counts within the linked employee and branch scope. HR roles and payroll visibility are unchanged. Verified with the HR self projection tests.

## PC-C Workbench Jalali period 1226
Attendance range labels now use explicit Persian calendar dates and Tehran time. The existing reporting interval and numeric totals are unchanged. Display tests cover the observed range and Nowruz. No API or migration change.

## PC-C Performance filters 1226
Personal performance now accepts validated custom and Tehran/Persian calendar presets with scoped HR, Sales and activity reads. Current-day attendance and current-month quota remain explicitly current. Currency values render side by side with symbols and plus separators, without conversion. Removed the identity/refresh subtitle. Local sample data remains limited to the month preview; other ranges read the real local API. No migration or permission changes.

## PC-C Performance detail readability 1226
Shift details use labelled rows and isolated LTR time ranges. Annual leave metrics use separate definition-list cells with a restrained remaining-balance emphasis. Gregorian HR allocation year boundaries are rendered as the exact Persian date interval, without grouped year numerals. No ledger semantics or data changed.

Performance filter controls now show their labels inline: range prefix and from/to placeholders. Accessible names remain explicit; query behavior is unchanged.

Work duration metrics now display accumulated hours and minutes as HH:mm with attendance-style typography. Unknown duration remains unavailable and financial amounts are unchanged.

Package preview download uses a locally enforced white foreground, including its inherited icon color, at all responsive widths. No global theme tokens changed.

Work duration figures use the standard foreground color instead of the primary accent, preserving theme contrast across viewports.

Monthly performance comparison shows all recorded currencies together with symbols and plus separators. Currency selection continues to control the chart alone. No currency conversion or backend change.

Route-level monthly sales amounts now share the symbol and plus-separated currency rendering used by monthly and total sales. Source amounts remain separate without conversion.

Cumulative sales chart currency binding verified with independent IRR/USD series and growth rates. Legend and point tooltips display the selected symbol. Monthly and route totals continue to show all currencies.

Route comparison counts now show separate labelled rows for the actual current and previous Persian month in both contract and passenger columns.

Route comparison now uses a card for each route with current and previous month panels, aligned contract/passenger counts and their own currency totals. At 600px and below, the month panels stack without horizontal scrolling. All calculations unchanged.

Cumulative chart caption now states the month-start through elapsed-day period. Percentage uses explicit more/less wording for the same period last month, with unchanged and zero-base explanations.

The local performance preview previously used a constant currency ratio each day, so independently normalized currency charts had identical geometry. Preview USD daily mix is now independent; period and route totals derive consistently from sample amounts. Production data is unchanged.

Cumulative caption includes the requested month-day suffix while retaining its dynamic Persian elapsed-day value.

## Ticket publication / PC-A 1227

The ticket view uses the three commerce sites. Bulk publication accepts a manually scoped list or complete route filters, reviews matched round-trip legs and isolates site-level access failures while respecting session expiry, version checks and stopped sales.

## New flight schedule defaults (PC-A 1227)

New schedules resolve IKA through active airport, city and country data and prefer the authorized central office. Manual origin selection and existing schedules are preserved.

## Shared sale destinations / PC-A 1228

Ticket pricing and Excel group equivalent active destination names across branches. The central editor resolves the authorized branch target for each priced offer, including return pairs. Branch-scoped creation serializes duplicate checks. No schema change. Existing commission history stays attached to its original target IDs.

## PC-A HOTEL-DRAFTS-1228

Manual hotel editors can save single-hotel drafts by user, branch, city, dates, nights and calculation mode. Hotel drafts use a separate table with optimistic versions. Final pack submission uses the regular pack flow. Migration 20261228120000_hotel_rate_drafts applied. Web/API activated on Avina. Recovery and versioned updates verified with a rolled-back database transaction. 189 web and 13 API tests passed.

## PC-A HOTEL-TEMP-CURRENCY-1228

Move the hotel temporary-save control into the currency row without increasing panel dimensions. Owner requested no tests and immediate merge and deployment. No migration or dependency changes.

## Hotel stay field layout (PC-A 1228)

The stay editor uses its available width for one, two or four columns. Additional flexible periods give both date pickers equal space. Checked 64 RTL grid cases in headless Chrome using the CSS module and representative controls, including the 691px inner width from the report. 188 hotel rate tests passed. No migration.

## PC-A PACKAGE-EXCEL-DETAILS-1228

Reserve generator charter workbook export, metadata bridge and price model for travel footer, hotel area/stars and grouped currency amounts. Preserve charter re-import by ignoring explicit footer metadata rows. No migration or dependency lock.

Validation for PACKAGE-EXCEL-DETAILS-1228 passed 74 web generator/model tests and 28 workbook import tests. Generator JavaScript syntax and affected web ESLint passed. Flight instants are displayed in Asia/Tehran, matching the existing banner schedule.

## Flight load web indicator / PC-A 1228

Ticket management projects webPublished from enabled website ticket publications matched by branch and dated offer ID in one lookup per page. Sales pauses are independent from publication. Flight load shows a check on published outbound and return rows. 27 web tests and 14 API tests passed. No migration.

## PC-C / MESSAGE-DELETE-1229 — local preview

Workbench message actions support single or batch removal (up to 100). A member can hide incoming and outgoing messages for themselves. Only authors can withdraw their own messages for everyone or for their direct recipient. Visibility is enforced during reads, search, unread counts, quotes, reactions, forwarding and chat attachment access. Additive migration 20261229120000_messaging_visibility is required before API rollout. This is logical removal, not a storage purge. Forwarded copies, downloaded files and older notifications without message IDs remain independent. Awaiting local preview approval.

## WB-CARDS-1229 / PC-C — localhost review

Integrated the shared range panel after preserving its local baseline. Open date filters resolve to Tehran today or the authenticated employee's scoped start date. Current-year leave bank remains independent of report dates. Employee leave mode is hourly/daily. The UI distinguishes lateness within total shortfall. No pay formula changes. Request results prioritize the finance recipient's oldest forwarded advances before the 100-item limit. A PAID outcome on WORKBENCH_ADVANCE_FINANCE or a WORKBENCH_ADVANCE_PAID timeline event removes priority. ERP Finance must emit confirmation via the owning service on actual payment. No new payment or payroll write. No migration.

## WB-REVISION-1229 — local preview

Reviewer actions share a single toolbar. Optional revision notes (500 characters) use existing review timeline entries. Only the sender receives the new revisionNote projection for the current needs-revision state. Existing policy history and rejection requirements remain in place. No schema changes. The example is stored only in the isolated local preview database.

## WB-FILTERS-1230 PC-C — Local preview
Request filters follow visible workflow stages and exclude the obsolete expiry option. Registration timestamps cover tickets, HR substitutes and shared tasks. Finance sees its unpaid advances oldest first. Leave and performance panels separate lateness from other missing time without changing payroll. Verified 23 local filter selections, 178 web tests, 125 API tests, 9 PostgreSQL tests. No migration. Awaiting preview approval.

## WB-MONTH-1230 PC-C — Local preview
Overview attendance uses the same Tehran Persian month-to-date range as Performance. Verified the first day rollover, the 8 Dey example and all four displayed totals on local sample data. 49 targeted tests and lint passed. No migration.

## WB-TYPE-1230 PC-C — Local preview
Overview leave durations and shift hours use the monthly performance number style. Browser verified all four rows at widths 390 and 1610. Display only.
## Sales contract buyer directory / PC-A 1229

The organization picker now limits active results and counts to AGENCY and CORPORATE_CUSTOMER before pagination. Detail and buyer resolution reuse the eligibility check. Multi-role buyers with an eligible role remain visible. Branch rights and purchase lookup are preserved. No migration. 51 API and 5 web tests passed. API compilation passed after regenerating the local contracts and database client.

## PC-A HOTEL-PACK-READ-EXPORT-1228

Read-only saved regular/combined package XLSX export uses authorized GET requests and preserves stored purchase amounts. No write permission added. At the owner's latest instruction both Sadaf Alizadeh and Mahsa Alaei have read-only package access on production. Export requires only authorized GET access. Browser regression tests and workbook tests passed.

## PC-A PRESERVE-PACKAGE-RATE-MARKUPS-1229

Owner-authorized urgent recovery of Antalya sales drafts after purchase-rate Excel re-import. Rebase legacy sales differences onto matching latest hotel/room rates, retain explicit fixed-price policy for new edits, preserve old publications, and archive future original source workbooks with branch-scoped read access. Migration owner for reservation_hotel_rate_import_files, no dependency change.

Recovery completed on production with seven new drafts and 558 matched overrides, verified against 579 immutable published amounts and purchase references. Twenty-one Concorde rows have no new purchase match. Old publications remain unchanged. Exact original workbook bytes were not retained by previous uploads. Future originals support branch-scoped read/download. Both additive source-file migrations are applied. Validated 21 API, 45 UI/model and five exact-price tests.

## PC-A HOTEL-DELTA-1229

Package pricing compares matched hotel and broker purchases with the preceding revision of the same pack and stay window. Optional previousPurchase from Reservations to Pricing is omitted for unchanged inputs and legacy sources. Only changed room/board combinations appear above sales cards. No migration or dependency change. API and web focused tests passed. Target develop only.

## PC-A IMPORT-SALE-POLICY-1230
Matrix imports replace the explicit period's hotel/room list; CLOSE, CLOSED and Persian closure markers are unavailable, including an explicitly emptied date column. The contract catalog excludes missing/currently unavailable purchase rows and keeps historical publications intact. Room overrides now retain validated ordered percentage/amount rules in per-person terms; reimports replay rules once on new purchase costs, including child/extra supplements with their corresponding double. SET/manual fixed pricing resets relative policy. Legacy untyped differences retain compatibility. No migration or dependency changes.

## PC-A DELPHIN-STAY-1229

Match the exact imported hotel column across a single departure. Do not borrow another stay for missing or closed cells. Recheck adult availability and show the actual hotel duration for early returns. Remove stale selections on read and require review before republishing affected drafts. Historical records are unchanged. Covered by matrix, pricing grid, draft, publication and UI tests.

- PC-A | codex/pc-a-ticket-entry-1229 | ticket-workspace: restore local flights without automatic publication on page entry.

## PC-A EXCEL-BLUE-1229

Hotel rate Excel layout 3 puts branch and destination above template, local filename and preview. Read-only import history shows five original workbook downloads per page for the selected branch and city, refreshed after save. Existing latest and download endpoints preserved. 26 web tests and 4 API tests passed. No migration. Target develop only.

## WB-PERIOD-LABEL-1230 PC-C — Local preview
Removed the display prefix from the performance period picker. Browser confirms the selected value is only the period name.

## WB-PICKERS-1230 PC-C — Local preview

Moved the leave bank month heading to the single performance disclosure and used colon separators in the two balance badges. Full message rows are selectable with native keyboard-capable buttons during selection. Requests opt into a compact two-part time input and RTL calendar grids/navigation while shared defaults are retained. The local browser checks cover invalid times, Persian/Arabic digits, Escape cancellation and a 390px viewport. Time and calendar axe scans are clean. See [verification](tasks/WORKBENCH-PICKERS-1230.md).
## PC-A Daily package downloads 1229

Workbench lists published prices across authorized branches, with Tehran publication date, search and direct Excel, Niyayesh and Jahan downloads. The browser receives sale data only. No migration.

## PC-A HOTEL-ALERTS-1230

Purchase comparison includes added and removed hotels from the preceding same-period revision. Rate-pack saves create branch-scoped Notifications in the same transaction, using IAM route access to package management. Unread rate notifications use persistent ERP toast cards with user dismissal acknowledgement, retained alongside transient action results. No migration. 61 focused API/web tests passed.

## PC-A COMPACT-INFANT

Align pricing cards to the start of each row so fixed commission settings do not stretch infant price controls. Design alternatives are pending selection.

## PC-A UNBRANDED-1230

Daily published Antalya packages offer a fourth download, an agency-neutral PNG with carrier identity, local artwork, live sale rows and no commission. More than 30 rows download as a ZIP. Existing branded exports remain available. No database changes. Checked browser downloads at 390 and 1450 px and the API destination guard.

## PC-A AUTO-KL-SG

Single overnight KL to Singapore departures with 4+3 flexible person-stay rates support selecting room pairs when no registered combination matches. Recompute from both source rows, with existing draft and publication keys. Same currency only. Nine focused tests passed. No migration.

## PC-A TOUR-NIGHTS-1230

Pricing departure captions show stay nights in place of the short id, retaining flight numbers and capacity. Uses the existing validated hotelNights date calculation. Eight focused tests and scoped lint passed. No migration.

## PC-A VISIBLE-KL-SG

Keep complete independent room options through the combined sales filter before selection. 14 focused web tests passed. No migration.

## PC-A STAY-SALES
Independent destination editors support filtered bulk and individual sales. Selected pairs sum sales and retain original purchases. Optional staySales is draft-only and stripped at publication. 15 web and 9 API tests passed. No migration.

## HR-SYNC-NOW-1230 PC-D
Managers can refresh attendance for all authorized personnel from the work header independent of date, company and employee filters. Uses the existing manual sync window (today and preceding 30 days, subject to the configured lower bound). The separate range action retains explicit dates. Both actions share pending state and report concurrent operations or partial failures. No changes to the scheduler, API, database or permissions. Verified 11 tests, scoped ESLint, web typecheck with local mappings to current contracts and installed Tesseract 7 types, and a Next webpack compile of /hr with Windows path normalization. Production release separate.

## PC-A STAY-MATRIX
One hotel/room per row and five fare columns per destination. Purchase, sale, missing and zero rates remain distinct. 16 focused tests and Chrome layout check with 47 rooms. No schema changes.

## PC-A COPY-STAY-PAIRS
Selected hotel pairs can be copied from same-branch draft and latest publication sources. The read-only endpoint returns room IDs and fare kinds, never prices. Current departure rates are used. 18 web and 10 API tests passed. No migration.

## HR-SYNC-TIMEOUT-1230 PC-D
Published the HR header and timeout fix on the existing production web base without a backup or migration. The initial browser test stopped at 30 seconds (499) despite eventual success on both sources. Only manual device sync now waits 125 seconds for the HR proxy's 120-second window. Verified 18 focused tests, scoped lint, full Web build including TypeScript, health and unchanged API/worker/database containers. The actual employee work header blocked concurrent synchronization during the 16:45 Tehran poll (409). A subsequent manual click disabled both controls, completed with HTTP 201 and a visible success message, and reported success at 16:46:38 and 16:46:49 on December 30. No new or corrected punches. Stored active counts remained 1044 and 290 with distinct source IDs. Web image rubi-production:hr-sync-6dab5dd0f-dd11493dc3-web.

## PC-A ARRIVAL-HOTEL

Tour hotel pricing, publication and stay selection use the outbound arrival calendar day. Flight departure dates are unchanged. Covered overnight and same-day arrivals including both January Kuala Lumpur departures. No migration.

## PC-A FLEXIBLE-TABLE

Flexible hotel rates and combined packs open in the regular pricing workspace. Explicit batch links and saved selections retain priority. No migration.
