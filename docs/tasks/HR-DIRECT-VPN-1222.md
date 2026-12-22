# Direct attendance API access over the existing company VPN

PC-D, 2026-12-22. The owner explicitly authorized moving both attendance
connections off the company workstation bridge and supplied the two internal
provider IP addresses. This is a production configuration and network change;
HR application source, permissions, source identities, personnel mappings and
calculation rules are unchanged.

## Destination identity

Both hosts serve the Jahan Gostar Pars Raden application on port 80. Their
published frontend configuration identifies the API on port 2222. The deployed
Radan client authenticated directly from the production API container.

| Existing source | Direct API origin | Identity comparison |
| --- | --- | --- |
| Primary, previously workstation proxy port 3333 | `http://192.168.8.13:2222` | All 19 provider users and the first 500 clockings match the existing source; total 8061 clockings |
| Secondary, previously workstation proxy port 3334 | `http://192.168.8.15:2222` | All 5 provider users and all 268 clockings match the existing source |

Comparisons used canonical digests in memory; no provider profiles, credentials
or raw clocking datasets were written to Git. The secondary personnel allowlist
and both source namespaces are retained, so changing the origin does not create
new attendance identities. Primary date correction and secondary offset remain
unchanged.

## Network and runtime changes

The existing server VPN was active but routed only the Issabel host. The new
route helper maintains two destination-specific `/32` routes through the same
PPP interface referenced by that existing VPN route. It does not change the
default route, DNS, VPN credentials, VPN hooks or Issabel routing.

Protocol 187 identifies this task's routes: metric 50 selects the active VPN
interface; metric 42760 keeps an unreachable fallback when the VPN disappears.
The helper refuses to replace a destination route owned by another operator.
The systemd oneshot installs guards before Docker at boot, and its timer checks
every five seconds after completion to restore routes following VPN reconnects.
Tests simulate VPN loss and interface replacement; the production VPN was not
deliberately disconnected because it also carries Call Center traffic.

Only `HR_RADAN_BASE_URL` and `HR_RADAN_SECONDARY_BASE_URL` changed in the API
container environment. The API and its network-dependent Worker were recreated
under `/opt/rubi/avina-deploy.lock`, using their existing image IDs. The Worker
was verified to share the new API namespace. Web, PostgreSQL, Redis and document
signature container IDs were preserved.

After native verification, the two legacy attendance sockets and proxy services
were stopped. Their socket units and automatic socket-recovery timer were
disabled. The attendance connector therefore no longer uses either workstation
proxy. Existing SSH sessions were not terminated, and no company workstation
configuration was changed.

## Backup and acceptance

Before activation, the database custom-format dump and a configuration/runtime
checkpoint were encrypted with the existing backup mechanism. Decryption and
archive listing succeeded. Encrypted copies were transferred off-server and
their SHA-256 digests verified before cutover. Private snapshots, receipts and
verification logs are under `/opt/rubi/hr-direct-vpn-1222/`; encrypted off-server
copies are under the operator's private Codex backups directory.

The deployed native IAM connector method resolved the configured active account
and its current HR permission/branch scope. The native HR services then completed
two synchronization passes through the new origins, without starting another
application context or polling timer:

| Pass | Primary | Secondary | New or updated punches |
| --- | --- | --- | --- |
| Full, 2026-11-22 through 2026-12-22 | Ready; 512 unchanged | Ready; 145 unchanged | 0 |
| Recent repeat, 2026-12-21 through 2026-12-22 | Ready; 23 unchanged | Ready; 6 unchanged | 0 |

Neither source reported invalid or unmatched punches. Four secondary source
clockings were excluded by the existing personnel allowlist in each pass.
No native browser session, user grant, synthetic attendance record or provider
write was created. API health returned HTTP 200 after activation.

Six focused Python regressions pass on Windows and the production Linux host,
including refusing public/unowned routes, VPN loss, reconnect and default/PBX
route preservation. Python compilation, Node syntax validation and systemd unit
verification pass. No application rebuild, migration, dependency or lockfile
change was required.

The final receipt also records a bounded observation of automatic requests and
HTTP response codes on the PPP interface after the legacy proxies were stopped.
Only HTTP start-line metadata is retained; headers, tokens and bodies are not
logged. This checks actual scheduler traffic separately from the native manual
acceptance harness.

With both old proxy services inactive, the 46-second observation recorded four
HTTP 200 responses from each direct provider. A subsequent 41-second observation
captured the scheduler's `POST /V1/Login` and `GET /V1/Ta/Clockings` for each
provider, with all four responses HTTP 200. Both host routes selected `ppp0`,
the route service last exited successfully, API/Worker had zero restarts and
public health remained HTTP 200.

## Operations and rollback

Source files are in `scripts/operations/hr-direct-vpn/`. Install `routes.py`
under `/opt/rubi/hr-direct-vpn-1222/`, and install the matching service/timer
units under `/etc/systemd/system/`. Enable both units after reviewing existing
destination routes. The helper is independent of the deployed application image.

To inspect operation, check the route timer, the two `/32` route pairs and the
existing scoped attendance status endpoint. The connector keeps its existing
15-second scheduling policy, with the next boundary chosen after completion;
slow upstream responses can extend the interval. VPN reconnection recovery also
depends on the existing VPN service, and direct access still requires both
provider servers to remain available.

For rollback, hold `/opt/rubi/avina-deploy.lock`, restore only the two HR env files
from `checkpoint/`, re-enable/start the original attendance sockets and recovery
timer, and recreate API/Worker with the same images. Confirm the old workstation
tunnels are available and native health/synchronization succeeds before
disabling the new route units. Remove only the two protocol-187 route pairs.
Preserve the existing VPN, PPP link, Issabel destination and default route. A
configuration rollback does not require restoring the database.
