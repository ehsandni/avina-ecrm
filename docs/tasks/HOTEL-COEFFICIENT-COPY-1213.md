# HOTEL-COEFFICIENT-COPY-1213

PC-A, branch `codex/pc-a-hotel-coefficient-copy-1213`, base `916aa04ff`.

The manual hotel coefficient table now has **کپی** next to **افزودن ردیف**. Copy explicitly saves that branch/hotel/room combination template. A later package loads it before editing; its values remain editable. Existing saved tariffs take precedence. Copied zero coefficients remain zero, while blank optional rows remain blank. No nightly base, date, currency, sale adjustment or package price is copied.

Reservations owns the additive authenticated `GET/POST /reservations/hotel-rates/coefficient-defaults` API and `ReservationHotelCoefficientDefault` table. Read/write permissions and branch scope are enforced; Master Data validates active hotel/room membership through its public directory. Foreign keys and optimistic versions prevent orphan records and unnoticed concurrent overwrites. Loading and save failures have retry feedback. Defaults are persisted on the server, not browser storage.

Validation: focused service, permission, scope, validation, editor-copy/reload, retry and pack interactions. Full build/typecheck/tests and PostgreSQL migration/seed gates must pass on the final PR before develop merge. Additive migration `20261213070000_hotel_coefficient_defaults` creates an initially empty table and does not change existing rates. Deploy API/schema before the new Web editor. The owner requests develop merge; production deployment is outside this task.