# Workbench leave reservations and request tracking

PC-C builds on WORKBENCH-ROUTING-1229. Local preview only pending owner review.

## Contract and compatibility

HR produces optional confirmedAvailable and monthly hourly counters in HrLeaveBank. Workbench keeps the existing available and remaining amounts for booking after holds. Displayed monthly balances add back only that bucket’s holds. The confirmed year balance includes pending carry and current or future buckets, excluding frozen past quotas. No financial or schema changes.

Hourly earned leave uses four appointments per Persian month with at most four hours per appointment. Half days do not consume an hourly appointment. Approved and pending appointments share capacity. Dates in the request determine the period.

Customer Affairs keeps personal removal history. The Workbench client can request the latest 100 personally removed outgoing items with GET workbench/requests?removed=mine. Existing list queries exclude removals. The existing versioned cancellation endpoint allows the sender to withdraw a new internal request before posting or financial handoff. Reversal of posted work remains HR-only. Rejected legacy substitute invitations do not reserve time even if an old ticket was left open.

## Review

Verify a held hour leaves the posted balance intact, reduces bookable hours and slots, then releases on rejection or withdrawal. Check owner-only archive visibility and the cancellation reason. Check mission duration selection by keyboard and touch, and the collapsed leave summary. Production records were not modified.
