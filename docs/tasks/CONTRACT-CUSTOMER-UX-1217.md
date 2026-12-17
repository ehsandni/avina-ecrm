# Contract customer search local preview

PC-C. Base develop `e4bb00e64`. Branch `codex/pc-c-contract-customer-ux-1217`.
The owner requests a localhost review before any release.

The buyer labels now identify the full name and phone number. A visible search
action sits beside the name input. Enter also starts the lookup. The action and
inputs keep their layout while the authorized customer results open in an
anchored panel. Existing passenger selection keeps its current API and scope.

An empty successful buyer search closes its result panel and shows a notice below
the header, immediately beside the sidebar. It enters from the right, closes after
ten seconds and has a close button with a circular countdown. Hover or keyboard
focus pauses the timer. Closing, changing the query or unmounting cancels stale
search responses. A failed or denied query retains its error message and never
becomes a customer-not-found notice. Reduced motion is respected.

Call Center remains unchanged. Its nine source labels are synchronized through the
Master Data owner API by `scripts/operations/sales-acquaintance-sources.mjs`.
The command defaults to a plan, is restricted to loopback for this local preview,
and requires an authenticated cookie file kept outside Git. Existing IDs and names
are preserved; inactive matches are reported without reactivation. SMS and Persian
SMS labels are equivalent. The four original contract choices remain available.
The local baseline contains twelve distinct saved reference records.

The full Next application runs at `http://127.0.0.1:3277/sales/contracts/new`, with
its real API at port 4197 and a fresh isolated PostgreSQL database at port 55437.
All 304 existing migrations were applied only to that new preview database. No
migration was added. The existing Rubi database and production were not changed.
Run Node from the physical F-drive path of the attached worktree to avoid a
cross-drive junction issue in Next development paths. Shared installed packages
are reused. Two manifest-pinned API packages are installed in the ignored runtime
directory; repository manifests and lockfiles are unchanged.

The owner additionally requested a local demo with full access. A synthetic `demo`
user has all 369 local permissions through the administrator role. Credentials,
keys and cookies are kept in ignored local runtime files. Browser authentication
and Nora's direct contract guide, official guide link and panel link passed.

Verification on 2026-12-17: scoped lint, Web typecheck, API build, 23 focused Web
tests including English coverage, and two reference synchronization tests passed.
Authenticated browser checks covered all twelve source choices, a stable search
button, desktop notification placement, manual dismissal, automatic dismissal at
approximately 10020 ms, and a 390 px mobile viewport with no page overflow.
The source synchronization command was rerun and kept all existing entries.
Web production build passed on the final source. Keyboard focus kept the notice visible beyond eleven seconds; manual close and the empty-name state were rechecked afterward.

No contract, real customer, payment or production record was created by this
preview. Repository publication and rollout follow the owner's design review.
