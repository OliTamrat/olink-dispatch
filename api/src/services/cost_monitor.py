"""Cost spike monitoring — detects daily cost anomalies against rolling average.

Phase 8 observability: compares yesterday's LLM + SMS spend against the
7-day rolling average. If yesterday > 2x the average, raises a structured
log alert for Cloud Monitoring.
"""

import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta

import structlog
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.session import set_tenant_id

from src.db.models import AgentAction, Carrier, TenantMetricsDaily

log = structlog.get_logger()


@dataclass
class CostAlert:
    """Details of a cost spike for one carrier."""

    carrier_id: str
    yesterday_cost: float
    rolling_avg: float
    ratio: float
    details: str


@dataclass
class CostReport:
    """Aggregated cost check results."""

    carriers_checked: int = 0
    spikes_detected: int = 0
    alerts: list[dict] = field(default_factory=list)


async def check_cost_spike(
    db: AsyncSession,
    carrier_id: uuid.UUID,
) -> CostAlert | None:
    """Compare yesterday's total cost against 7-day rolling average.

    Returns CostAlert if yesterday > 2x the rolling average, else None.
    """
    today = date.today()
    yesterday = today - timedelta(days=1)
    rolling_start = today - timedelta(days=8)  # 7 days before yesterday
    rolling_end = today - timedelta(days=1)    # up to and including yesterday

    # Yesterday's cost
    yesterday_stmt = select(
        func.coalesce(TenantMetricsDaily.total_llm_cost_usd, 0.0).label("llm"),
        func.coalesce(TenantMetricsDaily.total_sms_cost_usd, 0.0).label("sms"),
    ).where(
        TenantMetricsDaily.carrier_id == carrier_id,
        TenantMetricsDaily.date == yesterday,
    )
    yesterday_result = await db.execute(yesterday_stmt)
    yesterday_row = yesterday_result.one_or_none()

    if yesterday_row is None:
        return None

    yesterday_cost = float(yesterday_row.llm) + float(yesterday_row.sms)

    # 7-day rolling average (excluding yesterday to get a true baseline)
    rolling_stmt = select(
        func.coalesce(
            func.avg(TenantMetricsDaily.total_llm_cost_usd + TenantMetricsDaily.total_sms_cost_usd),
            0.0,
        ).label("avg_cost"),
        func.count().label("days"),
    ).where(
        TenantMetricsDaily.carrier_id == carrier_id,
        TenantMetricsDaily.date >= rolling_start,
        TenantMetricsDaily.date < yesterday,  # exclude yesterday itself
    )
    rolling_result = await db.execute(rolling_stmt)
    rolling_row = rolling_result.one()
    rolling_avg = float(rolling_row.avg_cost)
    days_in_avg = int(rolling_row.days)

    # Need at least 3 days of data to make a meaningful comparison
    if days_in_avg < 3:
        return None

    # Avoid division by zero for carriers with near-zero baseline
    if rolling_avg < 0.001:
        # If baseline is essentially zero but yesterday had real spend, flag it
        if yesterday_cost > 0.10:  # more than 10 cents
            return CostAlert(
                carrier_id=str(carrier_id),
                yesterday_cost=round(yesterday_cost, 4),
                rolling_avg=round(rolling_avg, 4),
                ratio=float("inf"),
                details=f"Cost spike from near-zero baseline: ${yesterday_cost:.4f} yesterday vs ${rolling_avg:.4f} avg",
            )
        return None

    ratio = yesterday_cost / rolling_avg

    if ratio > 2.0:
        return CostAlert(
            carrier_id=str(carrier_id),
            yesterday_cost=round(yesterday_cost, 4),
            rolling_avg=round(rolling_avg, 4),
            ratio=round(ratio, 2),
            details=f"Yesterday ${yesterday_cost:.4f} is {ratio:.1f}x the 7-day avg ${rolling_avg:.4f}",
        )

    return None


async def run_cost_check_all(db: AsyncSession) -> CostReport:
    """Run cost spike check for all carriers with recent metrics."""
    # Phase 7 RLS compatibility: query carriers table (not RLS-protected)
    # to get all carrier IDs, then set tenant context per carrier.
    from src.db.models import Carrier
    result = await db.execute(select(Carrier.id))
    carrier_ids = [row[0] for row in result]

    report = CostReport(carriers_checked=len(carrier_ids))

    for cid in carrier_ids:
        try:
            # Set RLS context for this carrier's queries
            await set_tenant_id(db, cid)
            alert = await check_cost_spike(db, cid)
            if alert is not None:
                report.spikes_detected += 1
                log.warning(
                    "cost_spike_detected",
                    carrier_id=alert.carrier_id,
                    yesterday_cost=alert.yesterday_cost,
                    rolling_avg=alert.rolling_avg,
                    ratio=alert.ratio,
                    details=alert.details,
                )
                report.alerts.append({
                    "carrier_id": alert.carrier_id,
                    "yesterday_cost": alert.yesterday_cost,
                    "rolling_avg": alert.rolling_avg,
                    "ratio": alert.ratio,
                    "details": alert.details,
                })
        except Exception as e:
            log.error("cost_check_error", carrier_id=str(cid), error=str(e))

    return report
