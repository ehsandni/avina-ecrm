# Package per-person hotel prices and child share

PC-A, 2026-12-09. Owner requests develop merge after validation.

The composition editor previously showed complete double-room totals, although
nightly imported double rates are per person. It also exposed a separate expandable
child formula in every row.

The editor now shows/accepts one passenger’s hotel price for the selected stay.
A modern double amount is divided by two; the extra-bed passenger and a child
in an existing two-adult composition use the supplement above the same room’s
double. Standalone child and legacy per-person rates remain unchanged. Night
multiplication stays in the existing quote calculation and is never repeated here.
Complex group rows that cannot identify a single passenger rate keep an explicit
composition-total label rather than guessing an average child fare.

Selecting child with bed in the composition toolbar exposes one percentage.
Thirty percent uses 30 percent of one adult double fare at the same hotel,
room type, board and currency. Apply updates all selected cells in one change;
repeated application recalculates from the adult base. A missing or ambiguous
base prevents the entire operation. Raw invalid input still blocks draft saving.

The existing persisted room-total override contract is unchanged. Per-person
edits are converted back together, including dependent room compositions when
the adult double changes. Hotel purchase records, footer airfare and commissions
are not rewritten. Existing publication consumers continue receiving room totals.

Validation: 19 focused Web tests including currency isolation, a five-night quote,
30-percent child pricing, repeated apply, room-total round trip, dependent totals,
legacy behavior and translation completeness. Scoped ESLint, Web typecheck and
both source inventory checks and the Web production build passed. Full GitHub CI
must pass before merge. No database migration or dependency changes.
