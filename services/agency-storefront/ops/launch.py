"""Launch a single company's agency app from a versioned release on its website host.

This command starts a new unexposed target. The proxy config is switched separately
after validation. A previous agency app must be stopped before reusing its state.
"""

import argparse
import json
import os
import re
import subprocess
import time
from pathlib import Path

# Only these fields cross from the existing trusted website backend. Other
# application, database, advertising and ERP configuration stays in that backend.
CONFIG = {
    "nss": ("niyayesh-backend-1", "niyayeshseir.ir", "ERP_", "niyayesh_default"),
    "jahan-bastan": ("jahan-bastan-backend-1", "jahanbastan.ir", "AVINA_ERP_", None),
    "ghestiroo": ("ghestiroo-admin-api-1", "ghestiroo.ir", "GHESTIROO_AVINA_", None),
}


def docker(*args, environment=None):
    return subprocess.check_output(
        ["docker", *args], env=environment, text=True, timeout=60
    ).strip()


def launch(site, release, gateway, port):
    if not re.fullmatch(r"[a-f0-9]{7,40}", release):
        raise SystemExit("Expected a release SHA")
    if os.getuid() != 0:
        raise SystemExit("Run as the website operator")
    source, host, prefix, network = CONFIG[site]
    if network and port or not network and not (1024 < port < 65536):
        raise SystemExit("Provide a loopback port only for nginx")
    if site != "nss" and gateway:
        raise SystemExit("Payment gateway not provisioned for this company")
    root = Path(__file__).resolve().parents[3]
    if root.name != release:
        raise SystemExit("Use the matching versioned release directory")
    app = root / "services/agency-storefront"
    assets = root / "apps/web/public"
    for path in (
        app / "app.py",
        app / "static/index.html",
        assets / "fonts/vazirmatn-arabic-wght-normal.woff2",
    ):
        if not path.is_file():
            raise SystemExit(f"Missing files in {root}")
    state = root.parent.parent / "state" / site
    state.mkdir(parents=True, mode=0o700, exist_ok=True)
    if state.is_symlink() or state.resolve().parent != root.parent.parent / "state":
        raise SystemExit("Unexpected state path")
    name = f"agency-{site}-{release}"
    if docker("ps", "-q", "--filter", f"label=agency-sales.site={site}"):
        raise SystemExit(
            "A worker already owns this wallet queue. Stop that site only before switching."
        )
    os.chmod(state, 0o700)
    os.chown(state, 65532, 65532)
    container = json.loads(docker("inspect", source))[0]
    if not container["State"]["Running"]:
        raise SystemExit("Source website backend is not running")
    source_env = dict(entry.split("=", 1) for entry in container["Config"]["Env"])
    env = {"AGENCY_SITE": site}
    for key in ["API_URL", "USERNAME", "PASSWORD"]:
        env["ERP_" + key] = source_env[prefix + key]
    if gateway:
        for key in ["SAMAN_ENABLED", "SAMAN_TERMINAL_ID", "ERP_GATEWAY_RECEIPT_KEY"]:
            env[key] = source_env[key]
        if (
            env["SAMAN_ENABLED"].lower() != "true"
            or len(env["ERP_GATEWAY_RECEIPT_KEY"]) < 64
        ):
            raise SystemExit("Expected active ERP receipt verification")
    else:
        env.update(
            SAMAN_ENABLED="false", SAMAN_TERMINAL_ID="", ERP_GATEWAY_RECEIPT_KEY=""
        )
    network_args = (
        ["--network", network] if network else ["--publish", f"127.0.0.1:{port}:8088"]
    )
    args = [
        "run",
        "--detach",
        "--name",
        name,
        "--restart=unless-stopped",
        # The host image's default check points to the main site's backend.
        "--health-cmd",
        (
            "python -Bc \"import http.client; "
            "c=http.client.HTTPConnection('127.0.0.1',8088,timeout=3); "
            f"c.request('GET','/agency-sales',headers={{'Host':'{host}'}}); "
            "r=c.getresponse(); "
            f"assert r.status==200 and b'data-site=\\\"{site}\\\"' in r.read()\""
        ),
        "--health-interval=30s",
        "--health-timeout=5s",
        "--health-start-period=15s",
        "--health-retries=3",
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--user",
        "65532:65532",
        "--memory",
        "256m",
        "--pids-limit",
        "96",
        "--cpus",
        "0.75",
        "--tmpfs",
        "/tmp:rw,noexec,nosuid,size=12m",
        "--log-driver=json-file",
        "--log-opt=max-size=3m",
        "--log-opt=max-file=2",
        "--label",
        f"agency-sales.site={site}",
        "--label",
        f"agency-sales.release={release}",
        *network_args,
        "-v",
        f"{app}:/portal:ro",
        "-v",
        f"{assets}:/assets:ro",
        "-v",
        f"{state}:/state:rw",
        "-w",
        "/portal",
    ]
    for key in env:
        args += ["-e", key]
    args.extend(
        [
            "--entrypoint",
            "python",
            container["Image"],
            "-B",
            "-m",
            "uvicorn",
            "app:production",
            "--factory",
            "--workers",
            "1",
            "--host",
            "0.0.0.0",
            "--port",
            "8088",
            "--no-access-log",
            "--proxy-headers",
            "--forwarded-allow-ips",
            "*",
        ]
    )
    docker(*args, environment={**os.environ, **env})
    check = """
import http.client,sys
c=http.client.HTTPConnection('127.0.0.1',8088,timeout=4)
for route in ['', '/assets/logo.png','/assets/app.js','/assets/app.css','/assets/booking.js','/assets/ui.js','/assets/vazirmatn-arabic-wght-normal.woff2','/api/me']:
    c.request('GET','/agency-sales'+route,headers={'Host':sys.argv[1]})
    r=c.getresponse()
    content=r.read()
    assert r.status==(401 if route=='/api/me' else 200) and content, (route,r.status)
    if not route:
        assert ('data-bank="'+sys.argv[2]+'"').encode() in content
"""
    for _ in range(12):
        time.sleep(1)
        if (
            subprocess.run(
                [
                    "docker",
                    "exec",
                    name,
                    "python",
                    "-Bc",
                    check,
                    host,
                    "live" if gateway else "waiting",
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=15,
                check=False,
            ).returncode
            == 0
        ):
            print("Ready", name, host, "gateway" if gateway else "waiting")
            return
    docker("stop", name)
    raise SystemExit("Site readiness failed. Proxy not changed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", choices=CONFIG)
    parser.add_argument("release")
    parser.add_argument("--gateway", action="store_true")
    parser.add_argument("--port", type=int, default=0)
    args = parser.parse_args()
    launch(args.site, args.release, args.gateway, args.port)
