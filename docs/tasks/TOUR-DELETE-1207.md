# Delete a tour without deleting its history

PC-A, 2026-12-07. The owner requests that a tour definition can be deleted even when dated departures exist. Previously the API rejected all live departures and the dialog told the user to delete them individually.

The existing DELETE operation retains branch authorization and optimistic package version checks. It holds the same package lock used during departure creation. It retires each live departure with its sales version and appends a DELETED lifecycle revision, then archives the referenced definition. Existing retired departures, immutable travel facts, prices, booked allocations and shared ticket offers are preserved. An entirely unreferenced definition retains its previous physical-delete behavior. No schema changes are needed.

Website confirmation now includes the union of sites for the definition and all its departures, including old retired periods with stale publications. The existing site-removal helper accepts either its previous single resource or an explicit resource list. Missing or stale confirmations fail before retirement. Publication changes, lifecycle writes and archival share one transaction and roll back together on error. Deleting a tour does not cancel contracts, release seats, or remove standalone ticket offers.

The dialog describes the complete scope, and the workspace removes the tour's departures from local state after success. The API response shape and routes are unchanged. Additive English copy and generated workflow inventories are updated.

Validation covers unreferenced/floating/historical definitions, multiple live departures, site aggregation/confirmation, branch permissions, stale versions and lifecycle conflicts. A dedicated PostgreSQL CI regression verifies persisted history, retained allocations, hidden management/pricing lists and rollback after an audit write failure. No operational records are deleted or published during this work; no server deployment is included. Final results and merge are recorded in the PR.
