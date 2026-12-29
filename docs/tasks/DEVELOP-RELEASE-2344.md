# Develop release 2344

The owner authorized publication of the latest develop after approving PR 2344. Production now runs develop `24c2c6c4bdc9683493f4c919f6687f9f88d739d9`, including the merged changes from all contributors through that commit.

## Verification

All four CI checks on the develop merge completed successfully. The previous deployed baseline was `9c12d889195fefd66fc7a6367cee605356a524ef`. The 39 changed executable source files matched that baseline before the build. API, Web and Worker were built from the active images with the reviewed source changes. Existing operational source, configuration, environment, commands, public mounts and static assets were retained.

API, Web and Worker image labels and the deployed source hashes matched the release. Worker shares the current API network namespace and the SEO assistant shares the current Web namespace. Public health, login, Workbench and dashboard returned HTTP 200. Three protected Workbench and HR routes rejected unauthenticated access. Eight previous static assets remained accessible. Worker authenticated transport, PostgreSQL, Redis and the call recording timer passed their checks. The four recreated processes were running without restarts during the follow-up check.

## Recovery

Encrypted database, document and configuration backups were created and validated before activation. The backup is recorded in the private release receipt. Previous images and Compose configuration remain available for rollback. The activation script holds the deployment lock and restores the previous services if its verification fails.

The release receipt is `/opt/rubi/release2344/verified.json`. The production deployment log records the revision. No database migration or historical attendance, payroll or leave balance correction was executed during publication. HR can review initial balances and replay existing attendance through the documented manager interface.

[HR operator guide](HR-WORKBENCH-POLICY-1228.md)
