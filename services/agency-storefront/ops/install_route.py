"""Switch only /agency-sales on one website. Preserve the active virtual host.

Run on the site host after launch.py. Validate the proxy and verify the live
TLS virtual host. Restore its previous file and reload if any check fails.
"""

import fcntl
import json
import re
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path

from launch import CONFIG, docker


@contextmanager
def locked():
    with Path("/run/agency-sales.lock").open("a") as out:
        fcntl.flock(out.fileno(), fcntl.LOCK_EX)
        yield


def edit_proxy(site, name, port):
    if site == "nss":
        path = Path("/opt/niyayesh/Caddyfile")
        text = path.read_text()
        anchor = "@backend path /api/* /media/*"
        tag = "@agencySales path /agency-sales /agency-sales/*"
        if tag in text:
            updated, count = re.subn(
                r"reverse_proxy @agencySales agency-nss-[a-f0-9]+:8088",
                "reverse_proxy @agencySales " + name + ":8088",
                text,
            )
            if count != 1:
                raise RuntimeError("Review current proxy before switching")
        else:
            if text.count(anchor) != 1 or "/agency-sales" in text:
                raise RuntimeError("Unexpected Caddy configuration")
            updated = text.replace(
                anchor,
                tag + "\n\treverse_proxy @agencySales " + name + ":8088\n\t" + anchor,
            )
            for item in ["@private path ", "@advertisingPublic not path "]:
                if updated.count(item) != 1:
                    raise RuntimeError("Unexpected privacy policy settings")
                updated = updated.replace(item, item + "/agency-sales* ")

        def validate_reload():
            for operation in ["validate", "reload"]:
                docker(
                    "exec",
                    "niyayesh-proxy-1",
                    "caddy",
                    operation,
                    "--config",
                    "/etc/caddy/Caddyfile",
                    "--adapter",
                    "caddyfile",
                )
    else:
        stem = "jahanbastan" if site == "jahan-bastan" else "ghestiroo"
        path = Path("/etc/nginx/conf.d") / (stem + ".conf")
        text = path.read_text()
        begin, end = "    # BEGIN agency-sales", "    # END agency-sales"
        anchor = "    include /etc/nginx/snippets/" + stem + "-site-routes.conf;"
        if text.count(anchor) != 1:
            raise RuntimeError("Unexpected nginx configuration")
        if begin in text:
            start = text.index(begin)
            text_base = text[:start] + text[text.index(end, start) + len(end) + 1 :]
        else:
            text_base = text
        if "/agency-sales" in text_base:
            raise RuntimeError("An existing agency route must be reviewed")
        location = """
        proxy_pass http://127.0.0.1:PORT;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header Connection "";
        proxy_read_timeout 65s;
        proxy_cache off;
        client_max_body_size 144k;
        access_log off;
    }
""".replace("PORT", str(port))
        block = (
            begin
            + "\n    location = /agency-sales {"
            + location
            + "    location ^~ /agency-sales/ {"
            + location
            + end
            + "\n"
        )
        updated = text_base.replace(anchor, block + anchor)

        def validate_reload():
            subprocess.run(["nginx", "-t"], check=True, timeout=30)
            subprocess.run(["systemctl", "reload", "nginx"], check=True, timeout=30)

    return path, text, updated, validate_reload


def switch(site, release):
    if not re.fullmatch(r"[a-f0-9]{7,40}", release):
        raise SystemExit("Expected a release SHA")
    _, host, _, _ = CONFIG[site]
    name = f"agency-{site}-{release}"
    target = json.loads(docker("inspect", name))[0]
    if (
        not target["State"]["Running"]
        or target["Config"]["Labels"].get("agency-sales.site") != site
    ):
        raise SystemExit("Target is not ready")
    port = 0
    if site != "nss":
        binding = target["NetworkSettings"]["Ports"]["8088/tcp"][0]
        if binding["HostIp"] != "127.0.0.1":
            raise RuntimeError("Expected loopback-only binding")
        port = int(binding["HostPort"])
    with locked():
        path, before, after, reload = edit_proxy(site, name, port)
        backup = Path("/opt/agency-sales/backups")
        backup.mkdir(parents=True, mode=0o700, exist_ok=True)
        if before != after:
            original = backup / f"{path.name}-{release}-{time.time_ns()}"
            original.write_text(before)
            original.chmod(0o600)
            print("Previous configuration", original)
        try:
            if before != after:
                # The Caddyfile is bind mounted. Retain the inode on both writes.
                if path.read_text() != before:
                    raise RuntimeError("Configuration was updated concurrently")
                path.write_text(after)
                reload()
            ok = False
            for _ in range(6):
                result = subprocess.run(
                    [
                        "curl",
                        "--max-time",
                        "8",
                        "--resolve",
                        f"{host}:443:127.0.0.1",
                        "-fsS",
                        f"https://{host}/agency-sales",
                    ],
                    capture_output=True,
                    timeout=12,
                    check=False,
                )
                if (
                    result.returncode == 0
                    and f'data-site="{site}"'.encode() in result.stdout
                ):
                    ok = True
                    break
                time.sleep(2)
            if not ok:
                raise RuntimeError("Proxy probe failed")
        except Exception:
            if before != after and path.read_text() == after:
                path.write_text(before)
                reload()
            raise
        print("Verified", host, "/agency-sales")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("site", choices=CONFIG)
    parser.add_argument("release")
    args = parser.parse_args()
    switch(args.site, args.release)
