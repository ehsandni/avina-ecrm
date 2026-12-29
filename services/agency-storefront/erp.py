"""A single, fixed website integration identity. Never proxy arbitrary ERP paths."""

import asyncio
import re
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException


class ERP:
    def __init__(self, base: str, user: str, password: str, site: str, transport=None):
        url = urlsplit(base)
        if (
            url.scheme != "https"
            or not url.hostname
            or url.username
            or url.password
            or url.query
            or url.fragment
            or not user
            or not password
        ):
            raise RuntimeError("Agency website ERP binding is incomplete")
        self.site = site
        self.credentials = {"username": user, "password": password}
        self.client = httpx.AsyncClient(
            base_url=base.rstrip("/") + "/",
            follow_redirects=False,
            transport=transport,
            timeout=httpx.Timeout(50, connect=8),
            trust_env=False,
            headers={"x-nora-site-commerce": "1", "Accept": "application/json"},
        )
        self.lock = asyncio.Lock()

    async def close(self):
        await self.client.aclose()

    async def authenticate(self, previous=None):
        async with self.lock:
            current = self.client.cookies.get("nora_access")
            if current and current != previous:
                return
            if self.client.cookies.get("nora_refresh"):
                renewed = await self.client.post("iam/auth/refresh")
                if renewed.status_code == 200 and self.client.cookies.get(
                    "nora_access"
                ):
                    return
            logged_in = await self.client.post("iam/auth/login", json=self.credentials)
            if logged_in.status_code != 200 or not self.client.cookies.get(
                "nora_access"
            ):
                raise HTTPException(503, "ارتباط با سامانه فروش برقرار نشد.")

    async def call(self, operation, body=None, token=None):
        reads = {"me", "orders", "catalog"}
        if operation not in reads | {
            "join",
            "activate",
            "invitation",
            "activation-code",
            "login",
            "staff",
            "logout",
            "quote",
            "topup",
            "purchase",
        } and not re.fullmatch(
            r"(?:settle|pin|fail|settle-booking)/(?:ags|b2b)-[0-9a-fA-F-]{36}",
            operation,
        ):
            raise ValueError("Unknown agency operation")
        path = f"sales/site-commerce/v1/{self.site}/agency-sales/{operation}"
        headers = {"x-agency-session": token} if token else {}
        options = {} if operation in reads else {"json": body or {}}
        try:
            if not self.client.cookies.get("nora_access"):
                await self.authenticate()
            previous = self.client.cookies.get("nora_access")
            for attempt in range(2):
                response = await self.client.request(
                    "GET" if operation in reads else "POST",
                    path,
                    headers=headers,
                    **options,
                )
                if response.status_code != 401 or attempt:
                    break
                # A rejected agency password/session must never be attempted twice.
                if "مشخصات ورود" in str(response.json()):
                    break
                await self.authenticate(previous)
            if len(response.content) > 5 * 1024 * 1024:
                raise ValueError()
            raw = response.json()
        except (ValueError, httpx.HTTPError):
            raise HTTPException(
                503,
                "ارتباط با فروش برقرار نشد. پیش از پرداخت مجدد سوابق خرید را بررسی کنید.",
            ) from None
        if not response.is_success:
            if response.status_code >= 500 and operation == "activation-code":
                raise HTTPException(
                    503, "ارسال کد ورود انجام نشد. یک دقیقه دیگر تلاش کنید."
                )
            code = (
                response.status_code
                if response.status_code in {400, 401, 403, 404, 409, 422, 429}
                else 503
            )
            error = raw.get("error", raw) if isinstance(raw, dict) else {}
            message = error.get("message") if isinstance(error, dict) else None
            if (
                code == 503
                or not isinstance(message, str)
                or not re.search(r"[\u0600-\u06ff]", message)
            ):
                message = (
                    "وضعیت درخواست را در سوابق بررسی کنید."
                    if code == 503
                    else "درخواست قابل انجام نیست."
                )
            raise HTTPException(code, message[:400])
        if not isinstance(raw, (dict, list)):
            raise HTTPException(503, "پاسخ سرویس معتبر نیست.")
        return raw
