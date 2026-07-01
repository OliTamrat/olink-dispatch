"""Tenant ROI metrics — compute, store, and summarise daily agent action rollups.

Phase 5 trust hardening: ROI instrumentation for case study + operator dashboard.
"""

import statistics
import uuid
from datetime import date, datetime, timedelta

import structlog
from sqlalchemy import Date, and_, case, cast, func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import (
    AgentAction,
    ApprovalQueue,
    Carrier,
    EmailThread,
    Load,
    NotificationLog,
    TenantMetricsDaily,
)

log = structlog.get_logger()

# Estimated cost per SMS segment (Twilio US pricing)
_SMS_COST_PER_SEGMENT = 0.0079


async def compute_daily_metrics(
    db: AsyncSession,
    carrier_id: uuid.UUID,
    target_date: date,
) -> TenantMetricsDaily:
    """Query agent_actions for a single day and upsert the rollup row."""

    day_start = datetime(target_date.year, target_date.month, target_date.day, 0, 0, 0)
    day_end = datetime(target_date.year, target_date.month, target_date.day, 23, 59, 59)

    # --- Agent action counts by action type ---
    action_counts_stmt = (
        select(
            AgentAction.action,
            func.count().label("cnt"),
        )
        .where(
            AgentAction.carrier_id == carrier_id,
            AgentAction.created_at >= day_start,
            AgentAction.created_at <= day_end,
        )
        .group_by(AgentAction.action)
    )
    result = await db.execute(action_counts_stmt)
    counts: dict[str, int] = {row.action: row.cnt for row in result}

    emails_auto_replied = counts.get("auto_reply", 0)
    emails_drafted = counts.get("drafted", 0)
    emails_escalated = counts.get("escalated", 0)
    emails_suppressed = counts.get("suppressed", 0)
    emails_processed = emails_auto_replied + emails_drafted + emails_escalated + emails_suppressed

    auto_reply_rate = (
        emails_auto_replied / emails_processed if emails_processed > 0 else None
    )

    # --- Latency percentiles (from agent_actions) ---
    latency_stmt = (
        select(AgentAction.latency_ms)
        .where(
            AgentAction.carrier_id == carrier_id,
            AgentAction.created_at >= day_start,
            AgentAction.created_at <= day_end,
            AgentAction.latency_ms.isnot(None),
        )
    )
    lat_result = await db.execute(latency_stmt)
    latencies = [row.latency_ms for row in lat_result]
    median_latency = int(statistics.median(latencies)) if latencies else None

    # --- LLM cost ---
    cost_stmt = (
        select(func.coalesce(func.sum(AgentAction.llm_cost_usd), 0.0))
        .where(
            AgentAction.carrier_id == carrier_id,
            AgentAction.created_at >= day_start,
            AgentAction.created_at <= day_end,
        )
    )
    cost_result = await db.execute(cost_stmt)
    total_llm_cost = float(cost_result.scalar_one())

    # --- Approval decisions for the day ---
    approval_stmt = (
        select(
            ApprovalQueue.decision,
            func.count().label("cnt"),
        )
        .join(EmailThread, ApprovalQueue.thread_id == EmailThread.id)
        .where(
            EmailThread.carrier_id == carrier_id,
            ApprovalQueue.decided_at >= day_start,
            ApprovalQueue.decided_at <= day_end,
            ApprovalQueue.decision.isnot(None),
        )
        .group_by(ApprovalQueue.decision)
    )
    approval_result = await db.execute(approval_stmt)
    approval_counts: dict[str, int] = {row.decision: row.cnt for row in approval_result}

    drafts_approved = approval_counts.get("approve", 0)
    drafts_edited = approval_counts.get("edit", 0)
    drafts_rejected = approval_counts.get("reject", 0)

    # --- Loads booked (status changed to booked/dispatched on this day) ---
    loads_stmt = (
        select(func.count())
        .select_from(Load)
        .where(
            Load.carrier_id == carrier_id,
            Load.status.in_(["booked", "dispatched", "at_pickup", "picked_up", "in_transit", "at_delivery", "delivered"]),
            cast(Load.updated_at, Date) == target_date,
        )
    )
    loads_result = await db.execute(loads_stmt)
    loads_booked = loads_result.scalar_one()

    # --- SMS count from notification_log ---
    sms_stmt = (
        select(func.count())
        .select_from(NotificationLog)
        .where(
            NotificationLog.carrier_id == carrier_id,
            NotificationLog.channel == "sms",
            NotificationLog.sent_at >= day_start,
            NotificationLog.sent_at <= day_end,
        )
    )
    sms_result = await db.execute(sms_stmt)
    total_sms_count = sms_result.scalar_one()
    total_sms_cost = total_sms_count * _SMS_COST_PER_SEGMENT

    # --- Upsert into tenant_metrics_daily ---
    values = {
        "carrier_id": carrier_id,
        "date": target_date,
        "emails_processed": emails_processed,
        "emails_auto_replied": emails_auto_replied,
        "emails_drafted": emails_drafted,
        "emails_escalated": emails_escalated,
        "emails_suppressed": emails_suppressed,
        "auto_reply_rate": auto_reply_rate,
        "median_reply_latency_ms": median_latency,
        "drafts_approved": drafts_approved,
        "drafts_edited": drafts_edited,
        "drafts_rejected": drafts_rejected,
        "loads_booked": loads_booked,
        "total_llm_cost_usd": total_llm_cost,
        "total_sms_count": total_sms_count,
        "total_sms_cost_usd": total_sms_cost,
    }

    insert_stmt = pg_insert(TenantMetricsDaily).values(**values)
    upsert_stmt = insert_stmt.on_conflict_do_update(
        constraint="uq_tenant_metrics_carrier_date",
        set_={k: v for k, v in values.items() if k not in ("carrier_id", "date")},
    )
    await db.execute(upsert_stmt)
    await db.commit()

    # Fetch the upserted row
    row_result = await db.execute(
        select(TenantMetricsDaily).where(
            TenantMetricsDaily.carrier_id == carrier_id,
            TenantMetricsDaily.date == target_date,
        )
    )
    row = row_result.scalar_one()

    log.info(
        "daily_metrics_computed",
        carrier_id=str(carrier_id),
        date=str(target_date),
        emails_processed=emails_processed,
    )
    return row


async def compute_metrics_range(
    db: AsyncSession,
    carrier_id: uuid.UUID,
    start_date: date,
    end_date: date,
) -> list[TenantMetricsDaily]:
    """Compute daily metrics for each day in [start_date, end_date]."""
    results: list[TenantMetricsDaily] = []
    current = start_date
    while current <= end_date:
        row = await compute_daily_metrics(db, carrier_id, current)
        results.append(row)
        current += timedelta(days=1)
    return results


async def get_metrics_summary(
    db: AsyncSession,
    carrier_id: uuid.UUID,
    start_date: date,
    end_date: date,
) -> dict:
    """Aggregate daily metrics into a period summary with totals, averages, and ROI."""

    stmt = (
        select(TenantMetricsDaily)
        .where(
            TenantMetricsDaily.carrier_id == carrier_id,
            TenantMetricsDaily.date >= start_date,
            TenantMetricsDaily.date <= end_date,
        )
        .order_by(TenantMetricsDaily.date)
    )
    result = await db.execute(stmt)
    rows = result.scalars().all()

    # Email totals
    total_processed = sum(r.emails_processed for r in rows)
    total_auto_replied = sum(r.emails_auto_replied for r in rows)
    total_drafted = sum(r.emails_drafted for r in rows)
    total_escalated = sum(r.emails_escalated for r in rows)
    total_suppressed = sum(r.emails_suppressed for r in rows)
    auto_reply_rate = (
        total_auto_replied / total_processed if total_processed > 0 else 0.0
    )

    # Latency stats
    latencies = [r.median_reply_latency_ms for r in rows if r.median_reply_latency_ms is not None]
    median_latency = int(statistics.median(latencies)) if latencies else 0
    avg_latency = int(statistics.mean(latencies)) if latencies else 0
    p95_latency = (
        int(sorted(latencies)[int(len(latencies) * 0.95)]) if len(latencies) > 1 else (latencies[0] if latencies else 0)
    )

    # Approval stats
    total_approved = sum(r.drafts_approved for r in rows)
    total_edited = sum(r.drafts_edited for r in rows)
    total_rejected = sum(r.drafts_rejected for r in rows)
    total_drafts = total_approved + total_edited + total_rejected
    approval_rate = total_approved / total_drafts if total_drafts > 0 else 0.0

    # Loads
    total_loads_booked = sum(r.loads_booked for r in rows)

    # Revenue from loads in this period
    revenue_stmt = (
        select(func.coalesce(func.sum(Load.rate), 0))
        .where(
            Load.carrier_id == carrier_id,
            Load.status.in_(["delivered", "in_transit", "at_delivery"]),
            cast(Load.updated_at, Date) >= start_date,
            cast(Load.updated_at, Date) <= end_date,
        )
    )
    revenue_result = await db.execute(revenue_stmt)
    total_revenue = float(revenue_result.scalar_one())

    # Cost
    total_llm_cost = sum(r.total_llm_cost_usd for r in rows)
    total_sms_cost = sum(r.total_sms_cost_usd for r in rows)
    total_cogs = total_llm_cost + total_sms_cost
    cost_per_email = total_cogs / total_processed if total_processed > 0 else 0.0

    # ROI — fetch carrier baselines
    carrier_result = await db.execute(
        select(Carrier).where(Carrier.id == carrier_id)
    )
    carrier = carrier_result.scalar_one_or_none()

    # Calculate hours saved
    num_weeks = max((end_date - start_date).days / 7.0, 1.0)
    manual_baseline = carrier.weekly_dispatch_hours if carrier and carrier.weekly_dispatch_hours else 25.0

    # Estimate automated hours: assume each processed email saves ~5 minutes of manual work
    # For auto-replied emails it saves the full manual reply time
    manual_reply_min = carrier.manual_reply_latency_min if carrier and carrier.manual_reply_latency_min else 5.0
    hours_saved_total = (total_auto_replied * manual_reply_min + total_drafted * (manual_reply_min * 0.5)) / 60.0
    automated_hours_per_week = max(manual_baseline - (hours_saved_total / num_weeks), 0.0)

    return {
        "period": {
            "start": start_date.isoformat(),
            "end": end_date.isoformat(),
        },
        "emails": {
            "total_processed": total_processed,
            "auto_replied": total_auto_replied,
            "drafted": total_drafted,
            "escalated": total_escalated,
            "suppressed": total_suppressed,
            "auto_reply_rate": round(auto_reply_rate, 3),
        },
        "performance": {
            "median_reply_latency_ms": median_latency,
            "avg_reply_latency_ms": avg_latency,
            "p95_reply_latency_ms": p95_latency,
        },
        "approvals": {
            "total_drafts": total_drafts,
            "approved": total_approved,
            "edited": total_edited,
            "rejected": total_rejected,
            "approval_rate": round(approval_rate, 3),
        },
        "loads": {
            "booked_from_ai": total_loads_booked,
            "total_revenue": round(total_revenue, 2),
        },
        "cost": {
            "total_llm_cost_usd": round(total_llm_cost, 4),
            "total_sms_cost_usd": round(total_sms_cost, 4),
            "total_cogs_usd": round(total_cogs, 4),
            "cost_per_email_usd": round(cost_per_email, 4),
            # Phase 8: per-day cost breakdown for cost dashboard
            "daily": [
                {
                    "date": r.date.isoformat(),
                    "llm_cost_usd": round(r.total_llm_cost_usd, 4),
                    "sms_cost_usd": round(r.total_sms_cost_usd, 4),
                    "total_cost_usd": round(r.total_llm_cost_usd + r.total_sms_cost_usd, 4),
                }
                for r in rows
            ],
        },
        "roi": {
            "hours_saved": round(hours_saved_total, 1),
            "manual_baseline_hours_per_week": manual_baseline,
            "automated_hours_per_week": round(automated_hours_per_week, 1),
        },
    }
