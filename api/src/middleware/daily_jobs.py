"""Starts the API's own daily jobs off incoming traffic (see services/daily_jobs)."""

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from src.config import settings
from src.services.daily_jobs import maybe_start_daily_jobs
from src.services.mailbox_poll import maybe_start_mailbox_poll
from src.services.quickbooks_payments import maybe_start_quickbooks_payments


class DailyJobsMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if settings.run_daily_jobs:
            maybe_start_daily_jobs()  # in-memory check; the work itself runs in the background
            maybe_start_mailbox_poll()  # IMAP mailboxes have no push; checked every few minutes
            maybe_start_quickbooks_payments()  # payments recorded in QuickBooks, about hourly
        return await call_next(request)
