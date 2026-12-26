# Action notifications in the ERP web app

The Sales customer search is the visual reference. The shared viewport sits below the header beside the navigation and stays mounted when a form closes. It presents up to three recent results, newest first. A repeated key replaces its previous result and restarts the timer.

| Outcome | Presentation | Default time |
| --- | --- | --- |
| Confirmed completion | Green check | 5 seconds |
| Information or queued work | Blue information icon or contextual search icon | 5 seconds |
| Incomplete result or invalid fields | Orange-red warning triangle | 8 seconds |
| Failure or unconfirmed write | Red cross | 8 seconds |

The Workbench request tracking code and the Sales no-match message stay visible for 10 seconds. Mouse hover, keyboard focus and a hidden tab pause both countdown indicators. Users can dismiss a card with its close button. The urgent error text is an alert. Other outcomes use a polite live region. These messages are transient. The bell, incoming chat links and call assignments retain their existing behavior.

## Adding an action

1. For a single confirmed API write, add a scoped method and path in `apps/web/src/components/layout/action-feedback.ts`. Check the endpoint for background use, previews and multi-step submissions first. Include success, failure and silent cases in `action-feedback.spec.ts`. The existing observer reads the status and route only.
2. For a form with several writes, call `showToast` from `@/components/ui/toast` once the user-visible result is known. Exclude its intermediate requests from automatic messages. Use one stable key for an attempt and its retry. Keep field errors in the form. Preserve the original rejection and any recovery path. Use a warning when a record was saved but a file or another step still needs attention.
3. For file actions, use `@/components/ui/file-feedback`. Only announce a download after the browser receives the file. A queued export gets an information message. A workbook import gets one summary with row-level details in the existing table.
4. Keep titles action-specific and descriptions short. Add new strings to the English catalogue. Keep personal details, raw exception text, URLs, credentials and request bodies out of transient notifications.

## Verification

- Search for an unknown customer on the new contract page. The blue search card appears beside the navigation and closes independently.
- Exercise the Workbench request form with simulated responses. A rejected request leaves the form open with the entered values and a warning. A successful response closes it and displays the tracking code above the workspace. Cancelling leaves the workspace quiet.
- Test the keyboard close button, a narrow viewport, both directions, both themes, a partial upload, and a background refresh. Run the Web checks and refresh the assistant source inventories when their tracked source fingerprints change.

## Follow-up audit of 45 operations

The numbers below refer to the first 45 entries in the December 24 audit. Each operation has a result in the common viewport. Local field errors and row details remain available for correction.

| Audit entries | Operations | What to verify |
| --- | --- | --- |
| 1–2 | Customer with contacts, addresses, companions and documents | One final result. An incomplete save identifies the step to review in the existing record. |
| 3–4 | Passenger insurance request and test issuance | Saving a request is distinct from a provider test. No production issuance claim. |
| 5 | Archived contract visibility | The count comes from the response. |
| 6–10 | Organization document and inline upload, purchase invoice, financial proof, incoming letter file | Staged files, completed uploads and pending verification have different wording. |
| 11–12 | Tour image, hotel main image and gallery | Failed scans and partial image batches must not attach an incomplete gallery. The same form also labels visa and destination images. |
| 13 | HR backup | Wait for file handoff. |
| 14–18 | Niyayesh save, Ghestiroo save and workbook, site and Jahan Bastan connection tests, SEO job | A refresh failure after a write needs a warning. A queued job is informational. |
| 19 | Hotel rate and occupancy workbook | One batch result. Check exclusions, past check-ins, invalid prices, unchanged rows, closed periods and partial writes. |
| 20–25 | Contract or draft, payment receipt, package banner, message attachment, organization sales document, passenger file | Verify the correct file action. Aborted or obsolete requests must remain quiet. |
| 26–28 | Reservation spreadsheet, insurance CSV, occupancy template | Announce the file once it reaches the browser. |
| 29–32 | Financial receipt, trial balance, advanced accounting output, journal import template | Preserve existing errors and report the named operation. |
| 33–37 | Employee contract PDF, HR section PDF, pay document, payroll CSV, leave proof | No employee, account or file identifiers in the card. |
| 38–41 | Incoming and outgoing letter files, Niyayesh and Ghestiroo workbooks | Distinguish an output ready for selection from an automatic browser download. |
| 42 | Existing call recording download | Missing audio, denied access, cancellation and successful retrieval. The panel and controls stay unchanged. |
| 43 | Two-factor enrollment confirmation in Documents | No codes, tokens or recovery data. |
| 44–45 | Save and restore HR personal filters, save, restore and remove accounting filters | Local browser wording. A blocked or unreadable store must not be reported as a successful write. |

### Rules for multi-step actions

Apply `formFeedback` from `@/lib/form-feedback` to an individual request when the form owns the outcome. It is an in-memory symbol on the request options. It does not change request headers or data. It leaves concurrent actions and the bell alone. For example, a saved purchase request with failed assignment has one warning. A ticket number saved during PDF generation must not result in an early success. Partial insurance downloads keep the files already collected.

Links with a native `download` attribute use `downloadRequested`. Their information card acknowledges the browser request without claiming successful storage. Selected mobile files ask the user to choose how to save or share them.

### Verification scope

- Run Web ESLint, TypeScript, Vitest, production build and the assistant inventory checks. The integration checks for request deferral cover parallel actions, unchanged API payloads and idempotency, plus stale results and cleanup.
- A local QA run exercised 223 scenarios using application handlers extracted from the TypeScript source and simulated dependencies. The 45 audit entries include 105 primary cases, each entry with success and failure checks. The lab included failure, partial completion, invalid inputs, stale or cancelled work and retry behavior. It also checked the observer against 465 controller route templates and 17 outcomes per template. The 307 route matches are automatic feedback rules. Other operations include form-owned results and deliberately silent calls.
- The production Web build ran on loopback with a synthetic actor, intercepted API requests and no external writes. It covered the shared notification path on 421 URL variants, including module screens, accounting pages, guides and alternative routes. The four response states were checked by sending intercepted requests through the page observer. All 340 access entries mapped to a tested URL. Entries can share a page. Direct UI checks included the contract lookup and 14 Marketing tab selections. Isolated React checks exercised Workbench submission and cancellation, gallery uploads, insurance files, dismissal, pause and retry behavior. An additional 31 browser checks exercised the purchase invoice, financial proof and scan state, tour image, HR backup, hotel rate template, leave evidence, recording availability, two-factor form, and local accounting filters. The QA tools ran outside the repository.
- On 2026-12-26 the final browser pass included 80 HR checks at 37 URLs, 5 customer form outcomes and 28 checks across contracts, Workbench, downloads and navigation. The saved-filter checks included blocked storage, invalid data, missing values and retry. The layout run rendered 2,314 examples in six combinations of screen width, language and theme. All 13,884 measurements passed. These checks cover message layout and interaction separately from the page observer checks above.
- After #2305–#2310, the pre-existing automatic and silent route sets remained identical across 465 templates. Titles changed for 133 operations. Another 1,088 checks covered 64 named commands behind the shared accounting route. The general route stays quiet for unknown commands. An independent browser run also checked all 529 cases at four response codes in the production Web build. All 1,484 expected cards and 632 quiet results matched. No network write reached a service.
- Fourteen browser checks covered hotel package removal and the read-only rule after the check-in date. Twenty-six mobile and desktop spreadsheet checks used synthetic workbooks. Tests covered closed periods, missing matches, partial writes, mixed dates, past dates only, and invalid prices alongside valid prices. Seven new Web tests covered the form at Tehran midnight and both workbook formats. All 187 tests in the hotel rates directory passed. Date range tests checked the shared calendar, clearing an invalid end date, resetting the archive and keeping filter operations quiet. The current workflow fingerprints include the archive and import changes.
- A further 50 browser checks used synthetic records to open ten customer tabs, four document tabs, four tour tabs, two ticket forms, nine integration views, seventeen organization sections and four credit subtabs. Each check verified quiet navigation and then tested a simulated success through the common observer. The card stayed visible and its close button was reachable over the active view.
- An additional 62 UI checks covered all seven current Workbench tabs, three inbox filters, both Dashboard tabs and all 26 Dashboard views, plus six accounting groups, sixteen accounting sections and two tabs. All 125 distinct links in the accounting menu were in the 421-URL run. A second pass over 142 Finance URLs exercised 224 main and notes tabs and five inbox filters across 113 of those URLs. The 353 distinct inner controls include the 14 Marketing tabs and the previous 50 and 62 checks. Two accounting tabs were reached twice.
- On desktop and mobile, eight tests used a synthetic one-passenger transfer draft in the new contract form. Draft and final submission each waited for a response, retained the form after rejection and displayed the same reference as the result screen after a successful retry.
- Some access entries share or no longer expose a screen. Six old Workbench links render the overview. The former five Finance tabs are absent from the current accounting page. The four tour tabs listed under ticket management were checked on the current Sales tour form. This PR does not change routing or permissions.
- After #2310, 40 desktop and mobile checks covered the Workbench request form and its four decisions. The first invalid field triggers one warning. Whitespace does not count towards the three-character minimum at either end of the subject or description. A retry preserves input and reuses the request key. Cancelling and waiting for a response stay quiet. A successful approval identifies the current step. The other decisions report rejection, return for revision or deletion. Each confirmed action emits one card. Fourteen Web tests also cover stale rows and an independent HR inbox action using the same API. Another seven check trimmed text and the minimum length.
- These checks do not certify every role, provider or real record. The external services and production data were untouched. A dashboard test previously marked `it.skip` remains disabled. The Web suite also runs the dedicated Dashboard component tests.

## Follow-up audit of 39 outcomes

The second pass covers 31 gaps from the action inventory and eight cases where the form knows more than the transport. Each result uses the existing ERP viewport. Dismissing a dialog or starting a background refresh does not count as a successful write.

| Audit rows | UI area | Expected feedback |
| --- | --- | --- |
| 1–2 | Daily posting override and retry | Confirm the correction or resubmission. A retry alone makes no claim that a journal was posted. |
| 3–4 | Daily run and finalization | Inspect the returned batch state. A blocked or partially processed run warns. Prepared, deferred, empty and replayed results are informational. Only confirmed posting can be green. |
| 5–6 | Daily policy and rule | Confirm the saved policy or rule and identify rejected inputs. |
| 7–11 | Bank reconciliation | Announce CSV import, matching a line or check and undoing each match. |
| 12–14 | Detail type conversion and general ledger | Distinguish saving and deleting a conversion and changing the journal date. |
| 15–19 | Standard codes and subsidiary ledger | Identify mapping, unmapping, deleting and saving a code, and saving subsidiary mappings. Code controls inside the parent form cannot submit configuration. |
| 20 | Temporary ticket holds | Confirm quantity and local expiry. Warn after a committed hold if the refreshed offer list is unavailable. |
| 21–24 | Calendar and chat | Report invalid or rejected attachments, failed sends or direct conversations, and a failed reload after a confirmed send. Routine successful messages stay quiet. |
| 25–26 | Leave and mission evidence | Confirm file attachment separately from request submission. Surface upload failure. |
| 27–29 | Company and notification header | Confirm manual company selection and clearing read items. Distinguish failed persistence, partial clearing and failed bulk marking. A normal read action stays quiet. |
| 30–31 | Document access and MFA | Explain denied access, required enrollment or failed setup for preview and download without exposing a code, filename or response body. |
| 32–33 | Sales customer and passenger selection | Distinguish no match, failed search and denied record retrieval. Ignore obsolete lookup responses. |
| 34–36 | Agency agreement, calendar request, geography | One final result per attempt. Report what was saved when submission, calendar insertion, status or refresh fails. Keep the tracking code when the request exists. |
| 37–39 | Document list, general ledger list and turnover export | Report prefetch failure before file generation. The existing download handler owns later failures. |

The review also restored the accounting base-information and receipts/payments reports entry points, guarded the marketing segment close button and travel reference cancel button, and connected the five package editor export modes and the three charter workbook controls added in #2316. The ERP host accepts a fixed export kind and boolean result only from the current same-origin editor frame. Publication to daily packages keeps its existing independent result. The standalone generator still provides local status.

### Verification for the 39 outcomes

- Local Web build, lint, typecheck, formatting, assistant inventories and policy checks. All 698 targeted Web tests and 27 workbook API tests passed. The full Web run passed 7,141 tests across 998 files. The existing skipped Dashboard placeholder remains disabled.
- A local production Web build with synthetic service responses exercised every one of the 39 rows through the UI. The 146 focused checks include errors, partial saves, intentional silence, closing forms, fallback reads, retries, keyboard submission and actual generated image blobs. Another 98 mobile checks included all accounting actions. All 39 outcomes were exercised at 1,275 and 360 pixels. Added six checks for the new charter controls, including opening the generated workbook and reading its first sheet. A separate 48 scenarios cover Workbench decisions, request creation and Sales drafts and confirmation.
- The four response probes per URL (201, 422, 500, 202) exercised the shared renderer on 438 URLs. Those URLs include aliases and 17 employee links repeated with a test employee selected. Another 92 tab and filter selections checked the mounted renderer after navigation. Earlier targeted passes exercised menus, accounting routes and inner tabs.
- The inventory covers 465 endpoint patterns and 83 accounting commands. Seventeen response variants yield 9,316 policy assertions. Four browser cases for each pattern or command yield 1,552 expected cards and 640 intentional silences.
- The viewport rendered 2,532 samples in each of six screen size, locale and theme combinations. Checks cover status and alert semantics, bounds, icon, accent, timer, progress line and close control. Re-run representative flows with the target role and authorized data after deployment. No live business records or external providers were used in this verification.
