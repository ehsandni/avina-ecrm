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
