#!/usr/bin/env python3
"""Maintain only the two approved attendance /32 routes on the existing VPN."""

import json
import os
import re
import subprocess

TARGETS = ("192.168.8.13", "192.168.8.15")
VPN_REFERENCE = "192.168.100.200/32"
PROTOCOL = "187"
ACTIVE_METRIC = 50
GUARD_METRIC = 42760


def run(args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=10)
    if result.returncode:
        raise RuntimeError("Attendance route operation failed: " + args[0])
    return result.stdout


def routes(destination, execute=run):
    return json.loads(execute(["ip", "-j", "-N", "route", "show", "exact", destination]))


def owned(route):
    return str(route.get("protocol")) == PROTOCOL and (
        route.get("metric") == GUARD_METRIC
        and str(route.get("type")) in ("unreachable", "7")
        or route.get("metric") == ACTIVE_METRIC
        and re.fullmatch(r"ppp[0-9]+", route.get("dev", "")) is not None
    )


def vpn_interface(execute=run):
    """Follow the existing Issabel VPN route; never select a public/default route."""
    candidates = [
        route["dev"]
        for route in routes(VPN_REFERENCE, execute)
        if str(route.get("protocol")) == "186"
        and route.get("metric") == 50
        and re.fullmatch(r"ppp[0-9]+", route.get("dev", ""))
    ]
    if len(candidates) != 1:
        return None
    interface = candidates[0]
    links = json.loads(execute(["ip", "-j", "link", "show"]))
    if any(link.get("ifname") == interface and "UP" in link.get("flags", []) for link in links):
        return interface
    return None


def reconcile(execute=run):
    before = {host: routes(host + "/32", execute) for host in TARGETS}
    # Do not silently take over another operator's destination route.
    if any(not owned(route) for rows in before.values() for route in rows):
        raise RuntimeError("An attendance destination already has an unowned route")
    interface = vpn_interface(execute)
    for host in TARGETS:
        execute([
            "ip", "route", "replace", "unreachable", host + "/32",
            "proto", PROTOCOL, "metric", str(GUARD_METRIC),
        ])
        for route in before[host]:
            device = route.get("dev")
            if device and device != interface:
                execute([
                    "ip", "route", "del", host + "/32", "dev", device,
                    "proto", PROTOCOL, "metric", str(ACTIVE_METRIC),
                ])
        if interface:
            execute([
                "ip", "route", "replace", host + "/32", "dev", interface,
                "proto", PROTOCOL, "metric", str(ACTIVE_METRIC),
            ])
    return {"vpnInterface": interface, "destinations": list(TARGETS), "guarded": True}


def main():
    import fcntl  # Linux runtime only; pure route planning is testable on Windows.

    if os.geteuid() != 0:
        raise SystemExit("Run as root")
    os.umask(0o077)
    with open("/run/rubi-attendance-vpn-route.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        print(json.dumps(reconcile()))


if __name__ == "__main__":
    main()
