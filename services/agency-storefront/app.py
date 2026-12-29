"""Same-origin agency area, installed once per branded website (one Uvicorn process)."""

import asyncio
import contextlib
import json
import os
import re
import time
from collections import defaultdict, deque
from pathlib import Path
from urllib.parse import parse_qsl

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse

from erp import ERP
from payment import WAITING, Payments

SITES = {
    "nss": ("niyayeshseir.ir", "نیایش سیر سحر", "niyayesh.png"),
    "jahan-bastan": ("jahanbastan.ir", "جهان باستان", "jahan-bastan-transparent.png"),
    "ghestiroo": ("ghestiroo.ir", "قسطی‌رو", "ghesati-ro.png"),
}
BASE = Path(__file__).parent
PREFIX = "/agency-sales"
COOKIE = "__Secure-agency_session"
PUBLIC = {"join", "activate", "login", "invitation", "activation-code"}
WRITES = PUBLIC | {"staff", "logout", "quote", "purchase", "topup"}
READS = {"me", "orders", "catalog"}


class Attempts:
    def __init__(self):
        self.by_ip = defaultdict(deque)

    def check(self, ip, action):
        now = time.monotonic()
        if len(self.by_ip) > 8000:
            self.by_ip = defaultdict(
                deque, {k: v for k, v in self.by_ip.items() if v and v[-1] > now - 60}
            )
        history = self.by_ip[(ip, action)]
        while history and history[0] <= now - 60:
            history.popleft()
        if len(history) >= (
            {
                "join": 5,
                "login": 15,
                "activate": 12,
                "activation-code": 6,
                "purchase": 12,
                "topup": 10,
            }.get(action, 90)
        ):
            raise HTTPException(
                429, "تعداد درخواست‌ها زیاد است. یک دقیقه دیگر تلاش کنید."
            )
        history.append(now)


async def read(request, limit=128 * 1024):
    buf = bytearray()
    async for data in request.stream():
        if len(buf) + len(data) > limit:
            raise HTTPException(413, "درخواست بیش از حد بزرگ است.")
        buf.extend(data)
    return bytes(buf)


def create_app(erp, payments, assets):
    site = erp.site
    host, title, logo = SITES[site]
    origin = "https://" + host
    attempts = Attempts()

    @contextlib.asynccontextmanager
    async def lifespan(app):
        task = asyncio.create_task(payments.worker())
        yield
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
        payments.db.close()
        await erp.close()

    app = FastAPI(
        lifespan=lifespan,
        openapi_url=None,
        docs_url=None,
        redoc_url=None,
        redirect_slashes=False,
    )

    @app.middleware("http")
    async def secure(request, next_handler):
        header = request.headers.get("host", "").lower().split(":")[0]
        if header != host:
            if (
                header
                in {
                    "www." + host,
                    *(
                        ["niyayeshseir.com", "www.niyayeshseir.com"]
                        if site == "nss"
                        else []
                    ),
                }
                and request.method == "GET"
            ):
                return RedirectResponse(origin + PREFIX, 307)
            return JSONResponse({"detail": "وب‌سایت معتبر نیست."}, 421)
        response = await next_handler(request)
        response.headers.update(
            {
                # SEP checks the merchant origin. Never send paths or activation data.
                "Referrer-Policy": (
                    "origin"
                    if payments.active and request.url.path.rstrip("/") == PREFIX
                    else "no-referrer"
                ),
                "X-Robots-Tag": "noindex, nofollow, noarchive",
                "X-Content-Type-Options": "nosniff",
                "X-Frame-Options": "DENY",
                "Cache-Control": "private, no-store",
                "Content-Security-Policy": "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self' https://sep.shaparak.ir; connect-src 'self'",
            }
        )
        return response

    @app.get(PREFIX)
    @app.get(PREFIX + "/")
    async def page():
        content = (BASE / "static/index.html").read_text(encoding="utf-8")
        return HTMLResponse(
            content.replace("%SITE%", site)
            .replace("%TITLE%", title)
            .replace("%BANK%", "live" if payments.active else "waiting")
        )

    @app.get(PREFIX + "/assets/{name}")
    async def asset(name: str):
        if name == "logo.png":
            return FileResponse(assets / "brand" / logo)
        if name in {
            "vazirmatn-arabic-wght-normal.woff2",
            "vazirmatn-latin-wght-normal.woff2",
        }:
            return FileResponse(assets / "fonts" / name)
        if name in {"app.css", "app.js", "booking.js", "ui.js"}:
            return FileResponse(BASE / "static" / name)
        raise HTTPException(404)

    @app.api_route(PREFIX + "/api/{action}", methods=["GET", "POST"])
    async def api(action: str, request: Request):
        if action not in (READS if request.method == "GET" else WRITES):
            raise HTTPException(404)
        attempts.check(request.client.host if request.client else "-", action)
        body = None
        if request.method == "POST":
            if (
                request.headers.getlist("origin") != [origin]
                or request.headers.get("x-agency-site") != "1"
                or request.headers.get("content-type", "").split(";")[0]
                != "application/json"
            ):
                raise HTTPException(403, "مبدأ درخواست معتبر نیست.")
            try:
                body = json.loads(await read(request))
                if not isinstance(body, dict):
                    raise TypeError("Expected object")
            except (UnicodeDecodeError, ValueError, TypeError, RecursionError):
                raise HTTPException(400, "اطلاعات ارسالی معتبر نیست.") from None
        token = request.cookies.get(COOKIE, "")
        if action not in PUBLIC and not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
            raise HTTPException(401, "لطفاً دوباره وارد شوید.")
        direct = action == "purchase" and body.get("payment") == "DIRECT"
        if (direct or action == "topup") and not payments.active:
            raise HTTPException(503, WAITING)
        if action == "logout":
            try:
                await erp.call(action, body, token)
            except HTTPException:
                # A stale session or an ERP outage must not keep this device signed in.
                pass
            response = JSONResponse({"ok": True})
            response.delete_cookie(
                COOKIE, path=PREFIX, secure=True, httponly=True, samesite="lax"
            )
            return response
        result = await erp.call(action, body, None if action in PUBLIC else token)
        if action in {"login", "activate"}:
            session = result.get("token")
            if not isinstance(session, str) or not re.fullmatch(
                r"[A-Za-z0-9_-]{43}", session
            ):
                raise HTTPException(503, "ورود تأیید نشد.")
            response = JSONResponse({"ok": True})
            response.set_cookie(
                COOKIE,
                session,
                secure=True,
                httponly=True,
                samesite="lax",
                path=PREFIX,
                max_age=28800,
            )
            return response
        if action == "topup" or (direct and not result.get("paid")):
            return await payments.start(result, "booking" if direct else "topup")
        if action == "orders":
            for item in result:
                if item["status"] != "PENDING":
                    continue
                stored = payments.get(item["externalId"])
                if stored:
                    item["bankState"] = stored["state"]
        return result

    @app.api_route(PREFIX + "/bank/callback", methods=["POST", "GET"])
    async def callback(request: Request):
        if request.method == "POST":
            if (
                request.headers.get("content-type", "").split(";")[0]
                != "application/x-www-form-urlencoded"
            ):
                raise HTTPException(400)
            try:
                pairs = parse_qsl(
                    (await read(request, 16384)).decode(), max_num_fields=40
                )
            except ValueError:
                raise HTTPException(400) from None
        else:
            pairs = request.query_params.multi_items()
        if len(dict(pairs)) != len(pairs):
            raise HTTPException(400)
        payments.callback(dict(pairs))
        return RedirectResponse(origin + PREFIX + "#orders", 303)

    return app


def production():
    os.umask(0o077)
    site = os.environ["AGENCY_SITE"]
    origin = "https://" + SITES[site][0]
    erp = ERP(
        os.environ["ERP_API_URL"],
        os.environ["ERP_USERNAME"],
        os.environ["ERP_PASSWORD"],
        site,
    )
    payments = Payments(
        "/state/gateway.sqlite",
        erp,
        origin,
        os.getenv("SAMAN_TERMINAL_ID", ""),
        os.getenv("ERP_GATEWAY_RECEIPT_KEY", ""),
        os.getenv("SAMAN_ENABLED", "").lower() == "true",
    )
    return create_app(erp, payments, Path("/assets"))
