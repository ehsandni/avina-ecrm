# Nora travel document report

Part of PC-C work item NORA-REPORT-DEFINITIONS-1201. The Sales producer owns registered-contract visibility and issuer identity. Reservations owns ticket issuance and hotel-stay coverage. The Nora Web consumer reads GET `/reservations/reports/issued-documents?kind=tickets|vouchers`. Existing panel contracts retain their behavior.

Reserved paths are `apps/api/src/sales/issued-document-scope.public.ts`, `apps/api/src/reservations/issued-document-report.controller.ts`, its spec, controller registration in `reservations-runtime.module.ts`, and the Web `owner-travel-document-report.ts` adapter and spec. There are no schema changes or writes.

Historical issuance counts one assigned flight leg on each issued document. A reservation-wide cancellation cannot prove an individual leg was voided. Current hotel vouchers require recorded issuance matching the stay and dates. Unresolved stays and unidentifiable records are distinct categories. A financial release or printed document does not establish handover.
