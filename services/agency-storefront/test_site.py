import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock

import httpx
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import COOKIE, PREFIX, SITES, create_app
from erp import ERP
from payment import Payments, receipt, verified

key = "a" * 64
ref = "b2b-566398ee-5fe0-420c-9283-32cbdd61d777"
token = "0" * 43


class Fake:
    def __init__(self, site):
        self.site = site
        self.calls = []

    async def close(self):
        pass

    async def call(self, op, body=None, session=None):
        self.calls.append((op, body, session))
        if op in {"login", "activate"}:
            return {"token": token}
        if op == "me":
            return {"username": "test0", "wallet": {"balance": "35"}}
        if op in ("purchase", "topup"):
            return {"amount": "4000000", "externalId": ref}
        return {"paid": True}


def gateway(path, site, live):
    erp = Fake(site)
    origin = "https://" + SITES[site][0]
    payments = Payments(path, erp, origin, "12345", key, live)
    return erp, payments, origin


class TestSite(unittest.TestCase):
    def test_isolation(self):
        for site in SITES:
            with self.subTest(site=site):
                erp, payments, origin = gateway(":memory:", site, False)
                with TestClient(
                    create_app(erp, payments, Path(".")), base_url=origin
                ) as client:
                    page = client.get(PREFIX)
                    self.assertIn(SITES[site][1], page.text)
                    self.assertIn('data-bank="waiting"', page.text)
                    self.assertEqual(client.get(PREFIX + "/api/me").status_code, 401)
                    headers = {"Origin": origin, "X-Agency-Site": "1"}
                    self.assertEqual(
                        client.post(PREFIX + "/api/login", json={}).status_code, 403
                    )
                    self.assertEqual(
                        client.post(
                            PREFIX + "/api/login",
                            json={},
                            headers={**headers, "origin": "https://other.invalid"},
                        ).status_code,
                        403,
                    )
                    login = client.post(PREFIX + "/api/login", json={}, headers=headers)
                    self.assertNotIn(token, login.text)
                    self.assertIn("HttpOnly", login.headers["set-cookie"])
                    self.assertIn("Secure", login.headers["set-cookie"])
                    self.assertEqual(login.cookies[COOKIE], token)
                    self.assertIn("no-store", login.headers["cache-control"])
                    self.assertEqual(
                        client.get(PREFIX + "/api/me").json()["username"], "test0"
                    )
                    self.assertEqual(erp.calls[-1][-1], token)
                    self.assertEqual(
                        client.post(
                            PREFIX + "/api/settle", json={}, headers=headers
                        ).status_code,
                        404,
                    )
                    self.assertEqual(
                        client.post(
                            PREFIX + "/api/topup", json={}, headers=headers
                        ).status_code,
                        503,
                    )
                    self.assertEqual(
                        client.post(
                            PREFIX + "/api/purchase",
                            json={"payment": "DIRECT"},
                            headers=headers,
                        ).status_code,
                        503,
                    )
                    self.assertEqual(
                        client.post(
                            PREFIX + "/api/purchase",
                            json={"payment": "WALLET"},
                            headers=headers,
                        ).status_code,
                        200,
                    )
                    self.assertEqual(
                        client.post(
                            PREFIX + "/api/logout", json={}, headers=headers
                        ).status_code,
                        200,
                    )
                    self.assertNotIn(COOKIE, client.cookies)
                    self.assertEqual(
                        client.get(
                            PREFIX + "/api/catalog", headers={"host": "test.invalid"}
                        ).status_code,
                        421,
                    )

    def test_activation_opens_secure_session(self):
        erp, payments, origin = gateway(":memory:", "nss", False)
        with TestClient(create_app(erp, payments, Path(".")), base_url=origin) as c:
            headers = {"Origin": origin, "X-Agency-Site": "1"}
            activation = c.post(PREFIX + "/api/activate", json={}, headers=headers)
            self.assertEqual(activation.json(), {"ok": True})
            self.assertEqual(c.cookies[COOKIE], token)
            self.assertIn("HttpOnly", activation.headers["set-cookie"])
            self.assertIn("Secure", activation.headers["set-cookie"])
            self.assertEqual(c.get(PREFIX + "/api/me").status_code, 200)

    def test_activation_and_join_require_same_origin(self):
        erp, payments, origin = gateway(":memory:", "nss", False)
        with TestClient(create_app(erp, payments, Path(".")), base_url=origin) as c:
            headers = {"Origin": origin, "X-Agency-Site": "1"}
            for op in ("invitation", "activation-code", "activate", "join"):
                self.assertEqual(
                    c.post(PREFIX + "/api/" + op, json={}, headers=headers).status_code,
                    200,
                )
                self.assertEqual(
                    c.post(PREFIX + "/api/" + op, json={}).status_code, 403
                )
            c.cookies.clear()
            self.assertEqual(
                c.post(PREFIX + "/api/staff", json={}, headers=headers).status_code, 401
            )
            self.assertEqual(c.get(PREFIX + "/api/quote").status_code, 404)
            self.assertEqual(c.get(PREFIX + "/assets/app.js").status_code, 200)
            self.assertEqual(c.get(PREFIX + "/assets/erp.py").status_code, 404)


class TestPayments(unittest.IsolatedAsyncioTestCase):
    async def test_only_bank_verification_settles_and_repeated_delivery_is_safe(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "state"
            erp, payments, _ = gateway(path, "nss", True)
            payments.bank = AsyncMock(return_value={"status": 1, "token": "testtoken"})
            response = await payments.start(
                {"amount": "4000000", "externalId": ref}, "topup"
            )
            self.assertEqual(response["bankToken"], "testtoken")
            payment = payments.get(ref)
            with self.assertRaises(HTTPException):
                await payments.start({"amount": "4000000", "externalId": ref}, "topup")
            cb = {
                "ResNum": payment["res_num"],
                "TerminalId": "12345",
                "Amount": "4000000",
                "State": "OK",
                "Status": "2",
                "RefNum": "ref",
            }
            with self.assertRaises(HTTPException):
                payments.callback({**cb, "Amount": "4"})
            payments.callback(cb)
            self.assertEqual(erp.calls, [])
            row = payments.get(ref)
            result = {
                "ResultCode": 0,
                "Success": True,
                "TransactionDetail": {
                    "TerminalNumber": 12345,
                    "RefNum": "ref",
                    "OrginalAmount": 4000000,
                    "AffectiveAmount": 4000000,
                    "TraceNo": 17,
                },
            }
            for attr, val in [
                ("AffectiveAmount", 40),
                ("OrginalAmount", 45),
                ("RefNum", "another"),
                ("TerminalNumber", 45),
                ("ResNum", "another"),
            ]:
                self.assertIsNone(
                    verified(
                        {
                            **result,
                            "TransactionDetail": {
                                **result["TransactionDetail"],
                                attr: val,
                            },
                        },
                        row,
                    )
                )
            self.assertIsNone(verified({**result, "Success": False}, row))
            self.assertIsNotNone(verified({**result, "ResultCode": 2}, row))
            payments.bank = AsyncMock(return_value=result)
            erp.call = AsyncMock(side_effect=HTTPException(503))
            with self.assertRaises(HTTPException):
                await payments.deliver(ref)
            original = receipt("nss", key, payments.get(ref))
            self.assertEqual(payments.get(ref)["state"], "erp_pending")
            self.assertNotEqual(
                original["signature"],
                receipt("ghestiroo", key, payments.get(ref))["signature"],
            )
            payments.db.close()
            erp, payments, _ = gateway(path, "nss", True)
            payments.bank = AsyncMock(side_effect=AssertionError())
            await payments.deliver(ref)
            await payments.deliver(ref)
            payments.callback(cb)
            self.assertEqual(erp.calls, [("settle/" + ref, original, None)])
            self.assertEqual(payments.get(ref)["state"], "paid")
            payments.db.close()

    async def test_direct_pin_before_token_and_no_optimistic_release(self):
        erp, payments, _ = gateway(":memory:", "nss", True)
        order = ref.replace("b2b", "ags")
        payments.bank = AsyncMock(return_value={"status": 1, "token": "testtoken"})
        await payments.start({"amount": "4000000", "externalId": order}, "booking")
        self.assertEqual(erp.calls[0][0], "pin/" + order)
        payments.callback(
            {
                "ResNum": payments.get(order)["res_num"],
                "MID": "12345",
                "State": "CanceledByUser",
            }
        )
        await payments.deliver(order)
        self.assertEqual(payments.get(order)["state"], "cancel_reported")
        self.assertEqual(len(erp.calls), 1)
        payments.db.close()

    async def test_site_client_never_exposes_erp_credentials_or_retries_wrong_login(
        self,
    ):
        requests = []

        def handler(req):
            requests.append(req)
            if req.url.path == "/api/iam/auth/login":
                return httpx.Response(
                    200, headers={"set-cookie": "nora_access=local;Path=/;Secure"}
                )
            return httpx.Response(
                401,
                json={
                    "error": {
                        "code": "UNAUTHORIZED",
                        "message": "مشخصات ورود معتبر نیست.",
                        "details": "internal trace",
                    },
                    "meta": {"requestId": "trace"},
                },
            )

        erp = ERP(
            "https://test.invalid/api",
            "fixture",
            "fixture",
            "nss",
            httpx.MockTransport(handler),
        )
        with self.assertRaises(HTTPException) as rejection:
            await erp.call("login", {"identity": "bad", "password": "none"})
        self.assertEqual(rejection.exception.status_code, 401)
        self.assertEqual(rejection.exception.detail, "مشخصات ورود معتبر نیست.")
        self.assertEqual(len(requests), 2)
        with self.assertRaises(ValueError):
            await erp.call("../users")
        await erp.close()


if __name__ == "__main__":
    unittest.main()
