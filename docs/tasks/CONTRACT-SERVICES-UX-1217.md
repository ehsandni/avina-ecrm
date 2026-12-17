# CONTRACT-SERVICES-UX-1217

PC-C. Branch codex/pc-c-contract-services-ux-1217. Base develop 58dbec3f9 with the preceding customer-search preview retained. Local owner review only.

## Reference review and adaptation

- [Expedia](https://www.expedia.com/) exposes Stays, Flights, Cars, Packages and Things to do as distinct travel choices above the search form. Package selection is a separate concept from an individual service.
- [Booking.com](https://www.booking.com/) gives the search inputs, dates and occupancy explicit names and separates accommodation categories. Its consumer search is not an ERP contract multi-select.
- [Trip.com](https://www.trip.com/) separates hotel, flight and destination activity categories in its public travel catalogue.
- [Expedia Group](https://expediagroup.com/en-us/about-us) reports more than 3.5 million stay options and 200,000 activities. Booking's home page reports over two million properties. These are large international references; no traffic ranking is claimed.

The ERP adaptation is a design decision. Keep tour as an explicit package choice, group independent travel/stay choices separately from extras, show a named selection state, and keep the controls available for editing. No universal service ordering is assumed. The product's flight and hotel workflow leads the independent group. Both desktop and mobile use visible text, icons, checkbox semantics and keyboard focus.

## Resulting behavior

Regular service controls are 52 CSS pixels high. Tour has a compact title and package description. Desktop places five services per group; intermediate widths use three columns and mobile uses two. Both groups remain visible. Selecting Tour immediately clears independent choices and disables every other service, including optional city tour and guide. Selecting a departure keeps Tour checked even though the saved bundle's serviceKinds contain only derived services. Included services remain checked and disabled.

Tour can always be deselected from the same selector. Returning to independent services clears bundle provenance, published quotes, linked offers and dependent service prices. Buyer identity, passenger identities and the route remain available. A new independent service requires its own valid price. The older Remove Tour action uses the same reset. Flight directions and existing flight-versus-ground-transport restrictions remain intact.

## Verification

58 related tests pass, covering the pure transitions, all eleven controls before and after a selected departure, full parent form, tour picker and room-selection compatibility. Scoped lint, Web typecheck and production Web build pass.

Authenticated browser acceptance with the local demo covered desktop and 390-pixel mobile, standalone flight/hotel selection followed by Tour, all ten disabled independent controls, selection of an actual synthetic departure from the local API, persistence of all controls after that selection, deselection of Tour, fresh independent services, and removal of Visa after changing its applicant count. Mobile had no page-width overflow. No contract was submitted.

The broad English coverage check has 31 missing labels in pre-existing Finance and package-generator sources. Those source trees match develop byte-for-byte, and this work adds English entries without deleting existing entries. This limitation is recorded separately from the successful targeted checks.

## Local runtime

Use http://127.0.0.1:3277/sales/contracts/new with the existing local demo. The isolated API is at 4197 and the preview database is at 55437. One existing develop company-routing migration was applied only to that preview database. This task adds no migration, dependencies, API contract or production change. A synthetic tour and its two flights support the browser acceptance. Fixture scripts, authentication and local database backups remain ignored. Existing customer-search preview changes are retained.
