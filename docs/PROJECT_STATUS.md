## Safe server and notification performance improvements (PC-A, 2026-12-20)

Production read-only plans revealed a repeated full telephony retention scan of 11,953 rows and an audit feed scan/sort. Added indexes with bounded lock and statement timeouts to preserve retention and improve those lookups. Global HR and Master Data notifications pause periodic reads when a tab is hidden and refresh on visibility/focus. Event-driven refreshes are preserved.

## Finance inbox cleanup (PC-A, 2026-12-20)

Removed the redundant finance control summary and selected help copy. Retained the inbox refresh with the existing filters, settlement creation and error retry, and other financial actions. No schema or dependency changes.
