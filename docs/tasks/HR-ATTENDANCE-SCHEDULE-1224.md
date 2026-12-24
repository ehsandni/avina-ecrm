# Attendance polling slots — 2026-12-24

PC-D. The owner requests these Avina reads from both configured Jahan Gostar
attendance sources, using `Asia/Tehran` wall-clock slots:

| Window | Interval |
| --- | --- |
| 08:00–10:00 | 5 minutes |
| 10:00–16:00 | 30 minutes |
| 16:00–18:00 | 5 minutes |
| 23:50 | One additional daily read |
| Other hours | Existing hourly policy |

Slots align to the clock: 08:00, 08:05, …, 09:55, 10:00, 10:30, …, 15:30,
16:00, 16:05, …, 17:55, 18:00; plus the daily 23:50 read. After each pull completes or fails, choose the
next strictly future slot. There are no overlapping pulls or catch-up bursts.
Provider and processing latency can extend the actual time between successful
reads. Manual synchronization and the existing startup policy are unchanged.

The deployed helper previously used 30-second peak slots and hourly reads
otherwise, while develop still contained the older all-day 15-second helper.
This task makes the requested policy explicit in Git and in the active runtime.

## Validation and deployment scope

Twenty-seven schedule checks cover millisecond/exact boundaries, the 10:00,
16:00 and 18:00 transitions, UTC input, midnight/year rollover, invalid clocks
and all 75 daily slots. The 15 related service checks cover authorization,
source handling, failure retries, shutdown, long-running pulls and both existing
startup variants. All 42 checks pass against the active service implementation;
all 42 also pass against the repository implementation. Scoped ESLint and a
real TypeScript typecheck/emit of the schedule helper with deployed dependencies
pass. The production service implementation and its startup behavior are not
modified by the overlay; only its four timing-dependent test blocks are updated
while retaining unrelated live tests.

The deployment uses a bounded API image overlay of the schedule source, tests,
compiled helper and source map. API/namespace-dependent Worker activation is
serialized with `/opt/rubi/avina-deploy.lock`. A concurrent unrelated production
release was observed and is allowed to finish before activating this patch;
the baseline is revalidated if its runtime changes. Other application modules,
Web, provider credentials/origins, VPN routes, IAM scope, source IDs, import and
calculation behavior are retained. No schema, dependency, provider write,
database dump or configuration-copy backup is required.

Operational inputs/checks live under `/opt/rubi/hr-attendance-schedule-1224/`.
Production acceptance is recorded here after activation.
