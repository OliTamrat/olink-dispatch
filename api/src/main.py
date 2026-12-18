from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.middleware.daily_jobs import DailyJobsMiddleware
from src.middleware.logging import TraceLoggingMiddleware
from src.routes import (
    accounting_api,
    auth_api,
    billing_api,
    branding_api,
    brokers_api,
    cron_api,
    driver_api,
    eld_api,
    fleet_api,
    gmail_oauth,
    gmail_watch,
    ifta_api,
    invoices_api,
    load_changes_api,
    loadboards_api,
    mailbox_api,
    operator_api,
    owner_api,
    rate_cons_api,
    sse_api,
    staff_pay_api,
    team_api,
    webhooks_gmail,
    webhooks_stripe,
    webhooks_twilio,
)

# Phase A "Find Loads" — optional until load_search_api.py is committed.
# main referenced this module before it landed in git, which crashed startup;
# guard it so the API boots and wires Find Loads automatically once present.
try:
    from src.routes import load_search_api
except ImportError:
    load_search_api = None

log = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    log.info("olink_dispatch_starting")
    yield
    log.info("olink_dispatch_stopping")


app = FastAPI(
    title="Olink Dispatch API",
    version="0.1.0",
    description="Multi-agent dispatch assistant for small US trucking fleets.",
    lifespan=lifespan,
)

# Most dashboard traffic goes through the Next.js proxy route and never sees
# CORS. The SSE stream is the exception: it is an EventSource opened straight
# from the browser, so the production domain has to be listed here or real-time
# push is silently blocked — which it was, because it never had been.
#
# `allow_origins` is an exact-match list. "https://*.vercel.app" matched nothing:
# CORSMiddleware does no globbing, so preview deployments were failing too. The
# pattern belongs in allow_origin_regex.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:3001",
        "https://dispatch.olinkgo.us",
        "https://olinkgo.us",
        "https://www.olinkgo.us",
        "https://driver.olinkgo.us",
        "https://operator-dashboard-dun.vercel.app",
    ],
    # Vercel preview deployments, which get a fresh hostname every build.
    allow_origin_regex=r"https://[a-z0-9-]+\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Phase 8: Per-request trace_id binding + timing (added AFTER CORS so it runs inside)
app.add_middleware(TraceLoggingMiddleware)

# The daily subscription sweep runs off traffic, once per day across all copies (ADR-0018).
app.add_middleware(DailyJobsMiddleware)

app.include_router(auth_api.router, prefix="/auth", tags=["auth"])
app.include_router(team_api.public_router, prefix="/auth", tags=["team"])
app.include_router(billing_api.router, prefix="/billing", tags=["billing"])
app.include_router(webhooks_gmail.router, prefix="/webhooks", tags=["webhooks"])
app.include_router(webhooks_twilio.router, prefix="/webhooks", tags=["webhooks"])
app.include_router(webhooks_stripe.router, prefix="/webhooks", tags=["webhooks"])
app.include_router(gmail_oauth.router, prefix="/gmail", tags=["gmail-oauth"])
app.include_router(gmail_watch.router, prefix="/gmail", tags=["gmail-watch"])
app.include_router(driver_api.router, prefix="/driver", tags=["driver"])
app.include_router(operator_api.router, prefix="/operator", tags=["operator"])
app.include_router(team_api.router, prefix="/operator", tags=["team"])
app.include_router(fleet_api.router, prefix="/operator", tags=["fleet"])
app.include_router(load_changes_api.router, prefix="/operator", tags=["loads"])
app.include_router(invoices_api.router, prefix="/operator", tags=["invoices"])
app.include_router(brokers_api.router, prefix="/operator", tags=["brokers"])
app.include_router(owner_api.router, prefix="/operator", tags=["owner"])
app.include_router(rate_cons_api.router, prefix="/operator", tags=["rate-cons"])
app.include_router(staff_pay_api.router, prefix="/operator", tags=["staff-pay"])
app.include_router(ifta_api.router, prefix="/operator", tags=["ifta"])
app.include_router(eld_api.router, prefix="/operator", tags=["eld"])
app.include_router(mailbox_api.router, prefix="/operator", tags=["mailbox"])
app.include_router(accounting_api.router, prefix="/operator", tags=["accounting"])
app.include_router(loadboards_api.router, prefix="/operator", tags=["load-boards"])
app.include_router(branding_api.router, prefix="/operator", tags=["branding"])
app.include_router(sse_api.router, prefix="/operator", tags=["sse"])
app.include_router(cron_api.router, prefix="/cron", tags=["cron"])
if load_search_api is not None:
    app.include_router(load_search_api.router, prefix="/operator", tags=["load-search"])
else:
    log.warning("load_search_api_unavailable", reason="module not committed; Find Loads disabled")


@app.get("/", tags=["health"], include_in_schema=False)
async def root() -> dict[str, str]:
    return {"status": "ok", "service": "olink-dispatch-api", "docs": "/docs"}


@app.get("/healthz", tags=["health"])
@app.get("/health", tags=["health"])
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "olink-dispatch-api"}
