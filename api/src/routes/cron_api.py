"""Cron endpoints for background observability jobs.

Phase 8 observability: drift monitoring + cost spike detection.
Protected by X-Cron-Secret header, same pattern as gmail_watch.py.
"""

import hmac
from datetime import timedelta
from decimal import Decimal
from typing import Any

import structlog
from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from sqlalchemy import select

from src.auth.jwt import hash_password
from src.db.models import (
    ApprovalQueue,
    Carrier,
    Driver,
    DriverCurrentLocation,
    DriverSettlement,
    EmailMessage,
    EmailThread,
    FuelTransaction,
    Load,
    RecurringDeduction,
    Truck,
    User,
    UserRole,
)
from src.db.session import get_db
from src.services.daily_jobs import (
    SUBSCRIPTION_SWEEP,
    current_slot,
    last_result,
    run_subscription_sweep_once,
)
from src.services.cost_monitor import run_cost_check_all
from src.services.metrics import compute_metrics_range
from src.services.drift_monitor import run_drift_check_all
from src.utils.time import utcnow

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


@router.post("/metrics-rollup")
async def metrics_rollup(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
    days: int = 2,
) -> dict[str, Any]:
    """Recompute the daily metric rollups every carrier's Analytics page reads.

    `tenant_metrics_daily` is only ever written by this rollup, and nothing was
    scheduled to run it — so every carrier's AI ROI panel had been reading an
    empty table since the feature shipped, rendering real activity as zeros.

    Defaults to the last 2 days rather than 1: a day's rollup is not final
    until the day is over, and a late-arriving email would otherwise never be
    counted. Re-running is safe — compute_daily_metrics upserts.
    """
    _require_cron_secret(x_cron_secret)

    today = utcnow().date()
    start = today - timedelta(days=max(days, 1) - 1)

    carriers = (await db.execute(select(Carrier))).scalars().all()

    computed = 0
    failed: list[str] = []
    for carrier in carriers:
        try:
            rows = await compute_metrics_range(db, carrier.id, start, today)
            computed += len(rows)
        except Exception as exc:  # one bad tenant must not stop the rest
            log.warning(
                "metrics_rollup_carrier_failed",
                carrier_id=str(carrier.id),
                error=str(exc),
            )
            failed.append(str(carrier.id))

    log.info(
        "metrics_rollup_completed",
        carriers=len(carriers),
        days_each=(today - start).days + 1,
        rows_computed=computed,
        failed=len(failed),
    )

    return {
        "status": "ok",
        "carriers": len(carriers),
        "start_date": start.isoformat(),
        "end_date": today.isoformat(),
        "rows_computed": computed,
        "failed_carriers": failed,
    }


@router.post("/subscriptions/expire-check")
async def subscription_expire_check(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Daily trial/subscription sweep (ADR-0018): email carriers whose trial or
    plan ends within 2 days, and lock (past_due) the ones whose period has ended.

    Run DAILY (the reminder window is 2 days). Idempotent, so extra runs are harmless.
    Scheduled by .github/workflows/subscription-cron.yml; a Cloud Scheduler job works too.
    Requires header X-Cron-Secret: <settings.cron_secret>.

    Suggested Cloud Scheduler job:
      curl -X POST <api-url>/cron/subscriptions/expire-check \\
        -H "X-Cron-Secret: <secret>" -H "Content-Length: 0"
    """
    _require_cron_secret(x_cron_secret)

    # Shares the API's own once-a-day guard, so this and the self-run never both
    # run the same day (which could email a carrier twice).
    result = await run_subscription_sweep_once(db, source="cron")
    if result is None:
        slot = current_slot(utcnow())
        previous = await last_result(db, SUBSCRIPTION_SWEEP, slot) or {}
        return {"status": "ok", "already_ran": True, "slot": slot.isoformat(), **previous}
    return {"status": "ok", **result}


@router.post("/mailbox-poll")
async def mailbox_poll_now(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Check every IMAP mailbox for new mail now.

    The API already checks them every few minutes off its own traffic
    (services/mailbox_poll.py). This lets a scheduler keep them read when
    nobody is using the dashboard or the apps. Safe to run often: each
    mailbox is claimed, so two runs never read the same mailbox at once.
    Requires header X-Cron-Secret: <settings.cron_secret>.
    """
    _require_cron_secret(x_cron_secret)
    from src.services.mailbox_poll import poll_all

    return {"status": "ok", **(await poll_all(db))}


@router.post("/quickbooks/check-payments")
async def quickbooks_payments_now(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Ask QuickBooks now which sent invoices are paid there, for every carrier.

    The API already does this about every hour off its own traffic
    (services/quickbooks_payments.py). This lets a scheduler run it when
    nobody is using Dispatch. Safe to run often: a carrier checked in the last
    hour is skipped. Requires header X-Cron-Secret: <settings.cron_secret>.
    """
    _require_cron_secret(x_cron_secret)
    from src.services.quickbooks_payments import check_all

    return {"status": "ok", **(await check_all(db))}


# =========================================================================== #
# App Store review demo tenant                                                 #
# =========================================================================== #
#
# Apple and Google reviewers must be able to exercise both apps without ever
# touching a real customer's data. Everything below lives on its own carrier —
# a sandbox tenant — so a reviewer poking at loads, settlements or approvals
# cannot mutate the production pilot.
#
# Review credentials (also recorded in docs/APP_STORE_SUBMISSION_FORM.html):
#   Driver app    phone +15005550006, OTP 482926
#   Dispatch app  review@olinkgo.us / OlinkReview2026!

REVIEW_CARRIER_NAME = "Olink Demo Freight"
REVIEW_OPERATOR_EMAIL = "review@olinkgo.us"
REVIEW_OPERATOR_PASSWORD = "OlinkReview2026!"
REVIEW_PHONE = "+15005550006"
# The reviewer's driver. A person's name reads better in the app than "App Review".
REVIEW_DRIVER_NAME = "Jordan Hale"
REVIEW_TRUCK_UNIT = "REV-100"
REVIEW_LOAD_PREFIX = "REV-"
REVIEW_FUEL_TXN_PREFIX = "REV-FUEL-"
REVIEW_THREAD_PREFIX = "REV-THREAD-"




async def _seed_review_tenant(db: AsyncSession) -> dict[str, Any]:
    """Build or refresh the self-contained review tenant. Idempotent — safe to re-run.

    Every entity is looked up before it is created, so re-running tops up only
    what is missing. Rows that already exist have their dates moved back to the
    same offsets from now and their state reset, so a re-run brings the demo
    back to today and undoes whatever a reviewer changed. Only rows on the demo
    carrier (or keyed by the REV- prefixes) are touched.
    """
    now = utcnow()
    created: list[str] = []
    refreshed: list[str] = []

    # --------------------------------------------------------------- carrier
    carrier_result = await db.execute(
        select(Carrier).where(Carrier.contact_email == REVIEW_OPERATOR_EMAIL)
    )
    carrier = carrier_result.scalar_one_or_none()
    if not carrier:
        carrier = Carrier(
            name=REVIEW_CARRIER_NAME,
            mc_number="MC-000000",
            dot_number="0000000",
            contact_email=REVIEW_OPERATOR_EMAIL,
            contact_phone="+12022945648",
            address="1 Demo Way, Baltimore, MD 21201",
            subscription_tier="trial",
            # Never let a billing cron lock a reviewer out mid-review.
            subscription_status="active",
            subscription_enforced=False,
            timezone="America/New_York",
            fleet_size_estimate=2,
        )
        db.add(carrier)
        created.append("carrier")
        await db.flush()

    # -------------------------------------------------------- operator login
    user_result = await db.execute(
        select(User).where(User.email == REVIEW_OPERATOR_EMAIL)
    )
    user = user_result.scalar_one_or_none()
    if not user:
        user = User(
            email=REVIEW_OPERATOR_EMAIL,
            full_name="App Review",
            phone="+12022945648",
            hashed_password=hash_password(REVIEW_OPERATOR_PASSWORD),
            is_active=True,
        )
        db.add(user)
        created.append("operator_user")
        await db.flush()
    else:
        # Keep the documented password working even if it was rotated by hand.
        user.hashed_password = hash_password(REVIEW_OPERATOR_PASSWORD)
        user.is_active = True

    role_result = await db.execute(
        select(UserRole).where(
            UserRole.user_id == user.id,
            UserRole.carrier_id == carrier.id,
            UserRole.role == "owner",
        )
    )
    if not role_result.scalar_one_or_none():
        db.add(UserRole(user_id=user.id, carrier_id=carrier.id, role="owner"))
        created.append("operator_role")

    # --------------------------------------------------------------- drivers
    driver_result = await db.execute(select(Driver).where(Driver.phone == REVIEW_PHONE))
    driver = driver_result.scalar_one_or_none()
    if not driver:
        driver = Driver(
            carrier_id=carrier.id,
            full_name=REVIEW_DRIVER_NAME,
            phone=REVIEW_PHONE,
            preferred_language="en",
        )
        db.add(driver)
        created.append("driver")
    elif driver.carrier_id != carrier.id:
        # Older seeds parked this driver on the live pilot tenant. Move it.
        driver.carrier_id = carrier.id
        created.append("driver_moved_to_demo_carrier")

    driver.full_name = REVIEW_DRIVER_NAME
    driver.status = "on_load"
    if not driver.cdl_number:
        driver.cdl_number = "D9481725"
        driver.cdl_state = "MD"
        driver.cdl_expiry = (now + timedelta(days=540)).date()
    # 9% dispatch fee. Set unconditionally: an earlier version of this seed wrote
    # 28%, which is not a real dispatch rate, and that value is still on the row.
    driver.commission_rate = Decimal("9.00")
    await db.flush()

    # A second driver so the Dispatch fleet list is not a single row.
    second_phone = "+15005550007"
    second_result = await db.execute(select(Driver).where(Driver.phone == second_phone))
    second_driver = second_result.scalar_one_or_none()
    if not second_driver:
        second_driver = Driver(
            carrier_id=carrier.id,
            full_name="Marcus Bell",
            phone=second_phone,
            preferred_language="en",
            status="available",
            cdl_number="D5512908",
            cdl_state="MD",
            cdl_expiry=(now + timedelta(days=700)).date(),
            commission_rate=Decimal("7.00"),
        )
        db.add(second_driver)
        created.append("driver:second")
        await db.flush()

    # 7% — a deliberately different rate from the first driver, because dispatch
    # rates vary by seniority. Set unconditionally: an earlier version of this
    # seed wrote 26%, which is not a real dispatch rate.
    second_driver.commission_rate = Decimal("7.00")
    await db.flush()

    # ---------------------------------------------------------------- trucks
    truck_result = await db.execute(
        select(Truck).where(
            Truck.carrier_id == carrier.id, Truck.unit_number == REVIEW_TRUCK_UNIT
        )
    )
    truck = truck_result.scalar_one_or_none()
    if not truck:
        truck = Truck(
            carrier_id=carrier.id,
            unit_number=REVIEW_TRUCK_UNIT,
            year=2021,
            make="Freightliner",
            model="Cascadia",
            plate="TRK9920",
            plate_state="MD",
            trailer_type="dry_van",
            gross_weight_lbs=80000,
            current_driver_id=driver.id,
        )
        db.add(truck)
        created.append("truck")
        await db.flush()

    truck2_result = await db.execute(
        select(Truck).where(
            Truck.carrier_id == carrier.id, Truck.unit_number == "REV-101"
        )
    )
    if not truck2_result.scalar_one_or_none():
        db.add(
            Truck(
                carrier_id=carrier.id,
                unit_number="REV-101",
                year=2020,
                make="Volvo",
                model="VNL 760",
                plate="TRK4417",
                plate_state="MD",
                trailer_type="reefer",
                gross_weight_lbs=80000,
                current_driver_id=second_driver.id,
            )
        )
        created.append("truck:second")

    # ----------------------------------------------------------------- loads
    # The in_transit load drives the Driver Home tab; once it is delivered the
    # dispatched one is next, so a reviewer can do a pickup and a delivery.
    # Delivered ones fill history.
    load_specs = [
        {
            "suffix": "1001", "status": "in_transit",
            "broker_name": "Midwest Freight Partners",
            "pickup_location": "Baltimore, MD", "delivery_location": "Columbus, OH",
            "pickup_days": -1, "delivery_days": 1, "rate": "2850.00",
            "commodity": "Palletized Dry Goods", "weight_lbs": 24500, "miles": 412,
            "instructions": "Dock 14. Check in at the guard shack with the PU number.",
            # The app works on the most recently updated active load, so this
            # one must be newer than the queued load below.
            "updated_minutes_ago": 0,
        },
        {
            "suffix": "1003", "status": "dispatched",
            "broker_name": "Atlantic Logistics Group",
            "pickup_location": "Columbus, OH", "delivery_location": "Louisville, KY",
            "pickup_days": 1, "delivery_days": 2, "rate": "1180.00",
            "commodity": "Paper Products", "weight_lbs": 22600, "miles": 210,
            "instructions": "Live load. Bring two load bars.",
            "updated_minutes_ago": 5,
        },
        {
            "suffix": "0994", "status": "delivered",
            "broker_name": "Atlantic Logistics Group",
            "pickup_location": "Richmond, VA", "delivery_location": "Charlotte, NC",
            "pickup_days": -9, "delivery_days": -8, "rate": "1950.00",
            "commodity": "Packaged Beverages", "weight_lbs": 31000, "miles": 291,
            "instructions": "No overnight parking on site.",
        },
        {
            "suffix": "0987", "status": "delivered",
            "broker_name": "Summit Transport Brokers",
            "pickup_location": "Harrisburg, PA", "delivery_location": "Boston, MA",
            "pickup_days": -15, "delivery_days": -13, "rate": "3120.00",
            "commodity": "Retail Fixtures", "weight_lbs": 19800, "miles": 468,
            "instructions": "Appointment delivery, do not arrive early.",
        },
        {
            "suffix": "0981", "status": "delivered",
            "broker_name": "Midwest Freight Partners",
            "pickup_location": "Baltimore, MD", "delivery_location": "Pittsburgh, PA",
            "pickup_days": -22, "delivery_days": -21, "rate": "1740.00",
            "commodity": "Building Materials", "weight_lbs": 27400, "miles": 248,
            "instructions": "Tarps not required.",
        },
    ]

    for spec in load_specs:
        load_number = REVIEW_LOAD_PREFIX + spec["suffix"]
        existing = await db.execute(
            select(Load).where(
                Load.carrier_id == carrier.id, Load.load_number == load_number
            )
        )
        load = existing.scalar_one_or_none()
        if load:
            load.status = spec["status"]
            load.assigned_driver_id = driver.id
            load.assigned_truck_id = truck.id
            load.pickup_time = now + timedelta(days=spec["pickup_days"])
            load.delivery_time = now + timedelta(days=spec["delivery_days"])
            if "updated_minutes_ago" in spec:
                load.updated_at = now - timedelta(minutes=spec["updated_minutes_ago"])
            refreshed.append("load:" + load_number)
            continue
        db.add(
            Load(
                carrier_id=carrier.id,
                assigned_driver_id=driver.id,
                assigned_truck_id=truck.id,
                load_number=load_number,
                broker_name=spec["broker_name"],
                status=spec["status"],
                pickup_location=spec["pickup_location"],
                delivery_location=spec["delivery_location"],
                pickup_time=now + timedelta(days=spec["pickup_days"]),
                delivery_time=now + timedelta(days=spec["delivery_days"]),
                rate=Decimal(spec["rate"]),
                commodity=spec["commodity"],
                weight_lbs=spec["weight_lbs"],
                equipment_type="dry_van",
                miles=spec["miles"],
                pickup_number="PU" + spec["suffix"],
                delivery_number="DL" + spec["suffix"],
                driver_instructions=spec["instructions"],
                **(
                    {"updated_at": now - timedelta(minutes=spec["updated_minutes_ago"])}
                    if "updated_minutes_ago" in spec
                    else {}
                ),
            )
        )
        created.append("load:" + load_number)

    # An offered load gives the Dispatch operator something to act on.
    offered_number = REVIEW_LOAD_PREFIX + "1002"
    offered_existing = await db.execute(
        select(Load).where(
            Load.carrier_id == carrier.id, Load.load_number == offered_number
        )
    )
    offered = offered_existing.scalar_one_or_none()
    if offered:
        offered.status = "offered"
        offered.assigned_driver_id = None
        offered.assigned_truck_id = None
        offered.pickup_time = now + timedelta(days=2)
        offered.delivery_time = now + timedelta(days=3)
        refreshed.append("load:" + offered_number)
    else:
        db.add(
            Load(
                carrier_id=carrier.id,
                load_number=offered_number,
                broker_name="Keystone Freight Solutions",
                broker_email="dispatch@keystone-demo.example",
                status="offered",
                pickup_location="Columbus, OH",
                delivery_location="Indianapolis, IN",
                pickup_time=now + timedelta(days=2),
                delivery_time=now + timedelta(days=3),
                rate=Decimal("1425.00"),
                commodity="Consumer Electronics",
                weight_lbs=16200,
                equipment_type="dry_van",
                miles=176,
            )
        )
        created.append("load:" + offered_number)

    # ----------------------------------------------------------- settlements
    settlement_specs = [
        {
            "start_days": -14, "end_days": -8, "status": "paid",
            "loads": [
                {"route": "Richmond, VA to Charlotte, NC",
                 "pick": -9, "del": -8, "amount": 1950.00},
                {"route": "Harrisburg, PA to Boston, MA",
                 "pick": -15, "del": -13, "amount": 3120.00},
            ],
            "deductions": [
                {"label": "Dispatch fee (9%)", "amount": 456.30},
                {"label": "Fuel advance", "amount": 420.00},
            ],
            "gross": 5070.00, "net": 4193.70,
            "note": "Demo pay statement 1",
        },
        {
            "start_days": -28, "end_days": -22, "status": "paid",
            "loads": [
                {"route": "Baltimore, MD to Pittsburgh, PA",
                 "pick": -22, "del": -21, "amount": 1740.00},
            ],
            "deductions": [
                {"label": "Dispatch fee (9%)", "amount": 156.60},
            ],
            "gross": 1740.00, "net": 1583.40,
            "note": "Demo pay statement 2",
        },
    ]

    # Settlements need a note tag as their idempotency key. Keying on a period
    # timestamp does not work: the periods are derived from `now`, so they shift
    # on every run and each call appends another copy. Pull the driver's existing
    # settlements once, then reconcile against the tag.
    existing_result = await db.execute(
        select(DriverSettlement).where(DriverSettlement.driver_id == driver.id)
    )
    existing_settlements = list(existing_result.scalars().all())

    for spec in settlement_specs:
        tag = spec["note"]
        matches = [
            row
            for row in existing_settlements
            if row.notes == tag
            or (not row.notes and float(row.gross_pay or 0) == spec["gross"])
        ]
        period_start = now + timedelta(days=spec["start_days"])
        period_end = now + timedelta(days=spec["end_days"])
        loads_payload = [
            {
                "route": item["route"],
                "pickDate": (now + timedelta(days=item["pick"])).date().isoformat(),
                "delDate": (now + timedelta(days=item["del"])).date().isoformat(),
                "amount": item["amount"],
            }
            for item in spec["loads"]
        ]
        if matches:
            # Backfill the tag onto rows written before it existed, and collapse
            # any duplicates an earlier run left behind.
            row = matches[0]
            row.notes = tag
            row.driver_name = driver.full_name
            row.period_start = period_start
            row.period_end = period_end
            row.loads = loads_payload
            row.status = spec["status"]
            refreshed.append("settlement:" + tag)
            for dupe in matches[1:]:
                await db.delete(dupe)
                created.append("settlement_duplicate_removed")
            continue

        db.add(
            DriverSettlement(
                carrier_id=carrier.id,
                driver_id=driver.id,
                driver_name=driver.full_name,
                driver_phone=driver.phone,
                truck_unit=REVIEW_TRUCK_UNIT,
                carrier_name=carrier.name,
                period_start=period_start,
                period_end=period_end,
                loads=loads_payload,
                deductions=spec["deductions"],
                gross_pay=spec["gross"],
                net_pay=spec["net"],
                status=spec["status"],
                notes=tag,
            )
        )
        created.append("settlement:" + tag)

    # ------------------------------------------------ recurring deductions
    # Real configured charges, so the demo settlement is built from carrier data
    # rather than anything generated.
    recurring_specs = [
        ("Trailer Rental", "300.00"),
        ("Occupational Accident Insurance", "40.00"),
        ("Physical Damage Insurance", "150.00"),
        ("Maintenance Escrow", "150.00"),
        ("Logbook / ELD", "35.00"),
    ]
    for label, amount in recurring_specs:
        existing = await db.execute(
            select(RecurringDeduction).where(
                RecurringDeduction.carrier_id == carrier.id,
                RecurringDeduction.driver_id.is_(None),
                RecurringDeduction.label == label,
            )
        )
        if existing.scalar_one_or_none():
            continue
        db.add(
            RecurringDeduction(
                carrier_id=carrier.id,
                driver_id=None,
                label=label,
                amount=Decimal(amount),
                active=True,
            )
        )
        created.append("recurring:" + label)

    # ------------------------------------------------------------------ fuel
    fuel_specs = [
        {"suffix": "01", "days": -2, "gallons": "118.400", "ppg": "3.8490",
         "amount": "455.63", "station": "Pilot Travel Center #412",
         "city": "Breezewood", "state": "PA", "odo": "412880.0"},
        {"suffix": "02", "days": -6, "gallons": "132.100", "ppg": "3.7120",
         "amount": "490.36", "station": "Loves Travel Stop #229",
         "city": "Winchester", "state": "VA", "odo": "411640.0"},
        {"suffix": "03", "days": -11, "gallons": "126.700", "ppg": "3.9010",
         "amount": "494.26", "station": "TA Travel Center",
         "city": "Carlisle", "state": "PA", "odo": "410210.0"},
        {"suffix": "04", "days": -18, "gallons": "109.900", "ppg": "3.7750",
         "amount": "414.87", "station": "Flying J #603",
         "city": "Frederick", "state": "MD", "odo": "408950.0"},
    ]

    # Drop anything that is not one of the seeded rows — test fills and entries a
    # reviewer created while poking at the app. Keeps the demo tenant at a known
    # state on every run. Scoped to the review driver, so real data is untouched.
    stray_result = await db.execute(
        select(FuelTransaction).where(FuelTransaction.driver_id == driver.id)
    )
    for stray in stray_result.scalars().all():
        if not (stray.external_txn_id or "").startswith(REVIEW_FUEL_TXN_PREFIX):
            await db.delete(stray)
            created.append("fuel_stray_removed")

    for spec in fuel_specs:
        txn_id = REVIEW_FUEL_TXN_PREFIX + spec["suffix"]
        existing = await db.execute(
            select(FuelTransaction).where(FuelTransaction.external_txn_id == txn_id)
        )
        fill = existing.scalar_one_or_none()
        if fill and fill.carrier_id != carrier.id:
            continue  # REV- ids are ours, but never touch another tenant's row.
        if fill:
            fill.transacted_at = now + timedelta(days=spec["days"])
            refreshed.append("fuel:" + txn_id)
            continue
        db.add(
            FuelTransaction(
                carrier_id=carrier.id,
                truck_id=truck.id,
                driver_id=driver.id,
                external_txn_id=txn_id,
                card_provider="efs",
                amount=Decimal(spec["amount"]),
                gallons=Decimal(spec["gallons"]),
                price_per_gallon=Decimal(spec["ppg"]),
                fuel_type="diesel",
                location_name=spec["station"],
                location_city=spec["city"],
                location_state=spec["state"],
                odometer_miles=Decimal(spec["odo"]),
                fleet_card=True,
                transacted_at=now + timedelta(days=spec["days"]),
            )
        )
        created.append("fuel:" + txn_id)

    # ------------------------------------------------------------- locations
    # Puts both drivers on the Dispatch fleet map instead of a blank pin list.
    for drv, lat, lng, status_val, heading, speed in (
        (driver, 39.9612, -82.9988, "loaded", 271.0, 62.0),      # Columbus, OH
        (second_driver, 39.2904, -76.6122, "empty", 0.0, 0.0),   # Baltimore, MD
    ):
        loc_result = await db.execute(
            select(DriverCurrentLocation).where(
                DriverCurrentLocation.driver_id == drv.id
            )
        )
        location = loc_result.scalar_one_or_none()
        if not location:
            location = DriverCurrentLocation(
                driver_id=drv.id,
                carrier_id=carrier.id,
                lat=lat,
                lng=lng,
                source="pwa",
                recorded_at=now,
            )
            db.add(location)
            created.append("location:" + drv.full_name)
        location.carrier_id = carrier.id
        location.lat = lat
        location.lng = lng
        location.heading = heading
        location.speed_mph = speed
        location.load_status = status_val
        location.source = "pwa"
        location.recorded_at = now

    # ------------------------------------------------- inbox + approval queue
    # Drives the Dispatch Activity tab and the Command approval cards.
    thread_specs = [
        {
            "suffix": "01",
            "broker_email": "dispatch@keystone-demo.example",
            "subject": "Load available: Columbus OH to Indianapolis IN",
            "intent": "load_offer",
            "status": "awaiting_approval",
            "confidence": 0.94,
            "hours_ago": 3,
            "body": (
                "Good morning,\n\n"
                "We have a dry van load ready for pickup in Columbus, OH moving to "
                "Indianapolis, IN. 16,200 lbs of consumer electronics, 176 miles, "
                "offering $1,425 all-in.\n\n"
                "Let me know if you have a truck available.\n\n"
                "Keystone Freight Solutions"
            ),
            "draft": (
                "Hello,\n\n"
                "Thank you for the offer on the Columbus to Indianapolis lane. We do "
                "have a truck coming open in that area and can cover this load at "
                "$1,425 all-in as quoted.\n\n"
                "Please send the rate confirmation and we will dispatch the driver.\n\n"
                "Best regards,\n"
                "Olink Demo Freight Dispatch"
            ),
            "action_summary": "Accept load offer at asking rate ($1,425)",
        },
        {
            "suffix": "02",
            "broker_email": "ops@midwest-demo.example",
            "subject": "Check call: REV-1001 Baltimore to Columbus",
            "intent": "check_call",
            "status": "auto_replied",
            "confidence": 0.98,
            "hours_ago": 8,
            "body": (
                "Hi, can you give me an update on load REV-1001? Customer is asking "
                "for an ETA into Columbus.\n\nThanks,\nMidwest Freight Partners"
            ),
            "draft": None,
            "action_summary": None,
        },
    ]

    for spec in thread_specs:
        provider_id = REVIEW_THREAD_PREFIX + spec["suffix"]
        existing = await db.execute(
            select(EmailThread).where(EmailThread.provider_thread_id == provider_id)
        )
        sent_at = now - timedelta(hours=spec["hours_ago"])
        old_thread = existing.scalar_one_or_none()
        if old_thread:
            if old_thread.carrier_id != carrier.id:
                continue  # REV- ids are ours, but never touch another tenant's row.
            old_thread.status = spec["status"]
            old_thread.last_message_at = sent_at
            # The inbox shows how long ago a thread and its draft arrived from
            # created_at, so move it too, or the demo reads as months old.
            old_thread.created_at = sent_at
            msgs = await db.execute(
                select(EmailMessage).where(
                    EmailMessage.thread_id == old_thread.id,
                    EmailMessage.gmail_message_id == "REV-MSG-" + spec["suffix"],
                )
            )
            for msg in msgs.scalars().all():
                msg.sent_at = sent_at
            # Put a draft the reviewer approved or rejected back in the queue.
            approvals = await db.execute(
                select(ApprovalQueue).where(ApprovalQueue.thread_id == old_thread.id)
            )
            for approval in approvals.scalars().all():
                approval.created_at = sent_at
                approval.decision = None
                approval.decided_at = None
                approval.decided_by = None
            refreshed.append("thread:" + provider_id)
            continue
        thread = EmailThread(
            carrier_id=carrier.id,
            provider_thread_id=provider_id,
            broker_email=spec["broker_email"],
            subject=spec["subject"],
            intent=spec["intent"],
            classifier_confidence=spec["confidence"],
            status=spec["status"],
            last_message_at=sent_at,
            created_at=sent_at,
        )
        db.add(thread)
        await db.flush()
        db.add(
            EmailMessage(
                thread_id=thread.id,
                gmail_message_id="REV-MSG-" + spec["suffix"],
                direction="inbound",
                from_addr=spec["broker_email"],
                to_addr=REVIEW_OPERATOR_EMAIL,
                subject=spec["subject"],
                body_text=spec["body"],
                sent_at=sent_at,
                processing_status="classified",
            )
        )
        if spec["draft"]:
            db.add(
                ApprovalQueue(
                    thread_id=thread.id,
                    draft_reply=spec["draft"],
                    action_summary=spec["action_summary"],
                    context_json={"load_number": offered_number, "rate": 1425.00},
                    created_at=sent_at,
                )
            )
            created.append("approval:" + provider_id)
        created.append("thread:" + provider_id)

    await db.commit()

    log.info(
        "review_tenant_seeded",
        carrier_id=str(carrier.id),
        driver_id=str(driver.id),
        user_id=str(user.id),
        created_count=len(created),
        refreshed_count=len(refreshed),
    )
    return {
        "status": "ok",
        "carrier_id": str(carrier.id),
        "driver_id": str(driver.id),
        "operator_user_id": str(user.id),
        "created": created,
        "refreshed": refreshed,
        "message": (
            "Seeded " + str(len(created)) + " and refreshed "
            + str(len(refreshed)) + " review record(s)"
        ),
    }


@router.post("/seed-review-tenant")
async def seed_review_tenant(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Create the self-contained App Store review tenant (idempotent).

    Builds a sandbox carrier that holds BOTH reviewer accounts, so neither the
    Apple reviewer nor anyone holding the published demo credentials can read or
    mutate a real customer's loads, settlements or broker email.

    Seeds: carrier, operator login, two drivers, two tractors, five loads, two
    settlements, four fuel transactions, live GPS for both drivers, and two
    broker email threads (one queued for approval).

      curl -X POST <api-url>/cron/seed-review-tenant
        -H "X-Cron-Secret: <secret>" -H "Content-Length: 0"
    """
    _require_cron_secret(x_cron_secret)
    return await _seed_review_tenant(db)


@router.post("/seed-review-driver")
async def seed_review_driver(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Deprecated alias for /seed-review-tenant.

    Kept because this path is what the existing deploy notes tell you to curl.
    """
    _require_cron_secret(x_cron_secret)
    return await _seed_review_tenant(db)
