"""Durable, single-worker SEP handoff. No receipt is issued from a browser status."""

import asyncio
import hashlib
import hmac
import json
import logging
import re
import secrets
import sqlite3
import time
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation

import httpx
from fastapi import HTTPException

TOKEN_URL = "https://sep.shaparak.ir/onlinepg/onlinepg"
VERIFY_URL = "https://sep.shaparak.ir/verifyTxnRandomSessionkey/ipg/VerifyTransaction"
WAITING = "در انتظار اتصال به درگاه"
PENDING = "نتیجه پرداخت در حال بررسی است. دوباره پرداخت نکنید."


def integer(value):
    if isinstance(value, bool):
        return None
    try:
        n = Decimal(str(value))
        if n.is_finite() and n == n.to_integral_value() and n.adjusted() <= 20:
            return int(n)
    except (InvalidOperation, ValueError):
        pass
    return None


def verified(result, payment):
    code = integer(result.get("ResultCode"))
    data = result.get("TransactionDetail")
    if (
        not isinstance(data, dict)
        or code not in (0, 2)
        or (code == 0 and result.get("Success") is not True)
        or str(data.get("RefNum")) != payment["ref_num"]
        or integer(data.get("TerminalNumber")) != integer(payment["terminal"])
        or integer(data.get("OrginalAmount")) != payment["amount"]
        or integer(data.get("AffectiveAmount")) != payment["amount"]
        or (data.get("ResNum") and str(data["ResNum"]) != payment["res_num"])
    ):
        return None
    return data


def receipt(site, key, row):
    body = {
        "version": 1,
        "provider": "SAMAN",
        "terminalId": row["terminal"],
        "reference": row["trace"],
        "bankReference": row["ref_num"],
        "amount": str(row["amount"]),
        "currencyCode": "IRR",
        "verifiedAt": row["verified_at"],
    }
    message = [
        "v1",
        site,
        row["external_id"],
        "SAMAN",
        row["terminal"],
        row["trace"],
        row["ref_num"],
        str(row["amount"]),
        "IRR",
        row["verified_at"],
    ]
    encoded = json.dumps(message, separators=(",", ":"), ensure_ascii=False).encode()
    return {
        **body,
        "signature": hmac.new(key.encode(), encoded, hashlib.sha256).hexdigest(),
    }


class Payments:
    def __init__(self, path, erp, origin, terminal="", secret="", enabled=False):
        self.erp = erp
        self.origin = origin
        self.terminal = terminal
        self.secret = secret
        self.active = bool(
            enabled and re.fullmatch(r"[0-9]{3,20}", terminal) and len(secret) >= 64
        )
        self.lock = asyncio.Lock()
        self.wakeup = asyncio.Event()
        self.db = sqlite3.connect(
            path, isolation_level=None, timeout=5, check_same_thread=False
        )
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("""CREATE TABLE IF NOT EXISTS payments (
            external_id TEXT PRIMARY KEY, res_num TEXT UNIQUE NOT NULL, kind TEXT NOT NULL,
            terminal TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), state TEXT NOT NULL,
            created INTEGER NOT NULL, ref_num TEXT UNIQUE, trace TEXT, verified_at TEXT,
            attempts INTEGER NOT NULL DEFAULT 0, retry_after INTEGER NOT NULL DEFAULT 0
        )""")
        self.db.execute(
            "CREATE INDEX IF NOT EXISTS pending ON payments(state,retry_after)"
        )
        self.db.execute("UPDATE payments SET state='review' WHERE state='starting'")

    def get(self, external):
        return self.db.execute(
            "SELECT * FROM payments WHERE external_id=?", (external,)
        ).fetchone()

    async def bank(self, url, data):
        async with httpx.AsyncClient(
            follow_redirects=False, timeout=14, trust_env=False
        ) as client:
            response = await client.post(url, json=data)
            response.raise_for_status()
            raw = response.json()
            if not isinstance(raw, dict):
                raise TypeError("Invalid bank response")
            return {k.strip(): v for k, v in raw.items()}

    async def start(self, result, kind):
        if not self.active:
            raise HTTPException(503, WAITING)
        external = result["externalId"]
        amount = integer(result["amount"])
        if (
            not amount
            or amount <= 0
            or not re.fullmatch(
                ("ags-" if kind == "booking" else "b2b-") + r"[A-Fa-f0-9-]{36}",
                external,
            )
        ):
            raise HTTPException(409, "شناسه یا مبلغ پرداخت معتبر نیست.")
        res = secrets.token_hex(20)
        now = int(time.time())
        try:
            self.db.execute(
                """INSERT INTO payments(external_id,res_num,kind,terminal,amount,state,created)
                VALUES (?,?,?,?,?,'starting',?)""",
                (external, res, kind, self.terminal, amount, now),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, PENDING) from None
        try:
            raw = await self.bank(
                TOKEN_URL,
                {
                    "Action": "Token",
                    "TerminalId": self.terminal,
                    "Amount": amount,
                    "ResNum": res,
                    "RedirectUrl": self.origin + "/agency-sales/bank/callback",
                    "TxnRandomSessionKey": secrets.token_hex(32),
                    "TokenExpiryInMin": 10,
                },
            )
        except (ValueError, TypeError, httpx.HTTPError):
            self.db.execute(
                "UPDATE payments SET state='review' WHERE res_num=?", (res,)
            )
            raise HTTPException(
                502, "ارتباط با درگاه تکمیل نشد. وضعیت درخواست را بررسی کنید."
            ) from None
        token = raw.get("token")
        if (
            integer(raw.get("status")) != 1
            or not isinstance(token, str)
            or not 1 <= len(token) <= 500
        ):
            self.db.execute(
                "UPDATE payments SET state='declined' WHERE res_num=?", (res,)
            )
            raise HTTPException(502, "درگاه درخواست را نپذیرفت. مبلغی برداشت نشده است.")
        if kind == "booking":
            # Never hand out a bank token until the ERP has pinned every seat.
            try:
                await self.erp.call("pin/" + external, {})
            except HTTPException:
                self.db.execute(
                    "UPDATE payments SET state='review' WHERE res_num=?", (res,)
                )
                raise
        self.db.execute("UPDATE payments SET state='pending' WHERE res_num=?", (res,))
        return {"bankToken": token, "externalId": external}

    def callback(self, fields):
        res = fields.get("ResNum", "")
        row = self.db.execute(
            "SELECT * FROM payments WHERE res_num=?", (res,)
        ).fetchone()
        if not self.active or not row:
            raise HTTPException(404, "پرداخت یافت نشد.")
        if (fields.get("TerminalId") or fields.get("MID")) != row["terminal"] or (
            "Amount" in fields and integer(fields["Amount"]) != row["amount"]
        ):
            raise HTTPException(400, "اطلاعات بازگشت از بانک معتبر نیست.")
        if row["state"] in ("pending", "cancel_reported", "verifying"):
            if fields.get("State") == "OK" and fields.get("Status") == "2":
                ref = fields.get("RefNum")
                if not ref or len(ref) > 100 or row["ref_num"] not in (None, ref):
                    raise HTTPException(409, "مرجع پرداخت معتبر نیست.")
                try:
                    self.db.execute(
                        "UPDATE payments SET state='verifying',ref_num=? WHERE res_num=? AND verified_at IS NULL",
                        (ref, res),
                    )
                except sqlite3.IntegrityError:
                    raise HTTPException(409, "مرجع پرداخت قبلاً ثبت شده است.") from None
                self.wakeup.set()
            elif fields.get("State") == "CanceledByUser" and row["state"] == "pending":
                # Never unpin based on an unsigned browser flag.
                self.db.execute(
                    "UPDATE payments SET state='cancel_reported' WHERE res_num=?",
                    (res,),
                )
        return row["external_id"]

    async def deliver(self, external):
        async with self.lock:
            row = self.get(external)
            if not self.active or not row or self.terminal != row["terminal"]:
                return
            if row["state"] == "verifying":
                check = await self.bank(
                    VERIFY_URL,
                    {"RefNum": row["ref_num"], "TerminalNumber": int(row["terminal"])},
                )
                detail = verified(check, row)
                if not detail:
                    self.db.execute(
                        "UPDATE payments SET state='review' WHERE external_id=?",
                        (external,),
                    )
                    return
                trace = str(
                    detail.get("StraceNo")
                    or detail.get("TraceNo")
                    or detail.get("RRN")
                    or row["ref_num"]
                )[:100]
                self.db.execute(
                    """UPDATE payments SET state='erp_pending',trace=?,verified_at=?,attempts=0,retry_after=0
                                   WHERE external_id=? AND verified_at IS NULL""",
                    (trace, datetime.now(UTC).isoformat(), external),
                )
                row = self.get(external)
            if row["state"] != "erp_pending":
                return
            proof = receipt(self.erp.site, self.secret, row)
            operation = "settle-booking/" if row["kind"] == "booking" else "settle/"
            result = await self.erp.call(operation + external, proof)
            if result.get("paid") is not True:
                raise ValueError("unconfirmed")
            self.db.execute(
                "UPDATE payments SET state='paid' WHERE external_id=?", (external,)
            )

    async def worker(self):
        while self.active:
            self.wakeup.clear()
            due = self.db.execute(
                """SELECT external_id,attempts FROM payments WHERE state IN ('verifying','erp_pending')
                              AND retry_after<=? ORDER BY retry_after LIMIT 10""",
                (int(time.time()),),
            ).fetchall()
            for row in due:
                try:
                    await self.deliver(row["external_id"])
                except (
                    ValueError,
                    TypeError,
                    httpx.HTTPError,
                    HTTPException,
                    sqlite3.Error,
                    KeyError,
                ):
                    retry = int(time.time()) + min(
                        600, 5 * (2 ** min(7, row["attempts"]))
                    )
                    self.db.execute(
                        "UPDATE payments SET attempts=attempts+1,retry_after=? WHERE external_id=?",
                        (retry, row["external_id"]),
                    )
                    logging.getLogger(__name__).warning(
                        "A verified handoff or payment check is pending reconciliation"
                    )
            try:
                await asyncio.wait_for(self.wakeup.wait(), timeout=8)
            except TimeoutError:
                pass
