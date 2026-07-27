"""Cron endpoints for background observability jobs.

Phase 8 observability: drift monitoring + cost spike detection.
Protected by X-Cron-Secret header, same pattern as gmail_watch.py.
"""

import hmac
from typing import Any

import structlog
from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from sqlalchemy import select

from src.db.models import Carrier, Driver
from src.db.session import get_db
from src.services.billing import run_subscription_expiry_check
from src.services.cost_monitor import run_cost_check_all
from src.services.drift_monitor import run_drift_check_all

log = structlog.get_logger()
router = APIRouter()


def _require_cron_secret(provided: str) -> None:
    """Constant-time X-Cron-Secret check that fails closed on an unset secret."""
    expected = settings.cron_secret
    if not expected or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=403, detail="Invalid cron secret")


@router.post("/drift-check")
async def drift_check(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Run classifier drift + cost spike checks for all active carriers.

    Called by Cloud Scheduler (daily or hourly).
    Requires header X-Cron-Secret: <settings.cron_secret>.

    Structured log events emitted on detection:
      - classifier_drift_detected  (triggers Cloud Monitoring alert)
      - cost_spike_detected        (triggers Cloud Monitoring alert)
    """
    _require_cron_secret(x_cron_secret)

    log.info("drift_check_started")

    # Task 3: Classifier drift
    drift_report = await run_drift_check_all(db)

    # Task 4: Cost spike
    cost_report = await run_cost_check_all(db)

    log.info(
        "drift_check_completed",
        carriers_checked=drift_report.carriers_checked,
        carriers_drifted=drift_report.carriers_drifted,
        cost_spikes=cost_report.spikes_detected,
    )

    return {
        "status": "ok",
        "drift": {
            "carriers_checked": drift_report.carriers_checked,
            "carriers_drifted": drift_report.carriers_drifted,
            "results": drift_report.results,
        },
        "cost": {
            "carriers_checked": cost_report.carriers_checked,
            "spikes_detected": cost_report.spikes_detected,
            "alerts": cost_report.alerts,
        },
    }


@router.post("/subscriptions/expire-check")
async def subscription_expire_check(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Flip carriers past their paid period end to past_due, and email them to renew.

    Called by Cloud Scheduler (monthly; idempotent so daily is fine too).
    Requires header X-Cron-Secret: <settings.cron_secret>.

    Suggested Cloud Scheduler job:
      curl -X POST <api-url>/cron/subscriptions/expire-check \\
        -H "X-Cron-Secret: <secret>" -H "Content-Length: 0"
    """
    _require_cron_secret(x_cron_secret)

    result = await run_subscription_expiry_check(db)
    return {"status": "ok", **result}


@router.post("/seed-review-driver")
async def seed_review_driver(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Create the App Store review demo driver (idempotent).

    Uses Nehm Trucking carrier. Phone +15005550006 with fixed OTP 482926.
    Call once after deploy:
      curl -X POST <api-url>/cron/seed-review-driver \
        -H "X-Cron-Secret: <secret>" -H "Content-Length: 0"
    """
    _require_cron_secret(x_cron_secret)

    REVIEW_PHONE = "+15005550006"

    # Check if already exists
    existing = await db.execute(select(Driver).where(Driver.phone == REVIEW_PHONE))
    if existing.scalar_one_or_none():
        return {"status": "ok", "message": "Review driver already exists"}

    # Find Nehm Trucking carrier
    carrier_result = await db.execute(
        select(Carrier).where(Carrier.contact_email == "nehmtrucking@gmail.com")
    )
    carrier = carrier_result.scalar_one_or_none()
    if not carrier:
        raise HTTPException(status_code=404, detail="Nehm Trucking carrier not found")

    driver = Driver(
        carrier_id=carrier.id,
        full_name="App Review",
        phone=REVIEW_PHONE,
        status="available",
        preferred_language="en",
    )
    db.add(driver)
    await db.commit()

    log.info("review_driver_seeded", driver_id=str(driver.id), carrier_id=str(carrier.id))
    return {"status": "ok", "message": "Review driver created", "driver_id": str(driver.id)}
