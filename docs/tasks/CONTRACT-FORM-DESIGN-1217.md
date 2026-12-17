# CONTRACT-FORM-DESIGN-1217

PC-C. Branch `codex/pc-c-contract-form-design-1217`. Base `origin/develop` 2612cdc1e, merged into the preceding customer/service/direction preview with both sets of concurrent documentation retained. Authenticated localhost review only.

## Reference review and design decisions

- [Expedia](https://www.expedia.com/) separates accommodation, flights and packages and uses named trip inputs.
- [Booking.com](https://www.booking.com/) gives destination, dates and traveler occupancy explicit labels.
- [Trip.com booking process](https://us.trip.com/ask/questions/trip.com-flight-booking-process.html) describes search, passenger details, optional services and review before payment.

These are public travel booking references, not an asserted universal ERP layout. The adaptation preserves Rubi's three approved stages and adds a read-only trip summary beside the working form. The installed frontend-design and ui-ux-pro-max guidance informed explicit progress, keyboard focus, touch targets, progressive disclosure and restrained visual hierarchy.

Design tokens stay with ERP's blue (#1557b8), ink (#12213d), page (#f3f7fd), white surface, muted (#edf3fb) and border (#d9e4f2). Existing Vazirmatn typography and semantic theme variables remain. Layout is right-aligned for Persian, with one active workspace and a quiet summary rail. The rail becomes a collapsed disclosure at narrower widths, avoiding duplicate full content above mobile fields. No decorative hero or additional business stage is introduced.

## Result

The page has a compact heading, explicit three-stage progress, separated buyer, route, services and passenger areas, consistent pricing/review surfaces and a sticky continuation bar. Completed stages can be revisited; future stages remain disabled and continue through the existing validation. The summary reflects route, buyer, traveler count and selected services. Currency rows display existing form amounts separately without inventing totals or conversions. Empty prices show that completion belongs to the pricing step. No service selection means no stale travel date is shown.

Visa uses Lucide BookUser, a passport-cover-style document with a person, replacing the generic open book. The persistent service selector, mutually exclusive tour choice and independent outbound/return controls are retained. Earlier customer search, ten-second no-match notice, source choices and access controls are retained. No API, permission, financial calculation, dependency, schema or migration changes.

## Verification

59 focused tests across seven files pass, including the three-stage parent form, new summary data correctness, tour/service selector, people selection, tour rooms and English coverage. Scoped ESLint passes. Web typecheck passes. Production Web build passes with a separate ignored output directory, keeping the preview running. The generated next-env import paths were restored to the normal development output after the build.

Authenticated browser checks cover desktop 1610x901 and mobile 390x844, summary open/close, live Visa summary, the new Visa icon, Tour disabling all ten independent choices and explicit return to independent services. Flight direction controls stay available. Page scroll width equals client width at both sizes (1595 desktop, 375 mobile). The temporary viewport override was reset. Pricing/review rendering and validation are covered by the focused tests; no real contract was submitted.

## Review and handoff

Preview: http://127.0.0.1:3277/sales/contracts/new using the existing authenticated local demo. Isolated API 4197 and preview database 55437 are retained. Local-only fixture scripts, environment credentials, build output and screenshots are not committed. The UI is awaiting owner review; no PR, production deployment or real contract submission is part of this unit.
