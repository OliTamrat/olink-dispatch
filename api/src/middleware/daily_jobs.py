"""Starts the API's own daily jobs off incoming traffic (see services/daily_jobs)."""

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from src.config import settings
from src.services.daily_jobs import maybe_start_daily_jobs


class DailyJobsMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        if settings.run_daily_jobs:
            maybe_start_daily_jobs()  # in-memory check; the work itself runs in the background
        return await call_next(request)
