# Floating tour publication kind repair

The operator's attempted NSS floating-tour publication fails when creating its
publication row. Live diagnostics identify Prisma P2039 at the create call;
read-only schema inspection confirms `website_publications_kind_check` still
allows only `ticket` and `tour`. The previously applied floating-period migration
added period identity but never widened this check.

The new migration atomically replaces that check with the three application
kinds, including `floating-tour`, with a five-second lock timeout. Existing rows,
IDs, enabled/stopped states, presentations, versions and period uniqueness remain
unchanged. No application permission or pricing validation is bypassed.

The PostgreSQL regression checks the installed migrated constraint, reproduces
the old rejection, preserves legacy rows through the repair and replay, permits
two independent floating periods, verifies publication editing, and retains
invalid-kind rejection and duplicate-period rejection. CI runs it against the
disposable migrated PostgreSQL database.

Production rollout must take a fresh backup, verify current container/schema
identity, apply only this migration, and record its exact checksum through Prisma.
Do not run unrelated pending migrations or replace the active application images.
Verify a synthetic publication create in a rolled-back transaction; the test must
not publish or alter any actual tour.
