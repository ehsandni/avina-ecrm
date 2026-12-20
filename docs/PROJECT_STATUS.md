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
