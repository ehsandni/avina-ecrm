# Manual tour pricing follows charter Excel

PC-A, 2026-12-07. The owner explicitly identifies charter Excel as the reference; its importer and calculation rules are unchanged.

Manual HOTEL_ONLY publications now use adult airfare when the child field is absent or blank. Explicit zero remains a zero child fare. The editor explains this distinction. A no-bed child tariff originally entered in IRR already includes airfare, matching the workbook rule; foreign-currency no-bed tariffs receive child airfare. The publication freezes the explicit tariff's bed/fare classification in optional room-price JSON, retaining it through rial conversion. Existing HOTEL_ONLY snapshots without this hint use the matching source tariff. Historical snapshots already containing airfare remain untouched.

Manual website passenger rates now include no-bed children and infants and use the same final-total representation as charter Excel. Adult, double, extra-bed and child calculations retain per-traveler quantities; infant fare never falls back to adult airfare. Commission does not alter the customer sale price. No missing tariff is invented solely from the presence of airfare. Both paths retain the canonical whole-room quote for booking and contract validation.

Regression coverage compares the real manual catalog projection against `floatingPrices`, `charterExcelSales` and `charterPassengerRates`, using synthetic equivalent input. Scenarios cover EUR/IRR/USD/TRY, single/double/extra, both child bed types, missing/blank/zero child airfare, business uplift, fixed/percent commission, explicit mixed infant price, unavailable groups and frozen policy after currency conversion/source-label changes. Site Commerce publication/catalog tests run both saved-price sources through the actual publication services with isolated repository fixtures. These tests do not publish or book an operational website product.

No schema, migration, dependency or operational data changes. Additive optional hints are consumed by package-pricing only; website clients receive the existing passenger-rate and room-quote contracts. Final local and CI results are recorded in the PR. Deployment is separate.
