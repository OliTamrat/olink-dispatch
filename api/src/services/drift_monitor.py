"""Classifier drift monitoring — detects confidence degradation and escalation spikes.

Phase 8 observability: compares last-7-day classifier confidence against the
prior 7-day baseline. Triggers structured log alerts that Cloud Monitoring
can turn into PagerDuty/Slack notifications.
"""

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import structlog
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.session import set_tenant_id

from src.db.models import AgentAction, Carrier

log = structlog.get_logger()


@dataclass
class DriftResult:
    """Result of a single carrier's drift check."""

    drift_detected: bool
    current_mean: float
    baseline_mean: float
    delta: float
    escalation_rate_current: float = 0.0
    escalation_rate_baseline: float = 0.0
    details: str = ""


@dataclass
class DriftReport:
    """Aggregated report across all carriers."""

    carriers_checked: int = 0
    carriers_drifted: int = 0
    results: list[dict] = field(default_factory=list)


async def check_classifier_drift(
    db: AsyncSession,
    carrier_id: uuid.UUID,
) -> DriftResult:
    """Compare last-7-day classifier confidence against the prior 7-day baseline.

    Drift is detected if:
      - Current mean confidence dropped by > 0.05 (5 points) from baseline, OR
      - Escalation rate increased significantly (> 15 percentage points)
    """
    now = datetime.utcnow()
    current_start = now - timedelta(days=7)
    baseline_start = now - timedelta(days=14)
    baseline_end = current_start

    # --- Current period stats ---
    current_conf = await _period_confidence(db, carrier_id, current_start, now)
    current_actions = await _period_action_counts(db, carrier_id, current_start, now)

    # --- Baseline period stats ---
    baseline_conf = await _period_confidence(db, carrier_id, baseline_start, baseline_end)
    baseline_actions = await _period_action_counts(db, carrier_id, baseline_start, baseline_end)

    current_mean = current_conf["mean"]
    baseline_mean = baseline_conf["mean"]
    delta = current_mean - baseline_mean

    # Escalation rates
    current_total = sum(current_actions.values())
    baseline_total = sum(baseline_actions.values())
    current_escalation_rate = (
        current_actions.get("escalated", 0) / current_total if current_total > 0 else 0.0
    )
    baseline_escalation_rate = (
        baseline_actions.get("escalated", 0) / baseline_total if baseline_total > 0 else 0.0
    )

    # Drift detection thresholds
    confidence_drift = delta < -0.05 and baseline_mean > 0  # dropped by more than 5 points
    escalation_spike = (current_escalation_rate - baseline_escalation_rate) > 0.15

    drift_detected = confidence_drift or escalation_spike

    details_parts = []
    if confidence_drift:
        details_parts.append(
            f"Confidence dropped {abs(delta):.3f} "
            f"(baseline {baseline_mean:.3f} -> current {current_mean:.3f})"
        )
    if escalation_spike:
        details_parts.append(
            f"Escalation rate spiked "
            f"({baseline_escalation_rate:.1%} -> {current_escalation_rate:.1%})"
        )

    return DriftResult(
        drift_detected=drift_detected,
        current_mean=current_mean,
        baseline_mean=baseline_mean,
        delta=delta,
        escalation_rate_current=current_escalation_rate,
        escalation_rate_baseline=baseline_escalation_rate,
        details="; ".join(details_parts) if details_parts else "No drift detected",
    )


async def run_drift_check_all(db: AsyncSession) -> DriftReport:
    """Run drift check for all active carriers that have agent_actions."""
    # Phase 7 RLS compatibility: query carriers table (not RLS-protected)
    # to get all carrier IDs, then set tenant context per carrier.
    from src.db.models import Carrier
    result = await db.execute(select(Carrier.id))
    carrier_ids = [row[0] for row in result]

    report = DriftReport(carriers_checked=len(carrier_ids))

    for cid in carrier_ids:
        try:
            # Set RLS context for this carrier's queries
            await set_tenant_id(db, cid)
            drift = await check_classifier_drift(db, cid)
            if drift.drift_detected:
                report.carriers_drifted += 1
                log.warning(
                    "classifier_drift_detected",
                    carrier_id=str(cid),
                    current_mean=round(drift.current_mean, 4),
                    baseline_mean=round(drift.baseline_mean, 4),
                    delta=round(drift.delta, 4),
                    escalation_rate_current=round(drift.escalation_rate_current, 3),
                    escalation_rate_baseline=round(drift.escalation_rate_baseline, 3),
                    details=drift.details,
                )
            report.results.append({
                "carrier_id": str(cid),
                "drift_detected": drift.drift_detected,
                "current_mean": round(drift.current_mean, 4),
                "baseline_mean": round(drift.baseline_mean, 4),
                "delta": round(drift.delta, 4),
                "details": drift.details,
            })
        except Exception as e:
            log.error("drift_check_error", carrier_id=str(cid), error=str(e))
            report.results.append({
                "carrier_id": str(cid),
                "error": str(e),
            })

    return report


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


async def _period_confidence(
    db: AsyncSession,
    carrier_id: uuid.UUID,
    start: datetime,
    end: datetime,
) -> dict:
    """Compute mean and stddev of classifier_confidence for a period."""
    stmt = select(
        func.coalesce(func.avg(AgentAction.classifier_confidence), 0.0).label("mean"),
        func.coalesce(func.stddev(AgentAction.classifier_confidence), 0.0).label("stddev"),
        func.count().label("count"),
    ).where(
        AgentAction.carrier_id == carrier_id,
        AgentAction.created_at >= start,
        AgentAction.created_at < end,
        AgentAction.classifier_confidence.isnot(None),
    )
    result = await db.execute(stmt)
    row = result.one()
    return {
        "mean": float(row.mean),
        "stddev": float(row.stddev),
        "count": int(row.count),
    }


async def _period_action_counts(
    db: AsyncSession,
    carrier_id: uuid.UUID,
    start: datetime,
    end: datetime,
) -> dict[str, int]:
    """Count agent actions by action type for a period."""
    stmt = (
        select(AgentAction.action, func.count().label("cnt"))
        .where(
            AgentAction.carrier_id == carrier_id,
            AgentAction.created_at >= start,
            AgentAction.created_at < end,
        )
        .group_by(AgentAction.action)
    )
    result = await db.execute(stmt)
    return {row.action: row.cnt for row in result}
