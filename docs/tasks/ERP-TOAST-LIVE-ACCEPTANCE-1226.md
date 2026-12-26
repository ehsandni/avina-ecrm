# Avina live toast acceptance follow-up

PC-C is completing the 26 previously blocked or form-only rows from the 39-outcome audit on Avina. This document distinguishes actual server outcomes from local regression checks. The demo account display name is اورجینال, as confirmed by the user.

## Reproduced defects

Saving coding-standard metadata advances the persisted entity version. The parent accounting workspace invalidates the accounting query root, while the child entity, code, mapping and report readers previously used unrelated roots. A subsequent code save used the old entity version and the server correctly returned a conflict. All standard readers now share the accounting root, so a save refreshes their versions.

The subsidiary mapper previously requested the current-company books and then excluded the current book. The company guard correctly returned only that book, leaving no destinations. An additive GET books/:bookId/subsidiary-mapping-targets endpoint now supplies active subsidiary accounts and detail references for other selectable ledger companies and authorized branches. It requires finance account management and validates the source against the current company. Ordinary book snapshots retain their existing company boundary. The save command applies the same destination-book allowlist. API and Web consumers must be released together.

## Synthetic fixtures and confirmed outcomes

A clearly named non-default fiscal period for 1399 isolates accounting samples. Its default period and the dual-control approval policy are unchanged. Public domain services create the synthetic records using the existing authenticated demo session and its existing grants. No new permission, migration or dependency is part of these fixes.

The live detail-type converter save succeeded. The live leave-evidence upload succeeded with a synthetic PNG. The missing end date, rather than a permission defect, had disabled that upload. The mission-evidence upload also succeeded in an ended synthetic mission's financial editor. No leave or mission expense was submitted.

The remaining outcomes are still being exercised. These statements do not certify all 39 rows.

## Regression checks

The Web cache regression uses actual query registrations and workspace invalidation, with a newer server entity version. The destination component regression renders an existing target and refreshes it through the directory without reading foreign snapshots. API tests cover management permission, the source-company boundary, branch and selectable-company constraints, an empty directory, and rejecting a submitted unselectable target before writes.

No source or generated credential belongs in this document. Operational fixture identifiers and deployment receipts stay in the restricted server directory.


## Deployment and live evidence checkpoint

PR #2319 passed all eight exact-head CI checks and merged to develop at 532c908367ef3c9db43b4b2efeb580fec96a829f. The scoped overlay was activated on Avina at 2026-12-26 19:24:54 UTC. Candidate login/static assets and the native authorized destination reader passed. Runtime comparison preserved 3,482 unrelated API files. Public/private mounts, environment and service commands are unchanged; no migration ran. The first activation reverted automatically because raw mount-array representation differed; the successful guard compares the same mount identities and permissions independent of order.

Post-deployment demo tests saved standard metadata and then a child code without reloading; the earlier version conflict did not recur. Selecting and saving the synthetic subsidiary destination also succeeded with one toast.

The cumulative live ledger contains 29 successful operation paths and one server-rejection path (MFA setup with an intentionally incorrect current password). Nine successful paths remain uncompleted: 4, 8, 9, 12, 14, 17, 29, 30 and 39. This is not a full 39-case certification. Rows 1-3 now passed using one isolated synthetic check effect: retry changed ERROR to READY, a manual run created a balanced PREPARED proposal, and a description override saved correctly. The real posting policy stays disabled with empty kinds; its existing automatic field is unchanged. The supplementary rule matches only subtype QA2315. Dual-control approval remains required.

Check match and unmatch both passed with persisted row state and one appropriate toast each. Bank proof used an actual Windows Defender scan; server bytes, size and digest matched the real scan receipt before the normal Documents claim/finish lifecycle recorded it. Global scanning configuration is unchanged.

Pending independent-account selection blocks the five ledger paths. Permanent deletion of the two synthetic records and all read demo notifications awaits action-time confirmation. Document access requires the user's MFA step. No IAM access was created and no authentication credential changed. The synthetic flight is paused; the synthetic employee is inactive and no longer linked to demo. The synthetic agency case has no active revision, and its pending review also enforces an independent reviewer. Company selection and default fiscal context were restored.

Operational fixture IDs, scanner receipt and deployment evidence remain restricted on the host. The separately generated 39-row live report contains the per-row observations without credentials.
