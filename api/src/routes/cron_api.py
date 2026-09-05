"""Cron endpoints for background observability jobs.

Phase 8 observability: drift monitoring + cost spike detection.
Protected by X-Cron-Secret header, same pattern as gmail_watch.py.
"""

import hmac
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

import structlog
from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from sqlalchemy import select

from src.db.models import (
    Carrier,
    Driver,
    DriverCurrentLocation,
    DriverSettlement,
    FuelTransaction,
    Load,
    Truck,
)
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




# =========================================================================== #
# App Store review demo data                                                   #
# =========================================================================== #

REVIEW_PHONE = "+15005550006"
REVIEW_TRUCK_UNIT = "REV-100"
REVIEW_LOAD_PREFIX = "REV-"
REVIEW_FUEL_TXN_PREFIX = "REV-FUEL-"


def _utcnow() -> datetime:
    """Naive UTC, matching the ORM's timezone-less DateTime columns."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


@router.post("/seed-review-driver")
async def seed_review_driver(
    x_cron_secret: str = Header(alias="X-Cron-Secret"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Create and populate the App Store review demo driver (idempotent).

    A reviewer who logs in must SEE something. An account with empty Loads, Pay
    and Fuel tabs reads as an incomplete app and draws a Guideline 2.1 rejection,
    so this seeds a full, believable dataset rather than just the driver row.

    Everything created here is synthetic and prefixed so it stays distinguishable
    from the carrier's real records:
      - loads  -> load_number starts with "REV-"
      - fuel   -> external_txn_id starts with "REV-FUEL-"
      - truck  -> unit_number "REV-100"

    Safe to re-run: every entity is looked up before it is created, and all dates
    are relative to now so the demo data never goes stale.

    Call after deploy:
      curl -X POST <api-url>/cron/seed-review-driver
        -H "X-Cron-Secret: <secret>" -H "Content-Length: 0"
    """
    _require_cron_secret(x_cron_secret)

    now = _utcnow()
    created: list[str] = []

    carrier_result = await db.execute(
        select(Carrier).where(Carrier.contact_email == "nehmtrucking@gmail.com")
    )
    carrier = carrier_result.scalar_one_or_none()
    if not carrier:
        raise HTTPException(status_code=404, detail="Nehm Trucking carrier not found")

    # ---------------------------------------------------------------- driver
    driver_result = await db.execute(select(Driver).where(Driver.phone == REVIEW_PHONE))
    driver = driver_result.scalar_one_or_none()
    if not driver:
        driver = Driver(
            carrier_id=carrier.id,
            full_name="App Review",
            phone=REVIEW_PHONE,
            preferred_language="en",
        )
        db.add(driver)
        created.append("driver")

    # Fill the profile fields the Account tab renders. Only blanks are filled, so
    # re-running never clobbers anything edited by hand.
    driver.status = "on_load"
    if not driver.cdl_number:
        driver.cdl_number = "D9481725"
        driver.cdl_state = "MD"
        driver.cdl_expiry = (now + timedelta(days=540)).date()
    if driver.commission_rate is None:
        driver.commission_rate = Decimal("28.00")
    await db.flush()

    # ----------------------------------------------------------------- truck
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

    # ----------------------------------------------------------------- loads
    # The in_transit load drives the Home tab; the delivered ones fill history.
    load_specs = [
        {
            "suffix": "1001",
            "status": "in_transit",
            "broker_name": "Midwest Freight Partners",
            "pickup_location": "Baltimore, MD",
            "delivery_location": "Columbus, OH",
            "pickup_days": -1,
            "delivery_days": 1,
            "rate": "2850.00",
            "commodity": "Palletized Dry Goods",
            "weight_lbs": 24500,
            "miles": 412,
            "instructions": "Dock 14. Check in at the guard shack with the PU number.",
        },
        {
            "suffix": "0994",
            "status": "delivered",
            "broker_name": "Atlantic Logistics Group",
            "pickup_location": "Richmond, VA",
            "delivery_location": "Charlotte, NC",
            "pickup_days": -9,
            "delivery_days": -8,
            "rate": "1950.00",
            "commodity": "Packaged Beverages",
            "weight_lbs": 31000,
            "miles": 291,
            "instructions": "No overnight parking on site.",
        },
        {
            "suffix": "0987",
            "status": "delivered",
            "broker_name": "Summit Transport Brokers",
            "pickup_location": "Harrisburg, PA",
            "delivery_location": "Boston, MA",
            "pickup_days": -15,
            "delivery_days": -13,
            "rate": "3120.00",
            "commodity": "Retail Fixtures",
            "weight_lbs": 19800,
            "miles": 468,
            "instructions": "Appointment delivery, do not arrive early.",
        },
        {
            "suffix": "0981",
            "status": "delivered",
            "broker_name": "Midwest Freight Partners",
            "pickup_location": "Baltimore, MD",
            "delivery_location": "Pittsburgh, PA",
            "pickup_days": -22,
            "delivery_days": -21,
            "rate": "1740.00",
            "commodity": "Building Materials",
            "weight_lbs": 27400,
            "miles": 248,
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
        if existing.scalar_one_or_none():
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
            )
        )
        created.append("load:" + load_number)

    # ----------------------------------------------------------- settlements
    settlement_specs = [
        {
            "start_days": -14,
            "end_days": -8,
            "status": "paid",
            "loads": [
                {"route": "Richmond, VA to Charlotte, NC",
                 "pick": -9, "del": -8, "amount": 1950.00},
                {"route": "Harrisburg, PA to Boston, MA",
                 "pick": -15, "del": -13, "amount": 3120.00},
            ],
            "deductions": [
                {"label": "Dispatch fee (28%)", "amount": 1419.60},
                {"label": "Fuel advance", "amount": 420.00},
            ],
            "gross": 5070.00,
            "net": 3230.40,
        },
        {
            "start_days": -28,
            "end_days": -22,
            "status": "paid",
            "loads": [
                {"route": "Baltimore, MD to Pittsburgh, PA",
                 "pick": -22, "del": -21, "amount": 1740.00},
            ],
            "deductions": [
                {"label": "Dispatch fee (28%)", "amount": 487.20},
            ],
            "gross": 1740.00,
            "net": 1252.80,
        },
    ]

    for spec in settlement_specs:
        period_start = now + timedelta(days=spec["start_days"])
        period_end = now + timedelta(days=spec["end_days"])
        existing = await db.execute(
            select(DriverSettlement).where(
                DriverSettlement.driver_id == driver.id,
                DriverSettlement.period_start == period_start,
            )
        )
        if existing.scalar_one_or_none():
            continue
        loads_payload = [
            {
                "route": item["route"],
                "pickDate": (now + timedelta(days=item["pick"])).date().isoformat(),
                "delDate": (now + timedelta(days=item["del"])).date().isoformat(),
                "amount": item["amount"],
            }
            for item in spec["loads"]
        ]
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
            )
        )
        created.append("settlement:" + period_end.date().isoformat())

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

    for spec in fuel_specs:
        txn_id = REVIEW_FUEL_TXN_PREFIX + spec["suffix"]
        existing = await db.execute(
            select(FuelTransaction).where(FuelTransaction.external_txn_id == txn_id)
        )
        if existing.scalar_one_or_none():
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

    # -------------------------------------------------------------- location
    # Puts the review driver on the Dispatch fleet map instead of a blank pin list.
    # Columbus, OH matches the active load's destination.
    loc_result = await db.execute(
        select(DriverCurrentLocation).where(
            DriverCurrentLocation.driver_id == driver.id
        )
    )
    location = loc_result.scalar_one_or_none()
    if not location:
        location = DriverCurrentLocation(
            driver_id=driver.id,
            carrier_id=carrier.id,
            lat=39.9612,
            lng=-82.9988,
            source="pwa",
            recorded_at=now,
        )
        db.add(location)
        created.append("location")
    location.lat = 39.9612
    location.lng = -82.9988
    location.heading = 271.0
    location.speed_mph = 62.0
    location.load_status = "loaded"
    location.source = "pwa"
    location.recorded_at = now

    await db.commit()

    log.info(
        "review_driver_seeded",
        driver_id=str(driver.id),
        carrier_id=str(carrier.id),
        created_count=len(created),
    )
    return {
        "status": "ok",
        "driver_id": str(driver.id),
        "created": created,
        "message": (
            "Review driver already fully seeded"
            if not created
            else "Seeded " + str(len(created)) + " review record(s)"
        ),
    }
