# Production develop update — 2026-12-22

PC-D. The owner explicitly requested updating the server and taking no backups.
That instruction applies to this release only; the earlier attendance connection
task had already completed its own separately authorized backup.

Target application revision: `64d9a757de763f2d124efd3023f1941cfbc5ed62`.
Initial validated source build: `47642687cebf52bc214de18f317c9ae141aa9593`.
Starting runtime revision: `b0e5a769c86505bb01e05020913a26b47da817e8`.

## Scope and preparation

The target includes standalone hotel sales, Workbench request handling and leave
policy changes already merged by their producers. The one pending migration,
`20261220161500_standalone_hotel_sales`, creates a publication table, its foreign
keys and a unique revision index. It does not modify existing business rows.

Git-only target and base archives are build inputs, not runtime backups. The
release reuses hash-pinned installed source reconciliation and build definitions,
preserving reviewed live source overlays and existing static assets in the new
serving bundle. Private env files remain outside Git and images. Backup, dump,
encryption-export and backup-dependent migration entry points are explicitly
blocked in this release wrapper. No database, document or configuration-copy
backup is requested or permitted.

Candidate API, Worker and Web images are built separately from the active
runtime. Focused tests cover changed request, HR and pricing behavior and the
attendance connector. A separate PostgreSQL 18 instance has no external network,
uses tmpfs and contains only synthetic data. All candidate migrations and the
changed Workbench transaction/HTTP tests are checked there before production
migration. Temporary test containers are removed after verification.

## Activation and acceptance

Activation is serialized with `/opt/rubi/avina-deploy.lock`. It rechecks current
container identities, runtime env hashes, mounts, Compose hash and migration
state against preparation. API/Worker restart precedes Web and the existing SEO
sidecar that shares Web's network namespace. The native worker authentication,
AMI connection, recording timer, health routes, protected endpoints, static
assets, env hashes and data-service container identities remain release checks.

The direct attendance origins must stay `192.168.8.13:2222` and
`192.168.8.15:2222`. The existing VPN and attendance route timer must remain
active; both workstation proxy sockets and their recovery timer must remain
inactive. The release does not restart or reconfigure the VPN.

The previous Compose text is held only in process memory for an immediate failed
activation reversal. Existing images are retained. The additive table is retained
if the application activation fails; there is no automatic database restore or
destructive migration rollback.

Operational receipts and build/test logs live at
`/opt/rubi/server-develop-47642687c-1222/`.

## Built candidate

The API/Worker compilation, shared config/contracts/database compilation, Prisma
client generation and Next production build/typecheck passed. All 41 existing
live source overlays were reconciled and their effective source hashes verified
in the candidate images. The isolated Web canary returned a working login page,
and the required passport OCR assets were present.

Focused candidate checks passed: 149 API tests across 13 files and 133 Web tests
across 30 files. The source and test inputs are recorded alongside the release
wrapper in `scripts/operations/server-develop-1222/`.

## Catalogue integration repair

The existing English completeness gate found 34 missing modern labels from the
merged Workbench changes and preserved live overlays, including three labels
already translated in the standalone editor. Additive entries in the modern
catalogue and its API display mirror preserve all existing entries. The actual
candidate's three completeness/synchronization checks pass with the repaired
catalogues mounted. The repair merged as
[PR 2297](https://github.com/ehsandni/avina-ecrm/pull/2297).

The supplemental Git-only archive records the exact three changed source files
and normalized blob hashes. Windows archive line endings are normalized before
comparison. API source/runtime JSON mirrors are updated without changing its
validated business bytecode; Worker code is unchanged. The Web translation
bundle is rebuilt and typechecked normally. Final images use the new develop
revision above. All 41 unrelated live overlays remain in the effective source
manifest. This repair changes no Persian interface, permission, workflow or
database rule.

## Production result

Revision `64d9a757de763f2d124efd3023f1941cfbc5ed62` is active in the API,
Web and Worker images. The one additive migration applied successfully; the
existing airline row hashes were unchanged. The final candidate passed all
migrations on empty PostgreSQL 18, 9 Workbench PostgreSQL/HTTP tests, 2 shared
contract tests and all 3 English completeness/synchronization tests. Effective
sources and the API's source/runtime JSON mirrors were verified. Compose env
inputs matched the active runtime before cutover.

Production acceptance passed: Web/login and API health, current and retained
static assets, protected endpoint rejection, authenticated Worker polling, AMI
connection and recording timer. API/Worker and Web/SEO sidecar namespaces were
re-attached correctly. Runtime env hashes and unrelated data-service container
identities/mounts were preserved. All three application containers had zero
restarts after activation. Both direct attendance origins and their VPN/route
services remain configured; old workstation proxy sockets/recovery remain
inactive.

Post-release native attendance verification returned both direct providers ready.
The full pass imported 3 new primary and 5 new secondary real provider punches;
the recent repeat imported or updated zero records (26 primary and 11 secondary
punches unchanged). There were no invalid or unmatched punches. The existing
secondary allowlist excluded four source clockings. Public API health remained
HTTP 200 and API/Web/Worker were running on the target revision with zero
restarts after this check.

No backup, database dump, document export or configuration-copy checkpoint was
created for this update. The earlier completed attendance task's backups were
not deleted or reused as an approval marker. No GitHub workflow was manually
started or rerun.
