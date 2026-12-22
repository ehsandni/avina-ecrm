import json
import unittest

from routes import TARGETS, reconcile


class RouteTest(unittest.TestCase):
    def runner(self, reference=None, links=None, existing=None):
        commands = []

        def execute(args):
            if args[:5] == ["ip", "-j", "-N", "route", "show"]:
                if args[-1] == "192.168.100.200/32":
                    return json.dumps(reference or [])
                return json.dumps((existing or {}).get(args[-1], []))
            if args[:4] == ["ip", "-j", "link", "show"]:
                return json.dumps(links or [])
            commands.append(args)
            return ""

        return execute, commands

    def test_up_uses_only_the_existing_vpn_and_approved_destinations(self):
        execute, commands = self.runner(
            [{"dev": "ppp3", "protocol": "186", "metric": 50}],
            [{"ifname": "ppp3", "flags": ["UP"]}],
        )
        self.assertEqual(reconcile(execute)["vpnInterface"], "ppp3")
        self.assertEqual(len(commands), 4)
        for command in commands:
            self.assertTrue(any(host + "/32" in command for host in TARGETS))
            self.assertNotIn("default", command)
            self.assertNotIn("192.168.100.200/32", command)
        self.assertEqual(sum("ppp3" in command for command in commands), 2)

    def test_down_keeps_unreachable_guards_and_removes_only_owned_stale_routes(self):
        execute, commands = self.runner(existing={
            TARGETS[0] + "/32": [{"dev": "ppp0", "protocol": "187", "metric": 50}],
        })
        self.assertIsNone(reconcile(execute)["vpnInterface"])
        self.assertEqual(sum("unreachable" in command for command in commands), 2)
        self.assertEqual(sum("del" in command for command in commands), 1)
        self.assertFalse(any("dev" in command for command in commands if "replace" in command))

    def test_public_or_unowned_reference_is_never_used_as_vpn(self):
        for reference in [
            {"dev": "eth0", "protocol": "186", "metric": 50},
            {"dev": "ppp0", "protocol": "static", "metric": 50},
        ]:
            with self.subTest(reference=reference):
                execute, commands = self.runner([reference], [{"ifname": reference["dev"], "flags": ["UP"]}])
                self.assertIsNone(reconcile(execute)["vpnInterface"])
                self.assertTrue(all("unreachable" in command for command in commands))

    def test_link_must_be_up(self):
        execute, commands = self.runner(
            [{"dev": "ppp0", "protocol": "186", "metric": 50}],
            [{"ifname": "ppp0", "flags": []}],
        )
        self.assertIsNone(reconcile(execute)["vpnInterface"])
        self.assertEqual(len(commands), 2)

    def test_foreign_destination_route_aborts_before_mutations(self):
        execute, commands = self.runner(existing={
            TARGETS[1] + "/32": [{"dev": "eth0", "protocol": "static"}],
        })
        with self.assertRaises(RuntimeError):
            reconcile(execute)
        self.assertEqual(commands, [])

    def test_reconnect_replaces_old_interface_and_retains_guards(self):
        execute, commands = self.runner(
            [{"dev": "ppp2", "protocol": "186", "metric": 50}],
            [{"ifname": "ppp2", "flags": ["UP"]}],
            {host + "/32": [
                {"dev": "ppp0", "protocol": "187", "metric": 50},
                {"type": "7", "protocol": "187", "metric": 42760},
            ] for host in TARGETS},
        )
        self.assertEqual(reconcile(execute)["vpnInterface"], "ppp2")
        self.assertEqual(sum("del" in command and "ppp0" in command for command in commands), 2)
        self.assertEqual(sum("replace" in command and "ppp2" in command for command in commands), 2)
        self.assertEqual(sum("unreachable" in command for command in commands), 2)


if __name__ == "__main__":
    unittest.main()
